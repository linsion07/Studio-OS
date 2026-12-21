<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  ArrowUp,
  Box,
  Boxes,
  ClipboardList,
  FilePlus2,
  GitBranch,
  Maximize2,
  MessageSquare,
  PackagePlus,
  Plus,
  ScanLine,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-vue-next'
import { useModels, label, tasks } from './models'
import { useRouter } from 'vue-router'
import { useWorkspace } from '../../store'
import { assetStatusLabels, quantityText } from '../../types'
import { useDirectory } from '../../design/navigation'
import { useMonitor } from '../github/monitor'
import { brief } from '../github/snapshot'
import { useAssistant } from './assistant'

const props = defineProps<{ compact?: boolean }>()
const store = useWorkspace(),
  ai = useAssistant(),
  monitor = useMonitor(),
  router = useRouter()
const models = useModels(),
  model = computed(() => ai.model),
  backup = computed(() => models.choose('backup')),
  search = ref(''),
  stock = ref(false),
  history = ref(false),
  keyword = ref(''),
  feed = ref<HTMLElement>()
const list = computed(() =>
  store.assets
    .filter((a) =>
      (a.name + ' ' + a.category + ' ' + a.tags).toLowerCase().includes(search.value.toLowerCase()),
    )
    .slice(0, 15),
)
const threads = computed(() => ai.threads.filter((t) => t.title.includes(keyword.value)))
if (!props.compact)
  useDirectory(() =>
    store.settings.demo
      ? []
      : [
          {
            label: '助手',
            rows: [
              { label: '新建对话', icon: Plus, disabled: ai.busy, run: () => select() },
              { label: '商品识别', icon: ScanLine, run: () => ai.openImport('draft') },
              { label: '查询库存', icon: Boxes, run: showStock },
            ],
          },
          {
            label: '最近对话',
            rows: ai.threads.map((t) => ({
              label: t.title,
              key: t.id,
              icon: MessageSquare,
              active: ai.active === t,
              disabled: ai.busy,
              run: () => select(t.id),
            })),
          },
        ],
  )
