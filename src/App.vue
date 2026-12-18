<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import {
  Archive,
  Bell,
  Boxes,
  ChevronRight,
  ClipboardList,
  Command,
  GitBranch,
  LayoutDashboard,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings2,
  Sun,
} from 'lucide-vue-next'
import Dialog from './ui/Dialog.vue'
import { useWorkspace } from './store'
import { noticeKindLabels } from './types'
import { sharedRoleLabels } from './shared'

const store = useWorkspace()
const route = useRoute()
const router = useRouter()
const sidebar = ref(true)
const searchOpen = ref(false)
const noticeOpen = ref(false)
const query = ref('')
const media = matchMedia('(prefers-color-scheme: dark)')
const dark = ref(media.matches)
const theme = computed(() =>
  store.settings.theme === 'system' ? (dark.value ? 'dark' : 'light') : store.settings.theme,
)

const sections = [
  {
    title: '工作空间',
    items: [
      { name: 'overview', title: '综合工作台', icon: LayoutDashboard },
      { name: 'materials', title: '物料申报', icon: ClipboardList },
      { name: 'assets', title: '资产管理', icon: Archive },
      { name: 'messages', title: '消息中心', icon: MessageSquare },
    ],
  },
  {
    title: '开发与集成',
    items: [{ name: 'github', title: 'GitHub 开发中心', icon: GitBranch }],
  },
]
const pages = [...sections.flatMap((section) => section.items), { name: 'settings', title: '系统设置', icon: Settings2 }]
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
    ...store.demoTopics.map((topic) => ({
      title: topic.title,
      type: '采购话题 · 示例',
      name: 'materials',
      id: topic.id,
      query: { filter: 'all' },
    })),
    ...(store.settings.demo ? [] : []),
  ]
  return items.filter((item) => item.title.toLowerCase().includes(word)).slice(0, 12)
})

