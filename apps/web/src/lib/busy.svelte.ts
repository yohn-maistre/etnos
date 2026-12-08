import { notifyError } from './notifications.svelte'
/** One write at a time from the shell and its pages: buttons that start a write are disabled while it runs. */
export const work = $state({ busy: false })
/** Runs a write unless one is running; a failure becomes a notice. */
export async function mutate(action: () => Promise<void>) {
  if (work.busy) return
  work.busy = true
  try {
    await action()
  } catch (e) {
    notifyError(e)
  } finally {
    work.busy = false
  }
}
