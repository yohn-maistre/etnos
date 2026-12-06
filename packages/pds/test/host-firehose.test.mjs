// The host-wide firehose (subscribeRepos) and the relay switch, on the multi-account host. Synthetic
// identities only; the PLC directory is an in-memory fake, the relay is a local stub, and no request leaves
// the test. Nothing here calls a real relay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decode, decodeFirst, encode, fromBytes } from "@atcute/cbor";
import { verifySignature } from "@atproto/crypto";
import { readCarWithRoot } from "@atproto/repo";
import { FakePlc, call, hostRuntime, migrate, operator, origin, signup } from "./host-harness.mjs";

const persistDir = () => mkdtempSync(join(tmpdir(), "etnos-firehose-"));

/** A subscriber: frames decoded into { header, body }, with a helper that waits for n of them. */
async function subscribe(mf, cursor) {
	const query = cursor === undefined ? "" : `?cursor=${cursor}`;
	const res = await mf.dispatchFetch(`${origin}/xrpc/com.atproto.sync.subscribeRepos${query}`, { headers: { upgrade: "websocket" } });
	assert.equal(res.status, 101);
	const ws = res.webSocket;
	ws.accept();
	const frames = [];
	let closed = null;
	const waiters = [];
	const wake = () => waiters.splice(0).forEach((w) => w());
	ws.addEventListener("message", (event) => {
		const bytes = new Uint8Array(event.data);
		const [header, rest] = decodeFirst(bytes);
		const [body] = decodeFirst(rest);
		frames.push({ header, body });
		wake();
	});
	ws.addEventListener("close", (event) => {
		closed = event.code;
		wake();
	});
	const until = async (check, what) => {
		const deadline = Date.now() + 5000;
		while (!check()) {
			if (Date.now() > deadline) throw new Error("timed out waiting for " + what + "; got " + JSON.stringify(frames.map((f) => [f.header.t ?? f.header.op, f.body.seq])));
			await new Promise((resolve) => {
				waiters.push(resolve);
				setTimeout(resolve, 100);
			});
		}
	};
	return { ws, frames, closed: () => closed, count: (n) => until(() => frames.length >= n, `${n} frames`), isClosed: () => until(() => closed !== null, "close") };
}

const post = (did, text) => ({ repo: did, collection: "app.bsky.feed.post", record: { $type: "app.bsky.feed.post", text, createdAt: new Date().toISOString() } });
const bytesOf = (b) => (b instanceof Uint8Array ? b : fromBytes(b));

