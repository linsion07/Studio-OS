<script setup lang="ts">
import { computed, ref } from 'vue'
import { Radio, RefreshCw, Pause, Play, ChevronRight, Trash2, Sparkles, Plus } from 'lucide-vue-next'
import { useMonitor } from './monitor'
import { brief, progress, sources, stateText, type Track, type Source } from './snapshot'
import { useAssistant } from '../ai/assistant'
const props = defineProps<{ connection: string }>()
const emit = defineEmits<{ open: [name: string] }>()
const monitor = useMonitor(),
  assistant = useAssistant()
const target = ref(''),
  expanded = ref(''),
  source = ref<Source>('pulls')
const rows = computed(() => monitor.tracks.filter((t) => t.connectionId === props.connection))
const time = (n: number | string) =>
  n
    ? new Date(n).toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—'
function counts(t: Track) {
  const feed = t.feeds.pulls
  if (!feed) return '—'
  return (
    feed.rows.filter((r) => r.state === 'open').length +
    ' 开放 · ' +
    feed.rows.filter((r) => r.state === 'merged').length +
    ' 合并'
  )
}
function summary() {
  assistant.explain(
    '整理一份研发简报，列出最近提交、合并、里程碑与异常。仅使用以下抽样快照，注明未覆盖的数据。\n' +
      brief(rows.value),
  )
}
</script>
<template>
  <section id="monitor" class="panel">
    <div class="panel-head wrap">
      <h2 class="row">
        <Radio :size="17" />项目监测 <span class="tag">{{ rows.length }}</span>
      </h2>
      <div class="row wrap">
        <button class="text-button" :disabled="!rows.some((t) => t.checked)" @click="summary">
          <Sparkles />AI 简报
        </button>
        <select
          aria-label="所有仓库检查间隔"
          :value="monitor.state.minutes"
          @change="monitor.configure({ minutes: Number(($event.target as HTMLSelectElement).value) })"
        >
          <option v-for="m in [5, 15, 30, 60]" :key="m" :value="m">每 {{ m }} 分钟</option>
        </select>
        <button class="button" @click="monitor.configure({ paused: !monitor.state.paused })">
          <Play v-if="monitor.state.paused" /><Pause v-else />{{ monitor.state.paused ? '恢复' : '暂停' }}
        </button>
        <button class="button" v-if="monitor.running" @click="monitor.stop">停止检查</button>
        <button v-else class="button" :disabled="!monitor.tracks.length" @click="monitor.sync()">
          <RefreshCw />立即检查
        </button>
      </div>
    </div>
    <div class="panel-body row wrap">
      <input
        v-model.trim="target"
        maxlength="150"
        placeholder="owner/repo"
        aria-label="添加监测仓库"
        @keydown.enter.prevent="monitor.track(connection, target)"
      />
      <button
        class="button"
        :disabled="!target || monitor.running || !monitor.ready"
        @click="monitor.track(connection, target)"
      >
        <Plus />监测仓库
      </button>
      <small class="grow">{{
        monitor.running
          ? '正在同步…'
          : monitor.state.paused
            ? '自动检查已暂停'
            : monitor.next
              ? '下次检查 ' + time(monitor.next)
              : '应用运行期间自动检查'
      }}</small>
      <label class="row small"
        >更新通知<input
          type="checkbox"
          role="switch"
          :checked="monitor.state.alerts"
          @change="monitor.configure({ alerts: !monitor.state.alerts })"
      /></label>
    </div>
    <div v-if="monitor.error" class="error">{{ monitor.error }}</div>
    <div class="table-wrap" v-if="rows.length">
      <table>
        <thead>
          <tr>
            <th>项目 / 检查时间</th>
            <th>开放里程碑</th>
            <th>近期 PR</th>
            <th>最新构建</th>
            <th>最新提交</th>
            <th></th>
          </tr>
        </thead>
        <tbody v-for="t in rows" :key="t.repo">
          <tr>
            <td>
              <button
                class="record-action row"
                :aria-expanded="expanded === t.repo"
                @click="expanded = expanded === t.repo ? '' : t.repo"
              >
                <ChevronRight :size="14" />{{ t.repo }}
              </button>
              <small class="block">{{ time(t.checked) }} {{ t.error ? '· 部分数据过期' : '' }}</small>
            </td>
            <td>{{ progress(t) }}</td>
            <td>{{ counts(t) }}</td>
            <td>
              <span
                class="tag"
                :class="{
                  bad: t.feeds.actions?.rows[0]?.state === 'failure',
                  good: t.feeds.actions?.rows[0]?.state === 'success',
                }"
                >{{ stateText(t.feeds.actions?.rows[0]?.state || '—') }}</span
              >
            </td>
            <td>
              <div class="ellip" style="max-width: 180px" :title="t.feeds.commits?.rows[0]?.title">
                {{ t.feeds.commits?.rows[0]?.title || '—' }}
              </div>
              <small>{{ time(t.feeds.commits?.rows[0]?.at || '') }}</small>
            </td>
            <td>
              <button
                class="icon-button"
                :disabled="monitor.running"
                aria-label="移除监测"
                @click="monitor.remove(t)"
              >
                <Trash2 />
              </button>
            </td>
          </tr>
          <tr v-if="t.error">
            <td colspan="6" class="error">{{ t.error }}</td>
          </tr>
          <tr v-if="expanded === t.repo">
            <td colspan="6">
              <div class="row wrap">
                <button
                  v-for="(label, key) in sources"
                  :key="key"
                  class="button"
                  :aria-pressed="key === source"
                  :class="{ primary: key === source }"
                  @click="source = key"
                >
                  {{ label }}</button
                ><button class="text-button" @click="emit('open', t.repo)">浏览仓库</button>
              </div>
              <p class="small">
                快照时间 {{ time(t.feeds[source]?.at || 0) }} · {{ t.feeds[source]?.rows.length ?? 0 }} 条
              </p>
              <div class="events">
                <div v-for="item in t.feeds[source]?.rows" :key="item.id" class="row event">
                  <span class="grow ellip" :title="item.title">{{ item.title }}</span><span
                    v-if="item.total != null"
                    >{{ item.done }} / {{ item.total }}</span
                  ><span>{{ stateText(item.state) }}</span
                  ><small>{{ time(item.at) }}</small>
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="small note">
      仅监测已添加仓库。每类取首页最多 30 条，PR
      按最近更新统计。进度为开放里程碑中已关闭事项占比。间隔与通知对所有连接生效。
    </p>
  </section>
</template>
<style scoped>
.note {
  padding: 12px 16px;
  line-height: 1.65;
}
.events {
  max-height: 240px;
  overflow: auto;
}
.event {
  padding: 7px 4px;
  border-top: 1px solid var(--line);
}
.record-action[aria-expanded='true'] svg {
  transform: rotate(90deg);
}
td {
  white-space: nowrap;
}
.error {
  white-space: normal;
  overflow-wrap: anywhere;
}
.record-action {
  max-width: 220px;
  white-space: normal;
}
</style>
