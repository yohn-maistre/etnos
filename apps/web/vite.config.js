import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { paraglideVitePlugin } from '@inlang/paraglide-js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// public/assets/appearance-init.js keeps its name, and /assets/* is cached for a year (public/_headers), so the page
// asks for it with its content hash: a changed file is a new address.
const versionedAppearanceInit = {
  name: 'versioned-appearance-init',
  transformIndexHtml(html) {
    const hash = createHash('sha256').update(readFileSync(new URL('./public/assets/appearance-init.js', import.meta.url))).digest('hex').slice(0, 10)
    return html.replace('/assets/appearance-init.js"', `/assets/appearance-init.js?v=${hash}"`)
  },
}
export default defineConfig({
  plugins: [paraglideVitePlugin({ project: './project.inlang' }), versionedAppearanceInit, tailwindcss(), svelte({
      // LayerChart's component styles are injected by the component itself; the dev server cannot serve them as virtual CSS.
      dynamicCompileOptions: ({ filename }) => (filename.includes('node_modules/layerchart/') ? { css: 'injected' } : undefined),
    })],
  resolve: {
    alias: { $lib: fileURLToPath(new URL('./src/lib', import.meta.url)) },
  },
  esbuild: { tsconfigRaw: {} },
  // The OpenUI and LayerChart packages ship TypeScript inside .svelte files; the Svelte plugin compiles it, esbuild cannot.
  optimizeDeps: { exclude: ['@openuidev/svelte-lang', 'layerchart'], include: ['@openuidev/lang-core', 'zod'] },
  build: { target: 'es2022', sourcemap: false },
})
