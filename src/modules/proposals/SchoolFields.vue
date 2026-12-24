<script setup lang="ts">
import { Plus, Trash2 } from 'lucide-vue-next'
import { emptyCourse } from './school'
import type { Course } from './api'
import type { SchoolFields } from './college'
defineProps<{ form: SchoolFields; presets: Course[] }>()
</script>
<template>
  <label class="field wide">清单标题<input required maxlength="80" v-model="form.heading" /></label>
  <div class="row wide">
    <h2 class="grow">老师与专业模板</h2>
    <button
      class="button"
      type="button"
      :disabled="presets.length >= 60"
      @click="presets.push({ ...emptyCourse })"
    >
      <Plus />添加模板
    </button>
  </div>
  <small class="wide" v-if="!presets.length"
    >保存后，可以为每项物料单独选择模板，也可以应用到整张清单。</small
  >
  <div v-for="(c, i) in presets" :key="i" class="course wide">
    <label class="field"
      >申报老师<input required v-model.trim="c.teacher" maxlength="48" placeholder="老师姓名"
    /></label>
    <label class="field">专业<input v-model="c.major" maxlength="80" placeholder="仅作模板标识" /></label>
    <label class="field">对应课程<input v-model="c.course" maxlength="80" placeholder="课程名称" /></label>
    <label class="field">实验室（房间号）<input v-model="c.lab" maxlength="48" placeholder="房间号" /></label>
    <button type="button" class="icon-button" aria-label="移除模板" @click="presets.splice(i, 1)">
      <Trash2 />
    </button>
  </div>
</template>
<style scoped>
.course {
  display: grid;
  grid-template-columns: 1fr 1.2fr 1.4fr 1fr auto;
  gap: 10px;
  align-items: end;
}
.course .field {
  min-width: 0;
}
@media (max-width: 1150px) {
  .course {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
