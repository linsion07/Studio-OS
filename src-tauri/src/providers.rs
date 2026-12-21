use super::*;

const LIMIT: u8 = 16;

fn entry(slot: u8) -> Result<keyring::Entry, String> {
    if slot >= LIMIT {
        return Err("配置编号无效".into());
    }
    // Slot zero reads the original v0.7 credential without copying it.
    let name = if slot == 0 {
        "profile".to_string()
    } else {
        format!("profile-{slot}")
    };
    keyring::Entry::new(
        if cfg!(debug_assertions) {
            "Studio OS Product Reader Dev"
        } else {
            "Studio OS Product Reader"
        },
        &name,
    )
    .map_err(|_| "无法访问凭据管理器".into())
}
fn read(slot: u8) -> Result<Value, String> {
    match entry(slot)?.get_password() {
        Ok(s) => serde_json::from_str(&s).map_err(|_| "无法读取模型配置".into()),
        Err(keyring::Error::NoEntry) => Ok(Value::Null),
        _ => Err("无法访问凭据管理器".into()),
    }
}
pub async fn load(slot: u8) -> Result<Value, String> {
    let c = tauri::async_runtime::spawn_blocking(move || read(slot))
        .await
        .map_err(|_| "读取中断")??;
    endpoint(c["base"].as_str().ok_or("请先配置模型")?)?;
    Ok(c)
}
fn sanitized(slot: u8, c: &Value) -> Value {
    json!({"slot":slot,"base":c["base"],"model":c["model"],"name":c["name"].as_str().unwrap_or("原有配置"),
    "vision":c["vision"].as_str().unwrap_or("unknown"),"plain":c["plain"]==true,"usage":c["usage"]==true,
    "input":c["input"],"output":c["output"],"hasKey":c["key"].as_str().is_some_and(|s|!s.is_empty())})
}
fn prepare(old: &Value, v: &Value, listing: bool) -> Result<Value, String> {
    let base = v["base"]
        .as_str()
        .unwrap_or("")
        .trim()
        .trim_end_matches('/');
    endpoint(base)?;
    let model = v["model"].as_str().unwrap_or("").trim();
    let name = v["name"].as_str().unwrap_or("").trim();
    if (!listing && model.is_empty()) || model.len() > 200 || name.len() > 120 || base.len() > 600 {
        return Err("请检查名称、接口地址和模型 ID".into());
    }
    let mut key = v["key"].as_str().unwrap_or("").trim();
    if key.is_empty() && v["forget"] != true && old["base"] == base {
        key = old["key"].as_str().unwrap_or("")
    }
    let vision = match v["vision"].as_str() {
        Some("yes") => "yes",
        Some("no") => "no",
        _ => "unknown",
    };
    Ok(
        json!({"name":name,"base":base,"model":model,"key":key,"vision":vision,"plain":v["plain"]==true,
 "usage":v["usage"]==true,"input":v["input"].as_f64(),"output":v["output"].as_f64()}),
    )
}
#[tauri::command]
pub async fn model_profiles(slot: Option<u8>, update: Option<Value>) -> Result<Vec<Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if let (Some(i), Some(v)) = (slot, update) {
            let e = entry(i)?;
            if v["clear"] == true {
                e.delete_credential().map_err(|_| "无法移除配置")?;
            } else {
                let c = prepare(&read(i)?, &v, false)?;
                e.set_password(&c.to_string())
                    .map_err(|_| "无法保存到 Windows 凭据管理器，请检查配置长度")?;
            }
        }
        let mut out = Vec::new();
        for i in 0..LIMIT {
            let c = read(i)?;
            if c["model"].is_string() {
                out.push(sanitized(i, &c))
            }
        }
        Ok(out)
    })
    .await
    .map_err(|_| "模型配置任务中断")?
}
async fn inspect(slot: u8, update: Value, kind: String) -> Result<Value, String> {
    let listing = kind == "list";
    let c = tauri::async_runtime::spawn_blocking(move || prepare(&read(slot)?, &update, listing))
        .await
        .map_err(|_| "读取中断")??;
    let base = c["base"].as_str().ok_or("地址无效")?;
    let client = Client::builder()
        .timeout(Duration::from_secs(35))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(network_error)?;
    let mut req = if listing {
        client.get(format!("{base}/models"))
    } else {
        let input = if kind == "vision" {
            // Built-in sample, never read user media for the probe.
            json!([{"type":"text","text":"What color is this image? Answer with only the English color name."},{"type":"image_url","image_url":{"url":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAABWklEQVR4nO3OQQ0AMBAEofVv+iqDxzRBANvtk/wgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vwgzg/i/CDOD+L8IM4P4vyg7QFcqMOy4XplegAAAABJRU5ErkJggg=="}}])
        } else {
            json!("Reply with OK only.")
        };
        client
            .post(format!("{base}/chat/completions"))
            .json(&json!({"model":c["model"],"messages":[{"role":"user","content":input}]}))
    };
    if let Some(k) = c["key"].as_str().filter(|s| !s.is_empty()) {
        req = req.bearer_auth(k)
    }
    let start = Instant::now();
    let res = req.send().await.map_err(network_error)?;
    if !res.status().is_success() {
        return Err(format!(
            "HTTP {} · 请核对接口、模型权限和可用额度",
            res.status().as_u16()
        ));
    }
    let v: Value = serde_json::from_slice(&bytes(res).await?).map_err(|_| "服务没有返回 JSON")?;
    let ms = start.elapsed().as_millis();
    if listing {
        let mut ids: Vec<_> = v["data"]
            .as_array()
            .ok_or("请手动填写模型 ID")?
            .iter()
            .filter_map(|m| m["id"].as_str())
            .filter(|m| !m.is_empty() && m.len() <= 200)
            .take(2000)
            .collect();
        ids.sort_unstable();
        ids.dedup();
        if ids.is_empty() {
            return Err("未获取到模型，请手动填写 ID".into());
        }
        return Ok(json!({"ms":ms,"models":ids}));
    }
    let answer = v["choices"][0]["message"]["content"]
        .as_str()
        .unwrap_or("")
        .trim();
    if answer.is_empty() {
        return Err("未收到模型文字回复".into());
    }
    if kind == "vision"
        && !answer
            .trim_matches(|c: char| !c.is_alphabetic())
            .eq_ignore_ascii_case("green")
    {
        return Err("未识别出测试图颜色，视觉能力待核实".into());
    }
    Ok(json!({"ms":ms,"usage":v["usage"]}))
}
#[tauri::command]
pub async fn probe_model(
    services: State<'_, Services>,
    id: String,
    slot: u8,
    update: Value,
    kind: String,
) -> Result<Value, String> {
    let (tx, rx) = oneshot::channel();
    {
        let mut pending = services.pending.lock().map_err(|_| "服务繁忙")?;
        if pending.contains_key(&id) {
            return Err("请勿重复提交".into());
        }
        pending.insert(id.clone(), tx);
    }
    let result = tokio::select! {_=rx=>Err("已取消".into()),v=inspect(slot,update,kind)=>v};
    services.pending.lock().map_err(|_| "服务繁忙")?.remove(&id);
    result
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn legacy_and_secret_isolation() {
        let old = json!({"base":"https://a.example/v1","model":"a","key":"dummy"});
        let mut edit = json!({"base":"https://a.example/v1/","model":"b"});
        assert_eq!(prepare(&old, &edit, false).unwrap()["key"], "dummy");
        assert!(sanitized(0, &old).get("key").is_none());
        assert_eq!(sanitized(0, &old)["vision"], "unknown");
        edit["base"] = json!("https://b.example/v1");
        assert_eq!(prepare(&old, &edit, false).unwrap()["key"], "");
        edit["base"] = json!("http://remote.example");
        assert!(prepare(&old, &edit, false).is_err());
        assert!(entry(LIMIT).is_err())
    }
}
