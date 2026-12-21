import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import { invoke, Channel, isTauri } from '@tauri-apps/api/core'
import { useWorkspace } from '../../store'
import { localCache } from '../localCache'
import { useModels, label, type Task } from './models'
import type { Usage } from './meter'
import { sensitive } from './goods'

interface Message {
  role: 'assistant' | 'user'
  content: string
  incomplete?: boolean
  model?: string
}
interface Thread {
  id: string
  title: string
  messages: Message[]
}
export const useAssistant = defineStore('assistant', () => {
  const store = useWorkspace(),
    cache = localCache<Thread[]>('assistant')
  const threads = ref<Thread[]>([]),
    current = ref(''),
    input = ref(''),
    error = ref(''),
    request = ref(''),
    ready = ref(false)
  const models = useModels(),
    task = ref<Task>('chat'),
    override = ref<number>()
  const model = computed(() => models.choose(task.value, override.value))
  watch(
    () => models.profiles,
    () => {
      if (override.value !== undefined && !models.get(override.value)) override.value = undefined
    },
  )
  function assign(t: Task) {
    task.value = t
    override.value = undefined
  }
  const pictures = shallowRef<File[]>([])
  const drawer = ref(false),
    importTarget = ref<'draft' | 'asset'>(),
    clipboard = ref(false),
    initial = ref('')
  const active = computed(() => threads.value.find((t) => t.id === current.value))
  const busy = computed(() => !!request.value)
  const draft = new Map<string, string>()
  async function start() {
    if (ready.value || !isTauri()) return
    try {
      threads.value = (await cache.read()) || []
      ready.value = true
    } catch {
      error.value = '本机对话记录不可用'
    }
  }
  function persist() {
    if (ready.value) void cache.write(threads.value).catch((e) => (error.value = String(e)))
  }
  function select(id = '') {
    if (busy.value || store.settings.demo) return
    draft.set(current.value, input.value)
    current.value = id
    assign('chat')
    input.value = draft.get(id) || ''
    error.value = ''
  }
  function remove() {
    if (!active.value || busy.value || !confirm('删除此对话的本机记录？')) return
    threads.value = threads.value.filter((t) => t.id !== current.value)
    const id = current.value
    select()
    draft.delete(id)
    persist()
  }
  function explain(prompt: string, kind: 'github' | 'purchase' = 'github') {
    if (busy.value || store.settings.demo) return store.message('请结束当前请求并退出演示模式')
    if (input.value && !confirm('用新的草稿替换尚未发送的输入？')) return
    select()
    assign(kind)
    input.value = prompt
    drawer.value = true
  }
  function openImport(target: 'draft' | 'asset', fromClipboard = false, content = '', files: File[] = []) {
    if (store.settings.demo) return store.message('请先退出演示模式')
    pictures.value = files
    initial.value = content
    clipboard.value = fromClipboard
    importTarget.value = target
  }
  async function send() {
    if (!ready.value || busy.value || !input.value.trim() || store.settings.demo) return
    const profile = model.value
    if (!profile) {
      error.value = '请先配置模型'
      return
    }
    try {
      models.check()
    } catch (e) {
      error.value = String(e)
      return
    }
    const text = input.value.trim()
    if (text.length > 12000 || sensitive(text) || /https?:\/\//i.test(text)) {
      error.value = '请精简至 12000 字内并移除隐私、密钥和网址。商品链接请使用智能导入。'
      return
    }
    if (!active.value) {
      if (threads.value.length >= 30) {
        error.value = '本机已保存 30 个对话，请先删除不需要的记录'
        return
      }
      current.value = crypto.randomUUID()
      threads.value.unshift({ id: current.value, title: text.slice(0, 28), messages: [] })
    }
    const t = active.value!
    if (t.messages.length >= 60) {
      error.value = '此对话已满，请新建对话'
      return
    }
    const id = crypto.randomUUID()
    request.value = id
    error.value = ''
    input.value = ''
    draft.delete(t.id)
    draft.delete('')
    t.messages.push({ role: 'user', content: text })
    const messages = t.messages
      .filter((m) => !m.incomplete)
      .slice(-11)
      .map(({ role, content }) => ({ role, content }))
    t.messages.push({ role: 'assistant', content: '', incomplete: true, model: label(profile) })
    const reply = t.messages.at(-1)!
    const channel = new Channel<string>()
    channel.onmessage = (s) => {
      if (request.value === id) reply.content += s
    }
    try {
      const usage = await invoke<Usage | null>('chat', { id, channel, messages, slot: profile.slot })
      models.record(profile, usage)
      reply.incomplete = false
    } catch (e) {
      error.value = String(e)
      if (!reply.content) {
        t.messages.splice(-2)
        input.value = text
      }
    } finally {
      request.value = ''
      if (!t.messages.length) {
        threads.value = threads.value.filter((x) => x.id !== t.id)
        current.value = ''
      }
      persist()
    }
  }
  function stop() {
    if (request.value)
      void invoke('cancel_service', { id: request.value }).catch((e) => (error.value = String(e)))
  }
  watch(importTarget, (target) => {
    if (!target) {
      pictures.value = []
      initial.value = ''
    }
  })
  watch(
    () => store.settings.demo,
    () => {
      drawer.value = false
      importTarget.value = undefined
      stop()
    },
  )
  return {
    model,
    task,
    assign,
    override,
    threads,
    active,
    busy,
    ready,
    input,
    error,
    drawer,
    importTarget,
    clipboard,
    initial,
    pictures,
    start,
    select,
    remove,
    send,
    stop,
    explain,
    openImport,
  }
})
