import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import './theme.css'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {path:'/',name:'overview',component:()=>import('./modules/Overview.vue')},
    {path:'/projects',name:'projects',component:()=>import('./modules/Projects.vue')},
    {path:'/tasks',name:'tasks',component:()=>import('./modules/Projects.vue')},
    {path:'/assets',name:'assets',component:()=>import('./modules/Assets.vue')},
    {path:'/proposals',name:'proposals',component:()=>import('./modules/proposals/ProposalCenter.vue')},
    {path:'/approvals',name:'approvals',component:()=>import('./modules/proposals/ProposalCenter.vue')},
    {path:'/github',name:'github',component:()=>import('./modules/Services.vue'),props:{kind:'github'}},
    {path:'/ai',name:'ai',component:()=>import('./modules/Services.vue'),props:{kind:'ai'}},
    {path:'/nas',name:'nas',component:()=>import('./modules/Services.vue'),props:{kind:'nas'}},
    {path:'/automation',name:'automation',component:()=>import('./modules/Automation.vue')},
    {path:'/hardware',name:'hardware',component:()=>import('./modules/hardware/Hardware.vue')},
    {path:'/settings',name:'settings',component:()=>import('./modules/Settings.vue')},
    {path:'/:pathMatch(.*)*',redirect:'/'},
  ],
})
createApp(App).use(createPinia()).use(router).mount('#app')
