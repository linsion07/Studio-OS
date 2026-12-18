# Studio OS

Studio OS 是面向高校工作室研发与采购管理的 Windows 桌面应用（Tauri 2 + Vue 3 + TypeScript + Rust，v0.4.0），提供工作台、物料材料协同申报、资产管理、消息中心、GitHub 只读浏览与系统设置。

## 安装

从 [GitHub Releases](https://github.com/linsion07/Studio-OS/releases) 下载 `Studio-OS_0.4.0_x64_Setup.exe`（若当前环境未能构建安装包，请使用 Windows 工具链按下方命令构建）。安装包内置 WebView2 引导程序。应用数据保存在 `%APPDATA%\com.linsion.studioos\studio.sqlite3`，GitHub Token 由 Windows 凭据管理器保存。

## 功能

- **综合工作台**：资产统计与库存预警、GitHub 动态、物料申报进度、待处理事项与资产分类分布。
- **物料材料**：话题式协同采购。创建话题 → 独立/邀请协作者共同讨论 → 选材与备选对比、预算自动汇总（支持「添加网购」、采购方式、商品链接与参考图片）→ 发起人与协作者确认 → 提交并锁定版本（不设老师审批环节）→ 导出正式采购申请 PDF → 平台外学校结果手动登记（批准/退回补正/未批准）→ 采购执行 → 到货验收（新建资产/增加库存/暂不入库）→ 归档。保留每次提交与修订历史，学校退回补正后生成新修订并重新确认。
- **资产管理**：实体/数字资产增删改查、编号 `AST-YYYYMMDD-序列`、库存与预警线、位置、状态、采购来源、关联申报、入库历史与防重复入库。
- **消息中心**：协作邀请、评论/回复、申报与学校结果、资产入库通知，支持未读筛选、搜索与跳转话题。
- **GitHub 开发中心**：仓库、提交、分支、Issue、Pull Request、Actions、Release 浏览，Token 通过凭据管理器保存，不写入数据库或导出。
- **系统设置**：共享服务账号注册/登录与退出、学校/工作室/Logo、PDF 模板（公文式/紧凑）、主题与动效、GitHub 连接、演示模式。

## 本机模式与共享协作

- 未登录共享服务时为**本机演练（非多人协作）**：数据写入本机 SQLite，可通过角色切换演练完整流程。
- 在「系统设置 → 共享服务」连接 `server/` 提供的 FastAPI 服务（见 [server/README.md](server/README.md)）并登录后为**真实多人协作**：账号认证、权限校验、协作编辑（乐观锁 + 幂等操作）、申报与学校结果记录、消息与增量同步均由服务端处理。本地模拟数据不会冒充多人协作。
- 服务端不保存 GitHub Token、本机资产库与导出文件；验收后由桌面端将入库记录写入本机资产库。

## 开发与验证

```powershell
npm ci
npm run check
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --bundles nsis --target x86_64-pc-windows-msvc
```

共享服务：

```bash
cd server
pip install -r requirements-dev.txt
python3 -m pytest tests -q
uvicorn app.main:app --host 0.0.0.0 --port 8765
```

发布时将 NSIS 安装程序命名为 `Studio-OS_<version>_x64_Setup.exe`，版本标签 `vX.Y.Z`，稳定分支 `main`，开发分支 `develop`。修改数据形状时添加可重复执行的迁移并保留既有记录。

[架构](ARCHITECTURE.md) · [设计系统](DESIGN_SYSTEM.md) · [路线图](ROADMAP.md) · [变更记录](CHANGELOG.md) · [交接](HANDOVER.md)
