/**
 * Service proxying for Bluesky apps (xrpc spec, "Service Proxying"). ETNOS code (AGPL-3.0-only); the
 * routing follows the reference PDS and the attributed Cirrus proxy (src/upstream/xrpc-proxy.ts), rewritten
 * for many accounts: the edge decides who is calling, the account object signs the inter-service JWT, and
 * a fixed policy decides which methods may leave this host and where they may go.
 *
 * Policy:
 * - app.bsky.* goes to the AppView and chat.bsky.* to the chat service when no atproto-proxy header is set;
 *   com.atproto.moderation.createReport goes to Bluesky's moderation service.
 * - With an atproto-proxy header ("did#service_id") the DID is resolved and its service entry used.
 * - Every other com.atproto.* method, including com.atproto.admin.*, and this host's own space.etnos.*
 *   methods never leave the host. Neither does anything aimed at this host or the handle domain.
 * - chat.bsky.* (direct messages) needs a full session, a privileged app password, or OAuth transition:chat.bsky.
 */
import { getAtprotoServiceEndpoint } from "@atcute/identity";
import { ScopeMissingError, permissionsFor } from "@getcirrus/oauth-provider";
import { DidResolver } from "../upstream/did-resolver";
import { WorkersDidCache } from "../upstream/did-cache";
import type { HostEnv } from "./env.ts";

export const NSID = /^[a-zA-Z]([a-zA-Z0-9-]{0,62})?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,62})?)+\.[a-zA-Z][a-zA-Z0-9]{0,62}$/;
const PROXY_HEADER = /^(did:(?:plc:[a-z2-7]{24}|web:[a-zA-Z0-9.%-]+(?::[a-zA-Z0-9._%-]+)*))#([a-zA-Z0-9_-]{1,64})$/;

/** Bluesky's moderation service, where reports go when the app names none (as on the reference PDS). */
export const BLUESKY_MODERATION_DID = "did:plc:ar7c4by46qjdydhdevvrndac";

/**
 * Methods that act on an account itself and must be called on its own PDS, never through a proxy or a
 * service token (the reference PDS's PROTECTED_METHODS, plus the rest of com.atproto.server).
 */
export const PROTECTED_METHODS = new Set([
	"com.atproto.admin.sendEmail",
	"com.atproto.identity.requestPlcOperationSignature",
	"com.atproto.identity.signPlcOperation",
	"com.atproto.identity.submitPlcOperation",
	"com.atproto.identity.updateHandle",
	"com.atproto.server.activateAccount",
	"com.atproto.server.confirmEmail",
	"com.atproto.server.createAppPassword",
	"com.atproto.server.deactivateAccount",
	"com.atproto.server.deleteAccount",
	"com.atproto.server.getAccountInviteCodes",
	"com.atproto.server.listAppPasswords",
	"com.atproto.server.requestAccountDelete",
	"com.atproto.server.requestEmailConfirmation",
	"com.atproto.server.requestEmailUpdate",
	"com.atproto.server.revokeAppPassword",
	"com.atproto.server.updateEmail",
]);

/** A method a service token may never name: the protected methods and anything administrative. */
export const neverDelegated = (lxm: string) => PROTECTED_METHODS.has(lxm) || lxm.startsWith("com.atproto.admin.") || lxm.startsWith("space.etnos.");

/** Direct messages: only full sessions, privileged app passwords and OAuth transition:chat.bsky. */
export const isPrivilegedMethod = (lxm: string) => lxm.startsWith("chat.bsky.");

export interface Services {
	appview: { did: string; url: string };
	chat: { did: string; url: string };
	moderationDid: string;
}

export function services(env: HostEnv): Services {
	return {
		appview: { did: env.APPVIEW_DID || "did:web:api.bsky.app", url: env.APPVIEW_URL || "https://api.bsky.app" },
		chat: { did: env.CHAT_DID || "did:web:api.bsky.chat", url: env.CHAT_URL || "https://api.bsky.chat" },
		moderationDid: env.MODERATION_DID || BLUESKY_MODERATION_DID,
	};
}

export type Route = { did: string; serviceId: string; url?: string };
export type Refusal = { status: number; error: string; message: string };

/**
 * Where a method may go, or why it may not. `url` is set for the configured AppView and chat service, which
 * are not resolved; any other route is resolved from its DID document.
 */
export function routeFor(env: HostEnv, lxm: string, header: string | null): Route | Refusal {
	if (!NSID.test(lxm)) return { status: 400, error: "InvalidRequest", message: "Invalid XRPC method" };
	// Methods of this host's own namespaces stay here: anything not implemented above is simply not available.
	if (lxm.startsWith("space.etnos.") || (lxm.startsWith("com.atproto.") && lxm !== "com.atproto.moderation.createReport"))
		return { status: 501, error: "MethodNotImplemented", message: "Not available on this host" };
	const s = services(env);
	if (header !== null) {
		const m = PROXY_HEADER.exec(header.trim());
		if (!m) return { status: 400, error: "InvalidRequest", message: "Invalid atproto-proxy header" };
		const [, did, serviceId] = m as unknown as [string, string, string];
		if (did === s.appview.did && serviceId === "bsky_appview") return { did, serviceId, url: s.appview.url };
		if (did === s.chat.did && serviceId === "bsky_chat") return { did, serviceId, url: s.chat.url };
		if (did === `did:web:${env.PDS_HOSTNAME}`) return { status: 400, error: "InvalidRequest", message: "This host does not proxy to itself" };
		return { did, serviceId };
	}
	if (lxm.startsWith("app.bsky.")) return { did: s.appview.did, serviceId: "bsky_appview", url: s.appview.url };
	if (lxm.startsWith("chat.bsky.")) return { did: s.chat.did, serviceId: "bsky_chat", url: s.chat.url };
	if (lxm === "com.atproto.moderation.createReport") return { did: s.moderationDid, serviceId: "atproto_labeler" };
	return { status: 501, error: "MethodNotImplemented", message: "Not available on this host" };
}

