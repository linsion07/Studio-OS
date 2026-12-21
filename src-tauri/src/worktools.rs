use crate::db::Database;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use tauri::State;

#[tauri::command]
pub async fn workspace_cache(
    db: State<'_, Database>,
    scope: String,
    data: Option<String>,
) -> Result<Option<String>, String> {
    if !matches!(scope.as_str(), "assistant" | "monitor" | "models")
        || data.as_ref().is_some_and(|s| s.len() > 4_000_000)
    {
        return Err("本地缓存超过限制，请清理历史".into());
    }
    db.run(move |conn|{
        conn.execute_batch("CREATE TABLE IF NOT EXISTS workspace_cache(scope TEXT PRIMARY KEY,data TEXT NOT NULL CHECK(json_valid(data)))")?;
        if let Some(text)=data {
            conn.execute("INSERT INTO workspace_cache(scope,data) VALUES (?1,?2) ON CONFLICT(scope) DO UPDATE SET data=excluded.data",params![scope,text])?;
            return Ok(None)
        }
        conn.query_row("SELECT data FROM workspace_cache WHERE scope=?1",[scope],|row|row.get(0)).optional()
    }).await
}

fn insert(conn: &mut Connection, items: &[Value]) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for asset in items {
        let id = asset["id"].as_str().ok_or(rusqlite::Error::InvalidQuery)?;
        if !id.starts_with("goods-")
            || id.len() > 100
            || asset["kind"] != "physical"
            || asset["status"] != "in_stock"
            || !asset["quantityMilli"]
                .as_u64()
                .is_some_and(|n| (1..=1_000_000_000).contains(&n))
            || !asset["name"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 120)
            || !asset["unit"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 16)
            || asset.to_string().len() > 256000
        {
            return Err(rusqlite::Error::InvalidQuery);
        }
        tx.execute(
            "INSERT INTO records(kind,id,data) VALUES ('asset',?1,?2)",
            params![id, asset.to_string()],
        )?;
    }
    tx.commit()
}

#[tauri::command]
pub async fn receive_goods(db: State<'_, Database>, items: Vec<Value>) -> Result<(), String> {
    if items.is_empty() || items.len() > 60 {
        return Err("每次可入库 1–60 项".into());
    }
    db.run(move |conn| insert(conn, &items)).await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn duplicate_rolls_back_batch() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("schema.sql")).unwrap();
        let item = serde_json::json!({"id":"goods-1","name":"板","unit":"块","quantityMilli":1000,"kind":"physical","status":"in_stock"});
        assert!(insert(&mut db, &[item.clone(), item.clone()]).is_err());
        insert(&mut db, &[item.clone()]).unwrap();
        assert!(insert(&mut db, &[item]).is_err());
    }
}
