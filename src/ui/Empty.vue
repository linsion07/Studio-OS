<script setup lang="ts">
import type { Component } from 'vue'
import { Inbox } from 'lucide-vue-next'
defineProps<{ title: string; detail?: string; icon?: Component }>()
</script>
<template>
  <div class="empty">
    <span class="empty-icon"><component :is="icon || Inbox" /></span><strong>{{ title }}</strong
    ><span v-if="detail">{{ detail }}</span
    ><slot />
  </div>
</template>
