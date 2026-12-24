import { type Material, type Course, type Quote, type SchoolRow } from './api'
import { blank, validUrl } from './plan'
export const emptyCourse: Course = { major: '', lab: '', teacher: '', course: '' }
export const courseLabel = (c: Course) => [c.teacher, c.major, c.course, c.lab].filter(Boolean).join(' · ')
export const quote = (): Quote => ({ priceCents: 0, method: '', manufacturer: '', address: '', note: '' })
export function rowFor(m: Material, preset: Partial<Course> = {}): SchoolRow {
  return (
    m.school || {
      major: preset.major || '',
      lab: preset.lab || '',
      teacher: preset.teacher || '',
      course: preset.course || '',
      selected: 0,
      quotes: [
        { ...quote(), priceCents: m.priceCents, method: m.purchaseChannel, address: m.url },
        quote(),
        quote(),
      ],
    }
  )
}
export function syncRow(m: Material, row: SchoolRow) {
  const selected = row.quotes[row.selected]
  m.school = row
  m.priceCents = selected.priceCents
  m.purchaseChannel =
    selected.method || (selected.address ? (validUrl(selected.address) ? '网购' : '线下采购') : '')
  m.url = validUrl(selected.address) ? selected.address : ''
}
export function newMaterial(preset: Partial<Course> = {}) {
  const m = { ...blank(), unit: '', alternative: false }
  m.school = rowFor(m, preset)
  return m
}
export function attachRows(items: Material[], preset?: Partial<Course>) {
  return items.map((m) => ({ ...m, school: rowFor(m, preset) }))
}
export const listName = (items: Material[]) => {
  const names = items.filter((m) => !m.alternative && m.name.trim()).map((m) => m.name.trim())
  return names.length
    ? names[0].slice(0, 70) + (names.length > 1 ? ' 等 ' + names.length + ' 项' : '')
    : '新申购清单'
}
export function checkRows(items: Material[]) {
  const chosen = items.filter((m) => !m.alternative)
  if (!chosen.length) return '请添加物料'
  const keys = new Set<string>()
  for (const [i, m] of chosen.entries()) {
    const row = rowFor(m)
    const error = (v: string) => '第 ' + (i + 1) + ' 项 · ' + v
    if (!m.name.trim()) return error('填写物资设备名称')
    if (!m.specification.trim() && !m.model.trim()) return error('填写规格型号')
    if (!m.unit.trim() || !m.quantityMilli) return error('补充单位和数量')
    if (!m.priceCents) return error('请选择有效的意向单价')
    if (!m.purchaseChannel.trim() && !m.url) return error('填写购买方式或地址')
    for (const q of row.quotes)
      if (q.address.includes('://') && !validUrl(q.address)) return error('请核对商品链接')
    const key = JSON.stringify(
      [m.name, m.brand, m.specification, m.model, row.teacher, row.course, row.lab].map((x) => x?.trim()),
    )
    if (keys.has(key)) return error('相同物料请添加到同一项的报价行')
    keys.add(key)
  }
  return ''
}
