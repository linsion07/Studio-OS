<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ArrowUp,
  ChevronLeft,
  Ellipsis,
  Plus,
  Save,
  Search,
  Trash2,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-vue-next'
import { useDirectory, jump } from '../design/navigation'
import ActionButton from '../ui/ActionButton.vue'
import Checkbox from '../ui/Checkbox.vue'
import CommandMenu from '../ui/CommandMenu.vue'
import Dialog from '../ui/Dialog.vue'
import ThemePreview from '../ui/ThemePreview.vue'
const sampleTheme=ref('light')
import PlanSummary from './ai/PlanSummary.vue'
import {blank} from './proposals/plan'
import NumberTicker from '../ui/NumberTicker.vue'

import CollegeRows from './proposals/CollegeRows.vue'
import { newMaterial, rowFor, syncRow } from './proposals/school'

const sampleItem = newMaterial({ course: '电子技术实验', lab: '示例实验室', teacher: '示例老师' })
Object.assign(sampleItem, { name: '开发板', unit: '块', specification: 'ESP32', quantityMilli: 2000 })
const sampleRow = rowFor(sampleItem)
sampleRow.quotes.forEach((quote, i) => {
  quote.method = ['商城', '官网', '线下'][i]
  quote.priceCents = [2400, 2600, 2800][i]
})
syncRow(sampleItem, sampleRow)
const quoteItems = ref([sampleItem])
const selected = ref(false)
const example={id:'preview',title:'桥梁结构模型材料',intent:'purchase' as const,purpose:'制作桥梁桁架',background:'',necessity:'',selectionRationale:'',rows:[{...blank(),name:'椴木板',specification:'300 × 200 × 3 mm',quantityMilli:2000,unit:'张',priceCents:1200,alternative:false}]}
const dialog = ref(false)
const menu = ref<InstanceType<typeof CommandMenu>>()
const sample = () => ['开发板', '传感器', '连接线'].map((label, id) => ({ label, id, checked: id === 0 }))
const items = ref(sample())
let nextId = 3
const term = ref('')
const outcome = ref('成功')
const enabled = ref(true)
const picked = computed(() => items.value.filter((x) => x.checked).length)
const filtered = computed(() => items.value.filter((x) => x.label.includes(term.value.trim())))
const actions = computed(() => [
  { label: '添加一行', icon: Plus, run: add },
  {
    label: '删除勾选行',
    icon: Trash2,
    disabled: !picked.value,
    run: () => (items.value = items.value.filter((x) => !x.checked)),
  },
  {
    label: '恢复示例',
    icon: RotateCcw,
    run: () => {
      items.value = sample()
      term.value = ''
    },
  },
])
function add() {
  term.value = ''
  items.value.unshift({ id: nextId++, label: '示例材料 ' + nextId, checked: false })
}
function first(id: number) {
  const index = items.value.findIndex((x) => x.id === id)
  if (index > 0) items.value.unshift(...items.value.splice(index, 1))
}
async function simulate() {
  const fail = outcome.value === '失败'
  await new Promise((resolve) => setTimeout(resolve, 950))
  if (fail) throw new Error('示例失败')
}
useDirectory(() => [
  {
    label: '交互示例',
    rows: [
      { label: '控件与反馈', icon: SlidersHorizontal, run: () => jump('feedback') },
      { label: '列表与菜单', run: () => jump('list') },
      { label: '语义颜色', run: () => jump('palette') },
    ],
  },
])
</script>
<template>
  <div class="page preview">
    <header class="page-header">
      <div>
        <h1>组件预览</h1>
        <p>使用当前外观演示交互。示例操作不会写入工作区。</p>
      </div>
      <RouterLink class="button" to="/settings"><ChevronLeft />返回设置</RouterLink>
    </header>
    <section id="feedback">
      <h2>控件与反馈</h2>
      <div class="row wrap">
        <div class="seg">
          <button :aria-pressed="!selected" @click="selected=false">备选</button>
          <button :aria-pressed="selected" @click="selected=true">纳入采购</button>
        </div>
        <span class="tabular">示例预算 ¥<NumberTicker :value="selected?24:0" /></span>
        <small>3 包 × 100 个 · 入库 300 个</small>
      </div>
      <div class="settings-row">
        <span class="detail-label"><b>按钮反馈</b><small>选择结果，点击保存查看状态过渡</small></span>
        <div class="row">
          <select aria-label="模拟结果" v-model="outcome">
            <option>成功</option>
            <option>失败</option>
          </select>
          <ActionButton
            label="保存示例"
            class="primary"
            :action="simulate"
            :disabled="!enabled"
            failure="失败，重试"
            ><Save
          /></ActionButton>
        </div>
      </div>
      <label class="settings-row"
        ><span>启用保存按钮</span><input type="checkbox" role="switch" v-model="enabled"
      /></label>
      <div class="settings-row">
        <span>模态窗口</span><button class="button" @click="dialog = true">打开弹窗</button>
      </div>
    </section>
    <section id="list" @contextmenu.prevent="menu?.show($event)">
      <div class="row wrap">
        <h2 class="grow">列表与菜单</h2>
        <label class="search-input"
          ><Search /><input v-model="term" aria-label="筛选示例" placeholder="筛选示例"
        /></label>
        <button class="button" @click="add"><Plus />添加</button>
        <button class="icon-button" aria-label="列表操作" @click="menu?.show($event)"><Ellipsis /></button>
      </div>
      <div class="row pick-all">
        <Checkbox
          label="全选示例"
          :disabled="!items.length"
          :checked="!!items.length && picked === items.length"
          :mixed="picked > 0 && picked < items.length"
          @change="(on) => items.forEach((x) => (x.checked = on))"
        />
        全部材料 · 已勾选 <NumberTicker :value="picked" /> / {{ items.length }}
      </div>
      <TransitionGroup tag="div" class="preview-list" name="flow">
        <div v-for="item in filtered" :key="item.id" class="row preview-item">
          <Checkbox :label="item.label" :checked="item.checked" @change="item.checked = $event" />
          <span class="grow">{{ item.label }}</span>
          <button
            class="icon-button"
            :aria-label="'置顶' + item.label"
            title="置顶"
            :disabled="items[0] === item"
            @click="first(item.id)"
          >
            <ArrowUp />
          </button>
          <button
            class="icon-button"
            :aria-label="'移除' + item.label"
            title="移除"
            @click="items = items.filter((x) => x !== item)"
          >
            <Trash2 />
          </button>
        </div>
      </TransitionGroup>
      <p v-if="!filtered.length" class="muted">没有匹配的示例材料</p>
      <CommandMenu ref="menu" :items="actions" />
    </section>
    <section><h2>对话清单预览</h2><PlanSummary :sheet="example" preview/></section>
    <section>
      <h2>申购报价 · 切换意向单价</h2>
      <CollegeRows :items="quoteItems" :locked="false" preview />
    </section>
    <section id="palette">
      <h2>语义颜色</h2><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:16px 0">
