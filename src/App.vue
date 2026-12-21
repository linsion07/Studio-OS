<script setup lang="ts">
import { Sparkles } from 'lucide-vue-next'
import { useMonitor } from './modules/github/monitor'
import { useAssistant } from './modules/ai/assistant'
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import {
  Bell,
  ChevronRight,
  Command,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
} from 'lucide-vue-next'
import Dialog from './ui/Dialog.vue'
import { useWorkspace } from './store'
import { noticeKindLabels } from './types'
import WorkspaceNav from './ui/WorkspaceNav.vue'
import { modules, pages, provideDirectory } from './design/navigation'
import { changeAppearance, useCompactLayout } from './design/motion'
import { useProposalRepository } from './modules/proposals/repository'

const store = useWorkspace()
const monitor = useMonitor(),
  ai = useAssistant()
const StudioAI = defineAsyncComponent(() => import('./modules/ai/StudioAI.vue'))
const ImportGoods = defineAsyncComponent(() => import('./modules/proposals/ImportGoods.vue'))
function assistant() {
  if (route.name === 'ai') {
    document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
    return
  }
  ai.drawer = !ai.drawer
  overlay.value = false
}

const route = useRoute()
const router = useRouter()
watch(
  () => route.fullPath,
  () => (ai.drawer = false),
)
const groups = provideDirectory()
const compact = useCompactLayout()
const pinned = ref(localStorage.getItem('studio.nav.expanded') !== 'false')
const overlay = ref(false)
const sidebar = computed(() => (compact.value ? overlay.value : pinned.value))
function toggle() {
  if (compact.value) overlay.value = !overlay.value
  else {
    pinned.value = !pinned.value
    localStorage.setItem('studio.nav.expanded', String(pinned.value))
  }
}
watch([compact, () => route.fullPath], () => (overlay.value = false))
const searchOpen = ref(false)
const noticeOpen = ref(false)
const query = ref('')
const media = matchMedia('(prefers-color-scheme: dark)')
const dark = ref(media.matches)
const theme = computed(() =>
  store.settings.theme === 'system' ? (dark.value ? 'dark' : 'light') : store.settings.theme,
)

const repo = useProposalRepository()
const hits = ref<{ title: string; id: string }[]>([])
const searchStatus = ref('')
watch(
  [query, searchOpen, () => store.settings.demo, () => store.session?.token],
  ([term, open, demo], _, cleanup) => {
    hits.value = []
    searchStatus.value = ''
    if (!open || demo || !term.trim()) return
    let cancelled = false
    searchStatus.value = '正在搜索采购话题…'
    const timer = setTimeout(async () => {
      try {
        const result = await repo.value.list(term.trim(), 'all', 1, 6)
        if (!cancelled) {
          hits.value = result.items
          searchStatus.value = ''
        }
      } catch {
        if (!cancelled) searchStatus.value = '采购话题暂时无法读取，仍可搜索模块和资产'
      }
    }, 180)
    cleanup(() => {
      cancelled = true
      clearTimeout(timer)
    })
  },
)
const current = computed(() => {
  if (route.name === 'material') return { title: '采购话题详情' }
  return pages.find((page) => page.name === route.name) ?? { title: '工作空间' }
})

const matches = computed(() => {
  const word = query.value.trim().toLowerCase()
  const items: { title: string; type: string; name: string; id: string; query?: Record<string, string> }[] = [
    ...pages.map((page) => ({ title: page.title, type: '模块', name: page.name, id: '' })),
    ...store.assets.map((asset) => ({
      title: asset.name || '未命名资产',
      type: '资产',
      name: 'assets',
      id: asset.id,
    })),
    ...(store.settings.demo ? store.demoTopics : []).map((topic) => ({
      title: topic.title,
      type: '采购话题 · 示例',
      name: 'materials',
      id: topic.id,
      query: { filter: 'all' },
    })),
    ...hits.value.map((item) => ({ title: item.title, id: item.id, name: 'materials', type: '采购话题' })),
  ]
  return items
    .filter((item) => item.type === '采购话题' || item.title.toLowerCase().includes(word))
    .sort((a, b) => Number(b.type === '采购话题') - Number(a.type === '采购话题'))
    .slice(0, 16)
})

