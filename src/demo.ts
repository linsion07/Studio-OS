import type { Asset, Project, Task } from './types'

export const sampleProjects: Project[] = [
  { id:'p1', name:'Studio OS', description:'桌面工作台 · V0.1.0 Foundation', status:'active', color:'violet', due:'', repo:'studio-os' },
  { id:'p2', name:'Atlas 组件库', description:'跨项目设计系统与交互组件', status:'active', color:'blue', due:'', repo:'atlas-ui' },
  { id:'p3', name:'知识库索引', description:'工作室文档检索与知识管理', status:'active', color:'green', due:'', repo:'' },
  { id:'p4', name:'素材归档计划', description:'NAS 分层目录与资产元数据', status:'paused', color:'orange', due:'', repo:'' },
]
function relativeDate(offset: number) {
  const date = new Date()
  date.setDate(date.getDate()+offset)
  return date.toISOString()
}
const names = ['完善应用导航与快捷键','验证窗口缩放和深色主题','归档 NSIS 安装包','整理组件迁移手册','更新凭据配置说明','复核 SQLite 迁移','为资产分类补充标签','设计知识库检索流程','录入工作室动作库','核对 NAS 目录权限','建立项目交付清单','记录发布日志','验收 GitHub 连接','校验备份目录结构','完善图表说明','录制操作示例','补充键盘导航测试','检查应用图标']
export const sampleTasks: Task[] = names.map((name,index) => ({
  id:'t'+index, name, projectId:'p'+(index%4+1), parentId:'', description:'',
  status:index < 2 || index === 4 ? 'doing' : index%5===2 ? 'todo' : 'done',
  priority:index%4===0?'high':'normal',
  due:relativeDate(index%6+1).slice(0,10), created:relativeDate(-index%11),
  completed:index < 2 || index === 4 || index%5===2 ? '' : relativeDate(-index%7),
}))
const assets = ['Studio OS 前端','Atlas 基础组件','窗口过渡与动效','产品原型模型','版本摘要模板','Apple Design 审查指南','发布检查 Agent','Windows QA 安装包','接口命名规范','操作演示录像','数据图表组件','项目交付模板']
export const sampleAssets: Asset[] = assets.map((name,i) => ({
  id:'a'+i,name,version:i%3===0?'0.1.0':'1.0',category:['代码仓库','UI 组件','动画库','3D 模型','Prompt','Skills','Agent','安装包','文档','媒体','UI 组件','文档'][i],
  tags:i%2?'内部, 研发':'工作室, 归档',description:'用于预览资产详情、分类和项目关联的示例记录。',
  location:'示例存储 / Studio',github:'',nas:'',projectId:'p'+(i%4+1),
}))
