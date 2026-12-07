# Migrating ETNOS to a Dedicated Cloudflare Free Account

This runbook moves both Cloudflare Workers (`strata-preview` for ETNOS and `etnos-identity-host` for the AT Protocol identity host) to a fresh, dedicated Cloudflare Free account so ETNOS has the full free-tier budget (100,000 Worker requests/day, SQLite Durable Objects, Workers AI, D1, and R2 free tier) without sharing quotas with other projects.

## Free-tier architecture built in

1. Static frontend assets (`/assets/*`, `/branding/*`, `/fonts/*`, `/manifest.webmanifest`, `/sw.js`) bypass the Worker via `assets.run_worker_first` exclusions and do not consume the 100,000/day Worker quota.
2. Anonymous public API reads (`/v1/entri*`, `/v1/contexts*`, `/v1/wiki/discover`, `/v1/aksara/jadwal`, `/v1/peta-kata*`, anonymous `/v1/feed/page`) are served from Cloudflare's edge Cache API (`src/core/edge-cache.ts`) for 30–120 seconds, shielding the SQLite Durable Object from anonymous traffic spikes. Authenticated requests (`Cookie` or `Authorization`) strictly bypass the cache.
3. Hot-path composite SQLite indexes (`posts_community_visible_created`, `kamus_entries_public_lookup`, `voice_clips_kamus_lookup`) keep DO row reads low.
4. `DAILY_SIGNUP_CAP` (default `50` brand-new accounts per 24 hours on `etnos-identity-host`) protects against invite-link bursts exhausting free-tier limits.

## Before you cut over

1. Trigger a full R2 CAR backup of all active accounts on the existing `etnos-identity-host`:
   ```bash
   curl -fsS -X POST "https://<old-pds-host>/admin/backup" \
     -H "Authorization: Bearer $OLD_OPERATOR_TOKEN" | jq .
   ```
2. Record your existing `ESCROW_ROTATION_KEY` (held offline) and decide whether you are keeping the same `ACCOUNT_KEK_V1` (required to decrypt exported account keys) or starting fresh accounts.
3. Have a Cloudflare API Token for the **new** account with permissions:
   - Account → Workers Scripts: Edit
   - Account → Workers KV / Durable Objects / D1 / R2: Edit
   - Zone → DNS & Workers Routes: Edit (for `etnos.space`)

## Step-by-step migration

### 1. Run the provisioning & deploy script

```bash
export CLOUDFLARE_ACCOUNT_ID="<new-account-id>"
export CLOUDFLARE_API_TOKEN="<new-api-token>"
export ETNOS_ORIGIN="https://etnos.space"
export PDS_HOSTNAME="pds.etnos.space" # or leave empty for workers.dev
bash scripts/migrate-cloudflare-account.sh
```

The script:
- Creates the D1 directory database (`etnos-identity-directory`) and runs `packages/pds/migrations/0001_directory.sql`.
- Creates the R2 blob/backup bucket (`etnos-identity-blobs`).
- Generates fresh `STRATA_OAUTH_JWK` (ES256 JWK) and `STRATA_AUTH_SEAL_KEY` (32-byte random key) if not supplied via env vars.
- Uploads required Worker secrets to both `strata-preview` and `etnos-identity-host`.
- Builds the web UI and deploys both Workers.

### 1b. Move the node's data with export and import

A Durable Object's storage cannot be moved between Cloudflare accounts, so the node (`StrataNode`: communities, posts, Ensiklopedia, Kamus, members, invitation links and requests) moves as a backup file instead (`src/ops/node-backup.ts`). The file is one consistent snapshot of every table, compressed with gzip. It leaves out sign-in state, so everyone signs in again after the move, and it leaves out the model and service keys that were added in Studio, so add those again in Studio. The file holds private data: keep it off shared drives and delete it once the move is checked.

