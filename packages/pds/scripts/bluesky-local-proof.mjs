// A local run of what a Bluesky app and a relay do against the identity host, on the open-source workerd
// runtime (the one `wrangler dev` uses) with the built bundle. Every outbound request goes to one local
// server that plays the PLC directory (in memory), a stub AppView and a stub relay. Nothing reaches the
// Internet, no real account is used, and no real relay is told anything.
//
//   cd packages/pds && npm run build && node scripts/bluesky-local-proof.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeFirst } from "@atcute/cbor";
import { verifySignature } from "@atproto/crypto";
import { FakePlc, cfg } from "../test/host-harness.mjs";
import { selfHostConfig } from "./selfhost-config.mjs";

const workerd = (await import("workerd")).default.default;
const plc = new FakePlc();
const seen = { appview: [], relay: [] };
const decode = (part) => JSON.parse(Buffer.from(part, "base64url").toString());

// One local server for every outbound request, told apart by the Host header.
const egress = createServer(async (req, res) => {
	const chunks = [];
	for await (const c of req) chunks.push(c);
	const body = chunks.length ? Buffer.concat(chunks) : undefined;
	const host = (req.headers.host ?? "").split(":")[0];
	const reply = async (r) => {
		res.writeHead(r.status, Object.fromEntries(r.headers));
		res.end(Buffer.from(await r.arrayBuffer()));
	};
	if (host === "plc.test") return reply(await plc.handle(new Request(`https://plc.test${req.url}`, { method: req.method, headers: { "content-type": "application/json" }, body })));
	if (host === "appview.test") {
		const jwt = (req.headers.authorization ?? "").slice(7);
		const [h, p, sig] = jwt.split(".");
		const claims = decode(p);
		const key = plc.ops.get(claims.iss)?.at(-1)?.verificationMethods.atproto;
		const valid = !!key && (await verifySignature(key, new TextEncoder().encode(`${h}.${p}`), Buffer.from(sig, "base64url")));
		seen.appview.push({ path: req.url, claims, valid });
		return reply(Response.json({ feed: [], cursor: "uji" }));
	}
	if (host === "relay.test") {
		seen.relay.push({ path: req.url, body: JSON.parse(body?.toString() || "{}") });
		return reply(new Response(null, { status: 200 }));
	}
	return reply(new Response("unexpected egress " + host, { status: 400 }));
});
await new Promise((ok) => egress.listen(0, "127.0.0.1", ok));

const dir = mkdtempSync(join(tmpdir(), "bluesky-proof-"));
mkdirSync(join(dir, "data"));
const port = 20000 + Math.floor(Math.random() * 20000);
// The host's name is the loopback address, so a plain WebSocket client reaches it without a Host override.
const vars = { ...cfg.vars, PDS_HOSTNAME: "127.0.0.1", APPVIEW_DID: "did:web:appview.test", APPVIEW_URL: "https://appview.test", ETNOS_RELAY_CRAWL: "relay.test" };
writeFileSync(join(dir, "config.capnp"), selfHostConfig({ bundle: resolve("dist-host/worker.js"), storage: join(dir, "data"), port, plc: `127.0.0.1:${egress.address().port}`, vars, compatibilityDate: cfg.compatibility_date, configDir: dir }));
const child = spawn(workerd, ["serve", join(dir, "config.capnp"), "--experimental"], { stdio: ["ignore", "pipe", "pipe"] });
let log = "";
child.stdout.on("data", (d) => (log += d));
child.stderr.on("data", (d) => (log += d));

