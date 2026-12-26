# Documents

This folder holds the documentation that someone who installs, deploys or contributes to ETNOS needs. Internal plans and research are kept in the maintainers' private records. Agents and new contributors start with [AGENTS.md](../AGENTS.md). The [project README](../README.md) is the shortest way in for everyone else.

## Writing rules

| Document | What it holds |
| --- | --- |
| [voice.md](voice.md) | How every public sentence is written: the answer first, everyday words, short complete sentences, no teasers, no closing summaries and no em dashes. |
| [naming.md](naming.md) | Plain names that say what a thing is or does, and the renames of 18 and 19 November. |

## Install, deploy and operate

| Document | What it holds |
| --- | --- |
| [ops/operator-guide.md](ops/operator-guide.md) | Day-to-day node operation: Dasbor, invitations, Situs activation, external service keys, privacy boundaries, backups and deploys. |
| [ops/situs-subdomains.md](ops/situs-subdomains.md) | Runbook for `*.etnos.space` wildcard subdomains and own domains via Cloudflare for SaaS. |
| [ops/fresh-cloudflare-migration.md](ops/fresh-cloudflare-migration.md) | Runbook for moving both Workers to a dedicated Cloudflare Free account. |
| [accounts-and-hosting/engineering.md](accounts-and-hosting/engineering.md) | Developer and operator notes: running, building and testing the code. |
| [performance.md](performance.md) | How the cost of a first visit is measured, the script and style budgets that the build enforces, and what was cut on 7 December 2026. |
| [architecture/post-visibility.md](architecture/post-visibility.md) | Who may see a post: the rule, every place that reads posts, and where the conditions differ. |
| [accounts-and-hosting/architecture.md](accounts-and-hosting/architecture.md) | Custodial nodes and the AT commons: the three kinds of data. |
| [accounts-and-hosting/client-deployment-contract.md](accounts-and-hosting/client-deployment-contract.md) | The engine, clients and deployment profiles. |
| [accounts-and-hosting/cloudflare-profile.md](accounts-and-hosting/cloudflare-profile.md) | The Cloudflare API profile. |
| [accounts-and-hosting/signup-2026-11-04.md](accounts-and-hosting/signup-2026-11-04.md) | Provider-started human sign-up. |
| [english-interface.md](english-interface.md) | How the English interface locale works alongside Bahasa Indonesia. |

## Decisions

| Document | What it holds |
| --- | --- |
| [decisions/decision-001-product-and-runtime.md](decisions/decision-001-product-and-runtime.md) | Product, authority and runtime boundary. |
| [decisions/decision-002-groups-knowledge-and-regional-surfaces.md](decisions/decision-002-groups-knowledge-and-regional-surfaces.md) | Durable groups, institutional work and regional surfaces. |
| [decisions/decision-003-forum-first-alpha.md](decisions/decision-003-forum-first-alpha.md) | Forum-first alpha, community-scoped content. |
| [decisions/local-contexts-2026-11-28.md](decisions/local-contexts-2026-11-28.md) | How Local Contexts Notices and Labels are shown. |

## Other root documents

[SECURITY.md](../SECURITY.md), [AUTH.md](../AUTH.md), [PRODUCT.md](../PRODUCT.md) and [DESIGN.md](../DESIGN.md) sit at the repository root. README images and diagrams are in [assets/](assets/), and the diagrams are built by [assets/build-diagrams.mjs](assets/build-diagrams.mjs).
