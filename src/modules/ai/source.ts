// Keep product identifiers but drop tracking, fragments, login data and share tokens.
export function safeLink(s: string) {
  let u: URL
  try {
    u = new URL(s)
  } catch {
    throw Error('请检查链接或使用截图、文字')
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || s.length > 1500)
    throw Error('链接过长、包含登录信息或格式不正确')
  u.hash = ''
  for (const k of [...u.searchParams.keys()]) {
    if (
      !/^(id|sku|skuId|productId|itemId|goods_id|item_id)$/i.test(k) ||
      !u.searchParams.getAll(k).every((v) => /^[\w.-]{1,100}$/.test(v))
    )
      u.searchParams.delete(k)
  }
  return u.href
}
export function splitLinks(value: string) {
  const links: string[] = []
  const text = value
    .replace(/https?:\/\/[^\s<>"，。、；！？：（）【】「」“”]+/gi, (raw) => {
      const item = raw.replace(/[.,;!?)\]]+$/, '')
      if (!links.includes(item)) links.push(item)
      return ' ' + raw.slice(item.length)
    })
    .trim()
  return { text, links }
}
export function cleanPage(html: string) {
  if (html.length > 2500000) throw Error('网页过大')
  const text = html
    .replace(/<(script|style|noscript|svg|footer|nav|header)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|\s+/g, ' ')
    .trim()
  if (text.length < 25 || /安全验证|访问受限|验证码|登录后查看|captcha/i.test(text))
    throw Error('无法读取公开内容')
  return text.slice(0, 9000)
}
export function hasIntent(text: string) {
  return /采购|申报|买|商品|入库|库存|价格|报价|多少钱|单价|预算|下单|选购|购入|购物车|比价|[¥￥]\s*\d|\d\s*元|purchase|buy\b|compare prices/i.test(
    text,
  )
}
// A price must occur next to a currency marker in the same product segment.
export function priceInText(text: string, name: string, cents: number, single: boolean) {
  if (!cents) return false
  return text.split(/[；;\n。]/).some((part) => {
    if (!single && (!name || !part.includes(name))) return false
    if (
      /券后|满减|优惠|补贴|折后|拼单|起价|区间|\d\s*[-~至]\s*\d|合计|总价|预算|起售|低至|售价待定|\d\s*元起/.test(
        part,
      )
    )
      return false
    const hits = [
      ...part.matchAll(/(?:[¥￥]\s*(\d+(?:\.\d+)?)(?![\d.,]\d)|(?<![\d.,-])(\d+(?:\.\d+)?)\s*元)/g),
    ]
    if (hits.length !== 1) return false
    const [whole, fraction = ''] = (hits[0][1] || hits[0][2]).split('.')
    return fraction.length <= 2 && Number(whole + fraction.padEnd(2, '0')) === cents
  })
}

// Do not treat digits inside a model number, unit price or dimension as an order quantity.
export function quantityInText(text: string, milli: number) {
  for (const hit of text.matchAll(/(?<![a-z\d.¥￥×])\d+(?:\.\d{1,3})?(?![a-z\d.元×])/gi)) {
    const [whole, fraction = ''] = hit[0].split('.')
    if (Number(whole + fraction.padEnd(3, '0')) === milli) return true
  }
  const han = '零一二三四五六七八九十'
  const n = milli / 1000
  return (
    Number.isInteger(n) && n >= 1 && n <= 10 && (text.includes(han[n]) || (n === 2 && text.includes('两')))
  )
}
