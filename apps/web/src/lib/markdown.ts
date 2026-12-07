import { m } from '../paraglide/messages.js'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import type { MediaAttachment } from './api'
import { localNewsPath } from '../features/knowledge/wiki/wiki-sources.ts'
/** Only text formatting. Raw media, scripts, SVG and remote images are excluded. */
export function markdown(
  text: string,
  images: MediaAttachment[] = [],
  headingPrefix?: string,
) {
  const html = marked.parse(text, { async: false, gfm: true, breaks: true })
  const safe = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'br',
      'strong',
      'em',
      'del',
      'a',
      'blockquote',
      'pre',
      'code',
      'ul',
      'ol',
      'li',
      'hr',
      'h1',
      'h2',
      'h3',
      'h4',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'details',
      'summary',
      ...(images.length ? ['img'] : []),
    ],
    ALLOWED_ATTR: [
      'href',
      'title',
      'start',
      ...(images.length ? ['src', 'alt'] : []),
    ],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  })
  const template = document.createElement('template')
  template.innerHTML = safe
  if (headingPrefix)
    for (const [i, heading] of Array.from(
      template.content.querySelectorAll('h1,h2,h3,h4'),
    ).entries())
      heading.id = headingPrefix + '-' + i
  for (const image of template.content.querySelectorAll('img')) {
    const attachment = images.find(
      (m) =>
        m.url === image.getAttribute('src') &&
        /^\/v1\/media\/[-a-f0-9]{36}$/.test(m.url),
    )
    if (!attachment) {
      image.remove()
      continue
    }
    image.setAttribute('alt', attachment.alt)
    image.setAttribute('loading', 'lazy')
    image.setAttribute('width', String(attachment.width))
    image.setAttribute('height', String(attachment.height))
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'inline-image'
    button.dataset.imageId = attachment.id
    button.setAttribute(
      'aria-label',
      attachment.alt ? m.mk_open_alt({ alt: attachment.alt }) : m.mk_open(),
    )
    image.replaceWith(button)
    button.append(image)
  }
  for (const a of template.content.querySelectorAll('a')) {
    const href = a.getAttribute('href') ?? ''
    if (!/^(https?:\/\/|mailto:)/i.test(href)) {
      a.removeAttribute('href')
      continue
    }
    const local = localNewsPath(href)
    if (local) {
      a.setAttribute('href', local)
      continue
    }
    a.setAttribute('target', '_blank')
    a.setAttribute('rel', 'noopener noreferrer nofollow')
    a.setAttribute('referrerpolicy', 'no-referrer')
  }
  return template.innerHTML
}
// The link helpers live in video-links.ts, which the feed loads without the Markdown renderer.
export { videoEmbed, directVideo } from './video-links.ts'
