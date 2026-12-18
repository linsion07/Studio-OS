# 设计系统

## 依据

识别和审查 [Apple Design Skill](https://github.com/dickwu/apple-design-skill/tree/244c4464ceac61de5aedbf5e406fe4734bade999)，采用其中的 Tauri 跨平台映射。结合 Apple HIG 的 [Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars)、[Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)、[Motion](https://developer.apple.com/design/human-interface-guidelines/motion) 和 [Charting data](https://developer.apple.com/design/human-interface-guidelines/charting-data)。第二张参考图主要影响紧凑工具栏、并列面板、浅色细分割、侧栏与图表密度。Studio OS 使用自有紫色品牌和 Windows 系统字体。

## 交互与视觉

- 低饱和语义色由 `src/theme.css` 统一维护。工作区、侧栏、面板、强调色、成功、提醒、错误、文字和边框各自分层。
- 紧凑桌面间距以 4px 递进，主要按钮高度 32px，面板圆角 11px。表格或列表分割次要信息，面板仅在需要形成独立数据区域时使用。
- 字体使用 Segoe UI 和 Microsoft YaHei UI 回退。数字使用表格数字。图标使用一致的 Lucide 线性样式。
- 左侧导航保留当前位置，顶部提供图标操作和全局搜索。紧凑窗口折叠导航标签。布局用 CSS 相对单位和媒体查询适应桌面缩放。
- 键盘焦点可见，图标按钮提供可访问名称。模态使用原生 `dialog`，对话框退出时恢复焦点。状态使用文本和颜色共同表达。
- 任务趋势使用柱线组合，附图例、时间范围、悬停明细及可访问数据说明。服务状态和本地项目进度独立呈现。

## Motion Tokens

`--fast` 120ms 用于悬停与按压，`--normal` 190ms 用于状态及页面切换，`--sheet` 240ms 用于对话框和进度变化。图表进入和更新为 300ms / 250ms，数值变化为 250ms。系统减少动态效果与应用动画开关都会生效。

## 平台选择

保留 Windows 的原生窗口控件。按 Studio OS 的产品要求默认浅色，支持深色与跟随系统。浅、深外观共享组件结构。
