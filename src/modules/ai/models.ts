import { defineStore } from 'pinia'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { ref, computed } from 'vue'
import { localCache } from '../localCache'
import { newMeter, addUsage, month, type Rates, type Usage } from './meter'

export const providers: Record<string, string> = {
  DeepSeek: 'https://api.deepseek.com',
  Kimi: 'https://api.moonshot.cn/v1',
  MiniMax: 'https://api.minimax.cn/v1',
  'Google Gemini': 'https://generativelanguage.googleapis.com/v1beta/openai',
  OpenAI: 'https://api.openai.com/v1',
  通义千问: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  智谱: 'https://open.bigmodel.cn/api/paas/v4',
  Ollama: 'http://127.0.0.1:11434/v1',
  自定义: '',
}
export const tasks = {
  chat: '日常对话',
  goods: '商品文字',
  vision: '商品截图',
  github: '研发简报',
  purchase: '采购文案',
  backup: '备用模型',
}
export type Task = keyof typeof tasks
export interface Profile extends Rates {
  slot: number
  name: string
  model: string
  base: string
  hasKey: boolean
  vision: 'unknown' | 'yes' | 'no'
  plain: boolean
  usage: boolean
}
export const label = (p: Profile) => p.name + ' · ' + p.model
export const useModels = defineStore('models', () => {
  const profiles = ref<Profile[]>([]),
    ready = ref(false),
    error = ref(''),
    saving = ref(false)
  const prefs = ref({ routes: {} as Partial<Record<Task, number>>, meter: newMeter(), limit: 0 })
  const cache = localCache<typeof prefs.value>('models')
  const meter = computed(() => prefs.value.meter)
  function period() {
    if (meter.value.period !== month()) prefs.value.meter = newMeter()
  }
  async function persist() {
    await cache.write(prefs.value).catch(() => {
      error.value = '本机用量或分配未能保存，请检查磁盘空间'
    })
  }
  let opening: Promise<void> | undefined
  function start() {
    if (!isTauri() || ready.value) return
    return (opening ??= (async () => {
      error.value = ''
      try {
        profiles.value = await invoke<Profile[]>('model_profiles')
        const saved = await cache.read()
        if (saved) prefs.value = saved
        period()
        ready.value = true
      } catch (e) {
        error.value = String(e)
      } finally {
        opening = undefined
      }
    })())
  }
  function get(slot?: number) {
    return profiles.value.find((x) => x.slot === slot)
  }
  function choose(task: Task, slot?: number) {
    const id = slot ?? prefs.value.routes[task]
    if (id != null) return get(id)
    if (task === 'backup') return
    if (task === 'vision')
      return profiles.value.find((p) => p.vision === 'yes') || profiles.value.find((p) => p.vision !== 'no')
    return get(prefs.value.routes.chat) ?? profiles.value[0]
  }
  async function save(slot: number, update: object) {
    if (saving.value) throw Error('请等待当前保存完成')
    saving.value = true
    try {
      profiles.value = await invoke<Profile[]>('model_profiles', { slot, update })
      for (const key of Object.keys(tasks) as Task[]) {
        const p = get(prefs.value.routes[key])
        if (!p || (key === 'vision' && p.vision === 'no')) delete prefs.value.routes[key]
      }
      await persist()
    } finally {
      saving.value = false
    }
  }
  function route(task: Task, id: string) {
    if (id === '') delete prefs.value.routes[task]
    else prefs.value.routes[task] = Number(id)
    void persist()
  }
  function check() {
    period()
    if (prefs.value.limit > 0 && meter.value.cost >= prefs.value.limit)
      throw Error('已达到本月本机估算预算，请在设置中调整')
  }
  function record(p: Rates, u: Usage | null) {
    addUsage(meter.value, u, p)
    void persist()
  }
  return {
    profiles,
    ready,
    error,
    prefs,
    meter,
    saving,
    save,
    choose,
    route,
    record,
    check,
    get,
    start,
    persist,
    period,
  }
})
