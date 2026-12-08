/** Shared by the community page and the manage dialog: whether a community has started a Kamus (the tab shows
 * then, and always for its stewards), and counters that remount the Periksa notice and the labels after a change. */
export const communityUi = $state({ kamusStarted: {} as Record<string, boolean>, periksaTick: 0, labelsTick: 0 })
