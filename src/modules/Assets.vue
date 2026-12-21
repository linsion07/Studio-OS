<script setup lang="ts">
import { useDirectory } from '../design/navigation'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  AlertTriangle,
  Archive,
  Boxes,
  History,
  LayoutGrid,
  List,
  Plus,
  Search,
  Trash2,
} from 'lucide-vue-next'
import { useWorkspace } from '../store'
import {
  assetKindLabels,
  assetStatusLabels,
  assetStatusOptions,
  digitalCategories,
  physicalCategories,
  quantityText,
  type Asset,
  type AssetHistoryEntry,
  type AssetKind,
  type AssetStatus,
} from '../types'
import Dialog from '../ui/Dialog.vue'
import Checkbox from '../ui/Checkbox.vue'
import Empty from '../ui/Empty.vue'
import Pager from '../ui/Pager.vue'

import {useAssistant} from './ai/assistant'
import {ScanLine} from 'lucide-vue-next'
const assistant=useAssistant()
const store = useWorkspace()
const route = useRoute()
const router = useRouter()
const query = ref('')
const kind = ref<'all' | AssetKind>('all')
const category = ref('')
const status = ref<'' | AssetStatus>('')
const lowOnly = ref(route.query.low === '1')
const view = ref<'cards' | 'list'>('cards')
const page = ref(1)
const size = 12
const asset = ref<Asset>()
const qtyText = ref('1')
const minText = ref('0')
const busy = ref(false)
const error = ref('')
const confirmDelete = ref(false)
let original: Asset | undefined

const demo = computed(() => store.settings.demo)
const categories = computed(() => (kind.value === 'digital' ? digitalCategories : physicalCategories))
const dialogCategories = computed(() =>
  asset.value?.kind === 'digital' ? digitalCategories : physicalCategories,
)
const list = computed(() => {
  const word = query.value.trim().toLowerCase()
  return store.assets.filter((item) => {
    if (kind.value !== 'all' && item.kind !== kind.value) return false
    if (category.value && item.category !== category.value) return false
    if (status.value && item.status !== status.value) return false
    if (lowOnly.value && !(item.minStockMilli > 0 && item.quantityMilli <= item.minStockMilli)) return false
    if (!word) return true
    return [
      item.name,
      item.assetNo,
      item.category,
      item.tags,
      item.location,
      item.purchaseSource,
      item.description,
      item.proposalId,
    ]
      .join(' ')
      .toLowerCase()
      .includes(word)
  })
})
const shown = computed(() => list.value.slice((page.value - 1) * size, page.value * size))
const stats = computed(() => ({
  total: store.assets.length,
  physical: store.assets.filter((item) => item.kind === 'physical').length,
  digital: store.assets.filter((item) => item.kind === 'digital').length,
  low: store.assets.filter((item) => item.minStockMilli > 0 && item.quantityMilli <= item.minStockMilli).length,
}))
const isLow = (item: Asset) => item.minStockMilli > 0 && item.quantityMilli <= item.minStockMilli

watch([query, kind, category, status, lowOnly], () => (page.value = 1))
watch(kind, () => {
  if (category.value && !categories.value.includes(category.value)) category.value = ''
})
watch(list, (value) => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(value.length / size)))
})
watch(
  () => route.query.open,
  (id) => {
    if (typeof id !== 'string') return
    const current = store.assets.find((item) => item.id === id)
    if (current) open(current)
  },
  { immediate: true },
)

