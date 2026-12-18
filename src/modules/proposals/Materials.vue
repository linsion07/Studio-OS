<script setup lang="ts">
import { computed, ref } from 'vue'
import { CopyPlus, ImagePlus, Plus, ShoppingCart, Trash2 } from 'lucide-vue-next'
import Dialog from '../../ui/Dialog.vue'
import { alternativesTotal, budget, money, purchaseChannels, quantityText, subtotal, type Content, type Material } from './api'

const props = defineProps<{ items: Material[]; editable: boolean }>()
const emit = defineEmits<{ update: [items: Material[]]; processing: [active: boolean] }>()
const error = ref('')
const processing = ref(false)
const removal = ref<{ item: Material; imageOnly: boolean }>()
const lightbox = ref<Material>()

interface DisplayRow {
  item: Material
  primary?: Material
  index: number
}

const primaries = computed(() => props.items.filter((item) => !item.alternative))
const primaryMap = computed(() => new Map(primaries.value.map((item) => [item.id, item])))
const rows = computed<DisplayRow[]>(() => {
  const result: DisplayRow[] = []
  props.items.forEach((item, index) => {
    if (item.alternative) return
    result.push({ item, index })
    props.items.forEach((alt, altIndex) => {
      if (alt.alternative && alt.alternativeTo === item.id) {
        result.push({ item: alt, primary: item, index: altIndex })
      }
    })
  })
  props.items.forEach((item, index) => {
    if (item.alternative && (!item.alternativeTo || !primaryMap.value.has(item.alternativeTo))) {
      result.push({
        item,
        primary: item.alternativeTo ? primaryMap.value.get(item.alternativeTo) : undefined,
        index,
      })
    }
  })
  return result
})
const total = computed(() => budget({ ...emptyContent(), materials: props.items }))
const altTotal = computed(() => alternativesTotal({ ...emptyContent(), materials: props.items }))

function emptyContent(): Content {
  return {
    title: '',
    background: '',
    purpose: '',
    necessity: '',
    selectionRationale: '',
    expectedOutcome: '',
    budgetNote: '',
    notes: '',
    category: '',
    tags: [],
    favorite: false,
    projectId: '',
    materials: [] as Material[],
  }
}

function newId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return 'm-' + crypto.randomUUID().slice(0, 8)
  return 'm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

function add(channel = '') {
  emit('update', [
    ...props.items,
    {
      id: newId(),
      name: '',
      specification: '',
      model: '',
      unit: '件',
      quantityMilli: 1000,
      priceCents: 0,
      purchaseChannel: channel,
      url: '',
      image: '',
      alternativeTo: '',
      alternative: false,
    },
  ])
}

function addAlternative(primary: Material) {
  if (props.items.length >= 60) return
  emit('update', [
    ...props.items,
    {
      id: newId(),
      name: primary.name,
      specification: primary.specification,
      model: primary.model,
      unit: primary.unit,
      quantityMilli: primary.quantityMilli,
      priceCents: 0,
      purchaseChannel: primary.purchaseChannel,
      url: '',
      image: '',
      alternativeTo: primary.id,
      alternative: true,
    },
  ])
}

function remove() {
  if (!removal.value) return
  const { item, imageOnly } = removal.value
  if (imageOnly) item.image = ''
  else {
    emit(
      'update',
      props.items
        .filter((current) => current !== item)
        .map((current) =>
          current.alternative && current.alternativeTo === item.id
            ? { ...current, alternativeTo: '' }
            : current,
        ),
    )
  }
  removal.value = undefined
}

function quantity(event: Event, item: Material) {
  const input = event.target as HTMLInputElement
  item.quantityMilli = Number.isFinite(input.valueAsNumber) ? Math.round(input.valueAsNumber * 1000) : 0
}
function price(event: Event, item: Material) {
  const input = event.target as HTMLInputElement
  item.priceCents = Number.isFinite(input.valueAsNumber) ? Math.round(input.valueAsNumber * 100) : 0
}

async function photo(event: Event, item: Material) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || processing.value) return
  error.value = ''
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8_000_000) {
    error.value = '请选择 8 MB 以内的 JPG、PNG 或 WebP 图片。'
    return
  }
  processing.value = true
  emit('processing', true)
  try {
    const image = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 720 / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      image.close()
      throw Error('无法处理图片')
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
    let data = canvas.toDataURL('image/jpeg', 0.72)
    if (data.length > 220_000) data = canvas.toDataURL('image/jpeg', 0.5)
    const totalLength = props.items.reduce(
      (sum, current) => sum + (current === item ? 0 : current.image.length),
      data.length,
    )
    if (data.length > 220_000 || totalLength > 3_000_000) throw Error('图片合计超过约 2 MB，请减少图片数量。')
    item.image = data
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '图片处理失败。'
  } finally {
    processing.value = false
    emit('processing', false)
  }
}
</script>

