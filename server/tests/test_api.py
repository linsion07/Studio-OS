import uuid

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture()
def client(tmp_path):
    app = create_app(tmp_path / "test.db")
    with TestClient(app) as test_client:
        yield test_client


def register(client, username, role="member", display=None, password="password123"):
    response = client.post(
        "/api/auth/register",
        json={
            "username": username,
            "displayName": display or username,
            "password": password,
            "role": role,
        },
    )
    assert response.status_code == 201, response.text
    data = response.json()
    return data["user"], data["token"]


def auth(token):
    return {"Authorization": "Bearer " + token}


def material(**overrides):
    base = {
        "id": "",
        "name": "ESP32 开发板",
        "specification": "双核 WiFi",
        "model": "ESP32-S3",
        "unit": "块",
        "quantityMilli": 1500,
        "priceCents": 2555,
        "purchaseChannel": "",
        "url": "",
        "image": "",
        "alternativeTo": "",
        "alternative": False,
    }
    base.update(overrides)
    return base


def content(**overrides):
    base = {
        "title": "实验室耗材采购",
        "background": "用于课程实验",
        "purpose": "补充实验耗材",
        "necessity": "现有库存不足",
        "selectionRationale": "对比价格与规格",
        "expectedOutcome": "完成实验",
        "budgetNote": "含运费",
        "notes": "",
        "category": "电子元器件",
        "tags": [],
        "favorite": False,
        "projectId": "",
        "materials": [],
    }
    base.update(overrides)
    return base


def create_body(teacher, user, content_obj, op_id=None, author=None):
    return {
        "version": 0,
        "operationId": op_id or uuid.uuid4().hex,
        "change": {
            "type": "create",
            "author": author or user["displayName"],
            "teacher": teacher["displayName"],
            "teacherId": teacher["id"],
            "content": content_obj,
        },
    }


def create_topic(client, token, user, teacher, topic_id=None, **content_overrides):
    topic_id = topic_id or "t-" + uuid.uuid4().hex
    response = client.post(
        f"/api/topics/{topic_id}/changes",
        headers=auth(token),
        json=create_body(teacher, user, content(**content_overrides)),
    )
    assert response.status_code == 200, response.text
    return topic_id, response.json()


def mutate(client, token, topic_id, version, change, expect=200):
    response = client.post(
        f"/api/topics/{topic_id}/changes",
        headers=auth(token),
        json={
            "version": version,
            "operationId": uuid.uuid4().hex,
            "change": change,
        },
    )
    assert response.status_code == expect, (
        f"expected {expect}, got {response.status_code}: {response.text}"
    )
    return response


def test_auth_register_login_me_and_password_storage(client):
    user, token = register(client, "student_1", display="张三")
    assert user["role"] == "member" and user["displayName"] == "张三"
    assert set(user) == {"id", "username", "displayName", "role"}

    response = client.post(
        "/api/auth/register",
        json={"username": "STUDENT_1", "displayName": "李四", "password": "password123"},
    )
    assert response.status_code == 409 and response.json()["detail"] == "账号已存在"

    short = client.post(
        "/api/auth/register",
        json={"username": "student_2", "displayName": "李四", "password": "short"},
    )
    assert short.status_code == 400
    bad_role = client.post(
        "/api/auth/register",
        json={
            "username": "student_3",
            "displayName": "李四",
            "password": "password123",
            "role": "admin",
        },
    )
    assert bad_role.status_code == 400 and bad_role.json()["detail"] == "角色无效"
    bad_name = client.post(
        "/api/auth/register",
        json={"username": "a", "displayName": "李四", "password": "password123"},
    )
    assert bad_name.status_code == 400

    db = client.app.state.db
    with db.read() as conn:
        row = conn.execute(
            "SELECT password_hash FROM users WHERE id=?", (user["id"],)
        ).fetchone()
    assert row["password_hash"].startswith("pbkdf2_sha256$210000$")
    assert "password123" not in row["password_hash"]

    wrong = client.post(
        "/api/auth/login", json={"username": "student_1", "password": "wrongpass1"}
    )
    assert wrong.status_code == 401 and wrong.json()["detail"] == "账号或密码错误"
    login = client.post(
        "/api/auth/login", json={"username": "STUDENT_1", "password": "password123"}
    )
    assert login.status_code == 200
    token = login.json()["token"]
    assert client.get("/api/auth/me", headers=auth(token)).json()["username"] == "student_1"
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers=auth(token[:-2] + "xx")).status_code == 401
    assert client.get("/api/topics").status_code == 401

    register(client, "teacher_1", role="teacher", display="王老师")
    users = client.get("/api/users", headers=auth(token)).json()
    assert len(users) == 2
    assert all(set(u) == {"id", "username", "displayName", "role"} for u in users)
    members = client.get(
        "/api/users", params={"role": "member", "query": "student"}, headers=auth(token)
    ).json()
    assert [u["username"] for u in members] == ["student_1"]
    health = client.get("/health").json()
    assert health["ok"] is True and health["collegeQuotes"] is True


