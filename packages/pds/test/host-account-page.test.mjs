// The account page (/akun) where a member makes app passwords for Bluesky apps. Synthetic identities only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakePlc, call, domain, hostRuntime, migrate, origin, signup } from "./host-harness.mjs";

const persistDir = () => mkdtempSync(join(tmpdir(), "etnos-akun-"));
const cookieOf = (r) => (r.headers.get("set-cookie") ?? "").split(";")[0];

test("account page: the account password opens it, an app password does not; app passwords are made once and revoked", async () => {
	const dir = persistDir(), mf = hostRuntime({ persist: dir, plc: new FakePlc() });
	try {
		await migrate(mf);
		const alice = await signup(mf, "alice");
		const form = (path, fields, headers = {}) => call(mf, path, { form: fields, headers: { origin, ...headers } });

		const blank = await call(mf, "/akun");
		assert.equal(blank.status, 200);
		const blankHtml = await blank.text();
		assert.match(blankHtml, /Kelola akun/);
		assert.match(blank.headers.get("content-security-policy"), /default-src 'none'/);
		assert.ok(!/<script/i.test(blankHtml));

		assert.equal((await form("/akun/masuk", { handle: "alice", password: "salah-sekali" })).status, 401);
		const app = await (await call(mf, "/xrpc/com.atproto.server.createAppPassword", { token: alice.accessJwt, body: { name: "uji" } })).json();
		assert.equal((await form("/akun/masuk", { handle: "alice", password: app.password })).status, 401, "an app password never opens the account page");
		assert.equal((await form("/akun/masuk", { handle: "alice", password: alice.password }, { origin: "https://evil.test" })).status, 403);

		const signedIn = await form("/akun/masuk", { handle: "alice", password: alice.password });
		assert.equal(signedIn.status, 303);
		const setCookie = signedIn.headers.get("set-cookie");
		assert.match(setCookie, /^__Host-etnos_akun=/);
		assert.match(setCookie, /HttpOnly/);
		assert.match(setCookie, /SameSite=Strict/);
		const cookie = cookieOf(signedIn);

		const listHtml = await (await call(mf, "/akun", { headers: { cookie } })).text();
		assert.match(listHtml, new RegExp(`alice\\.${domain.replace(".", "\\.")}`));
		assert.match(listHtml, /<span class="name">uji<\/span>/);
		assert.match(listHtml, /penyedia hosting menjadi Kustom dan isi <strong>pds\.test<\/strong>/);
		assert.match(listHtml, /belum tampil di jaringan Bluesky/, "honest while the relay switch is off");

		// Make one; it is shown once and works in createSession.
		const made = await form("/akun/sandi-aplikasi", { name: "Bluesky di HP", privileged: "1" }, { cookie });
		assert.equal(made.status, 200);
		const madeHtml = await made.text();
		const password = /class="code">([a-z]{4}-[a-z]{4}-[a-z]{4}-[a-z]{4})</.exec(madeHtml)?.[1];
		assert.ok(password, "the new password is on the page");
		const session = await call(mf, "/xrpc/com.atproto.server.createSession", { body: { identifier: `alice.${domain}`, password } });
		assert.equal(session.status, 200);
		const after = await (await call(mf, "/akun", { headers: { cookie } })).text();
		assert.ok(!after.includes(password), "never shown again");
		assert.match(after, /Bisa membuka pesan langsung/);
		assert.equal((await form("/akun/sandi-aplikasi", { name: "Bluesky di HP" }, { cookie })).status, 400, "names are unique");

		// Revoke it.
		assert.equal((await form("/akun/sandi-aplikasi/cabut", { name: "Bluesky di HP" }, { cookie })).status, 303);
		assert.equal((await call(mf, "/xrpc/com.atproto.server.createSession", { body: { identifier: `alice.${domain}`, password } })).status, 401);

		// Without the cookie, or with a forged one, nothing changes.
		assert.equal((await form("/akun/sandi-aplikasi", { name: "lain" })).status, 401);
		const forged = cookie.replace(/.$/, (c) => (c === "a" ? "b" : "a"));
		assert.equal((await form("/akun/sandi-aplikasi", { name: "lain" }, { cookie: forged })).status, 401);
		// Deactivation ends the page session at once.
		await call(mf, "/xrpc/com.atproto.server.deactivateAccount", { token: alice.accessJwt, body: {} });
		assert.match(await (await call(mf, "/akun", { headers: { cookie } })).text(), /action="\/akun\/masuk"/);
		// Sign-out clears the cookie.
		assert.match((await form("/akun/keluar", {}, { cookie })).headers.get("set-cookie"), /Max-Age=0/);
	} finally {
		await mf.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});
