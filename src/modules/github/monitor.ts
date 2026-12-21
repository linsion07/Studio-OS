import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { useWorkspace } from '../../store'
import { localCache } from '../localCache'
import { summarize, changes, sources, type Track, type Source } from './snapshot'

interface State {
  tracks: Track[]
  minutes: number
  paused: boolean
  alerts: boolean
  retry: number
}
interface Response {
  unchanged?: boolean
  etag: string
  items: unknown
  more: boolean
}
export const useMonitor = defineStore('monitor', () => {
  const store = useWorkspace()
  const cache = localCache<State>('monitor')
  const state = ref<State>({ tracks: [], minutes: 5, paused: false, alerts: true, retry: 0 })
  const ready = ref(false),
    running = ref(false),
    error = ref(''),
    next = ref(0)
  const tracks = computed(() =>
    store.settings.demo
      ? []
      : state.value.tracks.filter((t) =>
          store.connections.some((c) => c.id === t.connectionId && c.kind === 'github'),
        ),
  )
  const active = new Set<string>()
  let timer = 0,
    epoch = 0,
    failures = 0
  function stop() {
    epoch++
    clearTimeout(timer)
    next.value = 0
    for (const id of active) void invoke('cancel_service', { id }).catch(() => {})
  }
  function schedule() {
    clearTimeout(timer)
    next.value = 0
    if (!ready.value || state.value.paused || !tracks.value.length || running.value) return
    next.value = Math.max(
      state.value.retry,
      Date.now() + Math.min(60, state.value.minutes * 2 ** failures) * 60000,
    )
    timer = window.setTimeout(() => void sync(), Math.max(0, next.value - Date.now()))
  }
  async function save() {
    try {
      await cache.write(state.value)
    } catch (e) {
      error.value = '监测缓存保存失败 · ' + String(e)
    }
  }
  function configure(patch: Partial<Pick<State, 'paused' | 'minutes' | 'alerts'>>) {
    Object.assign(state.value, patch)
    if (patch.paused) stop()
    void save()
    if (patch.paused === false) void sync()
    else schedule()
  }
  async function start() {
    if (ready.value || !isTauri()) return
    try {
      const saved = await cache.read()
      if (saved) state.value = saved
      ready.value = true
      if (!state.value.paused) void sync()
    } catch {
      error.value = '无法打开本机监测缓存'
    }
  }
  watch(
    () => store.settings.demo,
    (demo) => {
      stop()
      if (!demo && !state.value.paused) void sync()
    },
  )
  function track(connectionId: string, name: string) {
    const repo = name.trim()
    if (!ready.value || running.value || store.settings.demo) return
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split('/').some((p) => p === '.' || p === '..'))
      return store.message('请填写 owner/repo')
    if (state.value.tracks.length >= 20) return store.message('最多同时监测 20 个仓库')
    if (
      tracks.value.some((t) => t.connectionId === connectionId && t.repo.toLowerCase() === repo.toLowerCase())
    )
      return store.message('已在监测列表中')
    const t: Track = { repo, connectionId, feeds: {}, error: '', checked: 0 }
    state.value.tracks.push(t)
    void save()
    if (!state.value.paused) void sync(tracks.value.at(-1))
  }
  function remove(t: Track) {
    if (running.value || !confirm('停止监测 ' + t.repo + ' 并移除本地快照？仓库不会改变。')) return
    state.value.tracks = state.value.tracks.filter((row) => row !== t)
    void save()
    schedule()
  }
  async function sync(only?: Track) {
    if (!ready.value || running.value || !tracks.value.length) return
    if (state.value.retry > Date.now()) {
      error.value = 'GitHub 限流，等待额度恢复'
      schedule()
      return
    }
    clearTimeout(timer)
    running.value = true
    next.value = 0
    error.value = ''
    const generation = ++epoch
    let failed = false
    try {
      for (const t of only ? [only] : tracks.value) {
        const errors: string[] = [],
          events: string[] = []
        const feeds = { ...t.feeds }
        const keys = Object.keys(sources) as Source[]
        for (let i = 0; i < keys.length; i += 2) {
          if (generation !== epoch) return
          await Promise.all(
            keys.slice(i, i + 2).map(async (source) => {
              const id = crypto.randomUUID(),
                before = t.feeds[source]
              active.add(id)
              try {
                const { data } = await invoke<{ data: Response }>('query_service', {
                  request: {
                    id,
                    monitor: true,
                    connectionId: t.connectionId,
                    target: t.repo,
                    action: source,
                    etag: before?.etag,
                  },
                })
                if (generation !== epoch) return
                if (data.unchanged && before) {
                  feeds[source] = { ...before, at: Date.now() }
                  return
                }
                const rows = summarize(source, data.items)
                events.push(...changes(source, before, rows))
                feeds[source] = { etag: data.etag, more: data.more, rows, at: Date.now() }
              } catch (e) {
                if (generation !== epoch) return
                const message = String(e)
                if (message.includes('限流'))
                  state.value.retry = Math.max(
                    Date.now() + 60000,
                    Number(message.split(' ').pop()) * 1000 || 0,
                  )
                errors.push(sources[source] + ' · ' + message)
              } finally {
                active.delete(id)
              }
            }),
          )
          if (state.value.retry > Date.now()) {
            error.value = 'GitHub 限流，等待额度恢复'
            failed = true
            return
          }
        }
        if (generation !== epoch) return
        t.feeds = feeds
        t.checked = Date.now()
        t.error = errors.join(' / ')
        failed ||= !!errors.length
        if (events.length && state.value.alerts) {
          const at = Date.now()
          await store
            .save('notice', {
              id: 'git-' + crypto.randomUUID(),
              kind: 'github',
              at,
              date: new Date(at).toISOString(),
              name: t.repo + ' · ' + events.length + ' 项更新',
              body: events.slice(0, 4).join(' · '),
              read: false,
              role: 'all',
              proposalId: '',
            })
            .catch(() => (error.value = '通知保存失败'))
        }
      }
    } finally {
      failures = failed ? Math.min(4, failures + 1) : 0
      await save()
      running.value = false
      schedule()
    }
  }
  return { state, tracks, start, ready, running, error, next, configure, sync, remove, track, stop }
})
