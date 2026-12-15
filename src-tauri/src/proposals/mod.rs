mod model;

use crate::db::Database;
use model::{Change, Content, Event, Proposal, Role, Status};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{
    fs::OpenOptions,
    io::Write,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

fn encode(value: &impl Serialize) -> rusqlite::Result<String> {
    serde_json::to_string(value).map_err(|_| rusqlite::Error::InvalidQuery)
}

fn decode<T: DeserializeOwned>(value: String) -> rusqlite::Result<T> {
    serde_json::from_str(&value).map_err(|_| rusqlite::Error::InvalidQuery)
}

fn load(db: &Connection, id: &str) -> rusqlite::Result<Option<Proposal>> {
    db.query_row("SELECT document FROM proposals WHERE id=?1", [id], |row| {
        decode(row.get(0)?)
    })
    .optional()
}

fn record_project(db: &Connection, kind: &str, id: &str) -> rusqlite::Result<Option<String>> {
    db.query_row(
        "SELECT COALESCE(json_extract(data,'$.projectId'),'') FROM records WHERE kind=?1 AND id=?2",
        params![kind, id],
        |row| row.get(0),
    )
    .optional()
}

fn project_exists(db: &Connection, id: &str) -> rusqlite::Result<bool> {
    Ok(id.is_empty() || record_project(db, "project", id)?.is_some())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    id: String,
    title: String,
    author: String,
    teacher: String,
    partner: String,
    status: Status,
    budget_cents: u64,
    updated_at: u64,
}

#[derive(Serialize)]
pub struct Queue {
    items: Vec<Summary>,
    total: u32,
}

#[tauri::command]
pub async fn proposal_list(
    db: State<'_, Database>,
    query: String,
    review: bool,
    page: u32,
) -> Result<Queue, String> {
    let query: String = query.trim().chars().take(140).collect();
    db.run(move |db| {
        let clause = "WHERE (?1='' OR instr(lower(title),lower(?1))>0 OR instr(lower(author),lower(?1))>0)
             AND (?2=0 OR (submitted=1 AND status<>'\"returned\"'))";
        let total = db.query_row(&format!("SELECT count(*) FROM proposals {clause}"), params![query,review], |r| r.get(0))?;
        let mut statement = db.prepare(&format!(
            "SELECT id,title,author,teacher,partner,status,budget_cents,updated_at FROM proposals {clause}
             ORDER BY CASE WHEN ?2=1 AND status='\"submitted\"' THEN 0 ELSE 1 END,updated_at DESC,id LIMIT 15 OFFSET ?3"
        ))?;
        let items = statement.query_map(params![query,review,u64::from(page.saturating_sub(1))*15], |r| {
            Ok(Summary {id:r.get(0)?,title:r.get(1)?,author:r.get(2)?,teacher:r.get(3)?,partner:r.get(4)?,
                status:decode(r.get(5)?)?,budget_cents:r.get(6)?,updated_at:r.get(7)?})
        })?.collect::<rusqlite::Result<_>>()?;
        Ok(Queue { items, total })
    }).await
}

#[derive(Serialize)]
pub struct Detail {
    proposal: Proposal,
    events: Vec<Event>,
    event_count: u32,
}

fn details(db: &Connection, proposal: Proposal, event_page: u32) -> rusqlite::Result<Detail> {
    let mut statement = db.prepare(
        "SELECT document FROM proposal_events WHERE proposal_id=?1 ORDER BY version DESC LIMIT 50 OFFSET ?2"
    )?;
    let events = statement
        .query_map(
            params![proposal.id, u64::from(event_page.saturating_sub(1)) * 50],
            |row| decode(row.get(0)?),
        )?
        .collect::<rusqlite::Result<_>>()?;
    let event_count = proposal.version;
    Ok(Detail {
        proposal,
        events,
        event_count,
    })
}

#[tauri::command]
pub async fn proposal_read(
    db: State<'_, Database>,
    id: String,
    event_page: u32,
) -> Result<Detail, String> {
    db.run(move |db| {
        details(
            db,
            load(db, &id)?.ok_or(rusqlite::Error::InvalidQuery)?,
            event_page,
        )
    })
    .await
}

#[tauri::command]
pub async fn proposal_snapshot(
    db: State<'_, Database>,
    id: String,
    revision: u32,
    submitted: bool,
) -> Result<Content, String> {
    db.run(move |db| {
        if submitted {
            let snapshot: Proposal = db.query_row(
                "SELECT document FROM proposal_submissions WHERE proposal_id=?1 AND revision=?2",
                params![id, revision],
                |r| decode(r.get(0)?),
            )?;
            Ok(snapshot.content)
        } else {
            db.query_row(
                "SELECT document FROM proposal_revisions WHERE proposal_id=?1 AND revision=?2",
                params![id, revision],
                |r| decode(r.get(0)?),
            )
        }
    })
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mutation {
    id: String,
    version: u32,
    role: Role,
    change: Change,
}

fn mutate(
    db: &mut Connection,
    mutation: Mutation,
    now: u64,
) -> rusqlite::Result<Result<Detail, &'static str>> {
    if mutation.id.is_empty()
        || mutation.id.len() > 100
        || !mutation
            .id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Ok(Err("提案编号无效"));
    }
    let tx = db.transaction()?;
    let current = load(&tx, &mutation.id)?;
    let mut previous_revision = 0;
    let (proposal, mut event) = if let Some(mut proposal) = current {
        if proposal.version != mutation.version {
            return Ok(Err("提案已被更新，请刷新后再操作"));
        }
        previous_revision = proposal.revision;
        let event = match proposal.advance(mutation.role, mutation.change, now) {
            Ok(event) => event,
            Err(error) => return Ok(Err(error)),
        };
        (proposal, event)
    } else {
        if mutation.version != 0 {
            return Ok(Err("提案不存在"));
        }
        match Proposal::create(mutation.id, mutation.role, mutation.change, now) {
            Ok(new) => new,
            Err(error) => return Ok(Err(error)),
        }
    };
    if let Some(reply_to) = event.reply_to {
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM proposal_events WHERE proposal_id=?1 AND version=?2 AND kind='comment')",
            params![proposal.id,reply_to], |r| r.get(0),
        )?;
        if !exists {
            return Ok(Err("找不到要回复的评论"));
        }
    }
    if proposal.revision != previous_revision && !project_exists(&tx, &proposal.content.project_id)?
    {
        return Ok(Err("所选项目已不存在"));
    }
    if event.kind == "linked" {
        if !proposal.links.asset_id.is_empty() {
            let physical: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM records WHERE kind='asset' AND id=?1 AND json_extract(data,'$.category')='实体资产')",
                [&proposal.links.asset_id], |row| row.get(0),
            )?;
            if !physical {
                return Ok(Err("请选择实体资产档案"));
            }
        }
        let links = &proposal.links;
        if !project_exists(&tx, &links.project_id)? {
            return Ok(Err("所选执行项目已不存在"));
        }
        for (kind, id) in [("task", &links.task_id), ("asset", &links.asset_id)] {
            if !id.is_empty() && record_project(&tx, kind, id)?.as_ref() != Some(&links.project_id)
            {
                return Ok(Err("关联的待办及资产必须属于同一项目，或均为独立记录"));
            }
        }
    }
    if event.kind == "linked" || event.kind == "archived" {
        let mut summary = Vec::new();
        for (kind, label, id) in [
            ("project", "项目", &proposal.links.project_id),
            ("task", "待办", &proposal.links.task_id),
            ("asset", "实体资产", &proposal.links.asset_id),
        ] {
            if id.is_empty() {
                continue;
            }
            let name: Option<String> = tx
                .query_row(
                    "SELECT json_extract(data,'$.name') FROM records WHERE kind=?1 AND id=?2",
                    params![kind, id],
                    |row| row.get(0),
                )
                .optional()?;
            let Some(name) = name else {
                return Ok(Err("执行记录已删除，请先更新提案关联"));
            };
            summary.push(format!("{label} · {name}"));
        }
        if !proposal.links.nas_path.is_empty() {
            summary.push(format!("NAS · {}", proposal.links.nas_path));
        }
        if !summary.is_empty() {
            if !event.note.is_empty() {
                event.note.push('\n');
            }
            event.note.push_str(&summary.join("　"));
        }
    }
    let document = encode(&proposal)?;
    tx.execute(
        "INSERT INTO proposals(id,title,author,teacher,partner,status,submitted,updated_at,budget_cents,document)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
         ON CONFLICT(id) DO UPDATE SET title=excluded.title,partner=excluded.partner,
         status=excluded.status,submitted=excluded.submitted,updated_at=excluded.updated_at,
         budget_cents=excluded.budget_cents,document=excluded.document",
        params![proposal.id,proposal.content.title,proposal.author,proposal.teacher,
            proposal.partner.as_ref().map_or("",|p| p.name.as_str()),encode(&proposal.status)?,
            proposal.submitted_revision.is_some(),proposal.updated_at,proposal.content.budget_cents(),document],
    )?;
    tx.execute(
        "INSERT INTO proposal_events VALUES(?1,?2,?3,?4)",
        params![proposal.id, event.version, event.kind, encode(&event)?],
    )?;
    if proposal.revision != previous_revision {
        tx.execute(
            "INSERT INTO proposal_revisions VALUES(?1,?2,?3)",
            params![proposal.id, proposal.revision, encode(&proposal.content)?],
        )?;
    }
    if event.kind == "submitted" {
        tx.execute(
            "INSERT INTO proposal_submissions VALUES(?1,?2,?3)",
            params![proposal.id, proposal.revision, document],
        )?;
    }
    let detail = details(&tx, proposal, 1)?;
    tx.commit()?;
    Ok(Ok(detail))
}

