import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { sampleAssets, sampleProjects, sampleTasks } from './demo'
import type { Connection, RecordKind, ServiceKind, Settings, WorkspaceRecord, WorkspaceRecords } from './types'

export const defaults: Settings = { id:'studio', studio:'Studio OS', theme:'light', motion:true, demo:false, notifications:true }

export const useWorkspace = defineStore('workspace', () => {
  const records = ref<WorkspaceRecord[]>([])
  const ready = ref(false)
  const startupError = ref('')
  const toast = ref('')
  const board = ref(false)
  const create = ref('')
  const serviceState = ref<Partial<Record<ServiceKind, { ok: boolean; latency?: number; summary: string }>>>({})
  const countLocal = <K extends RecordKind>(kind: K) =>
    records.value.filter(row => row.kind === kind).map(row => row.data as WorkspaceRecords[K])
  const settings = computed(() => countLocal('settings')[0] ?? defaults)
  const projects = computed(() => settings.value.demo ? sampleProjects : countLocal('project'))
  const tasks = computed(() => settings.value.demo ? sampleTasks : countLocal('task'))
  const assets = computed(() => settings.value.demo ? sampleAssets : countLocal('asset'))
  const connections = computed(() => countLocal('connection'))
  const notices = computed(() => countLocal('notice'))
  const projectName = (id: string) => projects.value.find(project => project.id === id)?.name ?? '独立事项'

  async function load() {
    startupError.value = ''
    try {
      records.value = await invoke<WorkspaceRecord[]>('workspace')
    } catch (error) {
      if (import.meta.env.DEV && !isTauri()) {
        records.value = [{ kind:'settings', id:'studio', data:{ ...defaults, demo:true } }]
      } else {
        startupError.value = String(error)
      }
    } finally { ready.value = true }
  }

  function update(row: WorkspaceRecord) {
    const index = records.value.findIndex(item => item.kind === row.kind && item.id === row.id)
    if (index === -1) records.value.push(row)
    else records.value[index] = row
  }

  async function save<K extends Exclude<RecordKind,'connection'>>(kind: K, data: WorkspaceRecords[K]) {
    if (settings.value.demo && kind !== 'settings') throw Error('请先退出演示模式')
    const record = { kind,id:data.id,data } as WorkspaceRecord
    if (isTauri()) await invoke('save_record',{record})
    else if (!import.meta.env.DEV) throw Error('请在桌面应用中打开')
    update(record)
  }
  async function remove(kind: 'task' | 'asset' | 'notice', id: string) {
    if (settings.value.demo) throw Error('请先退出演示模式')
    await invoke('delete_record',{kind,id})
    records.value = records.value.filter(row => row.kind !== kind || row.id !== id)
  }
  async function saveConnection(config: Connection, secret: string, clearSecret = false) {
    if (settings.value.demo) throw Error('请先退出演示模式')
    await invoke('save_connection',{config,secret,clearSecret})
    update({kind:'connection',id:config.id,data:config})
    delete serviceState.value[config.kind]
  }

  let timeout = 0
  function message(text: string) {
    toast.value = text
    clearTimeout(timeout)
    timeout = window.setTimeout(() => { toast.value = '' }, 3500)
  }
  async function changeSettings(patch: Partial<Settings>) {
    await save('settings',{...settings.value,...patch})
  }

  return { settings,projects,tasks,assets,connections,notices,ready,startupError,toast,board,create,serviceState,
    load,save,remove,saveConnection,changeSettings,message,projectName }
})
