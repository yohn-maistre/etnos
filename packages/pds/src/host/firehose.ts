/**
 * The host-wide firehose (com.atproto.sync.subscribeRepos) for many accounts. ETNOS code (AGPL-3.0-only).
 *
 * Each account object sequences its own events (the attributed Cirrus sequencer) and forwards them here
 * through an outbox with a marker (account-do.ts), so a failed forward is retried, never lost, and never
 * reordered for one account. This object gives every event one host-wide sequence number, keeps a bounded
 * log (the newest KEEP_EVENTS events, at most KEEP_MS old) for cursors, and holds the relays' WebSockets
 * with the Hibernation API, so an idle socket costs nothing on the Free plan. Nothing here polls.
 *
 * Only an account's public repository reaches its sequencer. Space records (spaces.ts) have their own store
 * and never come here.
 */
import { DurableObject } from "cloudflare:workers";
import { decode, encode } from "@atcute/cbor";
import type { HostEnv } from "./env.ts";

export const KEEP_EVENTS = 10_000;
export const KEEP_MS = 72 * 3600 * 1000;
const MAX_SUBSCRIBERS = 25;
const BATCH = 500;

export type EventType = "commit" | "identity" | "sync" | "account";
/** One event as an account object stored it: its own sequence number, kind, and DAG-CBOR body without `seq`. */
export interface ForwardedEvent {
	localSeq: number;
	type: EventType;
	payload: Uint8Array;
}

export function firehoseHub(env: Pick<HostEnv, "FIREHOSE">) {
	return env.FIREHOSE ? env.FIREHOSE.get(env.FIREHOSE.idFromName("firehose")) : null;
}

const frame = (header: Record<string, unknown>, body: Record<string, unknown>) => {
	const h = encode(header), b = encode(body);
	const out = new Uint8Array(h.length + b.length);
	out.set(h, 0);
	out.set(b, h.length);
	return out;
};
const errorFrame = (error: string, message: string) => frame({ op: -1 }, { error, message });
const infoFrame = (name: string, message: string) => frame({ op: 1, t: "#info" }, { name, message });

export class HostFirehoseDurableObject extends DurableObject<HostEnv> {
	private ready = false;

	private schema(): SqlStorage {
		const sql = this.ctx.storage.sql;
		if (!this.ready) {
			sql.exec(`CREATE TABLE IF NOT EXISTS fh_events (
				seq INTEGER PRIMARY KEY, did TEXT NOT NULL, type TEXT NOT NULL, payload BLOB NOT NULL, at INTEGER NOT NULL)`);
			sql.exec(`CREATE INDEX IF NOT EXISTS fh_events_at ON fh_events(at)`);
			// The newest sequence number ever given, kept apart from the log so pruning never lowers it.
			sql.exec(`CREATE TABLE IF NOT EXISTS fh_head (id INTEGER PRIMARY KEY CHECK (id = 1), seq INTEGER NOT NULL)`);
			sql.exec(`INSERT OR IGNORE INTO fh_head VALUES (1, 0)`);
			// The last account-local sequence number taken from each account, so a repeated forward is ignored.
			sql.exec(`CREATE TABLE IF NOT EXISTS fh_sources (did TEXT PRIMARY KEY, local_seq INTEGER NOT NULL)`);
			this.ready = true;
		}
		return sql;
	}

	private head(sql: SqlStorage): number {
		return sql.exec<{ seq: number }>("SELECT seq FROM fh_head WHERE id = 1").one().seq;
	}

	/** Store events in order, give each the next host-wide number, prune the log, then send them to every subscriber. */
	private store(rows: { did: string; type: EventType; payload: Uint8Array }[]): { seq: number; type: EventType; payload: Uint8Array }[] {
		const sql = this.schema();
		const now = Date.now();
		const stored: { seq: number; type: EventType; payload: Uint8Array }[] = [];
		this.ctx.storage.transactionSync(() => {
			let seq = this.head(sql);
			for (const row of rows) {
				seq += 1;
				sql.exec("INSERT INTO fh_events VALUES (?,?,?,?,?)", seq, row.did, row.type, row.payload, now);
				stored.push({ seq, type: row.type, payload: row.payload });
			}
			sql.exec("UPDATE fh_head SET seq = ? WHERE id = 1", seq);
			sql.exec("DELETE FROM fh_events WHERE seq <= ? OR at < ?", seq - KEEP_EVENTS, now - KEEP_MS);
		});
		return stored;
	}

	private broadcast(events: { seq: number; type: EventType; payload: Uint8Array }[]): void {
		if (!events.length) return;
		const frames = events.map((e) => this.frameFor(e));
		for (const ws of this.ctx.getWebSockets()) {
			try {
				for (const f of frames) ws.send(f);
			} catch {
				// A socket that is closing; the runtime drops it.
			}
		}
	}

