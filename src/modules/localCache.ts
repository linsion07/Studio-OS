import { invoke } from '@tauri-apps/api/core'

export function localCache<T>(scope: 'assistant' | 'monitor' | 'models') {
  let queue = Promise.resolve()
  return {
    async read() {
      await queue
      const raw = await invoke<string | null>('workspace_cache', { scope })
      return raw ? (JSON.parse(raw) as T) : null
    },
    write(value: T) {
      const data = JSON.stringify(value)
      const next = queue.then(() => invoke<void>('workspace_cache', { scope, data }))
      queue = next.catch(() => {})
      return next
    },
  }
}
