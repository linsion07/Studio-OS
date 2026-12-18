# Studio OS 共享服务（FastAPI）

供 Studio OS 桌面端「系统设置 → 共享服务」连接的多人协作后端：账号注册/登录、话题列表与详情、协作编辑（乐观锁 + 操作幂等）、申报与学校结果状态机、版本快照、正式 PDF 导出权限校验、通知与增量同步。本地模式（Tauri + SQLite）为「本机演练（非多人协作）」；连接本服务后为真实多人协作。

## 启动

```bash
cd server
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8765
```

- 数据文件默认 `server/data/studio.db`，可用环境变量 `STUDIO_OS_DB` 指定。
- 桌面端需在设置中连接 `http://127.0.0.1:8765`（本机）或经 HTTPS 反向代理的地址；HTTP 仅允许 localhost/127.0.0.1。
- 健康检查：`GET /health`。

## 角色与权限

- `member`（普通成员）：创建话题、邀请/管理协作者、确认与提交、登记学校结果、采购执行与验收归档；被邀请并接受后成为该话题协作者。
- `teacher`（负责人老师）：登记学校结果（批准/退回补正/未批准）、导出申请文件；不参与审批环节，不能创建话题。
- 写操作按账号在话题中的派生身份（发起人/协作者/负责人老师）校验；非成员仅可只读话题列表与详情，不能写或导出。
- 注册时由用户选择成员或老师角色，无独立管理员后台；部署在校内网络时请配合 HTTPS 与反向代理访问控制。

## 安全说明

- 密码使用 PBKDF2-HMAC-SHA256（210,000 次迭代、随机盐）存储，响应不含密码或哈希。
- 登录令牌为 HMAC-SHA256 签名的无状态令牌，有效期 7 天；密钥随机生成并保存在 SQLite `meta` 表，重启后保持有效。桌面端仅保存在内存中。
- 写接口需 `operationId` 幂等键和 `version` 乐观锁；提交正式申报即锁定版本，正式 PDF 导出基于当前提交版本快照，不再要求老师审批事件。
- 服务端不保存 GitHub Token、本机资产库或导出的 PDF 文件；验收后由桌面端将入库资产写入本机资产库。
- 生产部署请置于 HTTPS 反向代理后，限制数据库文件与网络端口的访问。

## 接口概览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/register` | 注册并返回 `{token,user}` |
| POST | `/api/auth/login` | 登录并返回 `{token,user}` |
| GET | `/api/auth/me` | 当前用户 |
| GET | `/api/users?query=&role=` | 成员/老师目录 |
| GET | `/api/topics?query=&filter=&page=&size=` | 话题列表（`all/favorite/archived/review`，其中 `review` 表示待登记学校结果） |
| GET | `/api/topics/{id}?eventPage=` | 话题详情与事件（每页 50 条，倒序） |
| POST | `/api/topics/{id}/changes` | 提交变更 `{version,operationId,change}` |
| GET | `/api/topics/{id}/snapshot?revision=&submitted=0/1` | 修订/提交快照 |
| GET | `/api/topics/{id}/export-context?draft=0/1` | 导出上下文（正式基于提交锁定版本，草稿带 draft 标记） |
| GET | `/api/notifications` | 当前用户通知 |
| POST | `/api/notifications/{id}/read` | 标记已读 |
| GET | `/api/sync?cursor=` | 增量变更话题 ID 与游标 |

## 测试

```bash
pip install -r requirements-dev.txt
python3 -m pytest tests -q
```

测试覆盖账号与密码哈希、权限与邀请、确认与版本锁定、提交快照与导出上下文、学校结果（批准/退回补正/未批准）、采购方式与校验、验收与防重复、通知、列表筛选与增量同步、CORS。
