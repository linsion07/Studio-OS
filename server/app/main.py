"""Studio OS shared collaboration service (FastAPI + SQLite).

Run from the `server/` directory:
    uvicorn app.main:app --host 0.0.0.0 --port 8765
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Iterator

from fastapi import Body, Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import domain
from .domain import DomainError

APP_VERSION = "0.3.0"
TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000
PBKDF2_ITERATIONS = 210_000
USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,40}$")
TOPIC_ID_RE = re.compile(r"^[A-Za-z0-9-]{1,100}$")
DEFAULT_DB = Path(__file__).resolve().parent.parent / "data" / "studio.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta(
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('member','teacher')),
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS topics(
  id TEXT PRIMARY KEY,
  application_no TEXT NOT NULL UNIQUE,
  document TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS topic_events(
  topic_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  document TEXT NOT NULL,
  PRIMARY KEY(topic_id, version)
);
CREATE TABLE IF NOT EXISTS topic_revisions(
  topic_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  document TEXT NOT NULL,
  PRIMARY KEY(topic_id, revision)
);
CREATE TABLE IF NOT EXISTS topic_submissions(
  topic_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  document TEXT NOT NULL,
  PRIMARY KEY(topic_id, revision)
);
CREATE TABLE IF NOT EXISTS notifications(
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  read INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, at DESC);
CREATE TABLE IF NOT EXISTS operations(
  user_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, operation_id)
);
CREATE TABLE IF NOT EXISTS changes(
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_changes_topic ON changes(topic_id);
"""


def _now_ms() -> int:
    return int(time.time() * 1000)


def _dumps(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS
    )
    return "pbkdf2_sha256${}${}${}".format(
        PBKDF2_ITERATIONS,
        base64.b64encode(salt).decode("ascii"),
        base64.b64encode(digest).decode("ascii"),
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        algorithm, iterations, salt_b64, digest_b64 = stored.split("$")
        if algorithm != "pbkdf2_sha256":
            return False
        salt = base64.b64decode(salt_b64, validate=True)
        expected = base64.b64decode(digest_b64, validate=True)
        actual = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt, int(iterations)
        )
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def make_token(secret: bytes, user_id: str, now_ms: int) -> str:
    expires = now_ms + TOKEN_TTL_MS
    payload = f"{user_id}.{expires}.{secrets.token_urlsafe(12)}"
    data = payload.encode("utf-8")
    signature = hmac.new(secret, data, hashlib.sha256).digest()
    return f"{_b64url_encode(data)}.{_b64url_encode(signature)}"


def verify_token(secret: bytes, token: str, now_ms: int) -> str | None:
    parts = token.split(".")
    if len(parts) != 2:
        return None
    body, signature = parts
    try:
        data = _b64url_decode(body)
    except Exception:
        return None
    expected = _b64url_encode(hmac.new(secret, data, hashlib.sha256).digest())
    if not hmac.compare_digest(expected, signature):
        return None
    try:
        payload = data.decode("utf-8")
    except UnicodeDecodeError:
        return None
    bits = payload.rsplit(".", 2)
    if len(bits) != 3:
        return None
    user_id, expires_text, _nonce = bits
    try:
        expires = int(expires_text)
    except ValueError:
        return None
    if expires <= now_ms:
        return None
    return user_id


class Database:
    def __init__(self, path: str | Path):
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(
            self.path, check_same_thread=False, isolation_level=None
        )
        self.conn.row_factory = sqlite3.Row
        self.lock = threading.Lock()
        if self.path != ":memory:":
            self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA foreign_keys=ON")
        self.conn.executescript(SCHEMA)
        row = self.conn.execute(
            "SELECT value FROM meta WHERE key='token_secret'"
        ).fetchone()
        if row is None:
            secret_hex = secrets.token_hex(32)
            self.conn.execute(
                "INSERT INTO meta(key, value) VALUES('token_secret', ?)", (secret_hex,)
            )
            self.secret = bytes.fromhex(secret_hex)
        else:
            self.secret = bytes.fromhex(row["value"])

    @contextmanager
    def read(self) -> Iterator[sqlite3.Connection]:
        with self.lock:
            yield self.conn

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        with self.lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                yield self.conn
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise
            else:
                self.conn.execute("COMMIT")


