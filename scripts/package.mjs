import path from 'node:path'
import { build } from 'electron-builder'

// Önce `npm run build`. Çıktı release/win-unpacked.
const root = path.resolve(import.meta.dirname, '..')
await build({
  projectDir: root, win: ['dir'], x64: true, publish: 'never',
  config: {
    appId: 'studio.trio', productName: 'Trio Studio', directories: { output: 'release' }, electronDist: 'node_modules/electron/dist',
    files: ['dist/**', 'package.json', '!node_modules/node-pty/{deps,src,scripts,third_party}/**', '!**/*.{pdb,map}'],
    asarUnpack: ['node_modules/node-pty/**'], npmRebuild: false, electronLanguages: ['tr', 'en-US']
  }
})
