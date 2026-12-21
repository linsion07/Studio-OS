<script setup lang="ts">
import { useDirectory } from '../../design/navigation'
import { ref, computed, shallowRef, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import {
  Sparkles,
  ArrowLeft,
  Check,
  Plus,
  ScanLine,
  Undo2,
  Redo2,
  Ellipsis,
  RefreshCw,
  ChevronRight,
  MessageSquare,
  History,
  FileText,
  UserPlus,
} from 'lucide-vue-next'
import Dialog from '../../ui/Dialog.vue'
import Pager from '../../ui/Pager.vue'
import NumberTicker from '../../ui/NumberTicker.vue'
import {useAssistant} from '../ai/assistant'
import { useWorkspace } from '../../store'
import type { SharedUser } from '../../shared'
import { useProposalRepository } from './repository'
import {
  normalizeContent,
  budget,
  alternativesTotal,
  awaitingPrice,
  purchasedMaterials,
  subtotal,
  money,
  topicCategories,
  moment,
  eventLabels,
  inviteLabels,
  statusLabels,
  type Change,
  type Detail,
  type Role,
  type Material,
  type Content,
  type Event as Log,
} from './api'
import { blank, issues } from './plan'
import { cache } from './cache'
import Materials from './Materials.vue'
import ImportGoods from './ImportGoods.vue'
import PdfPreviewDialog from './PdfPreviewDialog.vue'
import './proposals.css'
import './flow.css'
const props = defineProps<{ id: string }>()
const assistant=useAssistant()
const store = useWorkspace(),
  repo = useProposalRepository(),
  router = useRouter()
const scope =
  (store.session ? store.session.baseUrl + '|' + store.session.user.id : 'local') + '|' + props.id
const detail = shallowRef<Detail>(),
  p = computed(() => detail.value?.proposal)
const localRole = ref<Role>('initiator'),
  role = computed<Role>(() => {
    if (!store.session) return localRole.value
    const id = store.session.user.id
    return p.value?.authorId === id
      ? 'initiator'
      : p.value?.partner?.accountId === id
        ? 'partner'
        : 'teacher'
  })
const owner = computed(() => role.value === 'initiator'),
  accepted = computed(() => p.value?.partner?.status === 'accepted')
const editing = computed(() => ['draft', 'returned'].includes(p.value?.status || ''))
const member = computed(() => owner.value || (role.value === 'partner' && accepted.value))
const writable = computed(() => editing.value && member.value)
const confirmed = computed(() =>
  role.value === 'initiator' ? p.value?.authorConfirmed : p.value?.partnerConfirmed,
)
const ready = computed(() => p.value?.authorConfirmed && (!accepted.value || p.value?.partnerConfirmed))
const draft = ref<Content>(normalizeContent({})),
  step = ref(0),
  stages = ['提出想法', '选择材料', '方案确认', '生成 PDF']
const busy = ref(false),
  saving = ref(false),
  error = ref(''),
  modal = ref(''),
  page = ref(1),
  materials = ref<InstanceType<typeof Materials>>()
const undo = ref<string[]>([]),
  redo = ref<string[]>([]),
  removed = ref(false),
  conflict = ref(''),
  feedback = ref('')
const raw = () => JSON.stringify(draft.value)
let previous = '',
  timer = 0,
  removeTimer = 0,
  initial = true,
  active = true,
  pending: Promise<boolean> | undefined,
  checkpoint = 0
const dirty = computed(() => !!p.value && raw() !== JSON.stringify(p.value.content))
const warnings = computed(() => issues(draft.value))
const chosen = computed(() => purchasedMaterials(draft.value))
const pendingPriceCount = computed(() => draft.value.materials.filter(awaitingPrice).length)
const alternativeCount = computed(() => draft.value.materials.filter((m) => m.alternative).length)
const formatYuan = (cents: number) => '¥' + money(cents)
const signature = computed(() => !dirty.value && confirmed.value)
function reset(s: string) {
  previous = s
  draft.value = JSON.parse(s)
}
function backup() {
  if (!p.value || conflict.value) return
  const data = dirty.value ? { base: p.value.revision, body: raw() } : null
  void cache(scope, data).catch(() => (error.value = '本机恢复空间不足，请保存后再退出'))
}
watch(
  draft,
  () => {
    const s = raw()
    if (!previous || previous === s || !writable.value) return
    removed.value = false
    feedback.value = ''
    if (Date.now() - checkpoint > 400) {
      undo.value.push(previous)
      if (undo.value.length > 25) undo.value.shift()
    }
    checkpoint = Date.now()
    previous = s
    redo.value = []
    changed()
  },
  { deep: true, flush: 'sync' },
)
function changed() {
  clearTimeout(timer)
  backup()
  timer = window.setTimeout(() => void flush(), 950)
}
function travel(back = true) {
  if (!writable.value || busy.value || modal.value) return
  const source = back ? undo : redo,
    target = back ? redo : undo
  const s = source.value.pop()
  if (!s) return
  target.value.push(raw())
  reset(s)
  checkpoint = 0
  removed.value = false
  changed()
}
const fromClipboard=ref(false)
function prepareCopy(){
  const {title,background,purpose}=draft.value
  const lines=chosen.value.map(m=>[m.name,m.specification,m.quantityMilli/1000+m.unit].join(' · '))
  assistant.explain(['请根据下列资料拟写采购背景、用途和必要性，分别列出，不编造价格或审批意见。',title,background,purpose,...lines].filter(Boolean).join('\n'),'purchase')
}
function keys(e: KeyboardEvent) {
  if(e.target instanceof Element && e.target.closest('.assistant-drawer'))return
  if(e.ctrlKey&&e.shiftKey&&e.key.toLowerCase()==='v'&&!modal.value&&!document.querySelector('dialog[open]')&&writable.value&&!busy.value&&!conflict.value){
    e.preventDefault()
    fromClipboard.value=true
    modal.value='import'
    return
  }
  if (!(e.ctrlKey || e.metaKey) || modal.value || e.isComposing) return
  const key = e.key.toLowerCase()
  if (!['z', 'y'].includes(key)) return
  if ((e.target as HTMLElement)?.matches('input,textarea')) return
  e.preventDefault()
  travel(key === 'z' && !e.shiftKey)
}
function append(ms: Material[]) {
  if (draft.value.materials.length + ms.length > 60) {
    error.value = '每个话题最多 60 项'
    modal.value = ''
    return
  }
  checkpoint = 0
  draft.value.materials = [...draft.value.materials, ...ms]
  modal.value = ''
  nextTick(() => {
    materials.value?.open(ms[0].id)
    document.getElementById(ms[0].id + 'name')?.focus()
  })
}
function remove(ids: string[]) {
  checkpoint = 0
  draft.value.materials = draft.value.materials.filter((m) => !ids.includes(m.id))
  checkpoint = 0
  removed.value = true
  clearTimeout(removeTimer)
  removeTimer = window.setTimeout(() => (removed.value = false), 7000)
}
function docChanged(result: Detail) {
  return p.value?.revision !== result.proposal.revision
}
async function load(n = 1) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (!initial && !conflict.value && dirty.value && !(await flush())) return
    const result = await repo.value.read(props.id, n)
    if (!active) return
    if (!initial && docChanged(result)) {
      undo.value = []
      redo.value = []
    }
    detail.value = result
    page.value = n
    const doc = result.proposal
    reset(JSON.stringify(doc.content))
    if (initial) {
      step.value = editing.value
        ? doc.authorConfirmed || doc.partnerConfirmed
          ? 2
          : doc.content.materials.length
            ? 1
            : 0
        : doc.submittedRevision
          ? 3
          : 2
      initial = false
      const saved = await cache<{ base: number; body: string }>(scope)
      if (saved && saved.body !== raw()) {
        if (saved.base === doc.revision && writable.value) {
          reset(saved.body)
          changed()
          feedback.value = '已恢复本机草稿'
        } else conflict.value = saved.body
      }
    }
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}
async function persist() {
  saving.value = true
  error.value = ''
  try {
    while (dirty.value && p.value && writable.value && !conflict.value) {
      const sent = raw()
      const result = await repo.value.change(props.id, p.value.version, role.value, {
        type: 'save',
        content: JSON.parse(sent),
      })
      detail.value = result
      page.value = 1
      if (sent === raw()) reset(JSON.stringify(result.proposal.content))
      backup()
    }
    return !dirty.value
  } catch (e) {
    error.value = String(e)
    if (/更新|冲突|版本/.test(error.value)) conflict.value = raw()
    return false
  } finally {
    saving.value = false
    pending = undefined
  }
}
function flush() {
  clearTimeout(timer)
  if (pending) return pending
  if (!dirty.value) return Promise.resolve(true)
  if (conflict.value || !writable.value) return Promise.resolve(false)
  return (pending = persist())
}
async function leave() {
  if (busy.value) return false
  await flush()
  return true
}
onBeforeRouteLeave(leave)
onBeforeRouteUpdate(leave)
onMounted(() => {
  window.addEventListener('keydown', keys)
  void load()
})
onBeforeUnmount(() => {
  active = false
  window.removeEventListener('keydown', keys)
  clearTimeout(timer)
  clearTimeout(removeTimer)
})
function back() {
  router.push({ name: 'materials' })
}
function go(n: number) {
  if (step.value === 1 && n !== 1) removed.value = false
  if (busy.value || n < 0 || n > 3) return
  if (n === 3 && !editing.value && !p.value?.submittedRevision) return
  if (n === 3 && editing.value && (!ready.value || dirty.value || warnings.value.length)) {
    n = 2
    feedback.value = '请先完成方案确认'
  }
  if (!editing.value && n < 2) n = 2
  step.value = n
  document.getElementById('main')?.scrollTo(0, 0)
}
async function focus(id: string) {
  go(['title', 'purpose'].includes(id) ? 0 : 1)
  await nextTick()
  const m = draft.value.materials.find((m) => id.startsWith(m.id))
  if (m) materials.value?.open(m.id)
  await nextTick()
  const el = document.getElementById(id)
  el?.focus()
  el?.classList.add('marked-field')
  el?.addEventListener('input', () => el.classList.remove('marked-field'), { once: true })
  el?.scrollIntoView({ block: 'center' })
}
const users = ref<SharedUser[]>([]),
  invite = ref(''),
  message = ref(''),
  reply = ref<Log>(),
  score = ref(0)
