#!/usr/bin/env node
// Copies every account blob from the old identity host to the new one over the operator routes
// (GET /admin/accounts/blobs, GET and PUT /admin/accounts/blob). Run it after the import, while the new
// host answers on its workers.dev name (docs/ops/cutover-2026-11-28.md, step 3). No R2 keys are needed.
// A blob already on the new host is skipped, so the script can be run again.
//
//   OLD_HOST=https://akun.etnos.space NEW_HOST=https://etnos-identity-host.<sub>.workers.dev \
//   OPERATOR_TOKEN_FILE=operator-token.txt node packages/pds/scripts/copy-identity-blobs-via-hosts.mjs
//
// ETNOS code (AGPL-3.0-only).
import { readFileSync } from "node:fs";

const OLD = process.env.OLD_HOST, NEW = process.env.NEW_HOST;
const file = process.env.OPERATOR_TOKEN_FILE;
if (!OLD || !NEW || !file) {
	console.error("Set OLD_HOST, NEW_HOST and OPERATOR_TOKEN_FILE (a file holding the operator token).");
	process.exit(2);
}
// The same token serves both hosts: wrangler.host.jsonc holds its SHA-256 as OPERATOR_TOKEN_SHA256.
const auth = { authorization: "Bearer " + readFileSync(file, "utf8").trim() };

const listed = await fetch(OLD + "/admin/accounts/blobs", { headers: auth });
if (!listed.ok) throw new Error(`listing on the old host: ${listed.status} ${await listed.text()}`);
const { blobs } = await listed.json();
let copied = 0, skipped = 0, failed = 0;
for (const b of blobs) {
	const q = "/admin/accounts/blob?key=" + encodeURIComponent(b.key);
	const got = await fetch(OLD + q, { headers: auth });
	if (!got.ok) { failed++; console.error(`read ${b.key}: ${got.status}`); continue; }
	const bytes = new Uint8Array(await got.arrayBuffer());
	if (bytes.byteLength !== b.size) { failed++; console.error(`read ${b.key}: ${bytes.byteLength} bytes, listed ${b.size}`); continue; }
	const put = await fetch(NEW + q, { method: "PUT", headers: { ...auth, "content-type": got.headers.get("content-type") ?? "application/octet-stream" }, body: bytes });
	if (put.status === 409) skipped++;
	else if (put.ok) copied++;
	else { failed++; console.error(`write ${b.key}: ${put.status} ${await put.text()}`); }
}
console.log(JSON.stringify({ listed: blobs.length, copied, skipped, failed }));
process.exit(failed ? 1 : 0);
