import { DurableObject } from "cloudflare:workers";
import type { Repo } from "@atproto/repo";
import { SqliteRepoStorage } from "./repo/storage";
import { SqliteOAuthStorage } from "./oauth-storage";
import { Sequencer, type SeqEvent } from "./repo/sequencer";
import { AccountStore } from "./account/store";
import { Firehose } from "./repo/firehose";
import { RepoEngine } from "./repo/engine";
import { RepoFacet } from "./repo/facet";
import { getRepoCar } from "./repo/sync";
import type { PDSEnv } from "./types";

/**
 * Account Durable Object - manages a single user's AT Protocol repository.
 *
 * This DO provides:
 * - SQLite-backed block storage for the repository
 * - AT Protocol Repo instance for repository operations
 * - Firehose WebSocket connections
 * - Sequence number management
 *
 * The Worker talks to it through three RpcTarget facets — repo(),
 * account() and authStore() — plus the fetch handler for WebSocket
 * upgrades and streaming responses.
 */
export class AccountDurableObject extends DurableObject<PDSEnv> {
	private storage: SqliteRepoStorage | null = null;
	private accountStore: AccountStore | null = null;
	private oauthStorage: SqliteOAuthStorage | null = null;
	private sequencer: Sequencer | null = null;
	private firehose: Firehose | null = null;
	private engine: RepoEngine | null = null;
	private repoFacet: RepoFacet | null = null;
	private storageInitialized = false;

	constructor(ctx: DurableObjectState, env: PDSEnv) {
		super(ctx, env);
	}

	/**
	 * ETNOS: where this object's identity comes from. The single-identity
	 * deployment reads it from the environment (upstream behaviour); the
	 * multi-account host overrides this to load it from the object's own
	 * storage, so one class serves many accounts.
	 */
	protected async loadIdentity(): Promise<{ did: string; signingKey: string }> {
		if (!this.env.SIGNING_KEY) {
			throw new Error("Missing required environment variable: SIGNING_KEY");
		}
		if (!this.env.DID) {
			throw new Error("Missing required environment variable: DID");
		}
		return { did: this.env.DID, signingKey: this.env.SIGNING_KEY };
	}

	/** ETNOS: initial activation state of a new repository. */
	protected initialActive(): boolean {
		return (
			this.env.INITIAL_ACTIVE === undefined ||
			this.env.INITIAL_ACTIVE === "true" ||
			this.env.INITIAL_ACTIVE === "1"
		);
	}

	private refreshSchema() {
		this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS strata_refresh_sessions (jti TEXT PRIMARY KEY, expires INTEGER NOT NULL)");
	}
	saveRefreshSession(jti: string, expires: number): void {
		this.refreshSchema();
		this.ctx.storage.sql.exec("DELETE FROM strata_refresh_sessions WHERE expires <= ?",Math.floor(Date.now()/1000));
		this.ctx.storage.sql.exec("INSERT INTO strata_refresh_sessions VALUES (?,?)",jti,expires);
	}
	rotateRefreshSession(previous: string, next: string, expires: number): boolean {
		this.refreshSchema();
		return this.ctx.storage.transactionSync(() => {
			const sql=this.ctx.storage.sql,now=Math.floor(Date.now()/1000);
			const rows=[...sql.exec("SELECT 1 FROM strata_refresh_sessions WHERE jti=? AND expires>?",previous,now)];
			if (!rows.length) return false;
			sql.exec("DELETE FROM strata_refresh_sessions WHERE jti=?",previous);
			sql.exec("INSERT INTO strata_refresh_sessions VALUES (?,?)",next,expires);
			return true;
		});
	}
	revokeRefreshSession(jti: string): void {
		this.refreshSchema();
		this.ctx.storage.sql.exec("DELETE FROM strata_refresh_sessions WHERE jti=?",jti);
	}

