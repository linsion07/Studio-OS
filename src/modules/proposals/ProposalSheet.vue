<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Cloud,
  Download,
  FileCheck2,
  FileText,
  History,
  Laptop,
  LockKeyhole,
  MessageSquare,
  PencilLine,
  RefreshCw,
  Save,
  Send,
  Star,
  UserPlus,
} from 'lucide-vue-next'
import { useWorkspace } from '../../store'
import Dialog from '../../ui/Dialog.vue'
import Pager from '../../ui/Pager.vue'
import type { Asset, AssetHistoryEntry } from '../../types'
import { categoryKind, quantityText } from '../../types'
import DecisionDialog, { type Action } from './DecisionDialog.vue'
import Materials from './Materials.vue'
import PdfPreviewDialog from './PdfPreviewDialog.vue'
import { useProposalRepository } from './repository'
import {
  budget,
  alternativesTotal,
  changeTypeLabels,
  eventLabels,
  inviteLabels,
  money,
  moment,
  roleLabels,
  statusLabels,
  subtotal,
  topicCategories,
  type Change,
  type Content,
  type Detail,
  type Event as ProposalEvent,
  type ExportFormat,
  type InboundItem,
  type Proposal,
  type Role,
} from './api'

const props = defineProps<{ id: string }>()
const store = useWorkspace()
const repo = useProposalRepository()
const router = useRouter()
const remote = computed(() => Boolean(store.session))
const detail = shallowRef<Detail>()
const proposal = computed(() => detail.value?.proposal)
const loading = ref(false)
const busy = ref(false)
const processing = ref(false)
const error = ref('')
const action = ref<Action>()
const localRole = ref<Role>('initiator')
const eventPage = ref(1)
const section = ref<'details' | 'discussion' | 'timeline'>('details')
const editing = ref(false)
const draft = ref<Content>(blankContent())
const tagText = ref('')
const reply = shallowRef<ProposalEvent>()
const message = ref('')
const score = ref(0)
const preview = shallowRef<{ content: Content; revision: number; submitted: boolean }>()
const savedPath = ref('')
const formalSaved = ref('')
const exportError = ref('')
const savingExport = ref(false)
const pdfPreview = shallowRef<{
  title: string
  filename: string
  draft: boolean
  pages: string[]
  bytes: Uint8Array
}>()

