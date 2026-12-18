<script setup lang="ts">
import { ref } from 'vue'
import { Trash2, ChevronDown, ImagePlus } from 'lucide-vue-next'
import { type Material, money, subtotal } from './api'
import { picture, scaled } from './plan'
const props = defineProps<{ items: Material[]; expanded?: boolean }>()
const emit = defineEmits<{ remove: [ids: string[]] }>()
function removeSelection() {
  emit('remove', selected.value)
  selected.value = []
}
const typing = ref<Record<string, string>>({})
function editAmount(m: Material, field: 'quantityMilli' | 'priceCents', e: Event, n: number) {
  typing.value[m.id + field] = (e.target as HTMLInputElement).value
  m[field] = number(e, n)
}
const selected = ref<string[]>([]),
  more = ref<string[]>([]),
  error = ref('')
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
  if (!f) return
  try {
    m.image = await picture(f)
    error.value = ''
  } catch (e) {
    error.value = String(e)
  }
  input.value = ''
}
function number(e: Event, n: number) {
  const el = e.target as HTMLInputElement
  const v = scaled(el.value.trim(), n)
  el.setCustomValidity(v ? '' : '请检查数值与小数位数')
  return v
}
function bulk(alt: boolean) {
  props.items.filter((m) => selected.value.includes(m.id)).forEach((m) => (m.alternative = alt))
  selected.value = []
}
</script>
<template>
  <div class="goods">
    <div v-if="selected.length" class="row batch">
      <span class="grow">已勾选 {{ selected.length }} 项</span
      ><button class="button" @click="bulk(false)">全部选定</button
      ><button class="button" @click="bulk(true)">转为备选</button
      ><button class="button danger" @click="removeSelection">移除</button>
    </div>
    <p v-if="error" class="error">{{ error }}</p>
    <div class="goodsrow legend">
      <input
        type="checkbox"
        aria-label="全选"
        :checked="items.length > 0 && selected.length === items.length"
        @change="selected = selected.length === items.length ? [] : items.map((m) => m.id)"
      /><span>名称 / 规格型号</span><span>数量</span><span>单位</span><span>单价 ¥</span
      ><span>小计 ¥</span><span>方案</span>
    </div>
    <div v-for="(m, i) in items" :key="m.id" class="goodsitem">
      <div class="goodsrow">
        <input
          type="checkbox"
          v-model="selected"
          :value="m.id"
          :aria-label="'勾选第' + (i + 1) + '项'"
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
          v-model="m.unit"
          maxlength="16"
          placeholder="单位"
        />
        <input
          :id="m.id + 'price'"
          aria-label="单价"
          inputmode="decimal"
          :value="typing[m.id + 'priceCents'] ?? (m.priceCents ? m.priceCents / 100 : '')"
          @input="editAmount(m, 'priceCents', $event, 2)"
          @blur="delete typing[m.id + 'priceCents']"
          @change="m.priceCents = number($event, 2)"
          placeholder="待核实"
        />
        <span class="tabular" :class="{ muted: m.alternative }">{{ money(subtotal(m)) }}</span>
        <button
          class="tag"
          :class="{ accent: !m.alternative }"
          :aria-pressed="!m.alternative"
          @click="m.alternative = !m.alternative"
        >
          {{ m.alternative ? '备选' : '选定' }}
        </button>
        <button
          class="icon-button"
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
      <div class="meta" v-if="expanded || more.includes(m.id)">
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
          >选购理由<input v-model="m.reason" maxlength="500" placeholder="说明规格、价格或用途上的优势"
        /></label>
        <div class="row">
          <img v-if="m.image" :src="m.image" width="40" height="40" alt="商品图" /><label class="button"
            ><ImagePlus />图片<input
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp"
              @change="upload(m, $event)" /></label
          ><button v-if="m.image" class="text-button" @click="m.image = ''">清除</button>
        </div>
      </div>
    </div>
  </div>
</template>
