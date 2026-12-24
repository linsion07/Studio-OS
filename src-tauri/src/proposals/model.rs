use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    Initiator,
    Partner,
    Teacher,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Draft,
    Returned,
    Submitted,
    TeacherApproved,
    TeacherRejected,
    SchoolApproved,
    SchoolRejected,
    Executing,
    Accepted,
    Archived,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum InviteStatus {
    Pending,
    Accepted,
    Declined,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Invite {
    #[serde(default)]
    pub account_id: String,
    pub name: String,
    pub status: InviteStatus,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quote {
    pub price_cents: u64,
    pub method: String,
    pub manufacturer: String,
    pub address: String,
    pub note: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchoolRow {
    pub lab: String,
    pub course: String,
    pub teacher: String,
    pub major: String,
    pub selected: usize,
    pub quotes: Vec<Quote>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Material {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub school: Option<SchoolRow>,
    #[serde(default)]
    pub brand: String,
    #[serde(default)]
    pub reason: String,
    #[serde(default)]
    pub id: String,
    pub name: String,
    pub specification: String,
    #[serde(default)]
    pub model: String,
    pub unit: String,
    pub quantity_milli: u64,
    pub price_cents: u64,
    #[serde(default)]
    pub purchase_channel: String,
    pub url: String,
    pub image: String,
    #[serde(default)]
    pub alternative_to: String,
    pub alternative: bool,
}

impl Material {
    pub fn subtotal(&self) -> u64 {
        (self.quantity_milli * self.price_cents + 500) / 1000
    }

    fn validate(&self) -> Result<(), &'static str> {
        if let Some(row) = &self.school {
            text(&row.lab, 48, false)?;
            text(&row.course, 80, false)?;
            text(&row.teacher, 48, false)?;
            text(&row.major, 80, false)?;
            if row.quotes.len() != 3
                || row.selected >= 3
                || row.quotes[row.selected].price_cents != self.price_cents
            {
                return Err("请核对意向报价");
            }
            for q in &row.quotes {
                text(&q.method, 20, false)?;
                text(&q.address, 1500, false)?;
                text(&q.manufacturer, 120, false)?;
                text(&q.note, 300, false)?;
                if q.price_cents > 100_000_000 {
                    return Err("请核对单价");
                }
            }
        }
        text(&self.id, 60, false)?;
        text(&self.brand, 80, false)?;
        text(&self.reason, 500, false)?;
        text(&self.name, 140, false)?;
        text(&self.specification, 300, false)?;
        text(&self.model, 160, false)?;
        text(&self.purchase_channel, 20, false)?;
        text(&self.unit, 16, false)?;
        if !(1..=10_000_000).contains(&self.quantity_milli) || self.price_cents > 100_000_000 {
            return Err("请核对材料数量和单价");
        }
        if !self.url.is_empty() {
            let url = reqwest::Url::parse(&self.url).map_err(|_| "商品链接无效")?;
            if !matches!(url.scheme(), "https" | "http")
                || url.host().is_none()
                || !url.username().is_empty()
                || url.password().is_some()
                || self.url.len() > 1500
            {
                return Err("商品链接需使用 HTTP 或 HTTPS，且不能包含登录凭据");
            }
        }
        if !self.image.is_empty()
            && (self.image.len() > 220_000
                || !self.image.starts_with("data:image/jpeg;base64,")
                || !self.image.as_bytes()[23..]
                    .iter()
                    .all(|b| b.is_ascii_alphanumeric() || b"+/=".contains(b)))
        {
            return Err("材料图片需要为压缩后的 JPEG");
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Content {
    pub title: String,
    #[serde(default)]
    pub background: String,
    pub purpose: String,
    #[serde(default)]
    pub necessity: String,
    #[serde(default)]
    pub selection_rationale: String,
    #[serde(default)]
    pub expected_outcome: String,
    #[serde(default)]
    pub budget_note: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default)]
    pub project_id: String,
    pub materials: Vec<Material>,
}

impl Content {
    pub fn normalize(&mut self) {
        self.tags = self
            .tags
            .iter()
            .map(|tag| tag.trim().to_string())
            .filter(|tag| !tag.is_empty())
            .fold(Vec::new(), |mut tags, tag| {
                if !tags.contains(&tag) && tags.len() < 20 {
                    tags.push(tag);
                }
                tags
            });
        let mut seen = HashSet::new();
        for (index, material) in self.materials.iter_mut().enumerate() {
            if material.id.trim().is_empty() {
                material.id = format!("m{index}");
            }
            let base = material.id.trim().to_string();
            let mut candidate = base.clone();
            let mut suffix = 1;
            while seen.contains(&candidate) {
                candidate = format!("{base}-{index}-{suffix}");
                suffix += 1;
            }
            material.id = candidate.clone();
            seen.insert(candidate);
        }
        let primary: HashSet<String> = self
            .materials
            .iter()
            .filter(|m| !m.alternative)
            .map(|m| m.id.clone())
            .collect();
        for material in &mut self.materials {
            if material.alternative {
                if !primary.contains(&material.alternative_to) {
                    material.alternative_to.clear();
                }
            } else {
                material.alternative_to.clear();
            }
        }
    }

    fn validate(&self) -> Result<(), &'static str> {
        text(&self.title, 140, true)?;
        text(&self.background, 4000, false)?;
        text(&self.purpose, 3200, false)?;
        text(&self.necessity, 3200, false)?;
        text(&self.selection_rationale, 3200, false)?;
        text(&self.expected_outcome, 3200, false)?;
        text(&self.budget_note, 1600, false)?;
        text(&self.notes, 1800, false)?;
        text(&self.category, 40, false)?;
        text(&self.project_id, 100, false)?;
        if self.tags.len() > 20 || self.tags.iter().any(|tag| text(tag, 24, true).is_err()) {
            return Err("标签最多 20 个，每个不超过 24 个字符");
        }
        if self.materials.len() > 60
            || self.materials.iter().map(|m| m.image.len()).sum::<usize>() > 3_000_000
        {
            return Err("每个话题最多 60 项材料，图片合计最多约 2 MB");
        }
        let primary: HashSet<&str> = self
            .materials
            .iter()
            .filter(|m| !m.alternative)
            .map(|m| m.id.as_str())
            .collect();
        for material in &self.materials {
            material.validate()?;
            if material.alternative
                && !material.alternative_to.is_empty()
                && !primary.contains(material.alternative_to.as_str())
            {
                return Err("备选商品需要关联一项采用材料");
            }
        }
        Ok(())
    }

    fn check_plan(&self) -> Result<(), &'static str> {
        let mut seen = HashSet::new();
        for m in self.materials.iter().filter(|m| !m.alternative) {
            if m.name.trim().is_empty()
                || m.unit.trim().is_empty()
                || m.price_cents == 0
                || m.subtotal() == 0
                || (m.specification.trim().is_empty() && m.model.trim().is_empty())
                || (m.purchase_channel.trim().is_empty() && m.url.is_empty())
            {
                return Err("请补齐已选材料的名称、单位、金额、规格和来源");
            }
            if !seen.insert((
                m.name.trim(),
                m.brand.trim(),
                m.specification.trim(),
                m.model.trim(),
                m.school.as_ref().map(|r| (&r.teacher, &r.course, &r.lab)),
            )) {
                return Err("请合并重复商品");
            }
        }
        if seen.is_empty() {
            return Err("请选择物料");
        }
        Ok(())
    }
    pub fn budget_cents(&self) -> u64 {
        self.materials
            .iter()
            .filter(|m| !m.alternative)
            .map(Material::subtotal)
            .sum()
    }

    pub fn alternatives_cents(&self) -> u64 {
        self.materials
            .iter()
            .filter(|m| m.alternative)
            .map(Material::subtotal)
            .sum()
    }
}

#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Links {
    #[serde(default)]
    pub project_id: String,
    #[serde(default)]
    pub task_id: String,
    #[serde(default)]
    pub asset_id: String,
    #[serde(default)]
    pub nas_path: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InboundRecord {
    pub asset_id: String,
    pub name: String,
    pub material_index: u32,
    pub mode: String,
    pub quantity_milli: u64,
    pub unit: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboundItem {
    pub material_index: u32,
    pub mode: String,
    #[serde(default)]
    pub asset_id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub location: String,
    #[serde(default)]
    pub quantity_milli: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Proposal {
    pub id: String,
    #[serde(default)]
    pub application_no: String,
    pub status: Status,
    pub version: u32,
    pub revision: u32,
    pub author: String,
    #[serde(default)]
    pub author_id: String,
    pub teacher: String,
    #[serde(default)]
    pub teacher_id: String,
    pub partner: Option<Invite>,
    pub author_confirmed: bool,
    pub partner_confirmed: bool,
    pub submitted_revision: Option<u32>,
    pub content: Content,
    #[serde(default)]
    pub links: Links,
    #[serde(default)]
    pub inbound_assets: Vec<InboundRecord>,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    tag = "type"
)]
pub enum Change {
    Create {
        author: String,
        teacher: String,
        content: Content,
    },
    Save {
        content: Content,
    },
    Favorite {
        favorite: bool,
    },
    ArchiveTopic,
    Invite {
        name: String,
    },
    RemoveInvite,
    RespondInvite {
        accept: bool,
    },
    Comment {
        body: String,
        reply_to: Option<u32>,
    },
    Rate {
        score: u8,
        body: String,
    },
    Withdraw,
    Reopen,
    Issue,
    Confirm,
    Submit,
    RecordSchool {
        result: SchoolResult,
        note: String,
        reference: String,
        decision_date: String,
    },
    UpdateLinks {
        links: Links,
    },
    Start,
    Accept {
        note: String,
        #[serde(default)]
        items: Vec<InboundItem>,
    },
    Archive {
        note: String,
    },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SchoolResult {
    Approved,
    Returned,
    Rejected,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub version: u32,
    pub revision: u32,
    pub at: u64,
    pub actor: Role,
    pub name: String,
    pub kind: String,
    pub note: String,
    pub reply_to: Option<u32>,
    pub score: Option<u8>,
    pub reference: Option<String>,
    pub decision_date: Option<String>,
    pub status: Status,
}

fn text(value: &str, limit: usize, required: bool) -> Result<(), &'static str> {
    if (required && value.trim().is_empty())
        || value.chars().count() > limit
        || value
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\r' | '\n' | '\t'))
    {
        return Err("请检查必填字段及文本长度");
    }
    Ok(())
}

fn valid_date(value: &str) -> bool {
    let mut parts = value.split('-');
    let Some((year, month, day)) =
        parts
            .next()
            .zip(parts.next())
            .zip(parts.next())
            .and_then(|((y, m), d)| {
                Some((
                    y.parse::<i32>().ok()?,
                    m.parse::<u32>().ok()?,
                    d.parse::<u32>().ok()?,
                ))
            })
    else {
        return false;
    };
    let days = match month {
        4 | 6 | 9 | 11 => 30,
        2 if year % 400 == 0 || (year % 4 == 0 && year % 100 != 0) => 29,
        2 => 28,
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        _ => 0,
    };
    parts.next().is_none()
        && value.len() == 10
        && (1900..=2100).contains(&year)
        && (1..=days).contains(&day)
}

impl Proposal {
    pub fn create(
        id: String,
        application_no: String,
        role: Role,
        change: Change,
        now: u64,
    ) -> Result<(Self, Event), &'static str> {
        if role != Role::Initiator {
            return Err("只有普通成员可以创建采购话题");
        }
        let Change::Create {
            author,
            teacher,
            mut content,
        } = change
        else {
            return Err("话题不存在");
        };
        text(&author, 50, true)?;
        text(&teacher, 50, false)?;
        if author.trim() == teacher.trim() {
            return Err("发起人与负责人老师需要分别登记");
        }
        content.normalize();
        content.validate()?;
        let proposal = Self {
            id,
            application_no,
            status: Status::Draft,
            version: 1,
            revision: 1,
            author: author.trim().into(),
            author_id: String::new(),
            teacher: teacher.trim().into(),
            teacher_id: String::new(),
            partner: None,
            author_confirmed: false,
            partner_confirmed: false,
            submitted_revision: None,
            links: Links {
                project_id: content.project_id.clone(),
                ..Links::default()
            },
            content,
            inbound_assets: Vec::new(),
            created_at: now,
            updated_at: now,
        };
        let event = proposal.event(role, "created", String::new());
        Ok((proposal, event))
    }

    fn editable(&self) -> bool {
        matches!(self.status, Status::Draft | Status::Returned)
    }

    fn accepted_partner(&self) -> bool {
        self.partner
            .as_ref()
            .is_some_and(|p| p.status == InviteStatus::Accepted)
    }

    fn member(&self, role: Role) -> bool {
        role == Role::Initiator || (role == Role::Partner && self.accepted_partner())
    }

    fn clear_confirmation(&mut self) {
        self.author_confirmed = false;
        self.partner_confirmed = false;
    }

    fn validate_acceptance(&self, items: &[InboundItem]) -> Result<(), &'static str> {
        let mut seen = HashSet::new();
        for item in items {
            let index = item.material_index as usize;
            let material = self
                .content
                .materials
                .get(index)
                .ok_or("入库材料索引无效")?;
            if material.alternative {
                return Err("备选商品不能入库");
            }
            if !seen.insert(index) {
                return Err("同一材料不能重复入库");
            }
            match item.mode.as_str() {
                "new" => {
                    text(item.name.trim(), 140, false)?;
                    text(item.category.trim(), 40, false)?;
                    text(item.location.trim(), 500, false)?;
                }
                "increment" => {
                    if item.asset_id.trim().is_empty() {
                        return Err("请选择要增加库存的资产");
                    }
                    text(item.asset_id.trim(), 100, true)?;
                }
                "skip" => {}
                _ => return Err("入库方式无效"),
            }
            let quantity = if item.quantity_milli == 0 {
                material.quantity_milli
            } else {
                item.quantity_milli
            };
            if !(1..=10_000_000).contains(&quantity) {
                return Err("请核对入库数量");
            }
        }
        for (index, material) in self.content.materials.iter().enumerate() {
            if !material.alternative && !seen.contains(&index) {
                return Err("请为每项采用材料选择入库方式");
            }
        }
        Ok(())
    }

    fn event(&self, role: Role, kind: &str, note: String) -> Event {
        let name = match role {
            Role::Initiator => self.author.as_str(),
            Role::Partner => self.partner.as_ref().map_or("协作者", |p| &p.name),
            Role::Teacher => self.teacher.as_str(),
        };
        Event {
            version: self.version,
            revision: self.revision,
            at: self.updated_at,
            actor: role,
            name: name.into(),
            kind: kind.into(),
            note,
            reply_to: None,
            score: None,
            reference: None,
            decision_date: None,
            status: self.status,
        }
    }

    pub fn advance(&mut self, role: Role, change: Change, now: u64) -> Result<Event, &'static str> {
        let mut note = String::new();
        let mut reply_to = None;
        let mut score = None;
        let mut reference = None;
        let mut decision_date = None;
        let kind = match change {
            Change::Save { mut content } if self.editable() && self.member(role) => {
                content.normalize();
                content.validate()?;
                if content == self.content {
                    return Err("没有新的修改");
                }
                if content.project_id != self.links.project_id {
                    self.links = Links {
                        project_id: content.project_id.clone(),
                        ..Links::default()
                    };
                }
                self.content = content;
                self.revision += 1;
                self.clear_confirmation();
                "saved"
            }
            Change::Favorite { favorite } if self.member(role) => {
                if self.content.favorite == favorite {
                    return Err("收藏状态未变化");
                }
                self.content.favorite = favorite;
                note = if favorite {
                    "收藏话题".into()
                } else {
                    "取消收藏".into()
                };
                "favorited"
            }
            Change::ArchiveTopic
                if (self.editable() || self.status == Status::Submitted)
                    && role == Role::Initiator =>
            {
                self.status = Status::Archived;
                note = "归档采购话题".into();
                "topicArchived"
            }
            Change::Invite { name }
                if self.editable() && role == Role::Initiator && self.partner.is_none() =>
            {
                text(&name, 50, true)?;
                let name = name.trim();
                if name == self.author || name == self.teacher {
                    return Err("请选择其他成员作为协作者");
                }
                self.partner = Some(Invite {
                    account_id: String::new(),
                    name: name.into(),
                    status: InviteStatus::Pending,
                });
                self.clear_confirmation();
                note = format!("邀请 {name}");
                "invited"
            }
            Change::RemoveInvite
                if self.editable() && role == Role::Initiator && self.partner.is_some() =>
            {
                note = self.partner.take().expect("guarded invitation").name;
                self.clear_confirmation();
                "inviteRemoved"
            }
            Change::RespondInvite { accept } if self.editable() && role == Role::Partner => {
                let invite = self
                    .partner
                    .as_mut()
                    .filter(|p| p.status == InviteStatus::Pending)
                    .ok_or("没有待处理的邀请")?;
                invite.status = if accept {
                    InviteStatus::Accepted
                } else {
                    InviteStatus::Declined
                };
                if accept {
                    "inviteAccepted"
                } else {
                    "inviteDeclined"
                }
            }
            Change::Comment {
                body,
                reply_to: reply,
            } if self.status != Status::Archived && self.member(role) => {
                text(&body, 1600, true)?;
                note = body.trim().into();
                reply_to = reply;
                "comment"
            }
            Change::Rate {
                score: rating,
                body,
            } if self.status != Status::Archived && self.member(role) => {
                if !(1..=5).contains(&rating) {
                    return Err("评价分数必须在 1 至 5 之间");
                }
                text(&body, 600, false)?;
                note = body.trim().into();
                score = Some(rating);
                "rating"
            }
            Change::Withdraw if self.editable() && self.member(role) => {
                match role {
                    Role::Initiator if self.author_confirmed => self.author_confirmed = false,
                    Role::Partner if self.partner_confirmed => self.partner_confirmed = false,
                    _ => return Err("尚未确认"),
                }
                "withdrawn"
            }
            Change::Reopen if self.status == Status::Submitted && role == Role::Initiator => {
                self.status = Status::Draft;
                self.revision += 1;
                self.submitted_revision = None;
                self.clear_confirmation();
                "reopened"
            }
            Change::Confirm if self.editable() && self.member(role) => {
                if self.teacher.is_empty() {
                    self.content.check_plan()?;
                }
                if !self.teacher.is_empty()
                    && self.content.purpose.trim().is_empty()
                    && self.content.materials.iter().all(|m| m.school.is_none())
                {
                    return Err("请先填写采购用途和目的");
                }
                if self
                    .partner
                    .as_ref()
                    .is_some_and(|p| p.status == InviteStatus::Pending)
                {
                    return Err("请等待协作者响应，或撤销邀请");
                }
                match role {
                    Role::Initiator if !self.author_confirmed => self.author_confirmed = true,
                    Role::Partner if !self.partner_confirmed => self.partner_confirmed = true,
                    _ => return Err("当前版本已经确认"),
                }
                "confirmed"
            }
            action @ (Change::Submit | Change::Issue)
                if self.editable() && role == Role::Initiator =>
            {
                let issue = matches!(action, Change::Issue);
                if issue || self.teacher.is_empty() {
                    self.content.check_plan()?;
                }
                if !self.author_confirmed
                    || (self.accepted_partner() && !self.partner_confirmed)
                    || self
                        .partner
                        .as_ref()
                        .is_some_and(|p| p.status == InviteStatus::Pending)
                {
                    return Err("请完成当前版本所需的确认");
                }
                self.submitted_revision = Some(self.revision);
                self.status = Status::Submitted;
                if issue {
                    "issued"
                } else {
                    "submitted"
                }
            }
            Change::RecordSchool {
                result,
                note: body,
                reference: document,
                decision_date: date,
            } if matches!(self.status, Status::Submitted | Status::TeacherApproved)
                && matches!(role, Role::Initiator | Role::Teacher) =>
            {
                text(&body, 1600, true)?;
                text(&document, 180, false)?;
                if !valid_date(&date) {
                    return Err("请填写有效的学校审批日期");
                }
                note = body.trim().into();
                reference = Some(document.trim().into());
                decision_date = Some(date);
                match result {
                    SchoolResult::Approved => {
                        self.status = Status::SchoolApproved;
                        "schoolApproved"
                    }
                    SchoolResult::Returned => {
                        self.status = Status::Returned;
                        self.revision += 1;
                        self.clear_confirmation();
                        "schoolReturned"
                    }
                    SchoolResult::Rejected => {
                        self.status = Status::SchoolRejected;
                        "schoolRejected"
                    }
                }
            }
            Change::UpdateLinks { links }
                if matches!(
                    self.status,
                    Status::SchoolApproved | Status::Executing | Status::Accepted
                ) && self.member(role) =>
            {
                text(&links.project_id, 100, false)?;
                text(&links.task_id, 100, false)?;
                text(&links.asset_id, 100, false)?;
                text(&links.nas_path, 500, false)?;
                if links == self.links {
                    return Err("没有新的执行关联");
                }
                self.links = links;
                "linked"
            }
            Change::Start if self.status == Status::SchoolApproved && self.member(role) => {
                self.status = Status::Executing;
                "started"
            }
            Change::Accept { note: body, items }
                if self.status == Status::Executing && self.member(role) =>
            {
                text(&body, 1600, false)?;
                self.validate_acceptance(&items)?;
                note = body.trim().into();
                self.inbound_assets.clear();
                self.status = Status::Accepted;
                "accepted"
            }
            Change::Archive { note: body }
                if self.status == Status::Accepted && self.member(role) =>
            {
                text(&body, 1600, true)?;
                self.status = Status::Archived;
                note = body.trim().into();
                "archived"
            }
            _ => return Err("当前身份或状态不能执行此操作"),
        };
        self.version += 1;
        self.updated_at = now;
        let mut event = self.event(role, kind, note);
        event.reply_to = reply_to;
        event.score = score;
        event.reference = reference;
        event.decision_date = decision_date;
        Ok(event)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn content() -> Content {
        Content {
            title: "铝板采购".into(),
            background: "用于工作台结构件加工".into(),
            purpose: "加工底板".into(),
            necessity: "现有板材厚度不足".into(),
            selection_rationale: "对比后选择常规规格".into(),
            expected_outcome: "完成底板试制".into(),
            budget_note: "含运费".into(),
            notes: String::new(),
            category: "板材".into(),
            tags: vec![],
            favorite: false,
            project_id: String::new(),
            materials: Vec::new(),
        }
    }

    fn draft() -> Proposal {
        Proposal::create(
            "test-proposal".into(),
            "CG-TEST-001".into(),
            Role::Initiator,
            Change::Create {
                author: "学生".into(),
                teacher: "老师".into(),
                content: content(),
            },
            1,
        )
        .unwrap()
        .0
    }

    #[test]
    fn accepted_partner_and_saved_revision_require_both_confirmations() {
        let mut p = draft();
        p.advance(
            Role::Initiator,
            Change::Invite {
                name: "伙伴".into(),
            },
            2,
        )
        .unwrap();
        assert!(p.advance(Role::Initiator, Change::Confirm, 3).is_err());
        assert!(p
            .advance(Role::Teacher, Change::RespondInvite { accept: true }, 3)
            .is_err());
        p.advance(Role::Partner, Change::RespondInvite { accept: true }, 3)
            .unwrap();
        p.advance(Role::Initiator, Change::Confirm, 4).unwrap();
        p.advance(Role::Partner, Change::Confirm, 5).unwrap();
        let mut edit = content();
        edit.notes = "改用 18mm".into();
        p.advance(Role::Partner, Change::Save { content: edit }, 6)
            .unwrap();
        assert_eq!(p.revision, 2);
        assert!(!p.partner_confirmed && !p.author_confirmed);
        assert!(p.advance(Role::Initiator, Change::Submit, 7).is_err());
    }

    #[test]
    fn school_return_reopens_another_revision_and_locks_submissions() {
        let mut p = draft();
        p.advance(Role::Initiator, Change::Confirm, 2).unwrap();
        p.advance(Role::Initiator, Change::Submit, 3).unwrap();
        assert!(p
            .advance(Role::Initiator, Change::Save { content: content() }, 4)
            .is_err());
        p.advance(
            Role::Teacher,
            Change::RecordSchool {
                result: SchoolResult::Returned,
                note: "补规格".into(),
                reference: String::new(),
                decision_date: "2026-12-15".into(),
            },
            4,
        )
        .unwrap();
        assert_eq!(
            (p.status, p.revision, p.submitted_revision),
            (Status::Returned, 2, Some(1))
        );
        p.advance(Role::Initiator, Change::Confirm, 5).unwrap();
        p.advance(Role::Initiator, Change::Submit, 6).unwrap();
        assert_eq!(p.submitted_revision, Some(2));
        assert!(p.advance(Role::Initiator, Change::Start, 7).is_err());
        p.advance(
            Role::Initiator,
            Change::RecordSchool {
                result: SchoolResult::Approved,
                note: "学校批准".into(),
                reference: "2026-01".into(),
                decision_date: "2026-12-15".into(),
            },
            7,
        )
        .unwrap();
        p.advance(Role::Initiator, Change::Start, 8).unwrap();
        p.advance(
            Role::Initiator,
            Change::Accept {
                note: "验收入库".into(),
                items: vec![],
            },
            9,
        )
        .unwrap();
        assert_eq!(p.status, Status::Accepted);
        p.advance(
            Role::Initiator,
            Change::Archive {
                note: "验收入库".into(),
            },
            10,
        )
        .unwrap();
        assert_eq!(p.status, Status::Archived);
    }

    #[test]
    fn school_outcomes_follow_distinct_paths_and_legacy_statuses_stay_readable() {
        for result in [SchoolResult::Rejected, SchoolResult::Returned] {
            let mut proposal = draft();
            proposal
                .advance(Role::Initiator, Change::Confirm, 2)
                .unwrap();
            proposal
                .advance(Role::Initiator, Change::Submit, 3)
                .unwrap();
            let reopen = matches!(result, SchoolResult::Returned);
            proposal
                .advance(
                    Role::Teacher,
                    Change::RecordSchool {
                        result,
                        note: "校方批复".into(),
                        reference: String::new(),
                        decision_date: "2026-12-15".into(),
                    },
                    4,
                )
                .unwrap();
            assert_eq!(proposal.editable(), reopen);
            assert!(proposal.advance(Role::Initiator, Change::Start, 5).is_err());
        }
        let mut legacy = draft();
        legacy.status = Status::TeacherApproved;
        legacy.submitted_revision = Some(1);
        legacy
            .advance(
                Role::Initiator,
                Change::RecordSchool {
                    result: SchoolResult::Approved,
                    note: "旧数据继续登记".into(),
                    reference: String::new(),
                    decision_date: "2026-12-15".into(),
                },
                2,
            )
            .unwrap();
        assert_eq!(legacy.status, Status::SchoolApproved);
        let rejected = serde_json::to_string(&Status::TeacherRejected).unwrap();
        assert_eq!(rejected, "\"teacherRejected\"");
        assert_eq!(
            serde_json::from_str::<Status>(&rejected).unwrap(),
            Status::TeacherRejected
        );
        assert!(serde_json::from_str::<Change>(
            r#"{"type":"review","decision":"approve","note":""}"#
        )
        .is_err());
    }

    #[test]
    fn money_rounds_to_cents_and_excludes_alternatives() {
        let mut c = content();
        c.materials.push(Material {
            school: None,
            brand: String::new(),
            reason: String::new(),
            id: "a".into(),
            name: "板材".into(),
            specification: "18mm".into(),
            model: "B-18".into(),
            unit: "平方米".into(),
            quantity_milli: 1500,
            price_cents: 2555,
            purchase_channel: "网购".into(),
            url: String::new(),
            image: String::new(),
            alternative_to: String::new(),
            alternative: false,
        });
        let mut alternative = c.materials[0].clone();
        alternative.id = "b".into();
        alternative.alternative = true;
        alternative.alternative_to = "a".into();
        c.materials.push(alternative);
        assert_eq!(c.budget_cents(), 3833);
        assert_eq!(c.alternatives_cents(), 3833);
        assert!(c.validate().is_ok());
        c.materials[0].purchase_channel = "网".repeat(21);
        assert!(c.validate().is_err());
        c.materials[0].purchase_channel = "网购".into();
        assert!(valid_date("2028-02-29"));
        assert!(!valid_date("2026-02-29"));
    }

    #[test]
    fn favorite_and_archive_topic_preserve_confirmations() {
        let mut p = draft();
        p.advance(Role::Initiator, Change::Confirm, 2).unwrap();
        p.advance(Role::Initiator, Change::Favorite { favorite: true }, 3)
            .unwrap();
        assert!(p.author_confirmed);
        assert!(p.content.favorite);
        p.advance(Role::Initiator, Change::ArchiveTopic, 4).unwrap();
        assert_eq!(p.status, Status::Archived);
        assert!(p
            .advance(Role::Initiator, Change::Save { content: content() }, 5)
            .is_err());
    }

    #[test]
    fn acceptance_requires_every_adopted_material() {
        let mut c = content();
        c.materials.push(Material {
            school: None,
            brand: String::new(),
            reason: String::new(),
            id: "a".into(),
            name: "开发板".into(),
            specification: "ESP32".into(),
            model: "S3".into(),
            unit: "块".into(),
            quantity_milli: 2000,
            price_cents: 5000,
            purchase_channel: String::new(),
            url: String::new(),
            image: String::new(),
            alternative_to: String::new(),
            alternative: false,
        });
        let mut proposal = Proposal::create(
            "accept-test".into(),
            "CG-TEST-002".into(),
            Role::Initiator,
            Change::Create {
                author: "学生".into(),
                teacher: "老师".into(),
                content: c,
            },
            1,
        )
        .unwrap()
        .0;
        proposal
            .advance(Role::Initiator, Change::Confirm, 2)
            .unwrap();
        proposal
            .advance(Role::Initiator, Change::Submit, 3)
            .unwrap();
        proposal
            .advance(
                Role::Initiator,
                Change::RecordSchool {
                    result: SchoolResult::Approved,
                    note: "批准".into(),
                    reference: String::new(),
                    decision_date: "2026-12-15".into(),
                },
                4,
            )
            .unwrap();
        proposal.advance(Role::Initiator, Change::Start, 5).unwrap();
        assert!(proposal
            .advance(
                Role::Initiator,
                Change::Accept {
                    note: String::new(),
                    items: vec![]
                },
                6
            )
            .is_err());
        assert!(proposal
            .advance(
                Role::Initiator,
                Change::Accept {
                    note: String::new(),
                    items: vec![InboundItem {
                        material_index: 0,
                        mode: "increment".into(),
                        asset_id: String::new(),
                        name: String::new(),
                        category: String::new(),
                        location: String::new(),
                        quantity_milli: 0,
                    }],
                },
                6
            )
            .is_err());
        proposal
            .advance(
                Role::Initiator,
                Change::Accept {
                    note: "到货验收".into(),
                    items: vec![InboundItem {
                        material_index: 0,
                        mode: "new".into(),
                        asset_id: String::new(),
                        name: "开发板".into(),
                        category: "开发板".into(),
                        location: "A-01".into(),
                        quantity_milli: 0,
                    }],
                },
                7,
            )
            .unwrap();
        assert_eq!(proposal.status, Status::Accepted);
    }
}