function blankContent(): Content {
  return {
    title: '',
    background: '',
    purpose: '',
    necessity: '',
    selectionRationale: '',
    expectedOutcome: '',
    budgetNote: '',
    notes: '',
    category: topicCategories[0],
    tags: [],
    favorite: false,
    projectId: '',
    materials: [],
  }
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

const remoteRole = computed<Role | null>(() => {
  const p = proposal.value
  const user = store.session?.user
  if (!p || !user) return null
  if (p.authorId && p.authorId === user.id) return 'initiator'
  if (p.partner?.accountId && p.partner.accountId === user.id) return 'partner'
  if (p.teacherId && p.teacherId === user.id) return 'teacher'
  return null
})
const role = computed<Role | null>(() => (remote.value ? remoteRole.value : localRole.value))
const accepted = computed(() => proposal.value?.partner?.status === 'accepted')
const editable = computed(() => ['draft', 'returned'].includes(proposal.value?.status ?? 'draft'))
const isMember = computed(
  () => role.value === 'initiator' || (role.value === 'partner' && accepted.value),
)
const canEdit = computed(() => editable.value && isMember.value)
const canFavorite = computed(() => Boolean(proposal.value) && isMember.value && !editing.value)
const canPost = computed(
  () => Boolean(proposal.value) && proposal.value?.status !== 'archived' && isMember.value && !editing.value,
)
const canConfirm = computed(
  () =>
    editable.value &&
    isMember.value &&
    !isConfirmed.value &&
    proposal.value?.partner?.status !== 'pending',
)
const isConfirmed = computed(() =>
  role.value === 'partner' ? proposal.value?.partnerConfirmed : proposal.value?.authorConfirmed,
)
const canSubmit = computed(
  () =>
    role.value === 'initiator' &&
    Boolean(proposal.value?.authorConfirmed) &&
    (!accepted.value || Boolean(proposal.value?.partnerConfirmed)) &&
    proposal.value?.partner?.status !== 'pending',
)
const canRespondInvite = computed(
  () => editable.value && role.value === 'partner' && proposal.value?.partner?.status === 'pending',
)
const canReview = computed(() => proposal.value?.status === 'submitted' && role.value === 'teacher')
const canRecordSchool = computed(
  () =>
    proposal.value?.status === 'teacherApproved' &&
    (role.value === 'initiator' || role.value === 'teacher'),
)
const canStart = computed(() => proposal.value?.status === 'schoolApproved' && isMember.value)
const canAccept = computed(() => proposal.value?.status === 'executing' && isMember.value)
const canArchive = computed(() => proposal.value?.status === 'accepted' && isMember.value)
const canExport = computed(() => !remote.value || role.value !== null)
const formalAllowed = computed(() =>
  ['teacherApproved', 'schoolApproved', 'schoolRejected', 'executing', 'accepted', 'archived'].includes(
    proposal.value?.status ?? '',
  ),
)
const submitHint = computed(() => {
  const p = proposal.value
  if (!p) return ''
  if (p.partner?.status === 'pending') return '等待协作者响应邀请，或撤销邀请。'
  if (accepted.value && !p.partnerConfirmed) return '等待协作者确认当前版本。'
  if (!p.authorConfirmed) return '发起人确认当前版本后可提交老师审批。'
  if (!p.content.purpose.trim()) return '请先补充用途与目的。'
  if (canSubmit.value) return '当前版本已满足提交条件，提交后将锁定版本。'
  return '需由发起人提交；当前为演练角色。'
})
const content = computed(() => (editing.value ? draft.value : (proposal.value?.content ?? draft.value)))
const dirty = computed(() => {
  if (!editing.value || !proposal.value) return false
  const copy = { ...draft.value, tags: parseTags(tagText.value) }
  return JSON.stringify(copy) !== JSON.stringify(proposal.value.content)
})
const steps = ['准备与讨论', '确认与申报', '老师审批', '学校结果', '采购执行', '到货验收归档']
const step = computed(() => {
  const p = proposal.value
  if (!p) return 0
  switch (p.status) {
    case 'draft':
    case 'returned':
    case 'teacherRejected':
      return p.authorConfirmed || p.partnerConfirmed ? 1 : 0
    case 'submitted':
      return 2
    case 'teacherApproved':
    case 'schoolRejected':
      return 3
    case 'schoolApproved':
    case 'executing':
      return 4
    case 'accepted':
      return 5
    case 'archived':
      return 6
    default:
      return 0
  }
})
const events = computed(() => detail.value?.events ?? [])
const discussion = computed(() => events.value.filter((event) => ['comment', 'rating'].includes(event.kind)))
const lastFeedback = computed(() =>
  events.value.find((event) =>
    [
      'teacherReturned',
      'teacherRejected',
      'teacherApproved',
      'schoolReturned',
      'schoolRejected',
      'schoolApproved',
      'accepted',
      'archived',
    ].includes(event.kind),
  ),
)
const latestEvents = computed(() => events.value.slice(0, 3))
const conversationAllowed = computed(() => Boolean(proposal.value) && proposal.value?.status !== 'archived')

function leave() {
  if (busy.value || processing.value) return false
  return !dirty.value || window.confirm('当前修改尚未保存，确定离开吗？')
}
onBeforeRouteUpdate(leave)
onBeforeRouteLeave(leave)

let request = 0
async function load(page = 1) {
  if (!props.id) return
  const key = ++request
  loading.value = true
  error.value = ''
  try {
    const result = await repo.value.read(props.id, page)
    if (key !== request) return
    detail.value = result
    eventPage.value = page
  } catch (cause) {
    if (key === request) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (key === request) loading.value = false
  }
}

watch(
  () => props.id,
  () => {
    detail.value = undefined
    editing.value = false
    action.value = undefined
    pdfPreview.value = undefined
    preview.value = undefined
    error.value = ''
    savedPath.value = ''
    formalSaved.value = ''
    exportError.value = ''
    localRole.value = 'initiator'
    section.value = 'details'
    eventPage.value = 1
    void load()
  },
  { immediate: true },
)
watch(
  () => store.session?.token,
  () => {
    detail.value = undefined
    editing.value = false
    void load()
  },
)

function back() {
  void router.push({ name: 'materials' })
}
function edit() {
  if (!proposal.value || !canEdit.value) return
  draft.value = structuredClone(proposal.value.content)
  tagText.value = proposal.value.content.tags.join(' ')
  editing.value = true
  section.value = 'details'
  error.value = ''
}
function cancelEdit() {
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
  if (remote.value || busy.value || editing.value || next === localRole.value) return
  localRole.value = next
  message.value = ''
  reply.value = undefined
  score.value = 0
  error.value = ''
}
function toggleFavorite() {
  if (!proposal.value || !canFavorite.value || busy.value) return
  void mutate({ type: 'favorite', favorite: !proposal.value.content.favorite })
}

async function applyInboundLocally(p: Proposal, items: InboundItem[]) {
  const now = Date.now()
  const actor = store.session?.user.displayName ?? p.author
  for (const item of items) {
    if (item.mode === 'skip') continue
    const material = p.content.materials[item.materialIndex]
    if (!material) continue
    const quantity = item.quantityMilli > 0 ? item.quantityMilli : material.quantityMilli
    if (item.mode === 'new') {
      const key = `${p.id}:${item.materialIndex}`
      const id = `asset-${p.id}-${item.materialIndex}`
      if (store.assets.some((asset) => asset.id === id || asset.inboundKey === key)) continue
      const category = item.category.trim() || '耗材'
      const description = [
        material.specification && '规格：' + material.specification,
        material.model && '型号：' + material.model,
      ]
        .filter(Boolean)
        .join(' ')
      const history: AssetHistoryEntry[] = [
        {
          id: `h-${now}-${item.materialIndex}`,
          at: now,
          kind: 'inbound',
          note: `采购验收入库 · ${p.applicationNo || p.id} · 数量 ${quantityText(quantity)} ${material.unit}`,
          actor,
          proposalId: p.id,
          materialIndex: item.materialIndex,
          deltaMilli: quantity,
        },
      ]
      const asset: Asset = {
        id,
        assetNo: `AST-${new Date(now).toISOString().slice(0, 10).replace(/-/g, '')}-R${String(now).slice(-4)}${item.materialIndex}`,
        name: item.name.trim() || material.name,
        kind: categoryKind(category),
        category,
        tags: '',
        version: '',
        description,
        location: item.location.trim(),
        github: '',
        nas: '',
        projectId: '',
        quantityMilli: quantity,
        unit: material.unit,
        minStockMilli: 0,
        status: 'in_stock',
        purchaseSource: `采购申请 ${p.applicationNo || p.id}`,
        proposalId: p.id,
        inboundKey: key,
        createdAt: now,
        updatedAt: now,
        history,
      }
      await store.save('asset', asset)
    } else if (item.mode === 'increment') {
      const asset = store.assets.find((current) => current.id === item.assetId)
      if (!asset) {
        store.message('所选资产在本机资产库中不存在，已跳过增加库存')
        continue
      }
      if (
        asset.history.some(
          (entry) => entry.proposalId === p.id && entry.materialIndex === item.materialIndex,
        )
      )
        continue
      const entry: AssetHistoryEntry = {
        id: `h-${now}-${item.materialIndex}`,
        at: now,
        kind: 'inbound',
        note: `采购验收入库（增加库存） · ${p.applicationNo || p.id} · 数量 +${quantityText(quantity)} ${material.unit}`,
        actor,
        proposalId: p.id,
        materialIndex: item.materialIndex,
        deltaMilli: quantity,
      }
      await store.save('asset', {
        ...asset,
        quantityMilli: asset.quantityMilli + quantity,
        status: asset.status === 'consumed' ? 'in_stock' : asset.status,
        purchaseSource: asset.purchaseSource || `采购申请 ${p.applicationNo || p.id}`,
        proposalId: asset.proposalId || p.id,
        updatedAt: now,
        history: [...asset.history, entry].slice(-100),
      })
    }
  }
}

async function mutate(change: Change) {
  if (busy.value || processing.value) return
  busy.value = true
  error.value = ''
  try {
    const actorRole = role.value
    if (!actorRole) throw Error('当前账号不是该话题成员，不能执行此操作')
    const result = await repo.value.change(props.id, proposal.value?.version ?? 0, actorRole, change)
    detail.value = result
    editing.value = false
    action.value = undefined
    eventPage.value = 1
    if (change.type === 'comment' || change.type === 'rate') {
      message.value = ''
      reply.value = undefined
      score.value = 0
    }
    if (change.type === 'removeInvite') localRole.value = 'initiator'
    if (change.type === 'accept') {
      if (remote.value) await applyInboundLocally(result.proposal, (change as Extract<Change, { type: 'accept' }>).items)
      else await store.load()
    }
    const latest = result.events[0]
    store.message((latest ? eventLabels[latest.kind] ?? latest.kind : '已保存') + ' · 已保存')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    busy.value = false
  }
}

function save() {
  if (!proposal.value) return
  const copy = { ...draft.value, tags: parseTags(tagText.value) }
  const payload = JSON.parse(JSON.stringify(copy)) as Content
  void mutate({ type: 'save', content: payload })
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
  if (busy.value || !proposal.value) return
  busy.value = true
  error.value = ''
  try {
    const submitted = event.kind === 'submitted'
    const snapshot = await repo.value.snapshot(props.id, event.revision, submitted)
    preview.value = { content: snapshot, revision: event.revision, submitted }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    busy.value = false
  }
}

function exportName(contextDraft: boolean, locked: Proposal) {
  const title = (locked.content.title || '未命名').replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 24)
  return (
    (contextDraft ? '采购申请草稿' : '采购申请') +
    '_' +
    (locked.applicationNo || locked.id) +
    '_' +
    title +
    '_V' +
    locked.revision
  )
}

