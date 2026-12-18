<script setup lang="ts">
import { Printer, Save } from 'lucide-vue-next'
import Dialog from '../../ui/Dialog.vue'

const props = defineProps<{
  title: string
  pages: string[]
  filename: string
  draft: boolean
  saving: boolean
  error: string
  saved: string
}>()
const emit = defineEmits<{ close: []; save: [] }>()
function print() {
  window.print()
}
</script>

<template>
  <Dialog :title="title" :busy="saving" wide @close="emit('close')">
    <div class="dialog-body pdf-preview-body">
      <div class="row wrap">
        <span class="tag" :class="draft ? 'warn' : 'good'">{{ draft ? '草稿版本' : '正式版本' }}</span>
        <small>共 {{ pages.length }} 页 · A4 · {{ filename }}</small>
      </div>
      <p v-if="draft" class="pdf-draft-note">
        草稿文件带有「草稿」水印与声明，仅供讨论与预审，不作为正式采购依据。
      </p>
      <div class="pdf-pages" aria-label="PDF 页面预览">
        <img v-for="(page, index) in pages" :key="index" :src="page" :alt="'第 ' + (index + 1) + ' 页预览'" />
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="saved" class="small pdf-saved">已保存至 {{ saved }}</p>
      <p class="small">
        保存时会打开系统文件对话框；打印将调用系统打印面板（A4、纵向、默认边距）。
      </p>
    </div>
    <footer class="dialog-actions">
      <button class="button" type="button" :disabled="saving" @click="emit('close')">关闭</button>
      <button class="button" type="button" :disabled="saving || !pages.length" @click="print"><Printer />打印</button>
      <button class="button primary" type="button" :disabled="saving" @click="emit('save')">
        <Save />{{ saving ? '正在保存…' : '保存 PDF' }}
      </button>
    </footer>
  </Dialog>
  <Teleport to="body">
    <div class="print-sheets" aria-hidden="true">
      <img v-for="(page, index) in pages" :key="index" :src="page" :alt="''" />
    </div>
  </Teleport>
</template>
