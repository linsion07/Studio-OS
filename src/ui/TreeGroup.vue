<script setup lang="ts">
import { ref } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import type { Command } from '../design/navigation'
defineProps<{ label: string; rows: Command[] }>()
const emit = defineEmits<{ choose: [] }>()
const open = ref(true)
function choose(row: Command) {
  row.run()
  emit('choose')
}
</script>
<template>
  <section class="tree">
    <button class="tree-label" :aria-expanded="open" @click="open = !open">
      <ChevronRight :size="14" />{{ label }}
    </button>
    <div class="branch" :class="{ folded: !open }" :inert="!open">
      <div>
        <div class="tree-rows">
          <i
            class="branch-selection"
            v-if="rows.some((row) => row.active)"
            :style="{ transform: 'translateY(' + rows.findIndex((row) => row.active) * 36 + 'px)' }"
          ></i>
          <button
            v-for="row in rows"
            :key="row.key ?? row.label"
            :disabled="row.disabled"
            class="dir-row"
            :aria-current="row.active ? 'true' : undefined"
            :title="row.label"
            @click="choose(row)"
          >
            <component v-if="row.icon" :is="row.icon" />
            <span class="ellip">{{ row.label }}</span><small v-if="row.count != null">{{ row.count }}</small>
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
