<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isTauri } from '@tauri-apps/api/core'
import { Archive, Bell, Boxes, ClipboardCheck, CheckSquare, ChevronRight, Command, Cpu, FolderKanban, GitBranch, HardDrive, LayoutDashboard, Maximize, Minimize, Moon, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings2, Sparkles, Sun, Zap } from 'lucide-vue-next'
import Dialog from './ui/Dialog.vue'
import { useWorkspace } from './store'

const store=useWorkspace(), route=useRoute(), router=useRouter()
const sidebar=ref(true), searchOpen=ref(false), noticeOpen=ref(false), query=ref('')
const media=matchMedia('(prefers-color-scheme: dark)')
const dark=ref(media.matches)
const theme=computed(()=>store.settings.theme==='system' ? dark.value?'dark':'light' : store.settings.theme)
const sections = [
  {title:'工作空间',items:[
    {name:'overview',title:'综合工作台',icon:LayoutDashboard},
    {name:'projects',title:'项目中心',icon:FolderKanban},
    {name:'tasks',title:'待办事项',icon:CheckSquare},
    {name:'assets',title:'数字资产库',icon:Archive},
    {name:'proposals',title:'协同提案与审批',icon:ClipboardCheck},
  ]},
  {title:'服务与研发',items:[
    {name:'github',title:'GitHub 开发中心',icon:GitBranch},
    {name:'ai',title:'AI 大模型中心',icon:Sparkles},
    {name:'nas',title:'NAS 管理中心',icon:HardDrive},
    {name:'automation',title:'自动化中心',icon:Zap},
    {name:'hardware',title:'硬件实验室',icon:Cpu},
  ]},
]
const pages=[...sections.flatMap(section=>section.items),{name:'settings',title:'系统设置',icon:Settings2}]
const current=computed(()=>route.name==='approvals'?{title:'老师审批'}:pages.find(p=>p.name===route.name))
const matches=computed(()=>{
  const word=query.value.trim().toLowerCase()
  const items=[
    ...pages.map(p=>({title:p.title,type:'模块',name:p.name,id:''})),
    ...store.projects.map(p=>({title:p.name,type:'项目',name:'projects',id:p.id})),
    ...store.tasks.map(t=>({title:t.name,type:'任务',name:'tasks',id:t.id})),
    ...store.assets.map(a=>({title:a.name,type:'资产',name:'assets',id:a.id})),
  ]
  return items.filter(i=>i.title.toLowerCase().includes(word)).slice(0,10)
})
watch(theme,value=>document.documentElement.dataset.theme=value,{immediate:true})
watch(()=>store.settings.motion,value=>document.documentElement.dataset.motion=String(value),{immediate:true})
function syncTheme(){ dark.value=media.matches }
function showSearch(){ query.value='';searchOpen.value=true }
async function settings(patch: Parameters<typeof store.changeSettings>[0]) {
  try { await store.changeSettings(patch) } catch(error) { store.message(String(error)) }
}
async function choose(item:typeof matches.value[number]){
  searchOpen.value=false
  await router.push({name:item.name,query:item.id?{open:item.id}:undefined})
}
async function fullscreen(next:boolean) {
  try{
    if(next) await router.push({name:'overview'})
    if(isTauri()) await getCurrentWindow().setFullscreen(next)
    store.board=next
  }catch(error){store.message(String(error))}
}
function shortcuts(event:KeyboardEvent){
  if((event.ctrlKey||event.metaKey) && event.key.toLowerCase()==='k'){event.preventDefault();if(!noticeOpen.value && !document.querySelector('dialog[open]')) showSearch()}
  if(event.key==='Escape' && store.board && !document.querySelector('dialog[open]')) void fullscreen(false)
}
async function addTask(){
  if(store.settings.demo){store.message('退出演示后即可新建任务');return}
  await router.push({name:'tasks'})
  await nextTick()
  store.create='task'
}
onMounted(()=>{ void store.load(); media.addEventListener('change',syncTheme); window.addEventListener('keydown',shortcuts) })
onBeforeUnmount(()=>{ media.removeEventListener('change',syncTheme);window.removeEventListener('keydown',shortcuts) })
</script>
<template>
  <div class="shell" :class="{ 'collapsed':!sidebar,'board':store.board }">
    <aside v-if="!store.board" class="sidebar" aria-label="主导航">
      <RouterLink class="brand" :to="{name:'overview'}" aria-label="Studio OS 首页">
        <span class="brand-mark"><Boxes :size="21" :stroke-width="1.8" /></span><span class="brand-name"><b>{{ store.settings.studio }}</b><small>研发工作空间</small></span>
      </RouterLink>
      <div class="side-content">
        <button class="button side-create" @click="addTask" title="新建任务" aria-label="新建任务"><Plus /><span>新建任务</span></button>
        <nav v-for="section in sections" :key="section.title" class="nav-section" :aria-label="section.title">
          <div class="nav-label">{{ section.title }}</div>
          <RouterLink v-for="item in section.items" :key="item.name" :to="{name:item.name}" class="nav-link" :class="{'router-link-exact-active':item.name==='proposals'&&route.name==='approvals'}" :title="item.title" :aria-label="item.title">
            <component :is="item.icon" /><span>{{ item.title }}</span><span v-if="item.name==='hardware'" class="nav-note">规划</span>
          </RouterLink>
        </nav>
      </div>
      <div class="side-bottom">
        <RouterLink :to="{name:'settings'}" class="nav-link" title="系统设置" aria-label="系统设置"><Settings2 /><span>系统设置</span></RouterLink>
        <div class="workspace-identity"><span class="avatar">S</span><span><b>本地工作区</b><small>Studio OS v0.2.0</small></span></div>
      </div>
    </aside>
    <div class="workspace">
      <header class="toolbar">
        <button v-if="!store.board" class="icon-button" :title="sidebar?'折叠侧栏':'展开侧栏'" :aria-label="sidebar?'折叠侧栏':'展开侧栏'" @click="sidebar=!sidebar"><PanelLeftClose v-if="sidebar"/><PanelLeftOpen v-else /></button>
        <nav class="crumb" aria-label="面包屑"><RouterLink :to="{name:'overview'}">工作空间</RouterLink><ChevronRight /><strong>{{ current?.title }}</strong></nav>
        <div class="toolbar-actions">
          <button class="search-trigger" @click="showSearch"><Search/><span>搜索项目、任务、资产</span><kbd>Ctrl K</kbd></button>
          <button class="icon-button" title="切换主题" aria-label="切换主题" @click="settings({theme:theme==='dark'?'light':'dark'})"><Sun v-if="theme==='dark'"/><Moon v-else /></button>
          <button class="icon-button" title="通知" aria-label="通知" @click="noticeOpen=true"><Bell /></button>
          <button v-if="store.board" class="button" @click="fullscreen(false)"><Minimize/>退出看板</button>
        </div>
      </header>
      <div v-if="store.settings.demo" class="demo-banner"><span><i></i><b>演示模式</b> · 示例档案与服务指标</span><button class="text-button" @click="settings({demo:false})">返回本地工作区 <ChevronRight /></button></div>
      <main v-if="store.ready" id="main" class="main" tabindex="-1">
        <div v-if="store.startupError" role="alert" class="panel callout"><b>无法打开工作区</b><span>{{ store.startupError }}</span><button class="button" @click="store.load">重试</button></div>
        <RouterView v-else v-slot="{Component}"><Transition name="page" mode="out-in"><component :is="Component" :key="String(route.name)" @fullscreen="fullscreen(true)" /></Transition></RouterView>
      </main>
      <div v-else class="main" role="status">正在打开工作区…</div>
    </div>
    <Dialog v-if="searchOpen" title="全局搜索" @close="searchOpen=false">
      <div class="dialog-body search-dialog"><label class="search-input"><Search /><input v-model="query" autofocus aria-label="搜索工作区" placeholder="输入模块、项目、待办或资产名称" @keydown.enter="matches[0] && choose(matches[0])"></label>
        <button v-for="item in matches" :key="item.name+item.id" class="search-result" @click="choose(item)"><Command /><span>{{ item.title }}</span><small>{{ item.type }}</small><ChevronRight /></button>
        <p v-if="!matches.length" class="muted">没有找到匹配的记录。</p>
      </div>
    </Dialog>
    <Dialog v-if="noticeOpen" title="系统通知" @close="noticeOpen=false">
      <div class="dialog-body"><p v-if="!store.notices.length" class="muted">暂无未读通知。</p><div v-for="notice in store.notices" :key="notice.id" class="list-row"><span>{{ notice.name }}</span><small>{{ notice.date }}</small></div></div>
      <footer class="dialog-actions"><button class="button" @click="noticeOpen=false">关闭</button></footer>
    </Dialog>
    <Transition name="page"><div v-if="store.toast" class="toast" role="status">{{ store.toast }}</div></Transition>
  </div>
</template>
