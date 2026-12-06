// What a relay and a Bluesky app read from the host: sync endpoints, blobs from an app-password session, and
// location metadata removed from uploads. Synthetic identities and synthetic image bytes only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCarWithRoot } from "@atproto/repo";
import { FakePlc, call, domain, hostRuntime, migrate, signup } from "./host-harness.mjs";
import { stripImageMetadata } from "../src/host/media.ts";

const persistDir = () => mkdtempSync(join(tmpdir(), "etnos-sync-"));
const enc = (s) => new TextEncoder().encode(s);
const cat = (...parts) => Buffer.concat(parts.map((p) => Buffer.from(p)));
const seg = (marker, payload) => cat([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff], payload);
const has = (bytes, text) => Buffer.from(bytes).includes(Buffer.from(text));

/** A synthetic JPEG: JFIF, an Exif segment with a GPS tag name, XMP with a location, a quantisation table, scan data. */
const JPEG = cat(
	[0xff, 0xd8],
	seg(0xe0, cat(enc("JFIF\0"), [1, 1, 0, 0, 1, 0, 1, 0, 0])),
	seg(0xe1, cat(enc("Exif\0\0"), enc("MM\0*GPSLatitude -3.9 GPSLongitude 136.4"))),
	seg(0xe1, cat(enc("http://ns.adobe.com/xap/1.0/\0"), enc("<x:xmpmeta>Wamena exif:GPSLatitude</x:xmpmeta>"))),
	seg(0xdb, new Uint8Array(65).fill(1)),
	seg(0xda, new Uint8Array(10).fill(2)),
	enc("SCANDATA"),
	[0xff, 0xd9],
);

test("image metadata: GPS and XMP leave JPEG, PNG and WebP files; pixels stay", () => {
	const jpeg = stripImageMetadata(new Uint8Array(JPEG));
	assert.ok(!has(jpeg, "GPS") && !has(jpeg, "Exif") && !has(jpeg, "xmpmeta"));
	assert.ok(has(jpeg, "JFIF") && has(jpeg, "SCANDATA"));
	assert.deepEqual([...jpeg.subarray(0, 2)], [0xff, 0xd8]);

	const chunk = (type, data) => cat([0, 0, 0, data.length].map((b, i) => (i === 3 ? data.length & 0xff : 0)), enc(type), data, [0, 0, 0, 0]);
	const png = cat([0x89], enc("PNG\r\n\x1a\n"), chunk("IHDR", new Uint8Array(13)), chunk("eXIf", enc("GPSLatitude")), chunk("iTXt", enc("XML:com.adobe.xmp GPS")), chunk("IDAT", enc("PIXELS")), chunk("IEND", new Uint8Array(0)));
	const cleanPng = stripImageMetadata(new Uint8Array(png));
	assert.ok(!has(cleanPng, "GPS") && has(cleanPng, "PIXELS") && has(cleanPng, "IEND"));

	const riff = (type, data) => {
		const size = Buffer.alloc(4);
		size.writeUInt32LE(data.length);
		return cat(enc(type), size, data, data.length % 2 ? [0] : []);
	};
	const body = cat(enc("WEBP"), riff("VP8X", cat([0x0c | 0x10], new Uint8Array(9))), riff("VP8 ", enc("PIXELS")), riff("EXIF", enc("GPSLatitude")), riff("XMP ", enc("GPS xmp")));
	const total = Buffer.alloc(4);
	total.writeUInt32LE(body.length);
	const webp = stripImageMetadata(new Uint8Array(cat(enc("RIFF"), total, body)));
	assert.ok(!has(webp, "GPS") && has(webp, "PIXELS"));
	assert.equal(Buffer.from(webp).readUInt32LE(4), webp.length - 8, "the RIFF size matches the file");
	assert.equal(webp[20] & 0x0c, 0, "the EXIF and XMP flags are cleared");
	assert.equal(webp[20] & 0x10, 0x10, "other flags stay");

	const other = enc("not an image");
	assert.equal(stripImageMetadata(other), other);
});

