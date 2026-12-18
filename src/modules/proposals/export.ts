import {
  alternativesTotal,
  budget,
  money,
  moment,
  quantityText,
  subtotal,
  type ExportContext,
  type ExportFormat,
  type Material,
} from './api'

export interface ExportOptions {
  school?: string
  studio?: string
  logo?: string
  template?: 'official' | 'compact'
  testMark?: boolean
  generatedAt?: number
}

export const TEST_PURPOSE_MARK = '测试用途'

export interface ExportResult {
  bytes: Uint8Array
  pages: string[]
}

interface Row {
  index: number
  name: string
  spec: string
  unit: string
  quantity: number
  quantityText: string
  price: string
  subtotal: string
  url: string
  image: string
  alternative: boolean
  forName: string
}

interface Application {
  documentTitle: string
  draft: boolean
  testMark: boolean
  school: string
  studio: string
  logo: string
  template: 'official' | 'compact'
  generatedDate: string
  generatedAt: number
  applicationNo: string
  revision: number
  appliedDate: string
  title: string
  author: string
  partner: string
  teacher: string
  background: string
  purpose: string
  necessity: string
  selectionRationale: string
  expectedOutcome: string
  budgetNote: string
  notes: string
  rows: Row[]
  alternatives: Row[]
  totalCents: number
  totalText: string
  totalUpper: string
  alternativesTotalCents: number
  alternativesTotalText: string
  approval: { name: string; at: number; note: string; revision: number } | null
  links: { label: string; url: string; alternative: boolean }[]
  imageCount: number
}

