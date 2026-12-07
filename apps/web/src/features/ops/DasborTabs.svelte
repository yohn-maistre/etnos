<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // The Dasbor's sections (the internal note "dasbor"). The operator sees the whole node's sections; a community
  // steward sees the summary with their communities, Konten for sources and Aksara, and Agen & koneksi.
  import type { DasborSection } from './dasbor'
  let { current, operator = false }: { current: DasborSection; operator?: boolean } = $props()
  const tabs = $derived<{ id: DasborSection; href: string; label: string }[]>(
    operator
      ? [
          { id: 'ringkasan', href: '/dashboard', label: m.db_tab_summary() },
          { id: 'angka', href: '/dashboard/angka', label: m.db_tab_numbers() },
          { id: 'undangan', href: '/dashboard/undangan', label: m.db_tab_invites() },
          { id: 'moderasi', href: '/dashboard/moderasi', label: m.db_tab_moderation() },
          { id: 'aksara', href: '/dashboard/aksara', label: 'Aksara' },
          { id: 'konten', href: '/dashboard/konten', label: m.db_tab_content() },
          { id: 'sistem', href: '/dashboard/sistem', label: m.db_tab_system() },
          // Agen & koneksi is linked from Aksara, and shows here only while it is open.
          ...(current === 'agents' ? [{ id: 'agents' as const, href: '/agents', label: m.db_tab_agents() }] : []),
        ]
      : [
          { id: 'ringkasan', href: '/dashboard', label: m.db_tab_summary() },
          { id: 'konten', href: '/dashboard/konten', label: m.db_tab_content() },
          { id: 'agents', href: '/agents', label: m.db_tab_agents() },
        ],
  )
</script>

<nav class="dasbor-tabs" aria-label={m.page_dashboard()}>
  {#each tabs as tab (tab.id)}<a href={tab.href} aria-current={current === tab.id ? 'page' : undefined}>{tab.label}</a>{/each}
</nav>

<style>
  .dasbor-tabs {
    display: flex;
    gap: 22px;
    overflow-x: auto;
    scrollbar-width: none;
    /* Full width with the page's own gutter, so the tabs line up with the heading below on every section. */
    padding: 0 var(--studio-gutter, 24px);
    border-bottom: 1px solid var(--reading-line, var(--border));
    mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
  }
  .dasbor-tabs::-webkit-scrollbar { display: none; }
  .dasbor-tabs a {
    display: inline-flex;
    align-items: center;
    min-height: 46px;
    font-size: 15px;
    font-weight: 500;
    color: var(--muted-foreground);
    text-decoration: none;
    white-space: nowrap;
    border-bottom: 2px solid transparent;
  }
  .dasbor-tabs a:last-child { margin-right: 24px; }
  .dasbor-tabs a:hover { color: var(--foreground); }
  .dasbor-tabs a[aria-current='page'] {
    color: var(--foreground);
    font-weight: 650;
    border-bottom-color: var(--brand, var(--foreground));
  }
  .dasbor-tabs a:focus-visible { outline: 2px solid var(--brand, var(--foreground)); outline-offset: -2px; border-radius: 4px; }
  :global(.agent-connections) > .dasbor-tabs { margin: -28px -24px 28px; }
  @media (max-width: 767px) {
    .dasbor-tabs { padding-inline: var(--studio-gutter, 16px); gap: 18px; }
    :global(.agent-connections) > .dasbor-tabs { margin: -20px -16px 20px; }
  }
</style>
