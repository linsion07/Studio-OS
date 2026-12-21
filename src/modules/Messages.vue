<script setup lang="ts">
import { useDirectory } from '../design/navigation'
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { BellRing, CheckCheck, ChevronRight, Cloud, Laptop, RefreshCw, Search } from 'lucide-vue-next'
import { useWorkspace } from '../store'
import { noticeKindLabels, type Notice } from '../types'
import Empty from '../ui/Empty.vue'
import Pager from '../ui/Pager.vue'

const store = useWorkspace()
const router = useRouter()
const tab = ref<'all' | 'unread'>('all')
const kind = ref('')
const query = ref('')
const page = ref(1)
const size = 12
const error = ref('')

const kinds = ['github','invite', 'comment', 'approval', 'asset', 'system']
const remote = computed(() => Boolean(store.session))
const filtered = computed(() => {
  const word = query.value.trim().toLowerCase()
  return store.notices.filter((item) => {
    if (tab.value === 'unread' && item.read) return false
    if (kind.value && item.kind !== kind.value) return false
    if (!word) return true
    return [item.name, item.body, noticeKindLabels[item.kind] ?? item.kind, item.date]
      .join(' ')
      .toLowerCase()
      .includes(word)
  })
})
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const unread = computed(() => store.notices.filter((item) => !item.read).length)

function pickTab(next: 'all' | 'unread') {
  tab.value = next
  page.value = 1
}
function pickKind(next: string) {
  kind.value = next
  page.value = 1
}
function setQuery(value: string) {
  query.value = value
  page.value = 1
}
async function markRead(item: Notice) {
  if (item.read) return
  error.value = ''
  try {
    await store.markNoticeRead(item.id)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}
async function markAll() {
  error.value = ''
  try {
    await store.markAllNoticesRead()
    store.message('全部通知已标为已读')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}
async function refresh() {
  error.value = ''
  try {
    await store.loadRemoteNotices()
    store.message('通知已刷新')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}
async function open(item: Notice) {
  await markRead(item)
  if(item.kind==='github'){await router.push('/github');return}
  if (!item.proposalId) return
  if (store.settings.demo) {
    store.message('演示话题仅用于界面预览')
    return
  }
  await router.push({ name: 'material', params: { id: item.proposalId } })
}
const timeText = (item: Notice) => {
  if (item.at) {
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(item.at)
  }
  return item.date || ''
}
useDirectory(()=>[
  {label:'收件箱',rows:[
    {label:'全部消息',count:store.notices.length,active:!kind.value&&tab.value==='all',run:()=>{pickKind('');pickTab('all')}},
    {label:'未读消息',count:unread.value,active:tab.value==='unread'&&!kind.value,run:()=>{pickKind('');pickTab('unread')}},
  ]},
  {label:'消息类型',rows:kinds.map(k=>({label:noticeKindLabels[k],active:kind.value===k,run:()=>pickKind(k)}))}
])
</script>

<template>
  <div class="page messages-page">
    <header class="page-header">
      <div>
        <h1>消息中心</h1>
        <p>协作邀请、评论回复、申报与学校结果通知及资产入库消息。</p>
      </div>
      <div class="row wrap">
        <span class="tag" :class="remote ? 'accent' : 'warn'">
          <Cloud v-if="remote" :size="12" /><Laptop v-else :size="12" />
          {{ remote ? '共享服务通知' : '本机通知（非多人协作）' }}
        </span>
        <button class="button" :disabled="store.remoteLoading" @click="refresh"><RefreshCw />刷新</button>
        <button class="button" :disabled="!unread" @click="markAll"><CheckCheck />全部已读</button>
      </div>
    </header>

    <div v-if="!remote" class="panel context-bar local-note">
      <span class="mini-icon"><Laptop /></span>
      <span class="detail-label grow">
        <b>本机演练模式（非多人协作）</b>
        <small>当前通知来自本机 SQLite 中的采购流程演练记录；登录共享服务后，将显示其他成员邀请、评论、申报与学校结果登记产生的真实通知。</small>
      </span>
      <RouterLink :to="{ name: 'settings', hash: '#shared' }" class="text-button">前往登录共享服务 <ChevronRight /></RouterLink>
    </div>
    <div v-else-if="store.session" class="panel context-bar">
      <span class="mini-icon"><Cloud /></span>
      <span class="detail-label grow">
        <b>{{ store.session.user.displayName }} · {{ store.session.baseUrl }}</b>
        <small>通知由共享 FastAPI 服务按账号权限投递，共 {{ store.notices.length }} 条，{{ unread }} 条未读。</small>
      </span>
    </div>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <section class="panel">
      <div class="panel-head wrap">
        <div class="row wrap">
          <div class="seg" aria-label="通知筛选">
            <button :aria-pressed="tab === 'all'" @click="pickTab('all')">全部 {{ store.notices.length }}</button>
            <button :aria-pressed="tab === 'unread'" @click="pickTab('unread')">未读 {{ unread }}</button>
          </div>
          <div class="seg" aria-label="通知类型">
            <button :aria-pressed="kind === ''" @click="pickKind('')">所有类型</button>
            <button v-for="item in kinds" :key="item" :aria-pressed="kind === item" @click="pickKind(item)">
              {{ noticeKindLabels[item] }}
            </button>
          </div>
        </div>
        <label class="search-input">
          <Search />
          <input
            :value="query"
            aria-label="搜索通知"
            placeholder="搜索通知标题或内容"
            @input="setQuery(($event.target as HTMLInputElement).value)"
          />
        </label>
      </div>

      <Empty v-if="!shown.length" title="暂无通知" detail="调整筛选条件，或等待协作与申报动态。" />
      <TransitionGroup v-else name="flow" tag="div" class="notice-list">
        <article v-for="item in shown" :key="item.id" class="notice-card" :class="{ unread: !item.read }">
          <span class="notice-dot" :aria-label="item.read ? '已读' : '未读'"></span>
          <div class="detail-label grow">
            <div class="row wrap">
              <span class="tag" :class="{ accent: !item.read }">{{ noticeKindLabels[item.kind] ?? item.kind }}</span>
              <b>{{ item.name }}</b>
            </div>
            <p v-if="item.body">{{ item.body }}</p>
            <small>{{ timeText(item) }}<template v-if="item.proposalId"> · 关联话题 {{ item.proposalId }}</template></small>
          </div>
          <div class="notice-actions">
            <button v-if="item.proposalId||item.kind==='github'" class="button" @click="open(item)">
              {{item.kind==='github'?'查看监测':'查看话题'}} <ChevronRight />
            </button>
            <button v-if="!item.read" class="button" @click="markRead(item)"><BellRing />标为已读</button>
            <span v-else class="tag good">已读</span>
          </div>
        </article>
      </TransitionGroup>
      <Pager :page="page" :size="size" :total="filtered.length" @update="page = $event" />
    </section>
  </div>
</template>
