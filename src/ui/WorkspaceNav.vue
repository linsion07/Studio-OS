<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  Boxes,
  Search,
  Settings2,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  MoreHorizontal,
  ChevronsUpDown,
} from 'lucide-vue-next'
import { modules, pages, type Command } from '../design/navigation'
import { useWorkspace } from '../store'
import { sharedRoleLabels } from '../shared'
import TreeGroup from './TreeGroup.vue'
import CommandMenu from './CommandMenu.vue'

const props = defineProps<{
  expanded: boolean
  compact: boolean
  groups: { label: string; rows: Command[] }[]
}>()
const emit = defineEmits<{ toggle: []; search: []; dismiss: [] }>()
const store = useWorkspace(),
  route = useRoute(),
  router = useRouter()
const current = computed(() =>
  route.name === 'material' ? 'materials' : route.name === 'preview' ? 'settings' : route.name,
)
const page = computed(() => pages.find((item) => item.name === current.value))
const physical = computed(() => store.assets.filter((x) => x.kind === 'physical').length)
const index = computed(() => modules.findIndex((item) => item.name === current.value))
const menu = ref<InstanceType<typeof CommandMenu>>()
const scroll = ref<HTMLElement>()
const user = computed(() => store.session?.user)
const username = computed(() =>
  store.settings.demo ? '演示工作区' : user.value?.displayName || store.settings.applicant || '本地工作区',
)
const identity = computed(() =>
  store.settings.demo ? '演示模式' : user.value ? sharedRoleLabels[user.value.role] : '本机 SQLite',
)
const count = (name: string) =>
  name === 'messages' ? store.unreadCount : name === 'assets' ? store.assets.length : undefined
