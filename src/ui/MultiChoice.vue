<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ChevronDown, Search } from 'lucide-vue-next'
import Checkbox from './Checkbox.vue'
import { choices, toggleChoice } from './multiChoice'

const props = defineProps<{
  modelValue: string
  options: string[]
  label: string
  placeholder: string
  limit: number
  disabled: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const id = useId()
const control = ref<HTMLElement>()
const menu = ref<HTMLElement>()
const search = ref<HTMLInputElement>()
const expanded = ref(false)
const query = ref('')
const selected = computed(() => choices([props.modelValue]))
const filtered = computed(() => {
  const term = query.value.trim().toLowerCase()
  return choices([...props.options, ...selected.value]).filter((v) => v.toLowerCase().includes(term))
})
function full(value: string) {
  return !selected.value.includes(value) && [...selected.value, value].join('、').length > props.limit
}
function change(value: string) {
  emit('update:modelValue', toggleChoice(props.modelValue, value, props.limit))
}
function close() {
  menu.value?.hidePopover()
}
function dismiss() {
  close()
  control.value?.querySelector('input')?.focus({ preventScroll: true })
}
function place() {
  const popup = menu.value
  if (!control.value || !popup) return
  const rect = control.value.getBoundingClientRect()
  const below = innerHeight - rect.bottom - 12
  const above = rect.top - 12
  const up = below < 260 && above > below
  const width = Math.min(Math.max(248, rect.width), innerWidth - 16)
  Object.assign(popup.style, {
    width: width + 'px',
    left: Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + 'px',
    maxHeight: (up ? above : below) + 'px',
    top: up ? 'auto' : rect.bottom + 4 + 'px',
    bottom: up ? innerHeight - rect.top + 4 + 'px' : 'auto',
  })
}
function outsideScroll(e: Event) {
  if (!menu.value?.contains(e.target as Node)) close()
}
function toggle(e: Event) {
  expanded.value = (e as ToggleEvent).newState === 'open'
  query.value = ''
  if (expanded.value) {
    place()
    window.addEventListener('resize', close)
    document.addEventListener('scroll', outsideScroll, true)
  } else detach()
}
function detach() {
  window.removeEventListener('resize', close)
  document.removeEventListener('scroll', outsideScroll, true)
}
function show(focusSearch: boolean) {
  if (props.disabled || !props.options.length || !menu.value) return
  if (!expanded.value) menu.value.showPopover()
  if (focusSearch) search.value?.focus({ preventScroll: true })
}
function move(step: number) {
  const inputs = [...menu.value!.querySelectorAll<HTMLInputElement>('input:enabled')]
  const i = inputs.indexOf(document.activeElement as HTMLInputElement)
  inputs[(i + step + inputs.length) % inputs.length]?.focus()
}
function leave(event: FocusEvent) {
  if (event.relatedTarget && !control.value?.contains(event.relatedTarget as Node)) close()
}
watch(
  () => props.disabled,
  (locked) => {
    if (locked) close()
  },
)
onBeforeUnmount(detach)
</script>

<template>
  <div ref="control" class="choice" @focusout="leave">
    <label class="field">
      {{ label }}
      <input
        :value="modelValue"
        :maxlength="limit"
        :placeholder="placeholder"
        :title="modelValue"
        :disabled="disabled"
        :class="{ selectable: options.length && !disabled }"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
        @click="show(false)"
        @keydown.down.prevent="show(true)"
        @keydown.esc="close"
      />
    </label>
    <button
      v-if="options.length && !disabled"
      type="button"
      class="icon-button disclosure"
      :aria-label="'多选' + label"
      :aria-expanded="expanded"
      :aria-controls="id"
      :popovertarget="id"
      @click.prevent="expanded ? close() : show(true)"
    >
      <ChevronDown />
    </button>
    <div
      ref="menu"
      :id="id"
      popover="auto"
      class="command-menu choices"
      role="group"
      :aria-label="label + '多选'"
      @beforetoggle="toggle"
      @keydown.down.prevent="move(1)"
      @keydown.up.prevent="move(-1)"
      @keydown.esc.stop.prevent="dismiss"
    >
      <div class="filter-field">
        <Search :size="15" />
        <input ref="search" v-model="query" :aria-label="'搜索' + label" :placeholder="'搜索' + label" />
      </div>
      <div v-if="expanded" class="options">
        <Checkbox
          v-for="value in filtered"
          :key="value"
          class="option"
          :label="value"
          :checked="selected.includes(value)"
          :disabled="full(value)"
          @change="change(value)"
        >{{ value }}</Checkbox>
        <small v-if="!filtered.length">没有匹配项，可在原输入框手动填写</small>
      </div>
      <small aria-live="polite">
        已选 {{ selected.length }} 项 · {{ filtered.some(full) ? '最多 ' + limit + ' 个字符' : '可多选' }}
      </small>
    </div>
  </div>
</template>

<style scoped>
.choice {
  min-width: 0;
  position: relative;
}
.choice input.selectable {
  padding-right: 34px;
  text-overflow: ellipsis;
}
.disclosure {
  position: absolute;
  right: 1px;
  bottom: 1px;
}
.disclosure[aria-expanded='true'] {
  color: var(--accent-text);
}
.disclosure svg {
  transition: transform var(--normal) var(--ease);
}
.disclosure[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.choices {
  position: fixed;
  inset: auto;
  font-size: 0.88rem;
}
.choices:popover-open {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.filter-field {
  position: relative;
}
.filter-field svg {
  position: absolute;
  top: 10px;
  left: 9px;
  color: var(--muted);
}
.filter-field input {
  padding-left: 31px;
  width: 100%;
}
.options {
  display: grid;
  gap: 2px;
  overflow-y: auto;
  overscroll-behavior: contain;
  max-height: 200px;
}
.option.material-checkbox {
  inline-size: 100%;
  block-size: auto;
  min-height: 34px;
  padding: 6px 9px;
  grid-template-columns: 16px minmax(0, 1fr);
  gap: 9px;
  justify-items: start;
  overflow-wrap: anywhere;
  border-radius: 6px;
  transition: background var(--fast) var(--ease);
}
.option:hover,
.option:focus-within {
  background: var(--hover);
}
.option:has(:checked) {
  color: var(--accent-text);
  background: var(--accent-soft);
}
.option:has(:disabled) {
  opacity: 0.55;
}
.choices small {
  display: block;
  padding: 4px 9px;
  color: var(--muted);
}
</style>
