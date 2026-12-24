import { invoke } from '@tauri-apps/api/core'
import type { SharedUser } from '../../shared'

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
  | 'accepted'
  | 'archived'

export interface Quote {
  method: string
  manufacturer: string
  address: string
  note: string
  priceCents: number
}
export interface Course {
  major: string
  lab: string
  teacher: string
  course: string
}
export interface SchoolRow extends Course {
  selected: number
  quotes: Quote[]
}
export interface Material {
  school?: SchoolRow
  brand?: string
  reason?: string
  id: string
  name: string
  specification: string
  model: string
  unit: string
  quantityMilli: number
  priceCents: number
  purchaseChannel: string
  url: string
  image: string
  alternativeTo: string
  alternative: boolean
}

export interface Content {
  background?: string
  expectedOutcome?: string
  title: string
  purpose: string
  necessity: string
  selectionRationale: string
  budgetNote: string
  notes: string
  category: string
  tags: string[]
  favorite: boolean
  projectId: string
  materials: Material[]
}

export interface Links {
  projectId: string
  taskId: string
  assetId: string
  nasPath: string
}

export interface InboundRecord {
  assetId: string
  name: string
  materialIndex: number
  mode: 'new' | 'increment'
  quantityMilli: number
  unit: string
}

export interface Invite {
  accountId?: string
  name: string
  status: 'pending' | 'accepted' | 'declined'
}

export interface Proposal {
  id: string
  applicationNo: string
  status: Status
  version: number
  revision: number
  author: string
  authorId?: string
  teacher: string
  teacherId?: string
  partner: Invite | null
  authorConfirmed: boolean
  partnerConfirmed: boolean
  submittedRevision: number | null
  content: Content
  links: Links
  inboundAssets: InboundRecord[]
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
  applicationNo: string
  title: string
  author: string
  teacher: string
  partner: string
  status: Status
  category: string
  tags: string[]
  favorite: boolean
  budgetCents: number
  updatedAt: number
}

export interface Queue {
  items: Summary[]
  total: number
}

export type SchoolResult = 'approved' | 'returned' | 'rejected'
export type TopicFilter = 'all' | 'favorite' | 'archived' | 'review'

export interface InboundItem {
  materialIndex: number
  mode: 'new' | 'increment' | 'skip'
  assetId: string
  name: string
  category: string
  location: string
  quantityMilli: number
}

export type Change =
  | { type: 'create'; author: string; teacher: string; teacherId?: string; content: Content }
  | { type: 'save'; content: Content }
  | { type: 'favorite'; favorite: boolean }
  | { type: 'archiveTopic' }
  | { type: 'invite'; name: string; accountId?: string }
  | { type: 'removeInvite' }
  | { type: 'respondInvite'; accept: boolean }
  | { type: 'comment'; body: string; replyTo: number | null }
  | { type: 'rate'; score: number; body: string }
  | { type: 'confirm' }
  | { type: 'withdraw' | 'issue' | 'reopen' }
  | { type: 'submit' }
  | { type: 'recordSchool'; result: SchoolResult; note: string; reference: string; decisionDate: string }
  | { type: 'updateLinks'; links: Links }
  | { type: 'start' }
  | { type: 'accept'; note: string; items: InboundItem[] }
  | { type: 'archive'; note: string }

export interface ExportContext {
  locked: Proposal
  approval: Event | null
  draft: boolean
}
export type ExportFormat = 'docx' | 'pdf' | 'xlsx'

export interface ProposalRepository {
  list(query: string, filter: TopicFilter, page: number, size?: number): Promise<Queue>
  read(id: string, eventPage: number): Promise<Detail>
  snapshot(id: string, revision: number, submitted: boolean): Promise<Content>
  change(id: string, version: number, role: Role, change: Change): Promise<Detail>
  exportContext(id: string, draft: boolean, revision?: number): Promise<ExportContext>
  saveExport(format: ExportFormat, filename: string, bytes: Uint8Array): Promise<string | null>
  users?: (query: string, role?: string) => Promise<SharedUser[]>
}

export function normalizeContent(raw: Partial<Content> | undefined | null): Content {
  const content = raw ?? {}
  const materials = Array.isArray(content.materials) ? content.materials : []
  return {
    background: content.background ?? '',
    expectedOutcome: content.expectedOutcome ?? '',
    title: content.title ?? '',
    purpose: content.purpose ?? '',
    necessity: content.necessity ?? '',
    selectionRationale: content.selectionRationale ?? '',
    budgetNote: content.budgetNote ?? '',
    notes: content.notes ?? '',
    category: content.category ?? '',
    tags: Array.isArray(content.tags) ? content.tags : [],
    favorite: Boolean(content.favorite),
    projectId: content.projectId ?? '',
    materials: materials.map((item, index) => ({
      school: item.school,
      brand: item.brand ?? '',
      reason: item.reason ?? '',
      id: item.id || `m${index}`,
      name: item.name ?? '',
      specification: item.specification ?? '',
      model: item.model ?? '',
      unit: item.unit ?? '件',
      quantityMilli: typeof item.quantityMilli === 'number' ? item.quantityMilli : 1000,
      priceCents: typeof item.priceCents === 'number' ? item.priceCents : 0,
      purchaseChannel: item.purchaseChannel ?? '',
      url: item.url ?? '',
      image: item.image ?? '',
      alternativeTo: item.alternativeTo ?? '',
      alternative: Boolean(item.alternative),
    })),
  }
}