function parseQuantity(raw: string): number | null {
  if (!raw.trim()) return null
  const value = Number(raw.trim())
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000) return null
  return Math.round(value * 1000)
}
function stamp() {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '')
}
function serial(existing: Asset[]) {
  let max = 0
  for (const item of existing) {
    const match = /-(\d+)$/.exec(item.assetNo || '')
    if (match) max = Math.max(max, Number(match[1]))
  }
  return String(max + 1).padStart(3, '0')
}
function open(current?: Asset) {
  if (!current && demo.value) {
    store.message('退出演示后即可录入资产')
    return
  }
  error.value = ''
  confirmDelete.value = false
  original = current ? { ...current, history: current.history.map(entry => ({ ...entry })) } : undefined
  qtyText.value = quantityText(current?.quantityMilli ?? 1000)
  minText.value = quantityText(current?.minStockMilli ?? 0)
  asset.value = current
    ? { ...current, history: [...current.history] }
    : {
        id: crypto.randomUUID(),
        assetNo: '',
        name: '',
        kind: 'physical',
        category: physicalCategories[0],
        tags: '',
        version: '',
        description: '',
        location: '',
        github: '',
        nas: '',
        projectId: '',
        quantityMilli: 1000,
        unit: '件',
        minStockMilli: 0,
        status: 'in_stock',
        purchaseSource: '',
        proposalId: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        history: [],
      }
}
function close() {
  asset.value = undefined
  confirmDelete.value = false
  error.value = ''
  if (route.query.open) void router.replace({ query: { ...route.query, open: undefined } })
}
function onKindChange() {
  if (!asset.value) return
  if (!dialogCategories.value.includes(asset.value.category)) {
    asset.value.category = dialogCategories.value[0]
  }
}
async function persist(remove = false) {
  if (!asset.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (remove) {
      await store.remove('asset', asset.value.id)
      store.message('资产档案已删除')
      close()
      return
    }
    const name = asset.value.name.trim()
    if (!name) {
      error.value = '请输入资产名称'
      return
    }
    const quantity = parseQuantity(qtyText.value)
    const minStock = parseQuantity(minText.value)
    if (quantity === null) {
      error.value = '库存数量应为 0 到 1,000,000 之间的数字'
      return
    }
    if (minStock === null) {
      error.value = '库存预警线应为 0 到 1,000,000 之间的数字'
      return
    }
    const now = Date.now()
    const current = original
    const history: AssetHistoryEntry[] = [...(current?.history ?? [])]
    if (!current) {
      history.push({
        id: 'h-' + crypto.randomUUID(),
        at: now,
        kind: 'created',
        note: `手动录入资产档案 · 初始库存 ${quantityText(quantity)} ${asset.value.unit || '件'}`,
      })
    } else {
      const changes: string[] = []
      if (current.quantityMilli !== quantity) {
        changes.push(`库存 ${quantityText(current.quantityMilli)} → ${quantityText(quantity)}`)
      }
      if (current.status !== asset.value.status) {
        changes.push(`状态 ${assetStatusLabels[current.status]} → ${assetStatusLabels[asset.value.status]}`)
      }
      if (current.location !== asset.value.location.trim()) {
        changes.push(`位置 ${current.location || '空'} → ${asset.value.location.trim() || '空'}`)
      }
      if (
        current.name !== name ||
        current.category !== asset.value.category ||
        current.tags !== asset.value.tags.trim() ||
        current.minStockMilli !== minStock ||
        changes.length
      ) {
        history.push({
          id: 'h-' + crypto.randomUUID(),
          at: now,
          kind: 'updated',
          note: ['更新资产档案', ...changes].join(' · '),
          deltaMilli: current.quantityMilli !== quantity ? quantity - current.quantityMilli : undefined,
        })
      }
    }
    const payload: Asset = {
      ...asset.value,
      name,
      assetNo: asset.value.assetNo.trim() || `AST-${stamp()}-${serial(store.assets)}`,
      tags: asset.value.tags.trim(),
      location: asset.value.location.trim(),
      purchaseSource: asset.value.purchaseSource.trim(),
      description: asset.value.description.trim(),
      quantityMilli: quantity,
      minStockMilli: minStock,
      unit: asset.value.unit.trim() || '件',
      updatedAt: now,
      history: history.slice(-100),
    }
    await store.save('asset', payload)
    store.message(current ? '资产档案已保存' : '资产档案已创建')
    close()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
    confirmDelete.value = false
  } finally {
    busy.value = false
  }
}
function openProposal(id: string) {
  close()
  void router.push({ name: 'material', params: { id } })
}
const historyTime = (at: number) =>
  new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(at)