def test_create_permissions_validation_and_idempotency(client):
    author, a_tok = register(client, "author1", display="张三")
    teacher, t_tok = register(client, "teacher1", role="teacher", display="王老师")
    register(client, "member2", display="李四")
    tid = "t-create-1"

    response = client.post(
        f"/api/topics/{tid}/changes",
        headers=auth(t_tok),
        json={
            "version": 0,
            "operationId": "op-teacher",
            "change": {"type": "create", "teacherId": teacher["id"], "content": content()},
        },
    )
    assert response.status_code == 403
    assert "只有普通成员" in response.json()["detail"]

    for bad_teacher in ["", "not-a-user", author["id"]]:
        response = client.post(
            f"/api/topics/{tid}/changes",
            headers=auth(a_tok),
            json={
                "version": 0,
                "operationId": uuid.uuid4().hex,
                "change": {
                    "type": "create",
                    "teacherId": bad_teacher,
                    "content": content(),
                },
            },
        )
        assert response.status_code == 400
        assert response.json()["detail"] == "请选择有效的负责人老师"

    http_link_error = "商品链接需使用 HTTP 或 HTTPS，且不能包含登录凭据"
    bad_cases = [
        (content(title=""), "请检查必填字段及文本长度"),
        (content(title="坏\x01标题"), "请检查必填字段及文本长度"),
        (content(tags=["x" * 25]), "标签最多 20 个，每个不超过 24 个字符"),
        (content(materials=[material(quantityMilli=0)]), "请核对材料数量和单价"),
        (content(materials=[material(purchaseChannel="x" * 21)]), "请检查必填字段及文本长度"),
        (content(materials=[material(url="ftp://example.com")]), http_link_error),
        (content(materials=[material(url="https://user:pass@example.com")]), http_link_error),
        (content(materials=[material(url="not a url")]), "商品链接无效"),
        (
            content(materials=[material(image="data:image/png;base64,AAAA")]),
            "材料图片需要为压缩后的 JPEG",
        ),
    ]
    for bad, message in bad_cases:
        response = client.post(
            f"/api/topics/{tid}/changes",
            headers=auth(a_tok),
            json=create_body(teacher, author, bad),
        )
        assert response.status_code == 400, response.text
        assert response.json()["detail"] == message
        assert client.get(f"/api/topics/{tid}", headers=auth(a_tok)).status_code == 404

    materials = [
        material(
            name="主材",
            quantityMilli=1500,
            priceCents=2555,
            id="  ",
            purchaseChannel="网购",
            url="https://example.com/item/1",
        ),
        material(
            name="备选",
            id="a",
            quantityMilli=2000,
            priceCents=1000,
            alternative=True,
            alternativeTo="m0",
        ),
    ]
    del materials[1]["purchaseChannel"]
    body = create_body(
        teacher,
        author,
        content(title="铝板采购", tags=[" 试制 ", "试制", "", "加工"], materials=materials),
        op_id="op-create-1",
    )
    response = client.post(f"/api/topics/{tid}/changes", headers=auth(a_tok), json=body)
    assert response.status_code == 200, response.text
    detail = response.json()
    proposal = detail["proposal"]
    assert proposal["status"] == "draft" and proposal["version"] == 1
    assert proposal["revision"] == 1
    assert proposal["author"] == "张三" and proposal["authorId"] == author["id"]
    assert proposal["teacher"] == "王老师" and proposal["teacherId"] == teacher["id"]
    assert proposal["applicationNo"].startswith("CG-")
    assert proposal["submittedRevision"] is None
    assert proposal["content"]["tags"] == ["试制", "加工"]
    assert proposal["content"]["materials"][0]["id"] == "m0"
    assert proposal["content"]["materials"][0]["purchaseChannel"] == "网购"
    assert proposal["content"]["materials"][0]["url"] == "https://example.com/item/1"
    assert proposal["content"]["materials"][1]["alternativeTo"] == "m0"
    assert proposal["content"]["materials"][1]["purchaseChannel"] == ""
    assert detail["events"][0]["kind"] == "created" and detail["eventCount"] == 1

    summary = client.get(
        "/api/topics", params={"query": "铝板"}, headers=auth(a_tok)
    ).json()
    assert summary["total"] == 1
    assert summary["items"][0]["budgetCents"] == 3833

    replay = client.post(f"/api/topics/{tid}/changes", headers=auth(a_tok), json=body)
    assert replay.status_code == 200 and replay.json() == detail

    conflict = client.post(
        f"/api/topics/{tid}/changes",
        headers=auth(a_tok),
        json={**body, "change": {**body["change"], "content": content(title="另一个")}},
    )
    assert conflict.status_code == 409
    assert conflict.json()["detail"] == "操作编号已使用"

    stale = client.post(
        f"/api/topics/{tid}/changes",
        headers=auth(a_tok),
        json={
            "version": 0,
            "operationId": uuid.uuid4().hex,
            "change": {"type": "favorite", "favorite": True},
        },
    )
    assert stale.status_code == 409
    assert stale.json()["detail"] == "话题已被更新，请刷新后再操作"

    same = client.post(
        f"/api/topics/{tid}/changes",
        headers=auth(a_tok),
        json={
            "version": 1,
            "operationId": uuid.uuid4().hex,
            "change": {"type": "save", "content": proposal["content"]},
        },
    )
    assert same.status_code == 400
    assert same.json()["detail"] == "没有新的修改"


