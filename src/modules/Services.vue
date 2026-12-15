<script setup lang="ts">
import { computed,onBeforeUnmount,ref,watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { ArrowLeft, ChevronLeft,ChevronRight, File, Folder, Link2, Plus, RefreshCw, Search, Settings2 } from 'lucide-vue-next'
import { useWorkspace } from '../store'
import { serviceLabels,type Connection,type ServiceKind } from '../types'
import Dialog from '../ui/Dialog.vue'
import Empty from '../ui/Empty.vue'
import Pager from '../ui/Pager.vue'

interface GitItem {
  id?:number;sha?:string; name?:string; full_name?:string; description?:string; title?:string
  tag_name?:string;state?:string;status?:string;conclusion?:string;updated_at?:string;created_at?:string
  private?:boolean;pull_request?:unknown; commit?:{message?:string;author?:{date?:string;name?:string}}
}
interface NasFile {name:string;path:string;folder:boolean;size:number|null;modified:string|null}
interface NasListing {path:string;root:string;used:number|null;available:number|null;files:NasFile[]}
const props=defineProps<{kind:ServiceKind}>()
const store=useWorkspace()
const titles={github:'GitHub 开发中心',ai:'AI 大模型中心',nas:'NAS 管理中心'}
const descriptions={github:'浏览授权仓库、分支、变更与交付记录。',ai:'配置供应商并读取实时模型目录和连接延迟。',nas:'配置存储设备，浏览 WebDAV 目录和设备返回的容量。'}
const tabs={repos:'仓库',commits:'Commits',branches:'分支',issues:'Issues',pulls:'Pull Requests',actions:'Actions',releases:'Releases'}
type GitTab=keyof typeof tabs
const list=computed(()=>store.connections.filter(c=>c.kind===props.kind))
const id=ref(''),draft=ref<Connection>(),secret=ref(''),clearSecret=ref(false)
const saving=ref(false),formError=ref(''),error=ref(''),operation=ref(''),latency=ref<number>()
const git=ref<GitItem[]>([]), gitView=ref<GitTab>('repos'),gitPage=ref(1), gitMore=ref(false), repo=ref('')
const models=ref<string[]>([]), modelPage=ref(1)
const nas=ref<NasListing>(), filePage=ref(1)
const search=ref('')
const selected=computed(()=>list.value.find(c=>c.id===id.value))
const filteredModels=computed(()=>models.value.filter(m=>m.toLowerCase().includes(search.value.trim().toLowerCase())))
const name=(f:NasFile)=>{try{return decodeURIComponent(f.name)}catch{return f.name}}
const filteredFiles=computed(()=>[...(nas.value?.files??[])].filter(f=>name(f).toLowerCase().includes(search.value.trim().toLowerCase()))
  .sort((a,b)=>Number(b.folder)-Number(a.folder)||name(a).localeCompare(name(b))))
const filteredGit=computed(()=>git.value.filter(g=>(gitTitle(g)+' '+gitDetail(g)).toLowerCase().includes(search.value.trim().toLowerCase())))
watch(search,()=>{modelPage.value=1;filePage.value=1})
watch(list,value=>{if(!value.some(c=>c.id===id.value))id.value=value[0]?.id??''},{immediate:true})
watch(id,reset)
function reset(){
  void cancel()
  error.value='';latency.value=undefined;git.value=[];gitView.value='repos';repo.value=''
  models.value=[];nas.value=undefined;modelPage.value=1;filePage.value=1;search.value=''
}
watch(()=>store.settings.demo,reset)
onBeforeUnmount(()=>{void cancel()})
function configure(current?:Connection){
  if(store.settings.demo){store.message('退出演示后即可配置真实服务');return}
  formError.value='';secret.value='';clearSecret.value=false
  draft.value=current?{...current}:{id:crypto.randomUUID(),kind:props.kind,name:props.kind==='github'?'GitHub':'',url:'',user:'',model:'',protocol:'webdav',projectId:''}
}
async function save(){
  if(!draft.value||saving.value)return
  saving.value=true;formError.value=''
  try{
    await store.saveConnection({...draft.value,name:draft.value.name.trim()},secret.value,clearSecret.value)
    id.value=draft.value.id
    reset()
    close()
    store.message('连接配置已保存')
  }catch(e){formError.value=String(e)}finally{saving.value=false}
}
function close(){draft.value=undefined;secret.value='';clearSecret.value=false}
async function cancel(){
  const current=operation.value
  if(!current)return
  operation.value=''
  await invoke('cancel_service',{id:current}).catch(()=>undefined)
}
async function run(action:string,target?:string,page=1){
  if(!selected.value||operation.value||store.settings.demo)return
  const current=crypto.randomUUID()
  operation.value=current;error.value=''
  try{
    const result=await invoke<{data:unknown;latency:number}>('query_service',{
      request:{id:current,connectionId:selected.value.id,action,target,page},
    })
    if(operation.value!==current)return
    latency.value=result.latency
    if(props.kind==='github'){
      const rows=action==='actions'?(result.data as {workflow_runs?:GitItem[]}).workflow_runs:result.data
      const items=Array.isArray(rows)?rows as GitItem[]:[]
      gitView.value=action as GitTab;gitPage.value=page
      gitMore.value=items.length>=30
      git.value=action==='issues'?items.filter(row=>!row.pull_request):items
    }else if(props.kind==='ai'){
      models.value=Array.isArray(result.data)?result.data as string[]:[]
      modelPage.value=1
    }else{
      nas.value=result.data as NasListing;filePage.value=1
    }
    store.serviceState[props.kind]={ok:true,latency:result.latency,summary:props.kind==='nas'
      ?nas.value?.used!=null&&nas.value.available!=null?size(nas.value.used)+' / '+size(nas.value.used+nas.value.available)+' 已使用':'目录已读取 · 容量不可用'
      :props.kind==='ai'?models.value.length+' 个模型 · '+result.latency+' ms'
      :'读取成功 · '+result.latency+' ms'}
  }catch(e){
    if(operation.value===current){
      error.value=String(e)
      store.serviceState[props.kind]={ok:false,summary:'无法读取服务'}
    }
  }finally{if(operation.value===current)operation.value=''}
}
function refresh(){
  if(props.kind==='github')void run(gitView.value,gitView.value==='repos'?undefined:repo.value,gitPage.value)
  if(props.kind==='ai')void run('models')
  if(props.kind==='nas')void run('list',nas.value?.path)
}
function openRepo(item:GitItem){
  if(item.full_name){repo.value=item.full_name;search.value='';void run('commits',repo.value)}
}
function openTab(tab:GitTab){
  search.value=''
  void run(tab,tab==='repos'?undefined:repo.value)
}
function gitTitle(row:GitItem){return row.full_name||row.title||row.name||row.tag_name||row.commit?.message?.split('\n')[0]||row.sha?.slice(0,8)||'记录'}
function gitDetail(row:GitItem){return row.description||row.commit?.author?.name||row.conclusion||row.status||row.state||(row.private?'私有仓库':'')}
const commitDays=computed(()=>{
  const counts=new Map<string,number>()
  for(const item of git.value){const day=item.commit?.author?.date?.slice(0,10);if(day)counts.set(day,(counts.get(day)??0)+1)}
  return Array.from({length:70},(_,i)=>{
    const day=new Date()
    day.setUTCDate(day.getUTCDate()-69+i)
    const label=day.toISOString().slice(0,10)
    return {label,count:counts.get(label)??0}
  })
})
function size(bytes:number){
  const units=['B','KB','MB','GB','TB']
  let i=0
  while(bytes>=1024 && i<units.length-1){bytes/=1024;i++}
  return bytes.toLocaleString('zh-CN',{maximumFractionDigits:i?1:0})+' '+units[i]
}
function parent(){
  if(!nas.value||nas.value.path===nas.value.root)return
  const path=nas.value.path.replace(/\/$/,'').split('/').slice(0,-1).join('/')+'/'
  return run('list',path)
}
async function setModel(model:string){
  if(!selected.value||saving.value)return
  saving.value=true
  try{await store.saveConnection({...selected.value,model},'');store.serviceState.ai={ok:true,summary:models.value.length+' 个模型已读取',latency:latency.value};store.message('已选用 '+model)}
  catch(e){error.value=String(e)}finally{saving.value=false}
}
const demoRows={
  github:[['studio-os','Foundation 桌面应用','示例仓库'],['atlas-ui','跨项目设计组件','示例仓库'],['studio-docs','工作室文档索引','示例仓库']],
  ai:[['工作室推理服务','模拟延迟 286 ms','示例供应商'],['本地模型服务','尚未配置连接','示例供应商']],
  nas:[['研发资产卷','1.8 TB / 4 TB','示例设备'],['构建归档卷','720 GB / 2 TB','示例设备']],
}
</script>
<template>
 <div class="page">
  <header class="page-header"><div><h1>{{titles[kind]}}</h1><p>{{descriptions[kind]}}</p></div><button class="button primary" @click="configure()"><Plus/>添加{{kind==='nas'?'设备':'连接'}}</button></header>
  <section class="panel" v-if="store.settings.demo"><div class="panel-head"><h2>示例服务</h2><span class="tag accent">演示模式</span></div>
   <div class="table-wrap"><table><thead><tr><th>名称</th><th>信息</th><th>来源</th></tr></thead><tbody><tr v-for="row in demoRows[kind]" :key="row[0]"><td><b>{{row[0]}}</b></td><td>{{row[1]}}</td><td>{{row[2]}}</td></tr></tbody></table></div>
  </section>
  <template v-else>
   <section class="panel">
    <div class="panel-head wrap"><h2>连接配置</h2><div v-if="selected" class="row wrap">
     <select v-model="id" aria-label="当前连接"><option v-for="c in list" :key="c.id" :value="c.id">{{c.name}}</option></select>
     <button class="button" :disabled="saving||!!operation" @click="configure(selected)"><Settings2/>编辑</button><button v-if="operation" class="button" @click="cancel">取消请求</button><button v-else class="button primary" @click="refresh"><RefreshCw/>{{latency===undefined?'测试与加载':'刷新'}}</button>
    </div></div>
    <Empty v-if="!selected" title="尚未配置连接" :detail="'添加'+serviceLabels[kind]+'连接以读取服务数据。'"/>
    <div v-else class="panel-body">
      <div class="row wrap"><Link2 :size="16" class="muted"/><b>{{selected.name}}</b><span class="tag">{{selected.kind==='github'?'GitHub REST API':selected.kind==='ai'?'OpenAI 兼容 API':selected.protocol.toUpperCase()}}</span><span class="tag" :class="{good:latency!==undefined&&!error}">{{operation?'正在请求…':error?'连接异常':latency!==undefined?'响应 '+latency+' ms':'待验证'}}</span><small v-if="selected.projectId">{{store.projectName(selected.projectId)}}</small></div>
      <p v-if="error" class="error" role="alert" style="margin-top:8px">{{error}}</p>
    </div>
   </section>
   <template v-if="kind==='github'&&selected">
    <section class="panel">
     <div class="panel-head wrap"><div><h2>{{tabs[gitView]}}</h2><small v-if="repo&&gitView!=='repos'">{{repo}}</small></div><div class="row"><input v-model="search" aria-label="筛选 GitHub 结果" placeholder="筛选当前页"/></div></div>
     <div class="panel-body row wrap"><button v-for="(label,tab) in tabs" :key="tab" class="button" :class="{primary:gitView===tab}" :aria-pressed="gitView===tab" :disabled="!!operation||(tab!=='repos'&&!repo)" @click="openTab(tab)">{{label}}</button></div>
     <div v-if="filteredGit.length" class="table-wrap"><table><thead><tr><th>名称</th><th>说明 / 状态</th><th>更新时间</th></tr></thead><tbody>
      <tr v-for="(item,i) in filteredGit" :key="item.id??item.sha??i"><td><button v-if="item.full_name" class="record-action" :disabled="!!operation" @click="openRepo(item)">{{gitTitle(item)}}</button><b v-else>{{gitTitle(item)}}</b></td><td>{{gitDetail(item)||'—'}}</td><td>{{(item.updated_at||item.created_at||item.commit?.author?.date||'').slice(0,10)||'—'}}</td></tr>
     </tbody></table></div>
     <Empty v-else title="暂无可显示的记录" detail="加载仓库后，选择仓库查看详情。"/>
     <div class="pager"><span>GitHub 第 {{gitPage}} 页</span><span class="row"><button class="icon-button" aria-label="上一页" :disabled="gitPage<=1||!!operation" @click="run(gitView,gitView==='repos'?undefined:repo,gitPage-1)"><ChevronLeft/></button><button class="icon-button" aria-label="下一页" :disabled="!gitMore||!!operation" @click="run(gitView,gitView==='repos'?undefined:repo,gitPage+1)"><ChevronRight/></button></span></div>
    </section>
    <section v-if="gitView==='commits'" class="panel"><div class="panel-head"><div><h2>提交活跃度</h2><small>最近 70 天 · 仅统计当前页的仓库提交</small></div></div>
    <div class="heatmap" role="img" :aria-label="commitDays.map(d=>d.label+' '+d.count+' 次').join('；')"><span v-for="d in commitDays" :key="d.label" :data-active="d.count>0" :title="d.label+' · '+d.count+' 次'"/></div></section>
   </template>
   <template v-if="kind==='ai'&&selected">
    <section class="service-meta">
     <div class="panel"><small>当前模型</small><b class="ellip">{{selected.model||'未选择'}}</b></div><div class="panel"><small>Token 与费用</small><b>不可用</b></div><div class="panel"><small>余额与额度</small><b>不可用</b></div>
    </section>
    <section class="panel"><div class="panel-head wrap"><h2>供应商模型目录</h2><input v-model="search" aria-label="搜索模型" placeholder="搜索模型 ID"/></div>
     <div v-for="model in filteredModels.slice((modelPage-1)*15,modelPage*15)" :key="model" class="list-row"><code class="ellip">{{model}}</code><button class="button" :disabled="saving||selected.model===model" @click="setModel(model)">{{selected.model===model?'当前模型':'选用模型'}}</button></div>
     <Empty v-if="!filteredModels.length" title="暂无模型" detail="模型目录来自供应商的 /models 端点。"/>
     <Pager :page="modelPage" :size="15" :total="filteredModels.length" @update="modelPage=$event"/>
    </section>
   </template>
   <template v-if="kind==='nas'&&selected">
    <section class="service-meta"><div class="panel"><small>已用容量</small><b>{{nas?.used!=null?size(nas.used):'不可用'}}</b></div><div class="panel"><small>可用容量</small><b>{{nas?.available!=null?size(nas.available):'不可用'}}</b></div><div class="panel"><small>设备健康 / 吞吐量</small><b>不可用</b></div></section>
    <section class="panel"><div class="panel-head wrap"><div class="row"><button class="icon-button" aria-label="上一级目录" :disabled="!nas||nas.path===nas.root||!!operation" @click="parent"><ArrowLeft/></button><h2>文件目录</h2><small class="ellip">{{nas?.path}}</small></div><div class="row"><Search :size="15"/><input v-model="search" aria-label="搜索当前目录" placeholder="搜索当前目录"/></div></div>
     <div v-if="filteredFiles.length" class="table-wrap"><table><thead><tr><th>文件 / 目录</th><th>大小</th><th>修改时间</th></tr></thead><tbody>
      <tr v-for="item in filteredFiles.slice((filePage-1)*18,filePage*18)" :key="item.path"><td><span class="row"><Folder v-if="item.folder" :size="16"/><File v-else :size="16"/><button v-if="item.folder" class="record-action" :disabled="!!operation" @click="search='';run('list',item.path)">{{name(item)}}</button><span v-else>{{name(item)}}</span></span></td><td>{{item.size!=null&&!item.folder?size(item.size):'—'}}</td><td>{{item.modified||'—'}}</td></tr>
     </tbody></table></div>
     <Empty v-else title="没有可显示的文件" detail="加载 WebDAV 目录，或修改筛选条件。"/>
     <Pager :page="filePage" :size="18" :total="filteredFiles.length" @update="filePage=$event"/>
    </section>
   </template>
  </template>
  <Dialog v-if="draft" title="连接配置" :busy="saving" @close="close">
   <form @submit.prevent="save">
    <fieldset class="dialog-body form-grid" :disabled="saving">
     <label class="field wide">显示名称<input v-model="draft.name" maxlength="100" autofocus required/></label>
     <label v-if="kind==='nas'" class="field">协议<select v-model="draft.protocol"><option value="webdav">WebDAV</option><option value="smb">SMB · 规划</option><option value="sftp">SFTP · 规划</option><option value="vendor">厂商 API · 规划</option></select></label>
     <label v-if="kind==='nas'" class="field">用户名<input v-model="draft.user" autocomplete="off"/></label>
     <label v-if="kind!=='github'" class="field wide">{{kind==='ai'?'Base URL':'服务根地址'}}<input v-model.trim="draft.url" :required="kind==='ai'||draft.protocol==='webdav'" :placeholder="kind==='ai'?'https://provider.example/v1':'https://nas.example/dav/'"/></label>
     <label class="field wide">{{kind==='github'?'GitHub Token':kind==='ai'?'API Key':'设备密码'}}<input v-model="secret" type="password" autocomplete="new-password" placeholder="留空保留现有凭据" :disabled="clearSecret"/><small>凭据保存在 Windows 凭据管理器。</small></label>
     <label class="row wide"><input v-model="clearSecret" type="checkbox" @change="secret=''"/>清除已有凭据</label>
     <label v-if="kind==='ai'" class="field wide">模型 ID<input v-model.trim="draft.model" maxlength="250" placeholder="可从真实模型目录选择"/></label>
     <label class="field wide">关联项目<select v-model="draft.projectId"><option value="">无</option><option v-for="p in store.projects" :key="p.id" :value="p.id">{{p.name}}</option></select></label>
    </fieldset>
    <div v-if="formError" class="dialog-body"><div role="alert" class="error">{{formError}}</div></div>
    <footer class="dialog-actions"><button class="button" type="button" :disabled="saving" @click="close">取消</button><button class="button primary" :disabled="saving">保存连接</button></footer>
   </form>
  </Dialog>
 </div>
</template>
