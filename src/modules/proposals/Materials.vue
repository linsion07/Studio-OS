<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, Trash2, ChevronDown, ImagePlus, X } from 'lucide-vue-next'
import { type Material, awaitingPrice, money, subtotal } from './api'
import { picture, scaled } from './plan'
import MaterialCheckbox from '../../ui/Checkbox.vue'
const props = defineProps<{ items: Material[]; expanded?: boolean }>()
const emit = defineEmits<{ remove: [ids: string[]]; 'update:items': [items: Material[]] }>()

const selected = ref<string[]>([])
const rowIds = computed(() => props.items.map((item) => item.id))
const selectedIds = computed(() => new Set(selected.value))
const allSelected = computed(
  () => props.items.length > 0 && selected.value.length === props.items.length,
)
const partiallySelected = computed(() => selected.value.length > 0 && !allSelected.value)
const notice = ref('')

watch(rowIds, (ids) => {
  const existing = new Set(ids)
  selected.value = selected.value.filter((id) => existing.has(id))
})

function selectRow(id: string, checked: boolean) {
  selected.value = checked ? [...selected.value, id] : selected.value.filter((value) => value !== id)
  notice.value = ''
}

function selectAll(checked: boolean) {
  selected.value = checked ? rowIds.value : []
  notice.value = ''
}

function removeSelection() {
  emit('remove', selected.value)
  selectAll(false)
}
const typing = ref<Record<string, string>>({})
function editAmount(m: Material, field: 'quantityMilli' | 'priceCents', e: Event, n: number) {
  typing.value[m.id + field] = (e.target as HTMLInputElement).value
  m[field] = number(e, n)
}
const more = ref<string[]>([])
const error = ref('')
const uploading = ref(new Set<string>())
function toggle(id: string) {
  more.value = more.value.includes(id) ? more.value.filter((x) => x !== id) : [...more.value, id]
}
function open(id: string) {
  if (!more.value.includes(id)) more.value.push(id)
}
defineExpose({ open })
async function upload(m: Material, e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  if (!f || uploading.value.has(m.id)) return
  uploading.value.add(m.id)
  try {
    const image = await picture(f)
    const current = props.items.find((item) => item.id === m.id)
    if (current) current.image = image
    error.value = ''
  } catch (e) {
    error.value = String(e)
  } finally {
    uploading.value.delete(m.id)
    input.value = ''
  }
}
function number(e: Event, n: number) {
  const el = e.target as HTMLInputElement
  const v = scaled(el.value.trim(), n)
  el.setCustomValidity(v ? '' : '请检查数值与小数位数')
  return v
}
function setAlternative(ids: ReadonlySet<string>, alternative: boolean) {
  let changed = 0
  const updated = props.items.map((material) => {
    if (!ids.has(material.id) || material.alternative === alternative) return material
    changed++
    return { ...material, alternative }
  })
  if (changed) emit('update:items', updated)
  notice.value = changed
    ? (alternative ? '已转为备选 · ' : '已纳入采购 · ') + changed + ' 项'
    : '当前状态一致'
}

function bulk(alternative: boolean) {
  if (!selected.value.length) return
  setAlternative(selectedIds.value, alternative)
  selected.value = []
}