const history = ref<Content>(),
  logError = ref(''),
  log = computed(() => detail.value?.events ?? [])
async function inviteDialog() {
  invite.value = ''
  modal.value = 'invite'
  logError.value = ''
  if (repo.value.users)
    try {
      users.value = (await repo.value.users('', 'member')).filter((u) => u.id !== store.session?.user.id)
    } catch (e) {
      logError.value = String(e)
    }
}
async function mutate(change: Change) {
  if (busy.value || !p.value) return
  busy.value = true
  error.value = ''
  feedback.value = ''
  logError.value = ''
  try {
    if (!(await flush())) {
      logError.value = error.value
      return
    }
    if (change.type === 'confirm' && warnings.value.length) return
    const result = await repo.value.change(props.id, p.value.version, role.value, change)
    detail.value = result
    page.value = 1
    reset(JSON.stringify(result.proposal.content))
    if (['comment', 'rate'].includes(change.type)) {
      message.value = ''
      reply.value = undefined
      score.value = 0
    } else modal.value = ''
    if (change.type === 'reopen') {
      step.value = 1
      undo.value = []
      redo.value = []
    }
    if (change.type === 'confirm' && ready.value) step.value = 3
    if (change.type === 'withdraw' || change.type === 'invite' || change.type === 'removeInvite')
      step.value = Math.min(2, step.value)
    if (change.type === 'archiveTopic') step.value = 2
    feedback.value = eventLabels[result.events[0]?.kind] || '已保存'
  } catch (e) {
    logError.value = error.value = String(e)
  } finally {
    busy.value = false
  }
}
async function revision(e: Log) {
  if (busy.value) return
  busy.value = true
  try {
    history.value = await repo.value.snapshot(props.id, e.revision, false)
  } catch (err) {
    logError.value = String(err)
  } finally {
    busy.value = false
  }
}
function panel(name: string) {
  history.value = undefined
  modal.value = name
  logError.value = ''
}
function respond(e: Log) {
  reply.value = e
  score.value = 0
}
async function discard() {
  conflict.value = ''
  await cache(scope, null)
  modal.value = ''
  if (p.value) reset(JSON.stringify(p.value.content))
  await load()
}
function post() {
  const body = message.value.trim()
  if (!body) return
  mutate(
    score.value
      ? { type: 'rate', body, score: score.value }
      : { type: 'comment', body, replyTo: reply.value?.version ?? null },
  )
}
const pdf = shallowRef<{ pages: string[]; bytes: Uint8Array; name: string; draft: boolean }>(),
  photos = ref(false),
  qr = ref(false),
  saved = ref('')
