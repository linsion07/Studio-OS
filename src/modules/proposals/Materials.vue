<script setup lang="ts">
import { ref } from 'vue'
import { ImagePlus, Plus, Trash2 } from 'lucide-vue-next'
import Dialog from '../../ui/Dialog.vue'
import { money, subtotal, type Material } from './api'

const props = defineProps<{ items: Material[]; editable: boolean }>()
const emit = defineEmits<{ update: [items: Material[]]; processing: [active: boolean] }>()
const error = ref('')
const processing = ref(false)
const removal = ref<{ index: number; imageOnly: boolean }>()
const lightbox = ref<Material>()
function remove() {
  if (!removal.value) return
  const { index, imageOnly } = removal.value
  if (imageOnly) props.items[index].image = ''
  else
    emit(
      'update',
      props.items.filter((_, i) => i !== index),
    )
  removal.value = undefined
}
let count = 0
const keys = new WeakMap<Material, number>()
function key(item: Material) {
  if (!keys.has(item)) keys.set(item, ++count)
  return keys.get(item)
}
function add() {
  emit('update', [
    ...props.items,
    {
      name: '',
      specification: '',
      unit: '张',
      quantityMilli: 1000,
      priceCents: 0,
      url: '',
      image: '',
      alternative: false,
    },
  ])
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
    const total = props.items.reduce(
      (sum, current) => sum + (current === item ? 0 : current.image.length),
      data.length,
    )
    if (data.length > 220_000 || total > 3_000_000) throw Error('图片合计超过约 2 MB，请减少图片数量。')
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
        <small>人民币 · 备选材料单独列示，正式预算按各项小计累加</small>
      </div>
      <button
        v-if="editable"
        type="button"
        class="button"
        :disabled="items.length >= 40 || processing"
        @click="add"
      >
        <Plus />添加材料
      </button>
    </div>
    <p v-if="error" class="error material-error" role="alert">{{ error }}</p>
    <div v-if="!items.length" class="empty">
      <strong>暂无材料</strong><span>可添加规格、报价和备选材料。</span>
    </div>
    <div v-else class="table-wrap">
      <table class="materials-table">
        <thead>
          <tr>
            <th scope="col">材料 / 规格 / 商品链接</th>
            <th scope="col">数量 · 单位</th>
            <th scope="col">单价</th>
            <th scope="col">小计</th>
            <th scope="col">图片</th>
            <th scope="col">方案</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(item, index) in items" :key="key(item)">
            <td>
              <div v-if="editable" class="material-fields">
                <input
                  v-model="item.name"
                  :aria-label="'材料名称 ' + (index + 1)"
                  placeholder="材料名称"
                  maxlength="140"
                  required
                />
                <input
                  v-model="item.specification"
                  :aria-label="'规格 ' + (index + 1)"
                  placeholder="规格"
                  maxlength="300"
                />
                <input
                  v-model="item.url"
                  :aria-label="'商品链接 ' + (index + 1)"
                  placeholder="https:// 商品链接"
                  maxlength="1500"
                  type="url"
                />
              </div>
              <div v-else class="material-fields">
                <b>{{ item.name }}</b
                ><small v-if="item.specification">{{ item.specification }}</small
                ><small v-if="item.url" class="product-url" :title="item.url">{{ item.url }}</small>
              </div>
            </td>
            <td>
              <div v-if="editable" class="material-fields">
                <input
                  :value="item.quantityMilli / 1000"
                  :aria-label="'数量 ' + (index + 1)"
                  type="number"
                  min=".001"
                  max="10000"
                  step=".001"
                  required
                  @input="quantity($event, item)"
                />
                <input v-model="item.unit" :aria-label="'单位 ' + (index + 1)" maxlength="16" required />
              </div>
              <span v-else class="tabular">{{ item.quantityMilli / 1000 }} {{ item.unit }}</span>
            </td>
            <td>
              <input
                v-if="editable"
                :value="item.priceCents / 100"
                :aria-label="'单价 ' + (index + 1)"
                type="number"
                min="0"
                max="1000000"
                step=".01"
                required
                @input="price($event, item)"
              /><span v-else class="tabular">¥{{ money(item.priceCents) }}</span>
            </td>
            <td>
              <b class="tabular">¥{{ money(subtotal(item)) }}</b>
            </td>
            <td>
              <div class="material-photo">
                <button
                  v-if="item.image"
                  class="photo-preview"
                  type="button"
                  :aria-label="'查看材料图片 ' + (index + 1)"
                  @click="lightbox = item"
                >
                  <img :src="item.image" :alt="item.name + '参考图片'" />
                </button>
                <label v-if="editable" class="photo-picker"
                  ><ImagePlus :size="16" /><input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    :aria-label="'选择材料图片 ' + (index + 1)"
                    :disabled="processing"
                    @change="photo($event, item)"
                /></label>
                <button
                  v-if="editable && item.image"
                  class="text-button"
                  type="button"
                  :aria-label="'移除材料图片 ' + (index + 1)"
                  @click="removal = { index, imageOnly: true }"
                >
                  移除
                </button>
                <small v-if="!editable && !item.image">—</small>
              </div>
            </td>
            <td>
              <div v-if="editable" class="material-fields">
                <label class="row small"><input v-model="item.alternative" type="checkbox" />备选</label>
                <button
                  class="icon-button"
                  type="button"
                  :aria-label="'移除材料 ' + (index + 1)"
                  :disabled="processing"
                  @click="removal = { index, imageOnly: false }"
                >
                  <Trash2 />
                </button>
              </div>
              <span v-else class="tag" :class="{ accent: !item.alternative }">{{
                item.alternative ? '备选' : '采用'
              }}</span>
            </td>
          </tr>
        </tbody>
      </table>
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
        确认从当前草稿移除「{{ items[removal.index]?.name || '未命名材料' }}」{{
          removal.imageOnly ? '的图片' : ''
        }}？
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
  min-width: 650px;
}
.materials-table th:first-child {
  width: 32%;
}
.materials-table th:nth-child(2) {
  width: 13%;
}
.materials-table th:nth-child(3) {
  width: 15%;
}
.materials-table th:nth-child(4) {
  width: 14%;
}
.materials-table th:nth-child(5) {
  width: 12%;
}
.materials-table th:last-child {
  width: 14%;
}
.materials-table td {
  vertical-align: top;
  overflow-wrap: anywhere;
}
.product-url {
  user-select: all;
  word-break: break-all;
}
.material-fields {
  display: grid;
  gap: 5px;
  min-width: 0;
}
.materials-table input:not([type='checkbox']) {
  width: 100%;
  min-height: 30px;
  font-size: 0.82rem;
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
  outline: 2px solid var(--accent-text);
  outline-offset: 2px;
}
.photo-picker input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
.material-error {
  margin: 8px;
}
</style>