watch(theme, (value) => (document.documentElement.dataset.theme = value), { immediate: true })
watch(
  () => store.settings.motion,
  (value) => (document.documentElement.dataset.motion = String(value)),
  { immediate: true },
)
function syncTheme() {
  dark.value = media.matches
}
function showSearch() {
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
  if (item.name === 'materials' && !item.id) {
    await router.push({ name: 'materials' })
    return
  }
  await router.push({
    name: item.name,
    query: item.id ? item.query ?? { open: item.id } : undefined,
  })
}
async function openNotice(notice: (typeof store.notices)[number]) {
  try {
    if (!notice.read) await store.markNoticeRead(notice.id)
  } catch (error) {
    store.message(String(error))
  }
  noticeOpen.value = false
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
const roleText = computed(() => {
  const user = store.session?.user
  if (!user) return '本地工作区'
  return `${user.displayName} · ${sharedRoleLabels[user.role] ?? user.role}`
})
let noticeTimer = 0
watch(
  () => store.session?.token,
  (token) => {
    if (token) void store.loadRemoteNotices()
  },
)
onMounted(() => {
  void store.load()
  media.addEventListener('change', syncTheme)
  window.addEventListener('keydown', shortcuts)
  noticeTimer = window.setInterval(() => {
    if (store.session) void store.loadRemoteNotices()
  }, 60_000)
})
onBeforeUnmount(() => {
  media.removeEventListener('change', syncTheme)
  window.removeEventListener('keydown', shortcuts)
  window.clearInterval(noticeTimer)
})
</script>

<template>
  <div class="shell" :class="{ collapsed: !sidebar }">
    <aside class="sidebar" aria-label="主导航">
      <RouterLink class="brand" :to="{ name: 'overview' }" aria-label="Studio OS 首页">
        <span class="brand-mark"><Boxes :size="21" :stroke-width="1.8" /></span>
        <span class="brand-name"><b>{{ store.settings.studio }}</b><small>工作室协作空间</small></span>
      </RouterLink>
      <div class="side-content">
        <RouterLink class="button primary side-create" :to="{ name: 'materials', query: { create: '1' } }" title="新建采购话题">
          <ClipboardList /><span>新建采购话题</span>
        </RouterLink>
        <nav v-for="section in sections" :key="section.title" class="nav-section" :aria-label="section.title">
          <div class="nav-label">{{ section.title }}</div>
          <RouterLink
            v-for="item in section.items"
            :key="item.name"
            :to="{ name: item.name }"
            class="nav-link"
            :class="{ 'router-link-exact-active': item.name === 'materials' && route.name === 'material' }"
            :title="item.title"
            :aria-label="item.title"
          >
            <component :is="item.icon" /><span>{{ item.title }}</span>
            <span v-if="item.name === 'messages' && store.unreadCount" class="nav-count">{{ store.unreadCount }}</span>
          </RouterLink>
        </nav>
      </div>
      <div class="side-bottom">
        <RouterLink :to="{ name: 'settings' }" class="nav-link" title="系统设置" aria-label="系统设置">
          <Settings2 /><span>系统设置</span>
        </RouterLink>
        <RouterLink :to="{ name: 'settings' }" class="workspace-identity" title="共享服务与账号设置">
          <span class="avatar">{{ (store.session?.user.displayName || 'S').slice(0, 1) }}</span>
          <span>
            <b class="ellip">{{ roleText }}</b>
            <small>
              {{ store.settings.demo ? '演示模式 · v0.5.0' : store.session ? '共享协作 · v0.5.0' : '本机 SQLite · v0.5.0' }}
            </small>
          </span>
        </RouterLink>
      </div>
    </aside>
    <div class="workspace">
      <header class="toolbar">
        <button
          class="icon-button"
          :title="sidebar ? '折叠侧栏' : '展开侧栏'"
          :aria-label="sidebar ? '折叠侧栏' : '展开侧栏'"
          @click="sidebar = !sidebar"
        >
          <PanelLeftClose v-if="sidebar" /><PanelLeftOpen v-else />
        </button>
        <nav class="crumb" aria-label="面包屑">
          <RouterLink :to="{ name: 'overview' }">工作空间</RouterLink>
          <ChevronRight /><strong>{{ current.title }}</strong>
        </nav>
        <div class="toolbar-actions">
          <button class="search-trigger" @click="showSearch">
            <Search /><span>搜索模块、资产或话题</span><kbd>Ctrl K</kbd>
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
            <span v-if="store.unreadCount" class="notice-count">{{ store.unreadCount > 99 ? '99+' : store.unreadCount }}</span>
          </button>
        </div>
      </header>
      <div v-if="store.settings.demo" class="demo-banner">
        <span><i></i><b>演示模式</b> · 示例资产与示例话题，仅供界面预览</span>
        <button class="text-button" @click="changeSettings({ demo: false })">返回本地工作区 <ChevronRight /></button>
      </div>
      <main v-if="store.ready" id="main" class="main" tabindex="-1">
        <div v-if="store.startupError" role="alert" class="panel callout">
          <b>无法打开工作区</b><span>{{ store.startupError }}</span>
          <button class="button" @click="store.load">重试</button>
        </div>
        <RouterView v-else v-slot="{ Component }">
          <Transition name="page" mode="out-in">
            <component :is="Component" :key="route.fullPath" />
          </Transition>
        </RouterView>
      </main>
      <div v-else class="main" role="status">正在打开工作区…</div>
    </div>
    <Dialog v-if="searchOpen" title="全局搜索" @close="searchOpen = false">
      <div class="dialog-body search-dialog">
        <label class="search-input">
          <Search />
          <input
            v-model="query"
            autofocus
            aria-label="搜索工作区"
            placeholder="输入模块、资产名称或示例话题"
            @keydown.enter="matches[0] && choose(matches[0])"
          />
        </label>
        <button v-for="item in matches" :key="item.name + item.id" class="search-result" @click="choose(item)">
          <Command /><span>{{ item.title }}</span><small>{{ item.type }}</small><ChevronRight />
        </button>
        <p v-if="!matches.length" class="muted">没有找到匹配的记录。</p>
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
          <span class="tag" :class="{ accent: !notice.read }">{{ noticeKindLabels[notice.kind] ?? notice.kind }}</span>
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