async function preview(draftMode = false, revision?: number) {
  if (busy.value || !p.value) return
  busy.value = true
  error.value = ''
  logError.value = ''
  saved.value = ''
  try {
    if (dirty.value && !(await flush())) return
    const engine = await import('./purchasePdf')
    let doc = p.value
    const issue = !draftMode && !revision && editing.value
    if (issue && (!ready.value || warnings.value.length || !owner.value)) throw Error('请先完成方案确认')
    if (!issue && !draftMode) doc = (await repo.value.exportContext(props.id, false, revision)).locked
    const key = scope + '|pdf|' + doc.revision
    let bytes = !draftMode && !issue ? await cache<Uint8Array>(key) : undefined
    if (!bytes)
      bytes = await engine.generate(issue ? { ...doc, updatedAt: Date.now() } : doc, {
        ...store.settings,
        photos: photos.value,
        qr: qr.value,
        draft: draftMode,
      })
    const pages = await engine.render(bytes)
    if (issue) {
      const result = await repo.value.change(props.id, doc.version, role.value, { type: 'issue' })
      detail.value = result
      page.value = 1
      feedback.value = '正式 PDF 已生成'
      undo.value = []
      redo.value = []
    }
    if (!draftMode) await cache(key, bytes).catch(() => (feedback.value = '本机空间不足，请另存文件'))
    pdf.value = {
      pages,
      bytes,
      name:
        '工作室物料采购申请表_' + doc.applicationNo + '_V' + doc.revision + (draftMode ? '_草稿' : ''),
      draft: draftMode,
    }
    modal.value = 'pdf'
  } catch (e) {
    error.value = logError.value = String(e)
  } finally {
    busy.value = false
  }
}
function closeFile() {
  modal.value = ''
  pdf.value = undefined
}
async function save() {
  if (busy.value || !pdf.value) return
  busy.value = true
  logError.value = ''
  try {
    saved.value = (await repo.value.saveExport('pdf', pdf.value.name, pdf.value.bytes)) || ''
  } catch (e) {
    logError.value = String(e)
  } finally {
    busy.value = false
  }
}
async function restore() {
  const old = conflict.value
  await load()
  if (!writable.value || error.value || busy.value) return
  undo.value.push(raw())
  conflict.value = ''
  reset(old)
  changed()
}
const action = computed(() =>
  step.value === 0
    ? '选择材料'
    : step.value === 1
      ? '预览方案'
      : step.value === 2
        ? ready.value && !dirty.value
          ? '下一步'
          : signature.value
            ? '等待同学确认'
            : '确认方案'
        : editing.value
          ? '生成正式 PDF'
          : '预览并保存 PDF',
)
let lastClick = 0
function next() {
  if (Date.now() - lastClick < 280) return
  lastClick = Date.now()
  if (step.value === 3) {
    preview()
    return
  }
  if (step.value === 2 && (!ready.value || dirty.value || warnings.value.length)) {
    if (warnings.value.length) {
      focus(warnings.value[0].id)
      return
    }
    mutate({ type: 'confirm' })
    return
  }
  go(step.value + 1)
}
useDirectory(()=>p.value?[{label:'申报步骤',rows:stages.map((label,i)=>({
  label,active:step.value===i,disabled:busy.value||(!editing.value&&(i<2||(i===3&&!p.value?.submittedRevision))),run:()=>go(i)
}))}]:[])
</script>
<template>
  <div class="page flow">
    <header class="row">
      <button class="icon-button" aria-label="返回话题列表" @click="back"><ArrowLeft /></button>
      <div class="grow ellip">
        <h1 class="ellip">{{ draft.title || '采购申请' }}</h1>
        <small v-if="p"
          >{{ p.applicationNo }}　·　V{{ p.revision }}　·　{{
            saving ? '保存中…' : dirty ? '本机草稿' : editing ? '草稿已保存' : statusLabels[p.status]
          }}</small
        >
      </div>
      <template v-if="p">
        <div class="row tools">
          <button
            class="icon-button"
            v-if="writable"
            title="撤销 Ctrl+Z"
            :disabled="!undo.length"
            @click="travel()"
          >
            <Undo2 /></button
          ><button
            v-if="writable"
            class="icon-button"
            title="重做 Ctrl+Y"
            :disabled="!redo.length"
            @click="travel(false)"
          >
            <Redo2 />
          </button>
          <button class="icon-button" aria-label="刷新" :disabled="busy" @click="load()">
            <RefreshCw />
          </button>
          <button class="button" @click="panel('talk')"><MessageSquare />讨论</button>
          <details
            class="more"
            @click="
              ($event.target as Element).closest('button') &&
              (($event.currentTarget as HTMLDetailsElement).open = false)
            "
          >
            <summary class="icon-button" aria-label="更多"><Ellipsis /></summary>
            <div class="panel">
              <button @click="panel('history')"><History />版本与记录</button>
              <button v-if="editing && member" @click="preview(true)">预览草稿 PDF</button>
              <button v-if="member" @click="mutate({ type: 'favorite', favorite: !draft.favorite })">
                {{ draft.favorite ? '取消收藏' : '收藏话题' }}
              </button>
              <button v-if="signature && editing" @click="mutate({ type: 'withdraw' })">撤销确认</button>
              <button v-if="owner && p.status === 'submitted'" @click="mutate({ type: 'reopen' })">
                重新编辑
              </button>
              <button v-if="owner && (editing || p.status === 'submitted')" @click="modal = 'archive'">
                归档话题
              </button>
            </div>
          </details>
        </div></template
      >
    </header>
    <p v-if="error" class="error" role="alert">
      {{ error }} <button class="text-button" @click="load()">重试</button>
    </p>
    <div class="panel inset" v-if="conflict">
      <p>有未合并的本机草稿。重新读取后核对差异，恢复草稿会建立新修订，原版本仍可在历史中查看。</p>
      <textarea readonly :value="conflict" />
      <div class="row">
        <button class="button" @click="load()">读取最新版本</button
        ><button v-if="writable" class="button" @click="restore">恢复本机内容</button
        ><button class="button" @click="modal = 'discard'">放弃本机草稿</button>
      </div>
    </div>
    <template v-if="p">
      <nav class="steps panel">
        <button
          v-for="(s, i) in stages"
          :key="s"
          :disabled="busy || (!editing && (i < 2 || (i === 3 && !p.submittedRevision)))"
          @click="go(i)"
          :class="{ past: i < step, now: i === step }"
          :aria-current="i === step ? 'step' : undefined"
        >
          <b
            ><Check v-if="i < step" :size="14" /><template v-else>{{ i + 1 }}</template></b
          >{{ s }}<ChevronRight v-if="i < 3" :size="14" />
        </button>
      </nav>
      <div class="layout">
        <section class="panel paper" :key="step">
          <div class="panel-head">
            <h2>{{ ['采购想法', '材料清单', '最终方案', '工作室物料采购申请表'][step] }}</h2>
            <button class="text-button" v-if="step===0&&writable&&!store.settings.demo" :disabled="assistant.busy" title="在助手中预览标题、背景、用途和选购清单，确认后再发送" @click="prepareCopy"><Sparkles/>拟写采购文案</button>
            <div class="row" v-if="step === 1 && writable">
              <button class="button" @click="() => {fromClipboard=false;modal='import'}"><ScanLine />AI 导入</button
              ><button class="button" id="add" @click="append([blank()])"><Plus />快速添加</button>
            </div>
            <button v-if="step === 2 && writable" class="text-button" @click="go(0)">修改内容</button>
          </div>
          <fieldset
            v-if="step === 0"
            class="inset form-grid"
            :disabled="!writable || busy || !!conflict"
          >
            <label class="field wide"
              >话题标题<input id="title" v-model="draft.title" maxlength="140"
            /></label>
            <label class="field wide"
              >背景描述<textarea
                rows="3"
                v-model="draft.background"
                placeholder="例如，现有工作台面磨损，影响模型装配"
                maxlength="4000"
              />
            </label>
            <label class="field wide"
              >采购用途<textarea
                rows="2"
                id="purpose"
                v-model="draft.purpose"
                maxlength="3200"
                placeholder="可稍后补充，确认前必填"
              />
            </label>
            <label class="field"
              >分类<input
                list="categories"
                v-model="draft.category"
                maxlength="40"
                placeholder="选择或输入"
              /><datalist id="categories">
                <option v-for="c in topicCategories" :key="c">{{ c }}</option>
              </datalist></label
            >
            <label class="field"
              >标签<input
                :value="draft.tags.join('，')"
                @change="
                  draft.tags = ($event.target as HTMLInputElement).value
                    .split(/[,，]/)
                    .map((v) => v.trim())
                    .filter(Boolean)
                "
                placeholder="用逗号分隔"
            /></label>
            <details class="wide">
              <summary>必要性与补充说明</summary>
              <label class="field">必要性<textarea v-model="draft.necessity" maxlength="3200" /></label
              ><label class="field">补充说明<textarea v-model="draft.notes" maxlength="1800" /></label>
            </details>
          </fieldset>
          <fieldset v-else-if="step === 1" :disabled="!writable || busy || !!conflict">
            <div class="row inset" v-if="removed" role="status">
              已移除材料<button class="text-button" @click="travel()">撤销</button>
            </div>
            <Materials ref="materials" v-model:items="draft.materials" @remove="remove" />
            <div v-if="!draft.materials.length" class="inset emptywork">
              <ScanLine />
              <h2>添加第一件商品</h2>
              <p>导入截图、链接或文字，也可以直接填写商品。</p>
            </div>
            <div class="inset stack">
              <small>展开商品可补充来源与图片。备选和待核实金额不计入预算。</small>
              <details>
                <summary>比较价格与规格 · {{ draft.materials.length }} 件</summary>
                <div class="compare" v-for="m in draft.materials" :key="m.id">
                  <span>{{ m.name }} · {{ m.brand }} {{ m.specification }} {{ m.model }}</span
                  ><span>¥{{ money(m.priceCents) }} / {{ m.unit }}</span
                  ><button class="button" @click="m.alternative = !m.alternative">
                    {{ m.alternative ? '纳入采购' : '转为备选' }}
                  </button>
                </div>
              </details>
              <label class="field"
                >选材理由<textarea
                  rows="2"
                  v-model="draft.selectionRationale"
                  maxlength="3200"
                  placeholder="从规格、价格或适用性说明选择依据"
                />
              </label>
              <label class="field"
                >预算说明<input
                  v-model="draft.budgetNote"
                  maxlength="1600"
                  placeholder="例如，价格包含配送费用"
              /></label>
            </div>
          </fieldset>
          <template v-else>
            <div class="inset stack">
              <div v-if="step === 3" class="document">
                <FileText :size="36" />
                <div>
                  <h2>{{ p.applicationNo }} · V{{ p.revision }}</h2>
                  <p>
                    {{
                      editing
                        ? '确认无误后生成正式版，可预览、保存或打印。'
                        : '申请已定稿，请将 PDF 交给学校老师。'
                    }}
                  </p>
                </div>
              </div>
              <h2>{{ draft.title }}</h2>
              <p v-if="draft.background">{{ draft.background }}</p>
              <p>用途　{{ draft.purpose || '未填写' }}</p>
              <p v-if="draft.necessity">必要性　{{ draft.necessity }}</p>
              <div class="compare" v-for="m in chosen" :key="m.id">
                <div>
                  <b>{{ m.name }}</b>
                  <p class="small">
                    {{ m.brand }} {{ m.specification }} {{ m.model }} · {{ m.purchaseChannel || m.url }}
                  </p>
                  <p v-if="m.reason">{{ m.reason }}</p>
                </div>
                <span>{{ m.quantityMilli / 1000 }}{{ m.unit }} × {{ money(m.priceCents) }}</span
                ><b>¥{{ money(subtotal(m)) }}</b>
              </div>
              <p v-if="draft.selectionRationale">选材理由　{{ draft.selectionRationale }}</p>
              <p v-if="draft.budgetNote">预算说明　{{ draft.budgetNote }}</p>
              <div class="row wrap" v-if="step === 3 && editing">
                <label><input type="checkbox" v-model="photos" /> 附商品图片</label
                ><label><input type="checkbox" v-model="qr" /> 附链接二维码</label
                ><button class="text-button" @click="preview(true)">查看草稿 PDF</button>
              </div>
              <div v-if="step === 2 && editing && warnings.length" class="stack">
                <b>待核对 · {{ warnings.length }}</b
                ><button class="repair" v-for="e in warnings" :key="e.id" @click="focus(e.id)">
                  {{ e.label }} <ChevronRight :size="14" />
                </button>
              </div>
              <button
                class="button"
                v-if="owner && p.status === 'submitted'"
                @click="mutate({ type: 'reopen' })"
              >
                重新编辑并保留原版
              </button>
            </div></template
          >
        </section>
        <aside class="panel rail">
          <div class="budget-summary">
            <small>预计预算 · 人民币</small>
            <strong class="amount"><NumberTicker :value="budget(draft)" :format="formatYuan" /></strong>
            <small>{{ chosen.length }} 项已选购</small>
            <dl class="budget-breakdown">
              <div>
                <dt>
                  备选商品 <small>· {{ alternativeCount }} 项</small>
                </dt>
                <dd><NumberTicker :value="alternativesTotal(draft)" :format="formatYuan" /></dd>
              </div>
              <div>
                <dt title="数量或单价待核实的商品">待核实</dt>
                <dd :class="{ 'budget-pending': pendingPriceCount > 0 }">{{ pendingPriceCount }} 项</dd>
              </div>
            </dl>
          </div>
          <div class="stack">
            <h2>参与人员</h2>
            <p class="row">
              <span class="grow">{{ p.author }} · 发起人</span
              ><small>{{ !dirty && p.authorConfirmed ? '已确认' : '待确认' }}</small>
            </p>
            <p v-if="p.partner" class="row">
              <span class="grow">{{ p.partner.name }}</span><small>{{
                accepted
                  ? !dirty && p.partnerConfirmed
                    ? '已确认'
                    : '待确认'
                  : inviteLabels[p.partner.status]
              }}</small>
            </p>
            <small>{{
              store.session ? '共享服务 · ' + store.session.user.displayName : '本机演练（非多人协作）'
            }}</small>
            <select
              v-if="!store.session && p.partner"
              v-model="localRole"
              :disabled="dirty || busy || saving"
              aria-label="本机角色"
            >
              <option value="initiator">发起人</option>
              <option value="partner">协作者</option>
            </select>
            <button v-if="editing && owner && !p.partner" class="button" @click="inviteDialog">
              <UserPlus />邀请一名同学
            </button>
            <button
              class="text-button"
              v-if="editing && owner && p.partner"
              @click="mutate({ type: 'removeInvite' })"
            >
              {{ accepted ? '解除协作' : '撤销邀请' }}
            </button>
            <div v-if="!owner && role === 'partner' && p.partner?.status === 'pending'" class="row">
              <button class="button primary" @click="mutate({ type: 'respondInvite', accept: true })">
                接受</button
              ><button class="button" @click="mutate({ type: 'respondInvite', accept: false })">
                拒绝
              </button>
            </div>
          </div>
          <div class="stack">
            <small v-if="feedback" role="status">{{ feedback }}</small>
            <small v-if="editing && p.partner?.status === 'pending'">请等待同学响应，或撤销邀请。</small>
            <button
              v-if="
                (writable && step < 3) ||
                (editing && owner && step === 3) ||
                (!editing && p.submittedRevision && step === 3)
              "
              class="button primary"
              :disabled="
                busy ||
                !!conflict ||
                (step === 2 && !!((signature && !ready) || p.partner?.status === 'pending'))
              "
              @click="next"
            >
              {{ busy ? '处理中…' : action }}
            </button>
            <button
              v-else-if="!editing && p.submittedRevision && step === 2"
              class="button primary"
              @click="go(3)"
            >
              查看文件
            </button>
            <small v-else-if="editing && step === 3">由发起人生成正式申请。</small>
            <button class="button" v-if="step > (editing ? 0 : 2)" @click="go(step - 1)">上一步</button>
            <button class="text-button" @click="panel('history')">
              <History :size="14" /> 版本与记录
            </button>
          </div>
        </aside>
      </div></template
    >
    <p v-else-if="busy" role="status">正在读取话题…</p>
    <ImportGoods :clipboard="fromClipboard" v-if="modal === 'import'" @add="append" @close="modal = ''" />
    <PdfPreviewDialog
      v-if="modal === 'pdf' && pdf"
      title="申请表预览"
      :pages="pdf.pages"
      :filename="pdf.name + '.pdf'"
      :draft="pdf.draft"
      :saving="busy"
      :error="logError"
      :saved="saved"
      @close="closeFile"
      @save="save"
    />
    <Dialog
      v-else-if="p && modal && modal !== 'import'"
      :title="
        (
          {
            talk: '讨论与评价',
            invite: '邀请同学',
            history: '版本与记录',
            archive: '归档话题',
            discard: '放弃草稿',
          } as Record<string, string>
        )[modal]
      "
      :busy="busy"
      @close="modal = ''"
    >
      <div class="dialog-body stack">
        <template v-if="modal === 'invite'"
          ><select v-if="store.session" v-model="invite">
            <option value="">选择同学</option>
            <option v-for="u in users" :key="u.id" :value="u.id">
              {{ u.displayName }} · {{ u.username }}
            </option></select
          ><input
            v-else
            autofocus
            v-model.trim="invite"
            maxlength="50"
            placeholder="本机演练 · 同学姓名"
          />
          <button
            class="button primary"
            :disabled="!invite || busy"
            @click="
              mutate({
                type: 'invite',
                name: users.find((u) => u.id === invite)?.displayName || invite,
                accountId: store.session ? invite : undefined,
              })
            "
          >
            {{ store.session ? '发送邀请' : '创建本机邀请' }}
          </button></template
        >
        <template v-if="modal === 'archive'"
          ><p>归档后保留历史和已生成的文件，无法继续编辑。</p>
          <button class="button primary" @click="mutate({ type: 'archiveTopic' })">
            确认归档
          </button></template
        >
        <template v-if="modal === 'discard'"
          ><p>确定删除未合并的本机修改？</p>
          <button class="button danger" @click="discard">放弃并重新读取</button></template
        >
        <template v-if="modal === 'talk' || modal === 'history'">
          <div class="stack" v-if="modal === 'talk' && member && p.status !== 'archived'">
            <button class="text-button" v-if="reply" @click="reply = undefined">
              回复 {{ reply.name }} · 取消
            </button>
            <textarea rows="3" v-model="message" maxlength="1200" placeholder="发表看法或修改建议" />
            <div class="row">
              <select v-model="score" :disabled="!!reply">
                <option :value="0">讨论</option>
                <option v-for="n in 5" :key="n" :value="n">{{ n }} 分</option></select
              ><button class="button primary" :disabled="!message.trim() || busy" @click="post">
                发布
              </button>
            </div>
          </div>
          <template v-if="history && modal === 'history'"
            ><button class="text-button" @click="history = undefined">返回记录</button
            ><b>{{ history.title }} · ¥{{ money(budget(history)) }}</b>
            <p>{{ history.background }} {{ history.purpose }} {{ history.necessity }}</p>
            <p v-for="m in history.materials" :key="m.id">
              {{ m.name }} · {{ m.specification }} · {{ m.quantityMilli / 1000 }}{{ m.unit }} · ¥{{
                money(m.priceCents)
              }}
              {{ m.alternative ? '备选' : '' }}
            </p>
            <p>{{ history.selectionRationale }} {{ history.budgetNote }}</p></template
          >
          <template v-else
            ><div
              v-for="e in log.filter(
                (e) => modal === 'history' || ['comment', 'rating'].includes(e.kind),
              )"
              :key="e.version"
              class="event5"
            >
              <b
                >{{ e.name }} · {{ eventLabels[e.kind] || e.kind }}
                {{ e.score ? e.score + ' 分' : '' }}</b
              >
              <p>
                <small>#{{ e.version }} · V{{ e.revision }} · {{ moment(e.at) }}</small>
              </p>
              <p>{{ e.replyTo ? '回复 #' + e.replyTo + '　' : '' }}{{ e.note }}</p>
              <button
                class="text-button"
                v-if="modal === 'talk' && e.kind === 'comment' && member"
                @click="respond(e)"
              >
                回复
              </button>
              <button
                class="text-button"
                v-if="modal === 'history' && ['saved', 'created', 'reopened'].includes(e.kind)"
                @click="revision(e)"
              >
                查看修订
              </button>
              <button
                class="text-button"
                v-if="modal === 'history' && ['issued', 'submitted'].includes(e.kind)"
                @click="preview(false, e.revision)"
              >
                查看 PDF
              </button>
            </div>
            <Pager
              v-if="detail && detail.eventCount > 50"
              :page="page"
              :size="50"
              :total="detail.eventCount"
              @update="load" /></template
        ></template>
        <p class="error" v-if="logError">{{ logError }}</p>
      </div></Dialog
    >
  </div>
</template>
