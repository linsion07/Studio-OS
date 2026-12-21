<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import {
  Plus,
  ChevronRight,
  Bot,
  MessageSquare,
  ScanLine,
  GitBranch,
  FileText,
  ShoppingBag,
  ShieldCheck,
  Settings2,
} from 'lucide-vue-next'
import { useModels, providers, tasks, label, type Profile, type Task } from '../ai/models'
import ProfileEditor from '../ai/ProfileEditor.vue'
import { useWorkspace } from '../../store'
const models = useModels(),
  store = useWorkspace()
const icons = {
  chat: MessageSquare,
  goods: ShoppingBag,
  vision: ScanLine,
  github: GitBranch,
  purchase: FileText,
  backup: ShieldCheck,
}
const edit = ref<{ initial: string; original?: Profile }>()
const tab = ref<'models' | 'tasks' | 'usage'>('models')
const tabs = { models: '模型与供应商', tasks: '任务分配', usage: '用量与预算' }
const meter = computed(() => models.meter)
const limit = ref(0)
onMounted(async () => {
  await models.start()
  models.period()
  limit.value = models.prefs.limit
})
function open(original?: Profile, initial = 'DeepSeek') {
  if (!original && models.profiles.length >= 16)
    return store.message('已保存 16 个模型，请先移除不需要的配置')
  if (original) initial = Object.keys(providers).find((p) => providers[p] === original.base) || '自定义'
  edit.value = { original, initial }
}
async function saveLimit() {
  models.prefs.limit = Number(limit.value) || 0
  await models.persist()
  if (!models.error) store.message('预算已更新')
}
function choices(t: Task) {
  return models.profiles.filter((p) => t !== 'vision' || p.vision !== 'no')
}
</script>
<template>
  <div class="models" id="model">
    <div class="row wrap">
      <div class="seg" aria-label="模型设置">
        <button v-for="(title, k) in tabs" :key="k" :aria-pressed="tab === k" @click="tab = k">
          {{ title }}
        </button>
      </div>
      <span class="grow" />
      <button v-if="tab === 'models'" class="button primary" :disabled="!models.ready" @click="open()">
        <Plus />添加模型
      </button>
    </div>
    <div class="error" v-if="models.error">
      {{ models.error }} <button v-if="!models.ready" class="button" @click="models.start">重试</button>
    </div>
    <template v-if="models.ready">
      <template v-if="tab === 'models'">
        <section class="panel" v-if="models.profiles.length">
          <button v-for="p in models.profiles" :key="p.slot" class="settings-row item" @click="open(p)">
            <span class="mini-icon"><Bot :size="18" /></span>
            <span class="detail-label grow ellip"
              ><b class="ellip">{{ label(p) }}</b
              ><small class="ellip">{{ p.base }}</small></span
            >
            <span v-if="models.choose('chat')?.slot === p.slot" class="tag accent">默认对话</span>
            <span class="tag">{{
              p.vision === 'yes' ? '支持图片' : p.vision === 'no' ? '仅文字' : '视觉待核实'
            }}</span><ChevronRight :size="16" />
          </button>
        </section>
        <div>
          <h2>快速添加</h2>
          <p class="small muted">选择供应商预填接口地址，可为同一家服务添加多个模型。</p>
        </div>
        <div class="quick">
          <button
            v-for="(_, name) in providers"
            :key="name"
            :aria-label="name"
            class="row"
            @click="open(undefined, name)"
          >
            <span class="initial"
              ><Settings2 :size="18" v-if="name === '自定义'" /><template v-else>{{
                name[0]
              }}</template></span
            >
            <b class="grow">{{ name }}</b><Plus :size="16" />
          </button>
        </div>
        <small
          >使用兼容 OpenAI Chat Completions 的接口。请核对地区和账户对应的地址，模型列表从供应商获取。</small
        >
      </template>
      <template v-else-if="tab === 'tasks'">
        <section class="panel">
          <label class="settings-row" v-for="(title, k) in tasks" :key="k">
            <component :is="icons[k]" :size="17" />
            <span class="detail-label grow"
              ><b>{{ title }}</b
              ><small v-if="k === 'backup'">请求失败时可手动选用，不自动转发内容</small
              ><small v-else-if="k === 'vision'">优先使用支持图片的模型</small></span
            >
            <select
              :aria-label="title"
              :value="models.prefs.routes[k] ?? ''"
              @change="models.route(k, ($event.target as HTMLSelectElement).value)"
            >
              <option value="">
                {{
                  k === 'backup'
                    ? '不使用'
                    : k === 'chat'
                      ? '自动 · 首个模型'
                      : k === 'vision'
                        ? '自动 · 视觉优先'
                        : '跟随日常对话'
                }}
              </option>
              <option v-for="p in choices(k)" :key="p.slot" :value="p.slot">{{ label(p) }}</option>
            </select>
          </label>
        </section>
        <small>分配即时保存。更换模型后，发送前请核对服务地址和将要分享的内容。</small>
      </template>
      <template v-else>
        <section class="panel">
          <div class="panel-head">
            <h2>{{ meter.period }} · 本机用量</h2>
            <span class="tag">余额不可用</span>
          </div>
          <div class="settings-row">
            成功请求（含模型测试）<b>{{ meter.calls }} 次</b>
          </div>
          <div class="settings-row">
            已报告 Token<b>{{
              meter.unmetered === meter.calls && meter.calls ? '不可用' : meter.tokens.toLocaleString()
            }}</b>
          </div>
          <div class="settings-row">
            已知估算费用<b>{{
              meter.unpriced === meter.calls && meter.calls ? '不可用' : '¥' + meter.cost.toFixed(4)
            }}</b>
          </div>
          <form class="settings-row" @submit.prevent="saveLimit">
            <label class="detail-label grow" for="budget"
              ><b>月度预算（元）</b><small>估算费用达到预算后暂停下次调用，0 为不限</small></label
            >
            <input
              id="budget"
              type="number"
              min="0"
              max="10000000"
              step="0.01"
              required
              v-model="limit"
            /><button class="button">保存预算</button>
          </form>
        </section>
        <small
          >本月 {{ meter.unmetered }} 次未报告用量，{{
            meter.unpriced
          }}
          次无法计价。单价在编辑模型的「兼容性与计价」中填写。未计价、失败和中断的调用不计入预算，实际账单以供应商为准。</small
        >
      </template>
    </template>
    <p v-else-if="!models.error" role="status">正在读取本机配置…</p>
    <ProfileEditor v-if="edit" v-bind="edit" @close="edit = undefined" />
  </div>