<ThemePreview v-for="tone in (['light','dark','system'] as const)" :key="tone" :mode="tone" :label="tone==='light'?'浅色':tone==='dark'?'深色':'跟随系统'" :selected="tone===sampleTheme" @click="sampleTheme=tone"/></div>
      <div class="row wrap">
        <span
          v-for="(text, tone) in { accent: '选中', good: '已完成', warn: '待核实', bad: '出错' }"
          :key="tone"
          class="tag"
          :class="tone"
          >{{ text }}</span
        >
      </div>
    </section>
    <Dialog v-if="dialog" title="预览弹窗" @close="dialog = false">
      <div class="dialog-body">按 Esc 或点击关闭按钮返回组件预览。</div>
    </Dialog>
  </div>
</template>
<style scoped>
.preview {
  max-width: 920px;
  gap: 28px;
}
.preview section > h2 {
  margin-bottom: 12px;
}
.settings-row {
  padding-inline: 0;
  font-size: 0.94rem;
}
.pick-all,
.preview-item {
  padding: 6px 8px;
  min-height: 44px;
  border-bottom: 1px solid var(--line);
  font-size: 0.92rem;
}
.pick-all {
  background: var(--subtle);
  color: var(--muted);
  margin-top: 12px;
  border-radius: 8px 8px 0 0;
}
.preview-item:hover {
  background: var(--subtle);
}
.preview .tag {
  padding: 5px 12px;
  font-size: 0.9rem;
}
</style>