	// ETNOS: durable, bounded login throttling; no raw IP storage.
	consumeAuthBudget(key: string, now: number): boolean {
		if (!/^[a-f0-9]{64}$/.test(key)) return false;
		return this.ctx.storage.transactionSync(() => {
			const sql = this.ctx.storage.sql, window = Math.floor(now / 600000);
			sql.exec("CREATE TABLE IF NOT EXISTS strata_auth_budget (key TEXT PRIMARY KEY, window INTEGER NOT NULL, count INTEGER NOT NULL)");
			sql.exec("DELETE FROM strata_auth_budget WHERE window < ?", window);
			const rows = [...sql.exec<{count:number}>("SELECT count FROM strata_auth_budget WHERE key = ?", key)];
			const total = [...sql.exec<{n:number}>("SELECT COALESCE(SUM(count),0) AS n FROM strata_auth_budget")][0].n;
			if ((rows[0]?.count ?? 0) >= 30 || total >= 300) return false;
			sql.exec("INSERT INTO strata_auth_budget VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET count=count+1",key,window);
			return true;
		});
	}

	/**
	 * Initialize the storage adapter. Called lazily on first storage access.
	 */
	protected async ensureStorageInitialized(): Promise<void> {
		if (!this.storageInitialized) {
			await this.ctx.blockConcurrencyWhile(async () => {
				if (this.storageInitialized) return; // Double-check after acquiring lock

				const identity = await this.loadIdentity();
				const initialActive = this.initialActive();

				this.storage = new SqliteRepoStorage(this.ctx.storage.sql, fn => this.ctx.storage.transactionSync(fn));
				this.storage.initSchema(initialActive);
				this.accountStore = new AccountStore(this.ctx.storage.sql);
				this.accountStore.initSchema();
				this.oauthStorage = new SqliteOAuthStorage(this.ctx.storage.sql);
				this.oauthStorage.initSchema();
				this.sequencer = new Sequencer(this.ctx.storage.sql);
				this.firehose = new Firehose(this.sequencer, () =>
					this.ctx.getWebSockets(),
				);
				this.engine = new RepoEngine({
					storage: this.storage,
					sequencer: this.sequencer,
					did: identity.did,
					signingKey: identity.signingKey,
					lock: (fn) => this.ctx.blockConcurrencyWhile(fn),
					broadcast: (event) => this.onSequenced(event),
				});
				this.repoFacet = new RepoFacet(this.engine, this.storage);
				this.storageInitialized = true;

				// Run cleanup on initialization
				this.runCleanup();

				// Schedule periodic cleanup (run every 24 hours)
				const currentAlarm = await this.ctx.storage.getAlarm();
				if (currentAlarm === null) {
					await this.ctx.storage.setAlarm(Date.now() + 86400000); // 24 hours
				}
			});
		}
	}

	/**
	 * ETNOS: called after each event is sequenced in this object's log. The
	 * single-identity deployment serves the firehose from this object's own
	 * WebSockets (upstream behaviour); the multi-account host overrides it to
	 * forward the event to the host-wide firehose. It must not throw: the
	 * write that produced the event has already been committed.
	 */
	protected async onSequenced(event: SeqEvent): Promise<void> {
		await this.firehose!.broadcast(event);
	}

	/**
	 * Run cleanup on storage to remove expired entries
	 */
	private runCleanup(): void {
		if (this.accountStore) {
			this.accountStore.cleanupPasskeyTokens();
		}
		if (this.oauthStorage) {
			this.oauthStorage.cleanup();
		}
	}

	/**
	 * Alarm handler for periodic cleanup
	 * Called by Cloudflare Workers when the alarm fires
	 */
	override async alarm(): Promise<void> {
		await this.ensureStorageInitialized();

		// Run cleanup
		this.runCleanup();

		// Schedule next cleanup in 24 hours
		await this.ctx.storage.setAlarm(Date.now() + 86400000);
	}

	/**
	 * Get the storage adapter for direct access (used by tests and internal operations).
	 */
	async getStorage(): Promise<SqliteRepoStorage> {
		await this.ensureStorageInitialized();
		return this.storage!;
	}

	/**
	 * Get the repo engine for repository operations.
	 */
	private async getEngine(): Promise<RepoEngine> {
		await this.ensureStorageInitialized();
		return this.engine!;
	}

	/**
	 * RPC facet: repository operations (records, sync, migration, blobs).
	 */
	async repo(): Promise<RepoFacet> {
		await this.ensureStorageInitialized();
		return this.repoFacet!;
	}

