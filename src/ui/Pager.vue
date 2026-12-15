<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
defineProps<{ page:number; size:number; total:number }>()
defineEmits<{ update:[page:number] }>()
</script>
<template><div class="pager"><span>共 {{ total }} 条</span><div class="row">
  <button class="icon-button" aria-label="上一页" :disabled="page<=1" @click="$emit('update',page-1)"><ChevronLeft /></button>
  <span>第 {{ page }} / {{ Math.max(1,Math.ceil(total/size)) }} 页</span>
  <button class="icon-button" aria-label="下一页" :disabled="page*size>=total" @click="$emit('update',page+1)"><ChevronRight /></button>
</div></div></template>
