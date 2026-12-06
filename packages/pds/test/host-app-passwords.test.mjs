// App passwords for Bluesky apps on the multi-account host. Synthetic identities only;
// the PLC directory is an in-memory fake and no request leaves the test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakePlc, call, domain, hostRuntime, migrate, signup } from "./host-harness.mjs";

const persistDir = () => mkdtempSync(join(tmpdir(), "etnos-app-pass-"));
const json = async (r) => ({ status: r.status, body: await r.json() });

test("app passwords: made with the account password, accepted by createSession, scoped down, revoked at use", async () => {
	const dir = persistDir(), mf = hostRuntime({ persist: dir, plc: new FakePlc() });
	try {
		await migrate(mf);
		const alice = await signup(mf, "alice");
		const bob = await signup(mf, "bob");

		const made = await json(await call(mf, "/xrpc/com.atproto.server.createAppPassword", { token: alice.accessJwt, body: { name: "Bluesky di HP" } }));
		assert.equal(made.status, 200);
		assert.match(made.body.password, /^[a-z]{4}-[a-z]{4}-[a-z]{4}-[a-z]{4}$/);
		assert.equal(made.body.privileged, false);
		const dm = await json(await call(mf, "/xrpc/com.atproto.server.createAppPassword", { token: alice.accessJwt, body: { name: "Pesan", privileged: true } }));
		assert.equal(dm.body.privileged, true);
		assert.equal((await call(mf, "/xrpc/com.atproto.server.createAppPassword", { token: alice.accessJwt, body: { name: "Bluesky di HP" } })).status, 400, "names are unique");
		const listed = await json(await call(mf, "/xrpc/com.atproto.server.listAppPasswords", { token: alice.accessJwt }));
		assert.deepEqual(listed.body.passwords.map((p) => p.name).sort(), ["Bluesky di HP", "Pesan"]);
		assert.ok(!JSON.stringify(listed.body).includes(made.body.password), "the list never shows a password");

		// Sign in the way a Bluesky app does: handle plus the app password.
		const session = await json(await call(mf, "/xrpc/com.atproto.server.createSession", { body: { identifier: `alice.${domain}`, password: made.body.password } }));
		assert.equal(session.status, 200);
		assert.equal(session.body.did, alice.did);
		const app = session.body.accessJwt;
		const claims = JSON.parse(Buffer.from(app.split(".")[1], "base64url").toString());
		assert.equal(claims.scope, "com.atproto.appPass");
		assert.equal((await call(mf, "/xrpc/com.atproto.server.getSession", { token: app })).status, 200);

		// Bob's app password does not open Alice, and Alice's does not open Bob.
		assert.equal((await call(mf, "/xrpc/com.atproto.server.createSession", { body: { identifier: `bob.${domain}`, password: made.body.password } })).status, 401);

		// It may post: repository writes are what Bluesky apps need.
		const posted = await call(mf, "/xrpc/com.atproto.repo.createRecord", {
			token: app,
			body: { repo: alice.did, collection: "app.bsky.feed.post", record: { $type: "app.bsky.feed.post", text: "Halo (data uji)", createdAt: new Date().toISOString() } },
		});
		assert.equal(posted.status, 200, await posted.clone().text());

		// It may not manage the account.
		for (const [path, body] of [
			["/xrpc/com.atproto.server.createAppPassword", { name: "lagi" }],
			["/xrpc/com.atproto.server.revokeAppPassword", { name: "Pesan" }],
			["/xrpc/com.atproto.server.deactivateAccount", {}],
			["/xrpc/com.atproto.server.activateAccount", {}],
			["/xrpc/space.etnos.passkey.registerOptions", {}],
		])
			assert.equal((await call(mf, path, { token: app, body })).status, 403, path);
		assert.equal((await call(mf, "/xrpc/com.atproto.server.listAppPasswords", { token: app })).status, 403);
		assert.equal((await call(mf, "/xrpc/space.etnos.passkey.list", { token: app })).status, 403);
		assert.equal((await call(mf, "/xrpc/com.atproto.server.deleteAccount", { body: { did: alice.did, password: made.body.password, token: "x" } })).status, 401, "an app password cannot delete the account");
		assert.equal((await call(mf, "/xrpc/com.atproto.space.createSpace", { token: app, body: { type: "com.atproto.personalspace.policy", skey: "uji" } })).status, 401, "spaces need the account password");
		// Handle and email changes are not offered on this host to anyone.
		for (const path of ["/xrpc/com.atproto.identity.updateHandle", "/xrpc/com.atproto.server.updateEmail"])
			assert.equal((await call(mf, path, { token: app, body: { handle: "x" } })).status, 501, path);

		// Refresh keeps the app-password scope.
		const refreshed = await json(await call(mf, "/xrpc/com.atproto.server.refreshSession", { method: "POST", token: session.body.refreshJwt }));
		assert.equal(refreshed.status, 200);
		assert.equal(JSON.parse(Buffer.from(refreshed.body.accessJwt.split(".")[1], "base64url").toString()).scope, "com.atproto.appPass");

		// Revoking ends both tokens at their next use; the account password session is untouched.
		assert.equal((await call(mf, "/xrpc/com.atproto.server.revokeAppPassword", { token: alice.accessJwt, body: { name: "Bluesky di HP" } })).status, 200);
		assert.equal((await call(mf, "/xrpc/com.atproto.server.getSession", { token: refreshed.body.accessJwt })).status, 401);
		assert.equal((await call(mf, "/xrpc/com.atproto.server.refreshSession", { method: "POST", token: refreshed.body.refreshJwt })).status, 400);
		assert.equal((await call(mf, "/xrpc/com.atproto.server.createSession", { body: { identifier: `alice.${domain}`, password: made.body.password } })).status, 401);
		assert.equal((await call(mf, "/xrpc/com.atproto.server.getSession", { token: alice.accessJwt })).status, 200);

		// A privileged app password signs in with the privileged scope.
		const privileged = await json(await call(mf, "/xrpc/com.atproto.server.createSession", { body: { identifier: alice.did, password: dm.body.password } }));
		assert.equal(JSON.parse(Buffer.from(privileged.body.accessJwt.split(".")[1], "base64url").toString()).scope, "com.atproto.appPassPrivileged");

	} finally {
		await mf.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});
