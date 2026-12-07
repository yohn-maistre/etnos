// Video links in posts. Kept apart from markdown.ts so the feed can read them without loading the Markdown renderer.
export function videoEmbed(raw: string) {
  try {
    const u = new URL(raw)
    let id: string | null = null
    if (u.hostname === 'youtu.be') id = u.pathname.slice(1)
    if (
      ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(u.hostname)
    )
      id =
        u.pathname === '/watch'
          ? u.searchParams.get('v')
          : u.pathname.startsWith('/shorts/')
            ? u.pathname.split('/')[2]
            : null
    if (id && /^[\w-]{11}$/.test(id))
      return 'https://www.youtube-nocookie.com/embed/' + id
    if (
      ['vimeo.com', 'www.vimeo.com'].includes(u.hostname) &&
      /^\/\d{6,12}$/.test(u.pathname)
    )
      return 'https://player.vimeo.com/video' + u.pathname + '?dnt=1'
  } catch {
    /* invalid URLs do not produce embeds */
  }
  return null
}
/** Photon-style native video URL support; no server-side fetch or upload proxy. */
export function directVideo(raw: string) {
  try {
    const u = new URL(raw)
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.port ||
      !u.hostname.includes('.') ||
      /(^\d+\.|\[|\.(local|internal)$)/i.test(u.hostname)
    )
      return null
    return /\.(mp4|webm|ogv)$/i.test(u.pathname) ? u.href : null
  } catch {
    return null
  }
}
