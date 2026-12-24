import { rowFor } from '../proposals/school'
import { normalizeAsset, type Asset } from '../../types'
import { money, subtotal, type Material } from '../proposals/api'

export type Product = Material & {
  pack?: string
  piece?: string
  category?: string
  hint?: string
  suggested?: number
  manufacturer?: string
}
export const sensitive = (s: string) =>
  /(?:1[3-9]\d{9}\b|[\w.-]+@[\w.-]+\.\w+|sk-[\w-]{10,}|gh[pousr]_|github_pat_|收货人|收货地址|订单编号|我的账号|登录密码|身份证|Authorization:|Cookie:)/i.test(
    s,
  )
const key = (s: string) => s.toLowerCase().replace(/[\s-]/g, '')
export function candidates(row: Product, assets: Asset[]) {
  const name = key(row.name),
    model = key(row.model || '')
  if (!name && !model) return []
  return assets
    .filter(
      (a) =>
        a.kind === 'physical' &&
        a.status !== 'archived' &&
        ((name &&
          (name === key(a.name) ||
            (Math.min(name.length, key(a.name).length) >= 3 &&
              (name.includes(key(a.name)) || key(a.name).includes(name))))) ||
          (model.length >= 3 && key(a.name + ' ' + a.description).includes(model))),
    )
    .slice(0, 4)
}
export function packed(row: Product) {
  const units = Number(row.pack || 1)
  if (!Number.isInteger(units) || units < 1 || units > 100000 || row.quantityMilli * units > 1_000_000_000)
    return 0
  return row.quantityMilli * units
}
export function toAsset(row: Product, location: string) {
  const now = Date.now(),
    id = 'goods-' + row.id
  const packageText =
    Number(row.pack) > 1 ? row.quantityMilli / 1000 + row.unit + ' × ' + row.pack + row.piece : ''
  const price = row.priceCents ? '采购小计 ¥' + money(subtotal(row)) : '单价待核实'
  return normalizeAsset({
    id,
    name: row.name.trim(),
    assetNo: 'AI-' + row.id.slice(0, 12).toUpperCase(),
    kind: 'physical',
    category: row.category || '其他实体资产',
    unit: Number(row.pack) > 1 ? row.piece : row.unit,
    quantityMilli: packed(row),
    status: 'in_stock',
    description: [row.brand, row.model, row.specification, packageText, price, row.reason, row.url]
      .filter(Boolean)
      .join('\n'),
    purchaseSource: row.purchaseChannel,
    location,
    createdAt: now,
    updatedAt: now,
    history: [
      {
        id: crypto.randomUUID(),
        kind: 'created',
        at: now,
        deltaMilli: packed(row),
        note: '商品核对入库 · ' + price,
      },
    ],
  })
}
export function material(row: Product): Material {
  const { pack, piece, category, hint, suggested, manufacturer, ...m } = row
  if (Number(pack) > 1 && piece) {
    const spec = pack + piece + '/' + m.unit
    if (!m.specification.includes(spec)) m.specification = [m.specification, spec].filter(Boolean).join(' · ')
  }
  if (manufacturer) {
    m.school=rowFor(m)
    m.school.quotes[0].manufacturer=manufacturer
  }
  return m
}