def _public_user(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "username": row["username"],
        "displayName": row["display_name"],
        "role": row["role"],
    }


def _parse_json_object(raw: object) -> dict:
    if not isinstance(raw, dict):
        raise DomainError("提交内容格式无效")
    return raw


def _next_application_no(conn: sqlite3.Connection, now_ms: int) -> str:
    date_text = datetime.fromtimestamp(now_ms / 1000).strftime("%Y%m%d")
    seq = conn.execute("SELECT COUNT(*) FROM topics").fetchone()[0] + 1
    while True:
        candidate = f"CG-{date_text}-{seq:03d}"
        exists = conn.execute(
            "SELECT 1 FROM topics WHERE application_no=?", (candidate,)
        ).fetchone()
        if not exists:
            return candidate
        seq += 1


def _derive_role(proposal: dict, user_id: str) -> str | None:
    if proposal.get("authorId") and proposal["authorId"] == user_id:
        return "initiator"
    partner = proposal.get("partner")
    if partner and partner.get("accountId") and partner["accountId"] == user_id:
        return "partner"
    if proposal.get("teacherId") and proposal["teacherId"] == user_id:
        return "teacher"
    return None


def _detail(conn: sqlite3.Connection, proposal: dict, event_page: int = 1) -> dict:
    offset = (max(1, event_page) - 1) * 50
    rows = conn.execute(
        "SELECT document FROM topic_events WHERE topic_id=? ORDER BY version DESC LIMIT 50 OFFSET ?",
        (proposal["id"], offset),
    ).fetchall()
    events = [json.loads(row["document"]) for row in rows]
    return {
        "proposal": proposal,
        "events": events,
        "eventCount": proposal["version"],
    }


def _truncate_notice(value: str, limit: int = 400) -> str:
    if len(value) <= limit:
        return value
    return value[:limit] + "…"


def _add_notice(
    conn: sqlite3.Connection,
    proposal: dict,
    user_id: str,
    kind: str,
    title: str,
    body: str,
    at: int,
) -> None:
    conn.execute(
        "INSERT INTO notifications(id, user_id, kind, title, body, topic_id, at, read) VALUES(?,?,?,?,?,?,?,0)",
        (
            "n-" + uuid.uuid4().hex,
            user_id,
            kind,
            title,
            _truncate_notice(body),
            proposal["id"],
            at,
        ),
    )


def _actor_account(proposal: dict, role: str) -> str:
    if role == "initiator":
        return proposal.get("authorId") or ""
    if role == "partner":
        partner = proposal.get("partner") or {}
        return partner.get("accountId") or ""
    return proposal.get("teacherId") or ""


