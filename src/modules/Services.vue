<script setup lang="ts">
import Monitor from './github/Monitor.vue'
import { useMonitor } from './github/monitor'
import { useDirectory, jump } from '../design/navigation'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import {
  ChevronLeft,
  ChevronRight,
  Link2,
  Plus,
  RefreshCw,
  Settings2,
} from 'lucide-vue-next'
import { useWorkspace } from '../store'
import type { Connection } from '../types'
import Dialog from '../ui/Dialog.vue'
import Empty from '../ui/Empty.vue'

interface GitItem {
  id?: number
  sha?: string
  name?: string
  full_name?: string
  description?: string
  title?: string
  tag_name?: string
  state?: string
  status?: string
  conclusion?: string
  updated_at?: string
  created_at?: string
  merged_at?:string
  private?: boolean
  pull_request?: unknown
  html_url?: string
  commit?: { message?: string; author?: { date?: string; name?: string } }
}

const store = useWorkspace()
const monitor = useMonitor()
const tabs = {
  repos: '仓库',
  commits: '提交',
  branches: '分支',
  issues: 'Issue',
  pulls: 'Pull Requests',
  actions: 'Actions',
  releases: 'Release',
}
type GitTab = keyof typeof tabs
const list = computed(() => store.connections.filter((connection) => connection.kind === 'github'))
const id = ref('')
const draft = ref<Connection>()
const secret = ref('')
const clearSecret = ref(false)
const saving = ref(false)
const formError = ref('')
const error = ref('')
const operation = ref('')
const latency = ref<number>()
const git = ref<GitItem[]>([])
const gitView = ref<GitTab>('repos')
const gitPage = ref(1)
const gitMore = ref(false)
const repo = ref('')
const repoInput = ref('')
const search = ref('')
const selected = computed(() => list.value.find((connection) => connection.id === id.value))

const demoRows: GitItem[] = [
  { full_name: 'linsion07/Studio-OS', description: 'Studio OS 桌面应用与共享协作服务（示例）', updated_at: '2026-12-18' },
  { full_name: 'studio/atlas-ui', description: '工作室跨项目设计组件（示例）', updated_at: '2026-12-12' },
  { full_name: 'studio/docs', description: '工作室文档与流程索引（示例）', updated_at: '2026-12-08' },
]

watch(
  list,
  (value) => {
    if (!value.some((connection) => connection.id === id.value)) id.value = value[0]?.id ?? ''
  },
  { immediate: true },
)
watch(id, reset)
watch(
  () => store.settings.demo,
  () => {
    reset()
    git.value = store.settings.demo ? demoRows : []
    gitView.value = 'repos'
  },
  { immediate: true },
)

function reset() {
  void cancel()
  error.value = ''
  latency.value = undefined
  git.value = []
  gitView.value = 'repos'
  repo.value = ''
  repoInput.value = ''
  gitPage.value = 1
  gitMore.value = false
  search.value = ''
}
function configure(current?: Connection) {
  if (store.settings.demo) {
    store.message('退出演示后即可配置真实服务')
    return
  }
  formError.value = ''
  secret.value = ''
  clearSecret.value = false
  draft.value = current
    ? { ...current }
    : {
        id: crypto.randomUUID(),
        kind: 'github',
        name: 'GitHub',
        url: '',
        user: '',
        model: '',
        protocol: '',
        projectId: '',
      }
}
async function save() {
  if (!draft.value || saving.value) return
  if (!draft.value.name.trim()) {
    formError.value = '请输入连接显示名称'
    return
  }
  saving.value = true
  formError.value = ''
  try {
    await store.saveConnection({ ...draft.value, name: draft.value.name.trim(), kind: 'github' }, secret.value, clearSecret.value)
    id.value = draft.value.id
    reset()
    close()
    store.message('GitHub 连接已保存')
  } catch (cause) {
    formError.value = String(cause)
  } finally {
    saving.value = false
  }
}
function close() {
  draft.value = undefined
  secret.value = ''
  clearSecret.value = false
}
async function cancel() {
  const current = operation.value
  if (!current) return
  operation.value = ''
  await invoke('cancel_service', { id: current }).catch(() => undefined)
}
onBeforeUnmount(() => {
  void cancel()
})

