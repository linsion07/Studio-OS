import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { invoke, Channel, isTauri } from '@tauri-apps/api/core'
import { useWorkspace } from '../../store'
import { localCache } from '../localCache'
import { useModels, label, type Task } from './models'
import type { Usage } from './meter'
import { sensitive } from './goods'

import { picture } from '../proposals/plan'
import { analyse, previousSheet, type Turn } from './conversation'
import { hasIntent, splitLinks, safeLink } from './source'
interface Thread {
  id: string
  title: string
  messages: Turn[]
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
  const images = ref<string[]>([]),
    processing = ref(false),
    review = ref(false),
    skip = ref(false),
    writing = ref(false),
    stage = ref('')
  const parts = computed(() => splitLinks(input.value))
  const attached = computed(() => !!(images.value.length || parts.value.links.length))
  const mode = computed(() =>
    images.value.length ? 'vision' : parts.value.links.length ? 'goods' : task.value,
  )
  const model = computed(() => models.choose(mode.value, override.value))
  watch([images, parts, skip, model], () => (review.value = false), {
    deep: true,
    flush: 'sync',
  })
  const canSend = computed(
    () =>
      !!(input.value.trim() || images.value.length) &&
      ready.value &&
      !!model.value &&
      !(images.value.length && model.value.vision === 'no') &&
      (!attached.value || review.value) &&
      !busy.value,
  )
  async function attach(files: File[]) {
    if (busy.value || store.settings.demo || !files.length) return
    error.value = ''
    const original = images.value
    processing.value = true
    try {
      if (original.length + files.length > 6) throw Error('每次最多 6 张截图')
      const batch = [...original]
      for (const file of files) batch.push(await picture(file, 2200))
      if (batch.reduce((n, s) => n + s.length, 0) > 12000000) throw Error('请缩小或减少图片')
      if (images.value === original && !store.settings.demo) images.value = batch
    } catch (e) {
      error.value = String(e)
    } finally {
      processing.value = false
    }
  }
  watch(
    () => parts.value.links.length,
    (n) => {
      if (!n) skip.value = false
    },
  )
  function removeLink(raw: string) {
    input.value = input.value.replaceAll(raw, '')
  }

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
  const pictures = ref<string[]>([])
  const drawer = ref(false),
    importTarget = ref<'draft' | 'asset'>(),
    clipboard = ref(false),
    initial = ref('')
  const active = computed(() => threads.value.find((t) => t.id === current.value))
  const busy = computed(() => !!request.value || processing.value || writing.value)
  const draft = new Map<string, { text: string; images: string[] }>()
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
    draft.set(current.value, { text: input.value, images: images.value })
    current.value = id
    assign('chat')
    input.value = draft.get(id)?.text || ''
    images.value = draft.get(id)?.images || []
    review.value = skip.value = false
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
    if (
      (input.value || attached.value || draft.get('')?.images.length || draft.get('')?.text) &&
      !confirm('用新的草稿替换尚未发送的输入？')
    )
      return
    select()
    images.value = []
    assign(kind)
    input.value = prompt
    drawer.value = true
  }
  function openImport(
    target: 'draft' | 'asset',
    fromClipboard = false,
    content = '',
    previews: string[] = [],
  ) {
    if (store.settings.demo) return store.message('请先退出演示模式')
    pictures.value = [...previews]
    initial.value = content
    clipboard.value = fromClipboard
    importTarget.value = target
  }
  async function send() {
    if (!ready.value || busy.value || (!input.value.trim() && !images.value.length) || store.settings.demo)
      return
    const profile = model.value
    if (!profile) {
      error.value = images.value.length ? '请先配置视觉模型或改用商品文字' : '请先配置模型'
      return
    }
    try {
      models.check()
    } catch (e) {
      error.value = String(e)
      return
    }
    const { text, links } = parts.value
    if (text.length > 12000 || sensitive(text) || /https?:\/\//i.test(text)) {
      error.value = '请精简至 12000 字内并移除隐私、密钥或无效网址'
      return
    }
    if (links.length > 3) {
      error.value = '每次最多读取 3 个公开链接'
      return
    }
    if (attached.value && !review.value) {
      error.value = '请检查附件与内容后再发送'
      return
    }
    if (images.value.length && profile.vision === 'no') {
      error.value = '当前模型仅支持文字，请切换到视觉模型'
      return
    }
    if (links.length && skip.value && !images.value.length && !text) {
      error.value = '请补充商品文字或截图'
      return
    }
    let domains: string[]
    try {
      domains = links.map((l) => new URL(safeLink(l)).hostname)
    } catch (e) {
      error.value = String(e)
      return
    }
    const structured =
      attached.value ||
      hasIntent(text) ||
      !!previousSheet(active.value?.messages || []) ||
      task.value === 'purchase'
    const display = text || (images.value.length ? '图片附件' : '链接附件')
    if (!active.value) {
      if (threads.value.length >= 30) {
        error.value = '本机已保存 30 个对话，请先删除不需要的记录'
        return
      }
      current.value = crypto.randomUUID()
      threads.value.unshift({
        id: current.value,
        title: display.slice(0, 28),
        messages: [],
      })
    }
    const t = active.value!
    if (t.messages.length >= 60) {
      error.value = '此对话已满，请新建对话'
      return
    }
    const id = crypto.randomUUID()
    request.value = id
    error.value = ''
    const pending = input.value,
      photos = images.value
    const bypass = skip.value
    const history = t.messages.slice()
    stage.value = links.length && !bypass ? '正在读取公开网页…' : structured ? '正在分析…' : '正在生成…'
    t.messages.push({
      role: 'user',
      content: display,
      photos: photos.length,
      domains,
    })
    const messages = t.messages
      .filter((m) => !m.incomplete)
      .slice(-11)
      .map(({ role, content }) => ({ role, content }))
    t.messages.push({
      role: 'assistant',
      content: '',
      incomplete: true,
      model: label(profile),
    })
    const reply = t.messages.at(-1)!
    input.value = ''
    images.value = []
    review.value = skip.value = false
    draft.delete(t.id)
    if (!history.length) draft.delete('')
    const channel = new Channel<string>()
    channel.onmessage = (s) => {
      if (request.value === id) reply.content += s
    }
    try {
      if (structured) {
        const result = await analyse(
          id,
          profile.slot,
          text,
          photos,
          links,
          bypass,
          history,
          () => request.value === id,
        )
        models.record(profile, result.response.usage)
        if (request.value !== id) throw Error('已停止')
        Object.assign(reply, result.parse())
      } else {
        const usage = await invoke<Usage | null>('chat', {
          id,
          channel,
          messages,
          slot: profile.slot,
        })
        models.record(profile, usage)
      }
      reply.incomplete = false
    } catch (e) {
      error.value = e instanceof SyntaxError ? '模型输出格式不正确，请重试或切换模型' : String(e)
      if (!reply.content) {
        t.messages.splice(-2)
        if (!store.settings.demo) {
          input.value = pending
          images.value = photos
          skip.value = bypass
        }
        review.value = false
      }
    } finally {
      request.value = ''
      stage.value = ''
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
      images.value = []
      review.value = false
      draft.clear()
      stop()
    },
  )
  return {
    images,
    attach,
    processing,
    parts,
    attached,
    review,
    skip,
    mode,
    canSend,
    removeLink,
    stage,
    persist,
    writing,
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
