<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'
const props=defineProps<{ title:string; busy?:boolean; wide?:boolean }>()
const emit=defineEmits<{ close:[] }>()
const dialog=ref<HTMLDialogElement>()
let origin: HTMLElement | null
onMounted(() => {
  origin=document.activeElement as HTMLElement
  dialog.value?.showModal()
  dialog.value?.querySelector<HTMLElement>('[autofocus]')?.focus()
})
onBeforeUnmount(() => { dialog.value?.close(); origin?.focus() })
function close() { if (!props.busy) emit('close') }
</script>
<template>
  <Teleport to="body">
    <dialog ref="dialog" class="dialog" :class="{ wide }" aria-labelledby="modal-title" @cancel.prevent="close">
      <header class="dialog-head"><h2 id="modal-title">{{ title }}</h2><button type="button" class="icon-button" aria-label="关闭弹窗" :disabled="busy" @click="close"><X /></button></header>
      <slot />
    </dialog>
  </Teleport>
</template>
