<script setup lang="ts">
import { computed,ref,watch } from 'vue'
import { useRoute,useRouter } from 'vue-router'
import { Archive,LayoutGrid,List,Plus,Search } from 'lucide-vue-next'
import { useWorkspace } from '../store'
import { assetCategories,type Asset } from '../types'
import Dialog from '../ui/Dialog.vue'
import Empty from '../ui/Empty.vue'
import Pager from '../ui/Pager.vue'
const store=useWorkspace(),route=useRoute(),router=useRouter()
const query=ref(''),category=ref(''),view=ref<'cards'|'list'>('cards'),page=ref(1),size=15
const asset=ref<Asset>(),busy=ref(false),error=ref(''),confirmDelete=ref(false)
const list=computed(()=>store.assets.filter(a=>(!category.value||a.category===category.value)&&
  [a.name,a.description,a.tags,a.location].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
const shown=computed(()=>list.value.slice((page.value-1)*size,page.value*size))
watch([query,category],()=>page.value=1)
watch(list,value=>page.value=Math.min(page.value,Math.max(1,Math.ceil(value.length/size))))
watch(()=>route.query.open,id=>{const current=store.assets.find(a=>a.id===id);if(current) open(current)},{immediate:true})
function open(current?:Asset){
  if(!current&&store.settings.demo){store.message('退出演示后即可录入资产');return}
  error.value='';confirmDelete.value=false
  asset.value=current?{...current}:{id:crypto.randomUUID(),name:'',category:category.value||assetCategories[0],tags:'',version:'',description:'',location:'',github:'',nas:'',projectId:''}
}
function close(){
  asset.value=undefined;confirmDelete.value=false
  if(route.query.open)void router.replace({query:{}})
}
async function persist(remove=false){
  if(!asset.value||busy.value)return
  if(!remove&&!asset.value.name.trim()){error.value='请输入资产名称';return}
  busy.value=true;error.value=''
  try{
    if(remove)await store.remove('asset',asset.value.id)
    else await store.save('asset',{...asset.value,name:asset.value.name.trim()})
    store.message(remove?'资产档案已删除':'资产档案已保存')
    close()
  }catch(e){error.value=String(e);confirmDelete.value=false}
  finally{busy.value=false}
}
</script>
<template>
 <div class="page">
  <header class="page-header"><div><h1>数字资产库</h1><p>检索代码、组件、素材和文档，追踪版本与存储位置。</p></div><button class="button primary" @click="open()"><Plus/>录入资产</button></header>
  <section class="panel">
    <div class="panel-head wrap"><div class="row wrap"><Search :size="16" class="muted"/><input v-model="query" aria-label="搜索资产" placeholder="搜索名称、标签或位置"/><select v-model="category" aria-label="资产分类"><option value="">所有分类</option><option v-for="c in assetCategories" :key="c">{{c}}</option></select></div>
     <div class="seg" aria-label="资产视图"><button :aria-pressed="view==='cards'" @click="view='cards'"><LayoutGrid :size="14"/>卡片</button><button :aria-pressed="view==='list'" @click="view='list'"><List :size="14"/>列表</button></div>
    </div>
    <Empty v-if="!shown.length" title="没有匹配的资产" detail="录入首个资产，或调整搜索条件。"/>
    <div v-else-if="view==='cards'" class="panel-body cards"><button v-for="a in shown" :key="a.id" class="panel asset-card" @click="open(a)">
     <span class="row"><span class="mini-icon"><Archive/></span><strong class="grow">{{a.name}}</strong></span>
     <span class="row"><span class="tag accent">{{a.category}}</span><small>{{a.version||'无版本'}}</small></span>
     <small class="ellip">{{a.tags||store.projectName(a.projectId)}}</small>
    </button></div>
    <div v-else class="table-wrap"><table><thead><tr><th>名称</th><th>分类</th><th>版本</th><th>标签</th><th>项目</th></tr></thead><tbody>
     <tr v-for="a in shown" :key="a.id"><td><button class="record-action" @click="open(a)">{{a.name}}</button></td><td><span class="tag">{{a.category}}</span></td><td>{{a.version||'—'}}</td><td>{{a.tags||'—'}}</td><td>{{store.projectName(a.projectId)}}</td></tr>
    </tbody></table></div>
    <Pager :page="page" :size="size" :total="list.length" @update="page=$event"/>
  </section>
  <Dialog v-if="asset" :title="confirmDelete?'确认删除资产档案':store.settings.demo?'资产详情':store.assets.some(a=>a.id===asset?.id)?'编辑资产档案':'录入资产'" :busy="busy" @close="close">
   <div v-if="confirmDelete"><div class="dialog-body"><p>删除「{{asset.name}}」的档案？此操作只移除本地索引。</p></div><footer class="dialog-actions"><button class="button" @click="confirmDelete=false">取消</button><button class="button danger" :disabled="busy" @click="persist(true)">删除档案</button></footer></div>
   <form v-else @submit.prevent="persist()">
    <fieldset class="dialog-body form-grid" :disabled="store.settings.demo||busy">
     <label class="field wide">名称<input v-model="asset.name" required maxlength="120" autofocus/></label>
     <label class="field">分类<select v-model="asset.category"><option v-for="c in assetCategories" :key="c">{{c}}</option></select></label>
     <label class="field">版本<input v-model="asset.version" maxlength="80" placeholder="1.0.0"/></label>
     <label class="field">标签<input v-model="asset.tags" maxlength="250" placeholder="多个标签以逗号分隔"/></label>
     <label class="field">关联项目<select v-model="asset.projectId"><option value="">无</option><option v-for="p in store.projects" :key="p.id" :value="p.id">{{p.name}}</option></select></label>
     <label class="field wide">存储位置<input v-model="asset.location" maxlength="500"/></label>
     <label class="field">GitHub 关联<input v-model="asset.github" maxlength="500"/></label>
     <label class="field">NAS 关联<input v-model="asset.nas" maxlength="500"/></label>
     <label class="field wide">描述<textarea v-model="asset.description" rows="3" maxlength="5000"></textarea></label>
    </fieldset>
    <div v-if="error" class="dialog-body"><div class="error" role="alert">{{error}}</div></div>
    <footer class="dialog-actions">
     <button v-if="!store.settings.demo&&store.assets.some(a=>a.id===asset?.id)" class="button danger" type="button" :disabled="busy" @click="confirmDelete=true">删除档案</button><span class="grow"></span>
     <button class="button" type="button" @click="close">{{store.settings.demo?'关闭':'取消'}}</button><button v-if="!store.settings.demo" class="button primary" :disabled="busy">保存档案</button>
    </footer>
   </form>
  </Dialog>
 </div>
</template>