async function exportFile(format: ExportFormat, draft: boolean) {
  if (busy.value || savingExport.value) return
  busy.value = true
  error.value = ''
  savedPath.value = ''
  formalSaved.value = ''
  try {
    const context = await repo.value.exportContext(props.id, draft)
    const generator = await import('./export')
    const result = await generator.generate(context, format, {
      school: store.settings.school,
      studio: store.settings.studio,
      logo: store.settings.logo,
      template: store.settings.pdfTemplate,
    })
    const filename = exportName(context.draft, context.locked)
    if (format === 'pdf') {
      exportError.value = ''
      savedPath.value = ''
      pdfPreview.value = {
        title: context.draft ? '草稿 PDF 预览' : '正式采购申请 PDF 预览',
        filename,
        draft: context.draft,
        pages: result.pages,
        bytes: result.bytes,
      }
    } else {
      savingExport.value = true
      try {
        const path = await repo.value.saveExport('docx', filename, result.bytes)
        if (path) {
          formalSaved.value = path
          store.message('Word 文档已保存')
        }
      } finally {
        savingExport.value = false
      }
    }
  } catch (cause) {
    const text = cause instanceof Error ? cause.message : String(cause)
    if (pdfPreview.value) exportError.value = text
    else error.value = text
  } finally {
    busy.value = false
  }
}

