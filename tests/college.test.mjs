import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { createServer } from 'vite'
import { unzipSync, strFromU8 } from 'fflate'
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())
const { generateExcel, schoolDefaults } = await server.ssrLoadModule('/src/modules/proposals/college.ts')
const { newMaterial, checkRows, syncRow } = await server.ssrLoadModule('/src/modules/proposals/school.ts')
const { budget, normalizeContent } = await server.ssrLoadModule('/src/modules/proposals/api.ts')
function example(i) {
  const m = newMaterial({ major: '专业示例', teacher: '甲' + i, course: '电路', lab: 'A103' })
  Object.assign(m, { name: '电路板' + i, specification: '10cm', unit: '块', quantityMilli: 1500 })
  m.school.quotes.forEach((q, k) =>
    Object.assign(q, {
      priceCents: [100, 105, 200][k],
      method: '平台' + k,
      manufacturer: 'A & B',
      address: 'https://example.org/?a=2&b=' + k,
      note: '=1+2',
    }),
  )
  m.school.selected = 1
  syncRow(m, m.school)
  return m
}
async function exportFile(materials, draft = false) {
  const doc = { content: normalizeContent({ materials }) }
  const bytes = await generateExcel(doc, schoolDefaults, draft)
  const parts = unzipSync(bytes)
  return Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strFromU8(v)]))
}
test('three quotes, per-item teachers, explicit non-minimum price and Excel formula safety', async () => {
  const items = [example(1), example(2), { ...example(3), alternative: true }]
  assert.equal(checkRows(items), '')
  assert.equal(budget({ materials: items }), 316)
  const parts = await exportFile(items)
  const xml = parts['xl/worksheets/sheet1.xml']
  assert.ok(xml.includes('<f>ROUND(H3*I4,2)</f><v>1.58</v>'))
  assert.ok(xml.includes('<f>J4</f><v>1.58</v>'))
  assert.ok(xml.includes('<f>SUM(K3:K236)</f><v>3.16</v>'))
  assert.ok(xml.includes('甲1') && xml.includes('甲2') && !xml.includes('甲3'))
  assert.ok(xml.includes('A &amp; B') && xml.includes('>=1+2</t>') && !xml.includes('<f>=1+2'))
  assert.ok(!JSON.stringify(parts).match(/专业示例|absPath|docProps/))
  assert.match(xml, /<c r="O44"[^>]*\/>/)
  assert.equal((xml.match(/<hyperlink ref=/g) || []).length, 6)
  assert.ok(xml.includes('orientation="landscape"'))
})
test('sixty items do not lose addresses or methods under merged cells', async () => {
  const xml = (await exportFile(Array.from({ length: 60 }, (_, i) => example(i))))['xl/worksheets/sheet1.xml']
  assert.ok(!xml.includes('N27:N29') && !xml.includes('L63:L65'))
  assert.ok(xml.includes('K180') && xml.includes('<f>J181</f>'))
  assert.equal((xml.match(/<hyperlink ref=/g) || []).length, 180)
  assert.equal((xml.match(/<mergeCell ref=/g) || []).length, Number(xml.match(/mergeCells count="(\d+)"/)[1]))
  assert.ok(xml.includes('<v>94.8</v>'))
})
test('legacy material, draft label and quote guard', async () => {
  const m = example(1)
  m.priceCents = 100
  await assert.rejects(exportFile([m]), /意向/)
  delete m.school
  const parts = await exportFile([m], true)
  assert.ok(parts['xl/sharedStrings.xml'].includes('【草稿】'))
  assert.ok(parts['xl/worksheets/sheet1.xml'].includes('<f>J3</f>'))
})

test('independent multiple selections share one Excel item and preserve legacy string fields', async () => {
  const { choices, toggleChoice } = await server.ssrLoadModule('/src/ui/multiChoice.ts')
  assert.deepEqual(choices([' 甲 ', '乙、甲', '', '  ', '甲']), ['甲', '乙'])
  assert.equal(toggleChoice('甲、乙', '甲', 48), '乙')
  assert.equal(toggleChoice('乙', '乙', 48), '')
  assert.equal(toggleChoice('甲', '乙', 2), '甲')
  const item = example(1)
  const row = item.school
  row.teacher = toggleChoice(row.teacher, '乙老师', 48)
  row.major = toggleChoice(row.major, '专业二', 80)
  row.course = toggleChoice(row.course, '电工', 80)
  row.lab = toggleChoice(row.lab, 'B207', 48)
  assert.equal(checkRows([item]), '')
  assert.equal(budget({ materials: [item] }), 158)
  const doc = normalizeContent({ materials: [item] })
  assert.deepEqual(doc.materials[0].school, row)
  const xml = (await exportFile([item]))['xl/worksheets/sheet1.xml']
  assert.ok(xml.includes('甲1、乙老师') && xml.includes('电路、电工') && xml.includes('A103、B207'))
  assert.ok(!xml.includes('专业二'))
  assert.ok(xml.includes('<f>SUM(K3:K236)</f><v>1.58</v>'))
})
