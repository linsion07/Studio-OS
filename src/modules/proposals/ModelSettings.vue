<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { ScanLine } from 'lucide-vue-next'
const base = ref(''),
  model = ref(''),
  key = ref(''),
  stored = ref(''),
  error = ref(''),
  busy = ref(false),
  notice = ref('')
async function profile(update?: object) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const c = await invoke<{ base?: string; model?: string; hasKey?: boolean }>('model_profile', {
      update,
    })
    base.value = c.base || ''
    model.value = c.model || ''
    key.value = ''
    stored.value = c.hasKey ? base.value : ''
    if (update) notice.value = c.base ? '配置已保存' : '配置已清除'
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}
onMounted(() => profile())
function remove() {
  if (confirm('清除本机模型配置和凭据？')) profile({ clear: true })
}
</script>
<template>
  <details class="panel">
    <summary class="panel-head" style="cursor: pointer">
      <h2 class="row"><ScanLine :size="17" />Studio AI 与商品识别</h2>
      <span class="tag">{{ model || '未配置' }} · 展开配置</span>
    </summary>
    <form @submit.prevent="profile({ base, model, key })" class="dialog-body form-grid">
      <label class="field wide"
        >OpenAI 兼容 Base URL<input
          v-model.trim="base"
          placeholder="https://…/v1"
          required
          maxlength="500"
      /></label>
      <label class="field"
        >模型 ID<input required v-model.trim="model" placeholder="识别截图需视觉模型"
      /></label>
      <label class="field"
        >API Key<input
          type="password"
          autocomplete="new-password"
          v-model="key"
          :placeholder="
            stored && stored === base ? '已安全保存，留空沿用' : '仅保存在 Windows 凭据管理器'
          "
      /></label>
      <div class="row wide">
        <small class="grow" role="status">{{
          error || notice || '更改地址需重新输入密钥。仅本机服务支持 HTTP。'
        }}</small
        ><button class="button" type="button" @click="remove">清除</button
        ><button class="button primary" :disabled="busy">保存配置</button>
      </div>
    </form>
  </details>
</template>
