<script setup lang="ts">
import { useDirectory, jump } from '../design/navigation'
import { computed, onMounted, ref, watch } from 'vue'
import ActionButton from '../ui/ActionButton.vue'
import { version } from '../../package.json'
import { RouterLink, useRouter } from 'vue-router'
import { invoke, isTauri } from '@tauri-apps/api/core'
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  BellRing,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  GitBranch,
  RefreshCw,
} from 'lucide-vue-next'
import { useWorkspace } from '../store'
import { noticeKindLabels, quantityText } from '../types'
import { sampleTopics } from '../demo'
import { useProposalRepository } from './proposals/repository'
import { money, moment, statusLabels, type Summary } from './proposals/api'
import Empty from '../ui/Empty.vue'
import NumberTicker from '../ui/NumberTicker.vue'

interface GitRepo {
  full_name?: string
  name?: string
  description?: string
  updated_at?: string
  private?: boolean
  html_url?: string
}

const router = useRouter()
const store = useWorkspace()
const repo = useProposalRepository()
const topics = ref<Summary[]>([])
const topicsLoading = ref(false)
const topicsError = ref('')
const repos = ref<GitRepo[]>([])
const githubLoading = ref(false)
const githubError = ref('')
let topicRequest = 0

const demo = computed(() => store.settings.demo)
const date = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }).format()

const lowStock = computed(() =>
  store.assets.filter((asset) => asset.minStockMilli > 0 && asset.quantityMilli <= asset.minStockMilli),
)
const physicalCount = computed(() => store.assets.filter((asset) => asset.kind === 'physical').length)
const digitalCount = computed(() => store.assets.filter((asset) => asset.kind === 'digital').length)
const activeTopics = computed(() =>
  topics.value.filter((topic) => ['draft', 'returned'].includes(topic.status)),
)
const awaitingReview = computed(
  () => topics.value.filter((topic) => ['submitted'].includes(topic.status)).length,
)

const pendingItems = computed(() => {
  const rows: {
    id: string
    title: string
    detail: string
    to: string
    query?: Record<string, string>
    kind: string
  }[] = []
  const stateHint: Partial<Record<Summary['status'], string>> = {
    draft: '继续完善方案与材料',
    returned: '按退回意见修改后重新提交',
  }
  for (const topic of topics.value) {
    const hint = stateHint[topic.status]
    if (!hint) continue
    rows.push({
      id: 'topic-' + topic.id,
      title: topic.title || '未命名采购话题',
      detail: `${statusLabels[topic.status]} · ${hint}`,
      to: 'materials',
      query: { open: topic.id },
      kind: '采购',
    })
  }
  for (const asset of lowStock.value) {
    rows.push({
      id: 'stock-' + asset.id,
      title: asset.name,
      detail: `库存 ${quantityText(asset.quantityMilli)} ${asset.unit}，低于预警线 ${quantityText(asset.minStockMilli)} ${asset.unit}`,
      to: 'assets',
      query: { open: asset.id },
      kind: '库存',
    })
  }
  for (const notice of store.notices.filter((item) => !item.read).slice(0, 4)) {
    rows.push({
      id: 'notice-' + notice.id,
      title: notice.name,
      detail: notice.body || noticeKindLabels[notice.kind] || '未读通知',
      to: 'messages',
      kind: '通知',
    })
  }
  return rows.slice(0, 8)
})

const categoryStats = computed(() => {
  const counts = new Map<string, number>()
  for (const asset of store.assets) counts.set(asset.category, (counts.get(asset.category) ?? 0) + 1)
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
})
const maxCategory = computed(() => Math.max(1, ...categoryStats.value.map((item) => item.count)))

