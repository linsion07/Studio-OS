<script setup lang="ts">
import { Activity, CalendarClock, Repeat2, Webhook } from 'lucide-vue-next'
import Empty from '../ui/Empty.vue'
const entries=[
  {name:'事件与跨模块联动',desc:'为项目、资产及服务事件预留触发条件。',icon:Activity},
  {name:'定时任务',desc:'预留周期配置与手动触发入口。',icon:CalendarClock},
  {name:'Webhook',desc:'预留外部服务触发与验证接口。',icon:Webhook},
  {name:'执行日志与重试',desc:'预留执行状态和失败重试策略。',icon:Repeat2},
]
</script>
<template><div class="page"><header class="page-header"><div><h1>自动化中心</h1><p>为跨模块事件、计划任务和执行记录提供统一入口。</p></div><span class="tag accent">基础框架</span></header>
 <section class="panel"><div class="panel-head"><h2>扩展边界</h2></div><div v-for="item in entries" :key="item.name" class="settings-row"><span class="mini-icon"><component :is="item.icon"/></span><span class="detail-label grow"><b>{{item.name}}</b><small>{{item.desc}}</small></span><span class="tag">规划中</span></div></section>
 <section class="panel"><div class="panel-head"><h2>执行记录</h2></div><Empty title="暂无执行记录" detail="V0.1.0 仅提供自动化框架与界面。"/></section></div></template>
