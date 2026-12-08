<script lang="ts">
  import '../../../styles/screens/wiki.css'
  import { m } from '../../../paraglide/messages.js'
  import { notify } from '../../../lib/notifications.svelte'
  import { request } from '../../../lib/api'
  import Choice from '../../../components/Choice.svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Switch } from '$lib/components/ui/switch/index.js'
  let { communityId }: { communityId: string } = $props()
  let contributor = $state(''),
    reviewer = $state(''),
    groups = $state<{ id: string; title: string }[]>([]),
    busy = $state(false),
    message = $state(''),
    ready = $state(false),
    live = $state(false)
  $effect(() => {
    const id = communityId,
      abort = new AbortController()
    ready = false
    Promise.all([
      request<{
        contributor_group_id: string | null
        reviewer_group_id: string | null
      }>('/v1/communities/' + id + '/wiki-policy', undefined, abort.signal),
      request<{ live: boolean }>('/v1/communities/' + id + '/wiki-live', undefined, abort.signal),
      request<{ id: string; title: string }[]>(
        '/v1/groups',
        undefined,
        abort.signal,
      ),
      request<{ group_id: string; role: string }[]>(
        '/v1/group-memberships',
        undefined,
        abort.signal,
      ),
    ])
      .then(([policy, liveSetting, rows, roles]) => {
        if (abort.signal.aborted) return
        live = liveSetting.live
        contributor = policy.contributor_group_id ?? ''
        reviewer = policy.reviewer_group_id ?? ''
        groups = rows.filter((g) =>
          roles.some((r) => r.group_id === g.id && r.role !== 'member'),
        )
        ready = true
      })
      .catch((e) => {
        if (!abort.signal.aborted) message = e.message
      })
    return () => abort.abort()
  })
  async function setLive(next: boolean) {
    busy = true
    message = ''
    try {
      await request('/v1/communities/' + communityId + '/wiki-live', { live: next })
      live = next
      notify(next ? m.wpol_live() : m.wpol_wait())
    } catch (e) {
      message = e instanceof Error ? e.message : m.common_not_saved()
    } finally {
      busy = false
    }
  }
  async function save() {
    busy = true
    message = ''
    try {
      await request('/v1/communities/' + communityId + '/wiki-policy', {
        contributorGroupId: contributor || null,
        reviewerGroupId: reviewer || null,
      })
      notify(m.wpol_saved())
    } catch (e) {
      message = e instanceof Error ? e.message : m.common_not_saved()
    } finally {
      busy = false
    }
  }
</script>

<details class="wiki-policy" open>
  <summary>{m.wpol_title()}</summary>
  {#if ready}<p>
      {m.wpol_intro()}
    </p>
    <div class="wiki-live-setting">
      <span>
        <strong>{m.wpol_publish_first()}</strong>
        <small>{m.wpol_publish_hint()}</small>
      </span>
      <Switch checked={live} disabled={busy} aria-label={m.wpol_publish_first()} onCheckedChange={(v) => setLive(v)} />
    </div>
    <label>
      {m.wpol_proposers()}<Choice
        bind:value={contributor}
        items={[
          { value: '', label: m.wpol_all_members() },
          ...groups.map((g) => ({ value: g.id, label: g.title })),
        ]}
      />
    </label>
    <label>
      {m.wpol_reviewers()}<Choice
        bind:value={reviewer}
        items={[
          { value: '', label: m.wpol_stewards() },
          ...groups.map((g) => ({ value: g.id, label: g.title })),
        ]}
      />
    </label>
    <Button variant="outline" disabled={busy} onclick={save}>
      {m.wpol_save()}
    </Button>{/if}{#if message}<p role="alert">{message}</p>{/if}
</details>