def test_collaboration_roles_invite_confirm_and_comments(client):
    author, a = register(client, "author2", display="张三")
    partner, p = register(client, "partner2", display="李四")
    other, o = register(client, "other2", display="赵六")
    other_partner, op = register(client, "partner3", display="钱七")
    teacher, t = register(client, "teacher2", role="teacher", display="王老师")
    tid, detail = create_topic(client, a, author, teacher, materials=[material()])
    base_content = detail["proposal"]["content"]

    assert client.get(f"/api/topics/{tid}", headers=auth(o)).status_code == 200
    for change in (
        {"type": "favorite", "favorite": True},
        {"type": "comment", "body": "hi", "replyTo": None},
        {"type": "save", "content": base_content},
    ):
        response = mutate(client, o, tid, 1, change, expect=403)
        assert response.json()["detail"] == "当前账号不是该话题成员，不能执行此操作"
    export = client.get(f"/api/topics/{tid}/export-context?draft=1", headers=auth(o))
    assert export.status_code == 403 and "不能导出文件" in export.json()["detail"]

    missing = mutate(client, a, tid, 1, {"type": "invite"}, expect=400)
    assert missing.json()["detail"] == "请选择要邀请的同学"
    chosen_teacher = mutate(
        client, a, tid, 1, {"type": "invite", "accountId": teacher["id"]}, expect=400
    )
    assert chosen_teacher.json()["detail"] == "请选择其他成员作为协作者"
    chosen_self = mutate(
        client, a, tid, 1, {"type": "invite", "accountId": author["id"]}, expect=400
    )
    assert chosen_self.json()["detail"] == "请选择其他成员作为协作者"
    mutate(client, t, tid, 1, {"type": "invite", "accountId": partner["id"]}, expect=403)

    detail = mutate(
        client,
        a,
        tid,
        1,
        {"type": "invite", "accountId": partner["id"], "name": "ignored"},
    ).json()
    assert detail["proposal"]["partner"] == {
        "accountId": partner["id"],
        "name": "李四",
        "status": "pending",
    }
    version = detail["proposal"]["version"]
    notes = client.get("/api/notifications", headers=auth(p)).json()
    assert any(n["title"] == "协作邀请" and n["topicId"] == tid for n in notes)

    mutate(
        client,
        p,
        tid,
        version,
        {"type": "save", "content": {**base_content, "notes": "x"}},
        expect=403,
    )
    mutate(client, o, tid, version, {"type": "respondInvite", "accept": True}, expect=403)
    pending_confirm = mutate(client, a, tid, version, {"type": "confirm"}, expect=400)
    assert pending_confirm.json()["detail"] == "请等待协作者响应，或撤销邀请"

    detail = mutate(client, a, tid, version, {"type": "removeInvite"}).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["partner"] is None
    detail = mutate(client, a, tid, version, {"type": "confirm"}).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["authorConfirmed"] is True
    duplicate = mutate(client, a, tid, version, {"type": "confirm"}, expect=400)
    assert duplicate.json()["detail"] == "当前版本已经确认"

    detail = mutate(
        client, a, tid, version, {"type": "invite", "accountId": partner["id"]}
    ).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["authorConfirmed"] is False
    detail = mutate(client, p, tid, version, {"type": "respondInvite", "accept": False}).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["partner"]["status"] == "declined"
    author_notes = client.get("/api/notifications", headers=auth(a)).json()
    assert any(n["title"] == "协作邀请被婉拒" for n in author_notes)

    detail = mutate(client, a, tid, version, {"type": "removeInvite"}).json()
    version = detail["proposal"]["version"]
    detail = mutate(
        client, a, tid, version, {"type": "invite", "accountId": other_partner["id"]}
    ).json()
    version = detail["proposal"]["version"]
    detail = mutate(client, op, tid, version, {"type": "respondInvite", "accept": True}).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["partner"]["status"] == "accepted"
    author_notes = client.get("/api/notifications", headers=auth(a)).json()
    assert any(n["title"] == "协作邀请已接受" for n in author_notes)

    detail = mutate(client, a, tid, version, {"type": "confirm"}).json()
    version = detail["proposal"]["version"]
    submit = mutate(client, a, tid, version, {"type": "submit"}, expect=400)
    assert submit.json()["detail"] == "请完成当前版本所需的确认"
    detail = mutate(client, op, tid, version, {"type": "confirm"}).json()
    version = detail["proposal"]["version"]

    edited = {
        **detail["proposal"]["content"],
        "notes": "改用 18mm 板材",
        "tags": [" 改版 ", "改版"],
    }
    detail = mutate(client, op, tid, version, {"type": "save", "content": edited}).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["revision"] == 2
    assert detail["proposal"]["authorConfirmed"] is False
    assert detail["proposal"]["partnerConfirmed"] is False
    assert detail["proposal"]["content"]["tags"] == ["改版"]
    mutate(client, op, tid, version, {"type": "submit"}, expect=403)
    mutate(client, a, tid, version, {"type": "submit"}, expect=400)
    detail = mutate(client, a, tid, version, {"type": "confirm"}).json()
    version = detail["proposal"]["version"]
    detail = mutate(client, op, tid, version, {"type": "confirm"}).json()
    version = detail["proposal"]["version"]

    detail = mutate(
        client, op, tid, version, {"type": "comment", "body": " 建议比较运费 ", "replyTo": None}
    ).json()
    version = detail["proposal"]["version"]
    comment_event = detail["events"][0]
    assert comment_event["kind"] == "comment"
    assert comment_event["note"] == "建议比较运费"
    assert comment_event["actor"] == "partner"
    detail = mutate(
        client,
        a,
        tid,
        version,
        {"type": "comment", "body": "已对比，同意", "replyTo": comment_event["version"]},
    ).json()
    version = detail["proposal"]["version"]
    assert detail["events"][0]["replyTo"] == comment_event["version"]
    bad_reply = mutate(
        client, a, tid, version, {"type": "comment", "body": "回复", "replyTo": 99999}, expect=400
    )
    assert bad_reply.json()["detail"] == "找不到要回复的评论"
    bad_score = mutate(client, a, tid, version, {"type": "rate", "score": 0, "body": ""}, expect=400)
    assert bad_score.json()["detail"] == "评价分数必须在 1 至 5 之间"
    detail = mutate(client, op, tid, version, {"type": "rate", "score": 5, "body": "方案清晰"}).json()
    version = detail["proposal"]["version"]
    assert detail["events"][0]["score"] == 5

    teacher_notes = client.get("/api/notifications", headers=auth(t)).json()
    assert any(n["title"] == "新评论" for n in teacher_notes)
    assert any(n["title"] == "新评价" for n in teacher_notes)

    detail = mutate(client, a, tid, version, {"type": "submit"}).json()
    assert detail["proposal"]["status"] == "submitted"
    assert detail["proposal"]["submittedRevision"] == 2
    teacher_notes = client.get("/api/notifications", headers=auth(t)).json()
    assert any(n["title"] == "采购申报已提交" for n in teacher_notes)
    removed_review = mutate(
        client,
        t,
        tid,
        detail["proposal"]["version"],
        {"type": "review", "decision": "approve", "note": ""},
        expect=400,
    )
    assert removed_review.json()["detail"] == "当前身份或状态不能执行此操作"


