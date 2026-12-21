<script setup lang="ts">
import { ref, watch } from 'vue'
import { scaled } from '../proposals/plan'

const props = defineProps<{ digits: 2 | 3 }>()
const value = defineModel<number>({ required: true })
const format = () => (value.value ? String(value.value / 10 ** props.digits) : '')
const element = ref<HTMLInputElement>()
const raw = ref(format())
const parse = () => scaled(raw.value.trim(), props.digits)
// Preserve intermediate input such as "8." and "8.0" as the budget updates.
watch(value, (next) => {
  if (next !== parse()) {
    raw.value = format()
    element.value?.setCustomValidity('')
  }
})
function update(event: Event) {
  const input = event.target as HTMLInputElement
  raw.value = input.value
  const amount = parse()
  input.setCustomValidity(
    raw.value.trim() && !amount ? '请输入有效正数，最多保留 ' + props.digits + ' 位小数' : '',
  )
  value.value = amount
}
</script>
<template>
  <input ref="element" inputmode="decimal" :value="raw" @input="update" placeholder="待核实" />
</template>
