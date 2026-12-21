<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { ImagePlus, ScanLine } from 'lucide-vue-next'
import Dialog from '../../ui/Dialog.vue'
import { useRouter } from 'vue-router'
import { useWorkspace } from '../../store'
import { useProposalRepository } from './repository'
import { normalizeContent, type Material } from './api'
import './flow.css'
import { useModels, label } from '../ai/models'
import type { Usage } from '../ai/meter'
import GoodsReview from '../ai/GoodsReview.vue'
import { material, packed, toAsset, sensitive as privacy, type Product } from '../ai/goods'
import { blank, picture, scaled, validUrl } from './plan'
const props = defineProps<{
  target?: 'draft' | 'asset' | 'append'
  clipboard?: boolean
  initial?: string
  pictures?: File[]
}>()
const destination = ref(props.target || 'append')
const store = useWorkspace(),
  repo = useProposalRepository(),
  router = useRouter()
const title = ref(''),
  location = ref(''),
  saving = ref(false),
  processing = ref(false)
const draftId = 't-' + crypto.randomUUID()
const emit = defineEmits<{ close: []; add: [rows: Material[]] }>()
const text = ref(props.initial || ''),
  link = ref(''),
  images = ref<string[]>([]),
  busy = ref(false),
  error = ref(''),
  models = useModels(),
  chosen = ref<number>(),
  model = computed(() => models.choose(images.value.length ? 'vision' : 'goods', chosen.value)),
  review = ref(false),
  items = ref<Product[]>([])
