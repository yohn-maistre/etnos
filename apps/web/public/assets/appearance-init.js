/* Paint the saved/device-clock ground and boot gate before the module loads. No network or identity. */
(() => {
  let saved = null, legacy = null
  try {
    // Saved under strata.* before the rename to ETNOS (src/device-storage.ts).
    saved = JSON.parse(localStorage.getItem('etnos.ui.appearance') || localStorage.getItem('strata.ui.appearance') || 'null')
    legacy = localStorage.getItem('etnos.ui.theme') || localStorage.getItem('strata.ui.theme')
  } catch { /* Optional device storage. */ }
  const mode = ['light', 'dark', 'clock'].includes(saved?.themeMode)
    ? saved.themeMode
    : ['light', 'dark'].includes(saved?.theme || legacy) ? saved?.theme || legacy : 'clock'
  const hour = new Date().getHours(), dark = mode === 'dark' || mode === 'clock' && (hour < 6 || hour >= 18)
  const bases = {
    catatan: [['#ebe2d2', '#f5eee2', '#2c1320'], ['#2c1320', '#351a29', '#f3eadd']],
    kabut: [['#e8eae4', '#fbfbf8', '#1a211e'], ['#0e1110', '#161a18', '#eef1ec']],
    paper: [['#f1eee8', '#faf8f2', '#24221e'], ['#12110f', '#1b1916', '#f4f0e8']],
    graphite: [['#fafafa', '#ffffff', '#171717'], ['#0a0a0a', '#171717', '#f5f5f5']],
    stone: [['#eeefec', '#fafbf8', '#20241e'], ['#10120f', '#191c17', '#edf2e9']],
    ink: [['#edf0f4', '#fafbfd', '#1c2532'], ['#0c1015', '#151b23', '#edf2f9']],
  }
  // Saves before version 4 move to Grafit (src/lib/appearance.svelte.ts).
  const base = saved?.version === 4 && Object.hasOwn(bases, saved?.base) ? saved.base : 'graphite'
  const [ground, surface, ink] = bases[base][dark ? 1 : 0]
  const rawAccent = typeof saved?.accent === 'string' && /^#[0-9a-f]{6}$/i.test(saved.accent) ? saved.accent : '#1f5ea8'
  const brand = base === 'catatan' && dark && rawAccent.toLowerCase() === '#6b2550' ? '#e3ab6c' : rawAccent
  const root = document.documentElement
  root.style.setProperty('--page-ground', ground)
  root.style.setProperty('--reading-surface', surface)
  root.style.setProperty('--foreground', ink)
  root.style.setProperty('--brand', brand)
  root.style.backgroundColor = 'var(--page-ground)'
  root.style.colorScheme = dark ? 'dark' : 'light'
  root.classList.toggle('dark', dark)
  const skip = location.pathname !== '/' || /[?&]titip-suara=1(?:&|$)/.test(location.search)
  root.dataset.boot = skip ? 'skip' : 'on'
  if (!skip) {
    window.__etnosBootAt = Date.now()
    // Safety release so a stalled script load never traps the page.
    setTimeout(() => {
      if (root.dataset.boot === 'on') {
        root.dataset.boot = 'skip'
        document.getElementById('etnos-boot')?.remove()
      }
    }, 8000)
  }
})()
