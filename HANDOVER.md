# 交接

## 常用入口

- `src/App.vue` 主窗口、侧栏、全局搜索与全屏。
- `src/store.ts` Pinia 与 Tauri IPC，`src/types.ts` 前端数据契约。
- `src/modules` 模块页面，`src/ui` 共用对话框、分页、空态、图表和计数。
- `src-tauri/src/db.rs` SQLite 事务，`schema.sql` 数据版本。
- `src-tauri/src/adapters.rs` 外部服务、凭据边界与取消。
- `src-tauri/tauri.conf.json` 安装配置，`installer-hooks.nsh` 桌面快捷方式。
- `.github/workflows/windows.yml` Windows 检查与标签构建。

## 后续工作

在 `develop` 开发，经检查后合入 `main`。修改数据形状时添加可重复执行的迁移，保留既有记录。新增服务能力时根据真实 API 或设备行为回传数据，并保留取消和超时。避免将用户数据库、个人配置、日志原文及密钥写入 Git。

仓库为私有。若上游接口不可达，使用本地 Mock 服务做契约测试，保持演示与本地工作区的状态独立。发布版本需要核验标签版本与三个清单文件一致。
