<script setup lang="ts">
import { computed } from 'vue'
import { Trash2, CopyPlus } from 'lucide-vue-next'
import { useWorkspace } from '../../store'
import { money, subtotal, type Material, type SchoolRow, type Course } from './api'
import { rowFor, courseLabel, syncRow } from './school'
import MultiChoice from '../../ui/MultiChoice.vue'
import { choices } from '../../ui/multiChoice'
import AmountInput from '../ai/AmountInput.vue'
const props = defineProps<{ items: Material[]; locked: boolean; preview?: boolean }>()
const emit = defineEmits<{ remove: [ids: string[]] }>()
const store = useWorkspace()
const presets = computed(() => (props.preview ? [] : store.settings.courseTemplates || []))
const fields = [
  { key: 'teacher', label: '申报老师', placeholder: '姓名', limit: 48 },
  { key: 'major', label: '专业', placeholder: '专业名称', limit: 80 },
  { key: 'course', label: '对应课程', placeholder: '课程名称', limit: 80 },
  { key: 'lab', label: '实验室（房间号）', placeholder: '房间号', limit: 48 },
] as const
const fieldsWithOptions = computed(() =>
  fields.map((f) => ({
    ...f,
    options: choices(props.preview ? previewOptions[f.key] : presets.value.map((c) => c[f.key] || '')),
  })),
)
const previewOptions = {
  teacher: ['示例老师', '示例助教'],
  major: ['电子信息', '自动化'],
  course: ['电子技术实验', '模拟电路'],
  lab: ['示例实验室', 'A102'],
}
const rows = computed(() => props.items.map((m) => ({ m, row: rowFor(m) })))
function preset(e: Event, index?: number) {
  const target = e.target as HTMLSelectElement
  const c = presets.value[Number(target.value)]
  if (!c || !target.value) return
  const patch = Object.fromEntries(Object.entries(c).filter(([, value]) => value.trim()))
  for (const [i, { m, row }] of rows.value.entries()) {
    if (index === undefined || index === i) syncRow(m, { ...row, ...patch })
  }
  target.value = ''
}
function update(m: Material, r: SchoolRow, patch: Partial<Course> = {}) {
  syncRow(m, { ...r, ...patch })
}
function setSpec(m: Material, e: Event) {
  m.specification = (e.target as HTMLInputElement).value
  m.model = ''
  m.brand = ''
}
function select(m: Material, r: SchoolRow, j: number) {
  syncRow(m, { ...r, selected: j })
}
function merge(i: number) {
  const { m, row } = rows.value[i]
  const current = rows.value[i - 1]
  const target = current.row.quotes.findIndex(
    (q, j) =>
      j !== current.row.selected && !q.priceCents && !q.method && !q.manufacturer && !q.note && !q.address,
  )
  if (target < 0) return store.message('上一项已没有空的报价行')
  const offered = row.quotes.filter((q) => q.priceCents || q.method || q.address || q.manufacturer || q.note)
  if (offered.length !== 1 || m.quantityMilli !== current.m.quantityMilli || m.unit !== current.m.unit)
    return store.message('请核对两项的单位、数量，当前项只能有一条报价')
  if (
    !confirm(
      '将「' + m.name + '」作为「' + current.m.name + '」的另一份报价？将沿用上一项的名称、规格和课程。',
    )
  )
    return
  current.row.quotes[target] = { ...offered[0] }
  update(current.m, current.row)
  emit('remove', [m.id])
}
</script>
<template>
  <fieldset :disabled="locked" class="college">
    <div v-if="presets.length && !locked && items.length > 1" class="row">
      <select aria-label="整单套用模板" @change="preset($event)">
        <option value="">为全部物料选择老师与专业</option>
        <option v-for="(c, k) in presets" :key="k" :value="k">{{ courseLabel(c) }}</option>
      </select>
    </div>
    <section v-for="({ m, row }, i) in rows" :key="m.id" class="panel material-block" :id="'row-' + m.id">
      <div class="row wrap block-heading">
        <b>物料 {{ i + 1 }}</b>
        <select v-if="presets.length && !locked" aria-label="老师与专业模板" @change="preset($event, i)">
          <option value="">套用老师与专业</option>
          <option v-for="(c, k) in presets" :key="k" :value="k">{{ courseLabel(c) }}</option>
        </select>
        <RouterLink
          v-if="!preview && !presets.length && !locked && i === 0"
          class="small"
          to="/settings/excel"
          >设置老师与专业模板</RouterLink
        >
        <span class="grow" />
        <button v-if="m.alternative" type="button" class="button" @click="m.alternative = false">
          备选 · 纳入申购
        </button>
        <b v-else class="tabular">意向总价　{{ subtotal(m) ? '¥' + money(subtotal(m)) : '待填写' }}</b>
        <button v-if="i && !locked" type="button" class="text-button" @click="merge(i)">
          <CopyPlus />合入上一项报价
        </button>
        <button
          v-if="!locked && !preview"
          class="icon-button"
          aria-label="移除物料"
          title="移除物料"
          type="button"
          @click="emit('remove', [m.id])"
        >
          <Trash2 />
        </button>
      </div>
      <div class="item-facts">
        <label class="field"
          >物资设备名称<input
            :id="m.id + 'name'"
            v-model="m.name"
            maxlength="140"
            placeholder="例如 3D 打印机"
        /></label>
        <label class="field"
          >规格型号<input
            :value="[m.brand, m.specification, m.model].filter(Boolean).join(' ')"
            maxlength="300"
            @input="setSpec(m, $event)"
            placeholder="型号、规格或配置"
        /></label>
        <label class="field">单位<input v-model="m.unit" maxlength="16" placeholder="台" /></label>
        <label class="field">数量<AmountInput v-model="m.quantityMilli" :digits="3" /></label>
      </div>
      <div class="course-fields">
        <MultiChoice
          v-for="field in fieldsWithOptions"
          :key="field.key"
          :label="field.label"
          :placeholder="field.placeholder"
          :options="field.options"
          :limit="field.limit"
          :disabled="locked"
          :model-value="row[field.key]"
          @update:model-value="update(m, row, { [field.key]: $event })"
        />
      </div>
      <div class="quotes">
        <div class="quote-line quote-header">
          <span>意向</span><span>单价 ¥</span><span>总价 ¥</span><span>购买方式</span><span>生产厂家</span
          ><span>购买地址或链接</span><span>备注</span>
        </div>
        <div v-for="(q, j) in row.quotes" :key="j" class="quote-line" :class="{ picked: j === row.selected }">
          <input
            type="radio"
            :name="'intent-' + m.id"
            :aria-label="'意向报价 ' + (j + 1)"
            :checked="j === row.selected"
            @change="select(m, row, j)"
          />
          <AmountInput
            :model-value="q.priceCents"
            :digits="2"
            aria-label="单价"
            @update:model-value="
              (v) => {
                q.priceCents = v
                update(m, row)
              }
            "
          />
          <span class="tabular">{{
            q.priceCents ? money(subtotal({ ...m, priceCents: q.priceCents })) : '—'
          }}</span>
          <input
            v-model="q.method"
            maxlength="20"
            aria-label="购买方式"
            placeholder="平台或线下"
            @input="update(m, row)"
          />
          <input v-model="q.manufacturer" maxlength="120" aria-label="生产厂家" @input="update(m, row)" />
          <input v-model="q.address" maxlength="1500" aria-label="购买地址或链接" @input="update(m, row)" />
          <input v-model="q.note" maxlength="300" aria-label="备注" @input="update(m, row)" />
        </div>
      </div>
    </section>
  </fieldset>