test("a Bluesky app session uploads an image and posts it; relays read the repository and the blob", async () => {
	const dir = persistDir(), mf = hostRuntime({ persist: dir, plc: new FakePlc() });
	try {
		await migrate(mf);
		const alice = await signup(mf, "alice");
		const made = await (await call(mf, "/xrpc/com.atproto.server.createAppPassword", { token: alice.accessJwt, body: { name: "Bluesky" } })).json();
		const app = (await (await call(mf, "/xrpc/com.atproto.server.createSession", { body: { identifier: `alice.${domain}`, password: made.password } })).json()).accessJwt;

		const uploaded = await mf.dispatchFetch("https://pds.test/xrpc/com.atproto.repo.uploadBlob", { method: "POST", headers: { authorization: `Bearer ${app}`, "content-type": "image/jpeg" }, body: JPEG });
		assert.equal(uploaded.status, 200, await uploaded.clone().text());
		const { blob } = await uploaded.json();
		assert.equal(blob.mimeType, "image/jpeg");
		assert.ok(blob.size < JPEG.length, "the stored file is the cleaned one");
		const posted = await call(mf, "/xrpc/com.atproto.repo.createRecord", {
			token: app,
			body: {
				repo: alice.did,
				collection: "app.bsky.feed.post",
				record: { $type: "app.bsky.feed.post", text: "Foto uji", createdAt: new Date().toISOString(), embed: { $type: "app.bsky.embed.images", images: [{ alt: "Gambar uji", image: blob }] } },
			},
		});
		assert.equal(posted.status, 200, await posted.clone().text());
		const cid = blob.ref.$link;
		const served = await call(mf, `/xrpc/com.atproto.sync.getBlob?did=${alice.did}&cid=${cid}`);
		assert.equal(served.status, 200);
		assert.equal(served.headers.get("content-type"), "image/jpeg");
		const bytes = new Uint8Array(await served.arrayBuffer());
		assert.ok(!has(bytes, "GPS") && has(bytes, "SCANDATA"), "no location in what the network fetches");
		assert.deepEqual((await (await call(mf, `/xrpc/com.atproto.sync.listBlobs?did=${alice.did}`)).json()).cids, [cid]);

		// What a relay reads.
		const latest = await (await call(mf, `/xrpc/com.atproto.sync.getLatestCommit?did=${alice.did}`)).json();
		assert.match(latest.rev, /^[a-z2-7]{13}$/);
		const repo = await call(mf, `/xrpc/com.atproto.sync.getRepo?did=${alice.did}`);
		assert.equal(repo.status, 200);
		const car = await readCarWithRoot(new Uint8Array(await repo.arrayBuffer()));
		assert.equal(car.root.toString(), latest.cid);
		const rkey = (await posted.json()).uri.split("/").pop();
		const record = await call(mf, `/xrpc/com.atproto.sync.getRecord?did=${alice.did}&collection=app.bsky.feed.post&rkey=${rkey}`);
		assert.equal(record.status, 200);
		assert.equal((await readCarWithRoot(new Uint8Array(await record.arrayBuffer()))).root.toString(), latest.cid);
		const listed = await (await call(mf, "/xrpc/com.atproto.sync.listRepos")).json();
		assert.deepEqual(listed.repos.map((r) => [r.did, r.head, r.rev, r.active]), [[alice.did, latest.cid, latest.rev, true]]);
		const status = await (await call(mf, `/xrpc/com.atproto.sync.getRepoStatus?did=${alice.did}`)).json();
		assert.deepEqual([status.did, status.active, status.rev], [alice.did, true, latest.rev]);
		const described = await (await call(mf, "/xrpc/com.atproto.server.describeServer")).json();
		assert.equal(described.did, "did:web:pds.test");
	} finally {
		await mf.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});
