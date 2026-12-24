<script setup lang="ts">
import { computed } from 'vue'
import { Plus, Trash2, ChevronDown } from 'lucide-vue-next'
import { useWorkspace } from '../../store'
import { physicalCategories, quantityText } from '../../types'
import AmountInput from './AmountInput.vue'
import { blank } from '../proposals/plan'
import { money, subtotal } from '../proposals/api'
import { candidates, packed, type Product } from './goods'
const rows = defineModel<Product[]>({ required: true })
const props = defineProps<{ receiving: boolean; conversational?: boolean }>()
const store = useWorkspace()
const total = computed(() =>
  rows.value.filter((row) => props.receiving || !row.alternative).reduce((n, row) => n + subtotal(row), 0),
)
const matches = computed(() => rows.value.map((row) => candidates(row, store.assets)))
</script>
<template>
  <div class="row wrap">
    <b class="grow">核对商品 · {{ rows.length }}</b>
    <span class="muted small">{{ receiving ? '已知小计' : '已选购预算' }} ¥{{ money(total) }}</span>
    <button class="button" :disabled="rows.length >= 60" @click="rows.push({...blank(),alternative:false})"><Plus />补充商品</button>
  </div>
  <small v-if="!receiving"
    >请核对本次选购范围。勾选纳入采购后才计入预算，缺价项不计金额。库存匹配只供核对。</small
  >
  <small v-else>列表中的每一项将新建独立实体档案，请移除重复项。拆包时填写每包数量和单件单位。</small>
  <div class="review-row" v-for="(row, i) in rows" :key="row.id">
    <div class="row">
      <b class="ordinal">{{ i + 1 }}</b>
      <input class="grow" v-model="row.name" aria-label="商品名称" placeholder="商品名称" maxlength="120" />
      <label v-if="!receiving" class="row small"
        ><input
          type="checkbox"
          :checked="!row.alternative"
          @change="row.alternative = !row.alternative"
        />纳入采购</label
      >
      <select v-else v-model="row.category" aria-label="入库类别">
        <option :value="undefined">其他实体资产</option>
        <option v-for="c in physicalCategories.filter(c=>c!=='其他实体资产')" :key="c">{{ c }}</option>
      </select>
      <button class="icon-button" :aria-label="'移除商品' + (i + 1)" @click="rows.splice(i, 1)">
        <Trash2 />
      </button>
    </div>
    <div class="grid">
      <label class="field"
        >规格型号<input v-model="row.specification" maxlength="250" placeholder="待补充"
      /></label>
      <label class="field"
        >购入数量<AmountInput aria-label="购入数量" v-model="row.quantityMilli" :digits="3"
      /></label>
      <label class="field">单位<input v-model.trim="row.unit" maxlength="16" placeholder="件" /></label>
      <label class="field"
        >单价 ¥<AmountInput aria-label="商品单价" v-model="row.priceCents" :digits="2"
      /></label>
      <span class="tabular">{{ subtotal(row) ? '¥' + money(subtotal(row)) : '待核实' }}</span>
    </div>
    <div class="row wrap" v-if="receiving || row.pack">
      <label class="row small">每包数量<input class="short" v-model.trim="row.pack" placeholder="1" /></label>
      <label class="row small"
        >单件单位<input class="short" v-model.trim="row.piece" maxlength="16" placeholder="个"
      /></label>
      <b v-if="receiving"
        >入库 {{ quantityText(packed(row)) }} {{ Number(row.pack) > 1 ? row.piece : row.unit }}</b
      >
    </div>
    <small class="row wrap price-note" v-if="row.hint && !row.priceCents"
      >{{ row.hint }}
      <button class="text-button" v-if="row.suggested" @click="row.priceCents = row.suggested">
        确认单价 ¥{{ money(row.suggested) }}
      </button></small
    >
    <div class="stock" v-if="matches[i]?.length">
      <b>相似库存 · 请核对规格</b>
      <div v-for="a in matches[i]" :key="a.id" class="row wrap">
        <span class="grow">{{ a.name }} · {{ a.location || '位置未登记' }}</span>
        <span
          >{{ a.status === 'in_stock' ? '在库' : '非在库' }} {{ quantityText(a.quantityMilli) }}
          {{ a.unit }}</span
        >
        <button
          class="text-button"
          v-if="
            !receiving &&
            a.unit === row.unit &&
            a.status === 'in_stock' &&
            a.quantityMilli >= row.quantityMilli &&
            !row.alternative
          "
          @click="row.alternative = true"
        >
          改为备选
        </button>
      </div>
    </div>
    <div class="form-grid" v-if="!receiving">
      <label class="field">购买方式<input v-model="row.purchaseChannel" maxlength="20"/></label>
      <label class="field">生产厂家<input v-model="row.manufacturer" maxlength="120"/></label>
      <label class="field wide">商品链接<input v-model.trim="row.url" maxlength="1500"/></label>
    </div>
    <details v-else>
      <summary><ChevronDown :size="14" /> 品牌、型号与来源 · {{ row.purchaseChannel || '待补充' }}</summary>
      <div class="form-grid">
        <label class="field">品牌<input v-model="row.brand" maxlength="80" /></label>
        <label class="field">型号<input v-model="row.model" maxlength="160" /></label>
        <label class="field">平台<input v-model="row.purchaseChannel" maxlength="20" /></label>
        <label class="field">商品链接<input v-model.trim="row.url" maxlength="1500" /></label>
        <label v-if="receiving" class="field wide">选购理由<input v-model="row.reason" maxlength="500" /></label>
      </div>
    </details>
  </div>
</template>
<style scoped>
.review-row {
  display: grid;
  gap: 12px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
}
.grid {
  display: grid;
  grid-template-columns: minmax(120px, 1fr) 100px 80px 120px 110px;
  align-items: end;
  gap: 10px;
}
.tabular {
  text-align: right;
  line-height: 34px;
}
.short {
  width: 84px;
}
summary {
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 0.88rem;
}
.form-grid {
  margin-top: 12px;
}
.stock {
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 0.86rem;
  background: var(--subtle);
}
.price-note {
  color: var(--warn);
}
.ordinal {
  color: var(--muted);
  width: 20px;
  text-align: center;
}
@media (max-width: 850px) {
  .grid {
    grid-template-columns: minmax(0, 1fr) 88px 70px 96px 90px;
  }
}
</style>
