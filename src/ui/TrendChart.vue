<script setup lang="ts">
import { init, use, type EChartsType } from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useWorkspace } from '../store'
use([BarChart,LineChart,GridComponent,TooltipComponent,CanvasRenderer])
const props=defineProps<{labels:string[];created:number[];done:number[]}>()
const element=ref<HTMLElement>()
const store=useWorkspace()
let chart:EChartsType | undefined
let resize:ResizeObserver | undefined
let appearance:MutationObserver | undefined
function render(){
  if (!chart || !element.value) return
  const css=getComputedStyle(element.value)
  const color=(name:string)=>css.getPropertyValue(name).trim()
  chart.setOption({
    animation:store.settings.motion && !matchMedia('(prefers-reduced-motion: reduce)').matches,
    animationDuration:300, animationDurationUpdate:250,
    grid:{top:20,right:12,left:30,bottom:29},
    tooltip:{trigger:'axis',renderMode:'richText',appendToBody:false,backgroundColor:color('--surface'),borderColor:color('--line'),textStyle:{color:color('--text'),fontSize:12}},
    xAxis:{type:'category',data:props.labels,axisTick:{show:false},axisLine:{lineStyle:{color:color('--line')}},axisLabel:{color:color('--muted'),fontSize:11,hideOverlap:true}},
    yAxis:{type:'value',minInterval:1,splitNumber:4,axisLabel:{color:color('--muted'),fontSize:11},splitLine:{lineStyle:{color:color('--line'),type:'dashed'}}},
    series:[
      {name:'新建任务',type:'bar',data:props.created,barMaxWidth:24,itemStyle:{color:color('--chart-bar'),borderRadius:[4,4,0,0]},emphasis:{itemStyle:{color:color('--chart-hover')}}},
      {name:'完成任务',type:'line',data:props.done,symbol:'circle',symbolSize:6,lineStyle:{width:2.5,color:color('--accent-text')},itemStyle:{color:color('--accent-text')}},
    ],
  })
}
onMounted(()=>{
  chart=init(element.value)
  resize=new ResizeObserver(()=>chart?.resize())
  resize.observe(element.value!)
  appearance=new MutationObserver(render)
  appearance.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-motion']})
  render()
})
watch(()=>[props.labels,props.created,props.done],render)
onBeforeUnmount(()=>{ resize?.disconnect();appearance?.disconnect();chart?.dispose() })
</script>
<template><div ref="element" class="trend-chart" role="img" :aria-label="labels.map((label,i)=>label+' 新建 '+created[i]+' 项，完成 '+done[i]+' 项').join('；')" /></template>