1. **Use the same release on both sides.** A backup restores only into a node with the same schema version. Deploy the new account from the same commit as the old one, restore, and only then deploy newer code.
2. **Make the backup on the old account.** In the Dasbor, open *Sistem* (`/dashboard/sistem`) and then *Cadangan node*. Press *Buat cadangan sekarang*, then *Unduh* on the newest row (or *Unduh salinan sekarang*, which needs no bucket). Do this last, right before the DNS change, and pause writing (for example, tell the alpha group) so nothing is written after the backup.
3. **Create the backup bucket in the new account** before the first deploy, because `wrangler.web.jsonc` binds it as `NODE_BACKUPS`:
   ```bash
   npx wrangler r2 bucket create etnos-node-backups
   ```
   Leave it private: no public access and no custom domain.
4. **Set a one-time restore token on the new `strata-preview`** (at least 32 characters):
   ```bash
   node -e 'console.log(require("crypto").randomBytes(32).toString("base64url"))' | npx wrangler secret put ETNOS_RESTORE_TOKEN --config wrangler.web.jsonc
   ```
5. **Restore before anyone signs in**, on the Worker's own workers.dev name, before the DNS change:
   ```bash
   curl -fsS -X POST "https://strata-preview.<new-subdomain>.workers.dev/v1/ops/restore" \
     -H "Authorization: Bearer $ETNOS_RESTORE_TOKEN" \
     --data-binary @etnos-node-<time>.json.gz
   ```
   The answer lists the tables and rows restored. The node refuses a backup when it already holds posts or more than one person, when the schema version differs, or when the file is not an ETNOS backup; a refused or failed restore changes nothing.
6. **Remove the token** once the restore has succeeded:
   ```bash
   npx wrangler secret delete ETNOS_RESTORE_TOKEN --config wrangler.web.jsonc
   ```
7. **Check** after the DNS change that `/v1/communities` lists the old communities, then sign in as the operator and open the Dasbor (`/dashboard`).

The identity host is separate: its accounts move with the R2 CAR backups above and their PLC records, as described in the steps for the identity host.

Daily backups run on the node's alarm once the bucket is bound: one object per day under `node/<time>.json.gz`, kept 14 days, visible and downloadable only in the Dasbor, *Sistem*. A failed run is shown there and tried again an hour later.

### 2. Optional service secrets (set in the Dasbor or with `wrangler secret put`)

- `STRATA_MODEL_KEY` (Google AI Studio or OpenRouter API key; can also be pasted in `/dashboard/aksara`)
- `OPENALEX_API_KEY` (optional literature citations; also settable in `/studio`)
- `PLANTNET_API_KEY` (optional opt-in public plant identification; also settable in `/studio`)
- `ETNOS_SPLAT_WORKER_URL` + `ETNOS_SPLAT_SECRET` (optional Modal.com free-tier GPU worker from `packages/splat-worker/`)
- `ETNOS_VAPID_PUBLIC_KEY` + `ETNOS_VAPID_PRIVATE_KEY` (web push). The deploy workflow puts the repository secrets of the same names on the Worker when they are set, and otherwise makes a pair when the Worker has none. The app renews each subscription when it starts, so a new pair only means that a device gets its next message after the person opens ETNOS once. See private-alpha-2026-11-27.md §4.
- `ETNOS_IDENTITY_HOST_LINK_KEY` on `strata-preview` and `NODE_LINK_KEY` on `etnos-identity-host` hold the same value (one invitation link for both ways in, and reset links from Studio). The deploy workflow uses the repository secret `ETNOS_LINK_KEY` when it is set, and otherwise puts a new key on both Workers whenever either one lacks it.

### 3. Update GitHub Actions for automatic deploys