<template>
  <div class="material-section">
    <div class="panel-head">
      <div>
        <h2>材料与预算</h2>
        <small>备选商品不计入申请预算，用于价格与规格对比；预算按采用材料小计累加</small>
      </div>
      <div v-if="editable" class="row wrap">
        <button
          type="button"
          class="button"
          :disabled="items.length >= 60 || processing"
          @click="add('网购')"
        >
          <ShoppingCart />添加网购
        </button>
        <button
          type="button"
          class="button"
          :disabled="items.length >= 60 || processing"
          @click="add()"
        >
          <Plus />添加材料
        </button>
      </div>
    </div>
    <p v-if="error" class="error material-error" role="alert">{{ error }}</p>
    <div v-if="!items.length" class="empty">
      <strong>暂无材料</strong><span>点击「添加网购」或「添加材料」，填写名称、规格型号、数量、单价，并可选填商品链接与参考图片。</span>
    </div>
    <div v-else class="table-wrap">
      <table class="materials-table">
        <thead>
          <tr>
            <th scope="col">材料 / 规格 / 型号 / 采购方式 / 商品链接</th>
            <th scope="col">数量 · 单位</th>
            <th scope="col">单价</th>
            <th scope="col">小计</th>
            <th scope="col">图片</th>
            <th scope="col">方案 / 操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.item.id || 'row-' + row.index"
            :class="{ 'alt-row': row.item.alternative }"
          >
            <td>
              <span class="row wrap material-kind">
                <span class="tag" :class="{ accent: !row.item.alternative, warn: row.item.alternative }">{{
                  row.item.alternative ? '备选' : '采用'
                }}</span>
                <span v-if="row.item.purchaseChannel" class="tag">{{ row.item.purchaseChannel }}</span>
                <small v-if="row.item.alternative" class="ellip">
                  对应采用材料：{{ row.primary?.name || '未指定' }}
                </small>
              </span>
              <div v-if="editable" class="material-fields">
                <input
                  v-model="row.item.name"
                  :aria-label="'材料名称 ' + (row.index + 1)"
                  placeholder="材料名称"
                  maxlength="140"
                  required
                />
                <div class="material-pair">
                  <input
                    v-model="row.item.specification"
                    :aria-label="'规格 ' + (row.index + 1)"
                    placeholder="规格（材质、尺寸等）"
                    maxlength="300"
                  />
                  <input
                    v-model="row.item.model"
                    :aria-label="'型号 ' + (row.index + 1)"
                    placeholder="型号"
                    maxlength="160"
                  />
                </div>
                <div class="material-pair material-link-row">
                  <select
                    v-model="row.item.purchaseChannel"
                    :aria-label="'采购方式 ' + (row.index + 1)"
                  >
                    <option value="">采购方式</option>
                    <option v-for="channel in purchaseChannels" :key="channel" :value="channel">
                      {{ channel }}
                    </option>
                  </select>
                  <input
                    v-model="row.item.url"
                    :aria-label="'商品链接 ' + (row.index + 1)"
                    placeholder="https:// 商品链接"
                    maxlength="1500"
                    type="url"
                  />
                </div>
                <label v-if="row.item.alternative" class="row small material-target">
                  对应采用材料
                  <select v-model="row.item.alternativeTo" :aria-label="'对应采用材料 ' + (row.index + 1)">
                    <option value="">未指定</option>
                    <option v-for="primary in primaries" :key="primary.id" :value="primary.id">
                      {{ primary.name || '未命名材料' }}
                    </option>
                  </select>
                </label>
              </div>
              <div v-else class="material-fields">
                <b>{{ row.item.name || '未命名材料' }}</b>
                <small v-if="row.item.specification || row.item.model">
                  {{ [row.item.specification, row.item.model && '型号 ' + row.item.model].filter(Boolean).join(' · ') }}
                </small>
                <small v-if="row.item.purchaseChannel">采购方式：{{ row.item.purchaseChannel }}</small>
                <small v-if="row.item.url" class="product-url" :title="row.item.url">{{ row.item.url }}</small>
              </div>
            </td>
            <td>
              <div v-if="editable" class="material-fields">
                <input
                  :value="row.item.quantityMilli / 1000"
                  :aria-label="'数量 ' + (row.index + 1)"
                  type="number"
                  min=".001"
                  max="10000"
                  step=".001"
                  required
                  @input="quantity($event, row.item)"
                />
                <input v-model="row.item.unit" :aria-label="'单位 ' + (row.index + 1)" maxlength="16" required />
              </div>
              <span v-else class="tabular">{{ quantityText(row.item.quantityMilli) }} {{ row.item.unit }}</span>
            </td>
            <td>
              <input
                v-if="editable"
                :value="row.item.priceCents / 100"
                :aria-label="'单价 ' + (row.index + 1)"
                type="number"
                min="0"
                max="1000000"
                step=".01"
                required
                @input="price($event, row.item)"
              /><span v-else class="tabular">¥{{ money(row.item.priceCents) }}</span>
            </td>
            <td>
              <b class="tabular">¥{{ money(subtotal(row.item)) }}</b>
            </td>
            <td>
              <div class="material-photo">
                <button
                  v-if="row.item.image"
                  class="photo-preview"
                  type="button"
                  :aria-label="'查看材料图片 ' + (row.index + 1)"
                  @click="lightbox = row.item"
                >
                  <img :src="row.item.image" :alt="row.item.name + '参考图片'" />
                </button>
                <label v-if="editable" class="photo-picker"
                  ><ImagePlus :size="16" /><input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    :aria-label="'选择材料图片 ' + (row.index + 1)"
                    :disabled="processing"
                    @change="photo($event, row.item)"
                /></label>
                <button
                  v-if="editable && row.item.image"
                  class="text-button"
                  type="button"
                  :aria-label="'移除材料图片 ' + (row.index + 1)"
                  @click="removal = { item: row.item, imageOnly: true }"
                >
                  移除
                </button>
                <small v-if="!editable && !row.item.image">—</small>
              </div>
            </td>
            <td>
              <div v-if="editable" class="material-fields material-actions">
                <button
                  v-if="!row.item.alternative"
                  class="text-button"
                  type="button"
                  :aria-label="'为 ' + (row.item.name || '材料') + ' 添加备选'"
                  :disabled="processing || items.length >= 60"
                  @click="addAlternative(row.item)"
                >
                  <CopyPlus />添加备选
                </button>
                <button
                  class="icon-button"
                  type="button"
                  :aria-label="'移除材料 ' + (row.index + 1)"
                  :disabled="processing"
                  @click="removal = { item: row.item, imageOnly: false }"
                >
                  <Trash2 />
                </button>
              </div>
              <span v-else class="tag" :class="{ accent: !row.item.alternative, warn: row.item.alternative }">{{
                row.item.alternative ? '备选' : '采用'
              }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="items.length" class="material-summary">
      <span>采用材料 <b>{{ primaries.length }}</b> 项，合计 <b class="tabular">¥{{ money(total) }}</b></span>
      <span v-if="items.length > primaries.length">
        备选 <b>{{ items.length - primaries.length }}</b> 项，合计
        <b class="tabular">¥{{ money(altTotal) }}</b>（不计入申请预算）
      </span>
    </div>
    <Dialog v-if="lightbox" :title="lightbox.name || '参考图片'" @close="lightbox = undefined">
      <div class="dialog-body"><img class="full-image" :src="lightbox.image" :alt="lightbox.name" /></div>
    </Dialog>
    <Dialog
      v-if="removal"
      :title="removal.imageOnly ? '移除参考图片' : '移除材料'"
      @close="removal = undefined"
    >
      <div class="dialog-body">
        确认从当前草稿移除「{{ removal.item.name || '未命名材料' }}」{{
          removal.imageOnly ? '的图片' : ''
        }}？<template v-if="!removal.imageOnly && !removal.item.alternative">
          对应备选商品将保留并变为未指定对应材料。</template
        >
      </div>
      <footer class="dialog-actions">
        <button class="button" type="button" @click="removal = undefined">取消</button
        ><button class="button danger" type="button" @click="remove">确认移除</button>
      </footer>
    </Dialog>
  </div>
</template>

<style scoped>
.materials-table {
  table-layout: fixed;
  min-width: 760px;
}
.materials-table th:first-child {
  width: 34%;
}
.materials-table th:nth-child(2) {
  width: 12%;
}
.materials-table th:nth-child(3) {
  width: 12%;
}
.materials-table th:nth-child(4) {
  width: 13%;
}
.materials-table th:nth-child(5) {
  width: 10%;
}
.materials-table th:last-child {
  width: 19%;
}
.materials-table td {
  vertical-align: top;
  overflow-wrap: anywhere;
}
.alt-row td {
  background: color-mix(in srgb, var(--warn-soft) 32%, var(--surface));
}
.material-kind {
  margin-bottom: 6px;
  gap: 5px;
}
.material-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 5px;
}
.product-url {
  word-break: break-all;
}
.material-fields {
  display: grid;
  gap: 5px;
  min-width: 0;
}
.materials-table input:not([type='checkbox']),
.materials-table select {
  width: 100%;
  min-height: 30px;
  font-size: 0.82rem;
}
.material-target select {
  flex: 1;
}
.material-link-row{
  grid-template-columns: 92px minmax(0,1fr);
}
.material-photo {
  display: grid;
  justify-items: start;
  gap: 4px;
}
.full-image {
  max-width: 100%;
  max-height: 72vh;
  justify-self: center;
}
.photo-preview {
  padding: 0;
  border: 0;
  background: transparent;
  display: grid;
  cursor: zoom-in;
}
.material-photo img {
  width: 48px;
  height: 38px;
  object-fit: cover;
  border: 1px solid var(--line);
  border-radius: 5px;
}
.photo-picker {
  position: relative;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 1px solid var(--input-line);
  border-radius: 6px;
  color: var(--muted);
  cursor: pointer;
}
.photo-picker:focus-within {
  border-color: var(--accent-text);
}
.photo-picker input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
.material-actions {
  justify-items: start;
}
.material-error {
  margin: 8px;
}
.material-summary {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 16px;
  padding: 10px 15px;
  border-top: 1px solid var(--line);
  font-size: 0.84rem;
  color: var(--muted);
}
.material-summary b {
  color: var(--text);
}
</style>