const clamp = (n: number) => Math.min(280, Math.max(220, n))
const width = ref(clamp(Number(localStorage.getItem('studio.nav.width')) || 240))
const resizing = ref(false)
function resize(n: number) {
  width.value = clamp(n)
  if (!resizing.value) localStorage.setItem('studio.nav.width', String(width.value))
}
function start(e: PointerEvent) {
  if (e.button !== 0) return
  const handle = e.currentTarget as HTMLElement
  handle.setPointerCapture(e.pointerId)
  resizing.value = true
}
function end() {
  resizing.value = false
  resize(width.value)
}
function move(e: PointerEvent) {
  if (resizing.value) resize(e.clientX - 56)
}
const actions = computed<Command[]>(() => [
  { label: '搜索工作区', icon: Search, run: () => emit('search') },
  {
    label: props.expanded ? '收起目录' : '展开目录',
    icon: props.expanded ? PanelLeftClose : PanelLeftOpen,
    run: () => emit('toggle'),
  },
  { label: '恢复默认宽度', icon: RotateCcw, disabled: width.value === 240, run: () => resize(240) },
  { label: '系统设置', icon: Settings2, run: () => router.push({ name: 'settings' }) },
])
watch(current, () => scroll.value?.scrollTo(0, 0))
</script>
<template>
  <aside
    class="desktop-nav"
    :style="{ '--directory': width + 'px' }"
    :class="{ resizing, expanded, compact }"
    aria-label="工作区导航"
    @contextmenu.prevent="menu?.show($event)"
  >
    <nav class="module-rail" aria-label="主导航">
      <RouterLink class="studio-mark" to="/" aria-label="Studio OS 首页" title="Studio OS 首页"
        ><Boxes :size="21"
      /></RouterLink>
      <div class="rail-stack">
        <i
          v-if="index >= 0"
          class="rail-cursor"
          :style="{ transform: 'translateY(' + index * 44 + 'px)' }"
        ></i>
        <RouterLink
          v-for="(item, i) in modules"
          :key="item.name"
          class="rail-link"
          :aria-label="item.title"
          :data-hint="item.title + '  ·  Alt+' + (i + 1)"
          :class="{ chosen: index === i }"
          :to="{ name: item.name }"
          @click="emit('dismiss')"
        >
          <component :is="item.icon" />
          <i v-if="item.name === 'messages' && store.unreadCount" class="unread-dot"></i>
        </RouterLink>
      </div>
      <button
        v-if="!expanded"
        class="rail-link"
        aria-label="搜索工作区"
        data-hint="搜索工作区 · Ctrl K"
        @click="emit('search')"
      >
        <Search />
      </button>
      <div class="rail-end">
        <button class="rail-link" aria-label="侧栏选项" data-hint="侧栏选项" @click="menu?.show($event)">
          <MoreHorizontal />
        </button>
        <RouterLink
          class="rail-link"
          aria-label="系统设置"
          data-hint="系统设置"
          :class="{ chosen: current === 'settings' }"
          to="/settings"
          @click="emit('dismiss')"
          ><Settings2
        /></RouterLink>
        <RouterLink to="/settings" class="user-dot" :title="username" :aria-label="username + '，打开设置'">{{
          (store.settings.demo ? 'S' : user?.displayName || store.settings.applicant || store.settings.studio)
            .slice(0, 1)
            .toUpperCase()
        }}</RouterLink>
      </div>
    </nav>
    <button
      v-if="compact && expanded"
      class="nav-dismiss"
      tabindex="-1"
      aria-label="收起目录"
      @click="emit('dismiss')"
    ></button>
    <div class="directory-frame" id="directory" :inert="!expanded">
      <div class="directory">
        <header>
          <strong class="ellip" :title="store.settings.studio">{{ store.settings.studio }}</strong>
          <RouterLink
            v-if="!store.settings.demo"
            class="icon-button quick-create"
            :to="{ name: 'materials', query: { create: '1' } }"
            aria-label="新建采购话题"
            title="新建采购话题"
            ><Plus
          /></RouterLink>
          <button v-if="compact" class="icon-button" aria-label="关闭目录" @click="emit('dismiss')">
            <PanelLeftClose />
          </button>
        </header>
        <button class="search-trigger" @click="emit('search')">
          <Search /><span>搜索工作区</span><kbd>Ctrl K</kbd>
        </button>
        <div class="directory-body" ref="scroll">
          <nav v-if="current === 'overview'" class="work-links" aria-label="工作空间">
            <i
              v-if="index >= 0"
              class="dir-cursor"
              :style="{ transform: 'translateY(' + index * 40 + 'px)' }"
            ></i>
            <RouterLink
              v-for="(item, i) in modules"
              :key="item.name"
              :to="{ name: item.name }"
              class="dir-row"
              :class="{ selected: index === i }"
              @click="emit('dismiss')"
            >
              <component :is="item.icon" /><span>{{ item.title }}</span>
              <small v-if="count(item.name) != null">{{ count(item.name) }}</small>
            </RouterLink>
          </nav>
          <RouterLink
            v-else-if="page && route.name!=='settings'"
            class="dir-row settings-link selected"
            :to="{ name: page.name }"
            @click="emit('dismiss')"
          >
            <component :is="page.icon" />{{ page.title }}<small>{{ count(page.name) }}</small>
          </RouterLink>
          <div :key="String(route.name)" class="module-tree">
            <TreeGroup v-for="group in groups" :key="group.label" v-bind="group" @choose="emit('dismiss')" />
          </div>
        </div>
        <div
          class="side-summary"
          v-if="(current === 'overview' || current === 'assets') && store.assets.length"
        >
          <div class="row">
            <b class="grow">资产构成</b><span class="tabular">{{ store.assets.length }} 项</span>
          </div>
          <div class="split-bar">
            <i v-if="physical" :style="{ flex: physical }"></i
            ><i
              class="digital"
              v-if="physical < store.assets.length"
              :style="{ flex: store.assets.length - physical }"
            ></i>
          </div>
          <div class="row">
            <span class="grow">实体 {{ physical }}</span
            ><span>数字 {{ store.assets.length - physical }}</span>
          </div>
        </div>
        <RouterLink class="user-label" to="/settings" @click="emit('dismiss')">
          <span class="detail-label grow"
            ><b class="ellip">{{ username }}</b
            ><small class="ellip">{{ identity }}</small></span
          ><ChevronsUpDown :size="16" />
        </RouterLink>
      </div>
      <div
        class="divider"
        tabindex="0"
        role="separator"
        aria-label="调整目录宽度"
        aria-orientation="vertical"
        :aria-valuenow="width"
        aria-valuemin="220"
        aria-valuemax="280"
        @pointerdown.prevent="start"
        @pointermove="move"
        @lostpointercapture="end"
        @dblclick="resize(240)"
        @keydown.left.prevent="resize(width - 4)"
        @keydown.right.prevent="resize(width + 4)"
        @keydown.home.prevent="resize(220)"
        @keydown.end.prevent="resize(280)"
      ></div>
    </div>
    <CommandMenu ref="menu" :items="actions" />
  </aside>
</template>
