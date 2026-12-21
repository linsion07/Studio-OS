<script setup lang="ts">
import { Check, Sun, Moon, SunMoon } from 'lucide-vue-next'
defineProps<{ mode: 'light' | 'dark' | 'system'; selected: boolean; label: string }>()
</script>
<template>
  <button class="theme" :aria-pressed="selected">
    <span class="canvas" :class="mode" aria-hidden="true">
      <span
        class="sample"
        v-for="tone in mode === 'system' ? ['light', 'dark'] : [mode]"
        :class="tone"
        :key="tone"
      >
        <span class="rail"><i /><i /><i /></span>
        <span class="side"><i /><i /><i /><i /></span>
        <span class="work"><i /><i /><i /><i /><i /></span>
      </span>
    </span>
    <span class="caption"
      ><component :is="mode === 'light' ? Sun : mode === 'dark' ? Moon : SunMoon" :size="16" />{{ label
      }}<span class="circle"><Check v-if="selected" :size="12" :stroke-width="3" /></span
    ></span>
  </button>
</template>
<style scoped>
.theme {
  background: transparent;
  border: 0;
  border-radius: 12px;
  color: var(--text);
  display: grid;
  gap: 10px;
  text-align: left;
  padding: 4px;
  transition: transform var(--fast);
}
.theme:active {
  transform: scale(0.98);
}
.canvas {
  display: block;
  position: relative;
  overflow: hidden;
  border-radius: 10px;
  height: clamp(104px, 11vw, 152px);
  border: 1px solid var(--line);
  transition: outline var(--normal);
}
.sample {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: 12% 29% 1fr;
  background: #fff;
  --bg: #f2f1f8;
  --bar: #dcdce7;
  --select: #ded6f8;
  --dot: #7154c6;
  --ink: #69667b;
}
.sample.dark {
  background: #25242d;
  --bg: #33313e;
  --bar: #504d60;
  --select: #514477;
  --dot: #ad95ff;
  --ink: #b0adbf;
}
.system .dark {
  clip-path: polygon(60% 0, 100% 0, 100% 100%, 40% 100%);
}
.rail,
.side,
.work {
  display: flex;
  flex-direction: column;
  gap: 10%;
  padding-top: 16px;
}
.rail {
  align-items: center;
}
.side {
  background: var(--bg);
  padding-inline: 12%;
}
.work {
  padding-inline: 11%;
}
i {
  background: var(--bar);
  height: 5px;
  border-radius: 4px;
}
.rail i {
  width: 10px;
  height: 10px;
}
.rail i:first-child {
  background: var(--dot);
}
.side i:nth-child(2) {
  height: 15px;
  background: var(--select);
}
.work i:first-child {
  width: 50%;
  background: var(--ink);
  height: 8px;
}
.work i:nth-child(3) {
  width: 76%;
}
.work i:last-child {
  width: 40%;
  height: 12px;
  background: var(--dot);
  margin-top: 2%;
}
.caption {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 550;
}
.circle {
  margin-left: auto;
  width: 16px;
  height: 16px;
  display: grid;
  place-items: center;
  border: 1px solid var(--input-line);
  border-radius: 50%;
}
.theme[aria-pressed='true'] .circle {
  background: var(--accent);
  color: var(--on-accent);
  border-color: var(--accent);
}
.theme[aria-pressed='true'] .canvas {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.theme[aria-pressed='true'] .caption {
  color: var(--accent-text);
}
.theme:hover .canvas {
  border-color: var(--accent);
}
</style>
