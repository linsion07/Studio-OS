# 架构

## 桌面端

- Vue 3 + Vue Router + Pinia。路由：综合工作台 `/`、物料材料 `/materials` 与 `/materials/:id`、资产管理 `/assets`、消息中心 `/messages`、GitHub 开发中心 `/github`、系统设置 `/settings`。
- `src/store.ts` 管理本机 SQLite 记录与共享服务会话（令牌仅保存在内存）；`src/shared.ts` 封装共享服务 HTTP 调用与地址校验（HTTPS，或本机 HTTP）。
- 本机模式通过 Tauri IPC 调用 Rust 命令持久化到 SQLite（`src-tauri/src/db.rs` 事务与迁移，当前数据结构版本 3）；共享模式下话题读写在 `src/modules/proposals/remote.ts`，验收后由 `applyInboundLocally` 幂等写入本机资产库。
- 导出使用 `src/modules/proposals/export.ts` 在 WebView 内以 Canvas/JS 生成真实 PDF/DOCX：正式文件基于提交锁定的版本快照生成（`export-context`），草稿带“草稿”标识，支持学校/工作室/Logo、模板、金额大写、采购方式、学校审批结果签字栏与打印预览。

## 服务边界

- `src-tauri/src/adapters.rs` 仅保留 GitHub REST（超时、取消、响应大小上限、错误映射），凭据存于 Windows 凭据管理器；已移除 AI 模型中心、NAS、项目待办、自动化与硬件实验室入口及其无效引用。
- 已移除的模块保留可复用底层代码：数据库记录与迁移、GitHub 适配器、通用 UI 组件、`src/ui/TrendChart.vue` 等。

## 共享服务（server/）

- `server/app/domain.py` 镜像 Rust `proposals/model.rs`：内容规范化校验、预算计算、申报与学校结果状态机、验收校验与入库计划。
- `server/app/main.py`：FastAPI + SQLite。PBKDF2-HMAC-SHA256 密码哈希、HMAC 无状态令牌（7 天）、CORS、按话题派生角色（发起人/协作者/负责人老师）鉴权、`version` 乐观锁与 `operationId` 幂等、不可变提交快照、通知、增量同步。
- 权限：`member` 可创建话题、邀请成员并协同；受邀成员接受后为协作者；`teacher` 负责指导、登记学校结果与导出；非成员只读，不能导出。流程不设老师审批环节，正式 PDF 导出仅要求存在当前提交版本快照（`submittedRevision`）。列表筛选 `review` 表示待登记学校结果（兼容旧数据中的 `submitted`/`teacherApproved`）。
- 数据表：`users`、`topics`、`topic_events`、`topic_revisions`、`topic_submissions`、`notifications`、`operations`、`changes`、`meta`。

## 测试与发布

- 前端：`npm run check`、`npm run build`；Rust：`cargo test --locked --manifest-path src-tauri/Cargo.toml`；共享服务：`python3 -m pytest server/tests -q`。
- Windows 安装包由 `.github/workflows/windows.yml` 在 `v*.*.*` 标签上构建并校验 package/tauri/cargo 三处版本一致。
