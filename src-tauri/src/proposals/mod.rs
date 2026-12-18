mod model;

use crate::db::{self, Database, Record};
use model::{Change, Content, Event, InboundItem, InboundRecord, Proposal, Role, Status};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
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

fn display_qty(milli: u64) -> String {
    if milli % 1000 == 0 {
        format!("{}", milli / 1000)
    } else {
        format!("{:.3}", milli as f64 / 1000.0)
            .trim_end_matches('0')
            .trim_end_matches('.')
            .to_string()
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    id: String,
    application_no: String,
    title: String,
    author: String,
    teacher: String,
    partner: String,
    status: Status,
    category: String,
    tags: Vec<String>,
    favorite: bool,
    budget_cents: u64,
    updated_at: u64,
}

#[derive(Serialize)]
pub struct Queue {
    items: Vec<Summary>,
    total: u32,
}

const LIST_CLAUSE: &str = "WHERE (?1='' OR instr(lower(title),lower(?1))>0 OR instr(lower(author),lower(?1))>0 OR instr(lower(teacher),lower(?1))>0 OR instr(lower(partner),lower(?1))>0 OR instr(lower(COALESCE(json_extract(document,'$.content.category'),'')),lower(?1))>0 OR instr(lower(COALESCE(json_extract(document,'$.content.tags'),'')),lower(?1))>0)
     AND (?2<>'favorite' OR COALESCE(json_extract(document,'$.content.favorite'),0)=1)
     AND (?2<>'archived' OR status='\"archived\"')
     AND (?2<>'review' OR status='\"submitted\"')";

#[tauri::command]
pub async fn proposal_list(
    db: State<'_, Database>,
    query: String,
    filter: Option<String>,
    page: u32,
    size: Option<u32>,
) -> Result<Queue, String> {
    let query: String = query.trim().chars().take(140).collect();
    let filter = filter.unwrap_or_else(|| "all".into());
    let size = size.unwrap_or(15).clamp(1, 100);
    db.run(move |db| {
        let total = db.query_row(
            &format!("SELECT count(*) FROM proposals {LIST_CLAUSE}"),
            params![query, filter],
            |r| r.get(0),
        )?;
        let mut statement = db.prepare(&format!(
            "SELECT id,COALESCE(json_extract(document,'$.applicationNo'),''),title,author,teacher,partner,
                    status,budget_cents,updated_at,COALESCE(json_extract(document,'$.content.category'),''),
                    COALESCE(json_extract(document,'$.content.tags'),'[]'),
                    COALESCE(json_extract(document,'$.content.favorite'),0)
             FROM proposals {LIST_CLAUSE}
             ORDER BY updated_at DESC,id LIMIT ?3 OFFSET ?4"
        ))?;
        let items = statement
            .query_map(
                params![query, filter, size, u64::from(page.saturating_sub(1)) * u64::from(size)],
                |r| {
                    let tags: String = r.get(10)?;
                    Ok(Summary {
                        id: r.get(0)?,
                        application_no: r.get(1)?,
                        title: r.get(2)?,
                        author: r.get(3)?,
                        teacher: r.get(4)?,
                        partner: r.get(5)?,
                        status: decode(r.get(6)?)?,
                        budget_cents: r.get(7)?,
                        updated_at: r.get(8)?,
                        category: r.get(9)?,
                        tags: serde_json::from_str(&tags).unwrap_or_default(),
                        favorite: r.get::<_, i64>(11)? != 0,
                    })
                },
            )?
            .collect::<rusqlite::Result<_>>()?;
        Ok(Queue { items, total })
    })
    .await
}

#[derive(Serialize)]
pub struct Detail {
    proposal: Proposal,
    events: Vec<Event>,
    event_count: u32,
}

fn details(db: &Connection, proposal: Proposal, event_page: u32) -> rusqlite::Result<Detail> {
    let mut statement = db.prepare(
        "SELECT document FROM proposal_events WHERE proposal_id=?1 ORDER BY version DESC LIMIT 50 OFFSET ?2",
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

fn next_asset_no(tx: &Connection) -> rusqlite::Result<String> {
    let date: String = tx.query_row("SELECT strftime('%Y%m%d','now','localtime')", [], |r| {
        r.get(0)
    })?;
    let mut seq: i64 = tx.query_row(
        "SELECT COALESCE(MAX(CAST(substr(json_extract(data,'$.assetNo'), -3) AS INTEGER)),0)+1
         FROM records WHERE kind='asset' AND json_extract(data,'$.assetNo') LIKE ?1",
        [format!("AST-{date}-%")],
        |r| r.get(0),
    )?;
    loop {
        let candidate = format!("AST-{date}-{seq:03}");
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM records WHERE kind='asset' AND json_extract(data,'$.assetNo')=?1)",
            [&candidate],
            |r| r.get(0),
        )?;
        if !exists {
            return Ok(candidate);
        }
        seq += 1;
    }
}

fn apply_inbound(
    tx: &Connection,
    proposal: &mut Proposal,
    event: &mut Event,
    items: &[InboundItem],
    now: u64,
) -> rusqlite::Result<Result<(), &'static str>> {
    let mut records: Vec<InboundRecord> = Vec::new();
    for item in items {
        let index = item.material_index as usize;
        let material = match proposal.content.materials.get(index) {
            Some(material) if !material.alternative => material.clone(),
            _ => return Ok(Err("入库材料无效")),
        };
        if item.mode == "skip" {
            continue;
        }
        let quantity = if item.quantity_milli == 0 {
            material.quantity_milli
        } else {
            item.quantity_milli
        };
        match item.mode.as_str() {
            "new" => {
                let asset_id = format!("asset-{}-{}", proposal.id, index);
                let exists: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM records WHERE kind='asset' AND id=?1)",
                    [&asset_id],
                    |r| r.get(0),
                )?;
                if exists {
                    return Ok(Err("该物料已入库，不能重复入库"));
                }
                let key = format!("{}:{}", proposal.id, index);
                let key_exists: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM records WHERE kind='asset' AND json_extract(data,'$.inboundKey')=?1)",
                    [&key],
                    |r| r.get(0),
                )?;
                if key_exists {
                    return Ok(Err("该物料已入库，不能重复入库"));
                }
                let name = if item.name.trim().is_empty() {
                    material.name.clone()
                } else {
                    item.name.trim().to_string()
                };
                let raw_category = item.category.trim();
                let category = if raw_category.is_empty() {
                    "耗材"
                } else {
                    raw_category
                };
                let physical = !matches!(
                    category,
                    "代码仓库" | "组件库" | "技术文档" | "其他数字资产"
                );
                let asset_no = next_asset_no(tx)?;
                let mut description = String::new();
                if !material.specification.is_empty() {
                    description.push_str(&format!("规格：{}", material.specification));
                }
                if !material.model.is_empty() {
                    if !description.is_empty() {
                        description.push(' ');
                    }
                    description.push_str(&format!("型号：{}", material.model));
                }
                let data = json!({
                    "id": asset_id,
                    "assetNo": asset_no,
                    "name": name,
                    "kind": if physical { "physical" } else { "digital" },
                    "category": category,
                    "tags": "",
                    "version": "",
                    "description": description,
                    "location": item.location.trim(),
                    "github": "",
                    "nas": "",
                    "projectId": "",
                    "quantityMilli": quantity,
                    "unit": material.unit,
                    "minStockMilli": 0,
                    "status": "in_stock",
                    "purchaseSource": format!("采购申请 {}", proposal.application_no),
                    "proposalId": proposal.id,
                    "inboundKey": key,
                    "createdAt": now,
                    "updatedAt": now,
                    "history": [{
                        "id": format!("h-{}", now),
                        "at": now,
                        "kind": "inbound",
                        "note": format!(
                            "采购验收入库 · {} · 数量 {} {}",
                            proposal.application_no,
                            display_qty(quantity),
                            material.unit
                        ),
                        "actor": event.name,
                        "proposalId": proposal.id,
                        "materialIndex": index,
                        "deltaMilli": quantity
                    }]
                });
                db::write_record(
                    tx,
                    &Record {
                        kind: "asset".into(),
                        id: asset_id.clone(),
                        data,
                    },
                )?;
                if proposal.links.asset_id.is_empty() {
                    proposal.links.asset_id = asset_id.clone();
                }
                records.push(InboundRecord {
                    asset_id,
                    name,
                    material_index: index as u32,
                    mode: "new".into(),
                    quantity_milli: quantity,
                    unit: material.unit.clone(),
                });
            }
            "increment" => {
                let asset_id = item.asset_id.trim().to_string();
                let raw: Option<String> = tx
                    .query_row(
                        "SELECT data FROM records WHERE kind='asset' AND id=?1",
                        [&asset_id],
                        |r| r.get(0),
                    )
                    .optional()?;
                let Some(raw) = raw else {
                    return Ok(Err("所选资产不存在或已删除"));
                };
                let mut data: Value =
                    serde_json::from_str(&raw).map_err(|_| rusqlite::Error::InvalidQuery)?;
                let duplicate = data
                    .get("history")
                    .and_then(|h| h.as_array())
                    .map(|entries| {
                        entries.iter().any(|entry| {
                            entry.get("proposalId").and_then(|v| v.as_str())
                                == Some(proposal.id.as_str())
                                && entry.get("materialIndex").and_then(|v| v.as_u64())
                                    == Some(index as u64)
                        })
                    })
                    .unwrap_or(false);
                if duplicate {
                    return Ok(Err("该物料已入库，不能重复入库"));
                }
                let current = data
                    .get("quantityMilli")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(1000);
                let next = current.saturating_add(quantity);
                if let Some(object) = data.as_object_mut() {
                    object.insert("quantityMilli".into(), json!(next));
                    object.insert("updatedAt".into(), json!(now));
                    if object.get("status").and_then(|v| v.as_str()) == Some("consumed") {
                        object.insert("status".into(), json!("in_stock"));
                    }
                    let empty_source = object
                        .get("purchaseSource")
                        .and_then(|v| v.as_str())
                        .map(|s| s.is_empty())
                        .unwrap_or(true);
                    if empty_source {
                        object.insert(
                            "purchaseSource".into(),
                            json!(format!("采购申请 {}", proposal.application_no)),
                        );
                    }
                    let empty_proposal = object
                        .get("proposalId")
                        .and_then(|v| v.as_str())
                        .map(|s| s.is_empty())
                        .unwrap_or(true);
                    if empty_proposal
                        && !proposal
                            .inbound_assets
                            .iter()
                            .any(|r| r.asset_id == asset_id)
                    {
                        object.insert("proposalId".into(), json!(proposal.id));
                    }
                }
                let entry = json!({
                    "id": format!("h-{}-{}", now, index),
                    "at": now,
                    "kind": "inbound",
                    "note": format!(
                        "采购验收入库（增加库存） · {} · 数量 +{} {}",
                        proposal.application_no,
                        display_qty(quantity),
                        material.unit
                    ),
                    "actor": event.name,
                    "proposalId": proposal.id,
                    "materialIndex": index,
                    "deltaMilli": quantity
                });
                if let Some(history) = data.get_mut("history").and_then(|h| h.as_array_mut()) {
                    history.push(entry);
                    if history.len() > 100 {
                        let overflow = history.len() - 100;
                        history.drain(0..overflow);
                    }
                } else if let Some(object) = data.as_object_mut() {
                    object.insert("history".into(), json!([entry]));
                }
                let name = data
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("资产")
                    .to_string();
                db::write_record(
                    tx,
                    &Record {
                        kind: "asset".into(),
                        id: asset_id.clone(),
                        data,
                    },
                )?;
                records.push(InboundRecord {
                    asset_id,
                    name,
                    material_index: index as u32,
                    mode: "increment".into(),
                    quantity_milli: quantity,
                    unit: material.unit.clone(),
                });
            }
            _ => return Ok(Err("入库方式无效")),
        }
    }
    proposal.inbound_assets = records.clone();
    if !records.is_empty() {
        let summary = records
            .iter()
            .map(|r| format!("{} · {} {}", r.name, display_qty(r.quantity_milli), r.unit))
            .collect::<Vec<_>>()
            .join("；");
        if !event.note.is_empty() {
            event.note.push('\n');
        }
        event.note.push_str(&format!("入库：{summary}"));
    }
    Ok(Ok(()))
}

