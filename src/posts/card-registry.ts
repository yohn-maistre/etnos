/**
 * Modular pack-backed Card Registry (`pack_cards`).
 *
 * Replaces hardcoded composer card toggles with a clean registry of pack-backed
 * cards. Optional specialised cards such as `bagasi` default to disabled so the
 * core composer stays uncluttered unless a node or community enables them.
 */
import { EtnosCore, Fault } from '../core/core.ts'
import type { CardAction, TopologyCardSummary } from '../../packages/ontology/src/index.ts'

export const DEFAULT_PACK_CARDS: readonly CardAction[] = [
  {
    id: 'card.poll',
    packId: 'pack.conversation',
    cardType: 'poll',
    title: 'Jajak pendapat',
    description: 'Pertanyaan pilihan ganda dengan batas minimum responden.',
    schema: {
      type: 'object',
      required: ['options'],
      properties: {
        options: { type: 'array', minItems: 2, maxItems: 6 },
        closesAt: { type: 'integer' },
        entrySlug: { type: 'string' },
      },
    },
    defaultEnabled: true,
    enabled: true,
    visibility: 'public',
    communityId: null,
  },
  {
    id: 'card.tebak-dulu',
    packId: 'pack.conversation',
    cardType: 'tebak-dulu',
    title: 'Tebak dulu',
    description: 'Jajak pendapat tebak dulu yang membuka sumber setelah menjawab.',
    schema: {
      type: 'object',
      required: ['options', 'reveal'],
      properties: {
        options: { type: 'array', minItems: 2, maxItems: 6 },
        reveal: { type: 'string' },
        entrySlug: { type: 'string' },
      },
    },
    defaultEnabled: true,
    enabled: true,
    visibility: 'public',
    communityId: null,
  },
  {
    id: 'card.periksa',
    packId: 'pack.knowledge',
    cardType: 'periksa',
    title: 'Periksa',
    description: 'Kartu pemeriksaan pernyataan dengan sumber dan kode alasan.',
    schema: {
      type: 'object',
      required: ['kind', 'subject', 'statement'],
      properties: {
        kind: { type: 'string' },
        subject: { type: 'string' },
        statement: { type: 'string' },
        reasonCode: { type: 'string' },
      },
    },
    defaultEnabled: true,
    enabled: true,
    visibility: 'public',
    communityId: null,
  },
  {
    id: 'card.event',
    packId: 'pack.events',
    cardType: 'event',
    title: 'Acara',
    description: 'Jadwal kegiatan komunitas dengan tempat, waktu, dan konfirmasi hadir.',
    schema: {
      type: 'object',
      required: ['title', 'startsAt'],
      properties: {
        title: { type: 'string' },
        startsAt: { type: 'integer' },
        placeId: { type: 'string' },
      },
    },
    defaultEnabled: true,
    enabled: true,
    visibility: 'public',
    communityId: null,
  },
  {
    id: 'card.offering',
    packId: 'pack.kios',
    cardType: 'offering',
    title: 'Kios',
    description: 'Penawaran barang, jasa, atau peluang dari anggota dan lembaga.',
    schema: {
      type: 'object',
      required: ['kind', 'title'],
      properties: {
        kind: { type: 'string' },
        title: { type: 'string' },
        priceText: { type: 'string' },
      },
    },
    defaultEnabled: true,
    enabled: true,
    visibility: 'public',
    communityId: null,
  },
  {
    id: 'card.dossier-delta',
    packId: 'pack.discovery',
    cardType: 'dossier-delta',
    title: 'Catatan perubahan',
    description: 'Ringkasan pembaruan bukti, sumber, atau perbedaan versi pada satu halaman.',
    schema: {
      type: 'object',
      required: ['subjectSlug', 'summary'],
      properties: {
        subjectSlug: { type: 'string' },
        summary: { type: 'string' },
        witnessIds: { type: 'array' },
      },
    },
    defaultEnabled: true,
    enabled: true,
    visibility: 'public',
    communityId: null,
  },
  {
    id: 'card.bio-reading',
    packId: 'pack.discovery',
    cardType: 'bio-reading',
    title: 'Pengamatan hayati',
    description: 'Rekaman pengamatan biologis atau amplop uji BioIO yang berlisensi jelas.',
    schema: {
      type: 'object',
      required: ['schema', 'subjectSlug', 'witnessId', 'licence'],
      properties: {
        schema: {
          enum: [
            'dev.abstraksi.wetware.spikeTrace',
            'dev.abstraksi.wetware.assayEnvelope',
          ],
        },
        subjectSlug: { type: 'string' },
        witnessId: { type: 'string' },
        licence: { type: 'string' },
      },
    },
    defaultEnabled: true,
    enabled: true,
    visibility: 'public',
    communityId: null,
  },
  {
    id: 'card.bagasi',
    packId: 'pack.kios',
    cardType: 'bagasi',
    title: 'Titip bagasi',
    description: 'Kartu titip barang antar kota yang diaktifkan secara opsional per komunitas.',
    schema: {
      type: 'object',
      required: ['origin', 'destination'],
      properties: {
        origin: { type: 'string' },
        destination: { type: 'string' },
        departDate: { type: 'string' },
      },
    },
    defaultEnabled: false,
    enabled: false,
    visibility: 'public',
    communityId: null,
  },
]

