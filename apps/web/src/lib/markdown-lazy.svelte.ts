// Markdown posts are rare in the feed, so the renderer (marked and DOMPurify, about a tenth of the first-load script)
// loads the first time one is shown. Until it arrives the post body stays empty; reading `renderMarkdown` in a
// template renders again once it has loaded.
import type { MediaAttachment } from './api'

const renderer = $state<{ render: typeof import('./markdown.ts').markdown | null }>({ render: null })
let loading = false

export function renderMarkdown(text: string, images: MediaAttachment[] = [], headingPrefix?: string): string {
  if (renderer.render) return renderer.render(text, images, headingPrefix)
  if (!loading) {
    loading = true
    void import('./markdown.ts').then(
      (module) => (renderer.render = module.markdown),
      () => (loading = false),
    )
  }
  return ''
}
