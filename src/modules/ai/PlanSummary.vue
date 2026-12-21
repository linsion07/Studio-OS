<script setup lang="ts">
import { computed, ref } from 'vue'
import { FileText, PackageOpen, Check, Boxes } from 'lucide-vue-next'
import { quantityText } from '../../types'
import { money, subtotal } from '../proposals/api'
import { intents, type Sheet } from './conversation'
import { candidates } from './goods'
import { useWorkspace } from '../../store'
const props = defineProps<{
  sheet: Sheet
  locked?: boolean
  preview?: boolean
}>()
const emit = defineEmits<{ accept: [index: number] }>()
const store = useWorkspace()
const stock = ref(props.sheet.intent === 'inventory')
const receiving = computed(() => (props.sheet.saved || props.sheet.intent) === 'receive')
const chosen = computed(() => props.sheet.rows.filter((r) => !r.alternative || receiving.value))
const missing = computed(() => chosen.value.filter((r) => !subtotal(r)).length)
const total = computed(() => chosen.value.reduce((sum, r) => sum + subtotal(r), 0))
const stockRows = computed(() => props.sheet.rows.map((row) => candidates(row, store.assets)))
</script>
<template>
  <section class="plan" aria-label="商品清单预览">
    <div class="row">
      <component :is="receiving ? PackageOpen : FileText" :size="18" /><b class="grow">{{ sheet.title }}</b>
      <span class="tag" :class="sheet.saved ? 'good' : 'accent'">{{
        sheet.saved ? '已保存' : intents[sheet.intent]
      }}</span>
    </div>
    <div v-if="sheet.purpose" class="purpose">{{ sheet.purpose }}</div>
    <div class="items">
      <div class="line fields">
        <span>商品与规格</span><span>数量</span><span>单价</span><span>小计</span>
      </div>
      <div class="entry" v-for="(p, i) in sheet.rows" :key="p.id">
        <div class="line">
          <div>
            <b>{{ p.name }}</b>
            <small v-if="p.alternative && !receiving">备选</small>
            <small class="desc">{{
              [
                p.brand,
                p.specification,
                p.model,
                Number(p.pack) > 1 ? p.pack + (p.piece || '件') + '/' + p.unit : '',
              ]
                .filter(Boolean)
                .join(' · ') || '规格待补充'
            }}</small>
          </div>
          <span>{{ p.quantityMilli ? quantityText(p.quantityMilli) + ' ' + p.unit : '待补充' }}</span>
          <span>{{ p.priceCents ? '¥' + money(p.priceCents) : '待核实' }}</span>
          <b>{{ subtotal(p) ? '¥' + money(subtotal(p)) : '—' }}</b>
        </div>
        <div class="row wrap warning" v-if="!p.priceCents && p.hint">
          <small>{{ p.hint }}</small>
          <button
            v-if="p.suggested && !locked && !sheet.saved"
            class="text-button"
            @click="emit('accept', i)"
          >
            <Check />确认单价 ¥{{ money(p.suggested) }}
          </button>
        </div>
        <div v-if="stock" class="stock">
          <small v-if="!stockRows[i].length">本机未匹配到相似库存</small>
          <small v-for="a in stockRows[i]" :key="a.id"
            >{{ a.name }} · {{ a.location || '位置未填' }} ·
            {{ a.status === 'in_stock' ? '在库' : '非在库' }}
            {{ quantityText(a.quantityMilli) }} {{ a.unit }}</small
          >
        </div>
      </div>
    </div>
    <div class="row wrap balance">
      <button v-if="!preview" class="text-button" :aria-pressed="stock" @click="stock = !stock">
        <Boxes />{{ stock ? '收起库存' : '查本机库存' }}
      </button>
      <span class="grow" />
      <small>{{
        missing
          ? missing + ' 项待核实 · 已知小计'
          : (sheet.saved || sheet.intent) === 'purchase'
            ? '预计采购金额'
            : '清单合计'
      }}</small>
      <strong>{{ missing && missing === chosen.length ? '待核实' : '¥' + money(total) }}</strong>
    </div>
    <details
      v-if="
        sheet.background ||
        sheet.necessity ||
        sheet.selectionRationale ||
        sheet.rows.some((r) => r.reason || r.url || r.purchaseChannel)
      "
    >
      <summary>申请说明与商品来源</summary>
      <p v-for="v in [sheet.background, sheet.necessity, sheet.selectionRationale].filter(Boolean)" :key="v">
        {{ v }}
      </p>
      <p v-for="r in sheet.rows.filter((r) => r.reason || r.url || r.purchaseChannel)" :key="r.id">
        {{ [r.name, r.reason, r.purchaseChannel, r.url].filter(Boolean).join(' · ') }}
      </p>
    </details>
    <slot />
  </section>
</template>
<style scoped>
.plan {
  white-space: normal;
  overflow-wrap: anywhere;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 16px;
  line-height: 1.55;
  margin: 12px 0 4px;
  container-type: inline-size;
  background: var(--surface);
}
.plan > .row:first-child > svg {
  color: var(--accent-text);
}
.plan b {
  margin: 0;
}
.purpose,
.desc,
details p {
  margin-top: 5px;
  color: var(--muted);
}
.desc,
.stock small {
  display: block;
}
.items {
  margin-top: 14px;
  font-variant-numeric: tabular-nums;
}
.line {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) 15% 18% 20%;
  text-align: right;
  gap: 6px;
}
.line > :first-child {
  text-align: left;
}
.entry {
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
}
.fields {
  color: var(--muted);
  font-size: 0.87rem;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--line);
}
.balance {
  margin-top: 10px;
}
.balance strong {
  font-size: 1.13rem;
  font-variant-numeric: tabular-nums;
}
.warning small {
  color: var(--warn);
}
.stock {
  margin-top: 6px;
  background: var(--subtle);
  border-radius: 8px;
  padding: 8px;
}
details {
  margin-top: 8px;
  font-size: 0.9rem;
}
summary {
  color: var(--muted);
  cursor: pointer;
}
@container (max-width:420px) {
  .fields {
    display: none;
  }
  .line {
    grid-template-columns: repeat(3, 1fr);
    font-size: 0.9rem;
  }
  .line > :first-child {
    grid-column: 1/-1;
  }
  .line > :nth-child(2) {
    text-align: left;
  }
  .line > :nth-child(3) {
    text-align: center;
  }
}
</style>