type PackCardRow = {
  id: string
  pack_id: string
  card_type: string
  title: string
  schema_json: string
  enabled: number
  community_id: string | null
  created: number
}

function parseSchema(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

export class CardRegistry {
  private store: EtnosCore

  constructor(store: EtnosCore) {
    this.store = store
  }

  private applyRows(base: Map<string, CardAction>, rows: readonly PackCardRow[]) {
    for (const row of rows) {
      const existing = base.get(row.card_type)
      base.set(row.card_type, {
        id: row.id,
        packId: row.pack_id,
        cardType: row.card_type,
        title: row.title,
        ...(existing?.description ? { description: existing.description } : {}),
        schema: parseSchema(row.schema_json),
        defaultEnabled: existing?.defaultEnabled ?? false,
        enabled: row.enabled === 1,
        visibility: row.community_id ? 'community' : 'public',
        communityId: row.community_id,
      })
    }
  }

  /** Lists modular cards for the node or a specific readable community. */
  list(actorId?: string, communityId?: string): { communityId: string | null; cards: CardAction[] } {
    if (communityId) {
      const community = this.store.community(communityId)
      if (!this.store.canRead(actorId, community)) {
        throw new Fault(404, 'Not found')
      }
    }

    const byType = new Map<string, CardAction>()
    for (const card of DEFAULT_PACK_CARDS) {
      byType.set(card.cardType, { ...card, schema: { ...card.schema } })
    }

    const globalRows = this.store.all<PackCardRow>(
      'SELECT * FROM pack_cards WHERE community_id IS NULL ORDER BY created, id',
    )
    this.applyRows(byType, globalRows)

    if (communityId) {
      const roomRows = this.store.all<PackCardRow>(
        'SELECT * FROM pack_cards WHERE community_id=? ORDER BY created, id',
        communityId,
      )
      this.applyRows(byType, roomRows)
    }

    return {
      communityId: communityId ?? null,
      cards: [...byType.values()],
    }
  }

  /** Strictly public node-level summary for Civic SWM topology.json. */
  publicSummary(): TopologyCardSummary[] {
    return this.list(undefined, undefined).cards.map((c) => ({
      id: c.id,
      packId: c.packId,
      cardType: c.cardType,
      title: c.title,
      defaultEnabled: c.defaultEnabled,
      enabled: c.enabled,
    }))
  }

  /** Registers or toggles a pack card for a community (steward required). */
  setCommunityCard(
    actorId: string,
    communityId: string,
    input: {
      id?: string
      packId: string
      cardType: string
      title: string
      schema?: Record<string, unknown>
      enabled: boolean
    },
  ): CardAction {
    this.store.requireSteward(actorId, communityId)
    const id = input.id?.trim() || `card.${communityId}.${input.cardType}`
    this.store.run(
      `INSERT INTO pack_cards(id,pack_id,card_type,title,schema_json,enabled,community_id,created)
       VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         pack_id=excluded.pack_id,
         card_type=excluded.card_type,
         title=excluded.title,
         schema_json=excluded.schema_json,
         enabled=excluded.enabled`,
      id,
      input.packId.trim(),
      input.cardType.trim(),
      input.title.trim(),
      JSON.stringify(input.schema ?? {}),
      input.enabled ? 1 : 0,
      communityId,
      this.store.clock(),
    )
    return this.list(actorId, communityId).cards.find((c) => c.cardType === input.cardType)!
  }
}