function showStock() {
  stock.value = !stock.value
  history.value = false
}
function select(id = '') {
  ai.select(id)
  stock.value = false
  history.value = false
}
async function scroll() {
  await nextTick()
  if (feed.value) feed.value.scrollTop = feed.value.scrollHeight
}
watch(
  () => ai.active?.messages.at(-1)?.content,
  () => {
    const el = feed.value
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 140) void scroll()
  },
)
watch(() => ai.active?.id, scroll)
onMounted(async () => {
  void scroll()
  if (store.settings.demo) return
  await models.start()
})
function purchase() {
  ai.assign('purchase')
  addContext(
    '请根据以下材料和目的拟写采购背景、必要性与选材理由。不要虚构价格、规格或审批意见，缺失信息请列出。\n',
  )
  document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
}
function addContext(text: string) {
  ai.input += (ai.input ? '\n' : '') + text
  stock.value = false
}
function github() {
  if (!monitor.tracks.some((t) => t.checked)) {
    ai.drawer = false
    void router.push('/github')
    return
  }
  ai.assign('github')
  addContext('请根据以下近期仓库快照整理简报，说明覆盖范围。\n' + brief(monitor.tracks))
}
function paste(e: ClipboardEvent) {
  if (e.clipboardData?.files.length) {
    e.preventDefault()
    ai.openImport('draft', false, '', Array.from(e.clipboardData.files))
  }
}
function submit() {
  if (/^https?:\/\/\S+$/i.test(ai.input.trim())) ai.openImport('draft', false, ai.input.trim())
  else void ai.send()
}
function key(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    submit()
  }
}
</script>
<template>
  <section class="studio-chat" :class="{ compact }" @paste="paste">
    <header v-if="!store.settings.demo" class="row">
      <b class="row grow ellip"
        ><Sparkles :size="17" /> <span class="ellip">{{ ai.active?.title || '新对话' }}</span></b
      >
      <button class="icon-button" title="对话记录" aria-label="对话记录" @click="history = !history">
        <MessageSquare />
      </button>
      <button class="icon-button" title="新对话" aria-label="新对话" :disabled="ai.busy" @click="select()">
        <Plus />
      </button>
      <button
        v-if="ai.active"
        class="icon-button"
        title="删除对话"
        aria-label="删除对话"
        :disabled="ai.busy"
        @click="ai.remove"
      >
        <Trash2 />
      </button>
      <RouterLink
        v-if="compact"
        class="icon-button"
        to="/ai"
        aria-label="打开完整页面"
        @click="ai.drawer = false"
        ><Maximize2
      /></RouterLink>
      <button v-if="compact" class="icon-button" aria-label="收起助手" @click="ai.drawer = false">
        <X />
      </button>
    </header>
    <div v-if="store.settings.demo" class="center">
      <h2>演示模式下已停用模型和本机记录</h2>
      <p>请返回本地工作区后使用助手。</p>
    </div>
    <template v-else>
      <div v-if="history" class="feed">
        <label class="search-input"><Search /><input v-model="keyword" placeholder="搜索本机对话" /></label>
        <p class="small">本机保存 · 最多 30 个对话</p>
        <button class="history" v-for="t in threads" :key="t.id" :disabled="ai.busy" @click="select(t.id)">
          <MessageSquare :size="16" />{{ t.title }}
        </button>
        <small v-if="!threads.length">暂无匹配的对话</small>
      </div>
      <div v-else-if="stock" class="feed">
        <div class="row">
          <label class="search-input grow"
            ><Search /><input v-model="search" placeholder="搜索名称、分类或标签" /></label
          ><button class="text-button" @click="stock = false">返回</button>
        </div>
        <p class="small">本机查询 · 最多展示 15 条，点选才会附到输入框</p>
        <button
          v-for="a in list"
          :key="a.id"
          class="history"
          @click="
            addContext(
              a.name + ' · ' + assetStatusLabels[a.status] + ' ' + quantityText(a.quantityMilli) + a.unit,
            )
          "
        >
          <Box :size="16" /><span class="grow ellip">{{ a.name }}</span
          >{{ assetStatusLabels[a.status] }} {{ quantityText(a.quantityMilli) }} {{ a.unit
          }}<Plus :size="14" />
        </button>
        <small v-if="!list.length">未找到资产</small>
      </div>
      <div v-else-if="!ai.active" class="center">
        <div class="symbol"><Sparkles :size="26" :stroke-width="1.6" /></div>
        <h1>今天想完成什么？</h1>
        <p class="muted">从一张购物车截图、一件库存或一次代码更新开始。</p>
        <div class="choices">
          <button @click="ai.openImport('draft', false, ai.input)">
            <ScanLine /><span>识别商品<small>链接、文字与购物车截图</small></span>
          </button>
          <button @click="ai.openImport('asset', false, ai.input)">
            <PackagePlus /><span>已购入库<small>核对数量与存放位置</small></span>
          </button>
          <button @click="stock = true">
            <Boxes /><span>查询库存<small>在本机查找工作室资产</small></span>
          </button>
          <button @click="github">
            <GitBranch /><span
              >研发简报<small>{{
                monitor.tracks.some((t) => t.checked) ? '预览近期仓库快照' : '前往添加监测仓库'
              }}</small></span
            >
          </button>
        </div>
      </div>
      <div v-else class="feed" ref="feed" role="log" aria-label="对话">
        <article v-for="(m, i) in ai.active.messages" :key="i" :class="m.role">
          <b v-if="m.role === 'assistant'" class="row"
            ><Sparkles :size="16" />Studio AI <small class="ellip">{{ m.model }}</small></b
          >
          <p>{{ m.content || (ai.busy ? '正在生成…' : '未收到回答') }}</p>
          <small v-if="m.incomplete && !ai.busy">回答未完成</small>
        </article>
      </div>
      <footer>
        <div class="row wrap error" v-if="ai.error || models.error" role="alert">
          {{ ai.error || models.error }}
          <button
            v-if="backup && backup.slot !== model?.slot && !ai.busy"
            class="text-button"
            @click="ai.override = backup.slot"
          >
            切换到备用 · {{ label(backup) }}
          </button>
        </div>
        <div class="composer">
          <textarea
            v-model="ai.input"
            @keydown="key"
            rows="3"
            maxlength="12000"
            placeholder="输入问题，或粘贴商品链接与截图…"
            aria-label="向 Studio AI 提问"
          />
          <div class="row wrap">
            <button
              class="text-button"
              title="从剪贴板导入 · Ctrl+Shift+V"
              @click="ai.openImport('draft', false, ai.input)"
            >
              <FilePlus2 />商品导入
            </button>
            <button class="icon-button" title="附加库存" aria-label="附加库存" @click="showStock">
              <ClipboardList />
            </button>
            <button class="text-button" v-if="!compact && !ai.active" @click="purchase" :disabled="ai.busy">
              采购文案
            </button>
            <select
              v-if="models.profiles.length"
              aria-label="对话模型"
              class="picker grow"
              :disabled="ai.busy"
              :value="ai.override ?? ''"
              @change="
                ai.override =
                  ($event.target as HTMLSelectElement).value === ''
                    ? undefined
                    : Number(($event.target as HTMLSelectElement).value)
              "
            >
              <option value="">{{ tasks[ai.task] }} · {{ models.choose(ai.task)?.model }}</option>
              <option v-for="p in models.profiles" :key="p.slot" :value="p.slot">{{ label(p) }}</option>
            </select>
            <RouterLink class="small ellip" to="/settings/model" @click="ai.drawer = false">{{
              model ? '模型设置' : '配置模型'
            }}</RouterLink>
            <button class="button primary" v-if="ai.busy" @click="ai.stop"><Square />停止</button>
            <button
              v-else
              class="button primary send"
              aria-label="发送"
              :disabled="!ai.input.trim() || !ai.ready || (!model && !/^https?:/.test(ai.input))"
              @click="submit"
            >
              <ArrowUp />
            </button>
          </div>
        </div>
        <small
          ><template v-if="model">{{ model.name }} · {{ model.base }} · </template>发送时附带最近 10
          条消息。请勿发送隐私信息。</small
        >
      </footer>
    </template>
  </section>
