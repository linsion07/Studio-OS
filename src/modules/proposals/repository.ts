import { computed } from 'vue'
import { useWorkspace } from '../../store'
import { localProposals, type ProposalRepository } from './api'
import { remoteProposals } from './remote'

export function useProposalRepository() {
  const store = useWorkspace()
  return computed<ProposalRepository>(() =>
    store.session ? remoteProposals(store.session) : localProposals,
  )
}