def test_submit_lock_snapshots_and_export_context(client):
    author, a = register(client, "author3", display="张三")
    teacher, t = register(client, "teacher3", role="teacher", display="王老师")
    tid, detail = create_topic(client, a, author, teacher, title="原始方案", purpose="加工底板")
    detail = mutate(client, a, tid, 1, {"type": "confirm"}).json()

    draft_ctx = client.get(f"/api/topics/{tid}/export-context?draft=1", headers=auth(a)).json()
    assert draft_ctx["draft"] is True and draft_ctx["approval"] is None
    assert draft_ctx["locked"]["revision"] == 1
    formal = client.get(f"/api/topics/{tid}/export-context?draft=0", headers=auth(a))
    assert formal.status_code == 400
    assert formal.json()["detail"] == "当前版本尚未提交锁定，无法导出正式文件"

    detail = mutate(client, a, tid, detail["proposal"]["version"], {"type": "submit"}).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["status"] == "submitted"
    locked_save = mutate(
        client,
        a,
        tid,
        version,
        {"type": "save", "content": {**detail["proposal"]["content"], "notes": "偷改"}},
        expect=400,
    )
    assert locked_save.json()["detail"] == "当前身份或状态不能执行此操作"
    removed_review = mutate(
        client, t, tid, version, {"type": "review", "decision": "approve", "note": ""}, expect=400
    )
    assert removed_review.json()["detail"] == "当前身份或状态不能执行此操作"
    context = client.get(f"/api/topics/{tid}/export-context?draft=0", headers=auth(a)).json()
    assert context["draft"] is False and context["approval"] is None
    assert context["locked"]["revision"] == 1
    assert context["locked"]["content"]["title"] == "原始方案"

    returned = mutate(
        client,
        t,
        tid,
        version,
        {
            "type": "recordSchool",
            "result": "returned",
            "note": "补充规格说明",
            "reference": "",
            "decisionDate": "2026-12-15",
        },
    ).json()
    assert returned["proposal"]["status"] == "returned"
    assert returned["proposal"]["revision"] == 2
    assert returned["proposal"]["submittedRevision"] == 1
    assert returned["proposal"]["authorConfirmed"] is False
    assert returned["events"][0]["kind"] == "schoolReturned"
    version = returned["proposal"]["version"]
    assert any(
        n["title"] == "学校要求补正"
        for n in client.get("/api/notifications", headers=auth(a)).json()
    )

    old = client.get(
        f"/api/topics/{tid}/snapshot?revision=1&submitted=1", headers=auth(a)
    ).json()
    assert old["title"] == "原始方案"
    revised = {**returned["proposal"]["content"], "title": "修订方案", "notes": "18mm 板材"}
    detail = mutate(client, a, tid, version, {"type": "save", "content": revised}).json()
    assert detail["proposal"]["revision"] == 3 and detail["proposal"]["status"] == "returned"
    version = detail["proposal"]["version"]
    assert (
        client.get(f"/api/topics/{tid}/snapshot?revision=3&submitted=0", headers=auth(a)).json()[
            "title"
        ]
        == "修订方案"
    )
    assert (
        client.get(f"/api/topics/{tid}/snapshot?revision=1&submitted=1", headers=auth(a)).json()[
            "title"
        ]
        == "原始方案"
    )
    assert (
        client.get(f"/api/topics/{tid}/snapshot?revision=999&submitted=0", headers=auth(a)).status_code
        == 404
    )

    detail = mutate(client, a, tid, version, {"type": "confirm"}).json()
    version = detail["proposal"]["version"]
    detail = mutate(client, a, tid, version, {"type": "submit"}).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["submittedRevision"] == 3
    assert detail["proposal"]["status"] == "submitted"

    context = client.get(f"/api/topics/{tid}/export-context?draft=0", headers=auth(a)).json()
    assert context["draft"] is False and context["approval"] is None
    assert context["locked"]["revision"] == 3
    assert context["locked"]["content"]["title"] == "修订方案"

    history = client.get(f"/api/topics/{tid}?eventPage=1", headers=auth(a)).json()
    kinds = [event["kind"] for event in history["events"]]
    assert kinds[0] == "submitted"
    assert kinds.count("submitted") == 2 and "schoolReturned" in kinds
    assert "teacherApproved" not in kinds
    assert history["eventCount"] == detail["proposal"]["version"]

    tid2, rejected = create_topic(client, a, author, teacher, title="重复采购")
    rejected = mutate(client, a, tid2, 1, {"type": "confirm"}).json()
    rejected = mutate(client, a, tid2, rejected["proposal"]["version"], {"type": "submit"}).json()
    version2 = rejected["proposal"]["version"]
    rejected = mutate(
        client,
        t,
        tid2,
        version2,
        {
            "type": "recordSchool",
            "result": "rejected",
            "note": "重复采购",
            "reference": "校批〔2026〕2号",
            "decisionDate": "2026-12-16",
        },
    ).json()
    assert rejected["proposal"]["status"] == "schoolRejected"
    assert any(
        n["title"] == "学校未批准"
        for n in client.get("/api/notifications", headers=auth(a)).json()
    )
    formal2 = client.get(f"/api/topics/{tid2}/export-context?draft=0", headers=auth(a)).json()
    assert formal2["draft"] is False and formal2["locked"]["revision"] == 1


