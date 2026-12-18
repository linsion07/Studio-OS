export interface SharedUser {
  id: string
  username: string
  displayName: string
  role: 'member' | 'teacher'
}

export interface SharedSession {
  baseUrl: string
  token: string
  user: SharedUser
}

export interface RemoteNotification {
  id: string
  kind: string
  title: string
  body: string
  topicId: string
  at: number
  read: boolean
}

export interface AuthResult {
  token: string
  user: SharedUser
}

export const sharedRoleLabels: Record<string, string> = {
  member: '普通成员',
  partner: '协作者',
  teacher: '负责人老师',
}

export function normalizeServerUrl(raw: string) {
  const value = raw.trim().replace(/\/+$/, '')
  if (!value) throw new Error('请输入共享服务地址')
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('共享服务地址格式无效')
  }
  const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname)
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && local))) {
    throw new Error('共享服务需使用 HTTPS，HTTP 仅支持本机地址')
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('共享服务地址不能包含凭据、查询参数或片段')
  }
  return (url.origin + url.pathname).replace(/\/+$/, '')
}

export async function sharedRequest<T>(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let response: Response
  try {
    response = await fetch(baseUrl + path, {
      method: options.method ?? 'GET',
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.token ? { Authorization: 'Bearer ' + options.token } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    })
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw new Error('请求已取消')
    throw new Error('无法连接共享服务，请检查服务地址与网络')
  }
  let payload: unknown = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok) {
    const detail =
      payload && typeof payload === 'object' && 'detail' in payload
        ? String((payload as { detail: unknown }).detail)
        : `共享服务返回 HTTP ${response.status}`
    throw new Error(detail)
  }
  return payload as T
}

export const sharedApi = {
  register(baseUrl: string, body: { username: string; displayName: string; password: string; role?: string }) {
    return sharedRequest<AuthResult>(baseUrl, '/api/auth/register', { method: 'POST', body })
  },
  login(baseUrl: string, body: { username: string; password: string }) {
    return sharedRequest<AuthResult>(baseUrl, '/api/auth/login', { method: 'POST', body })
  },
  me(baseUrl: string, token: string) {
    return sharedRequest<SharedUser>(baseUrl, '/api/auth/me', { token })
  },
  users(baseUrl: string, token: string, query = '', role = '') {
    const params = new URLSearchParams()
    if (query) params.set('query', query)
    if (role) params.set('role', role)
    const suffix = params.toString() ? '?' + params.toString() : ''
    return sharedRequest<SharedUser[]>(baseUrl, '/api/users' + suffix, { token })
  },
  notifications(baseUrl: string, token: string) {
    return sharedRequest<RemoteNotification[]>(baseUrl, '/api/notifications', { token })
  },
  markNotificationRead(baseUrl: string, token: string, id: string) {
    return sharedRequest<{ ok: boolean }>(baseUrl, '/api/notifications/' + encodeURIComponent(id) + '/read', {
      method: 'POST',
      token,
    })
  },
  sync(baseUrl: string, token: string, cursor: string | null) {
    const suffix = cursor ? '?cursor=' + encodeURIComponent(cursor) : ''
    return sharedRequest<{ cursor: string; changedIds: string[] }>(baseUrl, '/api/sync' + suffix, { token })
  },
}