def _notify(conn: sqlite3.Connection, proposal: dict, event: dict, at: int) -> None:
    kind = event["kind"]
    title = proposal["content"]["title"]
    note = event["note"]
    actor_id = _actor_account(proposal, event["actor"])
    author_id = proposal.get("authorId") or ""
    teacher_id = proposal.get("teacherId") or ""
    partner = proposal.get("partner")
    partner_id = (
        partner.get("accountId") or ""
        if partner and partner.get("status") == "accepted"
        else ""
    )
    amount = domain.budget_cents(proposal["content"]) / 100

    def send(user_ids: list[str], nkind: str, ntitle: str, body: str) -> None:
        seen: set[str] = set()
        for uid in user_ids:
            if not uid or uid in seen or uid == actor_id:
                continue
            seen.add(uid)
            _add_notice(conn, proposal, uid, nkind, ntitle, body, at)

    if kind == "invited":
        target = (proposal.get("partner") or {}).get("accountId") or ""
        if target and target != actor_id:
            _add_notice(
                conn,
                proposal,
                target,
                "invite",
                "协作邀请",
                f"{proposal['author']} 邀请你协作采购话题「{title}」",
                at,
            )
    elif kind == "inviteAccepted":
        send(
            [author_id],
            "invite",
            "协作邀请已接受",
            f"{event['name']} 已接受邀请，可共同编辑选材与预算。",
        )
    elif kind == "inviteDeclined":
        send(
            [author_id],
            "invite",
            "协作邀请被婉拒",
            f"{event['name']} 婉拒了协作邀请。",
        )
    elif kind == "comment":
        send(
            [author_id, partner_id, teacher_id],
            "comment",
            "新评论",
            f"{event['name']} 在「{title}」评论：{note}",
        )
    elif kind == "rating":
        send(
            [author_id, partner_id, teacher_id],
            "comment",
            "新评价",
            f"{event['name']} 对「{title}」评价 {event.get('score') or 0} 分：{note}",
        )
    elif kind == "submitted":
        send(
            [teacher_id],
            "approval",
            "采购申报待审批",
            f"{event['name']} 提交了「{title}」，申请金额 ¥{amount:.2f}，请审批。",
        )
    elif kind == "teacherApproved":
        send(
            [author_id, partner_id],
            "approval",
            "老师审批通过",
            f"{event['name']} 通过了「{title}」，可生成正式采购申请 PDF 并登记学校审批结果。",
        )
    elif kind == "teacherReturned":
        send(
            [author_id, partner_id],
            "approval",
            "老师退回修改",
            f"「{title}」被退回修改：{note}",
        )
    elif kind == "teacherRejected":
        send(
            [author_id, partner_id],
            "approval",
            "老师已驳回",
            f"「{title}」被驳回：{note}",
        )
    elif kind == "schoolApproved":
        send(
            [author_id, partner_id, teacher_id],
            "approval",
            "学校审批已批准",
            f"「{title}」登记为学校批准：{note}",
        )
    elif kind == "schoolReturned":
        send(
            [author_id, partner_id, teacher_id],
            "approval",
            "学校要求补正",
            f"「{title}」登记为退回补正：{note}",
        )
    elif kind == "schoolRejected":
        send(
            [author_id, partner_id, teacher_id],
            "approval",
            "学校未批准",
            f"「{title}」登记为学校未批准：{note}",
        )
    elif kind == "accepted":
        send(
            [author_id, partner_id, teacher_id],
            "asset",
            "采购到货验收完成",
            f"「{title}」已完成验收入库。{note}",
        )


def _persist_topic(
    conn: sqlite3.Connection,
    proposal: dict,
    event: dict,
    previous_revision: int,
    is_create: bool,
    now: int,
) -> None:
    document = _dumps(proposal)
    if is_create:
        conn.execute(
            "INSERT INTO topics(id, application_no, document, updated_at) VALUES(?,?,?,?)",
            (proposal["id"], proposal["applicationNo"], document, now),
        )
    else:
        conn.execute(
            "UPDATE topics SET document=?, updated_at=? WHERE id=?",
            (document, now, proposal["id"]),
        )
    conn.execute(
        "INSERT INTO topic_events(topic_id, version, document) VALUES(?,?,?)",
        (proposal["id"], event["version"], _dumps(event)),
    )
    if proposal["revision"] != previous_revision:
        conn.execute(
            "INSERT OR REPLACE INTO topic_revisions(topic_id, revision, document) VALUES(?,?,?)",
            (proposal["id"], proposal["revision"], _dumps(proposal["content"])),
        )
    if event["kind"] == "submitted":
        conn.execute(
            "INSERT OR REPLACE INTO topic_submissions(topic_id, revision, document) VALUES(?,?,?)",
            (proposal["id"], proposal["revision"], document),
        )
    _notify(conn, proposal, event, now)
    conn.execute(
        "INSERT INTO changes(topic_id, at) VALUES(?,?)", (proposal["id"], now)
    )