#[tauri::command]
pub async fn proposal_mutate(
    db: State<'_, Database>,
    mutation: Mutation,
) -> Result<Detail, String> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "系统时间无效")?
        .as_millis() as u64;
    db.run(move |db| mutate(db, mutation, now))
        .await?
        .map_err(str::to_string)
}

#[derive(Serialize)]
pub struct ExportContext {
    pub locked: Proposal,
    pub approval: Event,
}

#[tauri::command]
pub async fn proposal_export_context(
    db: State<'_, Database>,
    id: String,
) -> Result<ExportContext, String> {
    db.run(move |db| {
        let proposal = load(db, &id)?.ok_or(rusqlite::Error::InvalidQuery)?;
        if !matches!(proposal.status,Status::TeacherApproved | Status::SchoolApproved | Status::SchoolRejected | Status::Executing | Status::Archived) {
            return Ok(Err("当前版本需先经负责人老师审批"));
        }
        let revision = proposal.submitted_revision.ok_or(rusqlite::Error::InvalidQuery)?;
        let locked = db.query_row("SELECT document FROM proposal_submissions WHERE proposal_id=?1 AND revision=?2",
            params![id,revision], |r| decode(r.get(0)?))?;
        let approval: Event = db.query_row(
            "SELECT document FROM proposal_events WHERE proposal_id=?1 AND kind='teacherApproved' ORDER BY version DESC LIMIT 1",
            [&id], |r| decode(r.get(0)?),
        )?;
        if approval.revision != revision { return Ok(Err("找不到该版本的审批记录")); }
        Ok(Ok(ExportContext {locked,approval}))
    }).await?.map_err(str::to_string)
}