const base = `http://127.0.0.1:${port}`;
const https = { "x-forwarded-proto": "https" };
const call = async (path, { body, token, method } = {}) => {
	const r = await fetch(base + path, {
		method: method ?? (body === undefined ? "GET" : "POST"),
		headers: { ...https, ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const text = await r.text();
	let json = null;
	try {
		json = JSON.parse(text);
	} catch {}
	return { status: r.status, json, text };
};
const step = (name, ok, detail = "") => {
	console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
	if (!ok) process.exitCode = 1;
};

function subscribe(cursor) {
	const ws = new WebSocket(`ws://127.0.0.1:${port}/xrpc/com.atproto.sync.subscribeRepos${cursor === undefined ? "" : `?cursor=${cursor}`}`, { headers: https });
	ws.binaryType = "arraybuffer";
	const frames = [];
	ws.addEventListener("message", (e) => {
		const [header, rest] = decodeFirst(new Uint8Array(e.data));
		frames.push({ header, body: decodeFirst(rest)[0] });
	});
	const opened = new Promise((ok, fail) => {
		ws.addEventListener("open", ok);
		ws.addEventListener("error", fail);
	});
	const count = async (n) => {
		for (let i = 0; i < 100 && frames.length < n; i++) await new Promise((ok) => setTimeout(ok, 50));
		return frames.length >= n;
	};
	return { ws, frames, opened, count };
}

try {
	for (let i = 0; i < 100; i++) {
		try {
			await fetch(`${base}/health`, { headers: https });
			break;
		} catch {
			await new Promise((ok) => setTimeout(ok, 100));
		}
	}
	const described = await call("/xrpc/com.atproto.server.describeServer");
	step("describeServer answers, as the Bluesky app checks a custom provider", described.status === 200, described.json?.did);

	const invite = await call("/admin/invites", { body: { days: 1, note: "local proof" }, token: cfg.vars.OPERATOR_TOKEN });
	const account = await call("/xrpc/com.atproto.server.createAccount", { body: { handle: "uji-bluesky.people.test", password: "synthetic-password-uji", inviteCode: invite.json.code } });
	step("a synthetic account is created", account.status === 200, account.json?.did);
	const did = account.json.did;

	const made = await call("/xrpc/com.atproto.server.createAppPassword", { body: { name: "Bluesky (uji)" }, token: account.json.accessJwt });
	const session = await call("/xrpc/com.atproto.server.createSession", { body: { identifier: "uji-bluesky.people.test", password: made.json.password } });
	step("createSession with an app password", session.status === 200, decode(session.json.accessJwt.split(".")[1]).scope);
	const token = session.json.accessJwt;

	const relay = subscribe(0);
	await relay.opened;
	step("a relay subscribes and gets the new account's #identity, #account and #sync", await relay.count(3), relay.frames.map((f) => f.header.t).join(" "));

	const timeline = await call("/xrpc/app.bsky.feed.getTimeline?limit=20", { token });
	const hit = seen.appview.at(-1);
	step("getTimeline is proxied to the stub AppView", timeline.status === 200 && hit?.path.startsWith("/xrpc/app.bsky.feed.getTimeline"), timeline.text);
	step("the service JWT is the account's, for the AppView and the method, signed by its key", !!hit && hit.valid && hit.claims.iss === did && hit.claims.aud === "did:web:appview.test" && hit.claims.lxm === "app.bsky.feed.getTimeline" && hit.claims.exp - hit.claims.iat <= 60);

	const prefs = await call("/xrpc/app.bsky.actor.putPreferences", { body: { preferences: [{ $type: "app.bsky.actor.defs#adultContentPref", enabled: false }] }, token });
	step("preferences are kept on the host", prefs.status === 200 && (await call("/xrpc/app.bsky.actor.getPreferences", { token })).json.preferences.length === 1);

	const post = await call("/xrpc/com.atproto.repo.createRecord", { body: { repo: did, collection: "app.bsky.feed.post", record: { $type: "app.bsky.feed.post", text: "Uji lokal (data uji)", createdAt: new Date().toISOString() } }, token });
	step("a post is written with the app password", post.status === 200, post.json?.uri);
	step("the relay receives the #commit", await relay.count(4), `${relay.frames[3]?.header.t} seq ${relay.frames[3]?.body.seq}`);
	const last = relay.frames.at(-1).body.seq;
	relay.ws.close();

	await call("/xrpc/com.atproto.repo.createRecord", { body: { repo: did, collection: "app.bsky.feed.post", record: { $type: "app.bsky.feed.post", text: "Saat relay terputus (data uji)", createdAt: new Date().toISOString() } }, token });
	const again = subscribe(last);
	await again.opened;
	step("after a disconnect the cursor resumes with exactly the missed commit", (await again.count(1)) && again.frames.length === 1 && again.frames[0].body.seq === last + 1);
	again.ws.close();

	const future = subscribe(last + 50);
	await future.opened;
	await future.count(1);
	const closed = await new Promise((ok) => {
		if (future.ws.readyState === WebSocket.CLOSED) return ok(true);
		future.ws.addEventListener("close", () => ok(true));
		setTimeout(() => ok(false), 3000);
	});
	step("a future cursor gets FutureCursor and the socket closes", future.frames[0]?.body.error === "FutureCursor" && closed, JSON.stringify({ frames: future.frames.map((f) => f.body), closed, state: future.ws.readyState }));

	const crawl = await call("/admin/relay/request-crawl", { body: {}, token: cfg.vars.OPERATOR_TOKEN });
	step("with ETNOS_RELAY_CRAWL set, the operator route asks the stub relay to crawl", crawl.status === 200 && seen.relay.at(-1)?.body.hostname === "127.0.0.1", JSON.stringify(seen.relay.at(-1)));
} catch (error) {
	console.error(error, log);
	process.exitCode = 1;
} finally {
	child.kill("SIGTERM");
	egress.close();
	rmSync(dir, { recursive: true, force: true });
}