function gitTitle(row: GitItem) {
  return (
    row.full_name ||
    row.title ||
    row.name ||
    row.tag_name ||
    row.commit?.message?.split('\n')[0] ||
    row.sha?.slice(0, 8) ||
    '记录'
  )
}
function gitDetail(row: GitItem) {
  return (
    (row.merged_at?'已合并 · '+row.merged_at.slice(0,10):'') || row.description ||
    row.commit?.author?.name ||
    row.conclusion ||
    row.status ||
    row.state ||
    (row.private ? '私有仓库' : '')
  )
}
function gitDate(row: GitItem) {
  return (row.updated_at || row.created_at || row.commit?.author?.date || '').slice(0, 10)
}
const filteredGit = computed(() => {
  const word = search.value.trim().toLowerCase()
  if (!word) return git.value
  return git.value.filter((row) => (gitTitle(row) + ' ' + gitDetail(row)).toLowerCase().includes(word))
})

async function run(action: string, target?: string, page = 1) {
  if (!selected.value || operation.value || store.settings.demo) return
  const current = crypto.randomUUID()
  operation.value = current
  error.value = ''
  try {
    const result = await invoke<{ data: unknown; latency: number }>('query_service', {
      request: { id: current, connectionId: selected.value.id, action, target, page },
    })
    if (operation.value !== current) return
    latency.value = result.latency
    const rows = action === 'actions' ? (result.data as { workflow_runs?: GitItem[] })?.workflow_runs : result.data
    const items = Array.isArray(rows) ? (rows as GitItem[]) : []
    gitView.value = action as GitTab
    gitPage.value = page
    gitMore.value = items.length >= 30
    git.value = action === 'issues' ? items.filter((row) => !row.pull_request) : items
    if (action !== 'repos') repo.value = target ?? repo.value
    repoInput.value = repo.value
    store.serviceState.github = {
      ok: true,
      latency: result.latency,
      summary: '读取成功 · ' + result.latency + ' ms',
    }
  } catch (cause) {
    if (operation.value === current) {
      error.value = String(cause)
      store.serviceState.github = { ok: false, summary: '无法读取服务' }
    }
  } finally {
    if (operation.value === current) operation.value = ''
  }
}
function refresh() {
  if (store.settings.demo) {
    git.value = demoRows
    gitView.value = 'repos'
    return
  }
  void run(gitView.value, gitView.value === 'repos' ? undefined : repo.value, gitPage.value)
}
function openRepo(item: GitItem) {
  if (!item.full_name) return
  repo.value = item.full_name
  repoInput.value = repo.value
  search.value = ''
  void run('commits', repo.value)
}
function openTab(tab: GitTab) {
  if (tab === 'repos') {
    search.value = ''
    void run('repos')
    return
  }
  const target = repoInput.value.trim() || repo.value
  if (!target) {
    error.value = '请先选择仓库，或输入 owner/repo 格式的仓库名称'
    return
  }
  repo.value = target
  search.value = ''
  void run(tab, target)
}
function loadRepo() {
  const target = repoInput.value.trim()
  if (!target) {
    error.value = '请输入 owner/repo 格式的仓库名称'
    return
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(target)) {
    error.value = '仓库格式应为 owner/repo'
    return
  }
  repo.value = target
  search.value = ''
  void run('commits', target)
}
function selectRepoInput() {
  repoInput.value = repo.value
}
function pager(step: number) {
  const target = gitView.value === 'repos' ? undefined : repo.value
  void run(gitView.value, target, gitPage.value + step)
}

