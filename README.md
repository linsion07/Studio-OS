# Studio OS

Studio OS 是面向工作室研发管理的 Windows 桌面应用。V0.2.0 在原有工作台、项目、任务和资产基础上增加协同提案与审批中心。

## 安装

从 [GitHub Releases](https://github.com/linsion07/Studio-OS/releases) 下载 `Studio-OS_0.2.0_x64_Setup.exe`。安装向导支持自定义安装位置、桌面及开始菜单快捷方式和卸载入口。安装包内置 WebView2 引导程序。首次安装且系统缺少 WebView2 时，引导程序会联网下载运行时。应用从快捷方式启动。

应用数据保存在 Windows 当前用户的应用数据目录，SQLite 文件为 `%APPDATA%\com.linsion.studioos\studio.sqlite3`。连接的密钥和密码由 Windows 凭据管理器保存。

## 使用

- 默认打开浅色本地工作区。在工作台点「查看演示」可预览示例数据，顶部横幅可退出演示。
- 用 `Ctrl+K` 搜索模块、项目、任务或资产。在工作台进入全屏看板，用 `Esc` 或顶部按钮退出。
- 项目信息、任务、资产档案和设置在重启后保留。看板支持拖拽，也支持用任务内的状态选择器移动。
- GitHub 连接需要对目标仓库有读权限的 Token。AI 使用供应商提供的 OpenAI 兼容 Base URL，实时获取 `/models`。NAS 使用 WebDAV 和设备授权账号浏览目录。
- 在「协同提案与审批」中保存草稿并登记伙伴邀请，切换本机角色后可协作、确认和审批。审批通过后可导出 Word 或 PDF。学校结果由人工登记。账户认证和网络同步仍在规划中。
- 服务界面按设备和 API 返回能力显示数据。费用、余额和设备健康等缺少数据源的读数显示为「不可用」。

## 开发

安装 Windows x64 MSVC 工具链、Windows SDK、Rust、Node.js 22 或以上。Python 后台目前为扩展边界。

```powershell
npm ci
npm run tauri dev
npm run check
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --bundles nsis --target x86_64-pc-windows-msvc
```

发布时将 `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis` 下的安装程序命名为 `Studio-OS_<version>_x64_Setup.exe`。版本标签采用 `vX.Y.Z`，稳定分支为 `main`，开发分支为 `develop`。

[架构](ARCHITECTURE.md) · [设计系统](DESIGN_SYSTEM.md) · [路线图](ROADMAP.md) · [变更记录](CHANGELOG.md) · [交接](HANDOVER.md)
