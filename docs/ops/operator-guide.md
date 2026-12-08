# ETNOS Operator Guide

This guide covers day-to-day operation of an ETNOS deployment: operator access, the *Dasbor*, invitations, *Situs* activation and renaming, external service keys, node backups, and deploys. For initial setup or account migration, see [fresh-cloudflare-migration.md](fresh-cloudflare-migration.md).

## Operator access

One or more accounts act as node operators, listed in `ETNOS_STEWARD_DID` in `wrangler.web.jsonc` as a single DID or a comma-separated list of DIDs. Sign in with any listed account on the site to unlock the *Dasbor* (`/dashboard`) and operator controls on institution pages.

Never store secrets, operator tokens, invite codes, or key files in the repository. Keep them in Cloudflare Worker secrets, GitHub Actions secrets, or the Dasbor service-keys screen.

## The Dasbor (`/dashboard`)

| Section | What the operator manages here |
| --- | --- |
| *Ringkasan* (`/dashboard`) | Active communities, pending reports, node status, and quick links to institution tools. |
| *Angka* | Aggregate node and community metrics (privacy-preserving; private community content is never exposed publicly). |
| *Aksara* (`/dashboard/aksara`) | Enable or pause the AI librarian, configure the keyed provider (Google AI Studio OpenAI-compatible endpoint or OpenRouter) with Workers AI fallback, and inspect Aksara's public schedule (*jadwal*). |
| *Sistem* (`/dashboard/sistem`) | Export and download daily node backups (`NODE_BACKUPS` R2 bucket), inspect schema version, and check node health. |
| *Undangan* | Create and revoke invitation links and review pending enrollment requests when `ETNOS_ENROLLMENT_MODE` is `"invite"`. |
| *Layanan* | Configure optional external service keys (for example Pl@ntNet or OpenAlex) without redeploying the Worker. |

## Invitations and sign-up safety

Every new account on `etnos-identity-host` writes a permanent DID to `plc.directory`. Keep two safeguards active:

1. `ETNOS_ENROLLMENT_MODE` controls whether new visitors need an invitation link (`"invite"`) or can join openly.
2. `DAILY_SIGNUP_CAP` (default `50` new accounts per 24 hours on `etnos-identity-host`) limits sudden sign-up spikes.
3. Keep `ETNOS_IDENTITY_HOST_LINK_KEY` on `strata-preview` and `NODE_LINK_KEY` on `etnos-identity-host` matching so one invitation link works for both sign-in paths and password resets.

## Managing *Situs*

Any steward of a **public** lembaga can draft and preview its *Situs* at `/groups/<id>/situs`. Three actions belong to the node operator:

1. **Activate publishing (`situs_aktif`):** open `/groups/<id>/situs`, check the lembaga's readiness checklist and draft preview, then toggle **Aktifkan situs**. Turning it off stops future publishes while leaving an already-published version live until unpublished.
2. **Rename an active address:** before activation, stewards can pick any free name (checked across both Situs names and ETNOS AT handles). After activation, the address locks for stewards; the operator can rename it in the operator bar at the top of `/groups/<id>/situs`.
3. **Unpublish a site:** use **Tarik dari publik** in the operator bar to immediately take down a test or outdated site. Previous versions stay saved so the lembaga can publish again later.
4. **Own domains:** see [situs-subdomains.md](situs-subdomains.md) to configure Cloudflare for SaaS (`ETNOS_CF_ZONE_ID` and `ETNOS_CF_CUSTOM_HOSTNAMES_TOKEN`).

## Privacy boundaries for models and outside services

ETNOS enforces one strict privacy boundary in server code: **no hosted model or outside service ever reads a private community.**

- Aksara, Workers AI embeddings, cloud clip transcription, Pl@ntNet plant identification, and Modal GPU 3D splat jobs run on public communities and public items only.
- Private communities stay strictly local to the node. Their posts, metadata, counts, and voice notes never leave the Durable Object to external APIs or public Situs pages.
- Every public feature must keep working when Aksara and optional service keys are switched off.

## Backups and restore

The Durable Object runs a daily alarm backup into the private `NODE_BACKUPS` R2 bucket (`node/<timestamp>.json.gz`, 14-day retention).

- Download an on-demand backup anytime from **Dasbor -> Sistem -> Cadangan node**. Keep the file private because it holds all node tables.
- To restore into an empty node at the same schema version, set a temporary `ETNOS_RESTORE_TOKEN` secret, POST the `.json.gz` file to `/v1/ops/restore`, and delete the token right after. Full steps are in [fresh-cloudflare-migration.md](fresh-cloudflare-migration.md) §1b.
- Identity host accounts are backed up separately to R2 CAR archives via `POST /admin/backup` on `etnos-identity-host`.

## Deploying a release

Releases deploy automatically through `.github/workflows/deploy-etnos.yml` when a new line is appended to `deploy/etnos.txt` on `main`:

1. Ensure CI checks pass (`npm run check`, `npm run check:worker`, `npm run types:worker -- --check`, `npm test`, web `npm test` / `svelte-check` / `npm run build`, and `packages/pds` `npm test`).
2. Append one marker line to `deploy/etnos.txt` (date plus letter, for example `2026-12-08b`), commit that file alone (`git commit --only deploy/etnos.txt`), and push to `main`.
3. After the workflow completes, verify the live asset bundle hash changed on `https://etnos.space/`, check `/health`, and spot-check the changed routes on mobile and desktop.
