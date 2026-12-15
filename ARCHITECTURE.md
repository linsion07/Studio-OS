# 架构

## 桌面与持久化

Vue Router 按模块懒加载。Pinia 的 workspace store 管理当前视图、记录和会话中的连接结果。真实数据通过类型化 Tauri 命令持久化，演示数据由独立的前端模块提供。SQLite 写入使用事务，任务关联验证与写入共享同一个事务，项目用归档状态保留历史关联。

`src-tauri/src/db.rs` 是本地数据库边界。数据使用 SQLite 的记录种类、ID 及 JSON 字段保存，数据库通过 `user_version` 标识迁移版本。初始化使用用户数据目录。SQLite 操作在阻塞线程池执行。页面使用分页渲染，在后续数据规模增大时可把查询、筛选和分页移动到 SQLite 命令层。

## 服务边界

`src-tauri/src/adapters.rs` 提供 GitHub REST、OpenAI 兼容模型发现和 WebDAV 命令。适配器单独存储非敏感配置，以连接 ID 寻址 Windows 凭据。服务请求使用异步 Rust、超时、取消、HTTP 错误映射和响应体大小上限。请求禁止自动重定向，凭据只发送给配置的端点。外部内容由 Vue 以文本渲染。

WebDAV 通过 `NasAdapter` 实现目录读取与容量属性。扩展协议时先实现适配器能力并补充设备验证，再映射到页面。硬件接口位于独立模块 `src/modules/hardware`。

## 扩展入口

自动化界面保留事件、定时、Webhook 与执行记录的模块边界。FastAPI 如需接入，作为桌面应用管理的独立进程，业务能力通过明确的版本化接口进入 Rust 服务层，安装包负责进程运行依赖。详见路线图。
