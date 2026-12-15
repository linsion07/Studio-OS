export interface Project {
  id: string; name: string; description: string; status: 'active' | 'paused' | 'archived'
  color: string; due: string; repo: string
}
export type TaskStatus = 'todo' | 'doing' | 'done'
export interface Task {
  id: string; name: string; description: string; status: TaskStatus
  projectId: string; parentId: string; priority: 'high' | 'normal' | 'low'
  due: string; created: string; completed: string
}
export interface Asset {
  id: string; name: string; category: string; tags: string; version: string; description: string
  location: string; github: string; nas: string; projectId: string
}
export interface Settings {
  id: 'studio'; studio: string; theme: 'light' | 'dark' | 'system'; motion: boolean
  demo: boolean; notifications: boolean
}
export type ServiceKind = 'github' | 'ai' | 'nas'
export interface Connection {
  id: string; kind: ServiceKind; name: string; url: string; user: string; protocol: string
  model: string; projectId: string
}
export interface Notice { id: string; name: string; date: string }
export interface WorkspaceRecords {
  project: Project; task: Task; asset: Asset; settings: Settings; connection: Connection; notice: Notice
}
export type RecordKind = keyof WorkspaceRecords
export type WorkspaceRecord = { [K in RecordKind]: { kind: K; id: string; data: WorkspaceRecords[K] } }[RecordKind]
export const taskLabels = { todo: '待处理', doing: '进行中', done: '已完成' }
export const projectLabels = { active: '进行中', paused: '待启动', archived: '已归档' }
export const priorities = { high: '高优先级', normal: '普通', low: '低优先级' }
export const assetCategories = ['代码仓库','UI 组件','动画库','3D 模型','Prompt','Skills','Agent','安装包','文档','媒体','实体资产']
export const serviceLabels = { github: 'GitHub', ai: 'AI 大模型', nas: 'NAS 存储' }
