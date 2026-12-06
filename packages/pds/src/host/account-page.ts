/**
 * The account page (/akun): a member signs in with the account password and makes or revokes app passwords
 * for Bluesky apps. ETNOS code (AGPL-3.0-only). No scripts; forms only.
 *
 * The page session is a signed cookie (__Host-, HttpOnly, Secure, SameSite=Strict) that lasts 15 minutes and
 * names the account's session epoch, so deactivation, recovery or "sign out everywhere" ends it at once. Every
 * post from another site is refused by its Origin header. An app password never opens this page: only the account password does.
 */
import { b64url, equal, fromB64url, hmac } from "./crypto.ts";
import type { AccountRow } from "./directory.ts";
import { accountSigninPage, appPasswordsPage, messagePage, newAppPasswordPage } from "./pages.ts";
import { relayHost } from "./relay-crawl.ts";
import type { Host } from "./service.ts";

const COOKIE = "__Host-etnos_akun";
const TTL_MS = 15 * 60 * 1000;

function cookieValue(request: Request): string | null {
	for (const part of (request.headers.get("cookie") ?? "").split(";")) {
		const [k, ...v] = part.trim().split("=");
		if (k === COOKIE) return v.join("=");
	}
	return null;
}

async function key(host: Host) {
	return host.hostKey("account-page/v1");
}

async function issue(host: Host, row: AccountRow): Promise<string> {
	const body = b64url(new TextEncoder().encode(JSON.stringify({ did: row.did, sep: row.session_epoch, exp: Date.now() + TTL_MS })));
	return `${COOKIE}=${body}.${await hmac(await key(host), body)}; Path=/; Max-Age=${TTL_MS / 1000}; HttpOnly; Secure; SameSite=Strict`;
}

const cleared = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

/** The signed-in account, checked now: the signature, the expiry, the account still active, the epoch unchanged. */
async function signedIn(host: Host, request: Request): Promise<AccountRow | null> {
	const raw = cookieValue(request);
	const [body, mac] = raw?.split(".") ?? [];
	if (!body || !mac || !equal(mac, await hmac(await key(host), body))) return null;
	try {
		const value = JSON.parse(new TextDecoder().decode(fromB64url(body))) as { did?: unknown; sep?: unknown; exp?: unknown };
		if (typeof value.did !== "string" || typeof value.exp !== "number" || value.exp < Date.now()) return null;
		const row = await host.dir.byDid(value.did);
		return row?.did && row.status === "active" && row.session_epoch === value.sep ? row : null;
	} catch {
		return null;
	}
}

const withCookie = (response: Response, cookie: string) => {
	response.headers.append("set-cookie", cookie);
	return response;
};

const see = (location: string, cookie?: string) =>
	new Response(null, { status: 303, headers: { location, "cache-control": "no-store", ...(cookie ? { "set-cookie": cookie } : {}) } });

async function listPage(host: Host, row: AccountRow, values: { name?: string; privileged?: boolean; error?: string } = {}, status = 200) {
	const passwords = await host.account(row).listAppPasswords(row.did!);
	return appPasswordsPage(host.displayName, row.handle, host.env.PDS_HOSTNAME, !!relayHost(host.env), passwords, values, status);
}

/** Routes under /akun other than sign-up and recovery. Returns null for a path that is not one of them. */
export async function accountPage(host: Host, request: Request, path: string): Promise<Response | null> {
	const method = request.method;
	const routes = ["/akun", "/akun/masuk", "/akun/keluar", "/akun/sandi-aplikasi", "/akun/sandi-aplikasi/cabut"];
	if (!routes.includes(path)) return null;
	if (path === "/akun") {
		if (method !== "GET") return messagePage("Permintaan ditolak", "Halaman ini hanya bisa dibuka.", 405);
		const row = await signedIn(host, request);
		return row ? listPage(host, row) : accountSigninPage(host.displayName, host.env.HANDLE_DOMAIN, {});
	}
	if (method !== "POST") return messagePage("Permintaan ditolak", "Formulir ini harus dikirim dari halaman akun.", 405);
	const origin = request.headers.get("origin");
	if (origin && origin !== host.origin) return messagePage("Permintaan ditolak", "Formulir ini harus dikirim dari halaman akun.", 403);
	const form = await request.formData().catch(() => null);
	const get = (k: string) => {
		const v = form?.get(k);
		return typeof v === "string" ? v : "";
	};

	if (path === "/akun/keluar") return see("/akun", cleared);

	if (path === "/akun/masuk") {
		const typed = get("handle").trim().toLowerCase().replace(/^@/, "");
		const again = (error: string, status: number) => accountSigninPage(host.displayName, host.env.HANDLE_DOMAIN, { handle: typed, error }, status);
		if (!(await host.spend(request, "password", 30))) return again("Terlalu banyak percobaan dari jaringan ini. Coba lagi dalam 10 menit.", 429);
		const handle = typed.startsWith("did:") || typed.includes(".") ? typed : `${typed}.${host.env.HANDLE_DOMAIN}`;
		const row = typed ? await host.dir.resolve(typed.startsWith("did:") ? get("handle").trim() : handle) : null;
		if (!row?.did || row.status !== "active") return again("Nama akun atau kata sandi salah.", 401);
		const check = await host.account(row).checkPassword(row.did, get("password"));
		if (check.locked) return again("Terlalu banyak kata sandi yang salah untuk akun ini. Coba lagi dalam 10 menit.", 429);
		if (!check.ok) return again("Nama akun atau kata sandi salah.", 401);
		return see("/akun", await issue(host, row));
	}

	const row = await signedIn(host, request);
	if (!row) return withCookie(accountSigninPage(host.displayName, host.env.HANDLE_DOMAIN, { error: "Waktu masuk sudah habis. Masuk lagi." }, 401), cleared);
	const account = host.account(row);

	if (path === "/akun/sandi-aplikasi/cabut") {
		if (await account.revokeAppPassword(row.did!, get("name"))) await host.dir.audit(row.did!, "app-password.revoke", null, Date.now());
		return see("/akun");
	}

	const label = get("name").trim(), privileged = get("privileged") === "1";
	const made = await account.createAppPassword(row.did!, label, privileged);
	if (!made.ok) {
		const error =
			made.reason === "duplicate"
				? "Nama ini sudah dipakai untuk sandi aplikasi lain."
				: made.reason === "limit"
					? "Sandi aplikasi sudah terlalu banyak. Cabut yang tidak dipakai lagi."
					: "Isi nama sandi aplikasi, paling banyak 64 karakter.";
		return listPage(host, row, { name: label, privileged, error }, 400);
	}
	await host.dir.audit(row.did!, "app-password.create", null, Date.now());
	return newAppPasswordPage(host.displayName, made.name, made.password, host.env.PDS_HOSTNAME, !!relayHost(host.env));
}