const previous = ref<Product[]>([])
let id = ''
onMounted(async () => {
  if (props.pictures?.length) void files(props.pictures)
  else if (props.clipboard) void clipboard()
  if (/^https?:\/\/\S+$/i.test(text.value.trim())) {
    link.value = text.value.trim()
    text.value = ''
  }
  await models.start()
})
watch(
  () => !!images.value.length,
  () => {
    chosen.value = undefined
  },
)
watch([text, images, link, model], () => (review.value = false), { deep: true })
function stop() {
  if (id) void invoke('cancel_service', { id })
  id = ''
  busy.value = false
}
onBeforeUnmount(stop)
async function files(list: File[]) {
  if (processing.value || busy.value || items.value.length) return
  processing.value = true
  error.value = ''
  try {
    for (const f of list) {
      if (images.value.length >= 6) throw Error('每次最多 6 张截图')
      images.value.push(await picture(f, 2200))
    }
  } catch (e) {
    error.value = String(e)
  } finally {
    processing.value = false
  }
}
function paste(e: ClipboardEvent) {
  const list = Array.from(e.clipboardData?.files || [])
  if (list.length) {
    e.preventDefault()
    void files(list)
  } else if (e.target instanceof HTMLTextAreaElement) {
    const raw = e.clipboardData?.getData('text/plain')?.trim() || ''
    if (/^https?:\/\/\S+$/i.test(raw)) {
      e.preventDefault()
      link.value = raw
    }
  }
}
async function clipboard() {
  try {
    const entries = await navigator.clipboard.read()
    for (const entry of entries) {
      const mime = entry.types.find((t) => /^image\/(png|jpeg|webp)$/.test(t))
      if (mime) {
        await files([new File([await entry.getType(mime)], 'paste', { type: mime })])
        return
      }
      if (entry.types.includes('text/plain')) {
        const raw = (await (await entry.getType('text/plain')).text()).trim()
        if (/^https?:\/\/\S+$/i.test(raw)) link.value = raw
        else text.value = raw.slice(0, 12000)
        return
      }
    }
    throw Error()
  } catch {
    error.value = '请在文本框中按 Ctrl+V 粘贴商品文字或截图'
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
async function run(page = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''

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
      if (cleaned.length < 25 || /安全验证|访问受限|验证码|登录后查看|captcha/i.test(cleaned)) throw Error()
      text.value = cleaned.slice(0, 9000)
      review.value = false
      return
    }
    const source = text.value.trim()
    if (!review.value || !model.value || (!source && !images.value.length))
      throw Error('请检查识别内容与设置')
    if (privacy(source) || /https?:\/\//i.test(source))
      throw Error('请删除个人信息、账号及链接。商品链接请单独填写在链接栏。')
    models.check()
    const profile = model.value
    const response = await invoke<{ content: string; usage: Usage | null }>('recognize', {
      id,
      slot: profile.slot,
      text: source,
      image: '',
      images: images.value,
    })
    models.record(profile, response.usage)
    const result = response.content
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/, '')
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
            : ['price', 'quantity', 'packSize'].includes(key) && typeof obj[key] === 'number'
              ? String(obj[key])
              : ''
        return value.length <= n && (images.value.length || source.includes(value)) && !privacy(value)
          ? value
          : ''
      }
      const m: Product = blank()
      m.quantityMilli = scaled(read('quantity', 12), 3)
      m.pack = read('packSize', 6)
      m.piece = read('pieceUnit', 16)
      m.name = read('name', 140)
      m.brand = read('brand', 80)
      m.specification = read('specification', 300)
      m.model = read('model', 160)
      m.unit = read('unit', 16)
      m.reason = read('reason', 500)
      m.purchaseChannel = read('platform', 20)
      if (link.value && data.length === 1) {
        m.url = safeLink(link.value)
        m.purchaseChannel ||= new URL(m.url).hostname.slice(0, 20)
      }
      const price = read('price', 14),
        coupon = read('coupon', 100)
      const tokens: string[] = source.match(/\d+(?:\.\d+)?/g) || []
      if (
        !images.value.length &&
        data.length === 1 &&
        tokens.includes(price) &&
        [...source.matchAll(/(?:[¥￥]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*元)/g)].some(
          (x) => (x[1] || x[2]) === price,
        ) &&
        !/(券后|满减|优惠|补贴|[0-9]\s*[-~至]\s*\d)/.test(source) &&
        !coupon
      )
        m.priceCents = scaled(price, 2)
      else if (price || coupon) {
        if (!coupon && images.value.length) m.suggested = scaled(price, 2)
        m.hint = '请核实单价 · ' + (price || '未知') + (coupon ? ' · 条件价 ' + coupon : '')
      }
      return m
    })
    items.value = rows
    title.value ||= rows[0].name ? rows[0].name.slice(0, 60) + '采购申请' : ''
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
function previousStep() {
  error.value = ''
  previous.value = items.value
  items.value = []
}
async function submit() {
  if (saving.value || store.settings.demo) return
  error.value = ''
  const invalid = document.querySelector<HTMLInputElement>('dialog .review-row input:invalid')
  if (invalid) {
    invalid.focus()
    invalid.reportValidity()
    return
  }
  const rows = items.value
  if (
    !rows.length ||
    rows.some(
      (m) =>
        !m.name.trim() ||
        !m.quantityMilli ||
        !m.unit.trim() ||
        !packed(m) ||
        (Number(m.pack) > 1 && !m.piece?.trim()) ||
        (m.url && !validUrl(m.url)),
    )
  ) {
    error.value = '请逐项检查名称、数量、单位、包装换算与链接'
    return
  }
  if (destination.value === 'append') {
    emit('add', rows.map(material))
    return
  }
  saving.value = true
  try {
    if (destination.value === 'asset') {
      if (!location.value.trim()) throw Error('请填写存放位置')
      const assets = rows.map((m) => toAsset(m, location.value.trim()))
      await store.receive(assets)
      store.message('已入库 ' + assets.length + ' 项')
      emit('close')
      await router.push({ name: 'assets' })
    } else {
      if (!title.value.trim()) throw Error('请填写申报标题')
      const author = store.session?.user.displayName || store.settings.applicant || '本机用户'
      await repo.value.change(draftId, 0, 'initiator', {
        type: 'create',
        author,
        teacher: '',
        content: normalizeContent({ title: title.value.trim(), materials: rows.map(material) }),
      })
      store.message('采购草稿已创建')
      emit('close')
      await router.push({ name: 'material', params: { id: draftId } })
    }
  } catch (e) {
    error.value = String(e)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <Dialog title="智能商品导入" wide :busy="saving" @close="emit('close')">
    <div class="dialog-body importer" @paste="paste">
      <div v-if="target !== 'append' && target" class="row wrap">
        <div class="seg">
          <button :disabled="saving" :aria-pressed="destination === 'draft'" @click="destination = 'draft'">
            新建申报</button
          ><button :disabled="saving" :aria-pressed="destination === 'asset'" @click="destination = 'asset'">
            已购入库
          </button>
        </div>
        <small>{{
          destination === 'asset'
            ? '仅写入本机资产库'
            : store.session
              ? '确认后创建共享草稿'
              : '确认后创建本机草稿'
        }}</small>
      </div>
      <template v-if="!items.length">
        <div class="row wrap">
          <select aria-label="商品识别模型" :disabled="busy" style="max-width: 100%" v-model="chosen">
            <option :value="undefined">{{ images.length ? '截图' : '文字' }} · 按任务分配</option>
            <option
              v-for="p in models.profiles"
              :key="p.slot"
              :value="p.slot"
              :disabled="!!images.length && p.vision === 'no'"
            >
              {{ label(p) }}
            </option></select
          ><small class="grow" style="overflow-wrap: anywhere">{{
            model ? label(model) + ' · ' + model.base : models.error || '请在系统设置中配置相应模型'
          }}</small>
          <span class="tag warn" v-if="images.length && model?.vision === 'unknown'">视觉待核实</span>
        </div>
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
              multiple
              hidden
              accept="image/png,image/jpeg,image/webp"
              :disabled="busy"
              @change="files(Array.from(($event.target as HTMLInputElement).files || []))" /></label
          ><small>最多 6 张已裁剪的截图。仅发送预览图片与文字，截图需要视觉模型。</small>
        </div>
        <div v-if="images.length" class="row wrap">
          <div v-for="(src, i) in images" :key="i">
            <img
              :src="src"
              alt="待识别截图"
              style="max-width: 220px; max-height: 220px; display: block"
            /><button class="text-button" :disabled="busy" @click="images.splice(i, 1)">
              移除第 {{ i + 1 }} 张
            </button>
          </div>
        </div>
        <label class="row"
          ><input
            type="checkbox"
            v-model="review"
          />已检查内容，只包含商品信息，无账号、个人信息或无关画面</label
        >
      </template>
      <fieldset
        v-else
        :disabled="saving"
        class="importer"
        style="margin: 0; min-width: 0; padding: 0; border: none"
      >
        <label class="field" v-if="destination === 'asset'"
          >存放位置<input v-model="location" maxlength="500" placeholder="例如 电子实验室 / A 柜"
        /></label>
        <label class="field" v-if="destination === 'draft'"
          >申报标题<input v-model="title" maxlength="80"
        /></label>
        <GoodsReview v-model="items" :receiving="destination === 'asset'" />
      </fieldset>
    </div>
    <footer class="dialog-actions">
      <span role="alert" v-if="error" class="error grow">{{ error }}</span>
      <button v-if="busy" class="button" @click="stop">取消请求</button
      ><button v-else-if="items.length" class="button" :disabled="saving" @click="previousStep">上一步</button
      ><button class="button" v-else :disabled="processing" @click="items = [blank()]">手动补充</button>
      <button
        v-if="previous.length && !items.length"
        :disabled="busy"
        class="text-button"
        @click="items = previous"
      >
        恢复核对清单
      </button>
      <button v-if="items.length" class="button primary" :disabled="saving" @click="submit">
        {{
          saving
            ? '保存中…'
            : destination === 'asset'
              ? '确认入库'
              : destination === 'draft'
                ? '创建申报草稿'
                : '确认导入'
        }}
      </button>
      <button
        v-else
        class="button primary"
        :disabled="processing || busy || !model || !review || (!text.trim() && !images.length)"
        @click="run()"
      >
        <ScanLine />{{ busy ? '处理中…' : error ? '重新识别' : '识别商品' }}
      </button>
    </footer>
  </Dialog>
</template>
