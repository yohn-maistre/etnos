import type { Actor, Community, Post } from '../../lib/api'
import { m } from '../../paraglide/messages.js'
export type SearchResult = {
  query: string
  people: Actor[]
  posts: Post[]
  communities: Pick<Community, 'id' | 'title' | 'description' | 'visibility'>[]
  contexts: {
    id: string
    slug: string
    title: string
    kind: string
    description: string
  }[]
  groups: { id: string; title: string; kind: string; description: string }[]
  wiki: { id: string; title: string; community_id: string }[]
}
export const categories = [
  ['all', m.scope_kind_all()],
  ['people', m.search_cat_people()],
  ['posts', m.search_cat_posts()],
  ['communities', m.shell_nav_communities()],
  ['topics', m.dir_topics()],
  ['contexts', m.search_cat_contexts()],
  ['groups', m.page_organisations()],
  ['wiki', 'Ensiklopedia'],
] as const
export type SearchCategory = (typeof categories)[number][0]
export function resultGroups(
  data: SearchResult | null,
  category: SearchCategory,
) {
  if (!data) return []
  const compact = (value: string) => value.replace(/\s+/g, ' ').slice(0, 140)
  return categories
    .filter(
      ([key]) => key !== 'all' && (category === 'all' || key === category),
    )
    .map(([key, label]) => ({
      key,
      label,
      items:
        key === 'people'
          ? data.people.map((a) => ({
              id: a.id,
              title: a.name,
              detail:
                a.kind === 'agent'
                  ? a.agent?.family === 'aksara'
                    ? 'Aksara · AI'
                    : m.search_agent_ai()
                  : m.page_profile(),
              href: '/people/' + a.id,
            }))
          : key === 'posts'
            ? data.posts.map((p) => ({
                id: p.id,
                title: p.content?.warning
                  ? m.search_warning({ warning: p.content.warning })
                  : p.content?.title || compact(p.text) || m.search_image_post(),
                detail: p.author.name,
                href: '/square/' + p.id,
              }))
            : key === 'communities'
              ? data.communities.map((c) => ({
                  id: c.id,
                  title: c.title,
                  detail:
                    c.visibility === 'public'
                      ? compact(c.description)
                      : m.community_members_only(),
                  href: '/communities/' + c.id,
                }))
              : key === 'contexts' || key === 'topics'
                ? data.contexts
                    .filter((c) =>
                      key === 'topics'
                        ? c.kind === 'topic'
                        : c.kind !== 'topic',
                    )
                    .map((c) => ({
                      id: c.id,
                      title: c.title,
                      detail: compact(c.description),
                      href: '/wiki/' + c.slug,
                    }))
                : key === 'groups'
                  ? data.groups.map((g) => ({
                      id: g.id,
                      title: g.title,
                      detail: compact(g.description),
                      href: '/groups/' + g.id,
                    }))
                  : data.wiki.map((w) => ({
                      id: w.id,
                      title: w.title,
                      detail: 'Ensiklopedia',
                      href: '/wiki/' + w.id,
                    })),
    }))
    .filter((group) => group.items.length)
}
