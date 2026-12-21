<script setup lang="ts">
import { ref } from 'vue'
import { PencilLine, ChevronRight } from 'lucide-vue-next'
import { useRouter } from 'vue-router'
import { useWorkspace } from '../../store'
import Dialog from '../../ui/Dialog.vue'
import { useProposalRepository } from '../proposals/repository'
import { normalizeContent } from '../proposals/api'
import { validUrl } from '../proposals/plan'
import { useAssistant } from './assistant'
import { type Sheet } from './conversation'
import { packed, material, toAsset } from './goods'
import GoodsReview from './GoodsReview.vue'
import PlanSummary from './PlanSummary.vue'

const props = defineProps<{ sheet: Sheet; latest: boolean }>()
const ai = useAssistant(),
  store = useWorkspace(),
  repo = useProposalRepository(),
  router = useRouter()
const form = ref<Sheet>(),
  location = ref(''),
  error = ref(''),
  destination = ref<'receive' | 'purchase' | 'edit'>('edit')
function review(action: typeof destination.value) {
  if (ai.busy || props.sheet.saved || !props.latest) return
  error.value = ''
  destination.value = action
  form.value = JSON.parse(JSON.stringify(props.sheet))
}
function openSaved() {
  if (!props.sheet.target) return
  ai.drawer = false
  void router.push(props.sheet.target)
}
function accept(i: number) {
  const p = props.sheet.rows[i]
  if (!props.latest || ai.busy || !p.suggested || props.sheet.saved) return
  p.priceCents = p.suggested
  ai.persist()
}
async function save() {
  const s = form.value
  if (!s || ai.busy || props.sheet.saved || store.settings.demo || !props.latest) return
  error.value = ''
  const bad = document.querySelector<HTMLInputElement>('dialog .review-row input:invalid')
  if (bad) {
    bad.focus()
    bad.reportValidity()
    return
  }
  if (
    !s.title.trim() ||
    !s.rows.length ||
    s.rows.some((r) => !r.name.trim() || (r.url && !validUrl(r.url)))
  ) {
    error.value = '请检查标题、商品名称和链接'
    return
  }
  const mode = destination.value
  if (mode === 'edit') {
    Object.assign(props.sheet, s)
    ai.persist()
    form.value = undefined
    return
  }
  const rows = s.rows
  if (rows.some((r) => !r.unit.trim() || !packed(r) || (Number(r.pack) > 1 && !r.piece?.trim()))) {
    error.value = '请核对数量、单位和包装换算'
    return
  }
  if (mode === 'receive' && !location.value.trim()) {
    error.value = '请填写存放位置'
    return
  }
  ai.writing = true
  try {
    if (mode === 'receive') {
      await store.receive(rows.map((p) => toAsset(p, location.value.trim())))
      s.target = '/assets'
    } else {
      const author = store.session?.user.displayName || store.settings.applicant || '本机用户'
      const { title, purpose, background, necessity, selectionRationale } = s
      await repo.value.change(s.id, 0, 'initiator', {
        type: 'create',
        author,
        teacher: '',
        content: normalizeContent({
          title,
          purpose,
          background,
          necessity,
          selectionRationale,
          materials: rows.map(material),
        }),
      })
      s.target = '/materials/' + s.id
    }
    s.saved = mode
    Object.assign(props.sheet, s)
    ai.persist()
    form.value = undefined
    store.message(mode === 'receive' ? '已入库 ' + rows.length + ' 项' : '采购草稿已创建')
  } catch (e) {
    error.value = String(e)
  } finally {
    ai.writing = false
  }
}
</script>
<template>
  <PlanSummary :sheet="sheet" :locked="!latest || ai.busy" @accept="accept">
    <div class="row wrap actions" v-if="sheet.saved">
      <button class="text-button" @click="openSaved">
        {{ sheet.saved === 'receive' ? '打开资产库' : '查看申报草稿' }}<ChevronRight />
      </button>
    </div>
    <div class="row wrap actions" v-else-if="latest">
      <button class="text-button" :disabled="ai.busy" @click="review('edit')"><PencilLine />编辑清单</button>
      <span class="grow" />
      <button
        class="button"
        :class="{ primary: sheet.intent === 'receive' }"
        :disabled="ai.busy"
        @click="review('receive')"
      >
        已购入库
      </button>
      <button
        class="button"
        :class="{ primary: sheet.intent === 'purchase' }"
        :disabled="ai.busy"
        @click="review('purchase')"
      >
        创建申报草稿
      </button>
    </div>
    <small v-else>已保留此版本，请在最新清单中操作。</small>
  </PlanSummary>
  <Dialog
    v-if="form"
    :busy="ai.writing"
    wide
    :title="
      destination === 'edit' ? '编辑对话清单' : destination === 'receive' ? '核对入库商品' : '核对采购申请'
    "
    @close="form = undefined"
  >
    <fieldset class="dialog-body" :disabled="ai.writing">
      <label class="field" v-if="destination === 'receive'"
        >存放位置<input v-model="location" maxlength="500" placeholder="例如 实验室 / A 柜"
      /></label>
      <template v-else>
        <label class="field">申报标题<input v-model="form.title" maxlength="80" /></label>
        <label class="field">采购用途<textarea v-model="form.purpose" rows="2" maxlength="1200" /></label>
        <details>
          <summary>背景、必要性及选材理由</summary>
          <label class="field">背景<textarea v-model="form.background" maxlength="1200" /></label>
          <label class="field">必要性<textarea v-model="form.necessity" maxlength="1200" /></label>
          <label class="field">选材理由<textarea v-model="form.selectionRationale" maxlength="1200" /></label>
        </details>
      </template>
      <GoodsReview v-model="form.rows" :receiving="destination === 'receive'" conversational />
    </fieldset>
    <footer class="dialog-actions">
      <small class="grow" :class="{ error }">{{
        error ||
        (destination === 'purchase'
          ? store.session
            ? '写入共享话题，暂不提交'
            : '只创建本机草稿'
          : destination === 'receive'
            ? '将为清单所有商品建立本机资产档案'
            : '仅更新当前对话清单')
      }}</small>
      <button class="button" :disabled="ai.writing" @click="form = undefined">返回</button>
      <button class="button primary" :disabled="ai.writing" @click="save">
        {{
          ai.writing
            ? '正在保存…'
            : destination === 'purchase'
              ? '确认创建草稿'
              : destination === 'receive'
                ? '确认入库'
                : '保存清单'
        }}
      </button>
    </footer>
  </Dialog>
</template>
<style scoped>
.actions {
  margin-top: 14px;
}
.dialog-actions {
  position: sticky;
  bottom: 0;
  background: var(--surface);
  z-index: 1;
}
.dialog-actions small {
  overflow-wrap: anywhere;
}
.dialog-body {
  margin: 0;
  min-width: 0;
  border: 0;
}
.dialog-body summary {
  cursor: pointer;
}
.dialog-body details label {
  margin-top: 8px;
}
</style>
