import {
  computed,
  inject,
  onScopeDispose,
  provide,
  shallowRef,
  type InjectionKey,
  type ComputedRef,
  type Component,
} from 'vue'
import {
  Sparkles,
  LayoutDashboard,
  ClipboardList,
  Archive,
  MessagesSquare,
  GitBranch,
  Settings2,
  PanelsTopLeft,
} from 'lucide-vue-next'

export const modules = [
  { name: 'overview', title: '综合工作台', icon: LayoutDashboard },
  { name: 'materials', title: '物料申报', icon: ClipboardList },
  { name: 'assets', title: '资产管理', icon: Archive },
  { name: 'messages', title: '消息中心', icon: MessagesSquare },
  { name: 'github', title: 'GitHub 开发中心', icon: GitBranch },
  { name:'ai',title:'Studio AI',icon:Sparkles },
]
export const pages = [
  ...modules,
  { name: 'settings', title: '系统设置', icon: Settings2 },
  { name: 'preview', title: '组件预览', icon: PanelsTopLeft },
]
export interface Command {
  key?: string
  label: string
  icon?: Component
  count?: number
  active?: boolean
  disabled?: boolean
  run: () => void
}
interface Group {
  label: string
  rows: Command[]
}
type Source = ComputedRef<Group[]>
const key: InjectionKey<(source: Source) => () => void> = Symbol('module-navigation')

// The page owns state, guards and actions. Switching routes releases only that page's registration.
export function provideDirectory() {
  const source = shallowRef<Source>()
  provide(key, (next) => {
    source.value = next
    return () => {
      if (source.value === next) source.value = undefined
    }
  })
  return computed(() => source.value?.value ?? [])
}
export function useDirectory(groups: () => Group[]) {
  const register = inject(key)
  if (register) onScopeDispose(register(computed(groups)))
}
export function jump(id: string) {
  const section = document.getElementById(id)
  if (!section) return
  if (section instanceof HTMLDetailsElement) section.open = true
  section.scrollIntoView({ block: 'start' })
  section.tabIndex = -1
  section.focus({ preventScroll: true })
}
