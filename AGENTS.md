# Studio OS 前端约定

修改界面前阅读 DESIGN_SYSTEM.md、SIDEBAR_DESIGN.md 和 MOTION_DESIGN.md，沿用已安装的 Apple Design Skill。保留 Windows 原生窗口、中文排版及紫色品牌。

- 优先复用 src/design 和 src/ui。新增颜色必须检查浅深主题。经典和轻透共用布局与交互，磨砂只给浮动导航和菜单。
- 一级图标栏和二级目录分工。通过 useDirectory 接入页面已有命令，保持路由守卫、草稿、权限、演示隔离和预算逻辑。
- 复用语义化表单与 Lucide 图标，提供键盘焦点、悬停、禁用和减少动态效果。禁止截图贴图、霓虹渐变和嵌套装饰卡片。
- 新交互补充到设置中的组件预览。发布前运行 npm run build，使用独立测试标识验证 Tauri 窗口、三档缩放、四种样式组合、折叠、快速操作和数据恢复。不得提交用户数据库、密钥、参考素材或个人截图。