test("firehose: new accounts and commits reach subscribers in order, and a cursor resumes after a disconnect", async () => {
	const dir = persistDir(), plc = new FakePlc(), mf = hostRuntime({ persist: dir, plc });
	try {
		await migrate(mf);
		const alice = await signup(mf, "alice");
		assert.equal((await (await call(mf, "/health")).json()).firehose, true);

		// From the start of the log: the new account's #identity, #account and #sync.
		const first = await subscribe(mf, 0);
		await first.count(3);
		assert.deepEqual(first.frames.map((f) => f.header), [{ op: 1, t: "#identity" }, { op: 1, t: "#account" }, { op: 1, t: "#sync" }]);
		assert.deepEqual([first.frames[0].body.did, first.frames[0].body.handle], [alice.did, alice.handle]);
		assert.deepEqual([first.frames[1].body.did, first.frames[1].body.active], [alice.did, true]);
		const syncRev = first.frames[2].body.rev;
		assert.deepEqual(first.frames.map((f) => f.body.seq), [1, 2, 3]);

		// A post arrives live as a #commit with a CAR slice that verifies against the account's signing key.
		const made = await (await call(mf, "/xrpc/com.atproto.repo.createRecord", { token: alice.accessJwt, body: post(alice.did, "Halo jaringan (data uji)") })).json();
		await first.count(4);
		const commit = first.frames[3];
		assert.deepEqual(commit.header, { op: 1, t: "#commit" });
		assert.equal(commit.body.seq, 4);
		assert.equal(commit.body.repo, alice.did);
		assert.equal(commit.body.since, syncRev, "the diff follows the commit announced by #sync");
		assert.ok(commit.body.prevData, "prevData lets a relay invert the diff");
		assert.deepEqual(commit.body.ops.map((op) => [op.action, op.path]), [["create", `app.bsky.feed.post/${made.uri.split("/").pop()}`]]);
		const car = await readCarWithRoot(bytesOf(commit.body.blocks));
		assert.equal(car.root.toString(), made.commit.cid);
		const signingKey = plc.ops.get(alice.did).at(-1).verificationMethods.atproto;
		const { sig, ...unsigned } = decode(car.blocks.get(car.root));
		assert.equal(unsigned.did, alice.did);
		assert.equal(await verifySignature(signingKey, encode(unsigned), bytesOf(sig)), true, "the commit is signed by the account's key");
		const lastSeen = commit.body.seq;
		first.ws.close(1000);

		// While nobody listens, two more posts.
		await call(mf, "/xrpc/com.atproto.repo.createRecord", { token: alice.accessJwt, body: post(alice.did, "Kedua (data uji)") });
		await call(mf, "/xrpc/com.atproto.repo.createRecord", { token: alice.accessJwt, body: post(alice.did, "Ketiga (data uji)") });

		// Resuming from the last number seen gives exactly what was missed, in order, and the rev chain holds.
		const resumed = await subscribe(mf, lastSeen);
		await resumed.count(2);
		assert.deepEqual(resumed.frames.map((f) => [f.header.t, f.body.seq]), [["#commit", 5], ["#commit", 6]]);
		assert.equal(resumed.frames[0].body.since, commit.body.rev);
		assert.equal(resumed.frames[1].body.since, resumed.frames[0].body.rev);

		// A cursor from the future is refused and the socket closes.
		const future = await subscribe(mf, 999);
		await future.count(1);
		assert.deepEqual(future.frames[0].header, { op: -1 });
		assert.equal(future.frames[0].body.error, "FutureCursor");
		// The hub closes the socket right after this frame; Miniflare's test socket does not report a close that
		// happens before the client accepts, so the close itself is checked against wrangler dev (see the doc).
		future.ws.close(1000);

		// No cursor: live only.
		const live = await subscribe(mf);
		await call(mf, "/xrpc/com.atproto.server.deactivateAccount", { token: alice.accessJwt, body: {} });
		await live.count(1);
		assert.deepEqual([live.frames[0].header.t, live.frames[0].body.active, live.frames[0].body.status], ["#account", false, "deactivated"]);
		const status = await (await call(mf, `/xrpc/com.atproto.sync.getRepoStatus?did=${alice.did}`)).json();
		assert.deepEqual(status, { did: alice.did, active: false, status: "deactivated" });

		// Takedown, reinstatement and deletion are announced too.
		const bob = await signup(mf, "bob");
		await live.count(4);
		await call(mf, "/admin/accounts/takedown", { token: operator, body: { did: bob.did } });
		await live.count(5);
		assert.deepEqual([live.frames[4].body.did, live.frames[4].body.active, live.frames[4].body.status], [bob.did, false, "takendown"]);
		await call(mf, "/admin/accounts/reinstate", { token: operator, body: { did: bob.did } });
		await live.count(6);
		assert.equal(live.frames[5].body.active, true);
		await call(mf, "/xrpc/com.atproto.server.deleteAccount", { body: { did: bob.did, password: bob.password, token: "x" } });
		await live.count(7);
		assert.deepEqual([live.frames[6].body.did, live.frames[6].body.active, live.frames[6].body.status], [bob.did, false, "deleted"]);
		const seqs = live.frames.map((f) => f.body.seq);
		assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b), "sequence numbers only grow");

		// Not a WebSocket: refused.
		assert.equal((await call(mf, "/xrpc/com.atproto.sync.subscribeRepos")).status, 426);
		resumed.ws.close(1000);
		live.ws.close(1000);
	} finally {
		await mf.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("privacy boundary on the host: space records and failed writes never reach the firehose", async () => {
	const dir = persistDir(), plc = new FakePlc(), mf = hostRuntime({ persist: dir, plc });
	try {
		await migrate(mf);
		const ana = await signup(mf, "ana");
		const watcher = await subscribe(mf);
		const before = (await (await call(mf, "/admin/relay", { token: operator })).json()).firehose.latestSeq;

		// A private space and a record in it.
		const created = await call(mf, "/xrpc/com.atproto.space.createSpace", { token: ana.accessJwt, body: { spaceType: "space.etnos.komunitas", skey: "privat", policy: { $type: "com.atproto.personalspace.policy" } } });
		assert.equal(created.status, 200, await created.clone().text());
		const space = (await created.json()).space;
		const secret = "Catatan rahasia komunitas privat (data uji)";
		const wrote = await call(mf, "/xrpc/com.atproto.space.createRecord", { token: ana.accessJwt, body: { space, repo: ana.did, collection: "space.etnos.catatan", record: { $type: "space.etnos.catatan", text: secret, createdAt: new Date().toISOString() } } });
		assert.equal(wrote.status, 200, await wrote.clone().text());
		// A write that is refused (another account's repo) leaves nothing either.
		const bob = await signup(mf, "bob");
		await watcher.count(3);
		assert.notEqual((await call(mf, "/xrpc/com.atproto.repo.createRecord", { token: bob.accessJwt, body: post(ana.did, secret) })).status, 200);

		const after = (await (await call(mf, "/admin/relay", { token: operator })).json()).firehose.latestSeq;
		assert.equal(after, before + 3, "only Bob's sign-up (#identity, #account, #sync) was sequenced");
		assert.ok(watcher.frames.every((f) => f.body.did === bob.did), "nothing about Ana's space reached a subscriber");
		const everything = await subscribe(mf, 0);
		await everything.count(6);
		for (const f of everything.frames) {
			const raw = JSON.stringify(f.body, (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("latin1") : v));
			assert.ok(!raw.includes(secret) && !raw.includes("space.etnos.catatan"), "the stored log holds no space record");
		}
		watcher.ws.close(1000);
		everything.ws.close(1000);
	} finally {
		await mf.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("relay switch: requestCrawl is refused while ETNOS_RELAY_CRAWL is unset and refused to non-operators", async () => {
	const relayCalls = [];
	const outbound = async (request) => {
		const url = new URL(request.url);
		if (url.hostname === "relay.test") {
			relayCalls.push({ path: url.pathname, body: await request.json() });
			return new Response(null, { status: 200 });
		}
		return null;
	};
	for (const relay of [undefined, "relay.test"]) {
		const dir = persistDir(), plc = new FakePlc();
		const mf = hostRuntime({ persist: dir, plc, outbound, vars: relay ? { ETNOS_RELAY_CRAWL: relay } : {} });
		try {
			await migrate(mf);
			const alice = await signup(mf, "alice");
			// Never for a member's session, nor without a token.
			assert.equal((await call(mf, "/admin/relay/request-crawl", { token: alice.accessJwt, body: {} })).status, 401);
			assert.equal((await call(mf, "/admin/relay/request-crawl", { body: {} })).status, 401);
			const worker = await mf.getWorker();
			if (!relay) {
				const r = await call(mf, "/admin/relay/request-crawl", { token: operator, body: {} });
				assert.equal(r.status, 409);
				assert.equal((await r.json()).error, "RelayCrawlOff");
				await worker.scheduled({ cron: "41 */6 * * *" });
				assert.equal(relayCalls.length, 0, "no relay hears of the host while the switch is off");
				assert.equal((await (await call(mf, "/admin/relay", { token: operator })).json()).relay, null);
				continue;
			}
			const r = await call(mf, "/admin/relay/request-crawl", { token: operator, body: {} });
			assert.equal(r.status, 200);
			assert.deepEqual(relayCalls.pop(), { path: "/xrpc/com.atproto.sync.requestCrawl", body: { hostname: "pds.test" } });
			// The scheduled re-announce asks only while no relay is subscribed.
			await worker.scheduled({ cron: "41 */6 * * *" });
			await new Promise((resolve) => setTimeout(resolve, 200));
			assert.equal(relayCalls.length, 1);
			relayCalls.pop();
			const relayConnection = await subscribe(mf);
			await worker.scheduled({ cron: "41 */6 * * *" });
			await new Promise((resolve) => setTimeout(resolve, 200));
			assert.equal(relayCalls.length, 0, "a connected relay is left alone");
			relayConnection.ws.close(1000);
		} finally {
			await mf.dispose();
			rmSync(dir, { recursive: true, force: true });
		}
	}
});
