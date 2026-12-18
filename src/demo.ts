import { categoryKind, type Asset } from './types'
import type { Summary } from './modules/proposals/api'

function daysAgo(days: number) {
  return Date.now() - days * 86_400_000
}

const sampleSpecs: Array<[string, string, string, string, number, number, string, string]> = [
  ['Studio OS 桌面前端', '代码仓库', 'TypeScript / Tauri 2 / Vue 3', 'v0.4.0', 1, 0, 'Git 仓库 / studio-os', '在库'],
  ['Atlas 基础组件库', '组件库', 'Vue 3 组件与设计令牌', '1.2.0', 1, 0, '内部 Git / atlas-ui', '使用中'],
  ['焊接工艺与安全手册', '技术文档', 'PDF / Markdown', '2026.1', 1, 0, '工作室知识库', '在库'],
  ['ESP32-S3 开发板', '开发板', '双核 240MHz / WiFi / 8MB PSRAM', 'ESP32-S3-DevKitC', 6, 2, '2026-11 采购申请', '在库'],
  ['数字示波器', '设备', '100MHz 双通道', 'DS1102Z-E', 2, 1, '学院设备调剂', '使用中'],
  ['内六角扳手套装', '工具', '1.5-10mm 9 件套', 'S2 钢', 3, 1, '2026-09 采购申请', '在库'],
  ['3mm 椴木多层板', '板材', '600×400mm', 'B-3-600', 8, 3, '2026-10 采购申请', '在库'],
  ['0.8mm 焊锡丝', '耗材', '500g / 卷', 'SN-08', 2, 4, '2026-08 采购申请', '在库'],
  ['ST-Link V2 调试器', '工具', 'SWD / JTAG', 'ST-LINK/V2', 1, 0, '实验室借用', '借出'],
  ['3D 打印 PLA 耗材', '耗材', '1.75mm 黑色 1kg', 'PLA-BK', 0, 2, '2026-07 采购申请', '已耗尽'],
]

export const sampleAssets: Asset[] = sampleSpecs.map((item, index) => {
  const [name, category, description, version, quantity, minStock, purchaseSource, status] = item
  const kind = categoryKind(category)
  return {
    id: 'demo-a' + index,
    assetNo: 'AST-DEMO-' + String(index + 1).padStart(3, '0'),
    name,
    kind,
    category,
    tags: kind === 'digital' ? '示例, 研发' : '示例, 库存',
    version,
    description,
    location: kind === 'digital' ? 'Git / 工作室知识库' : ['A 柜 1 层', 'A 柜 2 层', 'B 柜 1 层', 'C 柜 3 层'][index % 4],
    github: kind === 'digital' ? 'https://github.com/studio-os' : '',
    nas: '',
    projectId: '',
    quantityMilli: quantity * 1000,
    unit: kind === 'digital' ? '份' : category === '板材' ? '张' : category === '耗材' ? '卷' : '件',
    minStockMilli: minStock * 1000,
    status: status === '在库' ? 'in_stock' : status === '使用中' ? 'in_use' : status === '借出' ? 'borrowed' : 'consumed',
    purchaseSource,
    proposalId: '',
    createdAt: daysAgo(30 + index),
    updatedAt: daysAgo(index),
    history: [
      {
        id: 'h-demo-' + index,
        at: daysAgo(30 + index),
        kind: 'created',
        note: '录入示例资产档案',
        actor: '演示数据',
      },
    ],
  }
})

export const sampleTopics: Summary[] = [
  {
    id: 'demo-t1', applicationNo: 'CG-DEMO-001', title: '春季工坊开发板与传感器补充',
    author: '林同学', teacher: '陈老师', partner: '周同学', status: 'submitted',
    category: '电子元器件', tags: ['工坊', '传感器'], favorite: true,
    budgetCents: 128600, updatedAt: daysAgo(0),
  },
  {
    id: 'demo-t2', applicationNo: 'CG-DEMO-002', title: '木工工作台夹具与进口多层板',
    author: '周同学', teacher: '陈老师', partner: '',
    status: 'draft', category: '板材', tags: ['木工'], favorite: false,
    budgetCents: 64500, updatedAt: daysAgo(1),
  },
  {
    id: 'demo-t3', applicationNo: 'CG-DEMO-003', title: '工作室 3D 打印耗材集中采购',
    author: '林同学', teacher: '陈老师', partner: '吴同学',
    status: 'executing', category: '耗材', tags: ['3D 打印', '耗材'], favorite: false,
    budgetCents: 89900, updatedAt: daysAgo(3),
  },
]
