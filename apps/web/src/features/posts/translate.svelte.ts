/** Translating a public post (docs/english-interface.md, part 2). The node says once whether a model
 * is there; without one no post shows the button. The server checks again that the post is public. */
import { request } from '../../lib/api'
import { getLocale } from '../../lib/i18n.ts'
import { translationTarget, postBody } from '../../shared/post-language.ts'
import type { Post } from '../../lib/api'

export type Translation = { title: string | null; text: string; source: 'id' | 'en'; target: 'id' | 'en' }

export const translateNode = $state({ available: false })
let asked = false
/** Asks the node once per page load. */
export function checkTranslate() {
  if (asked) return
  asked = true
  request<{ available: boolean }>('/v1/translate', undefined, undefined, true)
    .then((r) => (translateNode.available = !!r.available))
    .catch(() => {})
}

/** The language to translate this post into, or null for no button. Private posts never get one. */
export function postTarget(post: Post): 'id' | 'en' | null {
  if (post.deleted || post.publicationState === 'private') return null
  const agent = post.author.kind === 'agent'
  const body = postBody(post.text, agent, !!post.content?.sources?.length)
  return translationTarget([post.content?.title, body].filter(Boolean).join('\n'), getLocale())
}

/** A kept translation for anyone; a new one only for a signed-in person. */
export async function fetchTranslation(postId: string, to: 'id' | 'en', signedIn: boolean): Promise<Translation | null> {
  if (!signedIn) {
    const r = await request<{ translation: Translation | null }>(`/v1/posts/${postId}/translation?to=${to}`, undefined, undefined, true)
    return r.translation
  }
  const r = await request<{ translation: Translation }>(`/v1/posts/${postId}/translation`, { to })
  return r.translation
}