function filterAssets(type: 'all'|AssetKind, cat='', low=false){
  kind.value=type
  category.value=cat
  lowOnly.value=low
  status.value=''
  query.value=''
  page.value=1
}
useDirectory(()=>[
  {label:'库存',rows:[
    {label:'全部资产',icon:Archive,count:stats.value.total,active:kind.value==='all'&&!lowOnly.value&&!category.value,run:()=>filterAssets('all')},
    {label:'库存预警',icon:AlertTriangle,count:stats.value.low,active:lowOnly.value,run:()=>filterAssets('all','',true)},
  ]},
  ...(['physical','digital'] as const).map(type=>{
    const counts = new Map<string,number>()
    for(const asset of store.assets) if(asset.kind===type) counts.set(asset.category,(counts.get(asset.category)||0)+1)
    return {label:assetKindLabels[type],rows:[
      {label:'全部'+assetKindLabels[type],count:stats.value[type],active:kind.value===type&&!category.value&&!lowOnly.value,run:()=>filterAssets(type)},
      ...Array.from(counts,([name,count])=>({label:name,count,active:kind.value===type&&category.value===name&&!lowOnly.value,run:()=>filterAssets(type,name)}))
    ]}
  })
])
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>资产管理</h1>
        <p>管理数字与实体资产档案、库存数量、存放位置及采购验收入库历史。</p>
      </div>
      <div class="row"><button class="button" :disabled="demo" @click="assistant.openImport('asset')"><ScanLine/>智能导入</button><button class="button primary" :disabled="demo" @click="open()"><Plus />录入资产</button></div>
    </header>

    <div class="asset-stats panel">
      <div class="asset-stat"><span>资产总数</span><b class="tabular">{{ stats.total }}</b><small>含数字与实体资产</small></div>
      <div class="asset-stat"><span>实体资产</span><b class="tabular">{{ stats.physical }}</b><small>设备、工具、耗材等</small></div>
      <div class="asset-stat"><span>数字资产</span><b class="tabular">{{ stats.digital }}</b><small>代码、组件、文档</small></div>
      <button class="asset-stat" :class="{ warn: stats.low }" @click="lowOnly = !lowOnly">
        <span>库存预警</span><b class="tabular">{{ stats.low }}</b>
        <small>{{ lowOnly ? '已筛选低于预警线资产' : '点击筛选低于预警线资产' }}</small>
      </button>
    </div>

    <section class="asset-section">
      <div class="panel-head wrap">
        <div class="row wrap filters">
          <label class="search-input">
            <Search />
            <input v-model="query" aria-label="搜索资产" placeholder="搜索名称、编号或标签" />
          </label>
          <select v-model="kind" aria-label="资产类型">
            <option value="all">全部类型</option>
            <option value="physical">实体资产</option>
            <option value="digital">数字资产</option>
          </select>
          <select v-model="category" aria-label="资产分类">
            <option value="">所有分类</option>
            <option v-for="item in kind === 'all' ? [...physicalCategories, ...digitalCategories] : categories" :key="item">
              {{ item }}
            </option>
          </select>
          <select v-model="status" aria-label="资产状态">
            <option value="">所有状态</option>
            <option v-for="item in assetStatusOptions" :key="item" :value="item">{{ assetStatusLabels[item] }}</option>
          </select>
          <div class="row small check-label"><Checkbox label="仅看库存预警" :checked="lowOnly" @change="lowOnly=$event"/><button class="filter-label" @click="lowOnly=!lowOnly">仅看库存预警</button></div>
        </div>
        <div class="seg" aria-label="资产视图">
          <button :aria-pressed="view === 'cards'" @click="view = 'cards'"><LayoutGrid :size="14" />卡片</button>
          <button :aria-pressed="view === 'list'" @click="view = 'list'"><List :size="14" />列表</button>
        </div>
      </div>

      <Empty v-if="!shown.length" title="没有匹配的资产" detail="调整筛选条件，或点击「录入资产」创建档案。" />
      <TransitionGroup tag="div" name="flow" v-else-if="view === 'cards'" class="panel-body cards">
        <button v-for="item in shown" :key="item.id" class="panel asset-card asset-card-new" @click="open(item)">
          <span class="row">
            <span class="mini-icon" :class="item.kind === 'physical' ? 'orange' : 'blue'">
              <Boxes v-if="item.kind === 'physical'" /><Archive v-else />
            </span>
            <strong class="grow ellip">{{ item.name }}</strong>
            <AlertTriangle v-if="isLow(item)" :size="15" class="low-icon" aria-label="库存预警" />
          </span>
          <span class="row wrap">
            <span class="tag accent">{{ item.category }}</span>
            <span class="tag">{{ assetKindLabels[item.kind] }}</span>
            <span class="tag" :class="{ warn: isLow(item), good: item.status === 'in_stock' && !isLow(item) }">
              {{ assetStatusLabels[item.status] }}
            </span>
          </span>
          <span class="row small asset-meta">
            <span class="tabular">库存 {{ quantityText(item.quantityMilli) }} {{ item.unit }}</span>
            <span v-if="item.assetNo">· {{ item.assetNo }}</span>
          </span>
          <small class="ellip muted">{{ item.location || '未填写位置' }}{{ item.tags ? ' · ' + item.tags : '' }}</small>
        </button>
      </TransitionGroup>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>资产名称</th>
              <th>资产编号</th>
              <th>类型 / 分类</th>
              <th>库存数量</th>
              <th>位置</th>
              <th>状态</th>
              <th>采购来源</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in shown" :key="item.id">
              <td>
                <button class="record-action" @click="open(item)">{{ item.name }}</button>
                <small v-if="item.tags" class="block muted">{{ item.tags }}</small>
              </td>
              <td class="tabular">{{ item.assetNo || '—' }}</td>
              <td>
                <span class="tag accent">{{ item.category }}</span>
                <small class="block muted">{{ assetKindLabels[item.kind] }}</small>
              </td>
              <td class="tabular" :class="{ 'low-text': isLow(item) }">
                {{ quantityText(item.quantityMilli) }} {{ item.unit }}
                <small v-if="item.minStockMilli" class="block muted">预警线 {{ quantityText(item.minStockMilli) }}</small>
              </td>
              <td>{{ item.location || '—' }}</td>
              <td><span class="tag" :class="{ warn: isLow(item) }">{{ assetStatusLabels[item.status] }}</span></td>
              <td>{{ item.purchaseSource || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <Pager :page="page" :size="size" :total="list.length" @update="page = $event" />
    </section>

    <Dialog
      v-if="asset"
      :title="confirmDelete ? '确认删除资产档案' : demo ? '资产详情' : original ? '编辑资产档案' : '录入资产'"
      :busy="busy"
      wide
      @close="close"
    >
      <div v-if="confirmDelete" class="dialog-body">
        <p>确定删除「{{ asset.name }}」的资产档案？删除后不可恢复，历史入库记录将一并移除。</p>
        <p class="small muted">如该资产由采购验收生成，仅删除本机资产记录，不影响采购话题与申报历史。</p>
      </div>
      <div v-else-if="demo" class="dialog-body asset-detail">
        <div class="detail-grid">
          <div><small>资产名称</small><b>{{ asset.name }}</b></div>
          <div><small>资产编号</small><b class="tabular">{{ asset.assetNo || '—' }}</b></div>
          <div><small>类型 / 分类</small><b>{{ assetKindLabels[asset.kind] }} · {{ asset.category }}</b></div>
          <div><small>库存数量</small><b>{{ quantityText(asset.quantityMilli) }} {{ asset.unit }}</b></div>
          <div><small>位置</small><b>{{ asset.location || '—' }}</b></div>
          <div><small>状态</small><b>{{ assetStatusLabels[asset.status] }}</b></div>
          <div><small>采购来源</small><b>{{ asset.purchaseSource || '—' }}</b></div>
          <div><small>标签</small><b>{{ asset.tags || '—' }}</b></div>
          <div class="wide"><small>描述</small><b>{{ asset.description || '—' }}</b></div>
        </div>
        <h3 class="row"><History :size="15" />历史记录</h3>
        <div v-if="!asset.history.length" class="muted small">暂无历史记录</div>
        <ul v-else class="asset-history">
          <li v-for="entry in [...asset.history].reverse()" :key="entry.id">
            <b>{{ entry.note }}</b>
            <small>{{ historyTime(entry.at) }}{{ entry.actor ? ' · ' + entry.actor : '' }}</small>
          </li>
        </ul>
      </div>
      <form v-else @submit.prevent="persist()">
        <fieldset class="dialog-body form-grid" :disabled="busy">
          <label class="field wide">资产名称<input v-model="asset.name" required maxlength="120" autofocus /></label>
          <label class="field">
            资产类型
            <select v-model="asset.kind" @change="onKindChange">
              <option value="physical">实体资产</option>
              <option value="digital">数字资产</option>
            </select>
          </label>
          <label class="field">
            资产分类
            <select v-model="asset.category">
              <option v-for="item in dialogCategories" :key="item">{{ item }}</option>
            </select>
          </label>
          <label class="field">资产编号<input v-model="asset.assetNo" maxlength="60" placeholder="留空自动生成，如 AST-20261218-001" /></label>
          <label class="field">标签<input v-model="asset.tags" maxlength="250" placeholder="多个标签以逗号分隔" /></label>
          <label class="field">
            库存数量
            <input v-model="qtyText" inputmode="decimal" required placeholder="例如 1 或 0.5" />
          </label>
          <label class="field">单位<input v-model="asset.unit" maxlength="16" required placeholder="件 / 张 / 卷 / 套" /></label>
          <label class="field">
            库存预警线
            <input v-model="minText" inputmode="decimal" placeholder="低于或等于该数量时预警，0 为不预警" />
          </label>
          <label class="field">
            资产状态
            <select v-model="asset.status">
              <option v-for="item in assetStatusOptions" :key="item" :value="item">{{ assetStatusLabels[item] }}</option>
            </select>
          </label>
          <label class="field wide">存放位置 / 仓库<input v-model="asset.location" maxlength="200" placeholder="例如：A 柜 2 层 / 工作室 Git 仓库" /></label>
          <label class="field wide">采购来源<input v-model="asset.purchaseSource" maxlength="200" placeholder="例如：2026-12 采购申请 / 学校设备调剂" /></label>
          <label v-if="asset.kind === 'digital'" class="field">版本<input v-model="asset.version" maxlength="80" placeholder="1.0.0" /></label>
          <label v-if="asset.kind === 'digital'" class="field">GitHub 关联<input v-model="asset.github" maxlength="300" placeholder="仓库或代码路径" /></label>
          <label v-if="asset.kind === 'digital'" class="field wide">NAS 关联<input v-model="asset.nas" maxlength="300" placeholder="共享存储路径（选填）" /></label>
          <label class="field wide">描述 / 规格<textarea v-model="asset.description" rows="3" maxlength="2000" placeholder="规格、型号、用途或资产说明"></textarea></label>
          <div v-if="asset.proposalId" class="wide row small">
            <span class="muted">关联采购申报：</span>
            <button type="button" class="text-button" @click="openProposal(asset.proposalId)">{{ asset.proposalId }} · 查看话题</button>
          </div>
          <div v-if="original?.history?.length" class="wide">
            <h3 class="row"><History :size="15" />历史记录（最近 5 条）</h3>
            <ul class="asset-history compact">
              <li v-for="entry in original.history.slice(-5).reverse()" :key="entry.id">
                <b>{{ entry.note }}</b>
                <small>{{ historyTime(entry.at) }}</small>
              </li>
            </ul>
          </div>
        </fieldset>
        <div v-if="error" class="dialog-body"><div class="error" role="alert">{{ error }}</div></div>
        <footer class="dialog-actions">
          <button
            v-if="original"
            class="button danger"
            type="button"
            :disabled="busy"
            @click="confirmDelete = true"
          >
            <Trash2 />删除档案
          </button>
          <span class="grow"></span>
          <button class="button" type="button" :disabled="busy" @click="close">取消</button>
          <button class="button primary" :disabled="busy">{{ busy ? '正在保存…' : original ? '保存档案' : '创建档案' }}</button>
        </footer>
      </form>
      <footer v-if="confirmDelete || demo" class="dialog-actions">
        <button v-if="confirmDelete" class="button" type="button" :disabled="busy" @click="confirmDelete = false">取消</button>
        <button v-if="confirmDelete" class="button danger" type="button" :disabled="busy" @click="persist(true)">
          {{ busy ? '正在删除…' : '确认删除' }}
        </button>
        <button v-else class="button" type="button" @click="close">关闭</button>
      </footer>
    </Dialog>
  </div>
</template>
