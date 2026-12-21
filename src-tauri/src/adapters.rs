use crate::db::{self, Database, Record};
use reqwest::{Client, Response, Url};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::State;
use tokio::sync::oneshot;

pub struct Services {
    client: Client,
    pending: Mutex<HashMap<String, oneshot::Sender<()>>>,
}

impl Services {
    pub fn new() -> reqwest::Result<Self> {
        Ok(Self {
            client: Client::builder()
                .user_agent(concat!("Studio-OS/", env!("CARGO_PKG_VERSION")))
                .connect_timeout(Duration::from_secs(6))
                .timeout(Duration::from_secs(18))
                .redirect(reqwest::redirect::Policy::none())
                .build()?,
            pending: Mutex::new(HashMap::new()),
        })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Configuration {
    id: String,
    kind: String,
    name: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    user: String,
    #[serde(default)]
    model: String,
    #[serde(default)]
    protocol: String,
    #[serde(default)]
    project_id: String,
}

fn credential(id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new("Studio OS", id).map_err(|_| "无法打开 Windows 凭据管理器".into())
}

#[tauri::command]
pub async fn save_connection(
    db: State<'_, Database>,
    config: Configuration,
    secret: String,
    clear_secret: bool,
) -> Result<(), String> {
    if config.id.len() > 100
        || config.id.is_empty()
        || config.name.trim().is_empty()
        || config.kind != "github"
    {
        return Err("连接资料不完整，仅支持 GitHub 连接".into());
    }
    let id = config.id.clone();
    let data = json!({
        "id": id, "kind": "github", "name": config.name, "url": config.url,
        "user": config.user, "model": config.model, "protocol": config.protocol,
        "projectId": config.project_id
    });
    db.run(move |conn| {
        let tx = conn.transaction()?;
        db::write_record(
            &tx,
            &Record {
                kind: "connection".into(),
                id: id.clone(),
                data,
            },
        )?;
        // Keep the prior credential available until the settings commit succeeds.
        let update = !secret.is_empty() || clear_secret;
        let mut revert = None;
        if update {
            let entry = credential(&id).map_err(|_| rusqlite::Error::InvalidQuery)?;
            let old = match entry.get_password() {
                Ok(old) => Some(old),
                Err(keyring::Error::NoEntry) => None,
                Err(_) => return Err(rusqlite::Error::InvalidQuery),
            };
            if secret.is_empty() {
                if old.is_some() {
                    entry
                        .delete_credential()
                        .map_err(|_| rusqlite::Error::InvalidQuery)?;
                }
            } else {
                entry
                    .set_password(&secret)
                    .map_err(|_| rusqlite::Error::InvalidQuery)?;
            }
            revert = Some((entry, old));
        }
        let committed = tx.commit();
        if committed.is_err() {
            if let Some((entry, old)) = revert {
                match old {
                    Some(old) => {
                        let _ = entry.set_password(&old);
                    }
                    None => {
                        let _ = entry.delete_credential();
                    }
                }
            }
        }
        committed
    })
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    id: String,
    connection_id: String,
    action: String,
    target: Option<String>,
    page: Option<u32>,
    monitor: Option<bool>,
    etag: Option<String>,
}

#[tauri::command]
pub async fn query_service(
    db: State<'_, Database>,
    services: State<'_, Services>,
    request: Request,
) -> Result<Value, String> {
    let (cancel, cancelled) = oneshot::channel();
    {
        let mut pending = services.pending.lock().map_err(|_| "服务暂不可用")?;
        if pending.contains_key(&request.id) {
            return Err("请求正在进行".into());
        }
        pending.insert(request.id.clone(), cancel);
    }
    let result = tokio::select! {
        _ = cancelled => Err("请求已取消".into()),
        result = execute(&db, &services.client, &request) => result,
    };
    services
        .pending
        .lock()
        .map_err(|_| "服务暂不可用")?
        .remove(&request.id);
    result
}

#[tauri::command]
pub async fn cancel_service(services: State<'_, Services>, id: String) -> Result<(), String> {
    if let Some(sender) = services
        .pending
        .lock()
        .map_err(|_| "服务暂不可用")?
        .remove(&id)
    {
        let _ = sender.send(());
    }
    Ok(())
}

async fn execute(db: &Database, client: &Client, request: &Request) -> Result<Value, String> {
    let settings = db::connection(db, request.connection_id.clone()).await?;
    if settings["kind"].as_str() != Some("github") {
        return Err("此连接不是 GitHub 服务，请在 GitHub 模块中重新配置".into());
    }
    let id = request.connection_id.clone();
    let secret =
        tauri::async_runtime::spawn_blocking(move || match credential(&id)?.get_password() {
            Ok(secret) => Ok::<String, String>(secret),
            Err(keyring::Error::NoEntry) => Ok(String::new()),
            Err(_) => Err("读取 Windows 凭据失败".into()),
        })
        .await
        .map_err(|_| "凭据读取已中断")??;
    let started = Instant::now();
    let result = github(client, request, &secret).await?;
    Ok(json!({"data":result,"latency":started.elapsed().as_millis()}))
}

async fn bytes(mut response: Response) -> Result<Vec<u8>, String> {
    let status = response.status();
    if !status.is_success() {
        return Err(match status.as_u16() {
            401 | 403 => format!("服务拒绝访问（{}），请核对凭据和权限", status.as_u16()),
            404 => "仓库或资源不存在，请核对仓库名称和权限".into(),
            429 => "服务限流，请稍后重试".into(),
            _ => format!("服务返回 HTTP {}", status.as_u16()),
        });
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network_error)? {
        if body.len() + chunk.len() > 8 * 1024 * 1024 {
            return Err("服务响应超过 8 MB".into());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

fn network_error(err: reqwest::Error) -> String {
    if err.is_timeout() {
        "网络请求超时".into()
    } else {
        "无法连接服务，请检查地址及网络".into()
    }
}

async fn response_json(builder: reqwest::RequestBuilder) -> Result<Value, String> {
    let body = bytes(builder.send().await.map_err(network_error)?).await?;
    serde_json::from_slice(&body).map_err(|_| "服务返回了无法读取的 JSON".into())
}

fn repo_parts(repo: &str) -> Option<(&str, &str)> {
    let (owner, name) = repo.split_once('/')?;
    let valid = |value: &str| {
        !value.is_empty()
            && value != "."
            && value != ".."
            && value
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    };
    (valid(owner) && valid(name)).then_some((owner, name))
}

async fn github(client: &Client, request: &Request, secret: &str) -> Result<Value, String> {
    let mut url = Url::parse("https://api.github.com/").expect("static API URL");
    let mut segments = url.path_segments_mut().expect("hierarchical URL");
    segments.pop_if_empty();
    match request.action.as_str() {
        "repos" => {
            if secret.is_empty() {
                return Err("请先保存具有仓库读取权限的 GitHub Token".into());
            }
            segments.extend(["user", "repos"]);
        }
        action @ ("commits" | "branches" | "issues" | "pulls" | "actions" | "releases"
        | "milestones") => {
            let repo = request.target.as_deref().ok_or("请选择仓库")?;
            let (owner, name) = repo_parts(repo).ok_or("仓库格式应为 owner/repo")?;
            segments.extend(["repos", owner, name, action]);
            if action == "actions" {
                segments.push("runs");
            }
        }
        _ => return Err("未知 GitHub 操作".into()),
    }
    drop(segments);
    url.query_pairs_mut()
        .append_pair("per_page", "30")
        .append_pair("page", &request.page.unwrap_or(1).clamp(1, 100).to_string());
    if matches!(request.action.as_str(), "issues" | "pulls") {
        url.query_pairs_mut().append_pair("state", "all");
    }
    if request.action == "repos" {
        url.query_pairs_mut().append_pair("sort", "updated");
    }
    if request.monitor == Some(true) && matches!(request.action.as_str(), "issues" | "pulls") {
        url.query_pairs_mut()
            .append_pair("sort", "updated")
            .append_pair("direction", "desc");
    }
    let mut builder = client
        .get(url)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if !secret.is_empty() {
        builder = builder.bearer_auth(secret);
    }
    if request.monitor == Some(true) {
        if let Some(tag) = request
            .etag
            .as_deref()
            .filter(|s| !s.is_empty() && s.len() < 256)
        {
            builder = builder.header("If-None-Match", tag);
        }
        let res = builder.send().await.map_err(network_error)?;
        let remaining = res
            .headers()
            .get("x-ratelimit-remaining")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u32>().ok());
        if remaining == Some(0) || res.status().as_u16() == 429 {
            let reset = res
                .headers()
                .get("x-ratelimit-reset")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("0");
            return Err(format!("GitHub 限流 {reset}"));
        }
        if res.status().as_u16() == 304 {
            return Ok(json!({"unchanged":true}));
        }
        let tag = res
            .headers()
            .get("etag")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_owned();
        let more = res
            .headers()
            .get("link")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|s| s.contains("rel=\"next\""));
        let data: Value =
            serde_json::from_slice(&bytes(res).await?).map_err(|_| "GitHub 返回内容无效")?;
        return Ok(json!({"etag":tag,"items":data,"more":more}));
    }
    response_json(builder).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_repository_segments_without_path_tricks() {
        assert_eq!(repo_parts("owner/repo").unwrap(), ("owner", "repo"));
        assert_eq!(
            repo_parts("studio-os/ui_lib.js").unwrap(),
            ("studio-os", "ui_lib.js")
        );
        for invalid in [
            "owner",
            "owner/../x",
            "owner/a b",
            "/repo",
            "owner/repo/extra",
        ] {
            assert!(repo_parts(invalid).is_none(), "{invalid}");
        }
    }
}
#[path = "recognition.rs"]
pub mod recognition;
