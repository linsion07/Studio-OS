<script setup lang="ts">
import { useDirectory } from '../../design/navigation'
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronRight, Cloud, FilePenLine, Laptop, Plus, RefreshCw, Search, Star } from 'lucide-vue-next'
import { useWorkspace } from '../../store'

import Dialog from '../../ui/Dialog.vue'
import Empty from '../../ui/Empty.vue'
import Pager from '../../ui/Pager.vue'
import { useProposalRepository } from './repository'
import {
  money,
  moment,
  roleLabels,
  statusLabels,
  type Change,
  normalizeContent,
  type Summary,
  type TopicFilter,
} from './api'
import './proposals.css'

import {useAssistant} from '../ai/assistant'
import {ScanLine} from 'lucide-vue-next'
const assistant=useAssistant()
const store = useWorkspace()
const repo = useProposalRepository()
const route = useRoute()
const router = useRouter()
const remote = computed(() => Boolean(store.session))
const demo = computed(() => store.settings.demo)
const scope = store.session ? store.session.baseUrl + store.session.user.id : 'local'
const keyList = 'materials:' + scope
const saved = JSON.parse(sessionStorage.getItem(keyList) || '{}')
const query = ref<string>(saved.q || '')
const filter = ref<TopicFilter>(saved.f || 'all')
const page = ref(saved.p || 1)
const total = ref(0)
const rows = ref<Summary[]>([])
const loading = ref(false)
const error = ref('')
let request = 0
let timer = 0

const tabs: { key: TopicFilter; label: string }[] = [
  { key: 'all', label: '全部话题' },
  { key: 'favorite', label: '收藏' },
  { key: 'review', label: '已定稿' },
  { key: 'archived', label: '已归档' },
]

const demoRows = computed(() => {
  const word = query.value.trim().toLowerCase()
  return store.demoTopics.filter((item) => {
    if (filter.value === 'favorite' && !item.favorite) return false
    if (filter.value === 'archived' && item.status !== 'archived') return false
    if (filter.value === 'review' && !['submitted', 'teacherApproved'].includes(item.status))
      return false
    if (!word) return true
    return [
      item.title,
      item.author,
      item.teacher,
      item.partner,
      item.applicationNo,
      item.category,
      item.tags.join(' '),
    ]
      .join(' ')
      .toLowerCase()
      .includes(word)
  })
})

async function load() {
  const key = ++request
  if (demo.value) {
    rows.value = []
    total.value = 0
    loading.value = false
    error.value = ''
    return
  }
  loading.value = true
  error.value = ''
  try {
    const result = await repo.value.list(query.value, filter.value, page.value, 15)
    if (key !== request) return
    rows.value = result.items
    total.value = result.total
    if (saved.y) {
      const y = saved.y
      saved.y = 0
      requestAnimationFrame(() => document.getElementById('main')?.scrollTo(0, y))
    }
  } catch (cause) {
    if (key === request) {
      rows.value = []
      total.value = 0
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  } finally {
    if (key === request) loading.value = false
  }
}

function applyRoute() {
  if (typeof route.query.open === 'string' && !demo.value) {
    void router.replace({ name: 'material', params: { id: route.query.open } })
    return
  }
  const wanted = typeof route.query.filter === 'string' ? route.query.filter : ''
  if (['all', 'favorite', 'review', 'archived'].includes(wanted)) filter.value = wanted as TopicFilter
  if (route.query.create === '1') openCreate()
}

watch(
  [filter, page, demo, () => store.session?.token],
  () => {
    if (demo.value) loading.value = false
    void load()
  },
  { immediate: true },
)
watch(query, () => {
  ++request
  saved.y = 0
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    if (page.value !== 1) page.value = 1
    else void load()
  }, 220)
})
watch(() => route.query.filter, applyRoute)
watch(
  () => route.query.create,
  (value) => {
    if (value === '1') openCreate()
  },
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  ++request
  sessionStorage.setItem(
    keyList,
    JSON.stringify({
      q: query.value,
      p: page.value,
      f: filter.value,
      y: document.getElementById('main')?.scrollTop || 0,
    }),
  )
})

