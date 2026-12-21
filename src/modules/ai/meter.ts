export interface Usage {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
}
export interface Rates {
  input: number | null
  output: number | null
}
export function estimate(usage: Usage | null, rates: Rates) {
  const valid = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
  const a = usage?.prompt_tokens,
    b = usage?.completion_tokens
  const split = valid(a) && valid(b)
  const tokens = split ? a + b : valid(usage?.total_tokens) ? usage.total_tokens : null
  const { input, output } = rates
  const cost =
    split && input != null && output != null && input >= 0 && output >= 0
      ? (a * input + b * output) / 1e6
      : null
  return { tokens, cost }
}
export function month(date = new Date()) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0')
}
export function newMeter() {
  return { period: month(), calls: 0, tokens: 0, unmetered: 0, cost: 0, unpriced: 0 }
}
export function addUsage(m: ReturnType<typeof newMeter>, usage: Usage | null, rates: Rates) {
  if (m.period !== month()) Object.assign(m, newMeter())
  const { cost, tokens } = estimate(usage, rates)
  m.calls++
  if (tokens == null) m.unmetered++
  else m.tokens += tokens
  if (cost == null) m.unpriced++
  else m.cost += cost
}
