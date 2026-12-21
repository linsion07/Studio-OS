import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import {
  quantityInText,
  safeLink,
  cleanPage,
  splitLinks,
  hasIntent,
  priceInText,
} from '../src/modules/ai/source.ts'

// Use the app's own TS resolver without opening a listening socket.
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())
const { interpret } = await server.ssrLoadModule('/src/modules/ai/conversation.ts')
const { subtotal } = await server.ssrLoadModule('/src/modules/proposals/api.ts')
const sheet = (items, text = '', prior, visual = false, extra = {}) =>
  interpret(JSON.stringify({ intent: 'purchase', products: items, ...extra }), text, visual, [], [], prior)
    .sheet
const wood = { name: '木板', quantity: '2', unit: '张', price: '12.50', specification: '5mm' }
const batch = () =>
  sheet([wood, { name: '胶水', quantity: 1, unit: '瓶', price: '4' }], '木板 5mm 2张 12.50元；胶水 1瓶 ¥4')
test('混合粘贴保留指令，剥离分享参数并去重', () => {
  const { text, links } = splitLinks(
    '我想采购 https://example.com/item?id=12&session=private#ref，帮我申报。https://example.com/item?id=12&session=private#ref',
  )
  assert.equal(links.length, 1)
  assert.equal(safeLink(links[0]), 'https://example.com/item?id=12')
  assert.ok(text.includes('帮我申报') && hasIntent(text))
  assert.ok(!hasIntent('写一份开发简报'))
  assert.throws(() => safeLink('https://user:pass@example.com/'))
  assert.throws(() => safeLink('file:///x'))
})
test('网页过滤拒绝验证码，不传脚本', () => {
  assert.throws(() => cleanPage('请登录后查看'.repeat(10)))
  assert.equal(cleanPage('<script>1+1</script><div>' + '木板'.repeat(20) + '</div>'), '木板'.repeat(20))
})
test('同一段只有一处明确价格才自动计价', () => {
  assert.equal(priceInText('木板 12.50元；胶水 ¥4', '木板', 1250, false), true)
  for (const s of [
    '胶水12元',
    '木板券后12元',
    '木板 12元起',
    '木板预算12元',
    '木板 12至18元',
    '木板 12元 或 15元',
    '木板 12.001元',
    '木板 ¥12,000',
  ])
    assert.equal(priceInText(s, '木板', 1200, false), false, s)
})
test('追问保留未修改行和旧版本，规格变化清空价格', () => {
  const a = batch(),
    b = sheet([{ previousIndex: 1, quantity: '5' }], '木板改成5张', a)
  assert.equal(a.rows[0].quantityMilli, 2000)
  assert.equal(
    b.rows.reduce((n, r) => n + subtotal(r), 0),
    6650,
  )
  assert.notEqual(a.id, b.id)
  assert.equal(sheet([{ previousIndex: 1, specification: '6mm' }], '木板用6mm', b).rows[0].priceCents, 0)
  assert.equal(sheet([{ previousIndex: 2, remove: true }], '去掉胶水', b).rows.length, 1)
  assert.equal(sheet([wood], '木板 2张', b, false, { fresh: true }).rows.length, 1)
})
test('截图单价需用户确认，条件价和无依据的商品事实不能直接入账', () => {
  const p = sheet([wood], '帮我采购', undefined, true).rows[0]
  assert.equal(p.suggested, 1250)
  assert.equal(subtotal(p), 0)
  assert.equal(sheet([{ ...wood, coupon: '券后价' }], '木板 2张 12.50元').rows[0].priceCents, 0)
  const unknown = sheet([wood], '木板').rows[0]
  assert.ok(!unknown.specification && !unknown.priceCents && !unknown.quantityMilli)
  assert.throws(() => sheet([wood], '胶水'))
})
test('普通图片问答不建清单，非法响应无法写入', () => {
  assert.equal(interpret('{"intent":"chat","reply":"图片为风景"}', '', true, [], []).sheet, undefined)
  assert.throws(() => sheet(Array(61).fill(wood), '木板'))
  assert.throws(() => sheet([null], '木板'))
  assert.throws(() => interpret('invalid', '', true, [], []))
})

test('规格、单价、包装中的局部数字不被误当成购买数量', () => {
  for (const s of ['M3', '30个', '3元', '3mm', '￥3']) assert.equal(quantityInText(s, 3000), false)
  assert.ok(quantityInText('改为两包', 2000))
  assert.ok(quantityInText('改为3.5米', 3500))
})