	private frameFor(e: { seq: number; type: string; payload: Uint8Array | ArrayBuffer }): Uint8Array {
		const body = decode(e.payload instanceof Uint8Array ? e.payload : new Uint8Array(e.payload)) as Record<string, unknown>;
		return frame({ op: 1, t: `#${e.type}` }, { ...body, seq: e.seq });
	}

	/**
	 * Events forwarded by one account object, oldest first. Events at or below the last local number taken
	 * from this account were already stored and are skipped. Returns the newest local number now taken.
	 */
	async append(did: string, events: ForwardedEvent[]): Promise<number> {
		const sql = this.schema();
		const taken = sql.exec<{ local_seq: number }>("SELECT local_seq FROM fh_sources WHERE did = ?", did).toArray()[0]?.local_seq ?? 0;
		const fresh = events.filter((e) => Number.isInteger(e.localSeq) && e.localSeq > taken).sort((a, b) => a.localSeq - b.localSeq);
		if (!fresh.length) return taken;
		for (const e of fresh) if (!["commit", "identity", "sync", "account"].includes(e.type)) throw new Error("Unknown event type");
		const last = fresh.at(-1)!.localSeq;
		const stored = this.store(fresh.map((e) => ({ did, type: e.type, payload: e.payload })));
		sql.exec("INSERT INTO fh_sources VALUES (?,?) ON CONFLICT(did) DO UPDATE SET local_seq = excluded.local_seq", did, last);
		this.broadcast(stored);
		return last;
	}

	/** An #account event made by the host itself, for an account whose object no longer exists (deletion). */
	async appendAccountGone(did: string): Promise<void> {
		const payload = encode({ did, active: false, status: "deleted", time: new Date().toISOString() });
		this.broadcast(this.store([{ did, type: "account", payload }]));
		this.schema().exec("DELETE FROM fh_sources WHERE did = ?", did);
	}

	async status(): Promise<{ subscribers: number; latestSeq: number; earliestSeq: number | null }> {
		const sql = this.schema();
		const earliest = sql.exec<{ seq: number | null }>("SELECT MIN(seq) AS seq FROM fh_events").one().seq;
		return { subscribers: this.ctx.getWebSockets().length, latestSeq: this.head(sql), earliestSeq: earliest ?? null };
	}

	/**
	 * A relay connects. Without a cursor it gets live events only. With one it first gets every stored event
	 * after the cursor, in batches, before any live event (this runs without awaiting, so nothing interleaves).
	 * A cursor ahead of the log gets FutureCursor and the socket closes; one older than the log gets
	 * #info OutdatedCursor and the whole log.
	 */
	override async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const raw = url.searchParams.get("cursor");
		const cursor = raw === null ? null : Number(raw);
		if (cursor !== null && (!Number.isSafeInteger(cursor) || cursor < 0))
			return Response.json({ error: "InvalidRequest", message: "cursor must be a whole number" }, { status: 400 });
		if (this.ctx.getWebSockets().length >= MAX_SUBSCRIBERS)
			return Response.json({ error: "TooManyConnections", message: "Too many subscribers; try again later" }, { status: 503 });
		const sql = this.schema();
		const pair = new WebSocketPair();
		const [client, server] = [pair[0], pair[1]];
		if (cursor !== null && cursor > this.head(sql)) {
			// Refused at connection: one error frame, then close. This socket is never kept, so it is not hibernated.
			server.accept();
			server.send(errorFrame("FutureCursor", "Cursor is in the future"));
			server.close(1008, "FutureCursor");
			return new Response(null, { status: 101, webSocket: client });
		}
		this.ctx.acceptWebSocket(server);
		if (cursor !== null) {
			const head = this.head(sql);
			const earliest = sql.exec<{ seq: number | null }>("SELECT MIN(seq) AS seq FROM fh_events").one().seq;
			let from = cursor;
			if (cursor < head && (earliest === null || cursor < earliest - 1)) {
				server.send(infoFrame("OutdatedCursor", "Requested cursor exceeded the retention window; some events were skipped"));
				from = earliest === null ? head : earliest - 1;
			}
			for (;;) {
				const rows = sql
					.exec<{ seq: number; type: string; payload: ArrayBuffer }>("SELECT seq, type, payload FROM fh_events WHERE seq > ? ORDER BY seq LIMIT ?", from, BATCH)
					.toArray();
				for (const row of rows) server.send(this.frameFor(row));
				if (rows.length < BATCH) break;
				from = rows.at(-1)!.seq;
			}
		}
		return new Response(null, { status: 101, webSocket: client });
	}

	override webSocketMessage(): void {
		// The firehose only sends; anything a client sends is ignored.
	}

	override webSocketClose(ws: WebSocket, code: number): void {
		try {
			ws.close(code === 1005 || code === 1006 ? 1000 : code, "bye");
		} catch {
			// Already closed.
		}
	}

	override webSocketError(): void {
		// The runtime drops the socket.
	}
}
