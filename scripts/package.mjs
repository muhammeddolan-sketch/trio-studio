import path from 'node:path'
import { build } from 'electron-builder'

// Önce `npm run build`. Çıktı release/win-unpacked; "nsis" verilirse yanında kurulum dosyası da çıkar.
const root = path.resolve(import.meta.dirname, '..')
await build({
  projectDir: root, win: [process.argv[2] ?? 'dir'], x64: true, publish: 'never',
  config: {
    // Kısayoldaki kimlik main.ts'teki setAppUserModelId ile aynı olmalı, yoksa Windows bildirimleri gelmez.
    appId: 'com.triostudio.app', productName: 'Trio Studio', directories: { output: 'release' }, electronDist: 'node_modules/electron/dist',
    files: ['dist/**', 'package.json', '!node_modules/node-pty/{build,deps,src,scripts,third_party}/**', '!node_modules/node-pty/prebuilds/{darwin-*,win32-arm64}/**', '!**/*.{pdb,map,test.js}'],
    asarUnpack: ['node_modules/node-pty/**'], npmRebuild: false, electronLanguages: ['tr', 'en-US'],
    publish: { provider: 'github', owner: 'muhammeddolan-sketch', repo: 'trio-studio' },
    // Yönetici izni istemeden kullanıcıya kurar. Kaldırınca %APPDATA%\Trio Studio (sohbetler, ayarlar, yedekler) kalır.
    nsis: { artifactName: 'Trio-Studio-Setup-${version}.exe', installerLanguages: ['tr_TR', 'en_US'], differentialPackage: false, packElevateHelper: false }
  }
})
