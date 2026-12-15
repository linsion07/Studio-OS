import { budget, money, moment, subtotal, type ExportContext, type ExportFormat } from './api'

interface Row {
  columns: string[]
  link: string
  image: string
}
interface Application {
  title: string
  identity: string
  people: string
  purpose: string
  notes: string
  rows: Row[]
  total: string
  approval: string
  decision: string
}
const headers = ['材料及规格', '数量', '单价（元）', '小计（元）', '选材']
const widths = [38, 15, 16, 19, 12]
const signature = '申请人签字 __________________　　负责人老师签字 __________________'

function application({ locked, approval }: ExportContext): Application {
  const content = locked.content
  const partner = locked.partner?.status === 'accepted' ? '　协作者　' + locked.partner.name : ''
  return {
    title: content.title,
    identity: '申请编号　' + locked.id + '　　第 ' + locked.revision + ' 版',
    people: '发起人　' + locked.author + partner + '　负责人老师　' + locked.teacher,
    purpose: content.purpose,
    notes: content.notes,
    rows: content.materials.map((m) => ({
      columns: [
        [m.name, m.specification].filter(Boolean).join(' · '),
        m.quantityMilli / 1000 + ' ' + m.unit,
        money(m.priceCents),
        money(subtotal(m)),
        m.alternative ? '备选' : '采用',
      ],
      link: m.url,
      image: m.image,
    })),
    total: '申请金额合计　人民币 ' + money(budget(content)) + ' 元',
    approval: '负责人老师　' + approval.name + '　　审批通过　' + moment(approval.at),
    decision: approval.note || '同意本次申请。',
  }
}

async function localImage(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  const scale = Math.min(120 / image.naturalWidth, 75 / image.naturalHeight, 1)
  return {
    image,
    width: Math.max(1, Math.round(image.naturalWidth * scale)),
    height: Math.max(1, Math.round(image.naturalHeight * scale)),
  }
}

async function word(data: Application) {
  const {
    Document,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    BorderStyle,
    ExternalHyperlink,
    ImageRun,
    AlignmentType,
    Footer,
    PageNumber,
    Packer,
    HeadingLevel,
  } = await import('docx')
  const font = { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: '宋体' }
  const p = (text: string, size = 24, bold = false, before = 0) =>
    new Paragraph({
      spacing: { before, after: 110, line: 315 },
      children: text
        .split(/\r?\n/)
        .map((line, i) => new TextRun({ font, size, bold, text: line, break: i ? 1 : 0 })),
    })
  const header = (text: string) =>
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      keepNext: true,
      spacing: { before: 200, after: 110 },
      children: [new TextRun({ text, font, size: 27, bold: true, color: '171D2A' })],
    })
  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 200 },
      children: [new TextRun({ text: '工作室项目申请表', bold: true, font, size: 36, color: '161D2B' })],
    }),
    p(data.identity, 20),
    p(data.title, 28, true, 110),
    p(data.people),
    header('用途与申请依据'),
    p(data.purpose),
  ]
  if (data.notes) children.push(header('补充说明'), p(data.notes))
  if (data.rows.length) {
    children.push(header('材料清单与预算'))
    const border = { style: BorderStyle.SINGLE, size: 5, color: 'CFD5DE' }
    const rows = [headers, ...data.rows.map((row) => row.columns)].map(
      (columns, i) =>
        new TableRow({
          tableHeader: i === 0,
          cantSplit: true,
          children: columns.map(
            (value, j) =>
              new TableCell({
                width: { size: widths[j], type: WidthType.PERCENTAGE },
                shading: i === 0 ? { fill: 'EFF2F6' } : undefined,
                children: [
                  new Paragraph({
                    alignment: j >= 1 && j <= 3 ? AlignmentType.RIGHT : AlignmentType.LEFT,
                    children: [new TextRun({ font, text: value, bold: i === 0, size: 20 })],
                  }),
                ],
              }),
          ),
        }),
    )
    children.push(
      new Table({
        rows,
        width: { size: 100, type: WidthType.PERCENTAGE },
        columnWidths: widths.map((w) => Math.round(w * 95)),
        margins: { top: 90, bottom: 90, left: 95, right: 95 },
        borders: {
          top: border,
          bottom: border,
          left: border,
          right: border,
          insideHorizontal: border,
          insideVertical: border,
        },
      }),
      p('备选项仅供比较，未计入申请金额。', 20, false, 75),
    )
  }
  children.push(
    p(data.total, 26, true, 120),
    header('负责人老师审批意见'),
    p(data.approval, 22),
    p(data.decision),
    p(signature, 22, false, 440),
    p('日期　________ 年 ____ 月 ____ 日', 22),
  )
  const attachments = data.rows.filter((row) => row.link || row.image)
  if (attachments.length) children.push(header('附录　商品链接与参考图片'))
  for (const row of attachments) {
    children.push(p(row.columns[0], 22, true, 100))
    if (row.link)
      children.push(
        new Paragraph({
          children: [
            new ExternalHyperlink({
              link: row.link,
              children: [new TextRun({ font, text: row.link, size: 18, color: '264C88' })],
            }),
          ],
        }),
      )
    if (row.image) {
      const { width, height } = await localImage(row.image)
      const bytes = Uint8Array.from(atob(row.image.split(',')[1]), (c) => c.charCodeAt(0))
      children.push(
        new Paragraph({
          children: [new ImageRun({ type: 'jpg', data: bytes, transformation: { width, height } })],
        }),
      )
    }
  }
  const doc = new Document({
    creator: 'Studio OS',
    title: data.title,
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1120, right: 1150, bottom: 1190, left: 1150 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ children: [PageNumber.CURRENT], font, size: 18 })],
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

