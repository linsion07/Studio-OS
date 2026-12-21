export const sources = {
  commits: '提交',
  pulls: '合并请求',
  actions: '构建',
  milestones: '里程碑',
  releases: '发布',
  issues: 'Issue',
  branches: '分支',
}
export type Source = keyof typeof sources
export interface Entry {
  id: string
  title: string
  state: string
  at: string
  done?: number
  total?: number
}
export interface Feed {
  etag: string
  more: boolean
  rows: Entry[]
  at: number
}
export interface Track {
  repo: string
  connectionId: string
  feeds: Partial<Record<Source, Feed>>
  error: string
  checked: number
}
interface Raw {
  id?: number
  sha?: string
  number?: number
  title?: string
  state?: string
  name?: string
  tag_name?: string
  commit?: { sha?: string; message?: string; committer?: { date: string } }
  merged_at?: string
  updated_at?: string
  published_at?: string
  created_at?: string
  conclusion?: string
  status?: string
  pull_request?: unknown
  open_issues?: number
  closed_issues?: number
}
export function summarize(source: Source, data: unknown): Entry[] {
  const list = source === 'actions' ? (data as { workflow_runs: unknown })?.workflow_runs : data
  if (!Array.isArray(list)) throw Error('响应格式不正确')
  return (list as Raw[])
    .filter((r) => source !== 'issues' || !r.pull_request)
    .map((r) => {
      const title = r.commit?.message || r.title || r.name || r.tag_name || r.sha || '记录'
      const row: Entry = {
        id: String(r.sha ?? r.id ?? r.name),
        title: (r.number ? '#' + r.number + ' ' : '') + title.split('\n')[0].slice(0, 100),
        state: r.state || '',
        at: r.published_at || r.updated_at || r.created_at || r.commit?.committer?.date || '',
      }
      if (source === 'pulls' && r.merged_at) {
        row.state = 'merged'
        row.at = r.merged_at
      }
      if (source === 'branches') row.state = r.commit?.sha?.slice(0, 10) || ''
      if (source === 'actions') row.state = r.conclusion || r.status || '未知'
      if (
        source === 'milestones' &&
        typeof r.closed_issues === 'number' &&
        typeof r.open_issues === 'number'
      ) {
        row.done = r.closed_issues
        row.total = r.closed_issues + r.open_issues
      }
      return row
    })
}
export function progress(t: Track) {
  const m = t.feeds.milestones
  if (!m) return '暂无数据'
  if (!m.rows.length) return '无开放里程碑'
  const total = m.rows.reduce((n, r) => n + (r.total || 0), 0)
  const done = m.rows.reduce((n, r) => n + (r.done || 0), 0)
  return total
    ? (m.more ? '本页 ' : '') + done + '/' + total + ' · ' + Math.round((100 * done) / total) + '%'
    : '暂无事项'
}
export const stateText = (s: string) =>
  (
    ({
      open: '开放',
      closed: '关闭',
      merged: '已合并',
      in_progress: '运行中',
      queued: '排队中',
      success: '通过',
      failure: '失败',
      cancelled: '已取消',
      skipped: '跳过',
    }) as Record<string, string>
  )[s] || s
export function changes(source: Source, old: Feed | undefined, rows: Entry[]) {
  if (!old) return []
  const before = new Map(old.rows.map((r) => [r.id, r]))
  return rows
    .filter((r) => {
      const prev = before.get(r.id)
      if (!prev) return true
      return (
        prev.state !== r.state ||
        prev.done !== r.done ||
        prev.total !== r.total ||
        prev.title !== r.title ||
        prev.at !== r.at
      )
    })
    .map((r) => sources[source] + ' · ' + r.title + ' ' + stateText(r.state))
}
export function brief(tracks: Track[]) {
  return tracks
    .map((t) =>
      [
        t.repo + ' · ' + (t.checked ? new Date(t.checked).toLocaleString() : '尚未同步') + ' ' + t.error,
        '开放里程碑 ' + progress(t),
        ...Object.entries(t.feeds).flatMap(([s, f]) =>
          f.rows
            .slice(0, 3)
            .map((r) => sources[s as Source] + ' ' + r.title + ' ' + stateText(r.state) + ' ' + r.at),
        ),
      ].join('\n'),
    )
    .join('\n\n')
}
