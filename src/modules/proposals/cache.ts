// Isolate recovery and previously rendered files by account and service.
let connection: Promise<IDBDatabase> | undefined
function open() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('studio-materials', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('files')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
}
export async function cache<T>(key: string, value?: T | null): Promise<T | undefined> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', value === undefined ? 'readonly' : 'readwrite')
    const store = tx.objectStore('files')
    const req =
      value === undefined ? store.get(key) : value === null ? store.delete(key) : store.put(value, key)
    tx.oncomplete = () => resolve(req.result as T)
    tx.onabort = () => reject(tx.error)
  })
}