In `yohn-maistre/etnos` → **Settings → Secrets and variables → Actions**:
- **Secrets:** update `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` to the new account.
- **Variables:** set `ETNOS_ACCOUNT_HOST` (`https://akun.etnos.space` once §6 is done, or the new `workers.dev` URL until then), `ETNOS_PDS_HOSTNAME` (`akun.etnos.space`, §6), and optionally `ETNOS_MODEL_FAST` / `ETNOS_MODEL_BASE_URL`. The workflow still reads a variable under its older `STRATA_` name when the `ETNOS_` one is unset.

### 4. DNS cutover

Move or point `etnos.space` DNS on the new Cloudflare account:
- Attach Workers Custom Domains / Routes for `etnos.space/*` and `*.etnos.space/*` to `strata-preview`.
- Attach `akun.etnos.space/*` to `etnos-identity-host` as a route (§6 explains why a route and not a Custom Domain).

### 5. Post-cutover verification

```bash
curl -fsS https://etnos.space/health | jq .
curl -fsS -D - -o /dev/null https://etnos.space/v1/aksara/jadwal | grep -i x-etnos-edge-cache
curl -fsS https://etnos.space/v1/peta-kata/concepts | jq '.concepts | length'
curl -fsS https://akun.etnos.space/xrpc/com.atproto.server.describeServer | jq .did   # "did:web:akun.etnos.space"
```

### 6. The identity host on its own name (`akun.etnos.space`)

Until now the identity host answers on `etnos-identity-host.<subdomain>.workers.dev` and every account's DID document names that address. The host can run on `akun.etnos.space` instead; handles stay `<name>.etnos.space`. `packages/pds/test/host-custom-name.test.mjs` runs both cases below against the real host code.

**Why this name is safe.** `akun` is already in the shared reserved list (`RESERVED_LABELS` in `packages/pds/src/host/handles.ts`), which the host's sign-up and the Situs addresses both read, so nobody can hold the handle `akun.etnos.space` or a Situs at that address. The host serves its service only on the exact `PDS_HOSTNAME` and answers handle names only at `/.well-known/atproto-did`.

**Why a route and not a Custom Domain.** The web Worker holds the route `*.etnos.space/*` for Situs addresses, and a route wins over a Custom Domain on the same hostname, so a Custom Domain on `akun.etnos.space` would never be reached. A more specific route wins over the wildcard. The proxied wildcard record `*.etnos.space AAAA 100::` and Universal SSL already cover the name, so no DNS change is needed.

Steps, in one sitting, best right after the move to the new account:

1. In the zone `etnos.space`, add the Worker route `akun.etnos.space/*` → `etnos-identity-host`.
2. Set the GitHub variable `ETNOS_PDS_HOSTNAME` to `akun.etnos.space` and run the identity host deploy job. From this moment the host answers on the new name only; the `workers.dev` name answers *Unexpected host*.
3. Point every account's DID document at the new name, signed with each account's host rotation key (the handle and keys stay as they are; an account already pointing there is skipped, so the call can be repeated):

   ```bash
   curl -fsS -X POST https://akun.etnos.space/admin/accounts/service-endpoint \
     -H "Authorization: Bearer $OPERATOR_TOKEN" -H 'content-type: application/json' -d '{}' | jq .
   ```

   Every result should read `updated` or `already`. Run it again for any `failed`; `{"did": "did:plc:…"}` does one account.
4. Set the GitHub variable `ETNOS_ACCOUNT_HOST` to `https://akun.etnos.space` and run the ETNOS deploy job; the workflow adds the host to the node's OAuth host list.
5. Check: `curl -fsS https://akun.etnos.space/xrpc/com.atproto.server.describeServer` shows `did:web:akun.etnos.space`, `https://<handle>.etnos.space/.well-known/atproto-did` still gives the DID, and a test account can sign in to etnos.space.

What people notice: everyone signs in again, because sessions and OAuth grants were issued by the old name. Passwords and recovery codes keep working. **Passkeys are tied to the host name, so passkeys made on the `workers.dev` name stop working**; people sign in with their password and add a new passkey. Tell the alpha group before step 2. If the host had asked a relay to crawl it, ask again for the new name.

