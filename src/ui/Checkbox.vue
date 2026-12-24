<script setup lang="ts">
import { Check, Minus } from 'lucide-vue-next'

defineProps<{ label: string; checked: boolean; mixed?: boolean; disabled?: boolean }>()
defineEmits<{ change: [checked: boolean] }>()
</script>

<template>
  <label class="material-checkbox">
    <input
      type="checkbox"
      :aria-label="label"
      :checked="checked"
      :indeterminate.prop="!!mixed"
      :disabled="disabled"
      @change="$emit('change', ($event.target as HTMLInputElement).checked)"
    />
    <span class="material-checkbox-mark" aria-hidden="true">
      <Minus v-if="mixed" :size="12" :stroke-width="2.7" />
      <Check v-else :size="12" :stroke-width="2.7" />
    </span>
    <slot />
  </label>
</template>