function status(material: Material) {
  if (material.alternative) return '备选'
  return awaitingPrice(material) ? '待核实' : '已选购'
}
</script>
<template>
  <div class="goods">
    <div v-if="items.length" class="row batch">
      <span class="grow batch-label" role="status">
        <template v-if="selected.length">已勾选 {{ selected.length }} 项</template>
        <template v-else-if="notice"><Check :size="15" aria-hidden="true" />{{ notice }}</template>
        <template v-else>勾选材料以批量操作</template>
      </span>
      <button class="button" :disabled="!selected.length" @click="bulk(false)">纳入采购</button>
      <button class="button" :disabled="!selected.length" @click="bulk(true)">转为备选</button>
      <button class="button danger" :disabled="!selected.length" @click="removeSelection">移除</button>
      <button class="text-button" :disabled="!selected.length" @click="selectAll(false)">
        取消勾选
      </button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <div v-if="items.length" class="goodsrow legend">
      <MaterialCheckbox
        label="全选材料"
        :checked="allSelected"
        :mixed="partiallySelected"
        @change="selectAll"
      />
      <span>名称 / 规格型号</span>
      <span class="goods-number">数量</span>
      <span class="goods-unit">单位</span>
      <span class="goods-number">单价 ¥</span>
      <span class="goods-number">小计 ¥</span>
      <span class="goods-status-heading">采购状态</span>
      <span class="goods-actions-heading">操作</span>
    </div>
    <TransitionGroup name="flow"><div
      v-for="(m, i) in items"
      :key="m.id"
      class="goodsitem"
      :class="{ 'is-checked': selectedIds.has(m.id) }"
    >
      <div class="goodsrow">
        <MaterialCheckbox
          :label="'勾选第 ' + (i + 1) + ' 项' + (m.name ? ' ' + m.name : '')"
          :checked="selectedIds.has(m.id)"
          @change="selectRow(m.id, $event)"
        />
        <div class="names">
          <input
            :id="m.id + 'name'"
            v-model="m.name"
            maxlength="140"
            placeholder="商品名称"
            aria-label="名称"
          /><input
            :id="m.id + 'spec'"
            v-model="m.specification"
            maxlength="300"
            placeholder="规格型号"
            aria-label="规格型号"
          />
        </div>
        <input
          :id="m.id + 'quantity'"
          aria-label="数量"
          class="goods-number"
          inputmode="decimal"
          :value="typing[m.id + 'quantityMilli'] ?? (m.quantityMilli ? m.quantityMilli / 1000 : '')"
          @input="editAmount(m, 'quantityMilli', $event, 3)"
          @blur="delete typing[m.id + 'quantityMilli']"
          @change="m.quantityMilli = number($event, 3)"
          placeholder="数量"
        />
        <input
          :id="m.id + 'unit'"
          aria-label="单位"
          class="goods-unit"
          v-model="m.unit"
          maxlength="16"
          placeholder="单位"
        />
        <input
          :id="m.id + 'price'"
          aria-label="单价"
          class="goods-number"
          :class="{ 'unverified-price': awaitingPrice(m) }"
          inputmode="decimal"
          :value="typing[m.id + 'priceCents'] ?? (m.priceCents ? m.priceCents / 100 : '')"
          @input="editAmount(m, 'priceCents', $event, 2)"
          @blur="delete typing[m.id + 'priceCents']"
          @change="m.priceCents = number($event, 2)"
          placeholder="待核实"
        />
        <span
          class="tabular goods-number"
          :class="{ muted: m.alternative, 'budget-pending': m.alternative && awaitingPrice(m) }"
          :title="awaitingPrice(m) ? '数量或单价待核实' : money(subtotal(m))"
        >
          {{ awaitingPrice(m) ? (m.alternative ? '待核实' : '—') : money(subtotal(m)) }}
        </span>
        <button
          class="tag material-state"
          :class="{
            good: !m.alternative && !awaitingPrice(m),
            warn: !m.alternative && awaitingPrice(m),
          }"
          :aria-pressed="!m.alternative"
          :aria-label="status(m) + '，' + (m.alternative ? '纳入采购' : '转为备选')"
          :title="m.alternative ? '纳入采购' : '转为备选'"
          @click="setAlternative(new Set([m.id]), !m.alternative)"
        >
          <Check v-if="!m.alternative && !awaitingPrice(m)" :size="13" aria-hidden="true" />{{
            status(m)
          }}
        </button>
        <button
          class="icon-button goods-expander"
          aria-label="商品详情"
          :aria-expanded="expanded || more.includes(m.id)"
          @click="toggle(m.id)"
          v-if="!expanded"
        >
          <ChevronDown /></button
        ><span v-else />
        <button class="icon-button" aria-label="移除材料" @click="emit('remove', [m.id])">
          <Trash2 />
        </button>
      </div>
      <Transition name="material-detail">
        <div
          v-show="expanded || more.includes(m.id)"
          class="material-detail"
          :inert="!(expanded || more.includes(m.id))"
        >
          <div class="material-detail-clip">
            <div class="meta">
              <label class="field">品牌<input v-model="m.brand" maxlength="80" /></label>
              <label class="field">型号<input v-model="m.model" maxlength="160" /></label>
              <label class="field"
                >来源平台<input
                  v-model="m.purchaseChannel"
                  maxlength="20"
                  :id="m.id + 'source'"
                  placeholder="平台或官网"
              /></label>
              <label class="field"
                >商品链接<input
                  :id="m.id + 'url'"
                  v-model.trim="m.url"
                  maxlength="1500"
                  placeholder="https://"
              /></label>
              <label class="field reason"
                >选购理由<input
                  v-model="m.reason"
                  maxlength="500"
                  placeholder="说明规格、价格或用途上的优势"
              /></label>
              <div class="material-image">
                <img v-if="m.image" :src="m.image" alt="商品图" />
                <label class="button image-action">
                  <ImagePlus aria-hidden="true" />{{
                    uploading.has(m.id) ? '处理中' : m.image ? '更换' : '图片'
                  }}
                  <input
                    type="file"
                    :aria-label="m.image ? '更换商品图片' : '添加商品图片'"
                    accept="image/png,image/jpeg,image/webp"
                    :disabled="uploading.has(m.id)"
                    @change="upload(m, $event)"
                  />
                </label>
                <button
                  v-if="m.image"
                  class="icon-button"
                  aria-label="移除商品图片"
                  @click="m.image = ''"
                >
                  <X aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </div></TransitionGroup>
  </div>
</template>
