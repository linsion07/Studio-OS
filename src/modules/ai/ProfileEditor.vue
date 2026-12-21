<script setup lang="ts">
import { ref, reactive, computed, onBeforeUnmount, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { RefreshCw, Activity, ScanLine, Trash2 } from 'lucide-vue-next'
import Dialog from '../../ui/Dialog.vue'
import { providers, useModels, type Profile } from './models'
import type { Usage } from './meter'
const props = defineProps<{ original?: Profile; initial: string }>()
const emit = defineEmits<{ close: [] }>()
const models = useModels()
const slot = props.original?.slot ?? Array.from({ length: 16 }, (_, i) => i).find((i) => !models.get(i))!
const source = ref(props.initial)
const form = reactive({
  name: props.initial,
  base: providers[props.initial],
  model: '',
  vision: 'unknown',
  plain: false,
  usage: false,
  ...props.original,
  key: '',
  forget: false,
})
const priceIn = ref(String(props.original?.input ?? '')),
  priceOut = ref(String(props.original?.output ?? ''))
const retained = computed(
  () => props.original?.hasKey && props.original.base === form.base.trim().replace(/\/+$/, ''),
)
const ids = ref<string[]>([]),
  err = ref(''),
  info = ref(''),
  request = ref(''),
  running = ref('')
const busy = computed(() => !!request.value || models.saving)
watch(
  () => [form.base, form.key, form.forget],
  () => {
    ids.value = []
  },
)
watch(
  () => [form.model, form.base, form.key, form.forget],
  () => {
    info.value = ''
    err.value = ''
    form.vision = 'unknown'
  },
)
watch(
  () => form.base,
  () => {
    form.key = ''
    form.forget = false
  },
)
function preset() {
  form.name = source.value
  form.base = providers[source.value]
  form.model = ''
  priceIn.value = priceOut.value = ''
  form.usage = false
  form.plain = false
}
function payload() {
  return {
    ...form,
    input: priceIn.value === '' ? null : Number(priceIn.value),
    output: priceOut.value === '' ? null : Number(priceOut.value),
  }
}
function stop() {
  if (request.value) void invoke('cancel_service', { id: request.value }).catch(() => {})
}
onBeforeUnmount(stop)
async function probe(kind: string) {
  if (busy.value || !form.base.trim()) return
  if (kind !== 'list' && !form.model.trim()) {
    err.value = '请先选择或输入模型 ID'
    return
  }
  err.value = info.value = ''
  const id = crypto.randomUUID()
  request.value = id
  running.value = kind
  try {
    if (kind !== 'list') models.check()
    const result = await invoke<{ models?: string[]; ms: number; usage: Usage | null }>('probe_model', {
      id,
      slot,
      kind,
      update: payload(),
    })
    if (kind === 'list') {
      ids.value = result.models || []
      info.value = '已获取 ' + ids.value.length + ' 个模型，请选择或输入 ID'
    } else {
      models.record(payload(), result.usage)
      if (kind === 'vision') form.vision = 'yes'
      info.value = (kind === 'vision' ? '测试图识别正确' : '对话接口可用') + ' · ' + result.ms + ' ms'
    }
  } catch (e) {
    err.value = String(e)
  } finally {
    request.value = ''
    running.value = ''
  }
}
async function save(remove = false) {
  if (busy.value) return
  if (!remove && !form.name.trim()) {
    err.value = '请填写显示名称'
    return
  }
  if (
    !remove &&
    props.original?.hasKey &&
    (form.forget || !retained.value) &&
    !confirm('保存后将移除此配置原有的密钥，继续吗？')
  )
    return
  if (remove && !confirm('移除此模型和对应本机凭据？使用它的任务会恢复默认分配。')) return
  try {
    await models.save(slot, remove ? { clear: true } : payload())
    emit('close')
  } catch (e) {
    err.value = String(e)
  }
}
</script>
<template>
  <Dialog :title="original ? '编辑模型' : '添加模型'" :busy="busy" @close="emit('close')">
    <form @submit.prevent="save()">
      <fieldset class="dialog-body" :disabled="busy">
        <div class="pair">
          <label class="field"
            >供应商<select v-model="source" @change="preset">
              <option v-for="(_, n) in providers" :key="n">{{ n }}</option>
            </select></label
          >
          <label class="field">显示名称<input v-model.trim="form.name" required maxlength="38" /></label>
        </div>
        <label class="field"
          >接口地址 · Base URL<input
            type="url"
            v-model.trim="form.base"
            required
            placeholder="https://example.com/v1"
            autocomplete="off"
        /></label>
        <label class="field"
          >API Key<input
            type="password"
            autocomplete="new-password"
            v-model="form.key"
            :disabled="form.forget"
            :placeholder="retained ? '留空保留现有密钥' : '本地免密服务可留空'"
        /></label>
        <label v-if="retained" class="row small"
          ><input type="checkbox" v-model="form.forget" />保存时清除现有密钥</label
        >
        <div class="row end">
          <label class="field grow"
            >模型 ID<input
              v-model.trim="form.model"
              required
              placeholder="手动输入或从接口获取"
              maxlength="180"
              list="live-models"
          /></label>
          <button class="button" type="button" :disabled="!form.base" @click="probe('list')">
            <RefreshCw />{{ running === 'list' ? '获取中…' : '获取模型' }}
          </button>
        </div>
        <datalist id="live-models"><option v-for="id in ids" :key="id" :value="id" /></datalist>
        <select
          v-if="ids.length"
          aria-label="可用模型"
          @change="form.model = ($event.target as HTMLSelectElement).value"
        >
          <option value="" disabled selected>选择模型（{{ ids.length }}）</option>
          <option v-for="id in ids" :key="id">{{ id }}</option>
        </select>
        <div class="row wrap">
          <button type="button" class="button" @click="probe('chat')"><Activity />测试连接</button>
          <button type="button" class="button" @click="probe('vision')"><ScanLine />测试图片</button>
          <select v-model="form.vision" aria-label="图片能力">
            <option value="unknown">视觉待核实</option>
            <option value="yes">支持图片</option>
            <option value="no">仅文字</option>
          </select>
        </div>
        <small>测试会向所填地址发送简短文字或内置色块图，可能产生费用。密钥保存在 Windows 凭据管理器。</small>
        <details>
          <summary>兼容性与计价</summary>
          <label class="row small"
            ><input type="checkbox" v-model="form.plain" />商品识别仅通过提示词要求 JSON</label
          >
          <label class="row small"
            ><input type="checkbox" v-model="form.usage" />请求流式 Token 统计（部分服务不支持）</label
          >
          <div class="pair">
            <label class="field"
              >输入单价（元 / 百万 Token）<input
                type="number"
                v-model="priceIn"
                min="0"
                max="1000000"
                step="any"
                placeholder="未设置"
            /></label>
            <label class="field"
              >输出单价（元 / 百万 Token）<input
                type="number"
                v-model="priceOut"
                min="0"
                max="1000000"
                step="any"
                placeholder="未设置"
            /></label>
          </div>
        </details>
      </fieldset>
      <div v-if="info || err || request" role="status" class="notice" :class="{ error: err }">
        {{ err || info || '正在请求服务…' }}
      </div>
      <footer class="dialog-actions">
        <button v-if="original" type="button" class="text-button danger" :disabled="busy" @click="save(true)">
          <Trash2 />移除
        </button>
        <span class="grow" />
        <button v-if="request" class="button" type="button" @click="stop">停止请求</button>
        <button v-else class="button" type="button" :disabled="busy" @click="emit('close')">取消</button>
        <button class="button primary" :disabled="busy">保存模型</button>
      </footer>
    </form>
  </Dialog>
</template>
<style scoped>
fieldset {
  border: 0;
  margin: 0;
  min-width: 0;
}
.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.end {
  align-items: end;
}
.notice {
  padding: 8px 16px;
  color: var(--good);
}
.notice.error {
  color: var(--bad);
}
summary {
  cursor: pointer;
  font-weight: 600;
}
details > * + * {
  margin-top: 10px;
}
form {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
fieldset {
  overflow: auto;
}
select {
  max-width: 100%;
}
</style>
