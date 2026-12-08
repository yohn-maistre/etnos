// Unified AT handle / Situs namespace checks on the identity host (Wave B1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakePlc, call, domain, hostRuntime, invite, migrate, operator } from "./host-harness.mjs";

test("/host/handle-available reports free, reserved, active and deleted handles without leaking DID or status", async () => {
	const plc = new FakePlc();
	const mf = hostRuntime({ plc });
	try {
		await migrate(mf);
		// Free valid name.
		const free = await call(mf, "/host/handle-available?handle=pusaka");
		assert.equal(free.status, 200);
		assert.deepEqual(await free.json(), { ok: true, available: true, label: "pusaka", handle: `pusaka.${domain}` });

		// Reserved and invalid names.
		const reserved = await call(mf, "/host/handle-available?handle=admin");
		assert.equal(reserved.status, 200);
		assert.equal((await reserved.json()).available, false);
		const invalid = await call(mf, "/host/handle-available?handle=x");
		assert.equal(invalid.status, 200);
		assert.equal((await invalid.json()).ok, false);

		// Create an account and confirm /host/handle-available marks it taken without exposing did/status.
		const code = await invite(mf);
		const created = await call(mf, "/xrpc/com.atproto.server.createAccount", {
			body: { inviteCode: code, handle: `warga1.${domain}`, password: "synthetic-password-1" },
		});
		assert.equal(created.status, 200);
		const { did } = await created.json();

		const taken = await (await call(mf, "/host/handle-available?handle=warga1")).json();
		assert.equal(taken.available, false);
		assert.equal("did" in taken, false);
		assert.equal("status" in taken, false);

		// Deleted handles stay reserved forever so nobody else can reuse them.
		const del = await call(mf, "/xrpc/com.atproto.server.deleteAccount", { body: { did, password: "synthetic-password-1" } });
		assert.equal(del.status, 200);
		const afterDelete = await (await call(mf, "/host/handle-available?handle=warga1")).json();
		assert.equal(afterDelete.available, false);
	} finally {
		await mf.dispose();
	}
});

test("createAccount checks SITUS_ORIGIN, refuses Situs collisions and fails closed when unreachable", async () => {
	const plc = new FakePlc();
	const seen = [];
	let mode = "normal"; // "normal" | "outage" | "legacy-404"
	const situsHeld = new Set(["pusaka", "sanggar-tari"]);
	const mf = hostRuntime({
		plc,
		vars: { SITUS_ORIGIN: "https://situs.test" },
		outbound: async (request) => {
			const url = new URL(request.url);
			if (url.origin !== "https://situs.test") return null;
			seen.push(url.pathname + url.search);
			if (mode === "outage") return new Response("unavailable", { status: 503 });
			if (url.pathname === "/v1/situs/available") {
				if (mode === "legacy-404") return new Response("not found", { status: 404 });
				assert.equal(url.searchParams.get("scope"), "situs");
				const name = url.searchParams.get("name") ?? "";
				return Response.json({ ok: true, available: !situsHeld.has(name), label: name });
			}
			if (url.pathname.startsWith("/v1/situs/")) {
				const name = url.pathname.slice("/v1/situs/".length);
				return situsHeld.has(name) ? Response.json({ groupId: "g1", published: true }) : new Response("not found", { status: 404 });
			}
			return new Response("unexpected", { status: 404 });
		},
	});
	try {
		await migrate(mf);
		const code = await invite(mf);

		// Name held by a Situs is refused and does NOT consume the invite code.
		const refused = await call(mf, "/xrpc/com.atproto.server.createAccount", {
			body: { inviteCode: code, handle: `pusaka.${domain}`, password: "synthetic-password-1" },
		});
		assert.equal(refused.status, 400);
		assert.equal((await refused.json()).error, "HandleNotAvailable");

		// Fail-closed when ETNOS node check is unavailable.
		mode = "outage";
		const outage = await call(mf, "/xrpc/com.atproto.server.createAccount", {
			body: { inviteCode: code, handle: `bebas1.${domain}`, password: "synthetic-password-1" },
		});
		assert.equal(outage.status, 503);
		assert.equal((await outage.json()).error, "NamespaceCheckUnavailable");

		// Rolling-deploy fallback: /v1/situs/available 404 falls back to /v1/situs/:name.
		mode = "legacy-404";
		const legacyRefused = await call(mf, "/xrpc/com.atproto.server.createAccount", {
			body: { inviteCode: code, handle: `sanggar-tari.${domain}`, password: "synthetic-password-1" },
		});
		assert.equal(legacyRefused.status, 400);
		assert.equal((await legacyRefused.json()).error, "HandleNotAvailable");

		// Free name succeeds with the same still-unused invite code.
		mode = "normal";
		const ok = await call(mf, "/xrpc/com.atproto.server.createAccount", {
			body: { inviteCode: code, handle: `bebas1.${domain}`, password: "synthetic-password-1" },
		});
		assert.equal(ok.status, 200);
		assert.equal((await ok.json()).handle, `bebas1.${domain}`);
		assert.ok(seen.some((p) => p.includes("/v1/situs/available?name=pusaka&scope=situs")));
	} finally {
		await mf.dispose();
	}
});