</template>
<style scoped>
.college {
  border: none;
  display: grid;
  gap: 14px;
  margin: 0;
  container-type: inline-size;
}
.material-block {
  min-width: 0;
  overflow: hidden;
}
.block-heading {
  padding: 10px 16px;
  border-bottom: 1px solid var(--line);
}
select {
  max-width: min(380px, 45cqw);
}
.item-facts,
.course-fields {
  display: grid;
  grid-template-columns: 1fr 1.3fr 90px 100px;
  gap: 12px;
  padding: 14px 16px 0;
}
.course-fields {
  grid-template-columns: 0.85fr 1fr 1.35fr 1fr;
  padding: 12px 16px 16px;
}
.field {
  min-width: 0;
}
.quotes {
  overflow-x: auto;
}
.quote-line {
  min-width: 674px;
  display: grid;
  grid-template-columns: 40px minmax(80px, 0.85fr) minmax(78px, 0.9fr) 1fr 1.35fr 2fr 1fr;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  border-top: 1px solid var(--line);
}
.quote-header {
  padding-block: 8px;
  background: var(--subtle);
  color: var(--muted);
  font-size: 0.93rem;
}
.quote-line :first-child {
  justify-self: center;
}
.quote-line :nth-child(3) {
  text-align: right;
  padding-right: 6px;
}
.quote-line input:not([type='radio']) {
  width: 100%;
  min-width: 0;
}
.quote-line input[type='radio'] {
  accent-color: var(--accent);
  width: 16px;
  height: 16px;
}
.picked {
  background: var(--accent-soft);
}
.picked .tabular {
  color: var(--accent-text);
  font-weight: 600;
}
@container (max-width:700px) {
  .item-facts,
  .course-fields {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
