<script setup lang="ts">
import { nextTick, ref, onBeforeUnmount } from 'vue'
import type { Command } from '../design/navigation'
defineProps<{ items: Command[] }>()
const pop = ref<HTMLElement>()
let origin: HTMLElement | null = null
function close(restore = true) {
  pop.value?.hidePopover()
  if (restore) origin?.focus({ preventScroll: true })
}
function keys(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
    return
  }
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End', 'Tab'].includes(event.key)) return
  if (event.key === 'Tab') {
    close()
    return
  }
  event.preventDefault()
  const buttons = [...pop.value!.querySelectorAll<HTMLButtonElement>('button:enabled')]
  const i = buttons.findIndex((el) => el === document.activeElement)
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? buttons.length - 1
        : i + (event.key === 'ArrowDown' ? 1 : -1)
  buttons[(next + buttons.length) % buttons.length]?.focus()
}
async function show(event: MouseEvent) {
  const el = pop.value
  if (!el) return
  origin = event.currentTarget as HTMLElement
  const rect = origin.getBoundingClientRect()
  el.showPopover()
  await nextTick()
  const x = event.type === 'contextmenu' && event.clientX ? event.clientX : rect.left
  const y = event.type === 'contextmenu' && event.clientY ? event.clientY : rect.bottom + 4
  el.style.left = Math.max(8, Math.min(x, innerWidth - el.offsetWidth - 8)) + 'px'
  el.style.top = Math.max(8, Math.min(y, innerHeight - el.offsetHeight - 8)) + 'px'
  el.querySelector<HTMLButtonElement>('button:enabled')?.focus()
}
onBeforeUnmount(() => close(false))
defineExpose({ show })
function choose(item: Command) {
  close()
  item.run()
}
</script>
<template>
  <div ref="pop" popover="auto" role="menu" aria-label="快捷操作" class="command-menu" @keydown="keys">
    <button
      v-for="item in items"
      :key="item.label"
      role="menuitem"
      type="button"
      :disabled="item.disabled"
      @click="choose(item)"
    >
      <component v-if="item.icon" :is="item.icon" :size="16" />{{ item.label }}
    </button>
  </div>
</template>
