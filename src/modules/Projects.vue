<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Columns3, FolderKanban, List, Plus, Search } from 'lucide-vue-next'
import Dialog from '../ui/Dialog.vue'
import Empty from '../ui/Empty.vue'
import Pager from '../ui/Pager.vue'
import { useWorkspace } from '../store'
import { priorities, projectLabels,taskLabels,type Project,type Task,type TaskStatus } from '../types'

const store=useWorkspace(), route=useRoute(), router=useRouter()
const isTask=computed(()=>route.name==='tasks')
const query=ref(''), filter=ref(''), status=ref(''), page=ref(1), view=ref<'list'|'board'>('board')
const task=ref<Task>(), project=ref<Project>(), busy=ref(false), error=ref(''), confirmDelete=ref(false)
const dragged=ref(''), dropZone=ref<TaskStatus>()
const statuses=Object.keys(taskLabels) as TaskStatus[]
const projectList=computed(()=>store.projects.filter(p=>(status.value?p.status===status.value:p.status!=='archived')
  && (p.name+' '+p.description+' '+p.repo).toLowerCase().includes(query.value.trim().toLowerCase())))
const taskList=computed(()=>store.tasks.filter(t=>(!filter.value||t.projectId===filter.value)
  && (!status.value||t.status===status.value)
  && (t.name+' '+t.description).toLowerCase().includes(query.value.trim().toLowerCase())))