export function normalizeDetail(detail: Detail): Detail {
  return {
    ...detail,
    proposal: {
      ...detail.proposal,
      applicationNo: detail.proposal.applicationNo || '',
      partner: detail.proposal.partner
        ? { ...detail.proposal.partner, accountId: detail.proposal.partner.accountId || '' }
        : null,
      inboundAssets: detail.proposal.inboundAssets ?? [],
      content: normalizeContent(detail.proposal.content),
    },
    events: detail.events ?? [],
  }
}

export function normalizeExportContext(context: ExportContext): ExportContext {
  return {
    locked: { ...context.locked, content: normalizeContent(context.locked.content) },
    approval: context.approval ?? null,
    draft: Boolean(context.draft),
  }
}

export const localProposals: ProposalRepository = {
  list: (query, filter, page, size = 15) =>
    invoke<Queue>('proposal_list', { query, filter, page, size }).then(normalizeQueue),
  read: (id, eventPage) => invoke<Detail>('proposal_read', { id, eventPage }).then(normalizeDetail),
  snapshot: (id, revision, submitted) =>
    invoke<Content>('proposal_snapshot', { id, revision, submitted }).then(normalizeContent),
  change: (id, version, role, change) =>
    invoke<Detail>('proposal_mutate', { mutation: { id, version, role, change } }).then(normalizeDetail),
  exportContext: (id, draft, revision) =>
    invoke<ExportContext>('proposal_export_context', { id, draft, revision }).then(
      normalizeExportContext,
    ),
  saveExport: (format, filename, bytes) =>
    invoke('proposal_save_export', { format, filename, bytes: Array.from(bytes) }),
}

export function normalizeQueue(queue: Queue): Queue {
  return {
    items: (queue.items ?? []).map((item) => ({
      ...item,
      applicationNo: item.applicationNo || '',
      category: item.category || '',
      tags: Array.isArray(item.tags) ? item.tags : [],
      favorite: Boolean(item.favorite),
    })),
    total: queue.total ?? 0,
  }
}

export const roleLabels: Record<Role, string> = {
  initiator: '普通成员',
  partner: '协作者',
  teacher: '负责人老师',
}
export const statusLabels: Record<Status, string> = {
  draft: '草稿',
  returned: '待修改',
  submitted: '已定稿',
  teacherApproved: '待登记学校结果',
  teacherRejected: '已驳回',
  schoolApproved: '学校已批准',
  schoolRejected: '学校未批准',
  executing: '采购执行中',
  accepted: '已验收待归档',
  archived: '已归档',
}
export const purchaseChannels = ['网购', '线下采购', '其他']
export const topicCategories = [
  '电子元器件',
  '设备工具',
  '实验耗材',
  '板材与结构件',
  '软件与数据',
  '办公与文档',
  '其他',
]

export const eventLabels: Record<string, string> = {
  created: '创建采购话题',
  saved: '保存方案修订',
  favorited: '更新收藏状态',
  topicArchived: '归档采购话题',
  invited: '邀请协作者',
  inviteRemoved: '撤销协作邀请',
  inviteAccepted: '接受协作邀请',
  inviteDeclined: '婉拒协作邀请',
  comment: '发表评论',
  rating: '提交评价',
  confirmed: '确认当前版本',
  issued: '申购清单定稿',
  withdrawn: '撤销确认',
  reopened: '重新编辑',
  submitted: '旧版申报',
  teacherApproved: '负责人老师审批通过（旧流程）',
  teacherReturned: '负责人老师退回修改（旧流程）',
  teacherRejected: '负责人老师驳回（旧流程）',
  schoolApproved: '登记学校批准',
  schoolReturned: '登记学校退回补正',
  schoolRejected: '登记学校未批准',
  linked: '更新执行关联',
  started: '开始采购执行',
  accepted: '到货验收并入库',
  archived: '完成归档',
}

export const inviteLabels: Record<string, string> = {
  pending: '待响应',
  accepted: '已加入',
  declined: '已婉拒',
}
export const changeTypeLabels: Record<string, string> = {
  new: '新建资产档案',
  increment: '增加现有资产库存',
  skip: '暂不入库',
}

export const subtotal = (item: Material) =>
  Math.floor((item.quantityMilli * item.priceCents + 500) / 1000)
// A missing or unverified price/quantity contributes zero, including after rounding.
export const awaitingPrice = (item: Material) => subtotal(item) <= 0
export const purchasedMaterials = (content: Content) =>
  content.materials.filter((item) => !item.alternative && !awaitingPrice(item))
export const budget = (content: Content) =>
  purchasedMaterials(content).reduce((sum, item) => sum + subtotal(item), 0)
export const alternativesTotal = (content: Content) =>
  content.materials.filter((item) => item.alternative).reduce((sum, item) => sum + subtotal(item), 0)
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
export const dateText = (ms: number) =>
  new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms)

export { quantityText } from '../../types'
