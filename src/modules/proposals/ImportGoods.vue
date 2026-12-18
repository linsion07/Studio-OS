<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { ImagePlus, ScanLine } from 'lucide-vue-next'
import Dialog from '../../ui/Dialog.vue'
import Materials from './Materials.vue'
import type { Material } from './api'
import { blank, picture, scaled, validUrl } from './plan'
const emit = defineEmits<{ close: []; add: [rows: Material[]] }>()
const text = ref(''),
  link = ref(''),
  img = ref(''),
  busy = ref(false),
  error = ref(''),
  model = ref(''),
  review = ref(false),
  items = ref<Material[]>([]),
  tips = ref<string[]>([])
let id = ''
onMounted(async () => {
  try {
    const c = await invoke<{ model: string; base: string }>('model_profile')
    if (c.model) model.value = c.model + ' · ' + new URL(c.base).host
  } catch {
    error.value = '读取配置失败'
  }
})
watch([text, img, link], () => (review.value = false))
function stop() {
  if (id) void invoke('cancel_service', { id })
  id = ''
  busy.value = false
}
onBeforeUnmount(stop)
async function file(f?: File) {
  if (!f) return
  try {
    img.value = await picture(f, 1700)
    error.value = ''
  } catch (e) {
    error.value = String(e)
  }
}
function paste(e: ClipboardEvent) {
  const f = e.clipboardData?.files[0]
  if (f) {
    e.preventDefault()
    void file(f)
  }
}
function safeLink(s: string) {
  if (!validUrl(s)) throw Error('请检查链接或使用截图、文字')
  const u = new URL(s)
  u.hash = ''
  for (const k of [...u.searchParams.keys()])
    if (!/^(id|sku|skuId|productId|itemId|goods_id|item_id)$/i.test(k)) u.searchParams.delete(k)
  return u.href
}
function privacy(s: string) {
  return /(?:1[3-9]\d{9}\b|[\w.-]+@[\w.-]+\.\w+|sk-[\w-]{10,}|收货人|收货地址|订单编号|我的账号|登录密码|身份证|Authorization:|Cookie:)/i.test(
    s,
  )
}
async function run(page = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  tips.value = []
  const rid = (id = crypto.randomUUID())
  try {
    if (page) {
      const raw = safeLink(link.value || text.value.trim())
      link.value = raw
      const html = await invoke<string>('recognize', { id, url: raw, text: '', image: '' })
      if (rid !== id) return
      if (html.length > 2500000) throw Error()
      const cleaned = html
        .replace(/<(script|style|noscript|svg|footer|nav|header)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;|\s+/g, ' ')
        .trim()
      if (cleaned.length < 25 || /安全验证|访问受限|验证码|登录后查看|captcha/i.test(cleaned))
        throw Error()
      text.value = cleaned.slice(0, 9000)
      review.value = false
      return
    }
    const source = text.value.trim()
    if (!review.value || !model.value || (!source && !img.value)) throw Error('请检查识别内容与设置')
    if (privacy(source) || /https?:\/\//i.test(source))
      throw Error('请删除个人信息、账号及链接。商品链接请单独填写在链接栏。')
    const result = await invoke<string>('recognize', { id, text: source, image: img.value })
    if (rid !== id) return
    const data = JSON.parse(result).products
    if (!Array.isArray(data) || !data.length || data.length > 60)
      throw Error('未找到有效商品，可修改内容后重试')
    const rows = data.map((obj, i) => {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error('商品结构错误，请重试')
      const read = (key: string, n: number) => {
        const value =
          typeof obj[key] === 'string'
            ? obj[key].trim()
            : key === 'price' && typeof obj[key] === 'number'
              ? String(obj[key])
              : ''
        return value.length <= n && (img.value || source.includes(value)) && !privacy(value) ? value : ''
      }
      const m = blank()
      m.name = read('name', 140)
      m.brand = read('brand', 80)
      m.specification = read('specification', 300)
      m.model = read('model', 160)
      m.unit = read('unit', 16)
      m.reason = read('reason', 500)
      m.purchaseChannel = read('platform', 20)
      if (link.value) {
        m.url = safeLink(link.value)
        m.purchaseChannel ||= new URL(m.url).hostname.slice(0, 20)
      }
      const price = read('price', 14),
        coupon = read('coupon', 100)
      const tokens: string[] = source.match(/\d+(?:\.\d+)?/g) || []
      if (
        !img.value &&
        tokens.includes(price) &&
        [...source.matchAll(/(?:[¥￥]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*元)/g)].some(
          (x) => (x[1] || x[2]) === price,
        ) &&
        !/(券后|满减|优惠|补贴|[0-9]\s*[-~至]\s*\d)/.test(source) &&
        !coupon
      )
        m.priceCents = scaled(price, 2)
      else if (price || coupon)
        tips.value.push(
          '第 ' +
            (i + 1) +
            ' 项 · 待核价 ' +
            (price || '—') +
            ' 元' +
            (coupon ? '，条件价 ' + coupon : ''),
        )
      if (i > 0) m.alternative = true
      return m
    })
    items.value = rows
  } catch (e) {
    error.value = page
      ? '无法读取公开商品页，请改用商品截图或文字。'
      : e instanceof SyntaxError
        ? '模型返回格式无效，请重试'
        : String(e)
  } finally {
    if (id === rid) {
      id = ''
      busy.value = false
    }
  }
}
function submit() {
  if (items.value.some((m) => !m.name.trim() || (m.url && !validUrl(m.url)))) {
    error.value = '请检查商品名称和链接'
    return
  }
  emit('add', items.value)
}
</script>
<template>
  <Dialog title="AI 导入商品" wide @close="emit('close')">
    <div class="dialog-body importer" @paste="paste">
      <template v-if="!items.length">
        <p class="muted">{{ model || '请先在系统设置中配置 AI 商品识别' }}</p>
        <div class="row">
          <input
            class="grow"
            aria-label="商品链接"
            v-model.trim="link"
            placeholder="粘贴商品页或官网链接"
            :disabled="busy"
          /><button class="button" :disabled="busy || !link" @click="run(true)">读取网页</button>
        </div>
        <label class="field"
          >商品文字或截图<textarea
            rows="6"
            autofocus
            v-model="text"
            :disabled="busy"
            maxlength="12000"
            placeholder="粘贴一件或多件商品介绍，或按 Ctrl+V 粘贴已裁剪的商品截图。"
          />
        </label>
        <div class="row">
          <label class="button"
            ><ImagePlus />上传截图<input
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp"
              :disabled="busy"
              @change="file(($event.target as HTMLInputElement).files?.[0])" /></label
          ><small>仅发送下方预览的图片和上方商品文字。截图需要视觉模型。</small
          ><button class="text-button" v-if="img" :disabled="busy" @click="img = ''">移除</button>
        </div>
        <img v-if="img" :src="img" alt="待识别的裁剪截图" style="max-width: 100%; max-height: 260px" />
        <label class="row"
          ><input
            type="checkbox"
            v-model="review"
          />已检查内容，只包含商品信息，无账号、个人信息或无关画面</label
        >
      </template>
      <template v-else
        ><h2>核对 {{ items.length }} 件商品</h2>
        <p>空白字段需自行核实。第 2 件起默认作为备选，点击「备选」可选定。</p>
        <small v-for="t in tips" :key="t">{{ t }}</small>
        <Materials
          expanded
          :items="items"
          @remove="(ids) => (items = items.filter((m) => !ids.includes(m.id)))"
      /></template>
      <p role="alert" v-if="error" class="error">{{ error }}</p>
    </div>
    <footer class="dialog-actions">
      <button v-if="busy" class="button" @click="stop">取消请求</button
      ><button v-else-if="items.length" class="button" @click="items = []">上一步</button
      ><button class="button" v-else @click="items = [blank()]">手动补充</button>
      <button v-if="items.length" class="button primary" @click="submit">确认导入</button>
      <button
        v-else
        class="button primary"
        :disabled="busy || !model || !review || (!text.trim() && !img)"
        @click="run()"
      >
        <ScanLine />{{ busy ? '处理中…' : error ? '重新识别' : '识别商品' }}
      </button>
    </footer>
  </Dialog>
</template>
