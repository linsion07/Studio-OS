<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Download,
  FileCheck2,
  History,
  Link2,
  LockKeyhole,
  MessageSquare,
  PencilLine,
  RefreshCw,
  Save,
  Send,
  UserPlus,
} from 'lucide-vue-next'
import { useWorkspace } from '../../store'
import Dialog from '../../ui/Dialog.vue'
import Pager from '../../ui/Pager.vue'
import DecisionDialog, { type Action } from './DecisionDialog.vue'
import Materials from './Materials.vue'
import {
  proposals,
  budget,
  money,
  moment,
  eventLabels,
  statusLabels,
  inviteLabels,
  roleLabels,
  type Detail,
  type Content,
  type Change,
  type Event as ProposalEvent,
  type Role,
  type ExportFormat,
} from './api'

const props = defineProps<{ id: string; review: boolean }>()
const store = useWorkspace()
const router = useRouter()
const role = ref<Role>(props.review ? 'teacher' : 'initiator')
const detail = shallowRef<Detail>()
const proposal = computed(() => detail.value?.proposal)
const draft = ref<Content>({ title: '', purpose: '', notes: '', projectId: '', materials: [] })
const author = ref(''),
  teacher = ref('')
const editing = ref(!props.id)
const busy = ref(false),
  loading = ref(false),
  processing = ref(false)
const error = ref(''),
  action = ref<Action>()
const eventPage = ref(1),
  section = ref<'details' | 'discussion' | 'history'>('details')
const reply = shallowRef<ProposalEvent>()
const message = ref(''),
  score = ref(0)
const preview = shallowRef<{ content: Content; revision: number; submitted: boolean }>()
const content = computed(() => (editing.value ? draft.value : (proposal.value?.content ?? draft.value)))
const accepted = computed(() => proposal.value?.partner?.status === 'accepted')
const editable = computed(() => ['draft', 'returned'].includes(proposal.value?.status ?? 'draft'))
const canEdit = computed(
  () => editable.value && (role.value === 'initiator' || (role.value === 'partner' && accepted.value)),
)
const editableLinks = computed(
  () =>
    ['schoolApproved', 'executing'].includes(proposal.value?.status ?? '') &&
    (role.value === 'initiator' || (role.value === 'partner' && accepted.value)),
)
const canExport = computed(() =>
  ['teacherApproved', 'schoolApproved', 'schoolRejected', 'executing', 'archived'].includes(
    proposal.value?.status ?? '',
  ),
)
const isConfirmed = computed(() =>
  role.value === 'partner' ? proposal.value?.partnerConfirmed : proposal.value?.authorConfirmed,
)
const canSubmit = computed(
  () =>
    proposal.value?.authorConfirmed &&
    (!accepted.value || proposal.value.partnerConfirmed) &&
    proposal.value.partner?.status !== 'pending',
)
const dirty = computed(
  () =>
    editing.value &&
    (proposal.value
      ? JSON.stringify(draft.value) !== JSON.stringify(proposal.value.content)
      : Boolean(
          author.value ||
          teacher.value ||
          draft.value.title ||
          draft.value.purpose ||
          draft.value.notes ||
          draft.value.materials.length ||
          draft.value.projectId,
        )),
)
const currentProject = computed(() => store.projects.find((p) => p.id === content.value.projectId))
const steps = ['准备提案', '确认与提交', '老师审批', '学校结果', '执行归档']
const step = computed(() => {
  const p = proposal.value
  if (!p) return 0
  if (editable.value) return p.authorConfirmed || p.partnerConfirmed ? 1 : 0
  if (['submitted', 'teacherRejected'].includes(p.status)) return 2
  if (['teacherApproved', 'schoolRejected'].includes(p.status)) return 3
  return 4
})
const events = computed(() => detail.value?.events ?? [])
const discussion = computed(() => events.value.filter((e) => ['comment', 'rating'].includes(e.kind)))
const lastFeedback = computed(() =>
  events.value.find((e) =>
    [
      'teacherReturned',
      'teacherRejected',
      'teacherApproved',
      'schoolReturned',
      'schoolRejected',
      'schoolApproved',
      'archived',
    ].includes(e.kind),
  ),
)
const task = computed(() => store.tasks.find((t) => t.id === proposal.value?.links.taskId))
const asset = computed(() => store.assets.find((a) => a.id === proposal.value?.links.assetId))
const executionProject = computed(() => store.projects.find((p) => p.id === proposal.value?.links.projectId))
const locked = computed(() => !editable.value || props.review)
const savedPath = ref('')
const draftId = crypto.randomUUID()
function leave() {
  if (busy.value || processing.value) return false
  return !dirty.value || window.confirm('当前修改尚未保存，确定离开吗？')
}
onBeforeRouteUpdate(leave)
onBeforeRouteLeave(leave)
function back() {
  void router.push({ name: props.review ? 'approvals' : 'proposals' })
}

