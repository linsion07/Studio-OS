import { invoke } from '@tauri-apps/api/core'

export type Role = 'initiator' | 'partner' | 'teacher'
export type Status =
  | 'draft'
  | 'returned'
  | 'submitted'
  | 'teacherApproved'
  | 'teacherRejected'
  | 'schoolApproved'
  | 'schoolRejected'
  | 'executing'
  | 'archived'

export interface Material {
  name: string
  specification: string
  unit: string
  quantityMilli: number
  priceCents: number
  url: string
  image: string
  alternative: boolean
}

export interface Content {
  title: string
  purpose: string
  notes: string
  projectId: string
  materials: Material[]
}

export interface Links {
  projectId: string
  taskId: string
  assetId: string
  nasPath: string
}

export interface Proposal {
  id: string
  status: Status
  version: number
  revision: number
  author: string
  teacher: string
  partner: { name: string; status: 'pending' | 'accepted' | 'declined' } | null
  authorConfirmed: boolean
  partnerConfirmed: boolean
  submittedRevision: number | null
  content: Content
  links: Links
  createdAt: number
  updatedAt: number
}

export interface Event {
  version: number
  revision: number
  at: number
  actor: Role
  name: string
  kind: string
  note: string
  replyTo: number | null
  score: number | null
  reference: string | null
  decisionDate: string | null
  status: Status
}

export interface Detail {
  proposal: Proposal
  events: Event[]
  eventCount: number
}

export interface Summary {
  id: string
  title: string
  author: string
  teacher: string
  partner: string
  status: Status
  budgetCents: number
  updatedAt: number
}

export type ReviewDecision = 'approve' | 'return' | 'reject'
export type SchoolResult = 'approved' | 'returned' | 'rejected'

export type Change =
  | { type: 'create'; author: string; teacher: string; content: Content }
  | { type: 'save'; content: Content }
  | { type: 'invite'; name: string }
  | { type: 'removeInvite' }
  | { type: 'respondInvite'; accept: boolean }
  | { type: 'comment'; body: string; replyTo: number | null }
  | { type: 'rate'; score: number; body: string }
  | { type: 'confirm' }
  | { type: 'submit' }
  | { type: 'review'; decision: ReviewDecision; note: string }
  | { type: 'recordSchool'; result: SchoolResult; note: string; reference: string; decisionDate: string }
  | { type: 'updateLinks'; links: Links }
  | { type: 'start' }
  | { type: 'archive'; note: string }

export interface ExportContext {
  locked: Proposal
  approval: Event
}
export type ExportFormat = 'docx' | 'pdf'

interface ProposalRepository {
  list(query: string, review: boolean, page: number): Promise<{ items: Summary[]; total: number }>
  read(id: string, eventPage: number): Promise<Detail>
  snapshot(id: string, revision: number, submitted: boolean): Promise<Content>
  change(id: string, version: number, role: Role, change: Change): Promise<Detail>
  exportContext(id: string): Promise<ExportContext>
  saveExport(format: ExportFormat, filename: string, bytes: Uint8Array): Promise<string | null>
}

export const proposals: ProposalRepository = {
  list: (query, review, page) => invoke('proposal_list', { query, review, page }),
  read: (id, eventPage) => invoke('proposal_read', { id, eventPage }),
  snapshot: (id, revision, submitted) => invoke('proposal_snapshot', { id, revision, submitted }),
  change: (id, version, role, change) =>
    invoke('proposal_mutate', { mutation: { id, version, role, change } }),
  exportContext: (id) => invoke('proposal_export_context', { id }),
  saveExport: (format, filename, bytes) =>
    invoke('proposal_save_export', { format, filename, bytes: Array.from(bytes) }),
}

export const roleLabels: Record<Role, string> = {
  initiator: '发起人',
  partner: '协作者',
  teacher: '负责人老师',
}
export const statusLabels: Record<Status, string> = {
  draft: '草稿',
  returned: '待修改',
  submitted: '待老师审批',
  teacherApproved: '待登记学校结果',
  teacherRejected: '老师已驳回',
  schoolApproved: '学校已批准',
  schoolRejected: '学校未批准',
  executing: '执行中',
  archived: '已归档',
}

export const eventLabels: Record<string, string> = {
  created: '创建提案',
  saved: '保存修订',
  invited: '登记邀请',
  inviteRemoved: '撤销邀请',
  inviteAccepted: '接受协作',
  inviteDeclined: '婉拒协作',
  comment: '发表评论',
  rating: '提交评价',
  confirmed: '确认版本',
  submitted: '提交并锁定版本',
  teacherApproved: '老师审批通过',
  teacherReturned: '老师退回修改',
  teacherRejected: '老师驳回',
  schoolApproved: '登记学校批准',
  schoolReturned: '登记学校要求补正',
  schoolRejected: '登记学校未批准',
  linked: '更新执行关联',
  started: '开始执行',
  archived: '执行完成并归档',
}

export const inviteLabels = { pending: '待响应', accepted: '已加入', declined: '已婉拒' }
export const subtotal = (item: Material) => Math.floor((item.quantityMilli * item.priceCents + 500) / 1000)
export const budget = (content: Content) =>
  content.materials.filter((item) => !item.alternative).reduce((sum, item) => sum + subtotal(item), 0)
export const money = (cents: number) =>
  (cents / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const moment = (ms: number) =>
  new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(ms)
