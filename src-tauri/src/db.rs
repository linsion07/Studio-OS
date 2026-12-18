use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    path::Path,
    sync::{Arc, Mutex},
};
use tauri::State;

pub struct Database(Arc<Mutex<Connection>>);

#[derive(Serialize, Deserialize)]
pub struct Record {
    pub kind: String,
    pub id: String,
    pub data: Value,
}

impl Database {
    pub fn open(path: impl AsRef<Path>) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.busy_timeout(std::time::Duration::from_secs(4))?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "foreign_keys", "ON")?;
        let version: u32 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version == 0 {
            db.execute_batch(include_str!("schema.sql"))?;
        }
        if version <= 1 {
            db.execute_batch(include_str!("proposals/schema.sql"))?;
        }
        Ok(Self(Arc::new(Mutex::new(db))))
    }

    pub async fn run<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Connection) -> rusqlite::Result<T> + Send + 'static,
    ) -> Result<T, String> {
        let db = Arc::clone(&self.0);
        tauri::async_runtime::spawn_blocking(move || {
            let mut connection = db.lock().map_err(|_| "本地数据库暂不可用")?;
            f(&mut connection).map_err(|error| {
                match error {
                    rusqlite::Error::InvalidQuery => "记录仍有关联项或已发生变更，请检查后重试",
                    _ => "无法访问本地数据库，请检查磁盘空间和应用权限",
                }
                .to_string()
            })
        })
        .await
        .map_err(|_| "本地数据库操作已中断".to_string())?
    }
}

pub fn write_record(db: &Connection, record: &Record) -> rusqlite::Result<()> {
    db.execute(
        "INSERT INTO records(kind,id,data) VALUES (?1,?2,?3)
         ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data",
        params![record.kind, record.id, record.data.to_string()],
    )?;
    Ok(())
}

pub async fn connection(db: &Database, id: String) -> Result<Value, String> {
    db.run(move |conn| {
        let raw: Option<String> = conn
            .query_row(
                "SELECT data FROM records WHERE kind='connection' AND id=?1",
                [&id],
                |r| r.get(0),
            )
            .optional()?;
        raw.and_then(|v| serde_json::from_str(&v).ok())
            .ok_or(rusqlite::Error::InvalidQuery)
    })
    .await
}

#[tauri::command]
pub async fn workspace(db: State<'_, Database>) -> Result<Vec<Record>, String> {
    db.run(|conn| {
        let mut statement = conn.prepare("SELECT kind,id,data FROM records ORDER BY rowid")?;
        let records = statement
            .query_map([], |row| {
                let raw: String = row.get(2)?;
                let data = serde_json::from_str(&raw).map_err(|_| rusqlite::Error::InvalidQuery)?;
                Ok(Record {
                    kind: row.get(0)?,
                    id: row.get(1)?,
                    data,
                })
            })?
            .collect();
        records
    })
    .await
}

#[tauri::command]
pub async fn save_record(db: State<'_, Database>, record: Record) -> Result<(), String> {
    if !matches!(
        record.kind.as_str(),
        "project" | "task" | "asset" | "settings" | "notice"
    ) || record.id.len() > 100
        || !record.data.is_object()
        || record.data.to_string().len() > 64_000
    {
        return Err("记录格式无效".into());
    }
    db.run(move |conn| {
        let tx = conn.transaction()?;
        if matches!(record.kind.as_str(), "task" | "asset") {
            validate_link(&tx, &record.data, "projectId", "project")?;
        }
        if record.kind == "task" {
            validate_link(&tx, &record.data, "parentId", "task")?;
            let parent = record.data["parentId"].as_str().unwrap_or_default();
            if !parent.is_empty() {
                let valid: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM records WHERE kind='task' AND id=?1
                    AND COALESCE(json_extract(data,'$.parentId'),'')=''
                    AND COALESCE(json_extract(data,'$.projectId'),'')=?2
                    AND NOT EXISTS(SELECT 1 FROM records WHERE kind='task' AND json_extract(data,'$.parentId')=?3))",
                    params![parent, record.data["projectId"].as_str().unwrap_or_default(), record.id],
                    |r| r.get(0),
                )?;
                if !valid || parent == record.id { return Err(rusqlite::Error::InvalidQuery); }
            }
            let conflicting_child: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM records WHERE kind='task' AND json_extract(data,'$.parentId')=?1
                 AND COALESCE(json_extract(data,'$.projectId'),'')<>?2)",
                params![record.id, record.data["projectId"].as_str().unwrap_or_default()], |r| r.get(0),
            )?;
            if conflicting_child { return Err(rusqlite::Error::InvalidQuery); }
        }
        write_record(&tx, &record)?;
        tx.commit()
    }).await
}

fn validate_link(conn: &Connection, data: &Value, field: &str, kind: &str) -> rusqlite::Result<()> {
    if let Some(id) = data[field].as_str().filter(|id| !id.is_empty()) {
        let exists: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM records WHERE kind=?1 AND id=?2)",
            params![kind, id],
            |r| r.get(0),
        )?;
        if !exists {
            return Err(rusqlite::Error::InvalidQuery);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn delete_record(
    db: State<'_, Database>,
    kind: String,
    id: String,
) -> Result<(), String> {
    if !matches!(kind.as_str(), "task" | "asset" | "notice") {
        return Err("此类记录不支持直接删除".into());
    }
    db.run(move |conn| {
        let tx = conn.transaction()?;
        if kind == "task" {
            let children: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM records WHERE kind='task' AND json_extract(data,'$.parentId')=?1)",
                [&id], |r| r.get(0),
            )?;
            if children { return Err(rusqlite::Error::InvalidQuery); }
        }
        tx.execute("DELETE FROM records WHERE kind=?1 AND id=?2", params![kind,id])?;
        tx.commit()
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sqlite_records_survive_reopen_and_upsert() {
        let path = std::env::temp_dir().join(format!("studio-os-test-{}.db", std::process::id()));
        {
            let conn = Database::open(&path).unwrap();
            let conn = conn.0.lock().unwrap();
            for count in 1..=2 {
                write_record(
                    &conn,
                    &Record {
                        kind: "task".into(),
                        id: "test".into(),
                        data: serde_json::json!({"count":count}),
                    },
                )
                .unwrap();
            }
        }
        let db = Database::open(&path).unwrap();
        let value: i64 = db
            .0
            .lock()
            .unwrap()
            .query_row(
                "SELECT json_extract(data,'$.count') FROM records WHERE kind='task' AND id='test'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(value, 2);
        drop(db);
        std::fs::remove_file(path).unwrap();
    }
}