/** A proxy target must be plain HTTPS on a public name that is neither this host nor under the handle domain. */
export function targetAllowed(env: HostEnv, endpoint: string): URL | null {
	let url: URL;
	try {
		url = new URL(endpoint);
	} catch {
		return null;
	}
	const name = url.hostname.toLowerCase();
	if (url.protocol !== "https:" || url.username || url.password) return null;
	if (/^[0-9.]+$/.test(name) || name.includes(":") || name.startsWith("[") || name === "localhost" || name.endsWith(".localhost") || !name.includes(".")) return null;
	const own = [env.PDS_HOSTNAME, env.HANDLE_DOMAIN].map((h) => h.toLowerCase());
	if (own.some((h) => name === h || name.endsWith("." + h))) return null;
	return url;
}

let resolver: DidResolver | null = null;
let resolverPlc = "";
function didResolver(env: HostEnv): DidResolver {
	if (!resolver || resolverPlc !== env.PLC_URL) {
		let cache;
		try {
			cache = new WorkersDidCache();
		} catch {
			cache = undefined;
		}
		resolver = new DidResolver({ plcUrl: env.PLC_URL.replace(/\/+$/, ""), didCache: cache });
		resolverPlc = env.PLC_URL;
	}
	return resolver;
}

/** The service endpoint of a route, checked against targetAllowed. */
export async function endpointFor(env: HostEnv, route: Route): Promise<URL | Refusal> {
	if (route.url) return new URL(route.url);
	const doc = await didResolver(env).resolve(route.did);
	if (!doc) return { status: 400, error: "InvalidRequest", message: "Could not resolve the service DID" };
	const endpoint = getAtprotoServiceEndpoint(doc, { id: `#${route.serviceId}` as `#${string}` });
	const url = endpoint ? targetAllowed(env, endpoint) : null;
	if (!url) return { status: 400, error: "InvalidRequest", message: "The service is not reachable through this host" };
	return url;
}

/**
 * For app.bsky.feed.getFeed the token is addressed to the feed generator (aud its DID, lxm getFeedSkeleton),
 * so it can tell who is asking; the request still goes to the AppView. The generator's DID is read from the
 * feed record on its creator's PDS. Any failure falls back to the AppView audience.
 */
export async function feedGeneratorDid(env: HostEnv, feed: string | null): Promise<string | null> {
	const m = feed ? /^at:\/\/(did:[a-z]+:[a-zA-Z0-9._:%-]+)\/app\.bsky\.feed\.generator\/([a-zA-Z0-9._:~-]{1,512})$/.exec(feed) : null;
	if (!m) return null;
	try {
		const doc = await didResolver(env).resolve(m[1]!);
		const pds = doc ? getAtprotoServiceEndpoint(doc, { id: "#atproto_pds", type: "AtprotoPersonalDataServer" }) : undefined;
		const base = pds ? targetAllowed(env, pds) : null;
		if (!base) return null;
		const url = new URL("/xrpc/com.atproto.repo.getRecord", base);
		url.searchParams.set("repo", m[1]!);
		url.searchParams.set("collection", "app.bsky.feed.generator");
		url.searchParams.set("rkey", m[2]!);
		const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(3000) });
		if (!res.ok) return null;
		const did = ((await res.json()) as { value?: { did?: unknown } }).value?.did;
		return typeof did === "string" && /^did:(plc|web):[a-zA-Z0-9._:%-]+$/.test(did) ? did : null;
	} catch {
		return null;
	}
}

/** Whether an OAuth scope grants these methods at this audience (`did#service_id`). */
export function oauthAllows(scope: string, lxms: string[], aud: string): boolean {
	try {
		const perms = permissionsFor(scope);
		for (const lxm of lxms) perms.assertRpc({ lxm, aud });
		return true;
	} catch (error) {
		if (!(error instanceof ScopeMissingError)) console.warn("scope check failed:", error instanceof Error ? error.name : "error");
		return false;
	}
}

const FORWARD_REQUEST_HEADERS = ["accept", "accept-language", "content-type", "atproto-accept-labelers", "user-agent"];
const DROP_RESPONSE_HEADERS = ["set-cookie", "connection", "keep-alive", "transfer-encoding", "content-encoding", "content-length", "access-control-allow-origin", "access-control-allow-credentials"];

/**
 * Send the request on with the service JWT. Only a few request headers go along (never the caller's
 * authorization, cookies or addresses), and the answer comes back without cookies.
 */
export async function forward(request: Request, target: URL, jwt: string): Promise<Response> {
	const source = new URL(request.url);
	const url = new URL(source.pathname + source.search, target);
	const headers = new Headers();
	for (const name of FORWARD_REQUEST_HEADERS) {
		const value = request.headers.get(name);
		if (value) headers.set(name, value);
	}
	headers.set("authorization", `Bearer ${jwt}`);
	const init: RequestInit = { method: request.method, headers, redirect: "manual" };
	if (request.method === "POST") init.body = await request.arrayBuffer();
	let upstream: Response;
	try {
		upstream = await fetch(url, init);
	} catch {
		return Response.json({ error: "UpstreamFailure", message: "The service did not answer" }, { status: 502 });
	}
	const out = new Headers(upstream.headers);
	for (const name of DROP_RESPONSE_HEADERS) out.delete(name);
	return new Response(upstream.body, { status: upstream.status, headers: out });
}