def _resolve_invite(
    conn: sqlite3.Connection, proposal: dict, user: dict, change: dict
) -> dict:
    account_id = change.get("accountId")
    if not isinstance(account_id, str) or not account_id.strip():
        raise DomainError("请选择要邀请的同学")
    target = conn.execute(
        "SELECT id, username, display_name, role FROM users WHERE id=?",
        (account_id.strip(),),
    ).fetchone()
    if target is None:
        raise DomainError("找不到该成员账号")
    if (
        target["id"] == user["id"]
        or target["id"] == proposal.get("authorId")
        or target["id"] == proposal.get("teacherId")
    ):
        raise DomainError("请选择其他成员作为协作者")
    if target["role"] != "member":
        raise DomainError("请选择普通成员账号作为协作者")
    resolved = dict(change)
    resolved["accountId"] = target["id"]
    resolved["name"] = target["display_name"]
    return resolved


def create_app(db_path: str | Path | None = None) -> FastAPI:
    path = db_path or os.environ.get("STUDIO_OS_DB") or DEFAULT_DB
    db = Database(path)
    app = FastAPI(
        title="Studio OS Shared Service",
        version=APP_VERSION,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.db = db
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
        allow_credentials=False,
    )

    @app.exception_handler(DomainError)
    async def domain_error_handler(_request: Request, exc: DomainError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})

    def current_user(authorization: str | None = Header(default=None)) -> dict:
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="请先登录共享服务")
        token = authorization[7:].strip()
        if not token:
            raise HTTPException(status_code=401, detail="请先登录共享服务")
        user_id = verify_token(db.secret, token, _now_ms())
        if not user_id:
            raise HTTPException(status_code=401, detail="登录状态已失效，请重新登录")
        with db.read() as conn:
            row = conn.execute(
                "SELECT id, username, display_name, role FROM users WHERE id=?",
                (user_id,),
            ).fetchone()
        if row is None:
            raise HTTPException(status_code=401, detail="登录状态已失效，请重新登录")
        return _public_user(row)

    @app.get("/health")
    def health() -> dict:
        return {"ok": True, "service": "studio-os-shared", "version": APP_VERSION}

    @app.post("/api/auth/register", status_code=201)
    def register(body: dict = Body(...)) -> dict:
        body = _parse_json_object(body)
        username_raw = body.get("username")
        display_raw = body.get("displayName")
        password = body.get("password")
        role = body.get("role") or "member"
        if not isinstance(username_raw, str) or not USERNAME_RE.fullmatch(username_raw.strip()):
            raise DomainError("账号需为 3–40 位字母、数字、下划线、点或短横线")
        username = username_raw.strip()
        if not isinstance(password, str) or not (8 <= len(password) <= 128):
            raise DomainError("密码至少 8 位，最长 128 位")
        if role not in ("member", "teacher"):
            raise DomainError("角色无效")
        if not isinstance(display_raw, str):
            raise DomainError("请填写显示名称")
        display_name = display_raw.strip()
        domain.text(display_name, 50, True)
        now = _now_ms()
        user_id = "u-" + uuid.uuid4().hex[:16]
        password_hash = hash_password(password)
        with db.transaction() as conn:
            exists = conn.execute(
                "SELECT 1 FROM users WHERE username=? COLLATE NOCASE", (username,)
            ).fetchone()
            if exists:
                raise DomainError("账号已存在", 409)
            conn.execute(
                "INSERT INTO users(id, username, display_name, password_hash, role, created_at) VALUES(?,?,?,?,?,?)",
                (user_id, username, display_name, password_hash, role, now),
            )
        user = {
            "id": user_id,
            "username": username,
            "displayName": display_name,
            "role": role,
        }
        return {"token": make_token(db.secret, user_id, now), "user": user}

    @app.post("/api/auth/login")
    def login(body: dict = Body(...)) -> dict:
        body = _parse_json_object(body)
        username = body.get("username")
        password = body.get("password")
        if not isinstance(username, str) or not isinstance(password, str):
            raise HTTPException(status_code=401, detail="账号或密码错误")
        with db.read() as conn:
            row = conn.execute(
                "SELECT id, username, display_name, role, password_hash FROM users WHERE username=? COLLATE NOCASE",
                (username.strip(),),
            ).fetchone()
        if row is None or not verify_password(password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="账号或密码错误")
        now = _now_ms()
        user = _public_user(row)
        return {"token": make_token(db.secret, row["id"], now), "user": user}

    @app.get("/api/auth/me")
    def me(user: dict = Depends(current_user)) -> dict:
        return user

    @app.get("/api/users")
    def list_users(
        query: str = "",
        role: str = "",
        _user: dict = Depends(current_user),
    ) -> list[dict]:
        clauses: list[str] = []
        params: list[object] = []
        if role:
            clauses.append("role=?")
            params.append(role)
        needle = query.strip()
        if needle:
            clauses.append(
                "(instr(lower(username),lower(?))>0 OR instr(lower(display_name),lower(?))>0)"
            )
            params.extend([needle, needle])
        sql = "SELECT id, username, display_name, role FROM users"
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY CASE role WHEN 'member' THEN 0 ELSE 1 END, display_name COLLATE NOCASE, username LIMIT 100"
        with db.read() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [_public_user(row) for row in rows]

    @app.get("/api/topics")
    def list_topics(
        query: str = "",
        filter: str = "all",
        page: int = 1,
        size: int = 15,
        _user: dict = Depends(current_user),
    ) -> dict:
        needle = (query or "").strip()[:140].lower()
        size = max(1, min(100, size))
        page = max(1, page)
        with db.read() as conn:
            rows = conn.execute("SELECT document FROM topics").fetchall()
        items: list[dict] = []
        for row in rows:
            proposal = json.loads(row["document"])
            content = proposal["content"]
            partner = proposal.get("partner") or {}
            partner_name = partner.get("name", "")
            if filter == "favorite" and not content.get("favorite"):
                continue
            if filter == "archived" and proposal["status"] != "archived":
                continue
            if filter == "review" and proposal["status"] != "submitted":
                continue
            if needle:
                haystacks = (
                    content.get("title", ""),
                    proposal.get("author", ""),
                    proposal.get("teacher", ""),
                    partner_name,
                    content.get("category", ""),
                    json.dumps(content.get("tags", []), ensure_ascii=False),
                    proposal.get("applicationNo", ""),
                )
                if not any(needle in field.lower() for field in haystacks):
                    continue
            items.append(
                {
                    "id": proposal["id"],
                    "applicationNo": proposal.get("applicationNo", ""),
                    "title": content.get("title", ""),
                    "author": proposal.get("author", ""),
                    "teacher": proposal.get("teacher", ""),
                    "partner": partner_name,
                    "status": proposal["status"],
                    "category": content.get("category", ""),
                    "tags": content.get("tags", []),
                    "favorite": bool(content.get("favorite")),
                    "budgetCents": domain.budget_cents(content),
                    "updatedAt": proposal["updatedAt"],
                }
            )
        items.sort(key=lambda item: (-item["updatedAt"], item["id"]))
        total = len(items)
        start = (page - 1) * size
        return {"items": items[start : start + size], "total": total}

    @app.get("/api/topics/{topic_id}")
    def read_topic(
        topic_id: str,
        eventPage: int = 1,
        _user: dict = Depends(current_user),
    ) -> dict:
        with db.read() as conn:
            row = conn.execute(
                "SELECT document FROM topics WHERE id=?", (topic_id,)
            ).fetchone()
            if row is None:
                raise DomainError("话题不存在", 404)
            proposal = json.loads(row["document"])
            return _detail(conn, proposal, eventPage)

    @app.get("/api/topics/{topic_id}/snapshot")
    def snapshot(
        topic_id: str,
        revision: int,
        submitted: bool = False,
        _user: dict = Depends(current_user),
    ) -> dict:
        with db.read() as conn:
            if submitted:
                row = conn.execute(
                    "SELECT document FROM topic_submissions WHERE topic_id=? AND revision=?",
                    (topic_id, revision),
                ).fetchone()
                if row is None:
                    raise DomainError("找不到该版本快照", 404)
                return json.loads(row["document"])["content"]
            row = conn.execute(
                "SELECT document FROM topic_revisions WHERE topic_id=? AND revision=?",
                (topic_id, revision),
            ).fetchone()
            if row is None:
                raise DomainError("找不到该版本快照", 404)
            return json.loads(row["document"])

    @app.post("/api/topics/{topic_id}/changes")
    def change_topic(
        topic_id: str,
        body: dict = Body(...),
        user: dict = Depends(current_user),
    ) -> dict:
        if not TOPIC_ID_RE.fullmatch(topic_id):
            raise DomainError("话题编号无效")
        body = _parse_json_object(body)
        version = body.get("version")
        if isinstance(version, bool) or not isinstance(version, int) or version < 0:
            raise DomainError("提交内容格式无效")
        operation_id = body.get("operationId")
        if not isinstance(operation_id, str) or not operation_id.strip():
            raise DomainError("缺少操作编号")
        operation_id = operation_id.strip()
        if len(operation_id) > 100:
            raise DomainError("操作编号无效")
        change = body.get("change")
        if not isinstance(change, dict):
            raise DomainError("提交内容格式无效")
        request_hash = hashlib.sha256(
            json.dumps(
                {"topicId": topic_id, "version": version, "change": change},
                ensure_ascii=False,
                sort_keys=True,
                separators=(",", ":"),
            ).encode("utf-8")
        ).hexdigest()
        now = _now_ms()
        with db.transaction() as conn:
            previous_op = conn.execute(
                "SELECT request_hash, response FROM operations WHERE user_id=? AND operation_id=?",
                (user["id"], operation_id),
            ).fetchone()
            if previous_op is not None:
                if previous_op["request_hash"] != request_hash:
                    raise DomainError("操作编号已使用", 409)
                return json.loads(previous_op["response"])
            topic_row = conn.execute(
                "SELECT document FROM topics WHERE id=?", (topic_id,)
            ).fetchone()
            if topic_row is None:
                if version != 0:
                    raise DomainError("话题不存在", 404)
                if change.get("type") != "create":
                    raise DomainError("话题不存在")
                if user["role"] != "member":
                    raise DomainError("只有普通成员可以创建采购话题", 403)
                teacher_id = change.get("teacherId")
                if not isinstance(teacher_id, str) or not teacher_id.strip():
                    raise DomainError("请选择有效的负责人老师")
                teacher_row = conn.execute(
                    "SELECT id, display_name, role FROM users WHERE id=?",
                    (teacher_id.strip(),),
                ).fetchone()
                if teacher_row is None or teacher_row["role"] != "teacher":
                    raise DomainError("请选择有效的负责人老师")
                create_change = {
                    "type": "create",
                    "author": user["displayName"],
                    "teacher": teacher_row["display_name"],
                    "content": change.get("content"),
                }
                proposal, event = domain.create_proposal(
                    topic_id,
                    _next_application_no(conn, now),
                    "initiator",
                    create_change,
                    now,
                    author_id=user["id"],
                    teacher_id=teacher_row["id"],
                )
                previous_revision = 0
                is_create = True
            else:
                proposal = json.loads(topic_row["document"])
                role = _derive_role(proposal, user["id"])
                if role is None:
                    raise DomainError("当前账号不是该话题成员，不能执行此操作", 403)
                if proposal["version"] != version:
                    raise DomainError("话题已被更新，请刷新后再操作", 409)
                previous_revision = proposal["revision"]
                if (
                    change.get("type") == "invite"
                    and role == "initiator"
                    and domain.editable(proposal)
                    and proposal.get("partner") is None
                ):
                    change = _resolve_invite(conn, proposal, user, change)
                event = domain.advance(proposal, role, change, now)
                if event["replyTo"] is not None:
                    target = conn.execute(
                        "SELECT document FROM topic_events WHERE topic_id=? AND version=?",
                        (topic_id, event["replyTo"]),
                    ).fetchone()
                    if target is None or json.loads(target["document"]).get("kind") != "comment":
                        raise DomainError("找不到要回复的评论")
                is_create = False
            _persist_topic(conn, proposal, event, previous_revision, is_create, now)
            detail = _detail(conn, proposal)
            conn.execute(
                "INSERT INTO operations(user_id, operation_id, topic_id, request_hash, response, created_at) VALUES(?,?,?,?,?,?)",
                (
                    user["id"],
                    operation_id,
                    topic_id,
                    request_hash,
                    _dumps(detail),
                    now,
                ),
            )
            return detail

    @app.get("/api/topics/{topic_id}/export-context")
    def export_context(
        topic_id: str,
        draft: bool = False,
        user: dict = Depends(current_user),
    ) -> dict:
        with db.read() as conn:
            row = conn.execute(
                "SELECT document FROM topics WHERE id=?", (topic_id,)
            ).fetchone()
            if row is None:
                raise DomainError("话题不存在", 404)
            proposal = json.loads(row["document"])
            if _derive_role(proposal, user["id"]) is None:
                raise DomainError("当前账号不是该话题成员，不能导出文件", 403)
            if draft:
                return {"locked": proposal, "approval": None, "draft": True}
            revision = proposal.get("submittedRevision")
            if revision is None:
                raise DomainError("当前版本尚未经负责人老师审批通过")
            submission = conn.execute(
                "SELECT document FROM topic_submissions WHERE topic_id=? AND revision=?",
                (topic_id, revision),
            ).fetchone()
            if submission is None:
                raise DomainError("当前版本尚未经负责人老师审批通过")
            locked = json.loads(submission["document"])
            event_rows = conn.execute(
                "SELECT document FROM topic_events WHERE topic_id=? ORDER BY version DESC",
                (topic_id,),
            ).fetchall()
            approval = None
            for event_row in event_rows:
                candidate = json.loads(event_row["document"])
                if (
                    candidate.get("kind") == "teacherApproved"
                    and candidate.get("revision") == revision
                ):
                    approval = candidate
                    break
            if approval is None:
                raise DomainError("当前版本尚未经负责人老师审批通过")
            return {"locked": locked, "approval": approval, "draft": False}

    @app.get("/api/notifications")
    def notifications(user: dict = Depends(current_user)) -> list[dict]:
        with db.read() as conn:
            rows = conn.execute(
                "SELECT id, kind, title, body, topic_id, at, read FROM notifications WHERE user_id=? ORDER BY at DESC, rowid DESC",
                (user["id"],),
            ).fetchall()
        return [
            {
                "id": row["id"],
                "kind": row["kind"],
                "title": row["title"],
                "body": row["body"],
                "topicId": row["topic_id"],
                "at": row["at"],
                "read": bool(row["read"]),
            }
            for row in rows
        ]

    @app.post("/api/notifications/{notice_id}/read")
    def mark_notification_read(
        notice_id: str, user: dict = Depends(current_user)
    ) -> dict:
        with db.transaction() as conn:
            cursor = conn.execute(
                "UPDATE notifications SET read=1 WHERE id=? AND user_id=?",
                (notice_id, user["id"]),
            )
            if cursor.rowcount == 0:
                raise DomainError("通知不存在", 404)
        return {"ok": True}

    @app.get("/api/sync")
    def sync(cursor: str | None = None, _user: dict = Depends(current_user)) -> dict:
        cursor_value = 0
        if cursor is not None and cursor.strip() != "":
            try:
                cursor_value = int(cursor)
            except ValueError as error:
                raise DomainError("同步游标无效") from error
            if cursor_value < 0:
                raise DomainError("同步游标无效")
        with db.read() as conn:
            rows = conn.execute(
                "SELECT topic_id, MAX(seq) AS latest FROM changes WHERE seq > ? GROUP BY topic_id ORDER BY latest ASC",
                (cursor_value,),
            ).fetchall()
            max_seq = conn.execute(
                "SELECT COALESCE(MAX(seq), 0) FROM changes"
            ).fetchone()[0]
        latest_cursor = max(cursor_value, max_seq) if max_seq < cursor_value else max_seq
        return {
            "cursor": str(latest_cursor),
            "changedIds": [row["topic_id"] for row in rows],
        }

    return app


app = create_app()
