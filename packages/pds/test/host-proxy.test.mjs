// Service proxy for Bluesky apps on the multi-account host. Every service is a local stub reached through
// Miniflare's outbound hook (appview.test, chat.test and others); no request leaves the test, and no real
// Bluesky service or account is used. Synthetic identities only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifySignature } from "@atproto/crypto";
import { FakePlc, call, domain, hostRuntime, migrate, signup } from "./host-harness.mjs";

const persistDir = () => mkdtempSync(join(tmpdir(), "etnos-proxy-"));
const vars = {
	APPVIEW_DID: "did:web:appview.test",
	APPVIEW_URL: "https://appview.test",
	CHAT_DID: "did:web:chat.test",
	CHAT_URL: "https://chat.test",
	MODERATION_DID: "did:web:mod.test",
};
const didDoc = (serviceId, id, type, endpoint) => ({ "@context": ["https://www.w3.org/ns/did/v1"], id, service: [{ id: `#${serviceId}`, type, serviceEndpoint: endpoint }] });
const docs = {
	"svc.test": didDoc("svc", "did:web:svc.test", "Service", "https://svc.test"),
	"loop.test": didDoc("svc", "did:web:loop.test", "Service", "https://pds.test"),
	"handles.test": didDoc("svc", "did:web:handles.test", "Service", "https://x.people.test"),
	"plain.test": didDoc("svc", "did:web:plain.test", "Service", "http://plain.test"),
	"mod.test": didDoc("atproto_labeler", "did:web:mod.test", "AtprotoLabeler", "https://mod.test"),
	"feeds.test": didDoc("atproto_pds", "did:web:feeds.test", "AtprotoPersonalDataServer", "https://feedpds.test"),
};

function stubs() {
	const seen = [];
	const outbound = async (request) => {
		const url = new URL(request.url);
		if (url.pathname === "/.well-known/did.json" && docs[url.hostname]) return Response.json(docs[url.hostname]);
		if (url.hostname === "feedpds.test" && url.pathname === "/xrpc/com.atproto.repo.getRecord")
			return Response.json({ uri: "at://did:web:feeds.test/app.bsky.feed.generator/uji", cid: "bafy", value: { did: "did:web:gen.test" } });
		if (["appview.test", "chat.test", "svc.test", "mod.test"].includes(url.hostname)) {
			seen.push({ host: url.hostname, path: url.pathname, search: url.search, method: request.method, headers: Object.fromEntries(request.headers), body: request.method === "POST" ? await request.text() : null });
			return Response.json({ ok: true, from: url.hostname }, { headers: { "set-cookie": "tracker=1", "x-upstream": "yes" } });
		}
		return null;
	};
	return { seen, outbound };
}

const decode = (part) => JSON.parse(Buffer.from(part, "base64url").toString());

async function verifyServiceJwt(plc, did, header) {
	assert.match(header, /^Bearer /);
	const jwt = header.slice(7);
	const [h, p, sig] = jwt.split(".");
	const signingKey = plc.ops.get(did).at(-1).verificationMethods.atproto;
	assert.equal(await verifySignature(signingKey, new TextEncoder().encode(`${h}.${p}`), Buffer.from(sig, "base64url")), true, "signed with the account's signing key");
	return { header: decode(h), claims: decode(p) };
}

