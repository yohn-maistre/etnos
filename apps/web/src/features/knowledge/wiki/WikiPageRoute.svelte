<script lang="ts">
  // A wiki page with its history and proposals (/wiki/:id?view=riwayat): the reader, and the steward's decisions on
  // proposed changes and on reviews. The shell (App.svelte) loads the page, its history and its proposals.
  import type { ComponentProps } from 'svelte'
  import WikiExperience from './WikiExperience.svelte'
  import { notify } from '../../../lib/notifications.svelte'
  import { mutate, work } from '../../../lib/busy.svelte'
  import { request, type Proposal } from '../../../lib/api'
  import { m } from '../../../paraglide/messages.js'

  let { onLoad, ...rest }: Omit<ComponentProps<typeof WikiExperience>, 'onDecide' | 'onReview' | 'busy'> & { onLoad: () => Promise<void> } = $props()
  async function reviewRevision(revisionId: string, accept: boolean) {
    await mutate(async () => {
      await request(`/v1/wiki-revisions/${revisionId}/review`, { accept })
      await onLoad()
      notify(accept ? m.app_marked_reviewed() : m.app_change_reverted())
    })
  }
  async function decide(p: Proposal, accept: boolean) {
    await mutate(async () => {
      await request(`/v1/wiki-proposals/${p.id}/decide`, {
        digest: p.digest,
        accept,
      })
      await onLoad()
      notify(accept ? m.app_revision_accepted() : m.app_proposal_declined())
    })
  }
</script>

<WikiExperience {...rest} busy={work.busy} onDecide={decide} onReview={reviewRevision} />