	/**
	 * RPC facet: person-account data (passkeys, app passwords, preferences, email).
	 */
	async account(): Promise<AccountStore> {
		await this.ensureStorageInitialized();
		return this.accountStore!;
	}

	/**
	 * RPC facet: OAuth storage (codes, tokens, clients, PAR, nonces,
	 * permission sets, WebAuthn challenges).
	 */
	async authStore(): Promise<SqliteOAuthStorage> {
		await this.ensureStorageInitialized();
		return this.oauthStorage!;
	}

	/**
	 * Get the Repo instance for repository operations.
	 */
	async getRepo(): Promise<Repo> {
		const engine = await this.getEngine();
		return engine.getRepo();
	}

	/**
	 * RPC method: Health check - verifies storage is accessible
	 */
	async healthCheck(): Promise<{ ok: true }> {
		this.ctx.storage.sql.exec("SELECT 1").toArray();
		return { ok: true };
	}

	/**
	 * RPC method: Firehose status - returns subscriber count and latest sequence
	 */
	async getFirehoseStatus(): Promise<{
		subscribers: Array<{
			connectedAt: number;
			cursor: number;
			ip: string | null;
		}>;
		latestSeq: number | null;
	}> {
		const sockets = this.ctx.getWebSockets();
		await this.ensureStorageInitialized();
		const seq = this.sequencer!.getLatestSeq();
		return {
			subscribers: sockets.map((ws) => {
				const attachment = ws.deserializeAttachment() as {
					cursor: number;
					connectedAt: number;
					ip: string | null;
				};
				return {
					connectedAt: attachment.connectedAt,
					cursor: attachment.cursor,
					ip: attachment.ip ?? null,
				};
			}),
			latestSeq: seq || null,
		};
	}

	/**
	 * Handle streaming getRepo via fetch (not RPC, to enable streaming response).
	 */
	private async handleGetRepo(): Promise<Response> {
		const storage = await this.getStorage();
		return getRepoCar(this.ctx.storage.sql, storage);
	}

	/**
	 * Handle WebSocket upgrade for firehose (subscribeRepos).
	 */
	async handleFirehoseUpgrade(request: Request): Promise<Response> {
		await this.ensureStorageInitialized();

		const url = new URL(request.url);
		const cursorParam = url.searchParams.get("cursor");
		const cursor = cursorParam ? parseInt(cursorParam, 10) : null;

		// Create WebSocket pair
		const pair = new WebSocketPair();
		const client = pair[0];
		const server = pair[1];

		// Accept with hibernation
		this.ctx.acceptWebSocket(server);

		// Store cursor and client metadata in attachment
		server.serializeAttachment({
			cursor: cursor ?? 0,
			connectedAt: Date.now(),
			ip: request.headers.get("CF-Connecting-IP") ?? null,
		});

		// Backfill if cursor provided
		if (cursor !== null) {
			await this.firehose!.backfill(server, cursor);
		}

		return new Response(null, {
			status: 101,
			webSocket: client,
		});
	}

	/**
	 * WebSocket message handler (hibernation API).
	 */
	override webSocketMessage(
		_ws: WebSocket,
		_message: string | ArrayBuffer,
	): void {
		// Firehose is server-push only, ignore client messages
	}

	/**
	 * WebSocket close handler (hibernation API).
	 */
	override webSocketClose(
		_ws: WebSocket,
		_code: number,
		_reason: string,
		_wasClean: boolean,
	): void {
		// Cleanup handled automatically by hibernation API
	}

	/**
	 * WebSocket error handler (hibernation API).
	 */
	override webSocketError(_ws: WebSocket, error: Error): void {
		console.error("WebSocket error:", error);
	}

	/**
	 * HTTP fetch handler for WebSocket upgrades and streaming responses.
	 * Used instead of RPC when the response can't be serialized (WebSocket)
	 * or when streaming is needed to avoid buffering large payloads (getRepo).
	 */
	override async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname === "/xrpc/com.atproto.sync.subscribeRepos") {
			return this.handleFirehoseUpgrade(request);
		}
		if (url.pathname === "/xrpc/com.atproto.sync.getRepo") {
			return this.handleGetRepo();
		}

		// All other requests should use RPC methods, not fetch
		return new Response("Method not allowed", { status: 405 });
	}
}