function chooseFilter(next: TopicFilter) {
  if (filter.value === next) {
    page.value = 1
    void load()
    return
  }
  filter.value = next
  page.value = 1
  saved.y = 0
}

function openTopic(item: Summary) {
  if (demo.value) {
    store.message('演示话题仅用于界面预览，退出演示后可创建真实采购话题')
    return
  }
  void router.push({ name: 'material', params: { id: item.id } })
}

// Create dialog
const createOpen = ref(false)
const createBusy = ref(false)
const createError = ref('')
const form = reactive({ title: localStorage.getItem('idea:' + scope) || '' })
watch(
  () => form.title,
  (v) => localStorage.setItem('idea:' + scope, v),
)
function openCreate() {
  createOpen.value = true
  createError.value = ''
}
function closeCreate() {
  createOpen.value = false
  if (route.query.create) router.replace({ name: 'materials' })
}
async function createTopic() {
  if (createBusy.value || !form.title.trim()) return
  const author = store.session?.user.displayName || store.settings.applicant || '本机用户'
  const change: Change = {
    type: 'create',
    author,
    teacher: '',
    content: normalizeContent({ title: form.title.trim() }),
  }
  const id = 't-' + crypto.randomUUID()
  createBusy.value = true
  try {
    await repo.value.change(id, 0, 'initiator', change)
    createBusy.value = false
    createOpen.value = false
    form.title = ''
    localStorage.removeItem('idea:' + scope)
    await router.push({ name: 'material', params: { id } })
  } catch (cause) {
    createError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    createBusy.value = false
  }
}

applyRoute()
useDirectory(()=>[
  {label:'话题目录',rows:tabs.map(t=>({label:t.label,active:filter.value===t.key,run:()=>chooseFilter(t.key)}))},
  ...(!demo.value&&rows.value.length?[{label:'当前列表',rows:rows.value.slice(0,5).map(item=>({icon:FilePenLine,key:item.id,label:item.title,run:()=>openTopic(item)}))}]:[])
])
</script>

