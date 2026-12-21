import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { sampleAssets, sampleTopics } from './demo'
import {
  normalizeAsset,
  normalizeNotice,
  type Asset,
  type Connection,
  type Notice,
  type RecordKind,
  type ServiceKind,
  type Settings,
  type WorkspaceRecords,
} from './types'
import {
  normalizeServerUrl,
  sharedApi,
  type RemoteNotification,
  type SharedSession,
  type SharedUser,
} from './shared'

interface StoredRecord {
  kind: string
  id: string
  data: Record<string, unknown>
}

export const defaults: Settings = {
  id: 'studio',
  studio: 'Studio OS',
  appearance: 'airy',
  school: '',
  logo: '',
  pdfTemplate: 'official',
  theme: 'light',
  motion: true,
  demo: false,
  notifications: true,
  serverUrl: '',
}

export const useWorkspace = defineStore('workspace', () => {
  const records = ref<StoredRecord[]>([])
  const ready = ref(false)
  const startupError = ref('')
  const toast = ref('')
  const serviceState = ref<Partial<Record<ServiceKind, { ok: boolean; latency?: number; summary: string }>>>({})
  const session = ref<SharedSession | null>(null)
  const remoteNotices = ref<Notice[]>([])
  const remoteLoading = ref(false)

  const countLocal = <K extends RecordKind>(kind: K) =>
    records.value.filter((row) => row.kind === kind).map((row) => row.data as unknown as WorkspaceRecords[K])

  const settings = computed<Settings>(() => {
    const stored = records.value.find((row) => row.kind === 'settings' && row.id === 'studio')
    return { ...defaults, ...((stored?.data as Partial<Settings>) ?? {}), id: 'studio' }
  })

  const assets = computed(() =>
    settings.value.demo
      ? sampleAssets
      : records.value
          .filter((row) => row.kind === 'asset')
          .map((row) => normalizeAsset({ ...(row.data as Record<string, unknown>), id: row.id })),
  )
  const connections = computed(() => countLocal('connection'))
  const githubConnection = computed(() => connections.value.find((item) => item.kind === 'github'))

  const localNotices = computed<Notice[]>(() =>
    settings.value.demo
      ? []
      : records.value
          .filter((row) => row.kind === 'notice')
          .map((row) => normalizeNotice(row.id, row.data)),
  )
  const notices = computed<Notice[]>(() =>
    [...remoteNotices.value, ...localNotices.value].sort((a, b) => b.at - a.at),
  )
  const unreadCount = computed(() => notices.value.filter((item) => !item.read).length)
  const demoTopics = computed(() => sampleTopics)

  async function load() {
    startupError.value = ''
    try {
      records.value = await invoke<StoredRecord[]>('workspace')
    } catch (error) {
      if (import.meta.env.DEV && !isTauri()) {
        records.value = [{ kind: 'settings', id: 'studio', data: { ...defaults, demo: true } as unknown as Record<string, unknown> }]
      } else {
        startupError.value = String(error)
      }
    } finally {
      ready.value = true
    }
  }

  function update(row: StoredRecord) {
    const index = records.value.findIndex((item) => item.kind === row.kind && item.id === row.id)
    if (index === -1) records.value.push(row)
    else records.value[index] = row
  }

  async function save<K extends Exclude<RecordKind, 'connection'>>(kind: K, data: WorkspaceRecords[K]) {
    if (settings.value.demo && kind !== 'settings') throw Error('请先退出演示模式')
    const record = { kind, id: (data as { id: string }).id, data: data as unknown as Record<string, unknown> }
    if (isTauri()) await invoke('save_record', { record })
    else if (!import.meta.env.DEV) throw Error('请在桌面应用中打开')
    update(record)
  }

  async function receive(items:Asset[]){
    if(settings.value.demo)throw Error('请先退出演示模式')
    await invoke('receive_goods',{items})
    for(const item of items)update({kind:'asset',id:item.id,data:{...item}})
  }

  async function remove(kind: 'asset' | 'notice' | 'task', id: string) {
    if (settings.value.demo) throw Error('请先退出演示模式')
    if (isTauri()) await invoke('delete_record', { kind, id })
    else if (!import.meta.env.DEV) throw Error('请在桌面应用中打开')
    records.value = records.value.filter((row) => row.kind !== kind || row.id !== id)
  }

  async function saveConnection(config: Connection, secret: string, clearSecret = false) {
    if (settings.value.demo) throw Error('请先退出演示模式')
    await invoke('save_connection', { config, secret, clearSecret })
    update({ kind: 'connection', id: config.id, data: config as unknown as Record<string, unknown> })
    delete serviceState.value[config.kind as ServiceKind]
  }

  let timeout = 0
  function message(text: string) {
    toast.value = text
    clearTimeout(timeout)
    timeout = window.setTimeout(() => {
      toast.value = ''
    }, 3500)
  }
  async function changeSettings(patch: Partial<Settings>) {
    await save('settings', { ...settings.value, ...patch })
  }

  function mapRemoteNotice(item: RemoteNotification): Notice {
    return {
      id: item.id,
      name: item.title,
      date: '',
      at: item.at,
      kind: item.kind,
      body: item.body,
      proposalId: item.topicId,
      role: 'remote',
      read: item.read,
    }
  }

  async function loadRemoteNotices() {
    if (!session.value) {
      remoteNotices.value = []
      return
    }
    remoteLoading.value = true
    try {
      const items = await sharedApi.notifications(session.value.baseUrl, session.value.token)
      remoteNotices.value = items.map(mapRemoteNotice)
    } catch (error) {
      if (session.value) message(String(error instanceof Error ? error.message : error))
    } finally {
      remoteLoading.value = false
    }
  }

  async function login(baseUrl: string, username: string, password: string) {
    const url = normalizeServerUrl(baseUrl)
    const result = await sharedApi.login(url, { username, password })
    session.value = { baseUrl: url, token: result.token, user: result.user }
    await changeSettings({ serverUrl: url, demo: false })
    await loadRemoteNotices()
    return result.user
  }

  async function register(
    baseUrl: string,
    payload: { username: string; displayName: string; password: string; role: 'member' | 'teacher' },
  ) {
    const url = normalizeServerUrl(baseUrl)
    const result = await sharedApi.register(url, payload)
    session.value = { baseUrl: url, token: result.token, user: result.user }
    await changeSettings({ serverUrl: url, demo: false })
    await loadRemoteNotices()
    return result.user
  }

  function logout() {
    session.value = null
    remoteNotices.value = []
  }

  async function searchUsers(query = '', role = ''): Promise<SharedUser[]> {
    if (!session.value) return []
    return sharedApi.users(session.value.baseUrl, session.value.token, query, role)
  }

  async function markNoticeRead(id: string) {
    const remote = remoteNotices.value.find((item) => item.id === id)
    if (remote && session.value) {
      await sharedApi.markNotificationRead(session.value.baseUrl, session.value.token, id)
      remote.read = true
      return
    }
    const row = records.value.find((item) => item.kind === 'notice' && item.id === id)
    if (row) {
      const notice = normalizeNotice(row.id, row.data)
      await save('notice', {
        id: row.id,
        name: notice.name,
        date: notice.date,
        at: notice.at,
        kind: notice.kind,
        body: notice.body,
        proposalId: notice.proposalId,
        role: notice.role,
        read: true,
      })
    }
  }

  async function markAllNoticesRead() {
    const pendingLocal = records.value.filter(
      (row) => row.kind === 'notice' && !normalizeNotice(row.id, row.data).read,
    )
    for (const row of pendingLocal) await markNoticeRead(row.id)
    const pendingRemote = remoteNotices.value.filter((item) => !item.read)
    for (const item of pendingRemote) await markNoticeRead(item.id)
  }

  return {
    settings,
    assets,
    connections,
    githubConnection,
    notices,
    unreadCount,
    demoTopics,
    session,
    remoteLoading,
    ready,
    startupError,
    toast,
    serviceState,
    load,
    save,
    remove,
    receive,
    saveConnection,
    changeSettings,
    message,
    login,
    register,
    logout,
    searchUsers,
    loadRemoteNotices,
    markNoticeRead,
    markAllNoticesRead,
  }
})