def test_school_execution_acceptance_and_archive(client):
    author, a = register(client, "author4", display="张三")
    partner, p = register(client, "partner4", display="李四")
    teacher, t = register(client, "teacher4", role="teacher", display="王老师")
    materials = [
        material(name="ESP32 开发板", unit="块", quantityMilli=2000, priceCents=5000, id="m0"),
        material(name="焊锡丝", unit="卷", quantityMilli=3000, priceCents=2500, id="m1"),
        material(
            name="备用开发板",
            unit="块",
            quantityMilli=1000,
            priceCents=4000,
            id="alt",
            alternative=True,
            alternativeTo="m0",
        ),
    ]
    tid, detail = create_topic(client, a, author, teacher, title="开发板采购", materials=materials)
    detail = mutate(
        client, a, tid, 1, {"type": "invite", "accountId": partner["id"]}
    ).json()
    version = detail["proposal"]["version"]
    detail = mutate(client, p, tid, version, {"type": "respondInvite", "accept": True}).json()
    version = detail["proposal"]["version"]
    detail = mutate(client, a, tid, version, {"type": "confirm"}).json()
    version = detail["proposal"]["version"]
    detail = mutate(client, p, tid, version, {"type": "confirm"}).json()
    version = detail["proposal"]["version"]
    detail = mutate(client, a, tid, version, {"type": "submit"}).json()
    version = detail["proposal"]["version"]

    bad_date = mutate(
        client,
        a,
        tid,
        version,
        {
            "type": "recordSchool",
            "result": "approved",
            "note": "批准",
            "reference": "",
            "decisionDate": "2026-02-30",
        },
        expect=400,
    )
    assert bad_date.json()["detail"] == "请填写有效的学校审批日期"
    bad_format = mutate(
        client,
        a,
        tid,
        version,
        {
            "type": "recordSchool",
            "result": "approved",
            "note": "批准",
            "reference": "",
            "decisionDate": "2026/12/15",
        },
        expect=400,
    )
    assert bad_format.json()["detail"] == "请填写有效的学校审批日期"
    mutate(
        client,
        p,
        tid,
        version,
        {
            "type": "recordSchool",
            "result": "approved",
            "note": "批准",
            "reference": "",
            "decisionDate": "2026-12-15",
        },
        expect=403,
    )

    detail = mutate(
        client,
        a,
        tid,
        version,
        {
            "type": "recordSchool",
            "result": "returned",
            "note": "补充预算依据",
            "reference": "校批〔2026〕1号",
            "decisionDate": "2026-12-10",
        },
    ).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["status"] == "returned" and detail["proposal"]["revision"] == 2
    assert detail["events"][0]["reference"] == "校批〔2026〕1号"
    assert detail["events"][0]["decisionDate"] == "2026-12-10"
    assert any(
        n["title"] == "学校要求补正"
        for n in client.get("/api/notifications", headers=auth(t)).json()
    )

    detail = mutate(client, a, tid, version, {"type": "confirm"}).json()
    version = detail["proposal"]["version"]
    detail = mutate(client, p, tid, version, {"type": "confirm"}).json()
    version = detail["proposal"]["version"]
    detail = mutate(client, a, tid, version, {"type": "submit"}).json()
    version = detail["proposal"]["version"]
    detail = mutate(
        client,
        t,
        tid,
        version,
        {
            "type": "recordSchool",
            "result": "approved",
            "note": "学校批准",
            "reference": "2026-12-15",
            "decisionDate": "2026-12-15",
        },
    ).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["status"] == "schoolApproved"
    assert detail["events"][0]["actor"] == "teacher"
    assert any(
        n["title"] == "学校审批已批准"
        for n in client.get("/api/notifications", headers=auth(a)).json()
    )

    links = {"projectId": "", "taskId": "", "assetId": "", "nasPath": "nas://purchase"}
    detail = mutate(client, a, tid, version, {"type": "updateLinks", "links": links}).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["links"]["nasPath"] == "nas://purchase"
    same_links = mutate(
        client, a, tid, version, {"type": "updateLinks", "links": links}, expect=400
    )
    assert same_links.json()["detail"] == "没有新的执行关联"

    mutate(client, a, tid, version, {"type": "accept", "note": "", "items": []}, expect=400)
    detail = mutate(client, a, tid, version, {"type": "start"}).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["status"] == "executing"

    missing_all = mutate(client, a, tid, version, {"type": "accept", "note": "", "items": []}, expect=400)
    assert missing_all.json()["detail"] == "请为每项采用材料选择入库方式"
    alternative = mutate(
        client,
        a,
        tid,
        version,
        {"type": "accept", "note": "", "items": [{"materialIndex": 2, "mode": "new"}]},
        expect=400,
    )
    assert alternative.json()["detail"] == "备选商品不能入库"
    duplicate = mutate(
        client,
        a,
        tid,
        version,
        {
            "type": "accept",
            "note": "",
            "items": [
                {"materialIndex": 0, "mode": "new"},
                {"materialIndex": 0, "mode": "new"},
                {"materialIndex": 1, "mode": "skip"},
            ],
        },
        expect=400,
    )
    assert duplicate.json()["detail"] == "同一材料不能重复入库"
    missing_asset = mutate(
        client,
        a,
        tid,
        version,
        {
            "type": "accept",
            "note": "",
            "items": [
                {"materialIndex": 0, "mode": "increment", "assetId": ""},
                {"materialIndex": 1, "mode": "skip"},
            ],
        },
        expect=400,
    )
    assert missing_asset.json()["detail"] == "请选择要增加库存的资产"
    bad_quantity = mutate(
        client,
        a,
        tid,
        version,
        {
            "type": "accept",
            "note": "",
            "items": [
                {"materialIndex": 0, "mode": "new", "quantityMilli": -1},
                {"materialIndex": 1, "mode": "skip"},
            ],
        },
        expect=400,
    )
    assert bad_quantity.json()["detail"] == "请核对入库数量"
    partial = mutate(
        client,
        a,
        tid,
        version,
        {"type": "accept", "note": "", "items": [{"materialIndex": 0, "mode": "new"}]},
        expect=400,
    )
    assert partial.json()["detail"] == "请为每项采用材料选择入库方式"

    items = [
        {
            "materialIndex": 0,
            "mode": "new",
            "assetId": "",
            "name": " ESP32 开发板 ",
            "category": "开发板",
            "location": "B-02",
            "quantityMilli": 0,
        },
        {
            "materialIndex": 1,
            "mode": "increment",
            "assetId": " old-solder ",
            "name": "",
            "category": "",
            "location": "",
            "quantityMilli": 0,
        },
    ]
    detail = mutate(client, a, tid, version, {"type": "accept", "note": " 到货验收 ", "items": items}).json()
    version = detail["proposal"]["version"]
    proposal = detail["proposal"]
    assert proposal["status"] == "accepted" and len(proposal["inboundAssets"]) == 2
    first, second = proposal["inboundAssets"]
    assert first == {
        "assetId": f"asset-{tid}-0",
        "name": "ESP32 开发板",
        "materialIndex": 0,
        "mode": "new",
        "quantityMilli": 2000,
        "unit": "块",
    }
    assert second == {
        "assetId": "old-solder",
        "name": "焊锡丝",
        "materialIndex": 1,
        "mode": "increment",
        "quantityMilli": 3000,
        "unit": "卷",
    }
    accepted_event = detail["events"][0]
    assert accepted_event["kind"] == "accepted"
    assert "入库：ESP32 开发板 · 2 块；焊锡丝 · 3 卷" in accepted_event["note"]
    assert any(
        n["title"] == "采购到货验收完成"
        for n in client.get("/api/notifications", headers=auth(t)).json()
    )
    mutate(client, a, tid, version - 1, {"type": "accept", "note": "", "items": items}, expect=409)

    empty_archive = mutate(client, a, tid, version, {"type": "archive", "note": "  "}, expect=400)
    assert empty_archive.json()["detail"] == "请检查必填字段及文本长度"
    detail = mutate(client, a, tid, version, {"type": "archive", "note": "验收入库完成"}).json()
    version = detail["proposal"]["version"]
    assert detail["proposal"]["status"] == "archived"
    assert detail["events"][0]["kind"] == "archived"
    archived_comment = mutate(
        client, a, tid, version, {"type": "comment", "body": "迟到的评论", "replyTo": None}, expect=400
    )
    assert archived_comment.json()["detail"] == "当前身份或状态不能执行此操作"


