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

## Built (6 December 2026)

All five parts are built in `packages/pds` and run in the identity host Worker. Differences from the design and
things found on the way:

- **App passwords** are hashed with SHA-256 over a fixed prefix, the DID and the password, as the design said.
  The reference PDS uses scrypt; a random 16-letter password (about 75 bits) does not need a slow hash, and a
  Worker request has little CPU to spare. A wrong app password counts toward the account's password lockout.
  A refresh token made with an app password stays an app-password session, and revoking the app password
  deletes its refresh tokens.
- **Account page.** `/akun` signs in with the account password only (an app password is refused), keeps a
  15-minute signed `__Host-` cookie bound to the session epoch, checks `Origin` on every form, and uses no
  scripts. It shows a new app password once and says plainly that posts do not yet appear on the Bluesky
  network while the relay switch is off.
- **Proxy.** `getFeed` signs its token for the feed generator's DID, read from the generator record on its
  creator's PDS, and still sends the request to the AppView, as the reference PDS does. Two public reads go to
  the AppView without any credential: `resolveHandle` for a handle outside this host's domains (mentions in a
  post) and `repo.getRecord` for a repository not hosted here (thread gates, lists). Names under `etnos.space`
  and the host's own name never leave the host. Response headers from a service are filtered, so a service
  cannot set cookies on the host.
- **Firehose.** Each account object keeps its own sequencer and forwards new events in order to the hub
  (`HostFirehoseDurableObject`), at most 50 per call and with an alarm retry after 30 seconds if the hub is
  unreachable. A refused future cursor is answered on a plain (not hibernated) socket so it can be closed at
  once; every accepted subscriber uses hibernation. At most 25 subscribers at a time.
- **Relay switch** runs from a Cron Trigger (`41 */6 * * *`), which uses one of the account's cron slots. With
  the var unset the scheduled handler returns at once and makes no request.
- **Uploads.** EXIF, XMP and text chunks are removed from JPEG, PNG and WebP before the CID is computed, so the
  blob the network fetches is the cleaned one. Other types are stored as sent.
- **Transfers.** The account object's state schema is now 2 (`host_app_passwords` moves with an account;
  app-password sessions and the forward marker do not). A transfer needs both hosts on this release.
- **Local proof.** `packages/pds/scripts/bluesky-local-proof.mjs` runs the built bundle on workerd with a fake
  PLC, a stub AppView that checks the service JWT signature, and a stub relay. It walks through what a Bluesky
  app and a relay do: describeServer, sign-in with an app password, timeline through the proxy, preferences, a
  post reaching a firehose subscriber, cursor resume after a disconnect, `FutureCursor`, and the operator crawl
  request (to the stub relay only). No real Bluesky service, PLC or relay was contacted.
- **Cost.** Each proxied request is one Worker request, one directory call and one account-object call (for
  the signature), so a person scrolling a Bluesky app uses the free plan's daily Durable Object requests faster
  than the ETNOS site does. Worth watching after the relay switch is on.

Still unbuilt, as listed above. In addition, the account page cannot change the account password or show active
sessions, and the host keeps no record of which app password made which post.