const commitDays = computed(() => {
  const counts = new Map<string, number>()
  for (const item of git.value) {
    const day = item.commit?.author?.date?.slice(0, 10)
    if (day) counts.set(day, (counts.get(day) ?? 0) + 1)
  }
  return Array.from({ length: 70 }, (_, index) => {
    const day = new Date()
    day.setUTCDate(day.getUTCDate() - 69 + index)
    const label = day.toISOString().slice(0, 10)
    return { label, count: counts.get(label) ?? 0 }
  })
})
useDirectory(()=>store.settings.demo?[{label:'仓库',rows:[{label:'示例仓库',run:()=>jump('demo-repos')}]}]:[
  {label:'GitHub',rows:[{label:'连接配置',icon:Settings2,run:()=>jump('connections')},{label:'项目监测',disabled:!selected.value,run:()=>jump('monitor')},
  ...(Object.keys(tabs) as GitTab[]).map(tab=>({label:tabs[tab],active:gitView.value===tab,disabled:!!operation.value||!selected.value||(tab!=='repos'&&!repo.value&&!repoInput.value.trim()),run:()=>openTab(tab)}))]}
])
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>GitHub 开发中心</h1>
        <p>浏览已授权仓库的提交、分支、Issue、Pull Request、Actions 与 Release 交付记录。</p>
      </div>
      <button class="button primary" @click="configure()"><Plus />添加连接</button>
    </header>

    <section id="demo-repos" v-if="store.settings.demo" class="panel">
      <div class="panel-head">
        <div>
          <h2>示例仓库</h2>
          <small>演示模式 · 示例数据，不访问真实 GitHub API</small>
        </div>
        <span class="tag accent">演示模式</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>仓库</th><th>说明</th><th>更新时间</th></tr></thead>
          <tbody>
            <tr v-for="row in demoRows" :key="row.full_name">
              <td><b>{{ row.full_name }}</b></td>
              <td>{{ row.description }}</td>
              <td>{{ row.updated_at }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <template v-else>
      <section id="connections" class="panel">
        <div class="panel-head wrap">
          <h2>连接配置</h2>
          <div v-if="selected" class="row wrap">
            <select v-model="id" aria-label="当前连接">
              <option v-for="connection in list" :key="connection.id" :value="connection.id">{{ connection.name }}</option>
            </select>
            <button class="button" :disabled="saving || !!operation" @click="configure(selected)">
              <Settings2 />编辑
            </button>
            <button v-if="operation" class="button" @click="cancel">取消请求</button>
            <button v-else class="button primary" @click="refresh"><RefreshCw />{{ latency === undefined ? '测试与加载' : '刷新' }}</button>
          </div>
        </div>
        <Empty v-if="!selected" title="尚未配置 GitHub 连接" detail="添加具有仓库读取权限的 GitHub Token 以读取仓库数据。">
          <button class="button primary" @click="configure()"><Plus />添加连接</button>
        </Empty>
        <div v-else class="panel-body">
          <div class="row wrap">
            <Link2 :size="16" class="muted" />
            <b>{{ selected.name }}</b>
            <span class="tag">GitHub REST API</span>
            <span class="tag" :class="{ good: latency !== undefined && !error, bad: !!error }">
              {{ operation ? '正在请求…' : error ? '连接异常' : latency !== undefined ? '响应 ' + latency + ' ms' : '待验证' }}
            </span>
            <small>Token 保存在 Windows 凭据管理器，界面不显示明文。</small>
          </div>
          <p v-if="error" class="error" role="alert" style="margin-top: 8px">{{ error }}</p>
        </div>
      </section>

      <template v-if="selected">
        <Monitor :connection="id" @open="name=>openRepo({full_name:name})"/>
        <section class="panel">
          <div class="panel-head wrap">
            <div>
              <h2>{{ tabs[gitView] }}</h2>
              <small v-if="repo && gitView !== 'repos'">{{ repo }} · 第 {{ gitPage }} 页</small>
              <small v-else>选择仓库查看提交、分支、Issue、Release 等详情</small>
            </div>
            <div class="row wrap">
              <div class="row repo-picker">
                <input
                  v-model="repoInput"
                  aria-label="目标仓库 owner/repo"
                  placeholder="owner/repo"
                  @focus="selectRepoInput"
                  @keydown.enter="loadRepo"
                />
                <button class="button" :disabled="!!operation" @click="loadRepo">打开仓库</button>
              </div>
              <input v-model="search" aria-label="筛选 GitHub 结果" placeholder="筛选当前页" />
            </div>
          </div>
          <div class="panel-body row wrap">
            <button
              v-for="(label, tab) in tabs"
              :key="tab"
              class="button"
              :class="{ primary: gitView === tab }"
              :aria-pressed="gitView === tab"
              :disabled="!!operation"
              @click="openTab(tab)"
            >
              {{ label }}
            </button>
          </div>
          <div v-if="filteredGit.length" class="table-wrap">
            <table>
              <thead><tr><th>名称</th><th>说明 / 状态</th><th>更新时间</th></tr></thead>
              <tbody>
                <tr v-for="(item, index) in filteredGit" :key="item.id ?? item.sha ?? item.full_name ?? index">
                  <td>
                    <button v-if="item.full_name" class="record-action" :disabled="!!operation" @click="openRepo(item)">
                      {{ gitTitle(item) }}
                    </button>
                    <b v-else>{{ gitTitle(item) }}</b>
                    <button v-if="item.full_name" class="text-button" :disabled="monitor.running||monitor.tracks.some(t=>t.connectionId===id&&t.repo===item.full_name)" @click="monitor.track(id,item.full_name)">添加监测</button>
                  </td>
                  <td>{{ gitDetail(item) || '—' }}</td>
                  <td>{{ gitDate(item) || '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <Empty v-else title="暂无可显示的记录" :detail="gitView === 'repos' ? '点击「刷新」读取授权仓库列表。' : '请确认仓库名称正确并点击对应标签页加载数据。'" />
          <div class="pager">
            <span>GitHub 第 {{ gitPage }} 页</span>
            <span class="row">
              <button class="icon-button" aria-label="上一页" :disabled="gitPage <= 1 || !!operation" @click="pager(-1)">
                <ChevronLeft />
              </button>
              <button class="icon-button" aria-label="下一页" :disabled="!gitMore || !!operation" @click="pager(1)">
                <ChevronRight />
              </button>
            </span>
          </div>
        </section>
        <section v-if="gitView === 'commits'" class="panel">
          <div class="panel-head">
            <div>
              <h2>提交活跃度</h2>
              <small>最近 70 天 · 仅统计当前页的仓库提交</small>
            </div>
          </div>
          <div
            class="heatmap"
            role="img"
            :aria-label="commitDays.map((day) => day.label + ' ' + day.count + ' 次').join('；')"
          >
            <span
              v-for="day in commitDays"
              :key="day.label"
              :data-active="day.count > 0"
              :title="day.label + ' · ' + day.count + ' 次'"
            />
          </div>
        </section>
      </template>
    </template>

    <Dialog v-if="draft" title="GitHub 连接配置" :busy="saving" @close="close">
      <form @submit.prevent="save">
        <fieldset class="dialog-body form-grid" :disabled="saving">
          <label class="field wide">
            显示名称
            <input v-model="draft.name" maxlength="100" autofocus required />
          </label>
          <label class="field wide">
            GitHub Token
            <input
              v-model="secret"
              type="password"
              autocomplete="new-password"
              placeholder="留空保留现有凭据"
              :disabled="clearSecret"
            />
            <small>需要仓库读取权限（Classic: repo / Fine-grained: Metadata 与 Contents 只读等）。凭据保存在 Windows 凭据管理器。</small>
          </label>
          <label class="row wide">
            <input v-model="clearSecret" type="checkbox" @change="secret = ''" />清除已有凭据
          </label>
        </fieldset>
        <div v-if="formError" class="dialog-body"><div role="alert" class="error">{{ formError }}</div></div>
        <footer class="dialog-actions">
          <button class="button" type="button" :disabled="saving" @click="close">取消</button>
          <button class="button primary" :disabled="saving">{{ saving ? '正在保存…' : '保存连接' }}</button>
        </footer>
      </form>
    </Dialog>
  </div>
</template>
