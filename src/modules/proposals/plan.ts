import { normalizeContent, subtotal, type Content, type Material } from './api'
export function blank(): Material {
  return {
    ...normalizeContent({ materials: [{} as Material] }).materials[0],
    id: crypto.randomUUID(),
    alternative: true,
  }
}
export function validUrl(v: string) {
  try {
    const u = new URL(v)
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && v.length <= 1500
  } catch {
    return false
  }
}
export function scaled(s: string, n: number) {
  if (!new RegExp('^\\d+(?:\\.\\d{1,' + n + '})?$').test(s)) return 0
  const [a, b = ''] = s.split('.')
  const v = Number(a + b.padEnd(n, '0'))
  return Number.isSafeInteger(v) && v <= (n === 2 ? 100000000 : 10000000) ? v : 0
}
export function issues(c: Content) {
  const errors: { id: string; label: string }[] = []
  function add(id: string, label: string) {
    errors.push({ id, label })
  }
  if (!c.title.trim()) add('title', '填写标题')
  if (!c.purpose.trim()) add('purpose', '填写采购用途')
  if (!c.materials.some((m) => !m.alternative)) add('add', '请将至少一件商品纳入采购')
  const seen = new Set<string>()
  c.materials.forEach((m, i) => {
    const check = (k: string, msg: string) => add(m.id + k, i + 1 + ' · ' + msg)
    if (m.url && !validUrl(m.url)) check('url', '链接格式错误')
    if (!m.quantityMilli && m.alternative) check('quantity', '填写备选数量')
    if (m.alternative) return
    if (!m.name.trim()) check('name', '填写商品名称')
    if (!m.unit.trim()) check('unit', '填写单位')
    if (!m.quantityMilli) check('quantity', '数量需大于零，最多三位小数')
    if (!m.priceCents || !subtotal(m)) check('price', '单价需大于零，最多两位小数')
    if (!m.specification.trim() && !m.model.trim()) check('spec', '补充规格或型号')
    if (!m.purchaseChannel.trim() && !m.url) check('source', '填写平台或链接')
    const key = [m.name, m.brand, m.specification, m.model].map((x) => x?.trim().toLowerCase()).join('|')
    if (m.name && seen.has(key)) check('name', '重复商品，请合并数量或区分规格')
    seen.add(key)
  })
  return errors
}
export async function picture(file: File, size = 520) {
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type) || file.size > 12000000)
    throw Error('请选择 12 MB 内的 PNG、JPEG 或 WebP 图片')
  const img = await createImageBitmap(file)
  const c = document.createElement('canvas'),
    k = Math.min(size / Math.max(img.width, img.height), 1)
  c.width = img.width * k
  c.height = img.height * k
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.drawImage(img, 0, 0, c.width, c.height)
  img.close()
  const url = c.toDataURL('image/jpeg', 0.82)
  if (url.length > (size > 520 ? 4000000 : 220000)) throw Error('请裁剪图片后重试')
  return url
}