const demoRepos: GitRepo[] = [
  {
    name: 'studio-os',
    description: 'Studio OS 桌面应用与共享服务',
    updated_at: new Date().toISOString(),
    private: false,
  },
  {
    name: 'atlas-ui',
    description: '工作室跨项目设计组件',
    updated_at: new Date(Date.now() - 86400000).toISOString(),
    private: true,
  },
  {
    name: 'studio-docs',
    description: '工作室文档与流程索引',
    updated_at: new Date(Date.now() - 2 * 86400000).toISOString(),
    private: false,
  },
]

async function loadTopics() {
  if (demo.value) {
    topics.value = sampleTopics
    topicsError.value = ''
    return
  }
  const key = ++topicRequest
  topicsLoading.value = true
  topicsError.value = ''
  try {
    const result = await repo.value.list('', 'all', 1, 12)
    if (key === topicRequest) topics.value = result.items
  } catch (cause) {
    if (key === topicRequest) {
      topicsError.value = cause instanceof Error ? cause.message : String(cause)
      topics.value = []
    }
  } finally {
    if (key === topicRequest) topicsLoading.value = false
  }
}

async function loadGithub() {
  if (demo.value) {
    repos.value = demoRepos
    githubError.value = ''
    return
  }
  const connection = store.githubConnection
  if (!connection) {
    repos.value = []
    githubError.value = ''
    return
  }
  if (!isTauri()) {
    githubError.value = 'GitHub 动态需在桌面应用内读取'
    return
  }
  githubLoading.value = true
  githubError.value = ''
  try {
    const result = await invoke<{ data: unknown; latency: number }>('query_service', {
      request: {
        id: crypto.randomUUID(),
        connectionId: connection.id,
        action: 'repos',
        target: undefined,
        page: 1,
      },
    })
    const rows = Array.isArray(result.data) ? (result.data as GitRepo[]) : []
    repos.value = rows.slice(0, 5)
    store.serviceState.github = {
      ok: true,
      latency: result.latency,
      summary: '读取成功 · ' + result.latency + ' ms',
    }
  } catch (cause) {
    githubError.value = String(cause)
    repos.value = []
    store.serviceState.github = { ok: false, summary: '无法读取服务' }
  } finally {
    githubLoading.value = false
  }
}

async function refresh() {
  await Promise.all([loadTopics(), loadGithub()])
}
async function userRefresh() {
  await refresh()
  if (topicsError.value || githubError.value) throw Error('部分数据未更新')
}

onMounted(refresh)
watch(() => [demo.value, store.session?.token], refresh)
watch(
  () => store.githubConnection?.id,
  () => void loadGithub(),
)
useDirectory(() => [
  {
    label: '工作台目录',
    rows: [
      { label: '物料申报进度', icon: ClipboardList, count: topics.value.length, run: () => jump('recent') },
      { label: '待处理事项', icon: BellRing, count: pendingItems.value.length, run: () => jump('pending') },
      { label: '资产分类分布', icon: Archive, run: () => jump('distribution') },
      { label: 'GitHub 动态', icon: GitBranch, run: () => jump('repos') },
    ],
  },
  ...(lowStock.value.length
    ? [
        {
          label: '低库存',
          rows: lowStock.value
            .slice(0, 4)
            .map((asset) => ({
              key: asset.id,
              label: asset.name,
              icon: AlertTriangle,
              run: () => router.push({ name: 'assets', query: { open: asset.id } }),
            })),
        },
      ]
    : []),
])
</script>

