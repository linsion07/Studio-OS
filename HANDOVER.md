# 交接

## 常用入口

- `src/App.vue`：侧栏导航、全局搜索、通知弹窗、演示横幅。
- `src/store.ts`：Pinia 本机记录与共享会话；`src/types.ts` 前端数据契约；`src/shared.ts` 共享服务客户端。
- `src/modules/`：`Overview.vue`、`Assets.vue`、`Messages.vue`、`Services.vue`（GitHub）、`Settings.vue`、`proposals/`（`ProposalCenter.vue`、`ProposalSheet.vue`、`Materials.vue`、`ImportGoods.vue`、`purchasePdf.ts`、`remote.ts`、`repository.ts`）。
- `src-tauri/src/`：`db.rs`（SQLite 迁移 v3）、`proposals/model.rs`（状态机）、`proposals/mod.rs`（命令、入库与导出权限）、`adapters.rs`（GitHub）、`schema.sql`。
- `server/`：FastAPI 共享服务，启动/接口/安全说明见 `server/README.md`。
- `samples/`：标注“测试用途”的 PDF 样例（由真实导出引擎生成）。
- `.github/workflows/windows.yml`：Windows 检查与标签构建。

## 约定

- 本地模式必须明确标注“本机演练（非多人协作）”；只有连接共享服务并登录后才展示真实多人协作。
- 修改话题状态机时同步更新 `src-tauri/src/proposals/model.rs` 与 `server/app/domain.py`，并运行双方测试。
- 不得在日志、数据库、提交或导出中写入 GitHub Token、密码与敏感信息；共享服务令牌仅存内存。
- 发布需保持 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 版本一致，并更新 `CHANGELOG.md`。
- 新话题无需老师。共享服务按登录身份授权，个人确认或双方确认后发起人执行 issue。withdraw 取消本人的确认，reopen 递增修订号并清除确认。submitted 表示已定稿，旧审批、执行及验收接口仅供兼容。
- 本地 Linux 环境可使用 `cargo-xwin` 与 NSIS 交叉构建 Windows x64 安装包：`npm run tauri -- build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis`；也可由 GitHub Actions 标签构建。
