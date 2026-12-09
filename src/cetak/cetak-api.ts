/** The Cetak routes. Every public book is built as a visitor reads it, whoever asks, so a member's session can never
 * pull private or "Jangan disebarkan" content into a book meant to leave ETNOS.
 *
 *   GET /v1/cetak/kamus/<community>    the checked Kamus as a word book
 *   GET /v1/cetak/cerita/<community>   the community's published Ensiklopedia pages as a booklet
 *   GET /v1/cetak/<kind>/<id>?unduh=json|yaml   the same book as a takeout file */
import { Fault, type EtnosCore } from '../core/core.ts'
import type { Kamus } from '../kamus/kamus.ts'
import type { Wiki } from '../knowledge/wiki.ts'
import { kamusBook, storiesBook, takeoutFormat, takeoutResponse, type Book, type StoryPage } from './cetak.ts'

/** Other book kinds (the Silsilah marga and suku books) register here. */
export type BookMaker = (id: string, printed: string) => Book

export class Cetak {
  private store: EtnosCore
  private kamus: Kamus
  private wiki: Wiki
  private makers = new Map<string, BookMaker>()
  constructor(store: EtnosCore, deps: { kamus: Kamus; wiki: Wiki }) {
    this.store = store
    this.kamus = deps.kamus
    this.wiki = deps.wiki
  }
  register(kind: string, maker: BookMaker) { this.makers.set(kind, maker) }

  private publicCommunity(id: string) {
    const c = this.store.get<{ id: string; title: string; visibility: string }>('SELECT id,title,visibility FROM communities WHERE id=?', id)
    if (!c || c.visibility !== 'public') throw new Fault(404, 'Not found')
    return c
  }
  private today() { return new Date(this.store.clock()).toISOString().slice(0, 10) }

  book(kind: string, id: string, opts: { bebasNc?: boolean } = {}): Book {
    const printed = this.today()
    if (kind === 'kamus') {
      const c = this.publicCommunity(id)
      return kamusBook(this.kamus.list(undefined, c.id, { state: 'checked', limit: 400 }), c, this.store.base, printed, { bebasNc: !!opts.bebasNc })
    }
    if (kind === 'cerita') {
      const c = this.publicCommunity(id)
      const pages: StoryPage[] = this.wiki.all(undefined, c.id)
        .filter((p) => (p as { revision_id: string | null }).revision_id && !(p as { draft?: number }).draft)
        .map((p) => this.wiki.read((p as { id: string }).id))
        .filter((p) => p.revision)
        .map((p) => ({ id: p.id, title: p.title, text: p.revision!.text, citations: p.revision!.citations, author: p.revision!.author?.name ?? null }))
        .sort((a, b) => a.title.localeCompare(b.title, 'id'))
      return storiesBook(pages, c, this.store.base, printed)
    }
    const maker = this.makers.get(kind)
    if (!maker) throw new Fault(404, 'Not found')
    return maker(id, printed)
  }

  /** Answers GET /v1/cetak/<kind>/<id>, as the book or as a takeout file. */
  respond(kind: string, id: string, unduh: string | null, opts: { bebasNc?: boolean } = {}): Response | Book {
    const format = takeoutFormat(unduh)
    const book = this.book(kind, id, opts)
    return format ? takeoutResponse(book, format) : book
  }
}