// Rasterize A4 sheets locally so exported Chinese glyphs match the Windows display.
async function pdf(data: Application) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true })
  const canvas = document.createElement('canvas')
  const width = 794,
    height = 1123,
    edge = 68,
    limit = height - 80,
    usable = width - 2 * edge
  canvas.width = width * 2
  canvas.height = height * 2
  const ctx = canvas.getContext('2d')!
  ctx.scale(2, 2)
  ctx.textBaseline = 'top'
  let y = edge,
    page = 0
  function begin() {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    y = edge
  }
  function font(size: number, bold = false) {
    ctx.font = (bold ? 'bold ' : '') + size + 'px "Microsoft YaHei", "Segoe UI", sans-serif'
    ctx.fillStyle = '#19232f'
  }
  function flush() {
    font(12)
    ctx.textAlign = 'center'
    ctx.fillText(String(++page), width / 2, height - 49)
    ctx.textAlign = 'left'
    if (page > 1) doc.addPage()
    doc.addImage(
      canvas.toDataURL('image/jpeg', 0.91),
      'JPEG',
      0,
      0,
      doc.internal.pageSize.width,
      doc.internal.pageSize.height,
    )
  }
  function room(n: number) {
    if (y + n <= limit) return
    flush()
    begin()
  }
  function wrap(text: string, maxWidth: number) {
    const lines: string[] = []
    for (const paragraph of text.split(/\r?\n/)) {
      let line = '',
        used = 0
      for (const letter of paragraph) {
        const w = ctx.measureText(letter).width
        if (line && used + w > maxWidth) {
          lines.push(line)
          line = ''
          used = 0
        }
        line += letter
        used += w
      }
      lines.push(line)
    }
    return lines
  }
  function paragraph(text: string, size = 16, bold = false, space = 9) {
    font(size, bold)
    const step = Math.ceil(size * 1.6)
    for (const line of wrap(text, usable)) {
      room(step)
      font(size, bold)
      ctx.fillText(line, edge, y)
      y += step
    }
    y += space
  }
  function header(title: string) {
    room(73)
    y += 8
    paragraph(title, 18, true, 7)
  }
  function tableRow(columns: string[], head = false) {
    font(13, head)
    const cells = columns.map((column, i) => wrap(column, (widths[i] * usable) / 100 - 14))
    const h = Math.max(...cells.map((lines) => lines.length)) * 21 + 15
    if (!head && y + h > limit) {
      flush()
      begin()
      tableRow(headers, true)
    }
    let x = edge
    cells.forEach((lines, i) => {
      const w = (widths[i] * usable) / 100
      ctx.fillStyle = head ? '#edf1f6' : '#ffffff'
      ctx.fillRect(x, y, w, h)
      ctx.strokeStyle = '#ccd1d9'
      ctx.strokeRect(x, y, w, h)
      font(13, head)
      const numeric = i > 0 && i < 4
      ctx.textAlign = numeric ? 'right' : 'left'
      lines.forEach((line, index) => ctx.fillText(line, numeric ? x + w - 7 : x + 7, y + 8 + index * 21))
      x += w
    })
    ctx.textAlign = 'left'
    y += h
  }
  begin()
  font(27, true)
  ctx.textAlign = 'center'
  ctx.fillText('工作室项目申请表', width / 2, y)
  ctx.textAlign = 'left'
  y += 52
  paragraph(data.identity, 13)
  paragraph(data.title, 20, true)
  paragraph(data.people, 15)
  header('用途与申请依据')
  paragraph(data.purpose)
  if (data.notes) {
    header('补充说明')
    paragraph(data.notes)
  }
  if (data.rows.length) {
    room(133)
    header('材料清单与预算')
    tableRow(headers, true)
    for (const row of data.rows) tableRow(row.columns)
    y += 10
    paragraph('备选项仅供比较，未计入申请金额。', 13)
  }
  paragraph(data.total, 18, true)
  header('负责人老师审批意见')
  paragraph(data.approval, 15)
  paragraph(data.decision)
  room(103)
  y += 27
  paragraph(signature, 15)
  paragraph('日期　________ 年 ____ 月 ____ 日', 15)
  const attachments = data.rows.filter((row) => row.link || row.image)
  if (attachments.length) header('附录　商品链接与参考图片')
  for (const row of attachments) {
    room(110)
    paragraph(row.columns[0], 15, true, 6)
    if (row.link) paragraph(row.link, 12)
    if (row.image) {
      const img = await localImage(row.image)
      room(img.height + 12)
      ctx.drawImage(img.image, edge, y, img.width, img.height)
      y += img.height + 12
    }
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  flush()
  return new Uint8Array(doc.output('arraybuffer'))
}

export async function generate(context: ExportContext, format: ExportFormat) {
  const data = application(context)
  return format === 'docx' ? word(data) : pdf(data)
}
