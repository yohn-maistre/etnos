/**
 * Custom domains for Situs via Cloudflare for SaaS Custom Hostnames (Wave B2).
 *
 * Boundaries:
 * - Only external public FQDNs are accepted (never IPs, localhost, internal names, workers.dev, or names under our own zone).
 * - Remote Cloudflare mutations follow reconciliation rules: error 1406 (custom hostname already exists) looks up the
 *   existing hostname instead of blindly failing, and DELETE treats 404 as already removed.
 * - Credentials (ETNOS_CF_ZONE_ID + ETNOS_CF_CUSTOM_HOSTNAMES_TOKEN) never leave the server and are never returned.
 */
import { Fault } from '../core/core.ts'

export type CustomDomainStatus = 'pending' | 'active' | 'error'

export type CfCustomHostname = {
  id: string
  hostname: string
  status: CustomDomainStatus
  sslStatus: string
  txtName: string
  txtValue: string
  error: string
}

export type CfSaasClient = {
  create(hostname: string): Promise<CfCustomHostname>
  lookup(cfId: string | null, hostname: string): Promise<CfCustomHostname | null>
  remove(cfId: string): Promise<void>
}

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const TLD_LABEL = /^[a-z]{2,63}$/
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/

/** Validate and normalize a lembaga's own hostname (e.g. situs.sttk.ac.id or pusaka.or.id). */
export function checkCustomHostname(raw: unknown, zone = 'etnos.space'): { ok: true; hostname: string } | { ok: false; reason: string } {
  if (typeof raw !== 'string') return { ok: false, reason: 'Nama domain wajib diisi.' }
  let h = raw.trim().toLowerCase()
  h = h.replace(/^https?:\/\//, '').replace(/\/+$/, '').replace(/\.+$/, '')
  if (!h) return { ok: false, reason: 'Nama domain wajib diisi.' }
  if (h.length > 253) return { ok: false, reason: 'Nama domain terlalu panjang.' }
  if (/[\/\s:@?#]/.test(h)) return { ok: false, reason: 'Tulis nama domain saja, misalnya situs.lembaga.or.id.' }
  if (IPV4.test(h) || h.includes(':')) return { ok: false, reason: 'Gunakan nama domain, bukan alamat IP.' }
  const z = zone.toLowerCase()
  if (h === z || h.endsWith('.' + z)) return { ok: false, reason: `Domain sendiri tidak boleh memakai alamat di bawah ${z}.` }
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.workers.dev'))
    return { ok: false, reason: 'Gunakan domain publik milik lembaga.' }
  const labels = h.split('.')
  if (labels.length < 2) return { ok: false, reason: 'Domain harus memuat ekstensi, misalnya lembaga.or.id.' }
  for (const label of labels) {
    if (!HOST_LABEL.test(label)) return { ok: false, reason: 'Nama domain hanya boleh huruf kecil, angka, titik dan tanda hubung.' }
  }
  if (!TLD_LABEL.test(labels[labels.length - 1])) return { ok: false, reason: 'Ekstensi domain tidak valid.' }
  return { ok: true, hostname: h }
}

type CfRawResult = {
  id?: string
  hostname?: string
  status?: string
  verification_errors?: string[]
  ownership_verification?: { name?: string; value?: string; type?: string }
  ssl?: {
    status?: string
    validation_errors?: { message?: string }[]
    validation_records?: { txt_name?: string; txt_value?: string }[]
  }
}

function mapCfHostname(r: CfRawResult, fallbackHost: string): CfCustomHostname {
  const errs = [
    ...(Array.isArray(r.verification_errors) ? r.verification_errors : []),
    ...(Array.isArray(r.ssl?.validation_errors) ? r.ssl!.validation_errors!.map((e) => e?.message).filter((m): m is string => !!m) : []),
  ]
  const sslStatus = typeof r.ssl?.status === 'string' ? r.ssl.status : 'pending'
  const hostActive = r.status === 'active'
  const sslActive = sslStatus === 'active'
  const status: CustomDomainStatus = hostActive && sslActive ? 'active' : errs.length ? 'error' : 'pending'
  const txtName = r.ownership_verification?.name ?? r.ssl?.validation_records?.[0]?.txt_name ?? ''
  const txtValue = r.ownership_verification?.value ?? r.ssl?.validation_records?.[0]?.txt_value ?? ''
  return {
    id: r.id ?? '',
    hostname: (r.hostname ?? fallbackHost).toLowerCase(),
    status,
    sslStatus,
    txtName,
    txtValue,
    error: errs[0] ?? '',
  }
}

/** Cloudflare for SaaS Custom Hostnames v4 API adapter. */
export function cloudflareSaas(opts: { zoneId: string; apiToken: string; fetcher?: typeof fetch; apiBase?: string }): CfSaasClient {
  const fetcher = opts.fetcher ?? fetch
  const base = (opts.apiBase ?? 'https://api.cloudflare.com/client/v4').replace(/\/+$/, '')
  const endpoint = `${base}/zones/${encodeURIComponent(opts.zoneId)}/custom_hostnames`
  const headers = { authorization: `Bearer ${opts.apiToken}`, 'content-type': 'application/json', accept: 'application/json' }

  const findByHost = async (hostname: string): Promise<CfCustomHostname | null> => {
    const r = await fetcher(`${endpoint}?hostname=${encodeURIComponent(hostname)}`, { headers, signal: AbortSignal.timeout(8000) })
    const body = (await r.json().catch(() => null)) as { success?: boolean; result?: CfRawResult[] } | null
    if (!r.ok || !body?.success || !Array.isArray(body.result)) throw new Fault(502, 'Gagal memeriksa domain di Cloudflare.')
    const match = body.result.find((x) => x.hostname?.toLowerCase() === hostname.toLowerCase()) ?? body.result[0]
    return match ? mapCfHostname(match, hostname) : null
  }

  return {
    async create(hostname) {
      const r = await fetcher(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ hostname, ssl: { method: 'http', type: 'dv', settings: { min_tls_version: '1.2' } } }),
        signal: AbortSignal.timeout(8000),
      })
      const body = (await r.json().catch(() => null)) as { success?: boolean; result?: CfRawResult; errors?: { code?: number; message?: string }[] } | null
      if (r.ok && body?.success && body.result?.id) return mapCfHostname(body.result, hostname)
      // Reconcile error 1406 (duplicate custom hostname) by reading the existing registration instead of failing blindly.
      if (body?.errors?.some((e) => e.code === 1406)) {
        const existing = await findByHost(hostname)
        if (existing) return existing
      }
      throw new Fault(502, body?.errors?.[0]?.message || 'Gagal mendaftarkan domain di Cloudflare.')
    },
    async lookup(cfId, hostname) {
      if (cfId) {
        const r = await fetcher(`${endpoint}/${encodeURIComponent(cfId)}`, { headers, signal: AbortSignal.timeout(8000) })
        if (r.status === 404) return findByHost(hostname)
        const body = (await r.json().catch(() => null)) as { success?: boolean; result?: CfRawResult } | null
        if (!r.ok || !body?.success || !body.result) throw new Fault(502, 'Gagal membaca status domain dari Cloudflare.')
        return mapCfHostname(body.result, hostname)
      }
      return findByHost(hostname)
    },
    async remove(cfId) {
      if (!cfId) return
      const r = await fetcher(`${endpoint}/${encodeURIComponent(cfId)}`, { method: 'DELETE', headers, signal: AbortSignal.timeout(8000) })
      if (r.status === 404 || r.ok) return
      throw new Fault(502, 'Gagal melepas domain dari Cloudflare.')
    },
  }
}