<template>
  <div class="page dashboard">
    <header class="page-header">
      <div>
        <h1>综合工作台</h1>
      </div>
      <div class="row wrap">
        <span class="row muted small"><CalendarDays :size="13" />{{ date }}</span>
        <span v-if="store.session" class="tag accent">共享协作 · {{ store.session.user.displayName }}</span>

        <ActionButton
          :action="userRefresh"
          label="刷新"
          success="已刷新"
          :disabled="topicsLoading || githubLoading"
          ><RefreshCw
        /></ActionButton>
      </div>
    </header>

    <section class="panel metric-grid" aria-label="工作室指标">
      <RouterLink :to="{ name: 'assets' }" class="metric-card">
        <header>
          <span>资产总数</span>
          <span class="metric-icon blue"><Archive /></span>
        </header>
        <div class="metric-number"><NumberTicker :value="store.assets.length" /></div>
        <footer>实体 {{ physicalCount }} · 数字 {{ digitalCount }}</footer>
      </RouterLink>
      <RouterLink :to="{ name: 'assets', query: { low: '1' } }" class="metric-card">
        <header>
          <span>库存预警</span>
          <span class="metric-icon orange"><AlertTriangle /></span>
        </header>
        <div class="metric-number"><NumberTicker :value="lowStock.length" /></div>
        <footer>{{ lowStock.length ? '存在低于预警线的资产' : '库存状态正常' }}</footer>
      </RouterLink>
      <RouterLink :to="{ name: 'materials' }" class="metric-card">
        <header>
          <span>在办采购话题</span>
          <span class="metric-icon violet"><ClipboardList /></span>
        </header>
        <div class="metric-number"><NumberTicker :value="activeTopics.length" /></div>
        <footer>{{ awaitingReview }} 个已定稿</footer>
      </RouterLink>
      <button class="metric-card" @click="jump('pending')">
        <header>
          <span>待处理事项</span>
          <span class="metric-icon green"><CheckCircle2 /></span>
        </header>
        <div class="metric-number"><NumberTicker :value="pendingItems.length" /></div>
        <footer>{{ store.unreadCount }} 条未读通知</footer>
      </button>
    </section>

    <div class="dashboard-grid">
      <div class="dashboard-column">
        <section class="panel" id="recent">
          <div class="panel-head">
            <div>
              <h2>物料申报进度</h2>
              <small>{{ demo ? '示例话题 · 采购流程各阶段状态' : '最近更新的采购话题与申报状态' }}</small>
            </div>
            <RouterLink :to="{ name: 'materials' }" class="text-button">所有话题 <ArrowRight /></RouterLink>
          </div>
          <div v-if="topicsLoading && !topics.length" class="panel-body muted">正在读取采购话题…</div>
          <p v-else-if="topicsError" class="error" style="margin: 12px 15px">{{ topicsError }}</p>
          <Empty
            v-else-if="!topics.length"
            :icon="ClipboardList"
            title="还没有采购话题"
            detail="选定材料后即可导出 Excel 申购清单。"
          >
            <RouterLink :to="{ name: 'materials', query: { create: '1' } }" class="button primary"
              >手动录入</RouterLink
            >
          </Empty>
          <TransitionGroup name="flow" tag="div" v-else class="recent-topics">
            <RouterLink
              v-for="topic in topics.slice(0, 5)"
              :key="topic.id"
              :to="demo ? { name: 'materials' } : { name: 'material', params: { id: topic.id } }"
              class="topic-row"
            >
              <span class="mini-icon"><ClipboardList /></span>
              <span class="detail-label grow">
                <b class="ellip">{{ topic.title || '未命名采购话题' }}</b>
                <small class="ellip">
                  {{ topic.applicationNo || topic.id }} · {{ topic.author || '未填写'
                  }}{{ topic.partner ? ' / ' + topic.partner : '' }} · ¥{{ money(topic.budgetCents) }}
                </small>
              </span>
              <span class="tag" :class="topic.status">{{ statusLabels[topic.status] }}</span>
              <small class="topic-time">{{ moment(topic.updatedAt) }}</small>
            </RouterLink>
          </TransitionGroup>
        </section>

        <section class="panel" id="repos">
          <div class="panel-head">
            <div>
              <h2>GitHub 动态</h2>
              <small>{{
                demo
                  ? '示例仓库活动'
                  : store.githubConnection
                    ? '来自最近更新的授权仓库'
                    : '连接 GitHub 后读取仓库动态'
              }}</small>
            </div>
            <RouterLink :to="{ name: 'github' }" class="text-button"
              >GitHub 开发中心 <ArrowRight
            /></RouterLink>
          </div>
          <div v-if="githubLoading" class="panel-body muted">正在读取 GitHub 动态…</div>
          <p v-else-if="githubError" class="error" style="margin: 12px 15px">{{ githubError }}</p>
          <Empty
            v-else-if="!repos.length"
            :icon="GitBranch"
            title="尚未读取 GitHub 动态"
            :detail="demo ? '示例仓库将在此显示。' : '添加连接后即可查看近期更新的仓库。'"
          >
            <RouterLink :to="{ name: 'github' }" class="button">前往配置</RouterLink>
          </Empty>
          <div v-else>
            <a
              v-for="item in repos"
              :key="item.full_name || item.name"
              :href="item.html_url || 'https://github.com/' + (item.full_name || item.name)"
              target="_blank"
              rel="noreferrer"
              class="topic-row"
            >
              <span class="mini-icon repo-symbol"><GitBranch /></span>
              <span class="detail-label grow">
                <b class="ellip">{{ item.full_name || item.name }}</b>
                <small class="ellip">{{ item.description || '暂无仓库描述' }}</small>
              </span>
              <span v-if="item.private" class="tag">私有</span>
              <small class="topic-time">{{ (item.updated_at || '').slice(0, 10) }}</small>
            </a>
          </div>
        </section>
      </div>

      <div class="dashboard-column">
        <section class="panel" id="pending">
          <div class="panel-head">
            <div>
              <h2>待处理事项</h2>
              <small>来自采购流程、库存预警与未读通知</small>
            </div>
          </div>
          <Empty
            v-if="!pendingItems.length"
            :icon="CheckCircle2"
            title="暂无待处理事项"
            detail="采购草稿、库存预警及未读通知会显示在这里。"
          />
          <div v-else class="pending-list">
            <RouterLink
              v-for="item in pendingItems"
              :key="item.id"
              :to="{ name: item.to, query: item.query }"
              class="task-row"
            >
              <AlertTriangle v-if="item.kind === '库存'" :size="16" class="stock-symbol" /><ClipboardList
                v-else-if="item.kind === '采购'"
                :size="16"
              /><BellRing v-else :size="16" />
              <span class="detail-label grow">
                <b class="ellip">{{ item.title }}</b>
                <small class="ellip">{{ item.detail }}</small>
              </span>
              <span class="tag">{{ item.kind }}</span>
            </RouterLink>
          </div>
        </section>

        <section class="panel" id="distribution">
          <div class="panel-head">
            <div>
              <h2>资产分类分布</h2>
              <small>按档案数排列 · 前六类</small>
            </div>
            <RouterLink :to="{ name: 'assets' }" class="text-button">资产管理 <ArrowRight /></RouterLink>
          </div>
          <Empty
            v-if="!categoryStats.length"
            :icon="Archive"
            title="暂无资产档案"
            detail="按类别查看工作室的设备和数字资产。"
          >
            <RouterLink class="text-button" to="/assets">管理资产 <ArrowRight /></RouterLink>
          </Empty>
          <div v-else class="category-bars panel-body">
            <div v-for="item in categoryStats" :key="item.name" class="category-bar">
              <span class="ellip">{{ item.name }}</span>
              <div class="progress">
                <span :style="{ width: (item.count / maxCategory) * 100 + '%' }"></span>
              </div>
              <b class="tabular">{{ item.count }}</b>
            </div>
          </div>
        </section>
      </div>
    </div>
    <footer class="row dashboard-foot">
      <span>Studio OS · v{{ version }}</span>
      <span>{{
        demo
          ? '演示数据'
          : store.session
            ? '共享 FastAPI 服务 · ' + store.session.baseUrl
            : '本地 SQLite 工作区'
      }}</span>
    </footer>
  </div>
</template>