async function savePdf() {
  if (!pdfPreview.value || savingExport.value) return
  savingExport.value = true
  exportError.value = ''
  const current = pdfPreview.value
  const target = current
  try {
    const path = await repo.value.saveExport('pdf', current.filename, current.bytes)
    if (path) {
      savedPath.value = path
      exportError.value = ''
      store.message(current.draft ? '草稿 PDF 已保存' : '正式 PDF 已保存')
    }
  } catch (cause) {
    exportError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (pdfPreview.value === target) savingExport.value = false
  }
}

function closePdfPreview() {
  if (savingExport.value) return
  pdfPreview.value = undefined
  exportError.value = ''
}
</script>

<template>
  <div class="page proposals sheet-page">
    <header class="page-header proposal-heading">
      <div class="row grow">
        <button class="icon-button" :disabled="busy" aria-label="返回物料材料列表" @click="back">
          <ArrowLeft />
        </button>
        <div class="grow">
          <h1>{{ proposal ? proposal.content.title : loading ? '正在读取采购话题…' : '采购话题详情' }}</h1>
          <p v-if="proposal">
            {{ proposal.applicationNo || proposal.id }} · 第 {{ proposal.revision }} 版 ·
            {{ moment(proposal.updatedAt) }} 更新
          </p>
          <p v-else>采购话题准备、协同编辑、审批、采购执行与资产入库的完整流程。</p>
        </div>
        <span v-if="proposal" class="tag" :class="proposal.status">{{ statusLabels[proposal.status] }}</span>
      </div>
      <div v-if="proposal && !editing" class="row wrap heading-actions">
        <template v-if="remote && store.session">
          <span class="tag accent"><Cloud :size="12" />共享协作</span>
          <small>{{ store.session.user.displayName }} · {{ role ? roleLabels[role] : '只读访客' }}</small>
        </template>
        <template v-else>
          <small>本机演练角色</small>
          <div class="seg" aria-label="本机演练角色切换">
            <button type="button" :aria-pressed="localRole === 'initiator'" :disabled="busy" @click="switchRole('initiator')">
              发起人
            </button>
            <button type="button" :aria-pressed="localRole === 'partner'" :disabled="busy" @click="switchRole('partner')">
              协作者
            </button>
            <button type="button" :aria-pressed="localRole === 'teacher'" :disabled="busy" @click="switchRole('teacher')">
              负责人老师
            </button>
          </div>
        </template>
        <button
          v-if="canFavorite"
          class="button"
          type="button"
          :class="{ primary: proposal.content.favorite }"
          :disabled="busy"
          :aria-label="proposal.content.favorite ? '取消收藏话题' : '收藏话题'"
          @click="toggleFavorite"
        >
          <Star :size="14" />{{ proposal.content.favorite ? '已收藏' : '收藏' }}
        </button>
        <button class="icon-button" aria-label="刷新话题" :disabled="busy || loading" @click="load(eventPage)">
          <RefreshCw />
        </button>
      </div>
    </header>

    <div v-if="!remote && proposal" class="panel context-bar local-note">
      <span class="mini-icon"><Laptop /></span>
      <span class="detail-label grow">
        <b>本机演练模式（非多人协作）</b>
        <small>
          话题、审批与讨论保存在本机 SQLite；上方角色切换仅用于演练流程，不验证真实账号权限。真实多人协作请在「系统设置」登录共享 FastAPI 服务。
        </small>
      </span>
      <span class="tag warn">仅本机</span>
    </div>

    <p v-if="error && !action && !editing" class="error" role="alert">{{ error }}</p>
    <div v-if="loading && !proposal" class="panel panel-body muted" role="status">正在读取采购话题…</div>
    <section v-else-if="!proposal && error" class="panel">
      <div class="empty">
        <strong>无法读取采购话题</strong><span>{{ error }}</span>
        <div class="row">
          <button class="button" type="button" @click="back">返回列表</button>
          <button class="button primary" type="button" :disabled="loading" @click="load(1)">重试</button>
        </div>
      </div>
    </section>

    <template v-else-if="proposal">
      <ol class="panel workflow" aria-label="采购流程进度">
        <li
          v-for="(label, i) in steps"
          :key="label"
          :class="{ active: step === i, complete: i < step || proposal.status === 'archived' }"
          :aria-current="step === i ? 'step' : undefined"
        >
          <span class="stage-dot"><Check v-if="i < step || proposal.status === 'archived'" :size="12" /></span
          >{{ label }}
          <ChevronRight v-if="i < steps.length - 1" :size="15" />
        </li>
      </ol>

      <div class="proposal-columns">
        <div class="proposal-content">
          <form v-if="editing" class="panel" id="proposal-editor" @submit.prevent="save">
            <div class="panel-head">
              <div>
                <h2>编辑采购方案</h2>
                <small>保存后生成新修订版本并清除当前确认；提交审批后退回修改可再次编辑。</small>
              </div>
            </div>
            <fieldset class="proposal-copy form-grid" :disabled="busy">
              <label class="field wide">
                话题标题
                <input v-model="draft.title" maxlength="140" required placeholder="例如：春季工坊开发板与传感器补充采购" />
              </label>
              <label class="field wide">
                背景
                <textarea v-model="draft.background" rows="2" maxlength="4000" placeholder="说明当前情况与采购缘起。"></textarea>
              </label>
              <label class="field wide">
                用途与目的
                <textarea v-model="draft.purpose" rows="3" maxlength="3200" required placeholder="说明使用场景、采购目的和用途。"></textarea>
              </label>
              <label class="field wide">
                必要性
                <textarea v-model="draft.necessity" rows="2" maxlength="3200" placeholder="说明为什么必须采购、现有条件为何无法满足。"></textarea>
              </label>
              <label class="field wide">
                选材理由
                <textarea
                  v-model="draft.selectionRationale"
                  rows="2"
                  maxlength="3200"
                  placeholder="说明选型、规格与备选商品对比后的选择依据。"
                ></textarea>
              </label>
              <label class="field">
                预期成果
                <textarea v-model="draft.expectedOutcome" rows="2" maxlength="3200" placeholder="采购完成后预期达成的成果。"></textarea>
              </label>
              <label class="field">
                预算说明
                <textarea v-model="draft.budgetNote" rows="2" maxlength="1600" placeholder="价格来源、运费、税费或预算测算说明。"></textarea>
              </label>
              <label class="field">
                分类
                <select v-model="draft.category">
                  <option v-for="category in topicCategories" :key="category">{{ category }}</option>
                </select>
              </label>
              <label class="field">
                标签
                <input v-model="tagText" maxlength="240" placeholder="以空格或逗号分隔，最多 20 个，每个不超过 24 字" />
              </label>
              <label class="field wide">
                其他说明
                <textarea v-model="draft.notes" rows="2" maxlength="1800" placeholder="交付时间、售后要求或其他补充说明（选填）。"></textarea>
              </label>
            </fieldset>
            <Materials
              :items="draft.materials"
              :editable="true"
              @update="draft.materials = $event"
              @processing="processing = $event"
            />
          </form>

          <section v-else class="panel">
            <div class="proposal-title">
              <div class="row wrap">
                <span v-if="!editable" class="tag"><LockKeyhole :size="12" />{{ proposal.status === 'archived' ? '已归档 · 只读' : '提交版本已锁定' }}</span>
                <span v-else class="tag warn">{{ proposal.status === 'returned' ? '已退回 · 可修改' : '草稿 · 可编辑' }}</span>
                <span v-if="proposal.content.favorite" class="tag accent"><Star :size="12" />已收藏</span>
                <span v-if="remote && !role" class="tag">只读访客</span>
              </div>
              <h2>{{ proposal.content.title }}</h2>
              <div class="row wrap small">
                <span>发起人 · {{ proposal.author }}</span>
                <span v-if="proposal.partner">{{ proposal.partner.name }} · {{ inviteLabels[proposal.partner.status] }}</span>
                <span>负责人老师 · {{ proposal.teacher }}</span>
                <span v-if="proposal.content.category">分类 · {{ proposal.content.category }}</span>
              </div>
              <div v-if="proposal.content.tags.length" class="row wrap">
                <span v-for="tag in proposal.content.tags" :key="tag" class="tag">#{{ tag }}</span>
              </div>
            </div>
            <nav class="proposal-nav detail-tabs" role="tablist" aria-label="话题内容">
              <button type="button" role="tab" :aria-selected="section === 'details'" :aria-pressed="section === 'details'" @click="section = 'details'">
                <FileCheck2 />方案与材料
              </button>
              <button type="button" role="tab" :aria-selected="section === 'discussion'" :aria-pressed="section === 'discussion'" @click="section = 'discussion'">
                <MessageSquare />讨论与评价 {{ discussion.length ? '(' + discussion.length + ')' : '' }}
              </button>
              <button type="button" role="tab" :aria-selected="section === 'timeline'" :aria-pressed="section === 'timeline'" @click="section = 'timeline'">
                <History />流程时间轴
              </button>
            </nav>

            <template v-if="section === 'details'">
              <div class="proposal-copy proposal-sections">
                <template v-if="proposal.content.background.trim()">
                  <h3>采购背景</h3>
                  <p>{{ proposal.content.background }}</p>
                </template>
                <h3>用途与目的</h3>
                <p>{{ proposal.content.purpose || '待补充' }}</p>
                <template v-if="proposal.content.necessity.trim()">
                  <h3>采购必要性</h3>
                  <p>{{ proposal.content.necessity }}</p>
                </template>
                <template v-if="proposal.content.selectionRationale.trim()">
                  <h3>选材理由</h3>
                  <p>{{ proposal.content.selectionRationale }}</p>
                </template>
                <template v-if="proposal.content.expectedOutcome.trim()">
                  <h3>预期成果</h3>
                  <p>{{ proposal.content.expectedOutcome }}</p>
                </template>
                <template v-if="proposal.content.budgetNote.trim()">
                  <h3>预算说明</h3>
                  <p>{{ proposal.content.budgetNote }}</p>
                </template>
                <template v-if="proposal.content.notes.trim()">
                  <h3>其他说明</h3>
                  <p>{{ proposal.content.notes }}</p>
                </template>
              </div>
              <Materials :items="proposal.content.materials" :editable="false" />
              <div v-if="proposal.inboundAssets.length" class="proposal-copy inbound-list">
                <h3>到货验收入库记录</h3>
                <div v-for="record in proposal.inboundAssets" :key="record.assetId + record.materialIndex" class="row wrap inbound-item">
                  <span class="tag good">{{ changeTypeLabels[record.mode] || record.mode }}</span>
                  <b class="grow">{{ record.name }}</b>
                  <span class="tabular">{{ quantityText(record.quantityMilli) }} {{ record.unit }}</span>
                  <RouterLink class="text-button" :to="{ name: 'assets', query: { open: record.assetId } }">
                    查看资产 <ChevronRight :size="13" />
                  </RouterLink>
                </div>
              </div>
            </template>

            <template v-else-if="section === 'discussion'">
              <form v-if="canPost" class="proposal-copy" @submit.prevent="post">
                <div v-if="reply" class="row">
                  <small class="grow">回复 {{ reply.name }} · {{ reply.note.slice(0, 50) }}</small>
                  <button type="button" class="text-button" @click="reply = undefined">取消回复</button>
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
                  <span class="grow"></span>
                  <button class="button primary" :disabled="busy || (!score && !message.trim())">
                    <Send />{{ score ? '发表评价' : reply ? '发送回复' : '发表评论' }}
                  </button>
                </div>
              </form>
              <p v-else-if="!conversationAllowed" class="panel-body muted">话题已归档，讨论记录只读。</p>
              <p v-else class="panel-body muted">
                {{ editable && proposal.partner?.status === 'pending' ? '接受邀请并等待发起人确认后可参与讨论。' : '当前角色不可发表评论或评价。' }}
              </p>
              <div v-for="item in discussion" :key="item.version" class="proposal-comment">
                <div class="row wrap">
                  <b>{{ item.name }}</b>
                  <span class="tag">{{ roleLabels[item.actor] }}</span>
                  <small>#{{ item.version }} · {{ moment(item.at) }}</small>
                  <span v-if="item.score" class="tag warn">{{ item.score }} / 5 分</span>
                  <button v-if="canPost && item.kind === 'comment'" type="button" class="text-button" @click="beginReply(item)">
                    回复
                  </button>
                </div>
                <small v-if="item.replyTo">
                  回复 #{{ item.replyTo }} {{ events.find((event) => event.version === item.replyTo)?.note.slice(0, 60) }}
                </small>
                <p>{{ item.note }}</p>
              </div>
              <p v-if="!discussion.length" class="panel-body muted">本页暂无讨论记录，发起人或协作者可在此讨论选材与预算。</p>
            </template>

            <template v-else>
              <ol class="proposal-history">
                <li v-for="item in events" :key="item.version">
                  <div class="row wrap">
                    <b>{{ eventLabels[item.kind] || item.kind }}</b>
                    <span class="tag">{{ statusLabels[item.status] || item.status }}</span>
                    <span class="tag">第 {{ item.revision }} 版</span>
                    <small>{{ item.name }} · {{ moment(item.at) }}</small>
                    <button
                      v-if="['created', 'saved', 'submitted'].includes(item.kind)"
                      type="button"
                      class="text-button"
                      :disabled="busy"
                      @click="showRevision(item)"
                    >
                      {{ item.kind === 'submitted' ? '查看锁定版' : '查看版本' }}
                    </button>
                  </div>
                  <small v-if="item.decisionDate">{{ item.decisionDate }}　{{ item.reference }}</small>
                  <small v-else-if="item.reference">批复编号：{{ item.reference }}</small>
                  <p v-if="item.note || item.score">
                    {{ item.score ? item.score + ' / 5 分 · ' : '' }}{{ item.note }}
                  </p>
                </li>
              </ol>
              <Pager
                v-if="detail && detail.eventCount > 50"
                :page="eventPage"
                :size="50"
                :total="detail.eventCount"
                @update="load"
              />
            </template>
          </section>
        </div>

        <aside class="proposal-rail" aria-label="话题操作与信息">
          <section class="panel">
            <div class="proposal-budget">
              <span class="small">申请预算 · 人民币</span>
              <strong class="tabular">¥{{ money(budget(content)) }}</strong>
              <small>
                {{ content.materials.filter((m) => !m.alternative).length }} 项采用
                <template v-if="content.materials.some((m) => m.alternative)">
                  · {{ content.materials.filter((m) => m.alternative).length }} 项备选（合计 ¥{{ money(alternativesTotal(content)) }}，未计入）
                </template>
              </small>
            </div>

            <div v-if="editing" class="rail-actions">
              <button class="button primary" type="submit" form="proposal-editor" :disabled="busy || processing">
                <Save />{{ processing ? '处理图片…' : '保存修改' }}
              </button>
              <button class="button" type="button" :disabled="busy || processing" @click="cancelEdit">取消编辑</button>
              <small>保存会生成新的修订版本并需要重新确认。</small>
            </div>

            <template v-else>
              <div class="signatures">
                <div class="row">
                  <b class="grow">{{ proposal.author }}</b>
                  <small>{{ proposal.authorConfirmed ? '已确认本版' : '待确认' }}</small>
                </div>
                <div v-if="proposal.partner" class="row">
                  <b class="grow">{{ proposal.partner.name }}</b>
                  <small>{{
                    accepted
                      ? proposal.partnerConfirmed
                        ? '已确认本版'
                        : '待确认'
                      : inviteLabels[proposal.partner.status]
                  }}</small>
                </div>
                <small v-else>独立话题 · 发起人确认后可提交</small>
              </div>

              <div class="rail-actions">
                <template v-if="editable">
                  <button v-if="canEdit" class="button" type="button" :disabled="busy" @click="edit">
                    <PencilLine />编辑方案
                  </button>
                  <button
                    v-if="role === 'initiator' && !proposal.partner"
                    class="button"
                    type="button"
                    :disabled="busy"
                    @click="prompt('invite')"
                  >
                    <UserPlus />邀请同学协作
                  </button>
                  <button
                    v-if="role === 'initiator' && proposal.partner"
                    class="text-button"
                    type="button"
                    :disabled="busy"
                    @click="prompt('removeInvite')"
                  >
                    撤销协作关系
                  </button>
                  <button
                    v-if="canRespondInvite"
                    class="button primary"
                    type="button"
                    :disabled="busy"
                    @click="prompt('respondInvite')"
                  >
                    响应协作邀请
                  </button>
                  <button
                    v-if="canConfirm"
                    class="button"
                    :class="{ primary: !canSubmit }"
                    type="button"
                    :disabled="busy"
                    @click="prompt('confirm')"
                  >
                    <Check />确认本版
                  </button>
                  <button
                    v-if="role === 'initiator'"
                    class="button"
                    :class="{ primary: canSubmit }"
                    type="button"
                    :disabled="busy || !canSubmit"
                    @click="prompt('submit')"
                  >
                    <Send />提交老师审批
                  </button>
                  <small>{{ submitHint }}</small>
                  <button
                    v-if="role === 'initiator'"
                    class="text-button"
                    type="button"
                    :disabled="busy"
                    @click="prompt('archiveTopic')"
                  >
                    归档采购话题
                  </button>
                </template>

                <template v-else-if="proposal.status === 'submitted'">
                  <button v-if="canReview" class="button primary" type="button" :disabled="busy" @click="prompt('review')">
                    <FileCheck2 />审批此版本
                  </button>
                  <small v-if="role === 'initiator'">已提交，等待负责人老师审批。审批结果会记录在时间轴中。</small>
                  <small v-else-if="role === 'partner'">已提交，等待负责人老师审批。</small>
                  <small v-else-if="role === 'teacher'">请核对锁定版本与预算后登记审批意见。</small>
                  <small v-else>当前角色为只读，需负责人老师审批。</small>
                </template>

                <template v-else-if="proposal.status === 'teacherApproved'">
                  <button v-if="canRecordSchool" class="button primary" type="button" :disabled="busy" @click="prompt('recordSchool')">
                    登记学校审批结果
                  </button>
                  <small>老师已审批通过。可导出正式采购申请 PDF，平台外学校审批完成后在此手动登记结果。</small>
                </template>

                <template v-else-if="proposal.status === 'schoolApproved'">
                  <button v-if="canStart" class="button primary" type="button" :disabled="busy" @click="prompt('start')">
                    开始采购执行
                  </button>
                  <small>学校已批准，开始采购执行；采购完成后进行到货验收与资产入库。</small>
                </template>

                <template v-else-if="proposal.status === 'executing'">
                  <button v-if="canAccept" class="button primary" type="button" :disabled="busy" @click="prompt('accept')">
                    到货验收并入库
                  </button>
                  <small>采购执行中。到货验收时可逐项选择新建资产档案、增加现有资产库存或暂不入库。</small>
                </template>

                <template v-else-if="proposal.status === 'accepted'">
                  <button v-if="canArchive" class="button primary" type="button" :disabled="busy" @click="prompt('archive')">
                    完成并归档
                  </button>
                  <small>到货验收入库已完成，填写执行与验收记录后归档。</small>
                </template>

                <template v-else-if="proposal.status === 'archived'">
                  <small>话题已归档，方案内容、审批记录与时间轴转为只读。</small>
                </template>
                <template v-else-if="proposal.status === 'teacherRejected'">
                  <small>负责人老师已驳回本次申请，流程结束。可查看审批意见或归档话题。</small>
                </template>
                <template v-else-if="proposal.status === 'schoolRejected'">
                  <small>学校未批准本次采购申请，流程结束。可查看登记依据。</small>
                </template>
                <template v-else-if="!role">
                  <small>当前账号不是该话题的发起人、协作者或负责人老师，仅可查看。</small>
                </template>
              </div>

              <div v-if="canExport" class="rail-actions export-actions">
                <h3><FileText :size="14" /> 采购申请文件</h3>
                <div class="row wrap">
                  <button class="button" :class="{ primary: formalAllowed }" type="button" :disabled="busy || !formalAllowed" @click="exportFile('pdf', false)">
                    <Download />正式 PDF
                  </button>
                  <button class="button" type="button" :disabled="busy" @click="exportFile('pdf', true)">
                    <Download />草稿 PDF
                  </button>
                  <button class="button" type="button" :disabled="busy || savingExport" @click="exportFile('docx', !formalAllowed)">
                    <Download />Word
                  </button>
                </div>
                <small v-if="formalAllowed">正式 PDF 基于负责人老师审批通过的锁定版本与审批意见生成，可预览、保存与打印。</small>
                <small v-else>正式 PDF 需负责人老师审批通过后方可导出；当前可导出带「草稿」标注的文件。</small>
                <small v-if="formalSaved">已保存至 {{ formalSaved }}</small>
              </div>
            </template>
          </section>

          <section class="panel">
            <div class="panel-head"><h2>参与成员</h2><span class="tag">{{ accepted ? 2 : 1 }} 位成员{{ role ? ' · ' + roleLabels[role] : '' }}</span></div>
            <div class="member-list">
              <div class="row">
                <span class="avatar">{{ (proposal.author || '发').slice(0, 1) }}</span>
                <span class="detail-label grow"><b>{{ proposal.author }}</b><small>发起人 · 普通成员 · {{ proposal.authorConfirmed ? '已确认本版' : '待确认' }}</small></span>
              </div>
              <div v-if="proposal.partner" class="row">
                <span class="avatar">{{ proposal.partner.name.slice(0, 1) }}</span>
                <span class="detail-label grow"><b>{{ proposal.partner.name }}</b><small>协作者 · {{ inviteLabels[proposal.partner.status] }}</small></span>
              </div>
              <div class="row">
                <span class="avatar">{{ (proposal.teacher || '师').slice(0, 1) }}</span>
                <span class="detail-label grow"><b>{{ proposal.teacher }}</b><small>负责人老师 · 审批与退回权限</small></span>
              </div>
            </div>
          </section>

          <section class="panel">
            <div class="panel-head">
              <h2>最新动态</h2>
              <button type="button" class="text-button" @click="section = 'timeline'">时间轴 <ChevronRight :size="13" /></button>
            </div>
            <div class="activity-list">
              <button v-for="event in latestEvents" :key="event.version" type="button" class="activity-item" @click="section = 'timeline'">
                <b>{{ eventLabels[event.kind] || event.kind }}</b>
                <small class="ellip">{{ event.name }} · {{ moment(event.at) }}</small>
              </button>
              <p v-if="!latestEvents.length" class="panel-body muted">暂无动态。</p>
            </div>
          </section>

          <section v-if="lastFeedback && !editing" class="panel">
            <div class="panel-head"><h2>{{ eventLabels[lastFeedback.kind] || lastFeedback.kind }}</h2></div>
            <div class="proposal-copy">
              <p>{{ lastFeedback.note || '已同意本次申请。' }}</p>
              <small>{{ lastFeedback.name }} · {{ lastFeedback.decisionDate || moment(lastFeedback.at) }} {{ lastFeedback.reference }}</small>
            </div>
          </section>

          <section v-if="proposal.inboundAssets.length" class="panel">
            <div class="panel-head"><h2>验收入库资产</h2><span class="tag good">{{ proposal.inboundAssets.length }} 项</span></div>
            <div class="activity-list">
              <RouterLink
                v-for="record in proposal.inboundAssets"
                :key="record.assetId + record.materialIndex"
                class="activity-item"
                :to="{ name: 'assets', query: { open: record.assetId } }"
              >
                <b>{{ record.name }}</b>
                <small>{{ changeTypeLabels[record.mode] || record.mode }} · {{ quantityText(record.quantityMilli) }} {{ record.unit }}</small>
              </RouterLink>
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

    <PdfPreviewDialog
      v-if="pdfPreview"
      :title="pdfPreview.title"
      :pages="pdfPreview.pages"
      :filename="pdfPreview.filename"
      :draft="pdfPreview.draft"
      :saving="savingExport"
      :error="exportError"
      :saved="savedPath"
      @close="closePdfPreview"
      @save="savePdf"
    />

    <Dialog
      v-if="preview"
      :title="'第 ' + preview.revision + ' 版 · ' + (preview.submitted ? '提交锁定版快照' : '版本快照')"
      wide
      @close="preview = undefined"
    >
      <div class="proposal-copy">
        <h2>{{ preview.content.title }}</h2>
        <small>分类：{{ preview.content.category || '未分类' }}<template v-if="preview.content.tags.length"> · 标签：{{ preview.content.tags.join('、') }}</template></small>
        <template v-if="preview.content.background"><h3>采购背景</h3><p>{{ preview.content.background }}</p></template>
        <h3>用途与目的</h3><p>{{ preview.content.purpose }}</p>
        <template v-if="preview.content.necessity"><h3>必要性</h3><p>{{ preview.content.necessity }}</p></template>
        <template v-if="preview.content.selectionRationale"><h3>选材理由</h3><p>{{ preview.content.selectionRationale }}</p></template>
        <template v-if="preview.content.expectedOutcome"><h3>预期成果</h3><p>{{ preview.content.expectedOutcome }}</p></template>
        <template v-if="preview.content.budgetNote"><h3>预算说明</h3><p>{{ preview.content.budgetNote }}</p></template>
        <b>预算 ¥{{ money(budget(preview.content)) }}</b>
        <div v-for="(m, i) in preview.content.materials" :key="m.id || i" class="proposal-comment">
          <b>{{ m.name }} {{ m.alternative ? '（备选）' : '（采用）' }}</b>
          <small>
            {{ [m.specification, m.model].filter(Boolean).join(' · ') || '无规格型号' }} ·
            {{ quantityText(m.quantityMilli) }} {{ m.unit }} × ¥{{ money(m.priceCents) }} = ¥{{ money(subtotal(m)) }}
          </small>
          <small v-if="m.url">{{ m.url }}</small>
        </div>
      </div>
    </Dialog>
  </div>
</template>