async function load(page = 1) {
  if (!props.id || busy.value || loading.value) return
  loading.value = true
  error.value = ''
  try {
    const result = await proposals.read(props.id, page)
    if (
      props.review &&
      (!result.proposal.submittedRevision || ['returned', 'draft'].includes(result.proposal.status))
    ) {
      detail.value = undefined
      throw Error('提案正在修改，重新提交后可查看。')
    }
    detail.value = result
    eventPage.value = page
  } catch (cause) {
    error.value = String(cause)
  } finally {
    loading.value = false
  }
}
onMounted(() => load())
function edit() {
  if (!proposal.value || !canEdit.value) return
  draft.value = structuredClone(proposal.value.content)
  editing.value = true
  section.value = 'details'
  error.value = ''
}
function cancelEdit() {
  if (!props.id) {
    back()
    return
  }
  if (!leave()) return
  editing.value = false
  error.value = ''
}
function prompt(which: Action) {
  error.value = ''
  action.value = which
}
function closeAction() {
  action.value = undefined
  error.value = ''
}
function switchRole(next: Role) {
  if (busy.value || editing.value || next === role.value) return
  role.value = next
  message.value = ''
  reply.value = undefined
  score.value = 0
  error.value = ''
}
async function mutate(change: Change) {
  if (busy.value || processing.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await proposals.change(
      props.id || draftId,
      proposal.value?.version ?? 0,
      role.value,
      change,
    )
    detail.value = result
    editing.value = false
    action.value = undefined
    eventPage.value = 1
    if (change.type === 'comment' || change.type === 'rate') {
      message.value = ''
      reply.value = undefined
      score.value = 0
    } else {
      section.value = 'details'
    }
    if (change.type === 'removeInvite') role.value = 'initiator'
    if (change.type === 'create') {
      busy.value = false
      await router.replace({ name: 'proposals', query: { open: result.proposal.id } })
    } else if (
      (change.type === 'review' && change.decision === 'return') ||
      (change.type === 'recordSchool' && change.result === 'returned' && props.review)
    ) {
      busy.value = false
      back()
    }
    store.message(eventLabels[result.events[0].kind] + ' · 已保存')
  } catch (cause) {
    error.value = String(cause)
  } finally {
    busy.value = false
  }
}
function save() {
  const copy = JSON.parse(JSON.stringify(draft.value)) as Content
  const change: Change = props.id
    ? { type: 'save', content: copy }
    : { type: 'create', author: author.value, teacher: teacher.value, content: copy }
  void mutate(change)
}
function beginReply(item: ProposalEvent) {
  reply.value = item
  score.value = 0
}
function post() {
  if (score.value) void mutate({ type: 'rate', score: score.value, body: message.value })
  else void mutate({ type: 'comment', body: message.value, replyTo: reply.value?.version ?? null })
}
async function showRevision(event: ProposalEvent) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const submitted = event.kind === 'submitted'
    const content = await proposals.snapshot(props.id, event.revision, submitted)
    preview.value = { content, revision: event.revision, submitted }
  } catch (cause) {
    error.value = String(cause)
  } finally {
    busy.value = false
  }
}
async function exportFile(format: ExportFormat) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  savedPath.value = ''
  try {
    const context = await proposals.exportContext(props.id)
    const generator = await import('./export')
    const bytes = await generator.generate(context, format)
    const name = '工作室申请表_' + context.locked.content.title + '_V' + context.locked.revision
    const path = await proposals.saveExport(format, name, bytes)
    if (path) {
      savedPath.value = path
      store.message('申请表已保存')
    }
  } catch (cause) {
    error.value = String(cause)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <header class="page-header proposal-heading">
    <div class="row">
      <button class="icon-button" :disabled="busy" aria-label="返回提案列表" @click="back">
        <ArrowLeft />
      </button>
      <div class="grow">
        <h1>{{ id ? (review ? '老师审批' : '提案详情') : '新建提案' }}</h1>
        <p v-if="proposal">第 {{ proposal.revision }} 版 · {{ moment(proposal.updatedAt) }} 更新</p>
        <p v-else-if="!id">先保存想法，随后可邀请伙伴参与选材和讨论。</p>
      </div>
      <span v-if="proposal" class="tag" :class="proposal.status">{{ statusLabels[proposal.status] }}</span>
    </div>
    <div v-if="proposal && !editing" class="row wrap">
      <span class="small">本机角色</span>
      <div v-if="!review" class="seg">
        <button :aria-pressed="role === 'initiator'" :disabled="busy" @click="switchRole('initiator')">
          发起人
        </button>
        <button
          v-if="proposal.partner"
          :aria-pressed="role === 'partner'"
          :disabled="busy"
          @click="switchRole('partner')"
        >
          协作者
        </button>
      </div>
      <span v-else class="tag accent">负责人老师 · {{ proposal.teacher }}</span>
      <button class="icon-button" aria-label="刷新提案" :disabled="busy || loading" @click="load()">
        <RefreshCw />
      </button>
    </div>
  </header>
  <p v-if="error && !action" class="error" role="alert">{{ error }}</p>
  <p v-if="loading && !proposal" role="status">正在读取提案…</p>
  <template v-if="!id || proposal">
    <ol class="panel workflow" aria-label="审批进度">
      <li
        v-for="(label, i) in steps"
        :key="label"
        :class="{ active: step === i, complete: i < step || proposal?.status === 'archived' }"
        :aria-current="step === i ? 'step' : undefined"
      >
        <span class="stage-dot"><Check v-if="i < step || proposal?.status === 'archived'" :size="12" /></span
        >{{ label }}
        <ChevronRight v-if="i < steps.length - 1" :size="15" />
      </li>
    </ol>
    <div class="proposal-columns">
      <div class="proposal-content">
        <section v-if="proposal && !editing" class="panel">
          <div class="proposal-title">
            <div class="row wrap">
              <span v-if="locked" class="tag"><LockKeyhole :size="12" />提交版已锁定</span
              ><small v-if="currentProject">{{ currentProject.name }}</small>
            </div>
            <h2>{{ proposal.content.title }}</h2>
            <div class="row wrap small">
              <span>发起人 · {{ proposal.author }}</span
              ><span v-if="proposal.partner"
                >{{ proposal.partner.name }} · {{ inviteLabels[proposal.partner.status] }}</span
              ><span>负责人 · {{ proposal.teacher }}</span>
            </div>
          </div>
          <nav class="proposal-nav detail-tabs" aria-label="提案内容">
            <button :aria-pressed="section === 'details'" @click="section = 'details'">
              <FileCheck2 />申请内容
            </button>
            <button :aria-pressed="section === 'discussion'" @click="section = 'discussion'">
              <MessageSquare />讨论与评价
            </button>
            <button :aria-pressed="section === 'history'" @click="section = 'history'">
              <History />流程与版本
            </button>
          </nav>
          <template v-if="section === 'details'">
            <div class="proposal-copy">
              <h3>用途与申请依据</h3>
              <p>{{ proposal.content.purpose || '待补充' }}</p>
              <template v-if="proposal.content.notes"
                ><h3>补充说明</h3>
                <p>{{ proposal.content.notes }}</p></template
              >
            </div>
            <Materials :items="proposal.content.materials" :editable="false" />
          </template>
          <template v-else-if="section === 'discussion'">
            <form v-if="canEdit" class="proposal-copy" @submit.prevent="post">
              <div v-if="reply" class="row">
                <small class="grow">回复 {{ reply.name }} · {{ reply.note.slice(0, 50) }}</small
                ><button type="button" class="text-button" @click="reply = undefined">取消回复</button>
              </div>
              <textarea
                v-model="message"
                aria-label="讨论内容"
                :placeholder="score ? '记录选材或预算评价（选填）' : '讨论采购原因、材料规格或替代方案…'"
                :maxlength="score ? 600 : 1600"
                :required="!score"
                rows="3"
              ></textarea>
              <div class="row wrap">
                <select v-model="score" aria-label="评价分数" :disabled="!!reply">
                  <option :value="0">普通评论</option>
                  <option v-for="n in 5" :key="n" :value="n">评价 · {{ n }} 分</option>
                </select>
                <span class="grow"></span
                ><button class="button primary" :disabled="busy || (!score && !message.trim())">
                  <Send />{{ score ? '发表评价' : reply ? '发送回复' : '发表评论' }}
                </button>
              </div>
            </form>
            <div v-for="item in discussion" :key="item.version" class="proposal-comment">
              <div class="row wrap">
                <b>{{ item.name }}</b
                ><span class="tag">{{ roleLabels[item.actor] }}</span
                ><small>#{{ item.version }} · {{ moment(item.at) }}</small>
                <span v-if="item.score" class="tag warn">{{ item.score }} / 5 分</span>
                <button
                  v-if="canEdit && item.kind === 'comment'"
                  class="text-button"
                  @click="beginReply(item)"
                >
                  回复
                </button>
              </div>
              <small v-if="item.replyTo"
                >回复 #{{ item.replyTo }}
                {{ events.find((e) => e.version === item.replyTo)?.note.slice(0, 60) }}</small
              >
              <p>{{ item.note }}</p>
            </div>
            <p v-if="!discussion.length" class="panel-body muted">本页暂无讨论记录。</p>
          </template>
          <ol v-else class="proposal-history">
            <li v-for="item in events" :key="item.version">
              <div class="row wrap">
                <b>{{ eventLabels[item.kind] }}</b
                ><span class="tag">第 {{ item.revision }} 版</span>
                <small>{{ item.name }} · {{ moment(item.at) }}</small>
                <button
                  v-if="['created', 'saved', 'submitted'].includes(item.kind)"
                  class="text-button"
                  :disabled="busy"
                  @click="showRevision(item)"
                >
                  {{ item.kind === 'submitted' ? '查看锁定版' : '查看版本' }}
                </button>
              </div>
              <small v-if="item.decisionDate">{{ item.decisionDate }}　{{ item.reference }}</small>
              <p v-if="item.note || item.score">
                {{ item.score ? item.score + ' / 5 分 · ' : '' }}{{ item.note }}
              </p>
            </li>
          </ol>
          <Pager
            v-if="section !== 'details' && detail && detail.eventCount > 50"
            :page="eventPage"
            :size="50"
            :total="detail.eventCount"
            @update="load"
          />
        </section>
        <form v-if="editing" class="panel" id="proposal-editor" @submit.prevent="save">
          <div class="panel-head">
            <h2>申请信息</h2>
            <small>{{ id ? '修改后需要重新确认' : '草稿可稍后补充' }}</small>
          </div>
          <fieldset class="proposal-copy form-grid" :disabled="busy">
            <label class="field wide"
              >提案标题<input
                v-model.trim="draft.title"
                maxlength="140"
                required
                placeholder="例如，购入工作台用桦木多层板"
            /></label>
            <template v-if="!id">
              <label class="field"
                >发起人<input v-model.trim="author" required maxlength="50" placeholder="姓名"
              /></label>
              <label class="field"
                >负责人老师<input v-model.trim="teacher" required maxlength="50" placeholder="姓名"
              /></label>
            </template>
            <label class="field wide"
              >关联项目<select v-model="draft.projectId">
                <option value="">独立提案</option>
                <option v-for="p in store.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select></label
            >
            <label class="field wide"
              >用途与申请依据<textarea
                v-model="draft.purpose"
                rows="3"
                maxlength="3200"
                placeholder="说明使用场景、采购理由和预期效果，确认前填写。"
              ></textarea>
            </label>
            <label class="field wide"
              >补充说明<textarea
                v-model="draft.notes"
                rows="2"
                maxlength="1800"
                placeholder="选材依据、交付时间或其他说明"
              ></textarea>
            </label>
          </fieldset>
          <Materials
            :items="draft.materials"
            :editable="true"
            @update="draft.materials = $event"
            @processing="processing = $event"
          />
        </form>
      </div>
      <aside class="proposal-rail" aria-label="提案操作">
        <section class="panel">
          <div class="proposal-budget">
            <span class="small">申请预算 · 人民币</span>
            <strong class="tabular">¥{{ money(budget(content)) }}</strong>
            <small
              >{{ content.materials.filter((m) => !m.alternative).length }} 项采用　{{
                content.materials.filter((m) => m.alternative).length
              }}
              项备选</small
            >
          </div>
          <div v-if="editing" class="rail-actions">
            <button
              class="button primary"
              type="submit"
              form="proposal-editor"
              :disabled="busy || processing"
            >
              <Save />{{ processing ? '处理图片…' : id ? '保存修改' : '保存草稿' }}
            </button>
            <button class="button" :disabled="busy || processing" @click="cancelEdit">取消</button>
          </div>
          <template v-else-if="proposal">
            <div class="signatures">
              <div class="row">
                <b class="grow">{{ proposal.author }}</b
                ><small>{{ proposal.authorConfirmed ? '已确认' : '待确认' }}</small>
              </div>
              <div v-if="proposal.partner" class="row">
                <b class="grow">{{ proposal.partner.name }}</b
                ><small>{{
                  accepted
                    ? proposal.partnerConfirmed
                      ? '已确认'
                      : '待确认'
                    : inviteLabels[proposal.partner.status]
                }}</small>
              </div>
              <small v-else>个人提案 · 发起人确认后可提交</small>
            </div>
            <div v-if="editable && !review" class="rail-actions">
              <button v-if="canEdit" class="button" :disabled="busy" @click="edit">
                <PencilLine />编辑提案
              </button>
              <button
                v-if="role === 'initiator' && !proposal.partner"
                class="button"
                :disabled="busy"
                @click="prompt('invite')"
              >
                <UserPlus />邀请伙伴
              </button>
              <button
                v-if="role === 'initiator' && proposal.partner"
                class="text-button"
                :disabled="busy"
                @click="prompt('removeInvite')"
              >
                撤销协作关系
              </button>
              <button
                v-if="role === 'partner' && proposal.partner?.status === 'pending'"
                class="button primary"
                :disabled="busy"
                @click="prompt('respondInvite')"
              >
                响应邀请
              </button>
              <button
                v-if="canEdit && !isConfirmed"
                class="button primary"
                :disabled="busy || proposal.partner?.status === 'pending'"
                @click="prompt('confirm')"
              >
                <Check />确认本版
              </button>
              <button
                v-if="role === 'initiator'"
                class="button"
                :class="{ primary: canSubmit }"
                :disabled="busy || !canSubmit"
                @click="prompt('submit')"
              >
                <Send />提交老师
              </button>
              <small v-if="proposal.partner?.status === 'pending'"
                >在本机切换到协作者，响应邀请后继续。</small
              >
              <small v-else-if="!proposal.content.purpose.trim()">请在编辑提案中补充用途与申请依据。</small>
            </div>
            <div v-if="review && proposal.status === 'submitted'" class="rail-actions">
              <button class="button primary" :disabled="busy" @click="prompt('review')">
                <FileCheck2 />审批此版本
              </button>
            </div>
            <div v-if="!review && proposal.status === 'submitted'" class="rail-actions">
              <RouterLink class="button" :to="{ name: 'approvals', query: { open: id } }"
                >进入老师审批 <ChevronRight :size="14"
              /></RouterLink>
            </div>
            <div v-if="canExport" class="rail-actions">
              <h3>正式申请材料</h3>
              <div class="row wrap">
                <button class="button" :disabled="busy" @click="exportFile('docx')"><Download />Word</button
                ><button class="button" :disabled="busy" @click="exportFile('pdf')"><Download />PDF</button>
              </div>
              <small v-if="savedPath">已保存至 {{ savedPath }}</small>
              <button
                v-if="proposal.status === 'teacherApproved' && role !== 'partner'"
                class="button primary"
                :disabled="busy"
                @click="prompt('recordSchool')"
              >
                登记学校结果
              </button>
            </div>
          </template>
        </section>
        <section v-if="lastFeedback && !editing" class="panel">
          <div class="panel-head">
            <h2>{{ eventLabels[lastFeedback.kind] }}</h2>
          </div>
          <div class="proposal-copy">
            <p>{{ lastFeedback.note || '已同意本次申请。' }}</p>
            <small
              >{{ lastFeedback.name }} · {{ lastFeedback.decisionDate || moment(lastFeedback.at) }}
              {{ lastFeedback.reference }}</small
            >
          </div>
        </section>
        <section
          v-if="proposal && ['schoolApproved', 'executing', 'archived'].includes(proposal.status)"
          class="panel"
        >
          <div class="panel-head">
            <h2>执行与归档</h2>
            <button v-if="editableLinks" class="text-button" :disabled="busy" @click="prompt('updateLinks')">
              <Link2 />关联记录
            </button>
          </div>
          <div class="proposal-copy">
            <RouterLink
              v-if="executionProject"
              :to="{ name: 'projects', query: { open: executionProject.id } }"
              >项目 · {{ executionProject.name }}</RouterLink
            >
            <RouterLink v-if="task" :to="{ name: 'tasks', query: { open: task.id } }"
              >待办 · {{ task.name }}</RouterLink
            >
            <RouterLink v-if="asset" :to="{ name: 'assets', query: { open: asset.id } }"
              >实体资产 · {{ asset.name }}</RouterLink
            >
            <small v-if="!task && !asset">尚未关联执行待办或实体资产。</small>
            <small>NAS · {{ proposal.links.nasPath || '未登记' }}</small>
            <button
              v-if="role === 'initiator' && proposal.status === 'schoolApproved'"
              class="button primary"
              :disabled="busy"
              @click="prompt('start')"
            >
              开始执行
            </button>
            <button
              v-if="role === 'initiator' && proposal.status === 'executing'"
              class="button primary"
              :disabled="busy"
              @click="prompt('archive')"
            >
              完成并归档
            </button>
          </div>
        </section>
      </aside>
    </div>
  </template>
  <DecisionDialog
    v-if="action && proposal"
    :action="action"
    :proposal="proposal"
    :busy="busy"
    :error="error"
    @close="closeAction"
    @apply="mutate"
  />
  <Dialog
    v-if="preview"
    :title="'第 ' + preview.revision + ' 版 · ' + (preview.submitted ? '提交快照' : '修改历史')"
    @close="preview = undefined"
  >
    <div class="proposal-copy">
      <h2>{{ preview.content.title }}</h2>
      <p>{{ preview.content.purpose }}</p>
      <p>{{ preview.content.notes }}</p>
      <b>预算 ¥{{ money(budget(preview.content)) }}</b>
      <div v-for="(m, i) in preview.content.materials" :key="i" class="proposal-comment">
        <b>{{ m.name }} {{ m.alternative ? '（备选）' : '' }}</b
        ><small
          >{{ m.specification }} · {{ m.quantityMilli / 1000 }} {{ m.unit }} × ¥{{
            money(m.priceCents)
          }}</small
        >
        <small v-if="m.url">{{ m.url }}</small><img v-if="m.image" :src="m.image" :alt="m.name" width="120" />
      </div>
    </div>
  </Dialog>
</template>