</template>
<style scoped>
.models {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
}
.quick {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.quick button,
.item {
  background: var(--surface);
  color: var(--text);
  border: 0;
  cursor: pointer;
  padding: 16px;
  text-align: left;
  transition:
    background var(--normal),
    transform var(--fast);
}
.quick button {
  border-radius: 12px;
  border: 1px solid var(--line);
  gap: 12px;
}
.item {
  border-bottom: 1px solid var(--line);
  width: 100%;
  border-radius: 10px;
}
.quick button:hover,
.item:hover {
  background: var(--subtle);
}
.quick button:active {
  transform: scale(0.98);
}
.initial {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: 16px;
  font-weight: 650;
  border-radius: 9px;
}
.quick button:nth-child(3n + 2) .initial {
  color: var(--good);
  background: var(--good-soft);
}
.quick button:nth-child(3n) .initial {
  color: var(--muted);
  background: var(--subtle);
}
.settings-row select {
  width: 265px;
  max-width: 50%;
}
#budget {
  width: 115px;
}
.detail-label {
  min-width: 0;
}
h2 + p {
  margin-top: 4px;
}
@media (max-width: 900px) {
  .quick button {
    padding: 12px;
    gap: 6px;
  }
}
.item:last-child {
  border-bottom: 0;
}
</style>
