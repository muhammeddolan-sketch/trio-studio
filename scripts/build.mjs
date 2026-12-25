import fs from 'node:fs'
import react from '@vitejs/plugin-react'
import { build } from 'vite'

const root = new URL('..', import.meta.url)
const at = rel => new URL(rel, root).pathname.replace(/^\/(\w:)/, '$1')
const dev = process.argv.includes('--dev')
const common = { configFile: false, root: at('.'), logLevel: 'warn', define: { 'process.env.NODE_ENV': JSON.stringify(dev ? 'development' : 'production') } }
// Çıktıya gömülen paketlerin lisans metinleri paketlenen uygulamayla gider.
const license = { fileName: 'licenses.md' }
const node = (outDir, input, output) => ({
  ...common, publicDir: false,
  build: { outDir: at(outDir), emptyOutDir: true, ssr: true, target: 'node24', minify: false, license, rollupOptions: { input, external: [/^electron$/, /^node:/, 'node-pty'], output } },
  ssr: { noExternal: true, external: ['electron', 'node-pty'] }
})

await Promise.all([
  build(node('dist/main', { main: at('src/main/main.ts'), indexWorker: at('src/main/indexing/worker.ts') }, { format: 'es', entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js' }))
    .then(() => fs.copyFileSync(at('src/main/eski.html'), at('dist/main/eski.html'))),
  build(node('dist/preload', { preload: at('src/preload/preload.ts') }, { format: 'cjs', entryFileNames: '[name].cjs' })),
  build({
    ...common, root: at('src/renderer'), base: './', plugins: [react()], publicDir: at('src/renderer/public'),
    build: { outDir: at('dist/renderer'), emptyOutDir: true, target: 'chrome140', license, sourcemap: dev, chunkSizeWarningLimit: 5000 }
  })
])
console.log('Derleme hazır: dist/')