test("service proxy: Bluesky calls reach the AppView with a signed service JWT, and nothing else leaves the host", async () => {
	const dir = persistDir(), plc = new FakePlc(), { seen, outbound } = stubs();
	const mf = hostRuntime({ persist: dir, plc, vars, outbound });
	try {
		await migrate(mf);
		const alice = await signup(mf, "alice");

		// A timeline read, as the Bluesky app sends it.
		const timeline = await call(mf, "/xrpc/app.bsky.feed.getTimeline?limit=30", {
			token: alice.accessJwt,
			headers: { "atproto-proxy": "did:web:appview.test#bsky_appview", "atproto-accept-labelers": "did:plc:ar7c4by46qjdydhdevvrndac", cookie: "session=secret", "x-forwarded-for": "203.0.113.9" },
		});
		assert.equal(timeline.status, 200);
		assert.deepEqual(await timeline.json(), { ok: true, from: "appview.test" });
		assert.equal(timeline.headers.get("set-cookie"), null, "cookies from a service never reach the client");
		const hit = seen.pop();
		assert.equal(hit.path, "/xrpc/app.bsky.feed.getTimeline");
		assert.equal(hit.search, "?limit=30");
		assert.equal(hit.headers["atproto-accept-labelers"], "did:plc:ar7c4by46qjdydhdevvrndac");
		for (const name of ["cookie", "x-forwarded-for", "atproto-proxy", "cf-connecting-ip"]) assert.equal(hit.headers[name], undefined, name);
		assert.ok(!hit.headers.authorization.includes(alice.accessJwt), "the caller's own token is never forwarded");
		const { header, claims } = await verifyServiceJwt(plc, alice.did, hit.headers.authorization);
		assert.equal(header.alg, "ES256K");
		assert.equal(claims.iss, alice.did);
		assert.equal(claims.aud, "did:web:appview.test");
		assert.equal(claims.lxm, "app.bsky.feed.getTimeline");
		assert.ok(claims.exp - claims.iat <= 60 && claims.exp > Date.now() / 1000, "a short expiry");
		assert.match(claims.jti, /^[0-9a-f]{32}$/);

		// Without a header app.bsky.* still goes to the AppView; a procedure carries its body.
		const follow = await call(mf, "/xrpc/app.bsky.graph.muteActor", { token: alice.accessJwt, body: { actor: "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa" } });
		assert.equal(follow.status, 200);
		assert.equal(seen.at(-1).body, JSON.stringify({ actor: "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa" }));

		// Reports go to the moderation service, resolved from its DID document.
		await call(mf, "/xrpc/com.atproto.moderation.createReport", { token: alice.accessJwt, body: { reasonType: "com.atproto.moderation.defs#reasonSpam", subject: { $type: "com.atproto.admin.defs#repoRef", did: alice.did } } });
		const report = seen.pop();
		assert.equal(report.host, "mod.test");
		assert.equal((await verifyServiceJwt(plc, alice.did, report.headers.authorization)).claims.aud, "did:web:mod.test");

		// Any other service named in the header is resolved from its DID document.
		await call(mf, "/xrpc/blue.example.getThing", { token: alice.accessJwt, headers: { "atproto-proxy": "did:web:svc.test#svc" } });
		const other = seen.pop();
		assert.equal(other.host, "svc.test");
		assert.equal((await verifyServiceJwt(plc, alice.did, other.headers.authorization)).claims.aud, "did:web:svc.test");

		// getFeed: the token is addressed to the feed generator, the request still goes to the AppView.
		await call(mf, `/xrpc/app.bsky.feed.getFeed?feed=${encodeURIComponent("at://did:web:feeds.test/app.bsky.feed.generator/uji")}`, { token: alice.accessJwt });
		const feed = seen.pop();
		assert.equal(feed.host, "appview.test");
		const feedClaims = (await verifyServiceJwt(plc, alice.did, feed.headers.authorization)).claims;
		assert.equal(feedClaims.aud, "did:web:gen.test");
		assert.equal(feedClaims.lxm, "app.bsky.feed.getFeedSkeleton");

		// Someone else's handle (a mention) and someone else's record (a thread gate) are public reads at the
		// AppView, sent with no credentials. This host's own names are answered here only.
		assert.deepEqual(await (await call(mf, `/xrpc/com.atproto.identity.resolveHandle?handle=alice.${domain}`)).json(), { did: alice.did });
		const mention = await call(mf, "/xrpc/com.atproto.identity.resolveHandle?handle=Orang-Lain.Example.Org", { token: alice.accessJwt, headers: { cookie: "session=secret" } });
		assert.equal(mention.status, 200);
		const asked = seen.pop();
		assert.deepEqual([asked.host, asked.path, asked.search], ["appview.test", "/xrpc/com.atproto.identity.resolveHandle", "?handle=Orang-Lain.Example.Org"]);
		assert.equal(asked.headers.authorization, undefined, "no token goes with a public read");
		assert.equal(asked.headers.cookie, undefined);
		assert.equal(mention.headers.get("set-cookie"), null);
		const gate = `/xrpc/com.atproto.repo.getRecord?repo=did:plc:${"z".repeat(24)}&collection=app.bsky.feed.threadgate&rkey=3kabc`;
		assert.equal((await call(mf, gate, { token: alice.accessJwt })).status, 200);
		const read = seen.pop();
		assert.equal(read.host, "appview.test");
		assert.equal(read.headers.authorization, undefined);
		const quiet = seen.length;
		assert.equal((await call(mf, `/xrpc/com.atproto.identity.resolveHandle?handle=belum-ada.${domain}`)).status, 400);
		assert.equal((await call(mf, `/xrpc/com.atproto.repo.getRecord?repo=belum-ada.${domain}&collection=app.bsky.feed.post&rkey=3kabc`)).status, 404);
		assert.equal((await call(mf, "/xrpc/com.atproto.identity.resolveHandle?handle=bukan_nama")).status, 400);
		assert.equal((await call(mf, "/xrpc/com.atproto.repo.getRecord?repo=did:web:pds.test&collection=app.bsky.feed.post&rkey=3kabc")).status, 404);
		assert.equal(seen.length, quiet, "names under this host never leave it");

		// Refusals: nothing leaves the host for these.
		const before = seen.length;
		const refused = [
			["/xrpc/com.atproto.admin.getAccountInfo?did=x", { "atproto-proxy": "did:web:appview.test#bsky_appview" }, 501],
			["/xrpc/com.atproto.admin.updateSubjectStatus", { "atproto-proxy": "did:web:svc.test#svc" }, 501],
			["/xrpc/com.atproto.server.requestEmailUpdate", { "atproto-proxy": "did:web:svc.test#svc" }, 501],
			["/xrpc/com.atproto.identity.signPlcOperation", { "atproto-proxy": "did:web:svc.test#svc" }, 501],
			["/xrpc/space.etnos.anything", { "atproto-proxy": "did:web:svc.test#svc" }, 501],
			["/xrpc/blue.example.getThing", { "atproto-proxy": "did:web:pds.test#atproto_pds" }, 400],
			["/xrpc/blue.example.getThing", { "atproto-proxy": "did:web:loop.test#svc" }, 400],
			["/xrpc/blue.example.getThing", { "atproto-proxy": "did:web:handles.test#svc" }, 400],
			["/xrpc/blue.example.getThing", { "atproto-proxy": "did:web:plain.test#svc" }, 400],
			["/xrpc/blue.example.getThing", { "atproto-proxy": "did:web:svc.test" }, 400],
			["/xrpc/blue.example.getThing", {}, 501],
		];
		for (const [path, headers, status] of refused) {
			const r = await call(mf, path, { token: alice.accessJwt, headers, ...(path.includes("?") || path.includes("get") ? {} : { body: {} }) });
			assert.equal(r.status, status, `${path} ${JSON.stringify(headers)}`);
		}
		assert.equal((await call(mf, "/xrpc/app.bsky.feed.getTimeline")).status, 401, "no proxy without a session");
		assert.equal(seen.length, before, "no refused call reached any service");

		// Preferences stay on this host, even with the AppView header the Bluesky app sends.
		const prefs = [
			{ $type: "app.bsky.actor.defs#savedFeedsPrefV2", items: [] },
			{ $type: "app.bsky.actor.defs#personalDetailsPref", birthDate: "1990-01-01T00:00:00.000Z" },
		];
		assert.equal((await call(mf, "/xrpc/app.bsky.actor.putPreferences", { token: alice.accessJwt, body: { preferences: prefs }, headers: { "atproto-proxy": "did:web:appview.test#bsky_appview" } })).status, 200);
		const got = await (await call(mf, "/xrpc/app.bsky.actor.getPreferences", { token: alice.accessJwt, headers: { "atproto-proxy": "did:web:appview.test#bsky_appview" } })).json();
		assert.deepEqual(got.preferences, prefs);
		assert.equal(seen.length, before, "preferences never reach the AppView");
		assert.equal((await call(mf, "/xrpc/app.bsky.actor.putPreferences", { token: alice.accessJwt, body: { preferences: [{ $type: "com.example.x" }] } })).status, 400);

		// An app password: no birth date, cannot set one, and other preferences keep it.
		const made = await (await call(mf, "/xrpc/com.atproto.server.createAppPassword", { token: alice.accessJwt, body: { name: "Bluesky" } })).json();
		const app = (await (await call(mf, "/xrpc/com.atproto.server.createSession", { body: { identifier: `alice.${domain}`, password: made.password } })).json()).accessJwt;
		const appPrefs = await (await call(mf, "/xrpc/app.bsky.actor.getPreferences", { token: app })).json();
		assert.deepEqual(appPrefs.preferences, [prefs[0]]);
		assert.equal((await call(mf, "/xrpc/app.bsky.actor.putPreferences", { token: app, body: { preferences: [prefs[1]] } })).status, 400);
		assert.equal((await call(mf, "/xrpc/app.bsky.actor.putPreferences", { token: app, body: { preferences: [{ $type: "app.bsky.actor.defs#adultContentPref", enabled: false }] } })).status, 200);
		const after = await (await call(mf, "/xrpc/app.bsky.actor.getPreferences", { token: alice.accessJwt })).json();
		assert.deepEqual(after.preferences.map((p) => p.$type).sort(), ["app.bsky.actor.defs#adultContentPref", "app.bsky.actor.defs#personalDetailsPref"]);

		// Direct messages: refused to a plain app password, allowed to a privileged one and to the full session.
		assert.equal((await call(mf, "/xrpc/chat.bsky.convo.listConvos", { token: app, headers: { "atproto-proxy": "did:web:chat.test#bsky_chat" } })).status, 403);
		assert.equal((await call(mf, "/xrpc/blue.example.x", { token: app, headers: { "atproto-proxy": "did:web:chat.test#bsky_chat" } })).status, 403);
		assert.equal(seen.length, before);
		const priv = await (await call(mf, "/xrpc/com.atproto.server.createAppPassword", { token: alice.accessJwt, body: { name: "Pesan", privileged: true } })).json();
		const privApp = (await (await call(mf, "/xrpc/com.atproto.server.createSession", { body: { identifier: `alice.${domain}`, password: priv.password } })).json()).accessJwt;
		assert.equal((await call(mf, "/xrpc/chat.bsky.convo.listConvos", { token: privApp, headers: { "atproto-proxy": "did:web:chat.test#bsky_chat" } })).status, 200);
		const chat = seen.pop();
		assert.equal(chat.host, "chat.test");
		assert.equal((await verifyServiceJwt(plc, alice.did, chat.headers.authorization)).claims.aud, "did:web:chat.test");
		assert.equal((await call(mf, "/xrpc/chat.bsky.convo.listConvos", { token: alice.accessJwt })).status, 200);
		seen.pop();

		// The plain app password proxies the AppView until it is revoked; then it stops at once.
		assert.equal((await call(mf, "/xrpc/app.bsky.notification.listNotifications", { token: app })).status, 200);
		seen.pop();
		await call(mf, "/xrpc/com.atproto.server.revokeAppPassword", { token: alice.accessJwt, body: { name: "Bluesky" } });
		assert.equal((await call(mf, "/xrpc/app.bsky.notification.listNotifications", { token: app })).status, 401);
		assert.equal(seen.length, before);

		// getServiceAuth follows the same rules.
		const sa = (q, token = alice.accessJwt) => call(mf, `/xrpc/com.atproto.server.getServiceAuth?${new URLSearchParams(q)}`, { token });
		const ok = await sa({ aud: "did:web:svc.test", lxm: "blue.example.getThing" });
		assert.equal(ok.status, 200);
		const tokenClaims = decode((await ok.json()).token.split(".")[1]);
		assert.deepEqual([tokenClaims.iss, tokenClaims.aud, tokenClaims.lxm], [alice.did, "did:web:svc.test", "blue.example.getThing"]);
		assert.ok(tokenClaims.exp - tokenClaims.iat <= 60);
		for (const lxm of ["com.atproto.server.createAppPassword", "com.atproto.admin.deleteAccount", "com.atproto.identity.updateHandle", "com.atproto.server.deactivateAccount"])
			assert.equal((await sa({ aud: "did:web:svc.test", lxm })).status, 400, lxm);
		assert.equal((await sa({ aud: "did:web:svc.test", lxm: "blue.example.x", exp: String(Math.floor(Date.now() / 1000) + 7200) })).status, 400);
		assert.equal((await sa({ aud: "https://svc.test", lxm: "blue.example.x" })).status, 400);
		assert.equal((await sa({ aud: "did:web:svc.test" }, privApp)).status, 400, "an app password must name a method");
		assert.equal((await sa({ aud: "did:web:svc.test" })).status, 200, "the full session may omit it, for a minute");
	} finally {
		await mf.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});