</template>
<style scoped>
.picker {
  min-width: 100px;
  width: 135px;
  max-width: 100%;
}
footer small {
  overflow-wrap: anywhere;
}
.studio-chat {
  display: flex;
  flex-direction: column;
  gap: 16px;
  height: 100%;
  min-height: 480px;
  margin: auto;
  max-width: 1160px;
}
header {
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}
.center,
.feed {
  flex: 1;
  min-height: 0;
  overflow: auto;
  width: 100%;
  margin: auto;
  max-width: 740px;
}
.center {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: safe center;
  text-align: center;
  gap: 10px;
  padding: 10px 2px;
}
.center p {
  font-size: 0.95rem;
}
.symbol {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: 16px;
  background: var(--accent-soft);
  color: var(--accent-text);
  margin-bottom: 8px;
}
.choices {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
  width: min(100%, 584px);
  margin-top: 20px;
  text-align: left;
}
.choices button,
.history {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 16px;
  text-align: left;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  font-weight: 600;
  transition:
    background var(--normal),
    transform var(--fast);
}
.choices button:hover,
.history:hover {
  background: var(--subtle);
  border-color: var(--input-line);
}
.choices button:active,
.history:active {
  transform: scale(0.98);
}
.choices svg,
.assistant svg {
  width: 19px;
  color: var(--accent-text);
}
.choices small {
  display: block;
  margin-top: 3px;
  font-weight: 400;
}
.history {
  width: 100%;
  border: 0;
  border-radius: 8px;
  padding: 12px;
}
.feed > p {
  padding: 10px 0;
}
article {
  padding: 12px 16px;
  margin: 12px 0;
  white-space: pre-wrap;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
article b {
  margin-bottom: 6px;
}
.user {
  width: fit-content;
  max-width: 86%;
  margin-left: auto;
  background: var(--subtle);
  border-radius: 14px;
}
footer {
  width: min(100%, 760px);
  margin: auto;
}
.composer {
  border: 1px solid var(--input-line);
  border-radius: 16px;
  box-shadow: 0 4px 16px #21113908;
  padding: 10px 12px;
  margin: 6px 0 10px;
}
.composer:focus-within {
  border-color: var(--accent);
}
.composer textarea {
  width: 100%;
  resize: none;
  border: none;
  outline: none;
  padding: 4px 6px;
}
.send {
  padding: 6px 9px;
  border-radius: 10px;
}
.compact {
  padding: 16px;
  gap: 10px;
}
.compact .choices {
  grid-template-columns: 1fr;
  gap: 6px;
  margin-top: 6px;
}
.compact .choices button {
  padding: 10px;
}
.compact .choices small,
.compact .symbol {
  display: none;
}
.compact h1 {
  font-size: 1.3rem;
}
@media (max-height: 760px) {
  .symbol {
    display: none;
  }
  .choices {
    gap: 8px;
    margin-top: 8px;
  }
  .choices button {
    padding: 10px;
  }
  .center {
    gap: 6px;
  }
}
</style>