<template>
  <div class="page proposals">
    <header class="page-header">
      <div>
        <h1>物料申报</h1>
        <p>记录采购想法，选定材料后生成申请表。</p>
      </div>
      <div class="row wrap">
        <button class="icon-button" :disabled="loading" aria-label="刷新话题列表" @click="load">
          <RefreshCw />
        </button>
        <div class="row"><button class="button" :disabled="demo" @click="assistant.openImport('draft')"><ScanLine/>智能导入</button><button class="button primary" :disabled="demo" @click="openCreate"><Plus />新建采购话题</button></div>
      </div>
    </header>

    <section v-if="!demo" class="panel context-bar">
      <template v-if="remote && store.session">
        <span class="mini-icon"><Cloud /></span>
        <span class="detail-label grow">
          <b
            >{{ store.session.user.displayName }} ·
            {{ roleLabels[store.session.user.role === 'teacher' ? 'teacher' : 'initiator'] }}</b
          >
          <small class="ellip">共享协作服务 · {{ store.session.baseUrl }}</small>
        </span>
        <span class="tag good">真实多人协作</span>
        <span class="tag">@{{ store.session.user.username }}</span>
      </template>
      <template v-else>
        <span class="mini-icon"><Laptop /></span>
        <span class="detail-label grow">
          <b>本机演练模式（非多人协作）</b>
          <small>登录共享服务后可与同学协作。</small>
        </span>
        <span class="tag warn">仅本机</span>
      </template>
    </section>

    <section class="panel">
      <div class="panel-head wrap">
        <nav class="proposal-nav" role="tablist" aria-label="采购话题筛选">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            role="tab"
            :aria-selected="filter === tab.key"
            :aria-pressed="filter === tab.key"
            @click="chooseFilter(tab.key)"
          >
            <FilePenLine v-if="tab.key === 'all'" /><Star v-if="tab.key === 'favorite'" />{{ tab.label }}
          </button>
        </nav>
        <div class="row">
          <label class="search-input">
            <Search /><input
              v-model="query"
              placeholder="搜索标题、编号或成员"
              aria-label="搜索采购话题"
            />
          </label>
        </div>
      </div>
      <p v-if="error" class="error" role="alert" style="margin: 10px">{{ error }}</p>
      <template v-if="demo">
        <div v-if="demoRows.length" class="table-wrap">
          <table class="proposal-queue">
            <thead>
              <tr>
                <th>话题名称 / 编号</th>
                <th>状态</th>
                <th>成员</th>
                <th>分类 / 标签</th>
                <th>申请预算</th>
                <th>最近更新</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in demoRows" :key="item.id" @click="openTopic(item)">
                <td>
                  <b>{{ item.title }}</b>
                  <small class="queue-sub">{{ item.applicationNo }}</small>
                </td>
                <td>
                  <span class="tag" :class="item.status">{{ statusLabels[item.status] }}</span>
                </td>
                <td>
                  {{ item.author }}<small v-if="item.partner"> / {{ item.partner }}</small>
                </td>
                <td>
                  <span class="tag">{{ item.category || '未分类' }}</span>
                  <small v-if="item.tags.length" class="queue-sub">{{ item.tags.join(' · ') }}</small>
                </td>
                <td class="tabular">¥{{ money(item.budgetCents) }}</td>
                <td>
                  <small>{{ moment(item.updatedAt) }}</small>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <Empty v-else title="没有匹配的演示话题" detail="调整筛选条件或搜索关键词。" />
      </template>
      <template v-else>
        <div v-if="error" class="panel-body"></div>
        <div v-else-if="rows.length" class="table-wrap">
          <table class="proposal-queue">
            <thead>
              <tr>
                <th>话题名称 / 编号</th>
                <th>状态</th>
                <th>成员</th>
                <th>分类 / 标签</th>
                <th>申请预算</th>
                <th>最近更新</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in rows" :key="item.id" @click="openTopic(item)">
                <td>
                  <button class="record-action" @click.stop="openTopic(item)">
                    <Star v-if="item.favorite" :size="12" class="favorite-star" />{{ item.title }}
                  </button>
                  <small class="queue-sub">{{ item.applicationNo }}</small>
                </td>
                <td>
                  <span class="tag" :class="item.status">{{ statusLabels[item.status] }}</span>
                </td>
                <td>
                  {{ item.author }}<small v-if="item.partner"> / {{ item.partner }}</small>
                </td>
                <td>
                  <span class="tag">{{ item.category || '未分类' }}</span>
                  <small v-if="item.tags.length" class="queue-sub">{{ item.tags.join(' · ') }}</small>
                </td>
                <td class="tabular">¥{{ money(item.budgetCents) }}</td>
                <td>
                  <small>{{ moment(item.updatedAt) }}</small>
                </td>
                <td><ChevronRight :size="15" class="muted" /></td>
              </tr>
            </tbody>
          </table>
        </div>
        <Empty
          v-else-if="!loading"
          :title="query ? '没有匹配的采购话题' : '从一个采购想法开始'"
          :detail="
            query
              ? '请尝试其他标题、编号、成员、分类或标签。'
              : '填写标题即可开始，材料和用途可以稍后补充。'
          "
        >
          <button v-if="!query" class="button" @click="openCreate"><Plus />新建采购话题</button>
        </Empty>
        <div v-else class="panel-body muted" role="status">正在读取采购话题…</div>
        <Pager v-if="total > 15" :page="page" :size="15" :total="total" @update="page = $event" />
      </template>
    </section>

    <Dialog v-if="createOpen" title="新建采购话题" :busy="createBusy" @close="closeCreate">
      <form @submit.prevent="createTopic">
        <fieldset class="dialog-body form-grid" :disabled="createBusy">
          <label class="field wide">
            话题标题
            <input
              v-model="form.title"
              maxlength="140"
              required
              autofocus
              placeholder="例如：春季工坊开发板与传感器补充采购"
            />
          </label>
          <p v-if="createError" class="error wide" role="alert">{{ createError }}</p>
        </fieldset>
        <footer class="dialog-actions">
          <button type="button" class="button" :disabled="createBusy" @click="closeCreate">取消</button>
          <button class="button primary" :disabled="createBusy">
            {{ createBusy ? '正在创建…' : '创建话题' }}
          </button>
        </footer>
      </form>
    </Dialog>
  </div>
</template>
