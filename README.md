# Studio OS

Studio OS 是面向高校工作室研发与采购管理的 Windows 桌面应用（Tauri 2 + Vue 3 + TypeScript + Rust，v0.9.0），提供工作台、物料协同申报、资产管理、消息中心、GitHub 只读监测、Studio AI 与系统设置。

在「系统设置 → 外观与动效」切换经典或轻透，在「数据与高级 → 开发者工具」打开「组件预览」试用控件。Ctrl+B 收放目录，Ctrl+K 搜索，Alt+1–6 切换模块，Ctrl+J 呼出助手，Ctrl+Shift+V 从剪贴板导入商品。参见 [设计系统](DESIGN_SYSTEM.md)、[侧栏](SIDEBAR_DESIGN.md) 与 [动效](MOTION_DESIGN.md)。

## 开发团队

| 职责 | 成员 |
| --- | --- |
| 项目负责人 | [linsion07](https://github.com/linsion07) |
| AI 协作开发 | [OpenAI Codex](https://openai.com/codex/) · [Qoder](https://qoder.com/en) |

## 安装

v0.9.0 仅本机构建，可按下方命令生成安装包。已发布版本见 [GitHub Releases](https://github.com/linsion07/Studio-OS/releases)。安装包内置 WebView2 引导程序。应用数据保存在 `%APPDATA%\com.linsion.studioos\studio.sqlite3`，GitHub Token 由 Windows 凭据管理器保存。

## 功能

- **综合工作台**：资产统计与库存预警、GitHub 动态、物料申报进度、待处理事项与资产分类分布。
- **物料申报** 支持个人或两人协作，从想法、选材、确认到 PDF 交付。输入标题即可开始。更改方案需重新确认，定稿后可重开新版本。请自行将文件交给老师。
- **Studio AI** 支持流式对话、停止生成和本机历史。可选择库存摘要或仓库快照填入输入框，确认发送后才调用模型。每次附带最近 10 条上下文。对话记录和仓库快照保存在本机 SQLite，使用共享电脑时请注意隐私。
- **对话清单** 可先写用途，再粘贴最多 6 张已裁剪图片和 3 个商品链接。检查内容并点击发送后才读取公开页面及调用模型。图片需要视觉模型，聊天记录不存原图。网页无法读取时，补截图或文字并选择「仅读取我的输入」。支持继续追问改数量、核对价格、查询本机库存、编辑清单。相关清单会随追问发送。确认后才创建申报草稿或入库。
- **智能商品导入** 一次读取一个公开商品链接，或使用多件商品的文字、最多 6 张已裁剪的截图。不会登录平台或读取个人购物车。识别后检查价格、包装、库存和来源，可加入当前话题、新建采购草稿或按实收数量建立独立实体档案。默认备选不计预算，入库不会直接合并相似档案。
- **模型配置** 在「系统设置 → Studio AI」选择供应商、核对 Base URL 并填写密钥。通过「获取模型」选择 ID 或手动输入。支持 OpenAI 兼容的 Chat Completions 接口。测试文字和内置图片可能产生费用。截图需要视觉模型。仅粘贴已脱敏的商品内容，先检查再发送。公开网页读取失败请改用截图或文字。优惠价、截图价格与不确定内容请自行核实。
- **任务分配** 最多保存 16 条本机模型配置。按日常对话、商品文字、截图、研发简报、采购文案选用，聊天失败后可手动切换备用模型。切换前留意目标地址，最近 10 条上下文会随下一次发送交给所选模型。旧版凭据沿用首个位置。
- **用量与预算** 在编辑模型的「兼容性与计价」中填写每百万 Token 的人民币单价。按供应商返回的输入和输出 Token 估算本机月度用量，已知费用达到非零预算后暂停下次调用。未返回用量、未配置价格、请求中断等情况可能漏计，不能替代供应商限额。密钥只保存在 Windows 凭据管理器。
- **资产管理**：实体/数字资产增删改查、编号 `AST-YYYYMMDD-序列`、库存与预警线、位置、状态、采购来源、关联申报、入库历史与防重复入库。
- **消息中心**：协作邀请、评论/回复、申报与学校结果、资产入库通知，支持未读筛选、搜索与跳转话题。
- **项目监测** 在 GitHub 开发中心选择连接，按 owner/repo 添加最多 20 个仓库。运行期间每 5、15、30 或 60 分钟检查，每类取首页最多 30 条，首次建立基线，此后可接收变动摘要。区分已关闭和已合并 PR，进度按开放里程碑的关闭事项占比计算。更新频繁时可能遗漏中间事件。接口超时保留旧快照，限流时延后检查。建议多仓库配置只读 Token。
- **GitHub 开发中心**：仓库、提交、分支、Issue、Pull Request、Actions、Release 浏览，Token 通过凭据管理器保存，不写入数据库或导出。
- **系统设置**：共享服务账号注册/登录与退出、学校/工作室/Logo、PDF 模板（公文式/紧凑）、主题与动效、GitHub 连接、演示模式。

## 本机模式与共享协作

- 未登录共享服务时为**本机演练（非多人协作）**：数据写入本机 SQLite，可通过角色切换演练完整流程。
- 在「系统设置 → 账号与协作」连接 `server/` 提供的 FastAPI 服务（见 [server/README.md](server/README.md)）并登录后为**真实多人协作**：账号认证、权限校验、协作编辑（乐观锁 + 幂等操作）、申报快照、消息与增量同步均由服务端处理。本地模拟数据不会冒充多人协作。
- 服务端不保存 GitHub Token、本机资产库与导出文件。使用共享功能请升级到对应的 v0.5.0 服务端。历史 PDF 原件仅在生成设备本地缓存，建议另存。其他设备按定稿快照与本机模板重新生成。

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
