<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ChevronRight,
  Cloud,
  FilePenLine,
  Laptop,
  Plus,
  RefreshCw,
  Search,
  Star,
} from 'lucide-vue-next'
import { useWorkspace } from '../../store'
import type { SharedUser } from '../../shared'
import Dialog from '../../ui/Dialog.vue'
import Empty from '../../ui/Empty.vue'
import Pager from '../../ui/Pager.vue'
import { useProposalRepository } from './repository'
import {
  money,
  moment,
  roleLabels,
  statusLabels,
  topicCategories,
  type Change,
  type Content,
  type Summary,
  type TopicFilter,
} from './api'
import './proposals.css'

const store = useWorkspace()
const repo = useProposalRepository()
const route = useRoute()
const router = useRouter()
const remote = computed(() => Boolean(store.session))
const demo = computed(() => store.settings.demo)
const query = ref('')
const filter = ref<TopicFilter>('all')
const page = ref(1)
const total = ref(0)
const rows = ref<Summary[]>([])
const loading = ref(false)
const error = ref('')
let request = 0
let timer = 0

const tabs: { key: TopicFilter; label: string }[] = [
  { key: 'all', label: '全部话题' },
  { key: 'favorite', label: '收藏' },
  { key: 'review', label: '待登记学校结果' },
  { key: 'archived', label: '已归档' },
]

const demoRows = computed(() => {
  const word = query.value.trim().toLowerCase()
  return store.demoTopics.filter((item) => {
    if (filter.value === 'favorite' && !item.favorite) return false
    if (filter.value === 'archived' && item.status !== 'archived') return false
    if (filter.value === 'review' && !['submitted', 'teacherApproved'].includes(item.status)) return false
    if (!word) return true
    return [item.title, item.author, item.teacher, item.partner, item.applicationNo, item.category, item.tags.join(' ')]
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
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    if (page.value !== 1) page.value = 1
    else void load()
  }, 220)
})
watch(() => route.query.filter, applyRoute)
watch(() => route.query.create, (value) => {
  if (value === '1') openCreate()
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  ++request
})

