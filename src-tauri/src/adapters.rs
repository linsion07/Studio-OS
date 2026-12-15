use crate::db::{self, Database, Record};
use reqwest::{Client, Method, Response, Url};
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
                .user_agent("Studio-OS/0.1.0")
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
    url: String,
    user: String,
    model: String,
    protocol: String,
    project_id: String,
}

fn credential(id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new("Studio OS", id).map_err(|_| "无法打开 Windows 凭据管理器".into())
}

fn base_url(raw: &str) -> Result<Url, String> {
    let mut url = Url::parse(raw.trim()).map_err(|_| "请输入完整的服务地址")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || (url.scheme() == "http" && local))
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("请使用 HTTPS，HTTP 仅支持本机地址。地址不能包含凭据、查询参数或片段".into());
    }
    if !url.path().ends_with('/') {
        url.path_segments_mut()
            .map_err(|_| "服务地址无效")?
            .push("");
    }
    Ok(url)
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
        || !matches!(config.kind.as_str(), "github" | "ai" | "nas")
        || (config.kind == "nas"
            && !matches!(
                config.protocol.as_str(),
                "webdav" | "smb" | "sftp" | "vendor"
            ))
    {
        return Err("连接资料不完整".into());
    }
    if config.kind == "ai" || (config.kind == "nas" && config.protocol == "webdav") {
        base_url(&config.url)?;
    }
    let id = config.id.clone();
    let data = json!({
        "id": id, "kind": config.kind, "name": config.name, "url": config.url,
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
    let result = match settings["kind"].as_str() {
        Some("github") => github(client, request, &secret).await?,
        Some("ai") => models(client, &settings, &secret).await?,
        Some("nas") => nas(client, request, &settings, &secret).await?,
        _ => return Err("未知服务".into()),
    };
    Ok(json!({"data":result,"latency":started.elapsed().as_millis()}))
}

async fn bytes(mut response: Response) -> Result<Vec<u8>, String> {
    let status = response.status();
    if !status.is_success() {
        return Err(match status.as_u16() {
            401 | 403 => format!("服务拒绝访问（{}），请核对凭据和权限", status.as_u16()),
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
        action @ ("commits" | "branches" | "issues" | "pulls" | "actions" | "releases") => {
            let repo = request.target.as_deref().ok_or("请选择仓库")?;
            let (owner, name) = repo.split_once('/').ok_or("仓库格式应为 owner/repo")?;
            let valid = |v: &str| {
                !v.is_empty()
                    && v != "."
                    && v != ".."
                    && v.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
            };
            if !valid(owner) || !valid(name) {
                return Err("仓库名无效".into());
            }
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
    let mut builder = client
        .get(url)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if !secret.is_empty() {
        builder = builder.bearer_auth(secret);
    }
    response_json(builder).await
}

async fn models(client: &Client, settings: &Value, secret: &str) -> Result<Value, String> {
    let url = base_url(settings["url"].as_str().unwrap_or_default())?
        .join("models")
        .map_err(|_| "模型端点无效")?;
    let mut builder = client.get(url);
    if !secret.is_empty() {
        builder = builder.bearer_auth(secret);
    }
    let result = response_json(builder).await?;
    let data = result["data"]
        .as_array()
        .ok_or("供应商未返回 OpenAI 兼容模型列表")?;
    Ok(json!(data
        .iter()
        .filter_map(|v| v["id"].as_str())
        .take(5000)
        .collect::<Vec<_>>()))
}

// Protocol boundary. Unsupported devices expose no simulated health or capacity.
trait NasAdapter {
    async fn list(&self, target: Option<&str>) -> Result<Value, String>;
}

struct WebDav<'a> {
    client: &'a Client,
    root: Url,
    user: &'a str,
    secret: &'a str,
}

impl NasAdapter for WebDav<'_> {
    async fn list(&self, target: Option<&str>) -> Result<Value, String> {
        let url = match target {
            Some(path) => self.root.join(path).map_err(|_| "路径无效")?,
            None => self.root.clone(),
        };
        if !self.contains(&url) {
            return Err("路径不在此设备的根目录内".into());
        }
        let mut builder = self.client.request(Method::from_bytes(b"PROPFIND").unwrap(), url.clone())
            .header("Depth","1").header("Content-Type","application/xml; charset=utf-8")
            .body(r#"<?xml version="1.0"?><propfind xmlns="DAV:"><prop><resourcetype/><getcontentlength/><getlastmodified/><quota-used-bytes/><quota-available-bytes/></prop></propfind>"#);
        if !self.user.is_empty() || !self.secret.is_empty() {
            builder = builder.basic_auth(self.user, Some(self.secret));
        }
        let body = bytes(builder.send().await.map_err(network_error)?).await?;
        let xml = std::str::from_utf8(&body).map_err(|_| "设备未返回 UTF-8 XML")?;
        let doc = roxmltree::Document::parse(xml).map_err(|_| "无法读取设备目录")?;
        let mut files = Vec::new();
        let (mut used, mut available) = (None, None);
        for item in doc
            .descendants()
            .filter(|node| node.has_tag_name(("DAV:", "response")))
        {
            let find = |name| {
                item.descendants()
                    .find(|node| node.has_tag_name(("DAV:", name)))
                    .and_then(|node| node.text())
            };
            let Some(href) = find("href") else { continue };
            let Ok(entry) = url.join(href) else { continue };
            if !self.contains(&entry) {
                continue;
            }
            if entry.path().trim_end_matches('/') == url.path().trim_end_matches('/') {
                used = find("quota-used-bytes").and_then(|v| v.parse::<u64>().ok());
                available = find("quota-available-bytes").and_then(|v| v.parse::<u64>().ok());
                continue;
            }
            let folder = item
                .descendants()
                .any(|node| node.has_tag_name(("DAV:", "collection")));
            let name = entry
                .path()
                .trim_end_matches('/')
                .rsplit('/')
                .next()
                .unwrap_or("");
            files.push(json!({"name":name,"path":entry.path(),"folder":folder,"size":find("getcontentlength").and_then(|v|v.parse::<u64>().ok()),"modified":find("getlastmodified")}));
        }
        Ok(
            json!({"path":url.path(),"root":self.root.path(),"used":used,"available":available,"files":files}),
        )
    }
}

impl WebDav<'_> {
    fn contains(&self, url: &Url) -> bool {
        url.origin() == self.root.origin()
            && url.path().starts_with(self.root.path())
            && url.username().is_empty()
            && url.password().is_none()
            && url.query().is_none()
            && url.fragment().is_none()
            && !url.path().to_ascii_lowercase().contains("%2f")
            && !url.path().to_ascii_lowercase().contains("%5c")
    }
}

async fn nas(
    client: &Client,
    request: &Request,
    settings: &Value,
    secret: &str,
) -> Result<Value, String> {
    if settings["protocol"] != "webdav" {
        return Err("此设备协议已预留，V0.1.0 提供 WebDAV 目录读取".into());
    }
    WebDav {
        client,
        root: base_url(settings["url"].as_str().unwrap_or_default())?,
        user: settings["user"].as_str().unwrap_or_default(),
        secret,
    }
    .list(request.target.as_deref())
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_accepts_clean_tls_or_loopback_endpoints() {
        assert_eq!(
            base_url("https://example.org/v1").unwrap().as_str(),
            "https://example.org/v1/"
        );
        assert!(base_url("http://127.0.0.1:9000/v1").is_ok());
        for invalid in [
            "http://example.org",
            "file:///C:/",
            "https://user:secret@example.org/",
            "https://example.org/?key=secret",
        ] {
            assert!(base_url(invalid).is_err());
        }
    }
    #[test]
    fn rejects_cross_host_and_relative_escape_in_webdav() {
        let client = Client::new();
        let root = base_url("https://example.org/dav/").unwrap();
        let dav = WebDav {
            client: &client,
            root: root.clone(),
            user: "",
            secret: "",
        };
        assert!(dav.contains(&root.join("photos/").unwrap()));
        for remote in ["../private", "https://another.org/dav/", "/dav/%2fsecret"] {
            assert!(!dav.contains(&root.join(remote).unwrap()));
        }
    }
}
