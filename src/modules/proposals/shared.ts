import type { Change, Detail, Role } from './api'

// Future FastAPI implementation derives the role from the authenticated account.
export interface ProposalSession {
  accountId: string
  memberships: ReadonlyMap<string, Role>
  permissions: readonly Change['type'][]
}
export interface SharedProposalBackend {
  session(signal: AbortSignal): Promise<ProposalSession>
  submit(
    request: {
      proposalId: string
      expectedVersion: number
      operationId: string
      change: Change
    },
    signal: AbortSignal,
  ): Promise<Detail>
  sync(
    cursor: string | null,
    signal: AbortSignal,
  ): Promise<{
    cursor: string
    changedIds: string[]
  }>
}