function chooseFilter(next: TopicFilter) {
  if (filter.value === next) {
    page.value = 1
    void load()
    return
  }
  filter.value = next
  page.value = 1
  if (route.query.filter) void router.replace({ query: { ...route.query, filter: next === 'all' ? undefined : next } })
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
const teachers = ref<SharedUser[]>([])
const teachersLoading = ref(false)
const form = reactive({
  title: '',
  background: '',
  purpose: '',
  expectedOutcome: '',
  necessity: '',
  category: topicCategories[0],
  tags: '',
  author: '',
  teacher: '',
  teacherId: '',
})

async function loadTeachers() {
  if (!remote.value || !repo.value.users) return
  teachersLoading.value = true
  try {
    teachers.value = await repo.value.users('', 'teacher')
  } catch (cause) {
    createError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    teachersLoading.value = false
  }
}

function openCreate() {
  if (demo.value) {
    store.message('演示模式下不能新建话题，请先退出演示或登录共享服务')
    return
  }
  createError.value = ''
  createOpen.value = true
  if (remote.value) {
    form.author = store.session?.user.displayName ?? ''
    void loadTeachers()
  }
}

function closeCreate() {
  if (createBusy.value) return
  createOpen.value = false
  createError.value = ''
  if (route.query.create) void router.replace({ query: { ...route.query, create: undefined } })
}

function parseTags(raw: string) {
  return Array.from(
    new Set(
      raw
        .split(/[,，;；\s]+/)
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ).slice(0, 20)
}

async function createTopic() {
  if (createBusy.value) return
  createError.value = ''
  const title = form.title.trim()
  const purpose = form.purpose.trim()
  if (!title) {
    createError.value = '请填写话题标题'
    return
  }
  if (!purpose) {
    createError.value = '请填写用途与目的'
    return
  }
  let author = form.author.trim()
  let teacher = form.teacher.trim()
  let teacherId = ''
  if (remote.value) {
    const selected = teachers.value.find((item) => item.id === form.teacherId)
    if (!selected) {
      createError.value = '请选择负责人老师'
      return
    }
    author = store.session?.user.displayName ?? ''
    teacher = selected.displayName
    teacherId = selected.id
  } else {
    if (!author) {
      createError.value = '请填写发起人姓名'
      return
    }
    if (!teacher) {
      createError.value = '请填写负责人老师姓名'
      return
    }
    if (author === teacher) {
      createError.value = '发起人与负责人老师需要分别登记'
      return
    }
  }
  const content: Content = {
    title,
    background: form.background.trim(),
    purpose,
    necessity: form.necessity.trim(),
    selectionRationale: '',
    expectedOutcome: form.expectedOutcome.trim(),
    budgetNote: '',
    notes: '',
    category: form.category,
    tags: parseTags(form.tags),
    favorite: false,
    projectId: '',
    materials: [],
  }
  const change: Change = { type: 'create', author, teacher, teacherId, content }
  const id = 't-' + crypto.randomUUID()
  createBusy.value = true
  try {
    await repo.value.change(id, 0, 'initiator', change)
    createBusy.value = false
    createOpen.value = false
    store.message('采购话题已创建，可继续完善方案与选材')
    await router.push({ name: 'material', params: { id } })
  } catch (cause) {
    createError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    createBusy.value = false
  }
}

applyRoute()
</script>

<template>
  <div class="page proposals">
    <header class="page-header">
      <div>
        <h1>物料材料</h1>
        <p>话题式采购协作：记录想法、共同选材预算、正式申报、登记学校结果、采购验收与资产入库。</p>
      </div>
      <div class="row wrap">
        <button class="icon-button" :disabled="loading" aria-label="刷新话题列表" @click="load"><RefreshCw /></button>
        <button class="button primary" :disabled="demo" @click="openCreate"><Plus />新建采购话题</button>
      </div>
    </header>

    <section class="panel context-bar">
      <template v-if="remote && store.session">
        <span class="mini-icon"><Cloud /></span>
        <span class="detail-label grow">
          <b>{{ store.session.user.displayName }} · {{ roleLabels[store.session.user.role === 'teacher' ? 'teacher' : 'initiator'] }}</b>
          <small class="ellip">共享协作服务 · {{ store.session.baseUrl }}</small>
        </span>
        <span class="tag good">真实多人协作</span>
        <span class="tag">@{{ store.session.user.username }}</span>
      </template>
      <template v-else>
        <span class="mini-icon"><Laptop /></span>
        <span class="detail-label grow">
          <b>本机演练模式（非多人协作）</b>
          <small>采购话题保存在本机 SQLite；角色切换仅用于演练流程。真实多人协作请在「系统设置」登录共享服务。</small>
        </span>
        <span class="tag warn">仅本机</span>
      </template>
    </section>

    <section v-if="demo" class="panel">
      <div class="demo-banner inline">
        <span><i></i><b>演示数据</b> · 以下话题为界面预览，不可编辑或进入真实流程</span>
        <button class="text-button" @click="store.changeSettings({ demo: false }).catch((e) => store.message(String(e)))">
          返回本地工作区 <ChevronRight />
        </button>
      </div>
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
            <Search /><input v-model="query" placeholder="搜索标题、编号、成员、分类或标签" aria-label="搜索采购话题" />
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
                <td><span class="tag" :class="item.status">{{ statusLabels[item.status] }}</span></td>
                <td>
                  {{ item.author }}<small v-if="item.partner"> / {{ item.partner }}</small>
                  <small class="queue-sub">老师 · {{ item.teacher }}</small>
                </td>
                <td>
                  <span class="tag">{{ item.category || '未分类' }}</span>
                  <small v-if="item.tags.length" class="queue-sub">{{ item.tags.join(' · ') }}</small>
                </td>
                <td class="tabular">¥{{ money(item.budgetCents) }}</td>
                <td><small>{{ moment(item.updatedAt) }}</small></td>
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
                <td><span class="tag" :class="item.status">{{ statusLabels[item.status] }}</span></td>
                <td>
                  {{ item.author }}<small v-if="item.partner"> / {{ item.partner }}</small>
                  <small class="queue-sub">老师 · {{ item.teacher }}</small>
                </td>
                <td>
                  <span class="tag">{{ item.category || '未分类' }}</span>
                  <small v-if="item.tags.length" class="queue-sub">{{ item.tags.join(' · ') }}</small>
                </td>
                <td class="tabular">¥{{ money(item.budgetCents) }}</td>
                <td><small>{{ moment(item.updatedAt) }}</small></td>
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
              : '新建话题后记录背景、用途与预期成果，可邀请一名同学协作选材预算，再提交正式申报。'
          "
        >
          <button v-if="!query" class="button primary" @click="openCreate"><Plus />新建采购话题</button>
        </Empty>
        <div v-else class="panel-body muted" role="status">正在读取采购话题…</div>
        <Pager v-if="total > 15" :page="page" :size="15" :total="total" @update="page = $event" />
      </template>
    </section>

    <Dialog v-if="createOpen" title="新建采购话题" :busy="createBusy" wide @close="closeCreate">
      <form @submit.prevent="createTopic">
        <fieldset class="dialog-body form-grid" :disabled="createBusy">
          <label class="field wide">
            话题标题
            <input v-model="form.title" maxlength="140" required autofocus placeholder="例如：春季工坊开发板与传感器补充采购" />
          </label>
          <label class="field wide">
            背景
            <textarea v-model="form.background" rows="2" maxlength="4000" placeholder="说明当前情况与采购缘起。"></textarea>
          </label>
          <label class="field wide">
            用途与目的
            <textarea v-model="form.purpose" rows="2" maxlength="3200" required placeholder="说明采购物品的使用场景和目的。"></textarea>
          </label>
          <label class="field">
            预期成果
            <input v-model="form.expectedOutcome" maxlength="600" placeholder="例如：完成 20 套工坊教学套件" />
          </label>
          <label class="field">
            必要性
            <input v-model="form.necessity" maxlength="600" placeholder="现有条件为何无法满足（选填）" />
          </label>
          <label class="field">
            分类
            <select v-model="form.category">
              <option v-for="category in topicCategories" :key="category">{{ category }}</option>
            </select>
          </label>
          <label class="field">
            标签
            <input v-model="form.tags" maxlength="240" placeholder="以空格或逗号分隔，最多 20 个" />
          </label>
          <template v-if="remote">
            <label class="field">
              发起人
              <input :value="store.session?.user.displayName || ''" disabled />
            </label>
            <label class="field">
              负责人老师
              <select v-model="form.teacherId" required :disabled="teachersLoading">
                <option value="">{{ teachersLoading ? '正在读取老师账号…' : '请选择负责人老师' }}</option>
                <option v-for="teacher in teachers" :key="teacher.id" :value="teacher.id">
                  {{ teacher.displayName }}（@{{ teacher.username }}）
                </option>
              </select>
            </label>
            <small v-if="!teachersLoading && !teachers.length" class="wide">
              共享服务中暂无「负责人老师」账号，请老师先在系统设置中注册。
            </small>
          </template>
          <template v-else>
            <label class="field">
              发起人姓名
              <input v-model="form.author" maxlength="50" required placeholder="本机演练身份" />
            </label>
            <label class="field">
              负责人老师姓名
              <input v-model="form.teacher" maxlength="50" required placeholder="负责登记与指导的老师" />
            </label>
          </template>
          <p class="small wide">
            话题创建后进入独立详情页，可继续补充选材理由、预算说明、材料与备选商品（支持网购商品链接与参考图片），并邀请一名同学协同编辑与讨论。
          </p>
          <p v-if="createError" class="error wide" role="alert">{{ createError }}</p>
        </fieldset>
        <footer class="dialog-actions">
          <button type="button" class="button" :disabled="createBusy" @click="closeCreate">取消</button>
          <button class="button primary" :disabled="createBusy">
            {{ createBusy ? '正在创建…' : '创建话题并进入详情' }}
          </button>
        </footer>
      </form>
    </Dialog>
  </div>
</template>