def test_list_filters_sync_and_notifications(client):
    author, a = register(client, "author5", display="张三")
    teacher, t = register(client, "teacher5", role="teacher", display="王老师")
    tid1, detail1 = create_topic(
        client,
        a,
        author,
        teacher,
        title="电子元件采购",
        category="电子元器件",
        tags=["Arduino", "传感器"],
    )
    tid2, detail2 = create_topic(
        client, a, author, teacher, title="办公文档印刷", category="办公与文档", tags=["打印"]
    )

    detail1 = mutate(client, a, tid1, 1, {"type": "favorite", "favorite": True}).json()
    same_favorite = mutate(
        client, a, tid1, detail1["proposal"]["version"], {"type": "favorite", "favorite": True}, expect=400
    )
    assert same_favorite.json()["detail"] == "收藏状态未变化"
    mutate(client, a, tid2, 1, {"type": "archiveTopic"})
    detail1 = mutate(
        client, a, tid1, detail1["proposal"]["version"], {"type": "confirm"}
    ).json()
    detail1 = mutate(
        client, a, tid1, detail1["proposal"]["version"], {"type": "submit"}
    ).json()

    favorite = client.get("/api/topics?filter=favorite", headers=auth(a)).json()
    assert [item["id"] for item in favorite["items"]] == [tid1]
    archived = client.get("/api/topics?filter=archived", headers=auth(a)).json()
    assert [item["id"] for item in archived["items"]] == [tid2]
    review = client.get("/api/topics?filter=review", headers=auth(a)).json()
    assert [item["id"] for item in review["items"]] == [tid1]
    found = client.get("/api/topics", params={"query": "传感器"}, headers=auth(a)).json()
    assert found["total"] == 1
    assert found["items"][0]["applicationNo"] == detail1["proposal"]["applicationNo"]
    by_no = client.get(
        "/api/topics", params={"query": detail2["proposal"]["applicationNo"]}, headers=auth(a)
    ).json()
    assert [item["id"] for item in by_no["items"]] == [tid2]
    paged = client.get("/api/topics?page=1&size=1", headers=auth(a)).json()
    assert paged["total"] == 2 and len(paged["items"]) == 1

    teacher_notes = client.get("/api/notifications", headers=auth(t)).json()
    assert teacher_notes and teacher_notes[0]["read"] is False
    other_read = client.post(f"/api/notifications/{teacher_notes[0]['id']}/read", headers=auth(a))
    assert other_read.status_code == 404
    read = client.post(f"/api/notifications/{teacher_notes[0]['id']}/read", headers=auth(t))
    assert read.json() == {"ok": True}
    assert client.get("/api/notifications", headers=auth(t)).json()[0]["read"] is True

    first = client.get("/api/sync", headers=auth(a)).json()
    assert set(first["changedIds"]) == {tid1, tid2}
    cursor = first["cursor"]
    assert cursor.isdigit()
    quiet = client.get(f"/api/sync?cursor={cursor}", headers=auth(a)).json()
    assert quiet["changedIds"] == [] and quiet["cursor"] == cursor
    tid3, _detail3 = create_topic(client, a, author, teacher, title="第三话题")
    mutate(client, a, tid3, 1, {"type": "favorite", "favorite": True})
    delta = client.get(f"/api/sync?cursor={cursor}", headers=auth(a)).json()
    assert delta["changedIds"] == [tid3] and int(delta["cursor"]) > int(cursor)
    bad_cursor = client.get("/api/sync?cursor=abc", headers=auth(a))
    assert bad_cursor.status_code == 400

    options = client.options(
        "/api/topics",
        headers={
            "Origin": "http://tauri.localhost",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert options.status_code == 200
    assert "authorization" in options.headers.get("access-control-allow-headers", "").lower()

def test_paper_handoff(client):
    _, a = register(client, "owner")
    partner, b = register(client, "student")
    tid = "t-" + uuid.uuid4().hex
    v = 0
    def act(kind, token=a, expect=200, **fields):
        nonlocal v
        result = mutate(client, token, tid, v, {"type": kind, **fields}, expect)
        if expect == 200:
            v += 1
            return result.json()["proposal"]
    act("create", content={"title": "板材"})
    act("confirm", expect=400)
    plan = content(materials=[material(brand="示例",reason="合适",purchaseChannel="示例商城")])
    act("save", content=plan)
    act("invite",accountId=partner["id"])
    act("respondInvite",b,accept=True)
    act("confirm")
    act("issue",expect=400)
    act("confirm",b)
    act("withdraw",b)
    act("issue",expect=400)
    act("confirm",b)
    rev = act("issue")["revision"]
    act("reopen", b, 403)
    assert not act("reopen")["authorConfirmed"]
    act("save",b,content=content(materials=[material(purchaseChannel="官网")]))
    old = client.get(f"/api/topics/{tid}/export-context?revision={rev}",headers=auth(a)).json()
    assert old["locked"]["content"]["materials"][0]["brand"] == "示例"


def test_college_quotes_without_purpose(client):
    _, token = register(client, "college")
    tid = "t-" + uuid.uuid4().hex
    quotes = [dict(method="商城", priceCents=n, manufacturer="示例", address="", note="")
              for n in [100, 300, 200]]
    school = dict(teacher="示例老师", major="电子工程", course="电路", lab="A203", selected=1, quotes=quotes)
    item = material(purchaseChannel="商城", priceCents=300, school=school)
    plan = content(purpose="", materials=[item])
    p = mutate(client, token, tid, 0, dict(type="create", content=plan)).json()["proposal"]
    assert p["content"]["materials"][0]["school"] == school
    item["priceCents"] = 100
    mutate(client, token, tid, 1, dict(type="save", content=plan), 400)
    mutate(client, token, tid, 1, dict(type="confirm"))
    result = mutate(client, token, tid, 2, dict(type="issue")).json()["proposal"]
    assert result["submittedRevision"] == p["revision"]
