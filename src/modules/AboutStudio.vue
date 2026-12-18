<script setup lang="ts">
import { ref } from 'vue'
import { ArrowUpRight, Boxes, Code2, Terminal, UserRound } from 'lucide-vue-next'
import { openUrl } from '@tauri-apps/plugin-opener'
import { version } from '../../package.json'
import Dialog from '../ui/Dialog.vue'

defineEmits<{ close: [] }>()
const openError = ref('')
const lead = {
  name: 'linsion07',
  icon: UserRound,
  url: 'https://github.com/linsion07',
  host: 'github.com',
}
const collaborators = [
  { name: 'OpenAI Codex', icon: Terminal, url: 'https://openai.com/codex/', host: 'openai.com' },
  { name: 'Qoder', icon: Code2, url: 'https://qoder.com/en', host: 'qoder.com' },
]

async function visit(url: string) {
  openError.value = ''
  try {
    await openUrl(url)
  } catch {
    openError.value = '无法打开链接。可复制地址后在浏览器中打开。'
  }
}
</script>

<template>
  <Dialog title="关于 Studio OS" @close="$emit('close')">
    <div class="dialog-body about-body">
      <div class="row about-brand">
        <span class="brand-mark"><Boxes :size="22" aria-hidden="true" /></span>
        <div class="grow">
          <h2>Studio OS</h2>
          <small>工作室协作空间</small>
        </div>
        <span class="tag accent">v{{ version }}</span>
      </div>
      <section class="panel" aria-labelledby="studio-team">
        <h3 id="studio-team" class="about-section-title">开发团队</h3>
        <a class="about-person row" :href="lead.url" @click.prevent="visit(lead.url)">
          <span class="mini-icon"><component :is="lead.icon" :size="16" aria-hidden="true" /></span>
          <span class="detail-label grow"
            ><b>{{ lead.name }}</b
            ><small>项目负责人</small></span
          >
          <small>{{ lead.host }}</small><ArrowUpRight :size="15" aria-hidden="true" />
        </a>
      </section>
      <section class="panel" aria-labelledby="studio-ai">
        <h3 id="studio-ai" class="about-section-title">AI 协作开发者</h3>
        <a
          v-for="person in collaborators"
          :key="person.name"
          class="about-person row"
          :href="person.url"
          @click.prevent="visit(person.url)"
        >
          <span class="mini-icon"><component :is="person.icon" :size="16" aria-hidden="true" /></span>
          <b class="grow">{{ person.name }}</b>
          <small>{{ person.host }}</small><ArrowUpRight :size="15" aria-hidden="true" />
        </a>
      </section>
      <p v-if="openError" class="error" role="alert">{{ openError }}</p>
    </div>
    <footer class="dialog-actions"><button class="button" @click="$emit('close')">完成</button></footer>
  </Dialog>
</template>

<style scoped>
.about-body {
  gap: 14px;
}
.about-brand {
  padding: 4px 0;
  gap: 12px;
}
.about-brand h2 {
  font-size: 1.22rem;
}
.about-section-title {
  padding: 9px 12px;
  color: var(--muted);
}
.about-person {
  padding: 9px 12px;
  min-height: 48px;
  border-top: 1px solid var(--line);
  transition: background-color var(--normal) var(--ease);
}
.about-person:last-child {
  border-radius: 0 0 var(--radius) var(--radius);
}
.about-person:hover {
  background-color: var(--hover);
}
.about-person:focus-visible {
  outline-offset: -2px;
}
.about-person > svg {
  color: var(--accent-text);
}
</style>
