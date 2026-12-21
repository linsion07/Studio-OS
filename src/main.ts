import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import './theme.css'
import './design/desktop.css'
import './design/motion.css'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {path:'/ai',name:'ai',component:()=>import('./modules/ai/StudioAI.vue')},
    { path: '/', name: 'overview', component: () => import('./modules/Overview.vue') },
    { path: '/materials', name: 'materials', component: () => import('./modules/proposals/ProposalCenter.vue') },
    {
      path: '/materials/:id',
      name: 'material',
      component: () => import('./modules/proposals/ProposalSheet.vue'),
      props: true,
    },
    { path: '/assets', name: 'assets', component: () => import('./modules/Assets.vue') },
    { path: '/messages', name: 'messages', component: () => import('./modules/Messages.vue') },
    { path: '/github', name: 'github', component: () => import('./modules/Services.vue') },
    { path: '/preview', name: 'preview', component: () => import('./modules/Preview.vue') },
    { path: '/settings/:section?', name: 'settings', component: () => import('./modules/Settings.vue') },
    { path: '/proposals', redirect: { name: 'materials' } },
    {
      path: '/approvals',
      redirect: () => ({ name: 'materials', query: { filter: 'review' } }),
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

createApp(App).use(createPinia()).use(router).mount('#app')
