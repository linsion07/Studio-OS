use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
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

fn migrate_v3(db: &mut Connection) -> rusqlite::Result<()> {
    let tx = db.transaction()?;
    let assets: Vec<(String, String)> = {
        let mut statement = tx.prepare("SELECT id,data FROM records WHERE kind='asset'")?;
        let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        let collected = rows.collect::<rusqlite::Result<Vec<_>>>()?;
        collected
    };
    for (index, (id, raw)) in assets.into_iter().enumerate() {
        let Ok(mut data) = serde_json::from_str::<Value>(&raw) else {
            continue;
        };
        let Some(object) = data.as_object_mut() else {
            continue;
        };
        let category = object
            .get("category")
            .and_then(|value| value.as_str())
            .unwrap_or("")
            .to_string();
        let physical = matches!(
            category.as_str(),
            "设备"
                | "工具"
                | "开发板"
                | "电子元器件"
                | "板材"
                | "耗材"
                | "实体资产"
                | "其他实体资产"
        );
        let mut changed = false;
        if object
            .get("kind")
            .and_then(|value| value.as_str())
            .map(|value| value.is_empty())
            .unwrap_or(true)
        {
            object.insert(
                "kind".into(),
                json!(if physical { "physical" } else { "digital" }),
            );
            changed = true;
        }
        for (key, value) in [
            ("quantityMilli", json!(1000)),
            ("unit", json!("件")),
            ("minStockMilli", json!(0)),
            ("status", json!("in_stock")),
            ("purchaseSource", json!("")),
            ("proposalId", json!("")),
            ("createdAt", json!(0)),
            ("updatedAt", json!(0)),
            ("history", json!([])),
        ] {
            if !object.contains_key(key) {
                object.insert(key.into(), value);
                changed = true;
            }
        }
        if object
            .get("assetNo")
            .and_then(|value| value.as_str())
            .map(|value| value.is_empty())
            .unwrap_or(true)
        {
            object.insert(
                "assetNo".into(),
                json!(format!("AST-LEGACY-{:04}", index + 1)),
            );
            changed = true;
        }
        if changed {
            tx.execute(
                "UPDATE records SET data=?1 WHERE kind='asset' AND id=?2",
                params![data.to_string(), id],
            )?;
        }
    }
    let proposals: Vec<(String, String)> = {
        let mut statement = tx.prepare("SELECT id,document FROM proposals")?;
        let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        let collected = rows.collect::<rusqlite::Result<Vec<_>>>()?;
        collected
    };
    for (id, raw) in proposals {
        let Ok(mut document) = serde_json::from_str::<Value>(&raw) else {
            continue;
        };
        let Some(object) = document.as_object_mut() else {
            continue;
        };
        let mut changed = false;
        if object
            .get("applicationNo")
            .and_then(|value| value.as_str())
            .map(|value| value.is_empty())
            .unwrap_or(true)
        {
            let suffix: String = object
                .get("id")
                .and_then(|value| value.as_str())
                .unwrap_or("topic")
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .take(8)
                .collect::<String>()
                .to_uppercase();
            object.insert("applicationNo".into(), json!(format!("CG-LEGACY-{suffix}")));
            changed = true;
        }
        for (key, value) in [
            ("authorId", json!("")),
            ("teacherId", json!("")),
            ("inboundAssets", json!([])),
        ] {
            if !object.contains_key(key) {
                object.insert(key.into(), value);
                changed = true;
            }
        }
        if let Some(content) = object
            .get_mut("content")
            .and_then(|value| value.as_object_mut())
        {
            for (key, value) in [
                ("background", json!("")),
                ("necessity", json!("")),
                ("selectionRationale", json!("")),
                ("expectedOutcome", json!("")),
                ("budgetNote", json!("")),
                ("category", json!("")),
                ("tags", json!([])),
                ("favorite", json!(false)),
            ] {
                if !content.contains_key(key) {
                    content.insert(key.into(), value);
                    changed = true;
                }
            }
            if let Some(materials) = content
                .get_mut("materials")
                .and_then(|value| value.as_array_mut())
            {
                for (index, material) in materials.iter_mut().enumerate() {
                    if let Some(fields) = material.as_object_mut() {
                        let mut material_changed = false;
                        if fields
                            .get("id")
                            .and_then(|value| value.as_str())
                            .map(|value| value.is_empty())
                            .unwrap_or(true)
                        {
                            fields.insert("id".into(), json!(format!("m{index}")));
                            material_changed = true;
                        }
                        for (key, value) in [("model", json!("")), ("alternativeTo", json!(""))] {
                            if !fields.contains_key(key) {
                                fields.insert(key.into(), value);
                                material_changed = true;
                            }
                        }
                        if material_changed {
                            changed = true;
                        }
                    }
                }
            }
        }
        if changed {
            tx.execute(
                "UPDATE proposals SET document=?1 WHERE id=?2",
                params![document.to_string(), id],
            )?;
        }
    }
    tx.pragma_update(None, "user_version", 3)?;
    tx.commit()
}

