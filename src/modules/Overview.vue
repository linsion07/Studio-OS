<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import { Archive, ArrowRight, CalendarDays, CheckSquare, CircleHelp, FolderKanban, GitBranch, HardDrive, Layers3, Maximize, Sparkles } from 'lucide-vue-next'
import { useWorkspace } from '../store'
import Empty from '../ui/Empty.vue'
import NumberTicker from '../ui/NumberTicker.vue'
import { priorities,projectLabels } from '../types'
const TrendChart=defineAsyncComponent(()=>import('../ui/TrendChart.vue'))
defineEmits<{fullscreen:[]}>()
const store=useWorkspace(), period=ref(14)
const filtered=computed(()=>store.projects.filter(p=>p.status!=='archived'))
const pending=computed(()=>store.tasks.filter(t=>t.status!=='done'))
const done=computed(()=>store.tasks.filter(t=>t.status==='done').length)
const progress=(id:string)=>{
  const tasks=store.tasks.filter(t=>t.projectId===id)
  return tasks.length ? Math.round(tasks.filter(t=>t.status==='done').length/tasks.length*100):0
}
const metrics=computed(()=>[
  {title:'在研项目',value:filtered.value.filter(p=>p.status==='active').length,foot:filtered.value.length+' 个未归档项目',icon:FolderKanban,to:'projects',color:'violet'},
  {title:'待处理任务',value:pending.value.length,foot:pending.value.filter(t=>t.priority==='high').length+' 项高优先级',icon:CheckSquare,to:'tasks',color:'orange'},
  {title:'数字资产',value:store.assets.length,foot:new Set(store.assets.map(a=>a.category)).size+' 个资产分类',icon:Archive,to:'assets',color:'blue'},
  {title:'已完成任务',value:done.value,foot:(store.tasks.length?Math.round(done.value/store.tasks.length*100):0)+'% 完成率',icon:Layers3,to:'tasks',color:'green'},
])
const services=computed(()=>[
  {key:'github' as const,name:'GitHub',icon:GitBranch,mock:'3 个更新仓库',status:'已连接'},
  {key:'ai' as const,name:'AI 大模型',icon:Sparkles,mock:'模型列表 · 286 ms',status:'可用'},
  {key:'nas' as const,name:'NAS 存储',icon:HardDrive,mock:'1.8 TB / 4 TB 已使用',status:'可用'},
].map(s=>{
  const live=store.serviceState[s.key]
  const configured=store.connections.some(c=>c.kind===s.key)
  return {...s, status:store.settings.demo?s.status:live?.ok?'已连接':live?'连接异常':configured?'待验证':'未连接',
    detail:store.settings.demo?s.mock:live?.summary??(configured?'可在服务页面测试连接':'前往配置服务'),
    ok:store.settings.demo||Boolean(live?.ok)}
}))
const localDay=(value:Date)=>[value.getFullYear(),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')].join('-')
const trend=computed(()=>{
  const labels:string[]=[],created:number[]=[],completed:number[]=[]
  for(let step=period.value-1;step>=0;step--){
    const date=new Date()
    date.setDate(date.getDate()-step)
    const key=localDay(date)
    labels.push((date.getMonth()+1)+'/'+date.getDate())
    if(store.settings.demo){
      const samples=[2,4,3,6,4,5,2,3,5,7,4,6,5,3]
      const completedSamples=[1,2,2,3,3,2,3,2,4,4,4,4,6,5]
      const index=(13-step+28)%14
      created.push(samples[index]);completed.push(completedSamples[index])
    }else{
      const same=(value:string)=>Boolean(value)&&localDay(new Date(value))===key
      created.push(store.tasks.filter(t=>same(t.created)).length)
      completed.push(store.tasks.filter(t=>same(t.completed)).length)
    }
  }
  return {labels,created,completed}
})
const date=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'short'}).format()
</script>
<template>
  <div class="page dashboard">
    <header class="page-header">
      <div><h1>{{ store.board?'工作室看板':'综合工作台' }}</h1><p>查看研发进度、工作室资产和服务状态。</p></div>
      <div class="row wrap"><span class="tag"><CalendarDays :size="13" />{{ date }}</span><button v-if="!store.board" class="button" @click="$emit('fullscreen')"><Maximize/>全屏看板</button></div>
    </header>
    <div v-if="!store.settings.demo && !store.projects.length && !store.tasks.length && !store.assets.length" class="panel callout"><CircleHelp :size="17" /><b>工作区已就绪</b><span>创建首个项目，或查看示例工作台。</span><button class="button" @click="store.changeSettings({demo:true}).catch(e=>store.message(String(e)))">查看演示</button></div>
    <section class="panel metric-grid" aria-label="工作室指标">
      <RouterLink v-for="m in metrics" :key="m.title" :to="{name:m.to}" class="metric-card"><header><span>{{ m.title }}</span><span class="metric-icon" :class="m.color"><component :is="m.icon" /></span></header>
        <div class="metric-number"><NumberTicker :value="m.value" /></div><footer>{{ m.foot }}</footer>
      </RouterLink>
    </section>
    <div class="dashboard-grid">
      <section class="panel chart-panel">
        <div class="panel-head"><div><h2>任务活动</h2><small>{{ store.settings.demo?'示例趋势 · 按日统计':'本地任务 · 按日统计' }}</small></div>
          <div class="seg" aria-label="图表范围"><button v-for="n in [7,14,30]" :key="n" :aria-pressed="period===n" @click="period=n">{{ n }} 天</button></div>
        </div>
        <div class="panel-body">
          <div class="legend"><span><i></i>新建任务</span><span><i class="line-dot"></i>完成任务</span></div>
          <TrendChart :labels="trend.labels" :created="trend.created" :done="trend.completed" />
        </div>
      </section>
      <section class="panel">
        <div class="panel-head"><div><h2>服务状态</h2><small>{{ store.settings.demo?'示例连接与读数':'本次会话连接结果' }}</small></div></div>
        <RouterLink v-for="s in services" :key="s.key" :to="{name:s.key}" class="service-row"><span class="mini-icon"><component :is="s.icon"/></span><span class="detail-label grow"><b>{{s.name}}</b><small class="ellip">{{s.detail}}</small></span><span class="tag" :class="{good:s.ok}"><i class="dot"></i>{{s.status}}</span></RouterLink>
        <div class="list-row small"><span>API 消耗与费用</span><b>{{ store.settings.demo?'示例 42.8k Tokens':'不可用' }}</b></div>
      </section>
      <section class="panel">
        <div class="panel-head"><div><h2>项目进度</h2><small>以项目任务的完成情况计算</small></div><RouterLink :to="{name:'projects'}" class="text-button">所有项目 <ArrowRight /></RouterLink></div>
        <RouterLink v-for="p in filtered.slice(0,4)" :key="p.id" :to="{name:'projects',query:{open:p.id}}" class="project-row"><span class="mini-icon" :class="p.color"><FolderKanban/></span><span class="detail-label grow"><b class="ellip">{{p.name}}</b><small class="ellip">{{p.description || projectLabels[p.status]}}</small></span><div class="portfolio-progress"><div class="progress" role="progressbar" :aria-label="p.name+'进度'" :aria-valuenow="progress(p.id)"><span :style="{width:progress(p.id)+'%'}"></span></div><b>{{progress(p.id)}}%</b></div></RouterLink>
        <Empty v-if="!filtered.length" title="暂无在研项目" detail="从项目中心创建首个项目。" />
      </section>
      <section class="panel">
        <div class="panel-head"><div><h2>近期待办</h2><small>{{pending.length}} 项待完成</small></div><RouterLink :to="{name:'tasks'}" class="text-button">查看待办 <ArrowRight /></RouterLink></div>
        <RouterLink v-for="t in [...pending].sort((a,b)=>(a.due||'~').localeCompare(b.due||'~')).slice(0,4)" :key="t.id" :to="{name:'tasks',query:{open:t.id}}" class="task-row"><CheckSquare :size="15" class="muted"/><span class="detail-label grow"><b class="ellip">{{t.name}}</b><small class="ellip">{{store.projectName(t.projectId)}} · {{t.due || '无截止日期'}}</small></span><span v-if="t.priority==='high'" class="tag warn">{{priorities[t.priority]}}</span></RouterLink>
        <Empty v-if="!pending.length" title="没有待办事项" detail="新任务将显示在此处。" />
      </section>
    </div>
    <footer class="row dashboard-foot"><span>Studio OS · V0.2.0</span><span>{{store.settings.demo?'示例数据':'本地 SQLite 工作区'}}</span></footer>
  </div>
</template>
