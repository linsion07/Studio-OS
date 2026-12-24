import { rowFor } from './school'
import { budget, subtotal, type Proposal } from './api'

export const defaultHeading = '2026-2027年第二学期数智技术应用学院耗材申购清单'
export interface SchoolFields {
  heading: string
  lab: string
  course: string
  teacher: string
}
export const schoolDefaults: SchoolFields = { heading: defaultHeading, lab: '', course: '', teacher: '' }
export type Archive = { bytes: Uint8Array; name: string; heading: string }
export function specification(m: Proposal['content']['materials'][number]) {
  return [...new Set([m.brand, m.specification, m.model].filter(Boolean))].join(' · ')
}
export function filename(form: SchoolFields, doc: Proposal, draft: boolean) {
  const title = form.heading
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .slice(0, 54)
  return '附件2：' + title + '_' + doc.applicationNo + '_V' + doc.revision + (draft ? '_草稿' : '')
}
function escape(s: string) {
  return s
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
    .replace(/_x[0-9a-f]{4}_/gi, (v) => '_x005F_' + v.slice(1))
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}
const inline = (s: string) =>
  ' t="inlineStr"><is><t xml:space="preserve">' + escape(s.trim()) + '</t></is></c>'
const numeric = (n: number, formula = '') => {
  if (!Number.isFinite(n) || n < 0) throw Error('请检查数量和单价')
  return '>' + (formula ? '<f>' + formula + '</f>' : '') + '<v>' + n + '</v></c>'
}

// The teacher's 78 three-row blocks have different borders and merges. Keep their cell styles intact.
export async function generateExcel(doc: Proposal, form: SchoolFields, draft: boolean) {
  const [{ default: layout }, { zipSync, strToU8 }] = await Promise.all([
    import('./collegeLayout.json'),
    import('fflate'),
  ])
  const rows = doc.content.materials.filter((m) => !m.alternative)
  if (rows.length > 78) throw Error('模板最多容纳 78 项，请拆分申报')
  if (!form.heading.trim()) throw Error('请填写清单标题')
  const parts = { ...layout }
  const cells = new Map<string, string>()
  const style = new Map<string, number>()
  const links: string[] = []
  const refs: string[] = []
  const key = 'xl/worksheets/sheet1.xml'
  let xml = parts[key]
  rows.forEach((m, i) => {
    const n = 3 + i * 3
    const row = rowFor(m, { ...form, teacher: form.teacher || doc.teacher })
    if (!draft && (!m.quantityMilli || !m.priceCents || !subtotal(m)))
      throw Error('请先核实所选物料的数量与价格')
    if (row.quotes.length !== 3 || row.quotes[row.selected]?.priceCents !== m.priceCents)
      throw Error('意向报价不一致，请核对')
    for (const [col, value] of Object.entries({
      B: row.lab,
      C: row.course,
      D: m.name,
      E: specification(m),
      F: row.teacher,
      G: m.unit,
    })) {
      if (value?.trim()) cells.set(col + n, inline(value))
    }
    if (m.quantityMilli) cells.set('H' + n, numeric(m.quantityMilli / 1000))
    row.quotes.forEach((q, j) => {
      const line = n + j
      const selected = j === row.selected
      const amount = subtotal({ ...m, priceCents: q.priceCents })
      if (q.priceCents) {
        cells.set('I' + line, numeric(q.priceCents / 100))
        cells.set('J' + line, numeric(amount / 100, 'ROUND(H' + n + '*I' + line + ',2)'))
        style.set('I' + line, selected ? 129 : 128)
        style.set('J' + line, selected ? 129 : 128)
      }
      for (const [col, val] of Object.entries({ L: q.method, M: q.manufacturer, N: q.address, O: q.note })) {
        const value = val.trim()
        if (!value) continue
        const ref = col + line
        // Some unused rows in the original merge L or N. Split only when another offer needs that cell.
        if (j > 0 && (col === 'L' || col === 'N'))
          xml = xml.replace('<mergeCell ref="' + col + n + ':' + col + (n + 2) + '"/>', '')
        cells.set(ref, inline(value))
        style.set(ref, selected && col !== 'O' ? 131 : 130)
        if (col === 'N' && /^https?:\/\//i.test(value)) {
          const url = new URL(value)
          if (url.username || url.password) throw Error('商品链接不得包含登录信息')
          style.set(ref, 132)
          const id = 'rId' + (links.length + 1)
          links.push(
            '<Relationship Id="' +
              id +
              '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' +
              escape(url.href).replaceAll('"', '&quot;') +
              '" TargetMode="External"/>',
          )
          refs.push('<hyperlink ref="' + ref + '" r:id="' + id + '"/>')
        }
      }
    })
    if (subtotal(m) > 0) {
      cells.set('K' + n, numeric(subtotal(m) / 100, 'J' + (n + row.selected)))
      style.set('K' + n, 128)
    }
  })
  xml = xml.replace(
    /<mergeCells count="\d+">/,
    '<mergeCells count="' + (xml.match(/<mergeCell ref=/g) || []).length + '">',
  )
  const files: Record<string, string> = parts
  if (links.length) {
    files['xl/worksheets/_rels/sheet1.xml.rels'] =
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      links.join('') +
      '</Relationships>'
    xml = xml.replace('</mergeCells>', '</mergeCells><hyperlinks>' + refs.join('') + '</hyperlinks>')
  }
  parts[key] = xml
    .replace(/(<c r="([A-O]\d+)" s="\d+")\/>/g, (xml, tag, ref) => {
      const value = cells.get(ref)
      if (!value) return xml
      cells.delete(ref)
      return (style.has(ref) ? tag.replace(/s="\d+"/, 's="' + style.get(ref) + '"') : tag) + value
    })
    .replace('<f>SUM(K3:K236)</f><v>0</v>', '<f>SUM(K3:K236)</f><v>' + budget(doc.content) / 100 + '</v>')
  if (cells.size) throw Error('模板单元格不匹配，请检查 ' + [...cells.keys()].join('、'))
  const title = (draft ? '【草稿】' : '') + form.heading.trim()
  parts['xl/sharedStrings.xml'] = parts['xl/sharedStrings.xml'].replace(defaultHeading, () => escape(title))
  return zipSync(Object.fromEntries(Object.entries(parts).map(([path, xml]) => [path, strToU8(xml)])), {
    level: 4,
  })
}