fn add_notice(
    tx: &Connection,
    proposal: &Proposal,
    event: &Event,
    kind: &str,
    title: &str,
    body: String,
    role: &str,
) -> rusqlite::Result<()> {
    let id = format!("n-{}-{}", proposal.id, event.version);
    let truncate = |text: String, limit: usize| -> String {
        let mut result: String = text.chars().take(limit).collect();
        if result.chars().count() < text.chars().count() {
            result.push('…');
        }
        result
    };
    let data = json!({
        "id": id,
        "name": title,
        "date": "",
        "at": event.at,
        "kind": kind,
        "body": truncate(body, 400),
        "proposalId": proposal.id,
        "role": role,
        "read": false
    });
    db::write_record(
        tx,
        &Record {
            kind: "notice".into(),
            id,
            data,
        },
    )
}

fn notify(tx: &Connection, proposal: &Proposal, event: &Event) -> rusqlite::Result<()> {
    let title = proposal.content.title.clone();
    let amount = proposal.content.budget_cents() as f64 / 100.0;
    match event.kind.as_str() {
        "invited" => add_notice(
            tx,
            proposal,
            event,
            "invite",
            "协作邀请",
            format!("{} 邀请你协作采购话题「{}」", proposal.author, title),
            "partner",
        )?,
        "inviteAccepted" => add_notice(
            tx,
            proposal,
            event,
            "invite",
            "协作邀请已接受",
            format!("{} 已接受邀请，可共同编辑选材与预算。", event.name),
            "initiator",
        )?,
        "inviteDeclined" => add_notice(
            tx,
            proposal,
            event,
            "invite",
            "协作邀请被婉拒",
            format!("{} 婉拒了协作邀请。", event.name),
            "initiator",
        )?,
        "comment" => add_notice(
            tx,
            proposal,
            event,
            "comment",
            "新评论",
            format!("{} 在「{}」评论：{}", event.name, title, event.note),
            "all",
        )?,
        "rating" => add_notice(
            tx,
            proposal,
            event,
            "comment",
            "新评价",
            format!(
                "{} 对「{}」评价 {} 分：{}",
                event.name,
                title,
                event.score.unwrap_or(0),
                event.note
            ),
            "all",
        )?,
        "submitted" => add_notice(
            tx,
            proposal,
            event,
            "approval",
            "采购申报待审批",
            format!(
                "{} 提交了「{}」，申请金额 ¥{:.2}，请审批。",
                event.name, title, amount
            ),
            "teacher",
        )?,
        "teacherApproved" => add_notice(
            tx,
            proposal,
            event,
            "approval",
            "老师审批通过",
            format!(
                "{} 通过了「{}」，可生成正式采购申请 PDF 并登记学校审批结果。",
                event.name, title
            ),
            "initiator",
        )?,
        "teacherReturned" => add_notice(
            tx,
            proposal,
            event,
            "approval",
            "老师退回修改",
            format!("「{}」被退回修改：{}", title, event.note),
            "initiator",
        )?,
        "teacherRejected" => add_notice(
            tx,
            proposal,
            event,
            "approval",
            "老师已驳回",
            format!("「{}」被驳回：{}", title, event.note),
            "initiator",
        )?,
        "schoolApproved" => add_notice(
            tx,
            proposal,
            event,
            "approval",
            "学校审批已批准",
            format!("「{}」登记为学校批准：{}", title, event.note),
            "initiator",
        )?,
        "schoolReturned" => add_notice(
            tx,
            proposal,
            event,
            "approval",
            "学校要求补正",
            format!("「{}」登记为退回补正：{}", title, event.note),
            "initiator",
        )?,
        "schoolRejected" => add_notice(
            tx,
            proposal,
            event,
            "approval",
            "学校未批准",
            format!("「{}」登记为学校未批准：{}", title, event.note),
            "initiator",
        )?,
        "accepted" => add_notice(
            tx,
            proposal,
            event,
            "asset",
            "采购到货验收完成",
            format!("「{}」已完成验收入库。{}", title, event.note),
            "initiator",
        )?,
        _ => {}
    }
    Ok(())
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
        return Ok(Err("话题编号无效"));
    }
    let accept_plan = match &mutation.change {
        Change::Accept { items, .. } => Some(items.clone()),
        _ => None,
    };
    let tx = db.transaction()?;
    let current = load(&tx, &mutation.id)?;
    let mut previous_revision = 0;
    let (mut proposal, mut event) = if let Some(mut proposal) = current {
        if proposal.version != mutation.version {
            return Ok(Err("话题已被更新，请刷新后再操作"));
        }
        previous_revision = proposal.revision;
        let event = match proposal.advance(mutation.role, mutation.change, now) {
            Ok(event) => event,
            Err(error) => return Ok(Err(error)),
        };
        (proposal, event)
    } else {
        if mutation.version != 0 {
            return Ok(Err("话题不存在"));
        }
        let date: String =
            tx.query_row("SELECT strftime('%Y%m%d','now','localtime')", [], |r| {
                r.get(0)
            })?;
        let seq: i64 = tx.query_row("SELECT COUNT(*)+1 FROM proposals", [], |r| r.get(0))?;
        let application_no = format!("CG-{date}-{seq:03}");
        match Proposal::create(
            mutation.id,
            application_no,
            mutation.role,
            mutation.change,
            now,
        ) {
            Ok(new) => new,
            Err(error) => return Ok(Err(error)),
        }
    };
    if let Some(reply_to) = event.reply_to {
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM proposal_events WHERE proposal_id=?1 AND version=?2 AND kind='comment')",
            params![proposal.id, reply_to],
            |r| r.get(0),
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
            let exists: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM records WHERE kind='asset' AND id=?1)",
                [&proposal.links.asset_id],
                |row| row.get(0),
            )?;
            if !exists {
                return Ok(Err("请选择有效的资产档案"));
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
    if event.kind == "accepted" {
        let items = accept_plan.unwrap_or_default();
        if let Err(message) = apply_inbound(&tx, &mut proposal, &mut event, &items, now)? {
            return Ok(Err(message));
        }
    }
    if event.kind == "linked" || event.kind == "archived" {
        let mut summary = Vec::new();
        for (kind, label, id) in [
            ("project", "项目", &proposal.links.project_id),
            ("task", "待办", &proposal.links.task_id),
            ("asset", "资产", &proposal.links.asset_id),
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
                return Ok(Err("执行记录已删除，请先更新话题关联"));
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
        params![
            proposal.id,
            proposal.content.title,
            proposal.author,
            proposal.teacher,
            proposal.partner.as_ref().map_or("", |p| p.name.as_str()),
            encode(&proposal.status)?,
            proposal.submitted_revision.is_some(),
            proposal.updated_at,
            proposal.content.budget_cents(),
            document
        ],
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
    notify(&tx, &proposal, &event)?;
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
    pub approval: Option<Event>,
    pub draft: bool,
}

#[tauri::command]
pub async fn proposal_export_context(
    db: State<'_, Database>,
    id: String,
    draft: Option<bool>,
) -> Result<ExportContext, String> {
    db.run(move |db| {
        let proposal = load(db, &id)?.ok_or(rusqlite::Error::InvalidQuery)?;
        if draft.unwrap_or(false) {
            return Ok(Ok(ExportContext {
                locked: proposal,
                approval: None,
                draft: true,
            }));
        }
        let revision = proposal
            .submitted_revision
            .ok_or(rusqlite::Error::InvalidQuery)?;
        let locked: Proposal = db
            .query_row(
                "SELECT document FROM proposal_submissions WHERE proposal_id=?1 AND revision=?2",
                params![id, revision],
                |r| decode(r.get(0)?),
            )
            .optional()?
            .ok_or(rusqlite::Error::InvalidQuery)?;
        let approval: Option<Event> = db
            .query_row(
                "SELECT document FROM proposal_events
                 WHERE proposal_id=?1 AND kind='teacherApproved'
                   AND json_extract(document,'$.revision')=?2
                 ORDER BY version DESC LIMIT 1",
                params![id, revision],
                |r| decode(r.get(0)?),
            )
            .optional()?;
        let Some(approval) = approval else {
            return Ok(Err("当前版本尚未经负责人老师审批通过"));
        };
        Ok(Ok(ExportContext {
            locked,
            approval: Some(approval),
            draft: false,
        }))
    })
    .await?
    .map_err(str::to_string)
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

    fn content() -> Content {
        Content {
            title: "材料提案".into(),
            background: "实验室耗材补充".into(),
            purpose: "进行试制".into(),
            necessity: "现有库存不足".into(),
            selection_rationale: "价格与规格对比后选择".into(),
            expected_outcome: "完成样机".into(),
            budget_note: "预算含运费".into(),
            notes: String::new(),
            category: "电子元器件".into(),
            tags: vec!["试制".into()],
            favorite: false,
            project_id: String::new(),
            materials: vec![],
        }
    }

    fn setup() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../schema.sql")).unwrap();
        conn.execute_batch(include_str!("schema.sql")).unwrap();
        conn
    }

    #[test]
    fn sql_mutations_reject_stale_updates_and_keep_immutable_submission() {
        let mut conn = setup();
        let original = content();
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
        let notices: i64 = conn
            .query_row(
                "SELECT count(*) FROM records WHERE kind='notice'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(notices >= 2);
    }

    #[test]
    fn export_context_requires_teacher_approval_and_marks_draft() {
        let mut conn = setup();
        let original = content();
        let apply = |conn: &mut Connection, version, role, change| {
            mutate(
                conn,
                Mutation {
                    id: "export".into(),
                    version,
                    role,
                    change,
                },
                500,
            )
            .unwrap()
        };
        apply(
            &mut conn,
            0,
            Role::Initiator,
            Change::Create {
                author: "发起人".into(),
                teacher: "老师".into(),
                content: original,
            },
        )
        .unwrap();
        apply(&mut conn, 1, Role::Initiator, Change::Confirm).unwrap();
        apply(&mut conn, 2, Role::Initiator, Change::Submit).unwrap();
        // Draft context works before approval.
        let draft = conn
            .query_row(
                "SELECT document FROM proposal_submissions WHERE proposal_id='export' AND revision=1",
                [],
                |r| decode::<Proposal>(r.get(0)?),
            )
            .unwrap();
        assert_eq!(draft.revision, 1);
        let approval_count: i64 = conn
            .query_row(
                "SELECT count(*) FROM proposal_events WHERE proposal_id='export' AND kind='teacherApproved'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(approval_count, 0);
        apply(
            &mut conn,
            3,
            Role::Teacher,
            Change::Review {
                decision: model::ReviewDecision::Approve,
                note: "同意采购".into(),
            },
        )
        .unwrap();
        let approval: Event = conn
            .query_row(
                "SELECT document FROM proposal_events
                 WHERE proposal_id='export' AND kind='teacherApproved'
                   AND json_extract(document,'$.revision')=1",
                [],
                |r| decode(r.get(0)?),
            )
            .unwrap();
        assert_eq!(approval.revision, 1);
        assert_eq!(approval.note, "同意采购");
        let current = load(&conn, "export").unwrap().unwrap();
        assert_eq!(current.status, Status::TeacherApproved);
    }

    #[test]
    fn acceptance_creates_assets_and_increments_existing_inventory() {
        let mut conn = setup();
        let mut c = content();
        c.materials.push(model::Material {
            id: "m0".into(),
            name: "ESP32 开发板".into(),
            specification: "双核 WiFi".into(),
            model: "ESP32-S3".into(),
            unit: "块".into(),
            quantity_milli: 2000,
            price_cents: 5000,
            url: String::new(),
            image: String::new(),
            alternative_to: String::new(),
            alternative: false,
        });
        c.materials.push(model::Material {
            id: "m1".into(),
            name: "焊锡丝".into(),
            specification: "0.8mm".into(),
            model: "SN-08".into(),
            unit: "卷".into(),
            quantity_milli: 3000,
            price_cents: 2500,
            url: String::new(),
            image: String::new(),
            alternative_to: String::new(),
            alternative: false,
        });
        let existing = json!({
            "id": "old-solder", "assetNo": "AST-20260101-001", "name": "焊锡丝", "kind": "physical",
            "category": "耗材", "tags": "", "version": "", "description": "", "location": "A-01",
            "github": "", "nas": "", "projectId": "", "quantityMilli": 1000, "unit": "卷",
            "minStockMilli": 0, "status": "in_stock", "purchaseSource": "", "proposalId": "",
            "createdAt": 1, "updatedAt": 1, "history": []
        });
        db::write_record(
            &conn,
            &Record {
                kind: "asset".into(),
                id: "old-solder".into(),
                data: existing,
            },
        )
        .unwrap();
        fn apply(
            conn: &mut Connection,
            version: u32,
            role: Role,
            change: Change,
        ) -> Result<Detail, &'static str> {
            mutate(
                conn,
                Mutation {
                    id: "accept".into(),
                    version,
                    role,
                    change,
                },
                900,
            )
            .unwrap()
        }
        apply(
            &mut conn,
            0,
            Role::Initiator,
            Change::Create {
                author: "成员".into(),
                teacher: "老师".into(),
                content: c,
            },
        )
        .unwrap();
        apply(&mut conn, 1, Role::Initiator, Change::Confirm).unwrap();
        apply(&mut conn, 2, Role::Initiator, Change::Submit).unwrap();
        apply(
            &mut conn,
            3,
            Role::Teacher,
            Change::Review {
                decision: model::ReviewDecision::Approve,
                note: String::new(),
            },
        )
        .unwrap();
        apply(
            &mut conn,
            4,
            Role::Initiator,
            Change::RecordSchool {
                result: model::SchoolResult::Approved,
                note: "学校批准".into(),
                reference: "2026-01".into(),
                decision_date: "2026-12-15".into(),
            },
        )
        .unwrap();
        apply(&mut conn, 5, Role::Initiator, Change::Start).unwrap();
        let detail = apply(
            &mut conn,
            6,
            Role::Initiator,
            Change::Accept {
                note: "到货验收".into(),
                items: vec![
                    InboundItem {
                        material_index: 0,
                        mode: "new".into(),
                        asset_id: String::new(),
                        name: "ESP32 开发板".into(),
                        category: "开发板".into(),
                        location: "B-02".into(),
                        quantity_milli: 0,
                    },
                    InboundItem {
                        material_index: 1,
                        mode: "increment".into(),
                        asset_id: "old-solder".into(),
                        name: String::new(),
                        category: String::new(),
                        location: String::new(),
                        quantity_milli: 0,
                    },
                ],
            },
        )
        .unwrap();
        assert_eq!(detail.proposal.status, Status::Accepted);
        assert_eq!(detail.proposal.inbound_assets.len(), 2);
        let created_id = format!("asset-accept-0");
        let created: Value = conn
            .query_row(
                "SELECT data FROM records WHERE kind='asset' AND id=?1",
                [&created_id],
                |r| {
                    serde_json::from_str(&r.get::<_, String>(0)?)
                        .map_err(|_| rusqlite::Error::InvalidQuery)
                },
            )
            .unwrap();
        assert_eq!(created["quantityMilli"], 2000);
        assert_eq!(created["category"], "开发板");
        assert_eq!(created["proposalId"], "accept");
        let solder: Value = conn
            .query_row(
                "SELECT data FROM records WHERE kind='asset' AND id='old-solder'",
                [],
                |r| {
                    serde_json::from_str(&r.get::<_, String>(0)?)
                        .map_err(|_| rusqlite::Error::InvalidQuery)
                },
            )
            .unwrap();
        assert_eq!(solder["quantityMilli"], 4000);
        assert_eq!(solder["history"].as_array().unwrap().len(), 1);
        // Archiving finishes the flow and a stale/duplicate acceptance is rejected.
        apply(
            &mut conn,
            7,
            Role::Initiator,
            Change::Archive {
                note: "验收入库完成".into(),
            },
        )
        .unwrap();
        assert!(apply(
            &mut conn,
            7,
            Role::Initiator,
            Change::Accept {
                note: String::new(),
                items: vec![],
            },
        )
        .is_err());
    }
}