function cjkDate(ms: number) {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return '—'
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function rmbUpper(cents: number) {
  const digits = '零壹贰叁肆伍陆柒捌玖'
  const units = ['', '拾', '佰', '仟']
  const sectionUnits = ['', '万', '亿', '万亿']
  const value = Math.round(Math.abs(cents))
  if (value === 0) return '人民币零元整'
  const yuan = Math.floor(value / 100)
  const jiao = Math.floor(value / 10) % 10
  const fen = value % 10
  const sectionToChinese = (section: number) => {
    const str = String(section).padStart(4, '0')
    let result = ''
    let zero = false
    let started = false
    for (let i = 0; i < 4; i++) {
      const digit = Number(str[i])
      const pos = 3 - i
      if (digit === 0) {
        if (started) zero = true
      } else {
        if (zero) {
          result += digits[0]
          zero = false
        }
        result += digits[digit] + units[pos]
        started = true
      }
    }
    return result
  }
  const integerToChinese = (input: number) => {
    if (input === 0) return '零'
    const sections: number[] = []
    let n = input
    while (n > 0) {
      sections.push(n % 10000)
      n = Math.floor(n / 10000)
    }
    let result = ''
    for (let i = sections.length - 1; i >= 0; i--) {
      const section = sections[i]
      if (section === 0) {
        if (result && !result.endsWith('零')) result += '零'
      } else {
        if (result && section < 1000 && !result.endsWith('零')) result += '零'
        result += sectionToChinese(section) + sectionUnits[i]
      }
    }
    return result.replace(/零+$/, '')
  }
  let decimal = ''
  if (jiao === 0 && fen === 0) decimal = '整'
  else {
    if (jiao > 0) decimal += digits[jiao] + '角'
    else if (yuan > 0) decimal += '零'
    if (fen > 0) decimal += digits[fen] + '分'
    else decimal += '整'
  }
  return '人民币' + integerToChinese(yuan) + '元' + decimal
}

function toRow(item: Material, index: number, primary: Map<string, Material>): Row {
  const spec = [item.specification.trim(), item.model.trim() && '型号 ' + item.model.trim()]
    .filter(Boolean)
    .join(' / ')
  const target = item.alternativeTo ? primary.get(item.alternativeTo) : undefined
  return {
    index,
    name: item.name,
    spec,
    unit: item.unit,
    quantity: item.quantityMilli / 1000,
    quantityText: quantityText(item.quantityMilli),
    price: money(item.priceCents),
    subtotal: money(subtotal(item)),
    url: item.url,
    image: item.image,
    alternative: item.alternative,
    forName: target?.name ?? '未指定',
  }
}

function application(context: ExportContext, options: ExportOptions): Application {
  const locked = context.locked
  const content = locked.content
  const generatedAt = options.generatedAt ?? Date.now()
  const draft = context.draft
  const testMark = Boolean(options.testMark)
  const primary = new Map<string, Material>()
  for (const item of content.materials) if (!item.alternative) primary.set(item.id, item)
  const rows: Row[] = []
  const alternatives: Row[] = []
  content.materials.forEach((item, index) => {
    const row = toRow(item, index + 1, primary)
    if (item.alternative) alternatives.push(row)
    else rows.push(row)
  })
  const totalCents = budget(content)
  const altCents = alternativesTotal(content)
  const partner =
    locked.partner?.status === 'accepted'
      ? locked.partner.name
      : locked.partner
        ? `${locked.partner.name}（${locked.partner.status === 'pending' ? '待响应' : '已婉拒'}）`
        : ''
  return {
    documentTitle: draft ? '采购申请（草稿）' : '采购申请',
    draft,
    testMark,
    school: (options.school ?? '').trim(),
    studio: (options.studio ?? '').trim(),
    logo: options.logo ?? '',
    template: options.template === 'compact' ? 'compact' : 'official',
    generatedDate: cjkDate(generatedAt),
    generatedAt,
    applicationNo: locked.applicationNo || locked.id,
    revision: locked.revision,
    appliedDate: cjkDate(locked.createdAt || generatedAt),
    title: content.title || '未命名采购申请',
    author: locked.author || '—',
    partner,
    teacher: locked.teacher || '—',
    background: content.background,
    purpose: content.purpose,
    necessity: content.necessity,
    selectionRationale: content.selectionRationale,
    expectedOutcome: content.expectedOutcome,
    budgetNote: content.budgetNote,
    notes: content.notes,
    rows,
    alternatives,
    totalCents,
    totalText: money(totalCents),
    totalUpper: rmbUpper(totalCents),
    alternativesTotalCents: altCents,
    alternativesTotalText: money(altCents),
    approval: context.approval
      ? {
          name: context.approval.name || locked.teacher,
          at: context.approval.at,
          note: context.approval.note,
          revision: context.approval.revision,
        }
      : null,
    links: [...rows, ...alternatives]
      .filter((row) => row.url)
      .map((row) => ({
        label: `${row.alternative ? '备选' : '采用'} · ${row.name}${row.spec ? '（' + row.spec + '）' : ''}`,
        url: row.url,
        alternative: row.alternative,
      })),
    imageCount: content.materials.filter((item) => item.image).length,
  }
}

async function localImage(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  const scale = Math.min(96 / image.naturalWidth, 68 / image.naturalHeight, 1)
  return {
    image,
    width: Math.max(1, Math.round(image.naturalWidth * scale)),
    height: Math.max(1, Math.round(image.naturalHeight * scale)),
  }
}

async function word(data: Application): Promise<Uint8Array> {
  const {
    Document,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    BorderStyle,
    AlignmentType,
    Footer,
    PageNumber,
    Packer,
    HeadingLevel,
  } = await import('docx')
  const font = { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: '宋体' }
  const p = (text: string, size = 24, bold = false, before = 0) =>
    new Paragraph({
      spacing: { before, after: 105, line: 310 },
      children: text
        .split(/\r?\n/)
        .map((line, i) => new TextRun({ font, size, bold, text: line || ' ', break: i ? 1 : 0 })),
    })
  const heading = (text: string) =>
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      keepNext: true,
      spacing: { before: 190, after: 100 },
      children: [new TextRun({ text, font, size: 27, bold: true, color: '18202C' })],
    })
  const table = (headers: string[], widths: number[], rows: string[][]) => {
    const border = { style: BorderStyle.SINGLE, size: 5, color: 'BFC6D1' }
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      columnWidths: widths.map((w) => Math.round(w * 95)),
      margins: { top: 80, bottom: 80, left: 85, right: 85 },
      borders: {
        top: border,
        bottom: border,
        left: border,
        right: border,
        insideHorizontal: border,
        insideVertical: border,
      },
      rows: [headers, ...rows].map(
        (columns, i) =>
          new TableRow({
            tableHeader: i === 0,
            children: columns.map(
              (value, j) =>
                new TableCell({
                  width: { size: widths[j], type: WidthType.PERCENTAGE },
                  shading: i === 0 ? { fill: 'EEF1F5' } : undefined,
                  children: [
                    new Paragraph({
                      alignment: j >= 3 && j <= 6 && i > 0 ? AlignmentType.RIGHT : AlignmentType.LEFT,
                      children: [new TextRun({ font, text: value || '—', bold: i === 0, size: 19 })],
                    }),
                  ],
                }),
            ),
          }),
      ),
    })
  }
  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = []
  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 140 },
      children: [new TextRun({ text: data.documentTitle, bold: true, font, size: 38, color: '161D2B' })],
    }),
  )
  if (data.testMark) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 100 },
        children: [new TextRun({ font, text: '【测试用途 · 非正式文件，仅用于功能验证】', bold: true, size: 22, color: '8F2634' })],
      }),
    )
  }
  const letterhead = [data.school, data.studio].filter(Boolean).join(' · ')
  if (letterhead) children.push(p(letterhead, 22, true))
  children.push(
    p(`申请编号：${data.applicationNo}　申请日期：${data.appliedDate}　版本：第 ${data.revision} 版`),
    p(data.title, 29, true, 90),
    p(`申请人：${data.author}${data.partner ? '　协作者：' + data.partner : ''}　负责人老师：${data.teacher}`),
  )
  const sections: [string, string][] = [
    ['一、采购背景', data.background],
    ['二、采购目的与用途', data.purpose],
    ['三、采购必要性', data.necessity],
    ['四、选材理由与预期成果', [data.selectionRationale, data.expectedOutcome ? '预期成果：' + data.expectedOutcome : ''].filter(Boolean).join('\n')],
  ]
  for (const [title, body] of sections) {
    children.push(heading(title), p(body || '（未填写）'))
  }
  children.push(heading('五、材料明细与预算'))
  if (data.rows.length) {
    children.push(
      table(
        ['序号', '名称', '规格型号', '单位', '数量', '单价（元）', '小计（元）'],
        [5, 24, 26, 7, 9, 12, 17],
        data.rows.map((row) => [
          String(row.index),
          row.name,
          row.spec || '—',
          row.unit,
          row.quantityText,
          row.price,
          row.subtotal,
        ]),
      ),
    )
  } else children.push(p('暂无采用材料。'))
  if (data.alternatives.length) {
    children.push(
      p(`备选商品对比（不计入申请金额，备选合计 ¥${data.alternativesTotalText}）`, 22, true, 110),
      table(
        ['对应采用材料', '备选名称', '规格型号', '单位', '数量', '单价（元）', '小计（元）'],
        [17, 20, 25, 7, 8, 10, 13],
        data.alternatives.map((row) => [
          row.forName,
          row.name,
          row.spec || '—',
          row.unit,
          row.quantityText,
          row.price,
          row.subtotal,
        ]),
      ),
    )
  }
  children.push(
    p(`申请金额合计：¥${data.totalText} 元`, 26, true, 120),
    p(`人民币大写：${data.totalUpper}`, 23, true),
  )
  if (data.budgetNote) children.push(p(`预算说明：${data.budgetNote}`))
  if (data.notes) children.push(heading('六、其他说明'), p(data.notes))
  children.push(heading('七、负责人老师审批意见与签字'))
  if (data.approval) {
    children.push(
      p(`审批结论：同意本次采购申请`, 23, true),
      p(`审批人：${data.approval.name}　审批时间：${moment(data.approval.at)}　基于第 ${data.approval.revision} 版`),
      p(data.approval.note || '同意本次申请。'),
    )
  } else
    children.push(
      p(
        data.testMark
          ? '（测试用例生成 · 本文件不代表真实审批意见）'
          : data.draft
            ? '（草稿：尚未提交或尚未经负责人老师审批通过，不得作为正式采购依据。）'
            : '（暂无审批记录）',
      ),
    )
  children.push(
    p('申请人签字：________________　　负责人老师签字：________________　　学校主管部门签字（盖章）：________________', 21, false, 260),
    p('日期：________ 年 ____ 月 ____ 日', 21),
    heading('八、附件及商品链接清单'),
  )
  if (data.links.length) {
    data.links.forEach((link, index) => children.push(p(`${index + 1}. ${link.label}\n${link.url}`, 19)))
  } else children.push(p('无商品链接。'))
  if (data.imageCount) children.push(p(`随附材料参考图片 ${data.imageCount} 张（见电子材料）。`, 19))
  if (data.testMark) children.push(p('【测试用途】本文件由自动化测试生成，仅用于验证 PDF/Word 导出、预算与审批状态，不作为真实采购依据。', 21, true, 180))
  const doc = new Document({
    creator: 'Studio OS',
    title: data.title,
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1080, right: 1100, bottom: 1130, left: 1100 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ children: ['生成日期 ' + data.generatedDate + ' · 第 ', PageNumber.CURRENT, ' 页'], font, size: 17 }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  })
  const blob = await Packer.toBlob(doc)
  return new Uint8Array(await blob.arrayBuffer())
}