#[tauri::command]
pub async fn proposal_save_export(
    app: AppHandle,
    format: String,
    filename: String,
    bytes: Vec<u8>,
) -> Result<Option<String>, String> {
    let (label, magic): (&str, &[u8]) = match format.as_str() {
        "docx" => ("Word 文件", b"PK\x03\x04"),
        "pdf" => ("PDF 文件", b"%PDF-"),
        _ => return Err("不支持的导出格式".into()),
    };
    if !bytes.starts_with(magic) || bytes.len() > 24_000_000 {
        return Err("导出文件无效或超过 24 MB".into());
    }
    let safe: String = filename
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                '_'
            } else {
                c
            }
        })
        .take(90)
        .collect();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(chosen) = app
            .dialog()
            .file()
            .add_filter(label, &[&format])
            .set_file_name(format!("{safe}.{format}"))
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = chosen.into_path().map_err(|_| "无法读取选择的保存路径")?;
        if !path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case(&format))
        {
            return Err(format!("请选择 .{format} 文件"));
        }
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map_err(|error| {
                if error.kind() == std::io::ErrorKind::AlreadyExists {
                    "文件已存在，请另存为新名称".to_string()
                } else {
                    "无法创建导出文件，请检查保存目录的权限".to_string()
                }
            })?;
        if file
            .write_all(&bytes)
            .and_then(|_| file.sync_all())
            .is_err()
        {
            drop(file);
            let _ = std::fs::remove_file(&path);
            return Err("导出文件写入失败，请检查磁盘空间".into());
        }
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|_| "导出已中断".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sql_mutations_reject_stale_updates_and_keep_immutable_submission() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../schema.sql")).unwrap();
        conn.execute_batch(include_str!("schema.sql")).unwrap();
        let original = Content {
            title: "材料提案".into(),
            purpose: "进行试制".into(),
            notes: String::new(),
            project_id: String::new(),
            materials: vec![],
        };
        let mut apply = |version, role, change| {
            mutate(
                &mut conn,
                Mutation {
                    id: "sample".into(),
                    version,
                    role,
                    change,
                },
                123,
            )
            .unwrap()
        };
        apply(
            0,
            Role::Initiator,
            Change::Create {
                author: "发起人".into(),
                teacher: "老师".into(),
                content: original.clone(),
            },
        )
        .unwrap();
        assert!(apply(0, Role::Initiator, Change::Confirm).is_err());
        apply(1, Role::Initiator, Change::Confirm).unwrap();
        apply(2, Role::Initiator, Change::Submit).unwrap();
        apply(
            3,
            Role::Teacher,
            Change::Review {
                decision: model::ReviewDecision::Return,
                note: "补充规格".into(),
            },
        )
        .unwrap();
        let mut revised = original.clone();
        revised.notes = "改用其他尺寸".into();
        apply(4, Role::Initiator, Change::Save { content: revised }).unwrap();
        let old: Proposal = conn
            .query_row(
                "SELECT document FROM proposal_submissions WHERE revision=1",
                [],
                |r| decode(r.get(0)?),
            )
            .unwrap();
        assert_eq!(old.content, original);
        let current = load(&conn, "sample").unwrap().unwrap();
        assert_eq!(current.revision, 3);
        assert!(!current.author_confirmed);
    }
}
