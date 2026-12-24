import { invoke } from '@tauri-apps/api/core'
import { sharedRequest, type SharedSession, type SharedUser } from '../../shared'
import {
  normalizeContent,
  normalizeDetail,
  normalizeExportContext,
  normalizeQueue,
  type Change,
  type Content,
  type Detail,
  type ExportContext,
  type ExportFormat,
  type ProposalRepository,
  type Queue,
} from './api'

function operationId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'op-' + Date.now() + '-' + Math.random().toString(36).slice(2)
}

export function remoteProposals(session: SharedSession): ProposalRepository {
  const call = <T>(path: string, options: { method?: string; body?: unknown } = {}) =>
    sharedRequest<T>(session.baseUrl, path, { token: session.token, ...options })
  let collegeReady = false
  const topic = (id: string) => '/api/topics/' + encodeURIComponent(id)
  return {
    list: (query, filter, page, size = 15) => {
      const params = new URLSearchParams({
        query,
        filter,
        page: String(page),
        size: String(size),
      })
      return call<Queue>('/api/topics?' + params.toString()).then(normalizeQueue)
    },
    read: (id, eventPage) =>
      call<Detail>(topic(id) + '?eventPage=' + Math.max(1, eventPage)).then(normalizeDetail),
    snapshot: (id, revision, submitted) =>
      call<Content>(
        topic(id) + '/snapshot?revision=' + revision + '&submitted=' + (submitted ? '1' : '0'),
      ).then(normalizeContent),
    change: async (id, version, _role, change: Change) => {
      if (
        !collegeReady &&
        (change.type === 'create' || change.type === 'save') &&
        change.content.materials.some((item) => item.school)
      ) {
        const info = await call<{ collegeQuotes?: boolean }>('/health')
        if (!info.collegeQuotes) throw new Error('请先将共享服务升级至 v0.10.0，避免丢失课程与报价。')
        collegeReady = true
      }
      return call<Detail>(topic(id) + '/changes', {
        method: 'POST',
        body: { version, operationId: operationId(), change },
      }).then(normalizeDetail)
    },
    exportContext: (id, draft, revision) =>
      call<ExportContext>(
        topic(id) +
          '/export-context?draft=' +
          (draft ? '1' : '0') +
          (revision ? '&revision=' + revision : ''),
      ).then(normalizeExportContext),
    saveExport: (format: ExportFormat, filename: string, bytes: Uint8Array) =>
      invoke('proposal_save_export', { format, filename, bytes: Array.from(bytes) }),
    users: (query, role = '') => {
      const params = new URLSearchParams()
      if (query) params.set('query', query)
      if (role) params.set('role', role)
      const suffix = params.toString() ? '?' + params.toString() : ''
      return call<SharedUser[]>('/api/users' + suffix)
    },
  }
}
