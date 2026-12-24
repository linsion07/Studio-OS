export type AssetKind = 'digital' | 'physical'
export type AssetStatus = 'in_stock' | 'in_use' | 'borrowed' | 'maintenance' | 'consumed' | 'archived'

export interface AssetHistoryEntry {
  id: string
  at: number
  kind: 'created' | 'updated' | 'inbound' | 'outbound' | 'status' | 'note'
  note: string
  actor?: string
  deltaMilli?: number
  proposalId?: string
  materialIndex?: number
}

export interface Asset {
  id: string
  assetNo: string
  name: string
  kind: AssetKind
  category: string
  tags: string
  version: string
  description: string
  location: string
  github: string
  nas: string
  projectId: string
  quantityMilli: number
  unit: string
  minStockMilli: number
  status: AssetStatus
  purchaseSource: string
  proposalId: string
  inboundKey?: string
  createdAt: number
  updatedAt: number
  history: AssetHistoryEntry[]
}

export interface Settings {
  id: 'studio'
  applicant?:string
  department?:string
  studio: string
  school: string
  logo: string
  courseTemplates?: import('./modules/proposals/api').Course[]
  purchaseForm?: import('./modules/proposals/college').SchoolFields
  pdfTemplate: 'official' | 'compact'
  appearance: 'classic' | 'airy'
  theme: 'light' | 'dark' | 'system'
  motion: boolean
  demo: boolean
  notifications: boolean
  serverUrl: string
}

export type ServiceKind = 'github' | 'ai' | 'nas'
export interface Connection {
  id: string
  kind: ServiceKind | string
  name: string
  url: string
  user: string
  model: string
  protocol: string
  projectId: string
}

export interface Notice {
  id: string
  name: string
  date: string
  at: number
  kind: string
  body: string
  proposalId: string
  role: string
  read: boolean
}

export interface WorkspaceRecords {
  asset: Asset
  settings: Settings
  connection: Connection
  notice: Notice
}
export type RecordKind = keyof WorkspaceRecords
export type WorkspaceRecord = {
  [K in RecordKind]: { kind: K; id: string; data: WorkspaceRecords[K] }
}[RecordKind] | { kind: string; id: string; data: Record<string, unknown> }

export const digitalCategories = ['代码仓库', '组件库', '技术文档', '其他数字资产']
export const physicalCategories = ['设备', '工具', '开发板', '电子元器件', '板材', '耗材', '其他实体资产']
export const assetCategories = [
  '设备', '工具', '开发板', '电子元器件', '板材', '耗材',
  '代码仓库', '组件库', '技术文档', '其他数字资产', '其他实体资产',
]
export const assetKindLabels: Record<AssetKind, string> = { digital: '数字资产', physical: '实体资产' }
export const assetStatusLabels: Record<AssetStatus, string> = {
  in_stock: '在库',
  in_use: '使用中',
  borrowed: '借出',
  maintenance: '维修中',
  consumed: '已耗尽',
  archived: '已归档',
}
export const assetStatusOptions = Object.keys(assetStatusLabels) as AssetStatus[]
export const noticeKindLabels: Record<string, string> = {
  github:'研发动态',
  invite: '协作邀请',
  comment: '评论回复',
  approval: '申报与学校结果',
  asset: '资产入库',
  system: '系统通知',
}

export function categoryKind(category: string): AssetKind {
  return category === '实体资产' || physicalCategories.includes(category) ? 'physical' : 'digital'
}

export function quantityText(milli: number) {
  if (!Number.isFinite(milli)) return '0'
  if (milli % 1000 === 0) return String(milli / 1000)
  return (milli / 1000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
}

export function normalizeAsset(raw: Record<string, unknown> & { id: string }): Asset {
  const category = typeof raw.category === 'string' && raw.category ? raw.category : '其他数字资产'
  const kind: AssetKind =
    raw.kind === 'physical' || raw.kind === 'digital' ? raw.kind : categoryKind(category)
  return {
    id: raw.id,
    assetNo: typeof raw.assetNo === 'string' ? raw.assetNo : '',
    name: typeof raw.name === 'string' ? raw.name : '',
    kind,
    category,
    tags: typeof raw.tags === 'string' ? raw.tags : '',
    version: typeof raw.version === 'string' ? raw.version : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    location: typeof raw.location === 'string' ? raw.location : '',
    github: typeof raw.github === 'string' ? raw.github : '',
    nas: typeof raw.nas === 'string' ? raw.nas : '',
    projectId: typeof raw.projectId === 'string' ? raw.projectId : '',
    quantityMilli: typeof raw.quantityMilli === 'number' ? raw.quantityMilli : 1000,
    unit: typeof raw.unit === 'string' && raw.unit ? raw.unit : '件',
    minStockMilli: typeof raw.minStockMilli === 'number' ? raw.minStockMilli : 0,
    status: typeof raw.status === 'string' ? (raw.status as AssetStatus) : 'in_stock',
    purchaseSource: typeof raw.purchaseSource === 'string' ? raw.purchaseSource : '',
    proposalId: typeof raw.proposalId === 'string' ? raw.proposalId : '',
    inboundKey: typeof raw.inboundKey === 'string' ? raw.inboundKey : undefined,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
    history: Array.isArray(raw.history) ? (raw.history as AssetHistoryEntry[]) : [],
  }
}

export function normalizeNotice(id: string, raw: Record<string, unknown>): Notice {
  const date = typeof raw.date === 'string' ? raw.date : ''
  const at = typeof raw.at === 'number' && raw.at > 0 ? raw.at : date ? Date.parse(date) || 0 : 0
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : id,
    name: typeof raw.name === 'string' ? raw.name : '系统通知',
    date,
    at,
    kind: typeof raw.kind === 'string' ? raw.kind : 'system',
    body: typeof raw.body === 'string' ? raw.body : '',
    proposalId: typeof raw.proposalId === 'string' ? raw.proposalId : '',
    role: typeof raw.role === 'string' ? raw.role : 'all',
    read: Boolean(raw.read),
  }
}
