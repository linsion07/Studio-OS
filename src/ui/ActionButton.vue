<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { Check, CircleAlert, LoaderCircle } from 'lucide-vue-next'
const props = defineProps<{
  label: string
  action: () => Promise<void>
  success?: string
  failure?: string
}>()
const emit = defineEmits<{ error: [reason: unknown] }>()
const phase = ref<'idle' | 'loading' | 'done' | 'failed'>('idle')
let reset = 0
let disposed = false
onBeforeUnmount(() => {
  disposed = true
  clearTimeout(reset)
})
async function run() {
  if (phase.value === 'loading' || phase.value === 'done') return
  clearTimeout(reset)
  phase.value = 'loading'
  try {
    await props.action()
    phase.value = 'done'
  } catch (error) {
    phase.value = 'failed'
    emit('error', error)
  } finally {
    if (!disposed) reset = window.setTimeout(() => (phase.value = 'idle'), 1600)
  }
}
</script>
<template>
  <button
    class="button action-state"
    type="button"
    :data-state="phase"
    :aria-busy="phase === 'loading'"
    :aria-disabled="phase === 'loading' || phase === 'done'"
    @click="run"
  >
    <span aria-hidden="true" class="action-width"><Check />{{ label }}</span>
    <span aria-hidden="true" class="action-width"><Check />{{ success || '已完成' }}</span>
    <span aria-hidden="true" class="action-width"><CircleAlert />{{ failure || '重试' }}</span>
    <span aria-hidden="true" class="action-width"><LoaderCircle />处理中</span
    ><span :key="phase" aria-live="polite">
      <template v-if="phase === 'idle'"><slot />{{ label }}</template>
      <template v-else-if="phase === 'loading'"><LoaderCircle class="spinning" />处理中</template>
      <template v-else-if="phase === 'done'"><Check />{{ success || '已完成' }}</template>
      <template v-else><CircleAlert />{{ failure || '重试' }}</template>
    </span>
  </button>
</template>
