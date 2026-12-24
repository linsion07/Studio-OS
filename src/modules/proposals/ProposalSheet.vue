<script setup lang="ts">
import { useDirectory } from '../../design/navigation'
import { ref, computed, shallowRef, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import {
  ArrowLeft,
  Plus,
  ScanLine,
  Undo2,
  Redo2,
  Ellipsis,
  RefreshCw,
  MessageSquare,
  History,
  FileText,
} from 'lucide-vue-next'
import Dialog from '../../ui/Dialog.vue'
import Pager from '../../ui/Pager.vue'
import { useWorkspace } from '../../store'
import type { SharedUser } from '../../shared'
import { useProposalRepository } from './repository'
import {
  normalizeContent,
  budget,
  subtotal,
  money,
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

import { cache } from './cache'
import CollegeRows from './CollegeRows.vue'
import { checkRows, newMaterial, attachRows, listName } from './school'
import ImportGoods from './ImportGoods.vue'
import ExcelDialog from './ExcelDialog.vue'
import {
  schoolDefaults,
  filename,
  generateExcel,
  type SchoolFields as FormData,
  type Archive,
} from './college'
import type { Proposal } from './api'
import PdfPreviewDialog from './PdfPreviewDialog.vue'
import './proposals.css'
import './flow.css'
const props = defineProps<{ id: string }>()
const store = useWorkspace(),
  repo = useProposalRepository(),
  router = useRouter()
const scope = (store.session ? store.session.baseUrl + '|' + store.session.user.id : 'local') + '|' + props.id
const detail = shallowRef<Detail>(),
  p = computed(() => detail.value?.proposal)
const localRole = ref<Role>('initiator'),
  role = computed<Role>(() => {
    if (!store.session) return localRole.value
    const id = store.session.user.id
    return p.value?.authorId === id ? 'initiator' : p.value?.partner?.accountId === id ? 'partner' : 'teacher'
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
const draft = ref<Content>(normalizeContent({}))
const busy = ref(false),
  saving = ref(false),
  error = ref(''),
  modal = ref(''),
  page = ref(1)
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
const warnings = computed(() => checkRows(draft.value.materials))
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
const fromClipboard = ref(false)
function showImport() {
  fromClipboard.value = false
  modal.value = 'import'
}
function addRow() {
  append([newMaterial(store.settings.purchaseForm)])
}
function keys(e: KeyboardEvent) {
  if (e.target instanceof Element && e.target.closest('.assistant-drawer')) return
  if (
    e.ctrlKey &&
    e.shiftKey &&
    e.key.toLowerCase() === 'v' &&
    !modal.value &&
    !document.querySelector('dialog[open]') &&
    writable.value &&
    !busy.value &&
    !conflict.value
  ) {
    e.preventDefault()
    fromClipboard.value = true
    modal.value = 'import'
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
  const old = draft.value.materials
  const first = old[0]
  const replaceEmpty =
    modal.value === 'import' &&
    old.length === 1 &&
    first &&
    !first.name &&
    !first.specification &&
    !first.model &&
    !first.unit &&
    first.quantityMilli === 1000 &&
    !first.priceCents &&
    first.school &&
    !first.school.quotes.some((q) => q.priceCents || q.method || q.address || q.manufacturer || q.note)
  if (old.length + ms.length - (replaceEmpty ? 1 : 0) > 60) {
    error.value = '每个话题最多 60 项'
    modal.value = ''
    return
  }
  checkpoint = 0
  const additions = attachRows(ms, store.settings.purchaseForm)
  if (replaceEmpty && first.school) {
    const { lab, teacher, major, course } = first.school
    for (const m of additions) Object.assign(m.school!, { lab, teacher, major, course })
  }
  draft.value.materials = [...(replaceEmpty ? [] : old), ...additions]
  modal.value = ''
  nextTick(() => {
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
      const content: Content = JSON.parse(sent)
      if (content.title === '新申购清单' || content.materials.some((m) => m.school))
        content.title = listName(content.materials)
      const result = await repo.value.change(props.id, p.value.version, role.value, {
        type: 'save',
        content,
      })
      detail.value = result
      page.value = 1
      if (
        content.materials.some((m) => m.school) &&
        !result.proposal.content.materials.some((m) => m.school)
      ) {
        conflict.value = raw()
        throw Error('共享服务版本过低，未保存课程和报价。请更新服务端后恢复草稿。')
      }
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
    if (change.type === 'confirm' && warnings.value) {
      error.value = warnings.value
      return
    }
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
      undo.value = []
      redo.value = []
    }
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
type ExcelView = {
  doc: Proposal
  form: FormData
  draft: boolean
  issue: boolean
  archive?: Archive
  legacy?: Uint8Array
}
const excel = ref<ExcelView>()
const saved = ref('')
const pdf = shallowRef<{ pages: string[]; bytes: Uint8Array; name: string }>()
const sheetKey = (doc: Proposal) => scope + '|xlsx|' + doc.revision
async function preview(draftMode = false, revision?: number) {
  if (busy.value || !p.value) return
  busy.value = true
  error.value = logError.value = saved.value = ''
  try {
    if (dirty.value && !(await flush())) return
    const issue = !draftMode && !revision && editing.value
    if (issue && (!ready.value || warnings.value || !owner.value)) throw Error('请先核对申购清单')
    const doc =
      draftMode || issue ? p.value : (await repo.value.exportContext(props.id, false, revision)).locked
    const key = sheetKey(doc)
    const locked = !draftMode && !issue
    const archive = locked ? await cache<Archive>(key) : undefined
    const legacy = locked ? await cache<Uint8Array>(scope + '|pdf|' + doc.revision) : undefined

    excel.value = {
      doc,
      draft: draftMode,
      issue,
      archive,
      legacy,
      form: archive
        ? { ...schoolDefaults, heading: archive.heading }
        : { ...schoolDefaults, ...store.settings.purchaseForm },
    }
    modal.value = 'excel'
  } catch (e) {
    error.value = logError.value = String(e)
  } finally {
    busy.value = false
  }
}
function closeFile() {
  if (busy.value) return
  excel.value = pdf.value = undefined
  modal.value = ''
}
async function submitExcel() {
  const view = excel.value
  if (!view || busy.value) return
  busy.value = true
  logError.value = saved.value = ''
  try {
    const { doc, form, draft, issue } = view
    const file = view.archive || {
      bytes: await generateExcel(doc, form, draft),
      name: filename(form, doc, draft),
      heading: form.heading,
    }
    if (issue) {
      if (
        !editing.value ||
        !owner.value ||
        !ready.value ||
        dirty.value ||
        warnings.value ||
        p.value?.version !== doc.version
      )
        throw Error('方案已变化，请返回重新确认')
      detail.value = await repo.value.change(props.id, doc.version, role.value, { type: 'issue' })
      page.value = 1
      feedback.value = 'Excel 申购清单已定稿'
      undo.value = []
      redo.value = []
      view.issue = false
    }
    if (!draft && !view.archive) {
      view.archive = file
      await cache(sheetKey(doc), file).catch(() => (logError.value = '本机缓存不足，请立即另存 Excel'))
    }
    saved.value = (await repo.value.saveExport('xlsx', file.name, file.bytes)) || ''
  } catch (e) {
    logError.value = String(e)
  } finally {
    busy.value = false
  }
}
async function openLegacy() {
  const view = excel.value
  if (!view?.legacy || busy.value) return
  busy.value = true
  logError.value = saved.value = ''
  try {
    const { render } = await import('./purchasePdf')
    pdf.value = {
      pages: await render(view.legacy),
      bytes: view.legacy,
      name: '工作室物料采购申请表_' + view.doc.applicationNo + '_V' + view.doc.revision,
    }
    modal.value = 'pdf'
  } catch (e) {
    logError.value = String(e)
  } finally {
    busy.value = false
  }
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
async function exportList() {
  if (busy.value || !p.value || conflict.value) return
  if (!editing.value) return preview()
  const invalid = document.querySelector<HTMLInputElement>('.college input:invalid')
  if (invalid) {
    invalid.reportValidity()
    return
  }
  if (warnings.value) {
    error.value = warnings.value
    return
  }
  if (!signature.value) {
    await mutate({ type: 'confirm' })
    if (error.value || !confirmed.value) return
  }
  if (!owner.value || !ready.value) {
    feedback.value = '已确认，等待另一位参与人完成确认'
    return
  }
  await preview()
  if (excel.value?.issue && modal.value === 'excel') await submitExcel()
}
useDirectory(() =>
  p.value
    ? [
        {
          label: '清单物料',
          rows: draft.value.materials.map((m, i) => ({
            label: i + 1 + '  ' + (m.name || '未命名物料'),
            key: m.id,
            run: () => document.getElementById('row-' + m.id)?.scrollIntoView({ block: 'start' }),
          })),
        },
      ]
    : [],
)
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
              <button v-if="editing && owner && !p.partner" @click="inviteDialog">邀请同学</button>
              <button v-if="editing && member" @click="preview(true)">预览草稿 Excel</button>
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
      {{ error }} <button class="text-button" @click="error = ''">知道了</button>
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
      <section class="row wrap">
        <button class="button" v-if="writable" :disabled="busy" @click="addRow"><Plus />添加物料</button>
        <button class="button" v-if="writable" :disabled="busy" @click="showImport">
          <ScanLine />AI 导入
        </button>
        <button class="text-button" @click="panel('history')"><History />版本与记录</button>
        <span class="grow" />
        <span
          >意向合计　<b class="tabular">¥{{ money(budget(draft)) }}</b></span
        >
        <button
          class="button"
          v-if="owner && p.status === 'submitted'"
          :disabled="busy"
          @click="mutate({ type: 'reopen' })"
        >
          重新编辑
        </button>
        <button
          class="button primary"
          v-if="writable || p.submittedRevision"
          :disabled="busy || !!conflict || (editing && !!signature && !ready)"
          @click="exportList"
        >
          <FileText />{{
            busy
              ? '处理中…'
              : !editing
                ? '查看并保存 Excel'
                : accepted && !ready
                  ? '确认清单'
                  : '定稿并导出 Excel'
          }}
        </button>
      </section>
      <div v-if="removed" class="row">
        已移除物料<button class="text-button" @click="travel()">撤销</button>
      </div>
      <small role="status" v-if="feedback">{{ feedback }}</small>
      <div v-if="p.partner" class="row wrap">
        <span>{{ p.partner.name }} · {{ inviteLabels[p.partner.status] }}</span>
        <select
          v-if="!store.session"
          aria-label="本机角色"
          v-model="localRole"
          :disabled="dirty || busy || saving"
        >
          <option value="initiator">发起人</option>
          <option value="partner">协作者</option>
        </select>
        <button v-if="editing && owner" class="text-button" @click="mutate({ type: 'removeInvite' })">
          {{ accepted ? '解除协作' : '撤销邀请' }}
        </button>
        <template v-if="!owner && p.partner.status === 'pending'"
          ><button class="button" @click="mutate({ type: 'respondInvite', accept: true })">接受</button
          ><button class="button" @click="mutate({ type: 'respondInvite', accept: false })">
            拒绝
          </button></template
        >
      </div>
      <CollegeRows :items="draft.materials" :locked="!writable || busy" @remove="remove" />
      <p v-if="!draft.materials.length" class="muted">添加物料或使用 AI 导入商品。</p>
    </template>
    <p v-else-if="busy" role="status">正在读取话题…</p>
    <ImportGoods :clipboard="fromClipboard" v-if="modal === 'import'" @add="append" @close="modal = ''" />
    <ExcelDialog
      v-if="modal === 'excel' && excel"
      :doc="excel.doc"
      :form="excel.form"
      :draft="excel.draft"
      :issue="excel.issue"
      :frozen="!!excel.archive"
      :legacy="!!excel.legacy"
      :busy="busy"
      :saved="saved"
      :error="logError"
      @submit="submitExcel"
      @close="closeFile"
      @legacy="openLegacy"
    />
    <PdfPreviewDialog
      v-else-if="modal === 'pdf' && pdf"
      title="申请表预览"
      :pages="pdf.pages"
      :filename="pdf.name + '.pdf'"
      :draft="false"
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
          ><input v-else autofocus v-model.trim="invite" maxlength="50" placeholder="本机演练 · 同学姓名" />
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
          <button class="button primary" @click="mutate({ type: 'archiveTopic' })">确认归档</button></template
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
              ><button class="button primary" :disabled="!message.trim() || busy" @click="post">发布</button>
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
              v-for="e in log.filter((e) => modal === 'history' || ['comment', 'rating'].includes(e.kind))"
              :key="e.version"
              class="event5"
            >
              <b>{{ e.name }} · {{ eventLabels[e.kind] || e.kind }} {{ e.score ? e.score + ' 分' : '' }}</b>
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
                查看申购清单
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