watch(
  [theme, () => store.settings.appearance],
  ([theme, appearance], old) => {
    changeAppearance({ theme, appearance }, !!old.length && store.ready)
  },
  { immediate: true },
)
watch(
  () => store.settings.motion,
  (value) => (document.documentElement.dataset.motion = String(value)),
  { immediate: true },
)
function syncTheme() {
  dark.value = media.matches
}
function showSearch() {
  overlay.value = false
  query.value = ''
  searchOpen.value = true
}
async function changeSettings(patch: Parameters<typeof store.changeSettings>[0]) {
  try {
    await store.changeSettings(patch)
  } catch (error) {
    store.message(String(error))
  }
}
async function choose(item: (typeof matches.value)[number]) {
  searchOpen.value = false
  if (item.name === 'materials' && item.id && !store.settings.demo) {
    await router.push({ name: 'material', params: { id: item.id } })
    return
  }
  if (item.name === 'materials' && !item.id) {
    await router.push({ name: 'materials' })
    return
  }
  await router.push({
    name: item.name,
    query: item.id ? (item.query ?? { open: item.id }) : undefined,
  })
}
async function openNotice(notice: (typeof store.notices)[number]) {
  try {
    if (!notice.read) await store.markNoticeRead(notice.id)
  } catch (error) {
    store.message(String(error))
  }
  noticeOpen.value = false
  if (notice.kind === 'github') await router.push('/github')
  if (notice.proposalId) {
    if (store.settings.demo) {
      await router.push({ name: 'materials' })
      return
    }
    await router.push({ name: 'material', params: { id: notice.proposalId } })
  }
}
async function markAll() {
  try {
    await store.markAllNoticesRead()
  } catch (error) {
    store.message(String(error))
  }
}
function shortcuts(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open], :popover-open'))
    return
  if (event.key === 'Escape') {
    overlay.value = false
    ai.drawer = false
  }
  if (event.ctrlKey && !event.repeat && event.key.toLowerCase() === 'j') {
    event.preventDefault()
    assistant()
  }
  if (event.ctrlKey && event.shiftKey && !event.repeat && event.key.toLowerCase() === 'v') {
    if (route.name === 'material' || (event.target instanceof Element && event.target.closest('.studio-chat'))) return
    event.preventDefault()
    ai.openImport(route.name === 'assets' ? 'asset' : 'draft', true)
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b' && !event.repeat) {
    event.preventDefault()
    toggle()
  }
  if (event.altKey && !event.ctrlKey && /^[1-6]$/.test(event.key)) {
    event.preventDefault()
    void router.push({ name: modules[Number(event.key) - 1].name })
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    if (!document.querySelector('dialog[open]')) showSearch()
  }
}
const noticeTime = (at: number) =>
  at
    ? new Intl.DateTimeFormat('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(at)
    : ''
let noticeTimer = 0
watch(
  () => store.session?.token,
  (token) => {
    if (token) void store.loadRemoteNotices()
  },
)
onMounted(() => {
  void store.load().then(() => {
    if (!store.startupError) {
      void ai.start()
      void monitor.start()
    }
  })
  media.addEventListener('change', syncTheme)
  window.addEventListener('keydown', shortcuts)
  noticeTimer = window.setInterval(() => {
    if (store.session) void store.loadRemoteNotices()
  }, 60_000)
})
onBeforeUnmount(() => {
  monitor.stop()
  ai.stop()
  media.removeEventListener('change', syncTheme)
  window.removeEventListener('keydown', shortcuts)
  window.clearInterval(noticeTimer)
})
</script>

<template>
  <div class="shell">
    <WorkspaceNav
      :expanded="sidebar"
      :groups="groups"
      :compact="compact"
      @toggle="toggle"
      @search="showSearch"
      @dismiss="overlay = false"
    />
    <div class="workspace" :inert="compact && sidebar">
      <header class="toolbar">
        <button
          class="icon-button"
          :title="(sidebar ? '折叠侧栏' : '展开侧栏') + ' · Ctrl B'"
          :aria-label="sidebar ? '折叠侧栏' : '展开侧栏'"
          :aria-expanded="sidebar"
          aria-controls="directory"
          @click="toggle"
        >
          <PanelLeftClose v-if="sidebar" /><PanelLeftOpen v-else />
        </button>
        <nav class="crumb" aria-label="面包屑">
          <RouterLink :to="{ name: 'overview' }">工作空间</RouterLink>
          <ChevronRight /><strong>{{ current.title }}</strong>
        </nav>
        <div class="toolbar-actions">
          <button
            v-if="route.name !== 'ai'"
            class="text-button"
            aria-label="Studio AI 助手"
            title="Studio AI · Ctrl J"
            @click="assistant"
          >
            <Sparkles />Studio AI
          </button>
          <button v-if="!sidebar" class="search-trigger" aria-label="搜索工作区" @click="showSearch">
            <Search /><span>搜索工作区</span><kbd>Ctrl K</kbd>
          </button>
          <button
            class="icon-button"
            title="切换主题"
            aria-label="切换主题"
            @click="changeSettings({ theme: theme === 'dark' ? 'light' : 'dark' })"
          >
            <Sun v-if="theme === 'dark'" /><Moon v-else />
          </button>
          <button
            class="icon-button notice-button"
            :title="store.unreadCount ? `通知（${store.unreadCount} 条未读）` : '通知'"
            aria-label="通知"
            @click="noticeOpen = true"
          >
            <Bell />
            <span v-if="store.unreadCount" class="notice-count">{{
              store.unreadCount > 99 ? '99+' : store.unreadCount
            }}</span>
          </button>
        </div>
      </header>
      <div v-if="store.settings.demo" class="demo-banner">
        <span><i></i><b>演示模式</b> · 示例资产与示例话题，仅供界面预览</span>
        <button class="text-button" @click="changeSettings({ demo: false })">
          返回本地工作区 <ChevronRight />
        </button>
      </div>
      <main v-if="store.ready" id="main" class="main" tabindex="-1">
        <div v-if="store.startupError" role="alert" class="panel callout">
          <b>无法打开工作区</b><span>{{ store.startupError }}</span>
          <button class="button" @click="store.load">重试</button>
        </div>
        <RouterView v-else v-slot="{ Component }">
          <Transition name="screen">
            <component :is="Component" :key="route.name==='settings'?'settings':route.fullPath" />
          </Transition>
        </RouterView>
      </main>
      <div v-else class="main" role="status">正在打开工作区…</div>
    </div>
    <Transition name="assistant">
      <aside v-if="ai.drawer && route.name !== 'ai'" class="assistant-drawer" aria-label="Studio AI 助手">
        <StudioAI compact />
      </aside>
    </Transition>
    <ImportGoods
      v-if="ai.importTarget"
      :target="ai.importTarget"
      :initial="ai.initial"
      :pictures="ai.pictures"
      :clipboard="ai.clipboard"
      @close="ai.importTarget = undefined"
    />
    <Dialog v-if="searchOpen" title="全局搜索" @close="searchOpen = false">
      <div class="dialog-body search-dialog">
        <label class="search-input">
          <Search />
          <input
            v-model="query"
            autofocus
            aria-label="搜索工作区"
            placeholder="输入模块、资产名称或采购话题"
            @keydown.enter="matches[0] && choose(matches[0])"
          />
        </label>
        <button
          v-for="item in matches"
          :key="item.name + item.id"
          class="search-result"
          @click="choose(item)"
        >
          <Command /><span>{{ item.title }}</span
          ><small>{{ item.type }}</small
          ><ChevronRight />
        </button>
        <p v-if="searchStatus" role="status" class="muted">{{ searchStatus }}</p>
        <p v-else-if="!matches.length" class="muted">没有找到匹配的记录。</p>
      </div>
    </Dialog>
    <Dialog v-if="noticeOpen" title="消息通知" @close="noticeOpen = false">
      <div class="dialog-body notice-dialog">
        <div class="row">
          <span class="small grow">{{ store.session ? '共享服务通知与本机通知' : '本机工作区通知' }}</span>
          <button
            v-if="store.session"
            class="text-button"
            :disabled="store.remoteLoading"
            @click="store.loadRemoteNotices()"
          >
            刷新
          </button>
          <button class="text-button" :disabled="!store.unreadCount" @click="markAll">全部已读</button>
        </div>
        <p v-if="!store.notices.length" class="muted">暂无通知。</p>
        <button
          v-for="notice in store.notices.slice(0, 12)"
          :key="notice.id"
          class="notice-row"
          :class="{ unread: !notice.read }"
          @click="openNotice(notice)"
        >
          <span class="tag" :class="{ accent: !notice.read }">{{
            noticeKindLabels[notice.kind] ?? notice.kind
          }}</span>
          <span class="detail-label grow">
            <b class="ellip">{{ notice.name }}</b>
            <small class="ellip">{{ notice.body || notice.date }}</small>
          </span>
          <small>{{ noticeTime(notice.at) }}</small>
        </button>
        <RouterLink class="text-button" :to="{ name: 'messages' }" @click="noticeOpen = false">
          前往消息中心 <ChevronRight />
        </RouterLink>
      </div>
    </Dialog>
    <Transition name="page">
      <div v-if="store.toast" class="toast" role="status">{{ store.toast }}</div>
    </Transition>
  </div>
</template>
