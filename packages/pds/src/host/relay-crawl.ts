/**
 * Telling a relay about this host (com.atproto.sync.requestCrawl). ETNOS code (AGPL-3.0-only).
 *
 * A relay crawls a PDS only after being asked, and a relay that marked the host offline never retries on its
 * own. Both ways of asking, the operator route and the scheduled re-announce, do nothing unless the var
 * ETNOS_RELAY_CRAWL names the relay's host (for example bsky.network). It is unset in the committed config:
 * whether etnos.space accounts appear on the Bluesky network is the owner's decision.
 */
import type { HostEnv } from "./env.ts";
import { firehoseHub } from "./firehose.ts";

/** The configured relay host, or null when the switch is off or the value is not a plain host name. */
export function relayHost(env: Pick<HostEnv, "ETNOS_RELAY_CRAWL">): string | null {
	const value = (env.ETNOS_RELAY_CRAWL ?? "").trim().toLowerCase();
	return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value) ? value : null;
}

/** One requestCrawl to the configured relay, naming this host. */
export async function requestCrawl(env: HostEnv): Promise<{ relay: string; status: number } | null> {
	const relay = relayHost(env);
	if (!relay) return null;
	const response = await fetch(`https://${relay}/xrpc/com.atproto.sync.requestCrawl`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ hostname: env.PDS_HOSTNAME }),
		redirect: "manual",
		signal: AbortSignal.timeout(10_000),
	});
	await response.body?.cancel();
	return { relay, status: response.status };
}

/**
 * The scheduled re-announce: with the switch on and no relay subscribed to the firehose, ask again. A relay
 * that is connected is left alone, so a healthy host sends nothing.
 */
export async function reannounce(env: HostEnv): Promise<{ relay: string; status: number } | "off" | "connected"> {
	if (!relayHost(env)) return "off";
	const hub = firehoseHub(env);
	if (hub && (await hub.status()).subscribers > 0) return "connected";
	return (await requestCrawl(env)) ?? "off";
}
