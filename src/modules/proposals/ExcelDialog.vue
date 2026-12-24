<script setup lang="ts">
import { computed } from 'vue'
import { Save } from 'lucide-vue-next'
import Dialog from '../../ui/Dialog.vue'
import { money, budget, subtotal, type Proposal } from './api'
import { specification, type SchoolFields } from './college'
import { rowFor } from './school'
const props = defineProps<{
  doc: Proposal
  form: SchoolFields
  draft: boolean
  issue: boolean
  frozen: boolean
  busy: boolean
  error: string
  saved: string
  legacy: boolean
}>()
const emit = defineEmits<{ close: []; submit: []; legacy: [] }>()
const rows = computed(() =>
  props.doc.content.materials
    .filter((m) => !m.alternative)
    .map((m) => ({ m, row: rowFor(m, { ...props.form, teacher: props.form.teacher || props.doc.teacher }) })),
)
</script>
<template>
  <Dialog title="申购清单预览" :busy="busy" wide @close="emit('close')">
    <div class="dialog-body">
      <div class="row wrap">
        <b>{{ doc.applicationNo }} · V{{ doc.revision }}</b>
        <span class="tag accent">{{
          draft ? '草稿' : issue ? '定稿中' : frozen ? '本机定稿' : '历史版本'
        }}</span>
        <span class="grow" /><small>Excel · A4 横向 · {{ rows.length }} 项</small>
      </div>
      <h2>{{ form.heading }}</h2>
      <div class="excel-preview">
        <table>
          <thead>
            <tr>
              <th
                v-for="label in [
                  '序号',
                  '实验室（房间号）',
                  '对应课程',
                  '物资设备名称',
                  '规格型号',
                  '申报老师',
                  '单位',
                  '数量',
                  '单价',
                  '总价',
                  '意向总价',
                  '购买方式',
                  '生产厂家',
                  '购买地址或链接',
                  '备注',
                ]"
                :key="label"
              >
                {{ label }}
              </th>
            </tr>
          </thead>
          <tbody v-for="({ m, row }, i) in rows" :key="m.id">
            <tr v-for="(q, j) in row.quotes" :key="j">
              <template v-if="!j"
                ><td
                  v-for="(v, k) in [
                    i + 1,
                    row.lab,
                    row.course,
                    m.name,
                    specification(m),
                    row.teacher,
                    m.unit,
                    m.quantityMilli / 1000,
                  ]"
                  :key="k"
                  rowspan="3"
                >
                  {{ v }}
                </td></template
              >
              <td :class="{ picked: j === row.selected }">{{ q.priceCents ? money(q.priceCents) : '' }}</td>
              <td :class="{ picked: j === row.selected }">
                {{ q.priceCents ? money(subtotal({ ...m, priceCents: q.priceCents })) : '' }}
              </td>
              <td v-if="!j" rowspan="3">
                <b>{{ subtotal(m) ? money(subtotal(m)) : '—' }}</b>
              </td>
              <td
                v-for="(v, k) in [q.method, q.manufacturer, q.address, q.note]"
                :key="k"
                :class="{ picked: j === row.selected }"
              >
                {{ v }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <small v-if="saved" role="status">已保存至 {{ saved }}</small>
      <small v-if="error" class="error" role="alert">{{ error }}</small>
    </div>
    <footer class="dialog-actions">
      <b class="grow">意向总价　¥{{ money(budget(doc.content)) }}</b>
      <button v-if="legacy" class="text-button" :disabled="busy" @click="emit('legacy')">
        旧版 PDF 原件
      </button>
      <button class="button" :disabled="busy" @click="emit('close')">返回</button>
      <button class="button primary" :disabled="busy || !rows.length" @click="emit('submit')">
        <Save />{{ busy ? '处理中…' : draft ? '保存草稿 Excel' : '另存 Excel' }}
      </button>
    </footer>
  </Dialog>
</template>
<style scoped>
:global(dialog:has(.excel-preview)) {
  width: min(1540px, calc(100vw - 36px));
}
.dialog-body {
  grid-template-columns: minmax(0, 1fr);
  overflow-wrap: anywhere;
}
.excel-preview {
  overflow: auto;
  max-height: 52vh;
}
table {
  min-width: 1220px;
  table-layout: fixed;
  border-collapse: collapse;
}
td,
th {
  border: 1px solid var(--line);
  padding: 7px;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: center;
  vertical-align: middle;
  height: 32px;
}
th {
  background: var(--subtle);
  position: sticky;
  top: 0;
}
th:first-child {
  width: 52px;
}
th:nth-child(14) {
  width: 210px;
}
.picked {
  color: var(--accent-text);
  font-weight: 600;
}
</style>
