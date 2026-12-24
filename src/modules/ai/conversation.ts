import { invoke } from '@tauri-apps/api/core'
import { blank, scaled } from '../proposals/plan'
import { sensitive, type Product } from './goods'
import { cleanPage, priceInText, quantityInText, safeLink, splitLinks } from './source'
import type { Usage } from './meter'

export const intents = {
  purchase: '采购申请',
  receive: '已购入库',
  inventory: '库存核对',
  compare: '商品对比',
  quote: '价格清单',
  inspect: '商品清单',
}
export interface Sheet {
  id: string
  intent: keyof typeof intents
  title: string
  purpose: string
  background: string
  necessity: string
  selectionRationale: string
  rows: Product[]
  saved?: 'purchase' | 'receive'
  target?: string
}
export interface Turn {
  role: 'assistant' | 'user'
  content: string
  incomplete?: boolean
  model?: string
  sheet?: Sheet
  photos?: number
  domains?: string[]
}
export function previousSheet(messages: Turn[]) {
  return messages
    .slice()
    .reverse()
    .find((m) => m.sheet)?.sheet
}
function compact(sheet?: Sheet) {
  if (!sheet) return
  const { intent, title, purpose, background, necessity, selectionRationale } = sheet
  return {
    intent,
    title,
    purpose,
    background,
    necessity,
    selectionRationale,
    products: sheet.rows.map((p, i) => ({
      previousIndex: i + 1,
      name: p.name,
      model: p.model,
      specification: p.specification,
      brand: p.brand,
      quantity: p.quantityMilli / 1000,
      unit: p.unit,
      price: p.priceCents ? p.priceCents / 100 : '',
      packSize: p.pack,
      pieceUnit: p.piece,
      reason: p.reason,
      alternative: p.alternative,
    })),
  }
}
type Source = { index: number; host: string; text: string }
export async function readPages(links: string[], id: string, skip: boolean, active: () => boolean) {
  const pages: Source[] = []
  for (const url of links) {
    if (!active()) throw Error('已取消')
    const host = new URL(url).hostname
    let text = ''
    if (!skip) {
      try {
        const html = await invoke<string>('recognize', {
          id,
          url,
          text: '',
          image: '',
        })
        text = splitLinks(cleanPage(html)).text.slice(0, Math.floor(6000 / links.length))
        if (sensitive(text)) throw Error()
      } catch {
        throw Error(host + ' 无法安全读取。请补充截图或商品文字，并勾选「仅读取我的输入」后重试。')
      }
    }
    pages.push({ index: pages.length + 1, host, text })
  }
  return pages
}
export async function analyse(
  id: string,
  slot: number,
  text: string,
  images: string[],
  urls: string[],
  skip: boolean,
  messages: Turn[],
  active: () => boolean,
) {
  const links = urls.map(safeLink)
  if (links.some((s) => sensitive(s))) throw Error('请移除含个人信息的链接。')
  const sources = await readPages(links, id, skip, active)
  if (!active()) throw Error('已停止')
  const before = previousSheet(messages)
  const history = messages
    .filter((m) => !m.incomplete)
    .slice(-10)
    .map((m) => ({
      role: m.role,
      content: splitLinks(m.content).text.slice(0, 750),
    }))
  const body = JSON.stringify({
    request: text,
    history,
    previous: compact(before),
    sources,
  })
  if (sensitive(body)) throw Error('内容含敏感信息，请移除或在新对话中重试。')
  if (new TextEncoder().encode(body).length > 50000) throw Error('上下文过长，请精简文字、链接或分批处理。')
  const response = await invoke<{ content: string; usage: Usage | null }>('recognize', {
    dialogue: true,
    id,
    slot,
    text: body,
    images,
    image: '',
  })
  return {
    response,
    parse: () => interpret(response.content, text, images.length > 0, links, sources, before),
  }
}
function field(v: unknown, n = 200) {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''
  return s.length <= n && !sensitive(s) && !s.includes('://') ? s : ''
}
export function interpret(
  raw: string,
  text: string,
  visual: boolean,
  links: string[],
  sources: Source[],
  last?: Sheet,
): Pick<Turn, 'sheet' | 'content'> {
  const data = JSON.parse(
    raw
      .trim()
      .replace(/^\x60{3}(?:json)?\s*/i, '')
      .replace(/\x60{3}$/, ''),
  )
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('未收到有效回答')
  const reply = field(data.reply, 12000)
  const intent = Object.hasOwn(intents, data.intent) ? (data.intent as Sheet['intent']) : undefined
  if (!intent) {
    if (!reply) throw Error('未收到有效回答，请重试')
    return { content: reply }
  }
  const prior = data.fresh === true ? undefined : last
  const items: unknown[] = data.products ?? []
  if (!Array.isArray(items) || items.length > 60) throw Error('一次最多整理 60 件商品')
  const old = prior?.rows || []
  const rows = old.map((p) => ({ ...p }))
  const remove = new Set<number>()
  const reviewed = new Set<number>()
  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) throw Error('无效商品格式')
    const r = rawItem as Record<string, unknown>
    const name = field(r.name, 120)
    let i = Number(r.previousIndex) - 1
    if (!Number.isInteger(i) || !old[i] || (name && name !== old[i].name)) i = -1
    if (i < 0 && name && old.filter((p) => p.name === name).length === 1)
      i = old.findIndex((p) => p.name === name && (!r.specification || r.specification === p.specification))
    if (i >= 0 && reviewed.has(i)) throw Error('商品对应关系不明确，请指定规格后重试')
    reviewed.add(i)
    if (r.remove === true) {
      if (i < 0) throw Error('请指明需要移除的商品和规格')
      remove.add(i)
      continue
    }
    const priorRow = old[i]
    const row: Product = priorRow ? rows[i] : { ...blank(), quantityMilli: 0, unit: '', alternative: false }
    const idx = Number(r.sourceIndex) - 1
    const src = sources[idx] ?? (sources.length === 1 && items.length === 1 ? sources[0] : undefined)
    const evidence = text + '\n' + (src?.text || '')
    const read = (v: unknown, n: number) => {
      const s = field(v, n)
      return visual || evidence.replace(/\s/g, '').includes(s.replace(/\s/g, '')) ? s : ''
    }
    if (!priorRow) {
      row.name = read(name, 120)
      if (!row.name) throw Error('未能核对商品名称，请补充原文或截图')
      rows.push(row)
    }
    row.specification = read(r.specification, 250) || row.specification
    row.model = read(r.model, 160) || row.model
    row.unit = read(r.unit, 16) || row.unit
    row.brand = read(r.brand, 80) || row.brand
    row.manufacturer = read(r.manufacturer,120) || row.manufacturer
    const pack = read(r.packSize, 6)
    if (/^[1-9]\d*$/.test(pack)) row.pack = pack
    row.piece = read(r.pieceUnit, 16) || row.piece
    row.reason = field(r.reason, 500) || row.reason
    row.purchaseChannel = read(r.platform, 20) || row.purchaseChannel || src?.host.slice(0, 20) || ''
    if (src && (!priorRow || r.sourceIndex)) row.url = links[src.index - 1]
    const qty = scaled(field(r.quantity, 12), 3)
    if (qty && (visual || quantityInText(text, qty))) row.quantityMilli = qty
    if (typeof r.alternative === 'boolean' && (!priorRow || /备选|选购|纳入|取消/.test(text)))
      row.alternative = r.alternative
    const price = scaled(field(r.price, 14), 2),
      coupon = field(r.coupon, 100)
    const changedSpec =
      priorRow &&
      (priorRow.specification !== row.specification ||
        priorRow.unit !== row.unit ||
        priorRow.pack !== row.pack ||
        priorRow.model !== row.model)
    if (changedSpec) {
      row.priceCents = 0
      row.suggested = undefined
      row.hint = '规格已变，请核实单价'
    }
    if (coupon) {
      row.priceCents = 0
      row.hint = '条件价待核实 · ' + coupon
      row.suggested = undefined
    } else if (price && price !== row.priceCents) {
      if (priceInText(text, row.name, price, items.length === 1 && old.length <= 1)) {
        row.priceCents = price
        row.hint = undefined
        row.suggested = undefined
      } else if (visual || priceInText(evidence, row.name, price, items.length === 1)) {
        row.priceCents = 0
        row.suggested = price
        row.hint = '识别单价，请核对'
      }
    }
  }
  const products = rows.filter((_, i) => !remove.has(i)).map((p) => ({ ...p, id: crypto.randomUUID() }))
  if (products.length > 60) throw Error('合并后超过 60 项，请分批处理')
  if (!products.length && remove.size) throw Error('清单至少保留一项。如需另起一批，请新建对话。')
  if (!products.length) return { content: reply || '请补充商品信息或已裁剪的截图。' }
  const sheet: Sheet = {
    id: 't-' + crypto.randomUUID(),
    intent,
    rows: products,
    title:
      field(data.title, 80) ||
      prior?.title ||
      products
        .slice(0, 2)
        .map((p) => p.name)
        .join('、')
        .slice(0, 60) + '采购申请',
    purpose: field(data.purpose, 1200) || prior?.purpose || '',
    background: field(data.background, 1200) || prior?.background || '',
    necessity: field(data.necessity, 1200) || prior?.necessity || '',
    selectionRationale: field(data.selectionRationale, 1200) || prior?.selectionRationale || '',
  }
  return { content: reply || '请核对清单，也可以直接告诉我怎样调整。', sheet }
}
