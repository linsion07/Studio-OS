import { onBeforeUnmount, onMounted, ref } from 'vue'

export function useCompactLayout() {
  const media = matchMedia('(max-width: 1039px)')
  const compact = ref(media.matches)
  function sync() {
    compact.value = media.matches
  }
  onMounted(() => media.addEventListener('change', sync))
  onBeforeUnmount(() => media.removeEventListener('change', sync))
  return compact
}

export function motionEnabled() {
  return (
    document.documentElement.dataset.motion !== 'false' &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

let active: ViewTransition | undefined
export function changeAppearance(patch: Record<string, string>, animate: boolean) {
  const root = document.documentElement
  const update = () => Object.assign(root.dataset, patch)
  active?.skipTransition()
  if (
    !animate ||
    !motionEnabled() ||
    !document.startViewTransition ||
    document.querySelector('dialog[open]')
  ) {
    update()
    return
  }
  const transition = document.startViewTransition(() => {
    update()
  })
  active = transition
  void transition.ready.catch(() => {})
  void transition.finished.finally(() => {
    if (active === transition) active = undefined
  })
}