impl Database {
    pub fn open(path: impl AsRef<Path>) -> rusqlite::Result<Self> {
        let mut db = Connection::open(path)?;
        db.busy_timeout(std::time::Duration::from_secs(4))?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "foreign_keys", "ON")?;
        let mut version: u32 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version == 0 {
            db.execute_batch(include_str!("schema.sql"))?;
            version = 1;
        }
        if version <= 1 {
            db.execute_batch(include_str!("proposals/schema.sql"))?;
            version = 2;
        }
        if version <= 2 {
            migrate_v3(&mut db)?;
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
        || record.data.to_string().len() > 256_000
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
                if !valid || parent == record.id {
                    return Err(rusqlite::Error::InvalidQuery);
                }
            }
            let conflicting_child: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM records WHERE kind='task' AND json_extract(data,'$.parentId')=?1
                 AND COALESCE(json_extract(data,'$.projectId'),'')<>?2)",
                params![record.id, record.data["projectId"].as_str().unwrap_or_default()],
                |r| r.get(0),
            )?;
            if conflicting_child {
                return Err(rusqlite::Error::InvalidQuery);
            }
        }
        if record.kind == "asset" {
            let string = |key: &str, limit: usize| {
                record
                    .data
                    .get(key)
                    .and_then(|value| value.as_str())
                    .map(|value| value.chars().count() <= limit)
                    .unwrap_or(true)
            };
            if !string("name", 120)
                || !string("assetNo", 60)
                || !string("category", 40)
                || !string("unit", 16)
                || !string("location", 500)
                || !string("purchaseSource", 200)
                || !string("description", 5000)
            {
                return Err(rusqlite::Error::InvalidQuery);
            }
        }
        write_record(&tx, &record)?;
        tx.commit()
    })
    .await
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
                [&id],
                |r| r.get(0),
            )?;
            if children {
                return Err(rusqlite::Error::InvalidQuery);
            }
        }
        tx.execute(
            "DELETE FROM records WHERE kind=?1 AND id=?2",
            params![kind, id],
        )?;
        tx.commit()
    })
    .await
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
                        data: json!({"count":count}),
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

    #[test]
    fn legacy_records_migrate_without_data_loss() {
        let path =
            std::env::temp_dir().join(format!("studio-os-migrate-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(include_str!("schema.sql")).unwrap();
            conn.execute_batch(include_str!("proposals/schema.sql"))
                .unwrap();
            conn.execute(
                "INSERT INTO records(kind,id,data) VALUES('asset','legacy',?1)",
                [json!({
                    "id":"legacy","name":"旧资产","category":"代码仓库","tags":"旧标签",
                    "version":"1.0","description":"旧描述","location":"旧位置","github":"",
                    "nas":"","projectId":""
                })
                .to_string()],
            )
            .unwrap();
            let document = json!({
                "id":"topic-1","status":"draft","version":1,"revision":1,"author":"甲",
                "teacher":"乙","partner":null,"authorConfirmed":false,"partnerConfirmed":false,
                "submittedRevision":null,
                "content":{"title":"旧话题","purpose":"旧用途","notes":"旧备注","projectId":"",
                    "materials":[{"name":"旧材料","specification":"","unit":"个","quantityMilli":1000,"priceCents":1200,"url":"","image":"","alternative":false}]},
                "links":{"projectId":"","taskId":"","assetId":"","nasPath":""},
                "createdAt":1,"updatedAt":1
            })
            .to_string();
            conn.execute(
                "INSERT INTO proposals(id,title,author,teacher,partner,status,submitted,updated_at,budget_cents,document)
                 VALUES('topic-1','旧话题','甲','乙','','\"draft\"',0,1,1200,?1)",
                [document],
            )
            .unwrap();
        }
        let db = Database::open(&path).unwrap();
        let conn = db.0.lock().unwrap();
        let version: u32 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, 3);
        let asset: Value = serde_json::from_str(
            &conn
                .query_row(
                    "SELECT data FROM records WHERE kind='asset' AND id='legacy'",
                    [],
                    |row| row.get::<_, String>(0),
                )
                .unwrap(),
        )
        .unwrap();
        assert_eq!(asset["kind"], "digital");
        assert_eq!(asset["assetNo"], "AST-LEGACY-0001");
        assert_eq!(asset["quantityMilli"], 1000);
        assert_eq!(asset["name"], "旧资产");
        let proposal: Value = serde_json::from_str(
            &conn
                .query_row(
                    "SELECT document FROM proposals WHERE id='topic-1'",
                    [],
                    |row| row.get::<_, String>(0),
                )
                .unwrap(),
        )
        .unwrap();
        assert_eq!(proposal["applicationNo"], "CG-LEGACY-TOPIC1");
        assert_eq!(proposal["content"]["background"], "");
        assert_eq!(proposal["content"]["materials"][0]["id"], "m0");
        drop(conn);
        drop(db);
        let _ = std::fs::remove_file(path);
    }
}
