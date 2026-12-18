import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'
import { budget, money, subtotal, purchasedMaterials, type Proposal } from './api'
import type { Settings } from '../../types'
export type Options = Pick<
  Settings,
  'school' | 'studio' | 'department' | 'logo' | 'pdfTemplate' | 'applicant'
> & { photos?: boolean; qr?: boolean; sample?: boolean; draft?: boolean }
export function uppercase(cents: number) {
  const digit = '零壹贰叁肆伍陆柒捌玖'
  let yuan = Math.floor(cents / 100),
    s = '',
    zero = false
  const groups = []
  for (let v = yuan; v; v = Math.floor(v / 10000)) groups.push(v % 10000)
  for (let i = groups.length - 1; i >= 0; i--) {
    const n = groups[i]
    if (!n) {
      zero = true
      continue
    }
    if (s && (zero || n < 1000)) s += '零'
    let part = ''
    zero = false
    for (let j = 3; j >= 0; j--) {
      const value = Math.floor(n / 10 ** j) % 10
      if (value) {
        part += (zero ? '零' : '') + digit[value] + ['', '拾', '佰', '仟'][j]
        zero = false
      } else if (part) zero = true
    }
    s += part + ['', '万', '亿'][i]
    zero = false
  }
  const j = Math.floor(cents / 10) % 10,
    f = cents % 10
  return (
    (s || '零') +
    '元' +
    (j ? digit[j] + '角' : yuan && f ? '零' : '') +
    (f ? digit[f] + '分' : j ? '' : '整')
  )
}
let font: string
async function load() {
  if (!font) {
    const buf = new Uint8Array(await (await fetch('/fonts/NotoSC.ttf')).arrayBuffer())
    const chunks = []
    for (let i = 0; i < buf.length; i += 16384)
      chunks.push(String.fromCharCode(...buf.subarray(i, i + 16384)))
    font = btoa(chunks.join(''))
  }
  return font
}
const title = '工作室物料采购申请表'
export async function generate(p: Proposal, o: Options) {
  const d = new jsPDF({ unit: 'pt', format: 'a4', compress: true, putOnlyUsedFonts: true })
  d.addFileToVFS('NotoSC.ttf', await load())
  d.addFont('NotoSC.ttf', 'Noto', 'normal')
  d.setFont('Noto')
  const c = p.content,
    items = purchasedMaterials(c),
    total = budget(c),
    date = new Date(p.updatedAt)
  const mode = o.sample ? '示例 · 非正式申请' : o.draft ? '草稿 · 不可提交' : '正式版'
  d.setProperties({ title: title + ' · ' + mode })
  const left = 43,
    width = 509,
    right = 552,
    bottom = 778,
    body = o.pdfTemplate === 'compact' ? 9 : 10.5
  let y = 0
  function text(
    s: string,
    x: number,
    base: number,
    size = body,
    align: 'center' | 'right' | 'left' = 'left',
  ) {
    d.setFontSize(size)
    d.text(s, x, base, { align })
  }
  function wrap(s: string, w: number, size: number) {
    d.setFontSize(size)
    const lines: string[] = []
    for (const paragraph of s.replace(/\r/g, '').split('\n')) {
      let line = '',
        used = 0
      for (const ch of paragraph) {
        const n = d.getTextWidth(ch)
        if (used + n > w - 2) {
          lines.push(line)
          line = ''
          used = 0
        }
        line += ch
        used += n
      }
      lines.push(line)
    }
    return lines
  }
  function page(first = false) {
    if (!first) d.addPage()
    d.setLineWidth(0.6)
    d.setDrawColor(50)
    d.setTextColor(20)
    text(first ? '物料申报  /  ' + p.applicationNo : title + '  /  ' + p.applicationNo, left, 40, 9)
    text(mode + '    V' + p.revision, right, 40, 9, 'right')
    d.line(left, 48, right, 48)
    y = 65
  }
  function ensure(h: number) {
    if (y + h > bottom) page()
  }
  function label(s: string, h = 50) {
    ensure(h)
    y += 16
    text(s, left, y, 12)
    y += 10
  }
  function paragraph(s: string, size = body, w = width, x = left) {
    for (const line of wrap(s, w, size)) {
      ensure(size + 6)
      y += size + 1
      text(line, x, y, size)
      y += 5
    }
    y += 3
  }
  page(true)
  if (o.logo) {
    const logo = new Image()
    logo.src = o.logo
    try {
      await logo.decode()
      const painting = document.createElement('canvas')
      painting.width = painting.height = 160
      const k = 160 / Math.max(logo.width, logo.height)
      painting.getContext('2d')!.drawImage(logo, 0, 0, k * logo.width, k * logo.height)
      d.addImage(painting.toDataURL(), left, 61, 33, 33)
    } catch {
      throw Error('Logo 无法读取，请在系统设置更换图片')
    }
  }
  text(title, 297.5, 85, 21, 'center')
  y = 101
  for (const line of wrap(
    [o.school || '学校名称 __________________', o.studio].join('    /    '),
    414,
    10,
  )) {
    text(line, 297.5, y + 10, 10, 'center')
    y += 15
  }
  y += 9
  d.line(left, y, right, y)
  y += 5
  const applicant = p.authorId
    ? p.author
    : o.applicant || (p.author === '本机用户' ? '____________' : p.author)
  paragraph(
    '申请人  ' +
      applicant +
      '      协作人员  ' +
      (p.partner?.status === 'accepted' ? p.partner.name : '无') +
      '      所属部门  ' +
      (o.department || '____________'),
  )
  paragraph(
    '申请日期  ' +
      date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }) +
      '      采购项目  ' +
      c.title,
  )
  y += 5
  d.line(left, y, right, y)
  label('一    采购事由')
  paragraph('背景与用途    ' + ([c.background || c.notes, c.purpose].filter(Boolean).join('  ') || '—'))
  paragraph('必要性    ' + (c.necessity || '—'))
  const widths = [35, 93, 146, 36, 54, 65, 80]
  function row(cells: string[], header = false) {
    const size = header ? 9 : 9.5
    const lines = cells.map((s, i) => wrap(s, widths[i] - 10, size))
    const count = Math.max(...lines.map((l) => l.length))
    for (let offset = 0; offset < count; offset += 44) {
      const h = Math.min(44, count - offset) * 14 + 10
      if (!header && y + h > bottom) {
        page()
        heading(true)
      }
      if (header) {
        d.setFillColor(238, 238, 238)
        d.rect(left, y, width, h, 'F')
      }
      d.setLineWidth(0.45)
      d.setDrawColor(100)
      d.rect(left, y, width, h)
      let x = left
      lines.forEach((ls, i) => {
        if (i) d.line(x, y, x, y + h)
        ls.slice(offset, offset + 44).forEach((line, j) =>
          text(
            line,
            i >= 4 ? x + widths[i] - 5 : x + 5,
            y + 8 + 9 + j * 14,
            size,
            i >= 4 ? 'right' : 'left',
          ),
        )
        x += widths[i]
      })
      y += h
    }
  }
  function heading(cont = false) {
    label('二    采购明细' + (cont ? '（续）' : ''), 92)
    text('金额单位：人民币元', right, y - 10, 9, 'right')
    row(['序号', '名称', '品牌及规格型号', '单位', '数量', '单价', '小计'], true)
  }
  heading()
  items.forEach((m, i) =>
    row([
      String(i + 1),
      m.name,
      [m.brand, m.specification, m.model].filter(Boolean).join(' / '),
      m.unit,
      String(m.quantityMilli / 1000),
      money(m.priceCents),
      money(subtotal(m)),
    ]),
  )
  ensure(40)
  y += 18
  text('人民币大写    ' + uppercase(total), left, y, 10)
  text('合计    ¥ ' + money(total), right, y, 12, 'right')
  y += 11
  d.line(left, y, right, y)
  label('三    选材理由与预算说明')
  const reasons = items.map((m, i) => (m.reason ? '[' + (i + 1) + '] ' + m.reason : '')).filter(Boolean)
  paragraph([c.selectionRationale, ...reasons].filter(Boolean).join('\n') || '—')
  paragraph('预算说明    ' + (c.budgetNote || '—'))
  if (c.background && c.notes) paragraph('补充说明    ' + c.notes)
  const photos = o.photos && items.some((m) => m.image)
  const appendix = items.some((m) => m.url || (m.image && o.photos))
  ensure(128)
  paragraph(
    '附件清单    ' + (appendix ? '商品来源与链接' + (photos ? '、商品图片' : '') + '（见后页）' : '无'),
    9.5,
  )
  if (!appendix)
    paragraph(
      '来源    ' + items.map((m, i) => '[' + (i + 1) + '] ' + m.purchaseChannel).join('    '),
      9.5,
    )
  ensure(100)
  y += 6
  ;['申请人', '指导老师', '学校负责人'].forEach((role, i) => {
    const x = left + (i * width) / 3
    d.rect(x, y, width / 3, 91)
    text(role + '签字', x + 10, y + 18, 10)
    text('日期      年      月      日', x + 10, y + 78, 9)
  })
  if (appendix) {
    page()
    label('附件    商品来源与采购参考')
    for (const [i, m] of items.entries()) {
      const qr = o.qr && m.url && new TextEncoder().encode(m.url).length < 520
      const img = o.photos && m.image
      const space = (img ? 90 : 0) + (qr ? 88 : 0)
      const lines = wrap(
        '[' +
          (i + 1) +
          '] ' +
          m.name +
          '    /    ' +
          (m.purchaseChannel || '网页') +
          '\n' +
          (m.url || '—'),
        width - space,
        9,
      )
      const h = Math.max(space ? 88 : 42, lines.length * 14 + 20)
      if (y + h > bottom) {
        page()
        label('附件    商品来源与采购参考（续）')
      }
      const top = y
      if (qr)
        d.addImage(
          await QRCode.toDataURL(m.url, { margin: 4, width: 400 }),
          'PNG',
          right - 80,
          top,
          78,
          78,
        )
      if (img) {
        const a = d.getImageProperties(m.image)
        const k = 74 / Math.max(a.width, a.height)
        d.addImage(m.image, 'JPEG', right - space, top, a.width * k, a.height * k)
      }
      for (const line of lines) {
        ensure(14)
        text(line, left, y + 10, 9)
        y += 14
      }
      y = Math.max(top + h, y + 6)
      d.line(left, y - 4, right, y - 4)
      y += 5
    }
  }
  for (let i = 1; i <= d.getNumberOfPages(); i++) {
    d.setPage(i)
    d.line(left, 795, right, 795)
    text(mode, left, 811, 9)
    text('第 ' + i + ' 页  /  共 ' + d.getNumberOfPages() + ' 页', right, 811, 9, 'right')
  }
  return new Uint8Array(d.output('arraybuffer'))
}
export async function render(bytes: Uint8Array) {
  const pdf = await import('pdfjs-dist')
  pdf.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const doc = await pdf.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    useSystemFonts: false,
  }).promise
  const pages: string[] = []
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i),
        viewport = page.getViewport({ scale: 2 }),
        canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      pages.push(canvas.toDataURL('image/jpeg', 0.95))
      canvas.width = 0
      page.cleanup()
    }
    return pages
  } finally {
    await doc.destroy()
  }
}
