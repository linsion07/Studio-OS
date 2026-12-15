<script setup lang="ts">
import { computed,ref,watch } from 'vue'
import { ArrowRight,Database,KeyRound,Monitor,SlidersHorizontal } from 'lucide-vue-next'
import { useWorkspace } from '../store'
import type { Settings } from '../types'
const store=useWorkspace()
const studio=ref(store.settings.studio),busy=ref(false),error=ref('')
watch(()=>store.settings.studio,value=>studio.value=value)
const themeOptions={light:'浅色',dark:'深色',system:'跟随系统'}
const themes=computed(()=>Object.entries(themeOptions) as [Settings['theme'],string][])
async function apply(patch:Partial<Settings>){
 if(busy.value)return
 busy.value=true;error.value=''
 try{await store.changeSettings(patch);store.message('设置已保存')}
 catch(e){error.value=String(e)}finally{busy.value=false}
}
</script>
<template>
 <div class="page">
  <header class="page-header"><div><h1>系统设置</h1><p>管理工作空间、界面和服务连接。</p></div><span class="tag accent">V0.1.0 Foundation</span></header>
  <p v-if="error" class="error" role="alert">{{error}}</p>
  <section class="panel"><div class="panel-head"><h2 class="row"><Monitor :size="16"/> 外观与动效</h2></div>
   <div class="settings-row"><span class="detail-label"><b>主题</b><small>应用界面和图表同步切换</small></span><div class="seg" aria-label="主题"><button v-for="[key,label] in themes" :key="key" :aria-pressed="store.settings.theme===key" :disabled="busy" @click="apply({theme:key})">{{label}}</button></div></div>
   <label class="settings-row"><span class="detail-label"><b>界面动画</b><small>控制页面、数值与图表过渡，并遵循系统减少动态效果设置</small></span><input :checked="store.settings.motion" :disabled="busy" type="checkbox" @change="apply({motion:($event.target as HTMLInputElement).checked})"/></label>
  </section>
  <section class="panel"><div class="panel-head"><h2 class="row"><SlidersHorizontal :size="16"/> 工作空间</h2></div>
   <form class="settings-row" @submit.prevent="studio.trim()&&apply({studio:studio.trim()})"><label class="detail-label" for="studio-name"><b>工作室名称</b><small>显示在导航栏顶部</small></label><div class="row"><input id="studio-name" v-model="studio" maxlength="60" required/><button class="button" :disabled="busy">保存</button></div></form>
   <label class="settings-row"><span class="detail-label"><b>演示模式</b><small>使用单独的示例数据预览工作台</small></span><input :checked="store.settings.demo" :disabled="busy" type="checkbox" @change="apply({demo:($event.target as HTMLInputElement).checked})"/></label>
   <div class="settings-row"><span class="detail-label"><b>通知</b><small>系统通知中心已预留，自动投递与持久化日志将在后续版本接入。</small></span><span class="tag">基础框架</span></div>
  </section>
  <section class="panel"><div class="panel-head"><h2 class="row"><KeyRound :size="16"/> 连接与凭据</h2></div>
   <RouterLink v-for="item in [{name:'github',label:'GitHub 连接'},{name:'ai',label:'AI 供应商'},{name:'nas',label:'NAS 设备'}]" :key="item.name" :to="{name:item.name}" class="settings-row"><b>{{item.label}}</b><ArrowRight :size="15"/></RouterLink>
   <div class="settings-row"><span class="detail-label"><b>凭据存储</b><small>Windows 凭据管理器 · 应用基于当前 Windows 用户运行</small></span></div>
  </section>
  <section class="panel"><div class="panel-head"><h2 class="row"><Database :size="16"/> 数据与版本</h2></div><div class="settings-row"><span class="detail-label"><b>本地数据</b><small>SQLite 数据保存在 Windows 应用数据目录，独立于安装目录</small></span><span class="tag">SQLite</span></div><div class="settings-row"><b>应用版本</b><span class="tag">0.1.0</span></div></section>
 </div>
</template>
