<script setup lang="ts">
import { Inbox } from 'lucide-vue-next'
defineProps<{ title:string; detail?:string }>()
</script>
<template><div class="empty"><span class="empty-icon"><Inbox /></span><strong>{{ title }}</strong><span v-if="detail">{{ detail }}</span><slot /></div></template>
