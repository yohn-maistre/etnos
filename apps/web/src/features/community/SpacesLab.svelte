<script lang="ts">
  import '../../styles/screens/community.css'
  import { m } from '../../paraglide/messages.js'
  import {
    Check,
    FlaskConical,
    ExternalLink,
    ShieldAlert,
  } from '@lucide/svelte'
  import report from './spaces-alpha-report.json'
  const labels: Record<string, string> = {
    'create-private-space': m.sl_create(),
    'member-write-on-second-pds': m.sl_member_write(),
    'admitted-member-can-mint-credential': m.sl_member_cred(),
    'cross-pds-authorized-read': m.sl_cross_read(),
    'outsider-credential-denied': m.sl_outsider(),
    'anonymous-space-read-denied': m.sl_anon(),
    'wrong-credential-key-denied': m.sl_wrong_key(),
    'absent-from-public-repository-records':
      m.sl_no_public_records(),
    'absent-from-public-collection-list': m.sl_no_public_list(),
    'authorized-private-blob-read': m.sl_blob_read(),
    'anonymous-private-blob-denied': m.sl_blob_anon(),
    'private-blob-absent-from-public-sync':
      m.sl_blob_sync(),
    'removed-member-cannot-mint-new-credential':
      m.sl_removed(),
    'issued-credential-still-readable-immediately-after-removal':
      m.sl_old_cred(),
  }
</script>

<div class="cx-page-head">
  <h1 class="lab-heading"><FlaskConical size={18} />AT Spaces</h1>
  <span class="post-state">{m.sl_active()}</span>
</div>
<div class="spaces-lab">
  <p>
    {m.sl_intro()}
  </p>
  <div class="lab-warning">
    <ShieldAlert size={18} />
    <div>
      <strong>{m.sl_not_e2e()}</strong>
      <p>
        {m.sl_not_e2e_hint()}
      </p>
    </div>
  </div>
  <p class="cx-hint">
    {m.sl_hint()}
  </p>
  <ul>
    {#each report.checks as item}<li>
        <Check size={16} />
        <span>{labels[item.name] ?? item.name}</span>
      </li>{/each}
  </ul>
  <details class="form-details">
    <summary>{m.sl_tech()}</summary>
    <code>{report.snapshot}</code>
    <p>
      {m.sl_revoke_note()} <code>notifyCredentialsRevoked</code> {m.sl_revoke_note_end()}
    </p>
  </details>
  <a
    class="post-inline-link"
    href="https://github.com/yohn-maistre/etnos/tree/main/packages/pds"
    target="_blank"
    rel="noopener noreferrer"
  >
    {m.sl_code()} <ExternalLink size={14} />
  </a>
</div>
