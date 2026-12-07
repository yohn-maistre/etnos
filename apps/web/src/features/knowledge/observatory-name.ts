// The name of the /wiki section: Ensiklopedia (chosen 21 November 2026, the internal note "one-page-system").
// Every screen of the section reads its name from here, so a rename stays one line.
// The URLs stay under /wiki whatever the name. The share card text lives in src/posts/share.ts (worker side).
import { m } from '../../paraglide/messages.js'
export const OBSERVATORY_NAME = 'Ensiklopedia'
/** The knowledge map's own title, used on the front and on its full-screen page. */
export const MAP_NAME = m.obs_map_name()
/** The full-screen viewer for one record. */
export const VIEWER_NAME = m.obs_viewer_name()
