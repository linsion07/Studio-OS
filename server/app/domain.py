"""Shared proposal domain rules, mirrored from src-tauri/src/proposals/model.rs.

Pure functions only: validation, normalization, the proposal state machine and
acceptance planning. Persistence, authentication and permissions live in main.py.
"""
from __future__ import annotations

import re
import unicodedata
from urllib.parse import urlsplit

CONTROL_EXEMPT = "\r\n\t"
IMAGE_PREFIX = "data:image/jpeg;base64,"
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_BASE64_RE = re.compile(r"^[A-Za-z0-9+/=]*$")


class DomainError(Exception):
    """Business error with a user-facing Chinese message."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _is_control(char: str) -> bool:
    return unicodedata.category(char) == "Cc" and char not in CONTROL_EXEMPT


def text(value: object, limit: int, required: bool = False) -> None:
    if not isinstance(value, str):
        raise DomainError("请检查必填字段及文本长度")
    if (
        (required and value.strip() == "")
        or len(value) > limit
        or any(_is_control(char) for char in value)
    ):
        raise DomainError("请检查必填字段及文本长度")


def _field_str(source: dict, key: str, default: str = "") -> str:
    value = source.get(key, default)
    if value is None:
        return default
    if not isinstance(value, str):
        raise DomainError("内容格式无效")
    return value


def _field_bool(source: dict, key: str, default: bool = False) -> bool:
    value = source.get(key, default)
    if not isinstance(value, bool):
        raise DomainError("内容格式无效")
    return value


def _field_int(source: dict, key: str, default: int = 0) -> int:
    value = source.get(key, default)
    if value is None:
        return default
    if isinstance(value, bool) or not isinstance(value, int):
        raise DomainError("内容格式无效")
    return value


def school_row(item: dict) -> dict:
    row = item.get("school")
    if row is None:
        return {}
    if not isinstance(row, dict) or not isinstance(row.get("quotes"), list) or len(row["quotes"]) != 3:
        raise DomainError("请核对报价")
    result = {}
    for key, limit in (("lab", 48), ("teacher", 48), ("course", 80), ("major", 80)):
        result[key] = _field_str(row, key)
        text(result[key], limit)
    result["quotes"] = []
    for quote in row["quotes"]:
        if not isinstance(quote, dict):
            raise DomainError("报价格式无效")
        entry = {"priceCents": _field_int(quote, "priceCents")}
        if not 0 <= entry["priceCents"] <= 100_000_000:
            raise DomainError("请核对单价")
        for key, limit in (("method", 20), ("manufacturer", 120), ("address", 1500), ("note", 300)):
            entry[key] = _field_str(quote, key)
            text(entry[key], limit)
        result["quotes"].append(entry)
    selected = _field_int(row, "selected")
    if not 0 <= selected < 3 or result["quotes"][selected]["priceCents"] != item.get("priceCents"):
        raise DomainError("请核对意向报价")
    result["selected"] = selected
    return {"school": result}


def normalize_content(raw: object) -> dict:
    if not isinstance(raw, dict):
        raise DomainError("内容格式无效")
    raw_materials = raw.get("materials", [])
    if raw_materials is None:
        raw_materials = []
    if not isinstance(raw_materials, list):
        raise DomainError("内容格式无效")
    raw_tags = raw.get("tags", [])
    if raw_tags is None:
        raw_tags = []
    if not isinstance(raw_tags, list):
        raise DomainError("内容格式无效")
    tags: list[str] = []
    for tag in raw_tags:
        if not isinstance(tag, str):
            raise DomainError("内容格式无效")
        cleaned = tag.strip()
        if cleaned and cleaned not in tags and len(tags) < 20:
            tags.append(cleaned)
    materials: list[dict] = []
    for item in raw_materials:
        if not isinstance(item, dict):
            raise DomainError("内容格式无效")
        materials.append(
            {
                **school_row(item),
                "id": _field_str(item, "id"),
                "name": _field_str(item, "name"),
                "brand": _field_str(item,"brand"), "reason": _field_str(item,"reason"),
                "specification": _field_str(item, "specification"),
                "model": _field_str(item, "model"),
                "unit": _field_str(item, "unit"),
                "quantityMilli": _field_int(item, "quantityMilli"),
                "priceCents": _field_int(item, "priceCents"),
                "purchaseChannel": _field_str(item, "purchaseChannel"),
                "url": _field_str(item, "url"),
                "image": _field_str(item, "image"),
                "alternativeTo": _field_str(item, "alternativeTo"),
                "alternative": _field_bool(item, "alternative"),
            }
        )
    seen: set[str] = set()
    for index, material in enumerate(materials):
        if material["id"].strip() == "":
            material["id"] = f"m{index}"
        base = material["id"].strip()
        candidate = base
        suffix = 1
        while candidate in seen:
            candidate = f"{base}-{index}-{suffix}"
            suffix += 1
        material["id"] = candidate
        seen.add(candidate)
    primary = {m["id"] for m in materials if not m["alternative"]}
    for material in materials:
        if material["alternative"]:
            if material["alternativeTo"] not in primary:
                material["alternativeTo"] = ""
        else:
            material["alternativeTo"] = ""
    return {
        "title": _field_str(raw, "title"),
        "background": _field_str(raw, "background"),
        "purpose": _field_str(raw, "purpose"),
        "necessity": _field_str(raw, "necessity"),
        "selectionRationale": _field_str(raw, "selectionRationale"),
        "expectedOutcome": _field_str(raw, "expectedOutcome"),
        "budgetNote": _field_str(raw, "budgetNote"),
        "notes": _field_str(raw, "notes"),
        "category": _field_str(raw, "category"),
        "tags": tags,
        "favorite": _field_bool(raw, "favorite"),
        "projectId": _field_str(raw, "projectId"),
        "materials": materials,
    }


def _valid_url(url: str) -> None:
    if not url:
        return
    if any(ord(char) < 0x20 or ord(char) == 0x7F or char.isspace() for char in url):
        raise DomainError("商品链接无效")
    try:
        parsed = urlsplit(url)
        if parsed.scheme == "" or parsed.hostname is None:
            raise DomainError("商品链接无效")
        _ = parsed.port
    except ValueError as error:
        raise DomainError("商品链接无效") from error
    if (
        parsed.scheme not in ("http", "https")
        or not parsed.hostname
        or (parsed.username or "") != ""
        or parsed.password is not None
        or len(url) > 1500
    ):
        raise DomainError("商品链接需使用 HTTP 或 HTTPS，且不能包含登录凭据")


def _validate_image(image: str) -> None:
    if not image:
        return
    if (
        len(image) > 220_000
        or not image.startswith(IMAGE_PREFIX)
        or not _BASE64_RE.fullmatch(image[len(IMAGE_PREFIX) :])
    ):
        raise DomainError("材料图片需要为压缩后的 JPEG")


def _validate_material(material: dict) -> None:
    text(material["id"], 60, False)
    text(material["brand"],80)
    text(material["reason"],500)
    text(material["name"], 140)
    text(material["specification"], 300, False)
    text(material["model"], 160, False)
    text(material["purchaseChannel"], 20, False)
    text(material["unit"], 16)
    quantity = material["quantityMilli"]
    price = material["priceCents"]
    if not (1 <= quantity <= 10_000_000) or not (0 <= price <= 100_000_000):
        raise DomainError("请核对材料数量和单价")
    _valid_url(material["url"])
    _validate_image(material["image"])


def validate_content(content: dict) -> None:
    text(content["title"], 140, True)
    text(content["background"], 4000, False)
    text(content["purpose"], 3200, False)
    text(content["necessity"], 3200, False)
    text(content["selectionRationale"], 3200, False)
    text(content["expectedOutcome"], 3200, False)
    text(content["budgetNote"], 1600, False)
    text(content["notes"], 1800, False)
    text(content["category"], 40, False)
    text(content["projectId"], 100, False)
    tags = content["tags"]
    if len(tags) > 20:
        raise DomainError("标签最多 20 个，每个不超过 24 个字符")
    for tag in tags:
        try:
            text(tag, 24, True)
        except DomainError as error:
            raise DomainError("标签最多 20 个，每个不超过 24 个字符") from error
    materials = content["materials"]
    if len(materials) > 60 or sum(len(m["image"]) for m in materials) > 3_000_000:
        raise DomainError("每个话题最多 60 项材料，图片合计最多约 2 MB")
    primary = {m["id"] for m in materials if not m["alternative"]}
    for material in materials:
        _validate_material(material)
        if (
            material["alternative"]
            and material["alternativeTo"] != ""
            and material["alternativeTo"] not in primary
        ):
            raise DomainError("备选商品需要关联一项采用材料")


def subtotal(material: dict) -> int:
    return (material["quantityMilli"] * material["priceCents"] + 500) // 1000


def budget_cents(content: dict) -> int:
    return sum(subtotal(m) for m in content["materials"] if not m["alternative"])


def alternatives_cents(content: dict) -> int:
    return sum(subtotal(m) for m in content["materials"] if m["alternative"])


def valid_date(value: object) -> bool:
    if not isinstance(value, str) or not _DATE_RE.fullmatch(value):
        return False
    year, month, day = (int(part) for part in value.split("-"))
    if month == 2:
        leap = year % 400 == 0 or (year % 4 == 0 and year % 100 != 0)
        max_day = 29 if leap else 28
    elif month in (4, 6, 9, 11):
        max_day = 30
    elif month in (1, 3, 5, 7, 8, 10, 12):
        max_day = 31
    else:
        max_day = 0
    return 1900 <= year <= 2100 and 1 <= day <= max_day


def editable(proposal: dict) -> bool:
    return proposal["status"] in ("draft", "returned")


def accepted_partner(proposal: dict) -> bool:
    partner = proposal.get("partner")
    return bool(partner) and partner.get("status") == "accepted"


def is_member(proposal: dict, role: str | None) -> bool:
    return role == "initiator" or (role == "partner" and accepted_partner(proposal))


def clear_confirmation(proposal: dict) -> None:
    proposal["authorConfirmed"] = False
    proposal["partnerConfirmed"] = False


def actor_name(proposal: dict, role: str) -> str:
    if role == "initiator":
        return proposal["author"]
    if role == "partner":
        partner = proposal.get("partner")
        return partner["name"] if partner else "协作者"
    return proposal["teacher"]


def _event(
    proposal: dict,
    role: str,
    kind: str,
    note: str,
    *,
    reply_to=None,
    score=None,
    reference=None,
    decision_date=None,
) -> dict:
    return {
        "version": proposal["version"],
        "revision": proposal["revision"],
        "at": proposal["updatedAt"],
        "actor": role,
        "name": actor_name(proposal, role),
        "kind": kind,
        "note": note,
        "replyTo": reply_to,
        "score": score,
        "reference": reference,
        "decisionDate": decision_date,
        "status": proposal["status"],
    }


def create_proposal(
    proposal_id: str,
    application_no: str,
    role: str,
    change: dict,
    now: int,
    author_id: str = "",
    teacher_id: str = "",
) -> tuple[dict, dict]:
    if role != "initiator":
        raise DomainError("只有普通成员可以创建采购话题", 403)
    if not isinstance(change, dict) or change.get("type") != "create":
        raise DomainError("话题不存在")
    author = _field_str(change, "author")
    teacher = _field_str(change, "teacher")
    text(author, 50, True)
    text(teacher, 50)
    if author.strip() == teacher.strip():
        raise DomainError("发起人与负责人老师需要分别登记")
    content = normalize_content(change.get("content"))
    validate_content(content)
    proposal = {
        "id": proposal_id,
        "applicationNo": application_no,
        "status": "draft",
        "version": 1,
        "revision": 1,
        "author": author.strip(),
        "authorId": author_id,
        "teacher": teacher.strip(),
        "teacherId": teacher_id,
        "partner": None,
        "authorConfirmed": False,
        "partnerConfirmed": False,
        "submittedRevision": None,
        "content": content,
        "links": {
            "projectId": content["projectId"],
            "taskId": "",
            "assetId": "",
            "nasPath": "",
        },
        "inboundAssets": [],
        "createdAt": now,
        "updatedAt": now,
    }
    event = _event(proposal, "initiator", "created", "")
    return proposal, event


def _strip_field(source: dict, key: str) -> str:
    value = source.get(key, "")
    if value is None:
        return ""
    if not isinstance(value, str):
        raise DomainError("内容格式无效")
    return value.strip()


def _change_bool(change: dict, key: str) -> bool:
    value = change.get(key)
    if not isinstance(value, bool):
        raise DomainError("提交内容格式无效")
    return value


def _change_str(change: dict, key: str, default: str = "") -> str:
    value = change.get(key, default)
    if value is None:
        return default
    if not isinstance(value, str):
        raise DomainError("提交内容格式无效")
    return value


def _change_int(change: dict, key: str, default: int = 0) -> int:
    value = change.get(key, default)
    if value is None:
        return default
    if isinstance(value, bool) or not isinstance(value, int):
        raise DomainError("提交内容格式无效")
    return value


def validate_acceptance(proposal: dict, items: object) -> None:
    if not isinstance(items, list):
        raise DomainError("提交内容格式无效")
    materials = proposal["content"]["materials"]
    seen: set[int] = set()
    for item in items:
        if not isinstance(item, dict):
            raise DomainError("提交内容格式无效")
        index = item.get("materialIndex")
        if isinstance(index, bool) or not isinstance(index, int):
            raise DomainError("入库材料索引无效")
        if index < 0 or index >= len(materials):
            raise DomainError("入库材料索引无效")
        material = materials[index]
        if material["alternative"]:
            raise DomainError("备选商品不能入库")
        if index in seen:
            raise DomainError("同一材料不能重复入库")
        seen.add(index)
        mode = item.get("mode")
        if not isinstance(mode, str):
            raise DomainError("入库方式无效")
        if mode == "new":
            text(_strip_field(item, "name"), 140, False)
            text(_strip_field(item, "category"), 40, False)
            text(_strip_field(item, "location"), 500, False)
        elif mode == "increment":
            asset_id = _strip_field(item, "assetId")
            if asset_id == "":
                raise DomainError("请选择要增加库存的资产")
            text(asset_id, 100, True)
        elif mode != "skip":
            raise DomainError("入库方式无效")
        raw_quantity = item.get("quantityMilli", 0)
        if raw_quantity is None:
            raw_quantity = 0
        if isinstance(raw_quantity, bool) or not isinstance(raw_quantity, int):
            raise DomainError("请核对入库数量")
        quantity = material["quantityMilli"] if raw_quantity == 0 else raw_quantity
        if not (1 <= quantity <= 10_000_000):
            raise DomainError("请核对入库数量")
    for index, material in enumerate(materials):
        if not material["alternative"] and index not in seen:
            raise DomainError("请为每项采用材料选择入库方式")


def display_qty(milli: int) -> str:
    if milli % 1000 == 0:
        return str(milli // 1000)
    whole = milli // 1000
    frac = f"{milli % 1000:03d}".rstrip("0")
    return f"{whole}.{frac}"


def _inbound_records(proposal: dict, items: list) -> list[dict]:
    records: list[dict] = []
    materials = proposal["content"]["materials"]
    for item in items:
        index = item["materialIndex"]
        material = materials[index]
        mode = item["mode"]
        if mode == "skip":
            continue
        raw_quantity = item.get("quantityMilli") or 0
        quantity = material["quantityMilli"] if raw_quantity == 0 else raw_quantity
        name = _strip_field(item, "name") or material["name"]
        asset_id = (
            f"asset-{proposal['id']}-{index}"
            if mode == "new"
            else _strip_field(item, "assetId")
        )
        records.append(
            {
                "assetId": asset_id,
                "name": name,
                "materialIndex": index,
                "mode": mode,
                "quantityMilli": quantity,
                "unit": material["unit"],
            }
        )
    return records


def advance(proposal: dict, role: str, change: object, now: int) -> dict:
    """Apply one change to the proposal in place and return the new event."""
    if not isinstance(change, dict):
        raise DomainError("提交内容格式无效")
    change_type = change.get("type")
    note = ""
    reply_to = None
    score = None
    reference = None
    decision_date = None
    member = is_member(proposal, role)
    denied = "当前身份或状态不能执行此操作"

    if change_type == "save":
        if not member:
            raise DomainError(denied, 403)
        if not editable(proposal):
            raise DomainError(denied)
        content = normalize_content(change.get("content"))
        validate_content(content)
        if content == proposal["content"]:
            raise DomainError("没有新的修改")
        if content["projectId"] != proposal["links"]["projectId"]:
            proposal["links"] = {
                "projectId": content["projectId"],
                "taskId": "",
                "assetId": "",
                "nasPath": "",
            }
        proposal["content"] = content
        proposal["revision"] += 1
        clear_confirmation(proposal)
        kind = "saved"
    elif change_type == "favorite":
        if not member:
            raise DomainError(denied, 403)
        favorite = _change_bool(change, "favorite")
        if proposal["content"]["favorite"] == favorite:
            raise DomainError("收藏状态未变化")
        proposal["content"]["favorite"] = favorite
        note = "收藏话题" if favorite else "取消收藏"
        kind = "favorited"
    elif change_type == "archiveTopic":
        if role != "initiator":
            raise DomainError(denied, 403)
        if not editable(proposal) and proposal["status"]!="submitted":
            raise DomainError(denied)
        proposal["status"] = "archived"
        note = "归档采购话题"
        kind = "topicArchived"
    elif change_type == "invite":
        if role != "initiator":
            raise DomainError(denied, 403)
        if not editable(proposal) or proposal.get("partner") is not None:
            raise DomainError(denied)
        name = _change_str(change, "name")
        text(name, 50, True)
        name = name.strip()
        if name == proposal["author"] or name == proposal["teacher"]:
            raise DomainError("请选择其他成员作为协作者")
        proposal["partner"] = {
            "accountId": _change_str(change, "accountId"),
            "name": name,
            "status": "pending",
        }
        clear_confirmation(proposal)
        note = f"邀请 {name}"
        kind = "invited"
    elif change_type == "removeInvite":
        if role != "initiator":
            raise DomainError(denied, 403)
        if not editable(proposal) or proposal.get("partner") is None:
            raise DomainError(denied)
        note = proposal["partner"]["name"]
        proposal["partner"] = None
        clear_confirmation(proposal)
        kind = "inviteRemoved"
    elif change_type == "respondInvite":
        if role != "partner":
            raise DomainError(denied, 403)
        if not editable(proposal):
            raise DomainError(denied)
        accept = _change_bool(change, "accept")
        partner = proposal.get("partner")
        if not partner or partner.get("status") != "pending":
            raise DomainError("没有待处理的邀请")
        partner["status"] = "accepted" if accept else "declined"
        kind = "inviteAccepted" if accept else "inviteDeclined"
    elif change_type == "comment":
        if not member:
            raise DomainError(denied, 403)
        if proposal["status"] == "archived":
            raise DomainError(denied)
        body = _change_str(change, "body")
        text(body, 1600, True)
        note = body.strip()
        reply_raw = change.get("replyTo")
        if reply_raw is not None:
            if isinstance(reply_raw, bool) or not isinstance(reply_raw, int):
                raise DomainError("提交内容格式无效")
            reply_to = reply_raw
        kind = "comment"
    elif change_type == "rate":
        if not member:
            raise DomainError(denied, 403)
        if proposal["status"] == "archived":
            raise DomainError(denied)
        rating = _change_int(change, "score")
        if not (1 <= rating <= 5):
            raise DomainError("评价分数必须在 1 至 5 之间")
        body = _change_str(change, "body")
        text(body, 600, False)
        note = body.strip()
        score = rating
        kind = "rating"
    elif change_type == "withdraw":
        key = "authorConfirmed" if role=="initiator" else "partnerConfirmed"
        if not member or not editable(proposal) or not proposal[key]:
            raise DomainError(denied,403)
        proposal[key]=False
        kind="withdrawn"
    elif change_type == "reopen":
        if role!="initiator" or proposal["status"]!="submitted":
            raise DomainError(denied,403)
        proposal.update(status="draft",revision=proposal["revision"]+1,submittedRevision=None)
        clear_confirmation(proposal)
        kind="reopened"
    elif change_type == "confirm":
        if not proposal["teacher"]:
            check_plan(proposal["content"])
        if not member:
            raise DomainError(denied, 403)
        if not editable(proposal):
            raise DomainError(denied)
        if proposal["teacher"] and not proposal["content"]["purpose"].strip() and not any(m.get("school") for m in proposal["content"]["materials"]):
            raise DomainError("请先填写采购用途和目的")
        partner = proposal.get("partner")
        if partner and partner.get("status") == "pending":
            raise DomainError("请等待协作者响应，或撤销邀请")
        if role == "initiator":
            if proposal["authorConfirmed"]:
                raise DomainError("当前版本已经确认")
            proposal["authorConfirmed"] = True
        elif role == "partner":
            if proposal["partnerConfirmed"]:
                raise DomainError("当前版本已经确认")
            proposal["partnerConfirmed"] = True
        else:
            raise DomainError(denied, 403)
        kind = "confirmed"
    elif change_type in ("submit","issue"):
        if change_type=="issue" or not proposal["teacher"]:
            check_plan(proposal["content"])
        if role != "initiator":
            raise DomainError(denied, 403)
        if not editable(proposal):
            raise DomainError(denied)
        partner = proposal.get("partner")
        if (
            not proposal["authorConfirmed"]
            or (accepted_partner(proposal) and not proposal["partnerConfirmed"])
            or (partner and partner.get("status") == "pending")
        ):
            raise DomainError("请完成当前版本所需的确认")
        proposal["submittedRevision"] = proposal["revision"]
        proposal["status"] = "submitted"
        kind = "issued" if change_type=="issue" else "submitted"
    elif change_type == "recordSchool":
        if role not in ("initiator", "teacher"):
            raise DomainError(denied, 403)
        if proposal["status"] not in ("submitted", "teacherApproved"):
            raise DomainError(denied)
        result = _change_str(change, "result")
        if result not in ("approved", "returned", "rejected"):
            raise DomainError("提交内容格式无效")
        body = _change_str(change, "note")
        document = _change_str(change, "reference")
        date_value = _change_str(change, "decisionDate")
        text(body, 1600, True)
        text(document, 180, False)
        if not valid_date(date_value):
            raise DomainError("请填写有效的学校审批日期")
        note = body.strip()
        reference = document.strip()
        decision_date = date_value
        if result == "approved":
            proposal["status"] = "schoolApproved"
            kind = "schoolApproved"
        elif result == "returned":
            proposal["status"] = "returned"
            proposal["revision"] += 1
            clear_confirmation(proposal)
            kind = "schoolReturned"
        else:
            proposal["status"] = "schoolRejected"
            kind = "schoolRejected"
    elif change_type == "updateLinks":
        if not member:
            raise DomainError(denied, 403)
        if proposal["status"] not in ("schoolApproved", "executing", "accepted"):
            raise DomainError(denied)
        raw_links = change.get("links")
        if not isinstance(raw_links, dict):
            raise DomainError("内容格式无效")
        links = {
            "projectId": _field_str(raw_links, "projectId"),
            "taskId": _field_str(raw_links, "taskId"),
            "assetId": _field_str(raw_links, "assetId"),
            "nasPath": _field_str(raw_links, "nasPath"),
        }
        text(links["projectId"], 100, False)
        text(links["taskId"], 100, False)
        text(links["assetId"], 100, False)
        text(links["nasPath"], 500, False)
        if links == proposal["links"]:
            raise DomainError("没有新的执行关联")
        proposal["links"] = links
        kind = "linked"
    elif change_type == "start":
        if not member:
            raise DomainError(denied, 403)
        if proposal["status"] != "schoolApproved":
            raise DomainError(denied)
        proposal["status"] = "executing"
        kind = "started"
    elif change_type == "accept":
        if not member:
            raise DomainError(denied, 403)
        if proposal["status"] != "executing":
            raise DomainError(denied)
        body = _change_str(change, "note")
        text(body, 1600, False)
        items = change.get("items", [])
        if items is None:
            items = []
        validate_acceptance(proposal, items)
        note = body.strip()
        proposal["inboundAssets"] = []
        proposal["status"] = "accepted"
        kind = "accepted"
        records = _inbound_records(proposal, items)
        proposal["inboundAssets"] = records
        if records:
            summary = "；".join(
                f"{r['name']} · {display_qty(r['quantityMilli'])} {r['unit']}" for r in records
            )
            note = f"{note}\n入库：{summary}" if note else f"入库：{summary}"
    elif change_type == "archive":
        if not member:
            raise DomainError(denied, 403)
        if proposal["status"] != "accepted":
            raise DomainError(denied)
        body = _change_str(change, "note")
        text(body, 1600, True)
        proposal["status"] = "archived"
        note = body.strip()
        kind = "archived"
    else:
        raise DomainError(denied)

    proposal["version"] += 1
    proposal["updatedAt"] = now
    return _event(
        proposal,
        role,
        kind,
        note,
        reply_to=reply_to,
        score=score,
        reference=reference,
        decision_date=decision_date,
    )

def check_plan(content):
    seen=set()
    for m in content["materials"]:
        if m["alternative"]:
            continue
        key=tuple(m.get(k,"").strip() for k in ("name","brand","specification","model"))
        if not key[0] or not m["unit"].strip() or not subtotal(m) or not any(key[2:]) or not (m["purchaseChannel"].strip() or m["url"]):
            raise DomainError("请补齐材料信息")
        key += tuple(m.get("school", {}).get(k, "") for k in ("teacher", "course", "lab"))
        if key in seen:
            raise DomainError("请合并重复商品")
        seen.add(key)
    if not seen:
        raise DomainError("请选择物料")
