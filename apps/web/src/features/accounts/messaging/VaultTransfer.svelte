<script lang="ts">
  import '../../../styles/screens/messaging.css'
  import { m } from '../../../paraglide/messages.js'
  import { onMount } from 'svelte'
  import { Download, Upload, KeyRound, ArrowUpRight } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import Choice from '../../../components/Choice.svelte'
  import { notify } from '../../../lib/notifications.svelte'
  let { actorId, recovery = false }: { actorId?: string; recovery?: boolean } =
    $props()
  let ids = $state<string[]>([]),
    selected = $state(''),
    passphrase = $state(''),
    file = $state<File | null>(null),
    status = $state(''),
    busy = $state(false)
  onMount(() => {
    void import('./vault')
      .then(async (v) => {
        ids = await v.localVaultIds()
        selected = actorId ?? ids[0] ?? ''
      })
      .catch(() => {
        status = m.vault_storage_unavailable()
      })
  })
  async function download() {
    busy = true
    status = ''
    try {
      const v = await import('./vault'),
        text = await v.exportVault(actorId ?? selected),
        url = URL.createObjectURL(
          new Blob([text], { type: 'application/json' }),
        ),
        a = document.createElement('a')
      a.href = url
      a.download = 'etnos-encrypted-messages.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      notify(m.vault_backup_downloaded())
      status =
        m.vault_backup_downloaded_import()
    } catch (e) {
      status = e instanceof Error ? e.message : m.vault_backup_failed()
    } finally {
      busy = false
    }
  }
  async function restore() {
    if (!actorId || !file) return
    busy = true
    status = ''
    try {
      if (file.size > 8 * 1024 * 1024) throw Error(m.vault_file_too_big())
      const v = await import('./vault')
      await v.importVault(actorId, await file.text(), passphrase)
      ids = await v.localVaultIds()
      status = m.vault_restored_open()
      notify(m.vault_restored())
      passphrase = ''
      file = null
    } catch (e) {
      status = e instanceof Error ? e.message : m.vault_restore_failed()
    } finally {
      busy = false
    }
  }
</script>

<section class="vault-transfer" aria-label={m.vault_move_label()}>
  <div class="vault-transfer-heading">
    <KeyRound size={19} />
    <h2>{recovery ? m.vault_move_title() : m.vault_title()}</h2>
  </div>
  <p>
    {m.vault_hint()}
  </p>
  {#if ids.length}
    {#if recovery && ids.length > 1}<Choice
        bind:value={selected}
        aria-label={m.vault_account_key()}
        items={ids.map((id) => ({
          value: id,
          label: m.vault_account({ id: id.slice(0, 8) }),
        }))}
      />{/if}
    <Button
      variant="outline"
      disabled={busy || !(actorId ?? selected)}
      onclick={download}
    >
      <Download size={16} />{m.vault_download()}
    </Button>
  {:else}<p>{m.vault_no_key()}</p>{/if}
  {#if recovery}<p>
      {m.vault_download_hint()}
    </p>
    <Button href="https://etnos.space/preferences">
      {m.vault_continue()} <ArrowUpRight size={15} />
    </Button>
  {:else if actorId}
    <details>
      <summary>{m.vault_restore_old()}</summary>
      <p>
        {m.vault_restore_old_prefix()} <a
          href="https://strata-preview.giyaibo.workers.dev/recover-messages"
          target="_blank"
          rel="noreferrer"
        >
          {m.vault_old_browser()} <ArrowUpRight size={12} />
        </a>
        {m.vault_restore_old_suffix()}
      </p>
      <label for="vault-backup-file">{m.vault_backup_file()}</label>
      <Input
        id="vault-backup-file"
        type="file"
        accept="application/json,.json"
        onchange={(e) => (file = e.currentTarget.files?.[0] ?? null)}
      />
      <label for="vault-backup-passphrase">{m.vault_passphrase()}</label>
      <Input
        id="vault-backup-passphrase"
        type="password"
        bind:value={passphrase}
        autocomplete="off"
      />
      <Button
        variant="outline"
        disabled={busy || !file || !passphrase}
        onclick={restore}
      >
        <Upload size={16} />{m.vault_restore()}
      </Button>
    </details>
  {/if}
  {#if status}<p role="status">{status}</p>{/if}
</section>
