<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { motionEnabled } from '../design/motion'
import { X } from 'lucide-vue-next'
const props = defineProps<{ title: string; busy?: boolean; wide?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
let origin: HTMLElement | null
onMounted(() => {
  origin = document.activeElement as HTMLElement
  dialog.value?.showModal()
  dialog.value?.querySelector<HTMLElement>('[autofocus]')?.focus()
})
onBeforeUnmount(() => {
  dialog.value?.close()
  origin?.focus()
})
let closing = false
async function close() {
  if (props.busy || closing) return
  closing = true
  const el = dialog.value
  if (el && motionEnabled()) {
    el.inert = true
    const animation = el.animate(
      [
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 0, transform: 'scale(.985)' },
      ],
      { duration: 140, easing: 'ease-out', fill: 'forwards' },
    )
    await animation.finished.catch(() => {})
  }
  if (!el?.isConnected) return
  emit('close')
  await nextTick()
  if (el.isConnected) {
    closing = false
    el.inert = false
    el.getAnimations().forEach((animation) => animation.cancel())
  }
}
</script>
<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="dialog"
      :class="{ wide }"
      aria-labelledby="modal-title"
      @cancel.prevent="close"
    >
      <header class="dialog-head">
        <h2 id="modal-title">{{ title }}</h2>
        <button type="button" class="icon-button" aria-label="关闭弹窗" :disabled="busy" @click="close">
          <X />
        </button>
      </header>
      <slot />
    </dialog>
  </Teleport>
</template>
