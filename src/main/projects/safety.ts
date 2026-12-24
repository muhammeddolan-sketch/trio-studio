import fs from 'node:fs'
import path from 'node:path'

const reserved = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i
const illegal = /[\\/:*?"<>|\u0000-\u001f]|[. ]$/

export const ignoredDirs = new Set([
  'node_modules', 'dist', 'build', 'target', 'vendor', 'bin', 'obj', 'out', 'coverage', 'venv', '.venv', '__pycache__',
  '.git', '.svn', '.hg', '.next', '.nuxt', '.output', '.svelte-kit', '.cache', '.turbo', '.parcel-cache', '.vite',
  '.gradle', '.idea', '.vs', '.dart_tool', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', 'site-packages', 'pods'
])
const secretDirs = new Set(['.ssh', '.aws', '.azure', '.gnupg', '.kube', '.docker'])
const secretFiles = /^(\.env.*|\.npmrc|\.netrc|_netrc|\.pypirc|\.git-credentials|\.htpasswd|id_(rsa|dsa|ecdsa|ed25519).*|auth\.json|oauth_creds\.json|cookies?(\..*)?)$|\.(pem|key|pfx|p12|jks|keystore|kdbx|ppk|gpg|asc)$/i
const secretWords = /secret|credential|passw(or)?d|token|api[-_]?key|private[-_]?key|service[-_]?account/i
const dataFile = /(^[^.]+|\.(json|ya?ml|toml|ini|txt|xml|properties|conf|cfg|csv|env|local))$/i
const secretContent = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bsk-(?:ant|proj)-[\w-]{20,}|\bsk_live_[0-9a-zA-Z]{20,}|\bAIza[\w-]{35}\b|\bxox[baprs]-[\w-]{20,}/

export const textFile = /\.(js|jsx|mjs|cjs|ts|tsx|mts|cts|html?|css|scss|sass|less|vue|svelte|astro|mdx?|txt|jsonc?|json5|py|rs|go|java|cs|cpp|cc|c|hpp|h|sql|kts?|dart|swift|php|rb|ya?ml|toml|xml|svg|graphql|gql|proto|sh|bash|ps1|psm1|bat|cmd|ini|cfg|conf|properties|gradle|lua|r|jl|ex|exs|erl|hs|clj|scala|tf|csv|log|diff|patch|editorconfig|gitignore|gitattributes|prettierrc|eslintrc)$|(^|\/)(dockerfile|makefile|license|readme|procfile|justfile)$/i

export const isIgnored = (rel: string) => rel.split('/').some(part => ignoredDirs.has(part.toLowerCase()))

export function isSecret(rel: string) {
  const parts = rel.split('/')
  const name = parts.at(-1)!
  if (/^\.env\.(example|sample|template)$/i.test(name)) return false
  return parts.some(p => secretDirs.has(p.toLowerCase())) || secretFiles.test(name) || (secretWords.test(name) && dataFile.test(name))
}

export const hasSecretContent = (text: string) => secretContent.test(text)

export function checkName(name: string) {
  if (!name || name.length > 200 || name === '.' || name === '..' || illegal.test(name) || reserved.test(name)) {
    throw new Error(`Geçersiz ad: ${name || '(boş)'}`)
  }
  return name
}

export function normalizeRel(rel: string) {
  const clean = rel.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '')
  if (!clean || clean.length > 400 || clean.startsWith('/')) throw new Error(`Geçersiz yol: ${rel}`)
  for (const part of clean.split('/')) checkName(part)
  return clean
}

/** Yolu proje içinde çözer. Bağlantı (symlink, junction) ve sabit bağ üzerinden dışarı çıkışı engeller. */
export function resolveInside(root: string, rel: string) {
  const clean = normalizeRel(rel)
  if (fs.realpathSync.native(root) !== root) throw new Error('Proje klasörü değişti. Projeyi yeniden aç.')
  let current = root
  for (const part of clean.split('/')) {
    current = path.join(current, part)
    const stat = fs.lstatSync(current, { throwIfNoEntry: false })
    if (!stat) continue
    if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink > 1)) throw new Error(`Bağlantılı dosya engellendi: ${clean}`)
  }
  return current
}

export function checkRoot(folder: string) {
  const root = fs.realpathSync.native(folder)
  if (!fs.statSync(root).isDirectory()) throw new Error('Bir klasör seç.')
  if (path.parse(root).root === root) throw new Error('Sürücünün kendisi proje olamaz. Bir alt klasör seç.')
  const same = (a?: string) => !!a && path.resolve(a).toLowerCase() === root.toLowerCase()
  const inside = (a?: string) => !!a && (root.toLowerCase() + '\\').startsWith(path.resolve(a).toLowerCase() + '\\')
  if (same(process.env.USERPROFILE) || same(process.env.APPDATA) || same(process.env.LOCALAPPDATA)) throw new Error('Kullanıcı klasörünün kendisi proje olamaz.')
  if (inside(process.env.SystemRoot) || inside(process.env.ProgramFiles)) throw new Error('Sistem klasörü proje olamaz.')
  return root
}
