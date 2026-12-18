<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useWorkspace } from '../store'
const props = defineProps<{ value: number; format?: (value: number) => string }>()
const store = useWorkspace()
const display = ref(props.value)
let frame = 0
watch(
  () => [props.value, store.settings.motion] as const,
  ([target, motion]) => {
    cancelAnimationFrame(frame)
    if (!motion || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      display.value = target
      return
    }
    const start = performance.now(),
      from = display.value
    function tick(now: number) {
      const t = Math.min(1, (now - start) / 250)
      display.value = Math.round(from + (target - from) * (1 - (1 - t) ** 3))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  },
)
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>
<template>
  <span :aria-label="format ? format(value) : String(value)">{{
    format ? format(display) : display.toLocaleString('zh-CN')
  }}</span>
</template>