const PAGE_WIDTH = 794
const PAGE_HEIGHT = 1123
const SCALE = 2

interface TableSpec {
  widths: number[]
  headers: string[]
  font: number
  align: ('left' | 'center' | 'right')[]
  rowPadX: number
  rowPadY: number
  lineHeight: number
}

// Rasterize A4 sheets locally so exported Chinese glyphs match the display everywhere.
async function pdf(data: Application, options: ExportOptions): Promise<ExportResult> {
  const { jsPDF } = await import('jspdf')
  const compact = data.template === 'compact'
  const marginX = compact ? 52 : 70
  const topY = compact ? 50 : 66
  const bottomReserve = compact ? 64 : 72
  const limit = PAGE_HEIGHT - bottomReserve
  const usable = PAGE_WIDTH - marginX * 2
  const bodySize = compact ? 12.2 : 14
  const bodyLeading = compact ? 19 : 24
  const sectionSize = compact ? 14.5 : 16.5
  const bodyFamily = compact
    ? '"Noto Sans CJK SC","Microsoft YaHei","PingFang SC","Segoe UI",sans-serif'
    : '"Noto Serif CJK SC","Source Han Serif SC","SimSun","STSong","Songti SC","Microsoft YaHei",serif'
  const sansFamily = '"Noto Sans CJK SC","Microsoft YaHei","PingFang SC","Segoe UI",sans-serif'
  const ink = '#17212e'
  const muted = '#5c6676'
  const lineColor = '#aeb6c2'
  const accent = '#2b3f66'

  const canvases: HTMLCanvasElement[] = []
  let ctx = document.createElement('canvas').getContext('2d')!
  let pageIndex = -1
  let y = 0
  let logoImage: HTMLImageElement | null = null
  if (data.logo) {
    try {
      const image = new Image()
      image.src = data.logo
      await image.decode()
      logoImage = image
    } catch {
      logoImage = null
    }
  }

  const watermarkText =
    data.draft && data.testMark ? '测试用途 · 草稿' : data.testMark ? '测试用途' : data.draft ? '草稿' : ''

  function font(size: number, bold = false, family = bodyFamily) {
    ctx.font = `${bold ? '700' : '400'} ${size}px ${family}`
  }

  function beginPage() {
    const canvas = document.createElement('canvas')
    canvas.width = PAGE_WIDTH * SCALE
    canvas.height = PAGE_HEIGHT * SCALE
    const context = canvas.getContext('2d')!
    context.scale(SCALE, SCALE)
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
    context.textBaseline = 'top'
    ctx = context
    canvases.push(canvas)
    pageIndex = canvases.length - 1
    if (watermarkText) {
      ctx.save()
      ctx.translate(PAGE_WIDTH / 2, PAGE_HEIGHT / 2)
      ctx.rotate(-Math.PI / 6)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = data.testMark ? 'rgba(168,42,55,0.11)' : 'rgba(90,96,110,0.12)'
      const size = watermarkText.length > 4 ? 58 : 92
      font(size, true, sansFamily)
      ctx.fillText(watermarkText, 0, 0)
      if (!compact) {
        ctx.font = `700 ${Math.round(size / 2)}px ${sansFamily}`
        ctx.fillText(watermarkText, 0, 150)
        ctx.fillText(watermarkText, 0, -150)
      }
      ctx.restore()
    }
    if (pageIndex > 0) {
      font(compact ? 9.5 : 10.5, false, sansFamily)
      ctx.fillStyle = muted
      ctx.textAlign = 'left'
      ctx.fillText(data.documentTitle + ' · ' + data.applicationNo, marginX, topY - 22)
      ctx.textAlign = 'right'
      ctx.fillText(data.title.slice(0, 38), PAGE_WIDTH - marginX, topY - 22)
      ctx.strokeStyle = lineColor
      ctx.lineWidth = 0.8
      ctx.beginPath()
      ctx.moveTo(marginX, topY - 6)
      ctx.lineTo(PAGE_WIDTH - marginX, topY - 6)
      ctx.stroke()
      y = topY + 14
    } else {
      y = topY
    }
  }

  function ensure(height: number) {
    if (y + height <= limit) return
    beginPage()
  }

  function wrap(text: string, maxWidth: number): string[] {
    const lines: string[] = []
    for (const paragraph of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
      if (!paragraph) {
        lines.push('')
        continue
      }
      let line = ''
      for (const char of paragraph) {
        const candidate = line + char
        if (line && ctx.measureText(candidate).width > maxWidth) {
          lines.push(line)
          line = char
        } else line = candidate
      }
      lines.push(line)
    }
    return lines
  }

  function paragraph(
    text: string,
    opts: {
      size?: number
      bold?: boolean
      color?: string
      family?: string
      leading?: number
      indent?: number
      width?: number
      x?: number
      after?: number
      align?: 'left' | 'center' | 'right'
    } = {},
  ) {
    const size = opts.size ?? bodySize
    const leading = opts.leading ?? Math.round(size * (compact ? 1.56 : 1.68))
    const family = opts.family ?? bodyFamily
    const color = opts.color ?? ink
    const x = opts.x ?? marginX
    const width = opts.width ?? usable
    font(size, opts.bold, family)
    ctx.fillStyle = color
    const lines = wrap(text || ' ', width)
    for (const line of lines) {
      ensure(leading)
      font(size, opts.bold, family)
      ctx.fillStyle = color
      ctx.textAlign = opts.align ?? 'left'
      const drawX = opts.align === 'center' ? x + width / 2 : opts.align === 'right' ? x + width : x + (opts.indent ?? 0)
      ctx.fillText(line, drawX, y)
      ctx.textAlign = 'left'
      y += leading
    }
    y += opts.after ?? 0
  }

  function sectionTitle(index: number, title: string) {
    ensure(sectionSize + 24)
    y += compact ? 8 : 12
    if (compact) {
      font(11, true, sansFamily)
      ctx.fillStyle = accent
      ctx.fillRect(marginX, y + 2, 3, sectionSize - 1)
      font(sectionSize, true, sansFamily)
      ctx.fillStyle = ink
      ctx.fillText(title, marginX + 10, y)
      y += sectionSize + 8
    } else {
      const label = `${['一', '二', '三', '四', '五', '六', '七', '八', '九'][index] ?? index + 1}、${title}`
      font(sectionSize, true, bodyFamily)
      ctx.fillStyle = ink
      ctx.fillText(label, marginX, y)
      y += sectionSize + 7
      ctx.strokeStyle = accent
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.moveTo(marginX, y)
      ctx.lineTo(marginX + 34, y)
      ctx.stroke()
      y += compact ? 5 : 8
    }
  }

  function table(spec: TableSpec, rows: string[][], repeatHeader = true) {
    const colX: number[] = []
    let cursor = marginX
    for (const width of spec.widths) {
      colX.push(cursor)
      cursor += (width / 100) * usable
    }
    const drawRow = (cells: string[], header: boolean) => {
      font(spec.font, header, sansFamily)
      const wrapped = cells.map((cell, i) => wrap(cell || (header ? '' : '—'), (spec.widths[i] / 100) * usable - spec.rowPadX * 2))
      const lines = Math.max(1, ...wrapped.map((item) => item.length))
      const height = lines * spec.lineHeight + spec.rowPadY * 2
      ctx.fillStyle = header ? '#e9edf4' : '#ffffff'
      ctx.fillRect(marginX, y, usable, height)
      ctx.strokeStyle = lineColor
      ctx.lineWidth = 0.75
      wrapped.forEach((item, i) => {
        const left = colX[i]
        const width = (spec.widths[i] / 100) * usable
        font(spec.font, header, sansFamily)
        ctx.fillStyle = header ? ink : ink
        ctx.textAlign = spec.align[i] ?? 'left'
        const textX =
          spec.align[i] === 'right' ? left + width - spec.rowPadX : spec.align[i] === 'center' ? left + width / 2 : left + spec.rowPadX
        item.forEach((line, lineIndex) => ctx.fillText(line, textX, y + spec.rowPadY + lineIndex * spec.lineHeight))
        ctx.textAlign = 'left'
      })
      ctx.strokeStyle = lineColor
      ctx.lineWidth = 0.75
      for (let i = 0; i <= spec.widths.length; i++) {
        const x = i === spec.widths.length ? marginX + usable : colX[i]
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x, y + height)
        ctx.stroke()
      }
      ctx.strokeRect(marginX, y, usable, height)
      y += height
    }
    font(spec.font, true, sansFamily)
    const headWrapped = spec.headers.map((cell, i) => wrap(cell, (spec.widths[i] / 100) * usable - spec.rowPadX * 2))
    const headHeight = Math.max(1, ...headWrapped.map((item) => item.length)) * spec.lineHeight + spec.rowPadY * 2
    if (y + headHeight + spec.lineHeight + spec.rowPadY * 2 > limit) beginPage()
    drawRow(spec.headers, true)
    for (const row of rows) {
      font(spec.font, false, sansFamily)
      const wrapped = row.map((cell, i) => wrap(cell || '—', (spec.widths[i] / 100) * usable - spec.rowPadX * 2))
      const lines = Math.max(1, ...wrapped.map((item) => item.length))
      const height = lines * spec.lineHeight + spec.rowPadY * 2
      if (y + height > limit) {
        beginPage()
        if (repeatHeader) drawRow(spec.headers, true)
      }
      drawRow(row, false)
    }
    y += compact ? 6 : 9
  }

  function drawLetterHead() {
    beginPage()
    // top rule
    ctx.fillStyle = accent
    ctx.fillRect(marginX, topY - 6, usable, 2)
    if (!compact) ctx.fillRect(marginX, topY - 2, usable, 0.7)
    let textX = marginX
    if (logoImage) {
      const ratio = logoImage.naturalWidth && logoImage.naturalHeight ? logoImage.naturalWidth / logoImage.naturalHeight : 1
      const h = compact ? 30 : 38
      const w = Math.max(12, Math.min(compact ? 90 : 110, h * ratio))
      ctx.drawImage(logoImage, marginX, topY + 6, w, h)
      textX = marginX + w + 10
    }
    if (data.school || data.studio) {
      font(compact ? 12.5 : 14, true, sansFamily)
      ctx.fillStyle = ink
      ctx.fillText(data.school || data.studio, textX, topY + 7)
      if (data.school && data.studio) {
        font(compact ? 10 : 11, false, sansFamily)
        ctx.fillStyle = muted
        ctx.fillText(data.studio, textX, topY + (compact ? 23 : 26))
      }
    }
    font(compact ? 9.5 : 10.5, false, sansFamily)
    ctx.fillStyle = muted
    ctx.textAlign = 'right'
    ctx.fillText('申请编号：' + data.applicationNo, PAGE_WIDTH - marginX, topY + 8)
    ctx.fillText('申请日期：' + data.appliedDate, PAGE_WIDTH - marginX, topY + (compact ? 22 : 25))
    ctx.textAlign = 'left'
    if (data.testMark) {
      const label = '测试用途 · 非正式文件'
      font(compact ? 9.5 : 10.5, true, sansFamily)
      const w = ctx.measureText(label).width + 14
      ctx.fillStyle = 'rgba(168,42,55,0.10)'
      ctx.fillRect(PAGE_WIDTH - marginX - w, topY + 40, w, 19)
      ctx.strokeStyle = 'rgba(168,42,55,0.65)'
      ctx.lineWidth = 0.8
      ctx.strokeRect(PAGE_WIDTH - marginX - w, topY + 40, w, 19)
      ctx.fillStyle = '#8f2634'
      ctx.fillText(label, PAGE_WIDTH - marginX - w + 7, topY + 44)
    }
    const headBottom = topY + (compact ? 54 : 62)
    ctx.fillStyle = lineColor
    ctx.fillRect(marginX, headBottom, usable, 0.8)
    y = headBottom + (compact ? 12 : 16)
    // title block
    font(compact ? 20 : 26, true, compact ? sansFamily : bodyFamily)
    ctx.fillStyle = ink
    ctx.textAlign = 'center'
    ctx.fillText(data.documentTitle, PAGE_WIDTH / 2, y)
    y += compact ? 29 : 37
    font(compact ? 14 : 17, true, compact ? sansFamily : bodyFamily)
    ctx.fillStyle = ink
    const titleLines = wrap(data.title, usable - 40)
    for (const line of titleLines) {
      ctx.fillText(line, PAGE_WIDTH / 2, y)
      y += compact ? 21 : 26
    }
    ctx.textAlign = 'left'
    y += compact ? 4 : 8
    const meta = [
      `版本：第 ${data.revision} 版`,
      `申请人：${data.author}`,
      `协作者：${data.partner || '无'}`,
      `负责人老师：${data.teacher}`,
    ].join('　　')
    font(compact ? 10.8 : 12, false, sansFamily)
    ctx.fillStyle = ink
    for (const line of wrap(meta, usable)) {
      ctx.fillText(line, marginX, y)
      y += compact ? 17 : 20
    }
    if (data.draft) {
      font(compact ? 10.5 : 11.5, true, sansFamily)
      ctx.fillStyle = '#8b4a10'
      ctx.fillText('草稿文件：仅供讨论与预审，未取得负责人老师审批通过前不得作为正式采购依据。', marginX, y + 2)
      y += compact ? 22 : 26
    }
    y += compact ? 4 : 8
  }

  drawLetterHead()

  // 一、背景 / 二、目的 / 三、必要性 / 四、选材理由与预期成果
  sectionTitle(0, '采购背景')
  paragraph(data.background.trim() || '（未填写）', { after: compact ? 2 : 5 })
  sectionTitle(1, '采购目的与用途')
  paragraph(data.purpose.trim() || '（未填写）', { after: compact ? 2 : 5 })
  sectionTitle(2, '采购必要性')
  paragraph(data.necessity.trim() || '（未填写）', { after: compact ? 2 : 5 })
  sectionTitle(3, '选材理由与预期成果')
  const selection = [
    data.selectionRationale.trim() ? '选材理由：' + data.selectionRationale.trim() : '',
    data.expectedOutcome.trim() ? '预期成果：' + data.expectedOutcome.trim() : '',
  ]
    .filter(Boolean)
    .join('\n')
  paragraph(selection || '（未填写）', { after: compact ? 2 : 5 })

  // 五、材料明细与预算
  sectionTitle(4, '材料明细与预算')
  if (data.rows.length) {
    table(
      {
        widths: [5, 24, 26, 7, 9, 12, 17],
        headers: ['序号', '名称', '规格型号', '单位', '数量', '单价（元）', '小计（元）'],
        font: compact ? 10.2 : 11.3,
        align: ['center', 'left', 'left', 'center', 'right', 'right', 'right'],
        rowPadX: compact ? 4 : 5,
        rowPadY: compact ? 4.5 : 5.5,
        lineHeight: compact ? 14.5 : 16.5,
      },
      data.rows.map((row) => [String(row.index), row.name, row.spec || '—', row.unit, row.quantityText, row.price, row.subtotal]),
    )
  } else paragraph('暂无采用材料。')
  if (data.alternatives.length) {
    ensure(compact ? 42 : 50)
    paragraph('备选商品对比（仅供比较，不计入申请金额）', {
      size: bodySize,
      bold: true,
      after: 3,
      family: compact ? sansFamily : bodyFamily,
    })
    table(
      {
        widths: [17, 20, 25, 7, 8, 10, 13],
        headers: ['对应采用材料', '备选名称', '规格型号', '单位', '数量', '单价（元）', '小计（元）'],
        font: compact ? 9.8 : 10.8,
        align: ['left', 'left', 'left', 'center', 'right', 'right', 'right'],
        rowPadX: compact ? 3.5 : 4.5,
        rowPadY: compact ? 4 : 5,
        lineHeight: compact ? 13.5 : 15.5,
      },
      data.alternatives.map((row) => [row.forName, row.name, row.spec || '—', row.unit, row.quantityText, row.price, row.subtotal]),
    )
  }
  // total box
  const baseBoxHeight = compact ? 62 : 74
  const totalBoxHeight = baseBoxHeight + (data.alternatives.length ? 17 : 0)
  ensure(totalBoxHeight + 10)
  ctx.fillStyle = '#f2f5f9'
  ctx.fillRect(marginX, y, usable, totalBoxHeight)
  ctx.strokeStyle = accent
  ctx.lineWidth = 1
  ctx.strokeRect(marginX, y, usable, totalBoxHeight)
  font(compact ? 12.5 : 14, true, sansFamily)
  ctx.fillStyle = ink
  ctx.textAlign = 'right'
  ctx.fillText(`申请金额合计（小写）：¥ ${data.totalText} 元`, PAGE_WIDTH - marginX - 12, y + 10)
  ctx.textAlign = 'left'
  font(compact ? 11 : 12.2, true, bodyFamily)
  ctx.fillText(`人民币大写：${data.totalUpper}`, marginX + 12, y + (compact ? 33 : 39))
  if (data.alternatives.length) {
    font(compact ? 9.5 : 10.5, false, sansFamily)
    ctx.fillStyle = muted
    ctx.fillText(`备选商品合计 ¥${data.alternativesTotalText}（仅供比较，未计入申请金额）`, marginX + 12, y + baseBoxHeight - 1)
  }
  y += totalBoxHeight + (compact ? 6 : 9)
  if (data.budgetNote.trim()) {
    paragraph('预算说明：' + data.budgetNote.trim(), { size: bodySize - 0.5, after: compact ? 1 : 4 })
  }
  paragraph(`采用材料 ${data.rows.length} 项，备选 ${data.alternatives.length} 项；金额按“数量 × 单价”四舍五入至分累加，备选不计入申请金额。`, {
    size: compact ? 9.6 : 10.5,
    color: muted,
    family: sansFamily,
    after: compact ? 2 : 4,
  })

  if (data.notes.trim()) {
    sectionTitle(5, '其他说明')
    paragraph(data.notes.trim(), { after: compact ? 2 : 5 })
  }

  // 审批意见与签字
  sectionTitle(6, '审批意见与签字')
  if (data.approval) {
    paragraph('审批结论：同意本次采购申请', { bold: true, family: compact ? sansFamily : bodyFamily, after: 2 })
    paragraph(`审批人：${data.approval.name}　　审批时间：${moment(data.approval.at)}　　审批版本：第 ${data.approval.revision} 版`, {
      size: bodySize - 0.5,
      family: sansFamily,
      after: 2,
    })
    paragraph('审批意见：' + (data.approval.note.trim() || '同意本次申请。'), { after: 4 })
  } else {
    paragraph(
      data.testMark
        ? '（测试用途样例，无真实审批记录；正式流程须经负责人老师审批通过后生成同类文件。）'
        : data.draft
          ? '（草稿：尚无负责人老师审批意见。正式申请须经审批通过后生成锁定版文件。）'
          : '（暂无审批记录）',
      { size: bodySize - 0.5, color: muted, family: sansFamily, after: 4 },
    )
  }
  ensure(compact ? 100 : 118)
  const signY = y + (compact ? 4 : 8)
  const colW = usable / (compact ? 2 : 3)
  const signs = compact
    ? ['申请人签字：______________', '负责人老师签字：______________', '学校主管部门签字（盖章）：______________', '日期：______ 年 ____ 月 ____ 日']
    : ['申请人签字：________________', '负责人老师签字：________________', '学校主管部门签字（盖章）：________________', '日期：______ 年 ____ 月 ____ 日']
  font(compact ? 10.5 : 12, false, sansFamily)
  ctx.fillStyle = ink
  if (compact) {
    ctx.fillText(signs[0], marginX, signY)
    ctx.fillText(signs[1], marginX + colW, signY)
    ctx.fillText(signs[2], marginX, signY + 30)
    ctx.fillText(signs[3], marginX + colW, signY + 30)
    y = signY + 58
  } else {
    ctx.fillText(signs[0], marginX, signY)
    ctx.fillText(signs[1], marginX + colW, signY)
    ctx.fillText(signs[2], marginX + colW * 2, signY)
    ctx.fillText(signs[3], marginX, signY + 36)
    y = signY + 56
  }

  // 附件及商品链接
  sectionTitle(7, '附件及商品链接清单')
  if (data.links.length) {
    data.links.forEach((link, index) => {
      ensure(compact ? 44 : 52)
      paragraph(`${index + 1}. ${link.label}`, {
        size: bodySize - 0.5,
        bold: false,
        family: compact ? sansFamily : bodyFamily,
        after: 1,
      })
      paragraph(link.url, {
        size: compact ? 9.6 : 10.5,
        color: '#274b82',
        family: sansFamily,
        x: marginX + 14,
        width: usable - 14,
        leading: compact ? 14 : 16,
        after: compact ? 5 : 7,
      })
    })
  } else paragraph('无商品链接。', { size: bodySize - 0.5, family: sansFamily })
  if (data.imageCount) {
    paragraph(`随附材料参考图片 ${data.imageCount} 张（存于申报记录）。`, {
      size: compact ? 9.8 : 10.8,
      color: muted,
      family: sansFamily,
      after: 2,
    })
  }

  // Footer, page numbering and generation date on every page.
  const totalPages = canvases.length
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true })
  doc.setProperties({
    title: `${data.documentTitle} - ${data.title}`,
    author: data.author,
    subject: data.applicationNo,
    creator: 'Studio OS PDF Engine',
  })
  const pages: string[] = []
  canvases.forEach((sheet, index) => {
    const context = sheet.getContext('2d')!
    context.save()
    context.scale(SCALE, SCALE)
    context.textBaseline = 'top'
    const footerY = PAGE_HEIGHT - (compact ? 44 : 50)
    context.strokeStyle = lineColor
    context.lineWidth = 0.7
    context.beginPath()
    context.moveTo(marginX, footerY - 8)
    context.lineTo(PAGE_WIDTH - marginX, footerY - 8)
    context.stroke()
    context.font = `400 ${compact ? 9.2 : 10}px ${sansFamily}`
    context.fillStyle = muted
    context.textAlign = 'left'
    const left = [(data.studio || data.school) ? [data.school, data.studio].filter(Boolean).join(' · ') + ' · ' : '', '生成日期 ' + data.generatedDate]
      .filter(Boolean)
      .join(' · ')
    context.fillText(left + (data.testMark ? ' · 测试用途' : ''), marginX, footerY)
    context.textAlign = 'right'
    context.fillText(`第 ${index + 1} 页 / 共 ${totalPages} 页`, PAGE_WIDTH - marginX, footerY)
    context.restore()
    const url = sheet.toDataURL('image/jpeg', 0.93)
    pages.push(url)
    if (index > 0) doc.addPage()
    doc.addImage(url, 'JPEG', 0, 0, doc.internal.pageSize.width, doc.internal.pageSize.height)
    void options
  })
  return { bytes: new Uint8Array(doc.output('arraybuffer')), pages }
}

export async function generate(
  context: ExportContext,
  format: ExportFormat,
  options: ExportOptions = {},
): Promise<ExportResult> {
  const data = application(context, options)
  if (format === 'docx') return { bytes: await word(data), pages: [] }
  return pdf(data, options)
}
