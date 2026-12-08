# Situs Subdomains and Own Domains

ETNOS serves published *Situs* pages at `<name>.etnos.space` and, optionally, on a lembaga's own hostname (such as `situs.lembaga.or.id`) through Cloudflare for SaaS. Both paths go through the same edge dispatcher in `src/situs/situs-dispatch.ts`, which keeps Situs pages strictly isolated from private content and the wider ETNOS API.

## How routing works

When `ETNOS_SITUS_SUBDOMAINS` is set to `"on"`, the web Worker (`strata-preview`) intercepts requests before the main app router:

1. **Zone subdomains (`<name>.etnos.space`)**
   - `www.etnos.space` redirects (`301`) to `https://etnos.space`.
   - `/.well-known/atproto-did` is forwarded to the identity host (`ETNOS_IDENTITY_HOST` / `ETNOS_ACCOUNT_HOST`), because AT handles and Situs names share one namespace (`packages/pds/src/host/handles.ts`).
   - Reserved names (such as `api`, `admin`, `akun`, `pds`, `situs`, `www`) and invalid labels return `404`.
   - `/` returns the published Situs HTML from `GET /v1/situs/<name>/page`, or `302` redirects to `https://etnos.space/groups/<id>` if the lembaga reserved the name but has not published yet.
2. **Custom hostnames (`situs.lembaga.or.id`)**
   - Unregistered external hosts fall through untouched (preserving legacy redirects).
   - Registered hostnames for a public lembaga serve `/` from `GET /v1/situs-host/<host>/page` with canonical `https://<host>/`, or `302` redirect to the lembaga page if unpublished.
   - If a lembaga turns private or disconnects its domain, the hostname immediately stops serving (`404`) even if its DNS CNAME still points to ETNOS.
3. **Strict asset allowlist (both paths)**
   - Only `GET` and `HEAD` are accepted (`405` otherwise).
   - Only `/`, `/situs/_/situs.css`, `/fonts/situs/<name>.woff2`, `/v1/media/<uuid>`, and `/v1/groups/<id>/logo` are served on Situs hosts.
   - Every other path (including `/v1/*` API routes, draft previews, and `/.well-known/*` on custom hostnames) returns `404`.

## 1. Enabling `*.etnos.space` subdomains

1. Verify `ETNOS_SITUS_SUBDOMAINS` is `"on"` in `wrangler.web.jsonc`.
2. In Cloudflare DNS for the `etnos.space` zone, add a proxied wildcard record (for example `AAAA` `*` -> `100::`, proxied) so every subdomain reaches Cloudflare's edge.
3. Attach the Worker routes in Cloudflare:
   - `etnos.space/*` -> `strata-preview`
   - `*.etnos.space/*` -> `strata-preview`
   - `akun.etnos.space/*` -> `etnos-identity-host` (more specific route wins over wildcard; see [fresh-cloudflare-migration.md](fresh-cloudflare-migration.md) §4 and §6)
4. Verify:
   ```bash
   curl -I https://www.etnos.space/
   curl -i https://admin.etnos.space/
   curl -i https://<published-situs>.etnos.space/
   curl -i https://<published-situs>.etnos.space/v1/communities
   ```
   Expected responses: `301` to `https://etnos.space/`, `404` on reserved names, `200` with `text/html` on a published Situs, and `404` on `/v1/communities`.

## 2. Enabling own domains (Cloudflare for SaaS)

Cloudflare for SaaS is included on Cloudflare Free and Pro plans (up to 100 custom hostnames). It terminates TLS certificates automatically for each lembaga's domain and routes traffic into `strata-preview`.

### One-time Cloudflare setup

1. In Cloudflare Dashboard for the `etnos.space` zone, create a proxied fallback origin record:
   - Type: `AAAA`, Name: `situs`, Content: `100::`, Proxy status: **Proxied**.
   - Confirm `*.etnos.space/*` (or an explicit `situs.etnos.space/*` route) routes to `strata-preview`.
2. Open **SSL/TLS -> Custom Hostnames**, enable Cloudflare for SaaS if prompted, and set the **Fallback Origin** to `situs.etnos.space`.
3. Create a scoped Cloudflare API Token under **My Profile -> API Tokens**:
   - Permission: `Zone -> SSL and Certificates -> Edit`
   - Permission: `Zone -> Custom Hostnames -> Edit`
   - Zone Resources: `Include -> Specific zone -> etnos.space`
4. Store the zone ID and token on `strata-preview`. Either set `ETNOS_CF_ZONE_ID` and `ETNOS_CF_CUSTOM_HOSTNAMES_TOKEN` as GitHub Actions repository secrets (synced automatically on deploy when both are non-empty) or set them directly via Wrangler:
   ```bash
   npx wrangler secret put ETNOS_CF_ZONE_ID --config wrangler.web.jsonc
   npx wrangler secret put ETNOS_CF_CUSTOM_HOSTNAMES_TOKEN --config wrangler.web.jsonc
   ```
   Optionally set `ETNOS_SITUS_CNAME_TARGET` in `wrangler.web.jsonc` if your fallback origin is not `situs.etnos.space`.

### Connecting a lembaga's domain

1. The node operator activates the lembaga's Situs (`situs_aktif`) in `/groups/<id>/situs`.
2. A steward (or the operator) enters the custom hostname (for example `situs.yayasan.or.id`) under **Domain sendiri** and saves. ETNOS validates the hostname (rejecting IP addresses, local hosts, `workers.dev`, and `*.etnos.space`), registers it via Cloudflare Custom Hostnames API (`src/situs/situs-domains.ts`), and shows the DNS records.
3. At the lembaga's DNS provider, add:
   - `CNAME` from `situs.yayasan.or.id` to `situs.etnos.space`.
   - If shown in the editor, the ownership `TXT` record (`_cf-custom-hostname...`) for immediate verification.
   - Note: a bare apex domain (such as `yayasan.or.id`) requires a DNS provider that supports CNAME flattening (for example Cloudflare DNS).
4. Click **Periksa status** in the Situs editor until the status badge changes to **Aktif**.
5. Verify from a terminal:
   ```bash
   curl -i https://situs.yayasan.or.id/
   curl -i https://situs.yayasan.or.id/v1/communities
   ```
   Expected: `200` HTML with `<link rel="canonical" href="https://situs.yayasan.or.id/">`, and `404` on `/v1/communities`.

## Turning subdomain dispatch off

Set `ETNOS_SITUS_SUBDOMAINS` to `"off"` in `wrangler.web.jsonc` and redeploy. Published Situs pages stay reachable at `https://etnos.space/situs/<name>`, and external hostnames stop routing through the dispatcher.