const size=16
const slice=<T,>(items:T[])=>items.slice((page.value-1)*size,page.value*size)
const taskColumns=computed(()=>statuses.map(key=>({key,label:taskLabels[key],items:taskList.value.filter(t=>t.status===key)})))
const columnPages=ref<Record<TaskStatus,number>>({todo:1,doing:1,done:1})
const withinColumn=(items:Task[],key:TaskStatus)=>items.slice((columnPages.value[key]-1)*size,columnPages.value[key]*size)
watch([query,filter,status,view],()=>{page.value=1;columnPages.value={todo:1,doing:1,done:1}})
watch([projectList,taskList],()=>{page.value=Math.min(page.value,Math.max(1,Math.ceil((isTask.value?taskList.value:projectList.value).length/size)))})
watch(taskColumns,columns=>{for(const c of columns) columnPages.value[c.key]=Math.min(columnPages.value[c.key],Math.max(1,Math.ceil(c.items.length/size)))})
const parentChoices=computed(()=>task.value ? store.tasks.filter(t=>!t.parentId && t.id!==task.value?.id && t.projectId===task.value?.projectId):[])
const children=computed(()=>store.tasks.filter(t=>t.parentId===task.value?.id))
function openTask(current?:Task,parent?:Task){
  error.value='';confirmDelete.value=false
  task.value=current?{...current}:{id:crypto.randomUUID(),name:'',description:'',projectId:parent?.projectId??filter.value,parentId:parent?.id??'',priority:'normal',status:'todo',due:'',created:new Date().toISOString(),completed:''}
}
function openProject(current?:Project){
  error.value=''
  project.value=current?{...current}:{id:crypto.randomUUID(),name:'',description:'',status:'active',color:'violet',repo:'',due:''}
}
function add(){
  if(store.settings.demo){store.message('退出演示后即可新建记录');return}
  if(isTask.value) openTask()
  else openProject()
}
watch(()=>store.create,value=>{if(value==='task' && isTask.value){add();store.create=''}},{immediate:true})
watch(()=>[route.query.open,isTask.value],()=>{
  const id=route.query.open
  if(typeof id!=='string')return
  if(isTask.value){const result=store.tasks.find(t=>t.id===id);if(result)openTask(result)}
  else{const result=store.projects.find(p=>p.id===id);if(result)openProject(result)}
},{immediate:true})
function close(){
  task.value=undefined;project.value=undefined;confirmDelete.value=false
  if(route.query.open)void router.replace({query:{}})
}
function taskStatus(record:Task,next:TaskStatus):Task{
  return {...record,status:next,completed:next==='done'?record.completed||new Date().toISOString():''}
}
async function save(){
  if(busy.value)return
  const current=task.value??project.value
  if(!current?.name.trim()){error.value='请输入名称';return}
  busy.value=true;error.value=''
  try{
    if(task.value) await store.save('task',taskStatus({...task.value,name:task.value.name.trim()},task.value.status))
    else if(project.value)await store.save('project',{...project.value,name:project.value.name.trim()})
    store.message('已保存到本地工作区');close()
  }catch(e){error.value=String(e)}finally{busy.value=false}
}
async function removeTask(){
  if(!task.value||busy.value)return
  busy.value=true
  try{await store.remove('task',task.value.id);store.message('任务已删除');close()}
  catch(e){error.value=String(e);confirmDelete.value=false}
  finally{busy.value=false}
}
async function move(record:Task,next:TaskStatus){
  if(busy.value||record.status===next||store.settings.demo)return
  busy.value=true
  try{await store.save('task',taskStatus(record,next));store.message('任务已移至'+taskLabels[next])}
  catch(e){store.message(String(e))}
  finally{busy.value=false}
}
function dropped(next:TaskStatus){
  const current=store.tasks.find(t=>t.id===dragged.value)
  dragged.value='';dropZone.value=undefined
  if(current)void move(current,next)
}
function counts(id:string){
  const tasks=store.tasks.filter(t=>t.projectId===id)
  const finished=tasks.filter(t=>t.status==='done').length
  return {total:tasks.length,finished,percent:tasks.length?Math.round(finished/tasks.length*100):0}
}
</script>
<template>
 <div class="page">
  <header class="page-header"><div><h1>{{isTask?'待办事项':'项目中心'}}</h1><p>{{isTask?'跟踪任务、截止日期和优先级。':'维护研发项目、关联仓库并查看任务进度。'}}</p></div><button class="button primary" @click="add"><Plus />{{isTask?'新建任务':'新建项目'}}</button></header>
  <section class="panel">
   <div class="panel-head wrap">
    <div class="row wrap"><Search :size="16" class="muted"/><input v-model="query" :aria-label="isTask?'搜索任务':'搜索项目'" :placeholder="isTask?'搜索任务':'搜索项目'"/>
     <select v-model="status" aria-label="筛选状态"><option value="">{{isTask?'所有状态':'未归档项目'}}</option><option v-for="(label,key) in (isTask?taskLabels:projectLabels)" :key="key" :value="key">{{label}}</option></select>
     <select v-if="isTask" v-model="filter" aria-label="按项目筛选"><option value="">所有项目</option><option v-for="p in store.projects" :key="p.id" :value="p.id">{{p.name}}</option></select>
    </div>
    <div v-if="isTask" class="seg" aria-label="任务视图"><button :aria-pressed="view==='board'" @click="view='board'"><Columns3 :size="15"/>看板</button><button :aria-pressed="view==='list'" @click="view='list'"><List :size="15"/>列表</button></div>
   </div>
   <template v-if="isTask && view==='board'">
    <div class="panel-body kanban">
      <section v-for="column in taskColumns" :key="column.key" class="kanban-column" :class="{'drag-over':dropZone===column.key}" @dragover.prevent="dropZone=column.key" @drop.prevent="dropped(column.key)">
       <h2 class="row">{{column.label}} <span class="tag">{{column.items.length}}</span></h2>
       <div v-for="item in withinColumn(column.items,column.key)" :key="item.id" class="panel task-card" :draggable="!store.settings.demo" @dragstart="dragged=item.id" @dragend="dragged='';dropZone=undefined">
        <button class="record-action" @click="openTask(item)">{{item.name}}</button><small>{{store.projectName(item.projectId)}}{{item.parentId?' · 子任务':''}}</small>
        <div class="row wrap"><span class="tag" :class="{warn:item.priority==='high'}">{{priorities[item.priority]}}</span><small>{{item.due||'无截止日期'}}</small></div>
        <select v-if="!store.settings.demo" :value="item.status" :aria-label="'移动 '+item.name" :disabled="busy" @change="move(item,($event.target as HTMLSelectElement).value as TaskStatus)"><option v-for="(label,key) in taskLabels" :key="key" :value="key">{{label}}</option></select>
       </div>
       <Pager v-if="column.items.length>size" :page="columnPages[column.key]" :size="size" :total="column.items.length" @update="columnPages[column.key]=$event"/>
       <div v-if="!column.items.length" class="empty small">此列暂无任务</div>
      </section>
    </div>
   </template>
   <template v-else-if="isTask">
    <div v-if="taskList.length" class="table-wrap"><table><thead><tr><th>任务</th><th>项目</th><th>状态</th><th>优先级</th><th>截止日期</th></tr></thead>
    <tbody><tr v-for="item in slice(taskList)" :key="item.id"><td><button class="record-action" @click="openTask(item)">{{item.name}}</button></td><td>{{store.projectName(item.projectId)}}</td><td><span class="tag">{{taskLabels[item.status]}}</span></td><td>{{priorities[item.priority]}}</td><td>{{item.due||'—'}}</td></tr></tbody></table></div>
    <Empty v-else title="没有匹配的任务" detail="修改筛选条件或创建任务。"/>
    <Pager :page="page" :size="size" :total="taskList.length" @update="page=$event"/>
   </template>
   <template v-else>
    <div v-if="projectList.length" class="panel-body cards"><button v-for="item in slice(projectList)" :key="item.id" class="panel project-card" @click="openProject(item)">
     <span class="row"><span class="mini-icon" :class="item.color"><FolderKanban /></span><strong class="grow">{{item.name}}</strong><span class="tag" :class="{good:item.status==='active'}">{{projectLabels[item.status]}}</span></span>
     <small>{{item.description||'暂无描述'}}</small>
     <span class="row"><span class="grow progress" role="progressbar" :aria-label="item.name+'进度'" :aria-valuenow="counts(item.id).percent"><span :style="{width:counts(item.id).percent+'%'}"></span></span><small>{{counts(item.id).finished}} / {{counts(item.id).total}} 项</small></span>
    </button></div>
    <Empty v-else title="没有匹配的项目" detail="创建首个项目，或修改筛选条件。"/>
    <Pager :page="page" :size="size" :total="projectList.length" @update="page=$event"/>
   </template>
  </section>
  <Dialog v-if="project" :title="store.settings.demo?'项目详情':store.projects.some(p=>p.id===project?.id)?'编辑项目':'新建项目'" :busy="busy" @close="close">
   <form @submit.prevent="save">
    <fieldset class="dialog-body form-grid" :disabled="store.settings.demo||busy">
     <label class="field wide">项目名称<input v-model="project.name" required maxlength="120" autofocus/></label>
     <label class="field">状态<select v-model="project.status"><option v-for="(label,key) in projectLabels" :key="key" :value="key">{{label}}</option></select></label>
     <label class="field">截止日期<input v-model="project.due" type="date"/></label>
     <label class="field wide">关联 GitHub 仓库<input v-model="project.repo" maxlength="240" placeholder="owner/repository"/></label>
     <label class="field wide">说明<textarea v-model="project.description" maxlength="5000" rows="3"></textarea></label>
    </fieldset>
    <div v-if="error" class="dialog-body"><div role="alert" class="error">{{error}}</div></div>
    <footer class="dialog-actions"><button class="button" type="button" @click="close">{{store.settings.demo?'关闭':'取消'}}</button><button v-if="!store.settings.demo" class="button primary" :disabled="busy">保存项目</button></footer>
   </form>
  </Dialog>
  <Dialog v-if="task" :title="confirmDelete?'确认删除任务':store.settings.demo?'任务详情':store.tasks.some(t=>t.id===task?.id)?'编辑任务':'新建任务'" :busy="busy" @close="close">
   <div v-if="confirmDelete"><div class="dialog-body"><p>永久删除「{{task.name}}」？有子任务的记录需要先处理其子任务。</p></div><footer class="dialog-actions"><button class="button" @click="confirmDelete=false">取消</button><button class="button danger" :disabled="busy" @click="removeTask">删除任务</button></footer></div>
   <form v-else @submit.prevent="save">
    <fieldset class="dialog-body form-grid" :disabled="store.settings.demo||busy">
     <label class="field wide">任务名称<input v-model="task.name" required maxlength="120" autofocus/></label>
     <label class="field">项目<select v-model="task.projectId" @change="task.parentId=''"><option value="">独立事项</option><option v-for="p in store.projects" :key="p.id" :value="p.id">{{p.name}}</option></select></label>
     <label class="field">父任务<select v-model="task.parentId"><option value="">无</option><option v-for="parent in parentChoices" :key="parent.id" :value="parent.id">{{parent.name}}</option></select></label>
     <label class="field">状态<select v-model="task.status"><option v-for="(label,key) in taskLabels" :key="key" :value="key">{{label}}</option></select></label>
     <label class="field">优先级<select v-model="task.priority"><option v-for="(label,key) in priorities" :key="key" :value="key">{{label}}</option></select></label>
     <label class="field">截止日期<input v-model="task.due" type="date"/></label>
     <label class="field wide">说明<textarea v-model="task.description" maxlength="5000" rows="3"></textarea></label>
    </fieldset>
    <div v-if="children.length" class="dialog-body"><strong>子任务</strong><button v-for="child in children" :key="child.id" class="button" type="button" @click="openTask(child)">{{child.name}} · {{taskLabels[child.status]}}</button></div>
    <div v-if="error" class="dialog-body"><div role="alert" class="error">{{error}}</div></div>
    <footer class="dialog-actions">
      <template v-if="!store.settings.demo && store.tasks.some(t=>t.id===task?.id)"><button class="button danger" type="button" :disabled="busy" @click="confirmDelete=true">删除</button><button v-if="!task.parentId" class="button" type="button" @click="openTask(undefined,task)">新建子任务</button><span class="grow"></span></template>
      <button class="button" type="button" @click="close">{{store.settings.demo?'关闭':'取消'}}</button><button v-if="!store.settings.demo" class="button primary" :disabled="busy">保存任务</button>
    </footer>
   </form>
  </Dialog>
 </div>
</template>
