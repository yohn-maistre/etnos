# W3: etnos.space accounts in Bluesky apps (design, 6 December 2026)

Plan item P8. An account on the ETNOS identity host (`nama.etnos.space`, DID document naming
`https://akun.etnos.space`) should sign in to bsky.app, the Bluesky phone apps and other AT Protocol clients
with *custom hosting provider* `akun.etnos.space`, and work there: timelines, posting, likes, follows,
notifications and images. Its public records reach the Bluesky network through a relay.

## Why

ETNOS accounts are AT Protocol accounts. Today they can sign in to Bluesky apps but nothing works after that,
because the host refuses `atproto-proxy`, has no firehose and keeps no preferences. Members asked to use one
account for both.

## What Bluesky apps need (checked 6 December 2026)

- **Sign-in.** The Bluesky app with a custom provider calls `describeServer`, then
  `com.atproto.server.createSession` with the handle and a password (the account password or an app password).
  It does not use OAuth for this yet. Third-party clients use OAuth, which the host already serves.
- **Service proxy** ([xrpc spec](https://atproto.com/specs/xrpc#service-proxying)). Almost every call the app
  makes (`app.bsky.*`, `chat.bsky.*`) goes to the PDS, which forwards it to the AppView or the chat service with
  an inter-service JWT signed by the account's signing key (`iss` the account DID, `aud` the service DID, `lxm`
  the method, short `exp`). Calls with an `atproto-proxy` header (`did#service_id`) go to that service, found in
  its DID document. `app.bsky.actor.getPreferences` and `putPreferences` are answered by the PDS itself.
- **Firehose and crawl** ([sync](https://atproto.com/specs/sync), [event stream](https://atproto.com/specs/event-stream)).
  A relay subscribes to `com.atproto.sync.subscribeRepos` on the host and reads `getRepo`, `getLatestCommit`,
  `getRepoStatus`, `listRepos` and `getBlob`. It learns about a new host only from `requestCrawl`.
- **Images.** `com.atproto.repo.uploadBlob`, then a record that references the blob.

## What we build

1. **App passwords.** `createAppPassword`, `listAppPasswords`, `revokeAppPassword`, and `createSession` accepts
   them. A session made with an app password carries scope `com.atproto.appPass` (or `appPassPrivileged`, which
   adds direct messages) and is refused, checked at every request, for account management: app passwords,
   deactivation, deletion, passkeys, handle or email changes, spaces, and service tokens for protected methods.
   Revoking an app password ends its sessions at the next request. Each app password is a random
   `xxxx-xxxx-xxxx-xxxx`; only a SHA-256 hash is kept, in the account object. The host gets an account page,
   `/akun`, where a person signs in with their password and makes or revokes app passwords, in plain Indonesian.
2. **Service proxy.** `app.bsky.*` goes to the Bluesky AppView and `chat.bsky.*` to the chat service by default;
   `com.atproto.moderation.createReport` goes to Bluesky's moderation service. With an `atproto-proxy` header,
   the DID is resolved (PLC or did:web, cached) and its service entry used. Allowed methods are `app.bsky.*`,
   `chat.bsky.*` (privileged app passwords and full sessions only), `createReport`, and, with an explicit header,
   other namespaces outside `com.atproto.*` and `space.etnos.*`. Refused: every other `com.atproto.*` method
   (including `com.atproto.admin.*`), targets on this host or under `etnos.space`, plain HTTP and IP addresses.
   The JWT is built and signed inside the account object, which signs only service JWTs with a DID audience,
   an NSID method and an expiry of at most one hour (60 seconds for the proxy). OAuth tokens need the matching
   `rpc` permission (or `transition:generic` / `transition:chat.bsky`); the ETNOS node's own `atproto`-only token
   can proxy nothing. `getPreferences` and `putPreferences` are local; app passwords cannot read or write
   `personalDetailsPref`. `getServiceAuth` follows the same rules.
3. **Firehose.** A new host-wide Durable Object holds one bounded sequence log (newest 10,000 events, at most
   72 hours) and the relay WebSockets, using WebSocket Hibernation so an idle socket costs nothing. Each account
   object already sequences its own commits; it now forwards new events to the hub (an outbox with a marker, so
   a failed forward is retried by alarm and never lost or reordered), and prunes its own copy. Frames are
   DAG-CBOR `#commit` (with the CAR slice and `prevData`), `#sync`, `#identity` and `#account`; cursors resume
   from the log, a future cursor gets `FutureCursor`, an old one gets `#info OutdatedCursor`. Sign-up emits
   `#identity`, `#account` and `#sync`; takedown, reinstatement and deletion emit `#account`.
   `getRepoStatus` answers for inactive accounts with `active: false` and the status.
4. **Relay switch.** `POST /admin/relay/request-crawl` (operator token) and a six-hourly scheduled re-announce
   that runs only when no relay is subscribed. **Both do nothing unless the var `ETNOS_RELAY_CRAWL` is a relay
   host name** (for example `bsky.network`). It is unset in the committed config, so nothing tells a relay about
   the host until the owner says yes.
5. **Blob uploads** from Bluesky apps within the existing 5 MB limit and R2 bucket, with location metadata
   (EXIF and XMP in JPEG, PNG and WebP) removed before the blob is stored, as AGENTS.md asks for uploads.

## The privacy boundary

Only records a member chose to publish may be in their AT repo, because everything in it goes on the firehose.
Audit of `src/` on 6 December: the node writes to an AT repo only through `AtprotoPublisher` from the post
outbox. The outbox gets a row only for a post in a **public** community with `publication = 'atproto'`, its
record has five allowed fields, and delivery rechecks this at send time. `ETNOS_PUBLISHING_ENABLED` is `false`,
the node signs in with scope `atproto` (no repo writes), and nothing in production code constructs a publisher.
Private communities, rooms, drafts, Kamus Periksa claims and event drafts never enter the outbox. AT spaces
records live in space repos, which never touch the public repo or its sequencer. Tests prove both sides.

## Tests

Proxy allowlist and refusal of `com.atproto.admin.*` and host targets; service-JWT claims verified against the
signing key; app-password scope limits and revocation at use time; a firehose round trip with cursor resume and
`FutureCursor`; requestCrawl refused when the var is unset and refused without the operator token; EXIF removed;
the privacy boundary in the node (no outbox rows from private places) and in the host (space writes never reach
the firehose).

## What stays unbuilt

Video upload through `video.bsky.app` (service-auth callbacks and blobs over 5 MB), read-after-write munging of
AppView responses, email and two-factor sign-in, handle changes, account migration out, `listReposByCollection`,
and labeller duties beyond Bluesky's own moderation service. Without the relay switch, posts made in Bluesky apps
are stored on the host but do not appear on the Bluesky network, and the AppView does not know the account.
