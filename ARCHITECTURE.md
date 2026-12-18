# 架构

## 桌面端

- Vue 3 + Vue Router + Pinia。路由：综合工作台 `/`、物料材料 `/materials` 与 `/materials/:id`、资产管理 `/assets`、消息中心 `/messages`、GitHub 开发中心 `/github`、系统设置 `/settings`。
- `src/store.ts` 管理本机 SQLite 记录与共享服务会话（令牌仅保存在内存）；`src/shared.ts` 封装共享服务 HTTP 调用与地址校验（HTTPS，或本机 HTTP）。
- 本机模式通过 Tauri IPC 调用 Rust 命令持久化到 SQLite（`src-tauri/src/db.rs` 事务与迁移，当前数据结构版本 3）；共享模式下话题读写在 `src/modules/proposals/remote.ts`，验收后由 `applyInboundLocally` 幂等写入本机资产库。
- purchasePdf.ts 通过 jsPDF 与 OFL Noto Sans SC 生成 A4 文件，并用 PDF.js 渲染同一字节流。cache.ts 按工作区、账号、话题与修订缓存本机文件和未提交修改。服务端保留定稿数据，PDF 文件不参与同步。

## 服务边界

- `src-tauri/src/adapters.rs` 仅保留 GitHub REST（超时、取消、响应大小上限、错误映射），凭据存于 Windows 凭据管理器；已移除 AI 模型中心、NAS、项目待办、自动化与硬件实验室入口及其无效引用。
- 已移除的模块保留可复用底层代码：数据库记录与迁移、GitHub 适配器、通用 UI 组件、`src/ui/TrendChart.vue` 等。

## 共享服务（server/）

- `server/app/domain.py` 镜像 Rust `proposals/model.rs`：内容规范化校验、预算计算、申报与学校结果状态机、验收校验与入库计划。
- `server/app/main.py`：FastAPI + SQLite。PBKDF2-HMAC-SHA256 密码哈希、HMAC 无状态令牌（7 天）、CORS、按话题派生角色（发起人/协作者/负责人老师）鉴权、`version` 乐观锁与 `operationId` 幂等、不可变提交快照、通知、增量同步。
- 新话题无需老师。共享服务按登录身份授权，个人确认或双方确认后发起人执行 issue。withdraw 取消本人的确认，reopen 递增修订号并清除确认。submitted 表示已定稿，旧审批、执行及验收接口仅供兼容。
- 数据表：`users`、`topics`、`topic_events`、`topic_revisions`、`topic_submissions`、`notifications`、`operations`、`changes`、`meta`。

## 测试与发布

- 前端：`npm run check`、`npm run build`；Rust：`cargo test --locked --manifest-path src-tauri/Cargo.toml`；共享服务：`python3 -m pytest server/tests -q`。
- Windows 安装包由 `.github/workflows/windows.yml` 在 `v*.*.*` 标签上构建并校验 package/tauri/cargo 三处版本一致。
