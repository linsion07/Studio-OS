<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronRight, ClipboardCheck, FilePenLine, Plus, RefreshCw, Search } from 'lucide-vue-next'
import { useWorkspace } from '../../store'
import Empty from '../../ui/Empty.vue'
import Pager from '../../ui/Pager.vue'
import ProposalSheet from './ProposalSheet.vue'
import { money, moment, proposals, statusLabels, type Summary } from './api'
import './proposals.css'

const store = useWorkspace()
const route = useRoute()
const router = useRouter()
const review = computed(() => route.name === 'approvals')
const query = ref('')
const page = ref(1)
const total = ref(0)
const rows = ref<Summary[]>([])
const loading = ref(false)
const error = ref('')
const selected = computed(() => (typeof route.query.open === 'string' ? route.query.open : ''))
const newDraft = computed(() => !review.value && route.query.create === '1')
let request = 0
let timer = 0

async function load() {
  const key = ++request
  if (selected.value || newDraft.value || store.settings.demo) return
  rows.value = []
  loading.value = true
  error.value = ''
  try {
    const result = await proposals.list(query.value, review.value, page.value)
    if (key !== request) return
    rows.value = result.items
    total.value = result.total
  } catch (cause) {
    if (key === request) error.value = String(cause)
  } finally {
    if (key === request) loading.value = false
  }
}
watch([selected, newDraft, page, () => store.settings.demo], load, { immediate: true })
watch(query, () => {
  ++request
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    if (page.value !== 1) page.value = 1
    else void load()
  }, 220)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  ++request
})
function open(id?: string) {
  void router.push({
    name: review.value ? 'approvals' : 'proposals',
    query: id ? { open: id } : { create: '1' },
  })
}
</script>

<template>
  <div class="page proposals">
    <section v-if="store.settings.demo" class="panel">
      <Empty title="提案使用本地工作区" detail="退出演示模式后可创建提案和查看审批队列。">
        <button
          class="button primary"
          @click="store.changeSettings({ demo: false }).catch((e) => store.message(String(e)))"
        >
          返回本地工作区
        </button>
      </Empty>
    </section>
    <ProposalSheet
      v-else-if="selected || newDraft"
      :key="selected || 'new'"
      :id="selected"
      :review="review"
    />
    <template v-else>
      <header class="page-header">
        <div>
          <h1>{{ review ? '老师审批' : '协同提案与审批中心' }}</h1>
          <p>{{ review ? '核对提交版本和预算，登记审批意见。' : '从想法、选材到学校审批和项目归档。' }}</p>
        </div>
        <button v-if="!review" class="button primary" @click="open()"><Plus />新建提案</button>
      </header>
      <nav class="proposal-nav" aria-label="提案工作区">
        <RouterLink :to="{ name: 'proposals' }"><FilePenLine />全部提案</RouterLink>
        <RouterLink :to="{ name: 'approvals' }"><ClipboardCheck />老师审批</RouterLink>
        <small>本机角色切换 · 数据保存在此电脑</small>
      </nav>
      <section class="panel">
        <div class="panel-head wrap">
          <div class="row">
            <h2>{{ review ? '审批队列' : '提案清单' }}</h2>
            <span class="tag">{{ total }}</span>
          </div>
          <div class="row">
            <label class="search-input"
              ><Search /><input v-model="query" placeholder="搜索标题、发起人" aria-label="搜索提案"
            /></label>
            <button class="icon-button" aria-label="刷新提案" :disabled="loading" @click="load">
              <RefreshCw />
            </button>
          </div>
        </div>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <div v-else-if="rows.length" class="table-wrap">
          <table class="proposal-queue">
            <thead>
              <tr>
                <th>提案名称</th>
                <th>进度</th>
                <th>发起人 / 伙伴</th>
                <th>负责人老师</th>
                <th>申请预算</th>
                <th>最近更新</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in rows" :key="item.id" @click="open(item.id)">
                <td>
                  <button class="record-action" @click.stop="open(item.id)">{{ item.title }}</button>
                </td>
                <td>
                  <span class="tag" :class="item.status">{{ statusLabels[item.status] }}</span>
                </td>
                <td>
                  {{ item.author }}<small v-if="item.partner"> / {{ item.partner }}</small>
                </td>
                <td>{{ item.teacher }}</td>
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
          :title="query ? '没有匹配的提案' : review ? '暂时没有提交记录' : '从一个想法开始'"
          :detail="
            query
              ? '请尝试其他标题或发起人。'
              : review
                ? '发起人确认并提交后，老师可在这里审批。'
                : '记录用途、材料规格和报价，邀请一名伙伴共同确认。'
          "
        />
        <div v-else class="panel-body muted" role="status">正在读取提案…</div>
        <Pager v-if="total > 15" :page="page" :size="15" :total="total" @update="page = $event" />
      </section>
    </template>
  </div>
</template>
