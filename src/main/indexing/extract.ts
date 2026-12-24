import path from 'node:path'

export interface FileSymbol { name: string; kind: string; line: number }

const rules: [RegExp, string, RegExp[]][] = [
  [/\.(m|c)?[jt]sx?$|\.(vue|svelte|astro)$/, 'script', [
    /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([\w$]+)/, /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([\w$]+)/,
    /^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*(?::[^=]+)?=>/, /^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s+)?function/,
    /^\s*(?:export\s+)?(?:interface|type|enum)\s+([\w$]+)/, /^\s*export\s+(?:const|let|var)\s+([\w$]+)/,
    /^\s{2,}(?:public |private |static |async |get |set |#)*([\w$]+)\s*\([^)]*\)\s*(?::[^{]+)?\{\s*$/
  ]],
  [/\.py$/, 'python', [/^\s*(?:async\s+)?def\s+(\w+)/, /^\s*class\s+(\w+)/]],
  [/\.go$/, 'go', [/^func\s+(?:\([^)]*\)\s*)?(\w+)/, /^type\s+(\w+)/]],
  [/\.rs$/, 'rust', [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:fn|struct|enum|trait|mod)\s+(\w+)/]],
  [/\.(java|kt|kts|cs|dart|swift|scala|php)$/, 'class', [/\b(?:class|interface|enum|struct|record|object|trait)\s+(\w+)/, /\b(?:fun|func|function)\s+(\w+)/, /^\s+(?:public|private|protected|internal|static|final|override|async|\s)*[\w<>\[\],.?]+\s+(\w+)\s*\([^;]*\)\s*\{?\s*$/]],
  [/\.(rb)$/, 'ruby', [/^\s*(?:def|class|module)\s+([\w.?!]+)/]],
  [/\.(css|scss|sass|less)$/, 'style', [/^\s*([.#][\w-]+)[^;]*[{,]\s*$/, /^\s*(--[\w-]+)\s*:/, /^\s*@keyframes\s+([\w-]+)/]],
  [/\.mdx?$/, 'heading', [/^#{1,4}\s+(.{2,80}?)\s*#*$/]],
  [/\.sql$/, 'table', [/\bcreate\s+(?:virtual\s+)?(?:table|view|index|function)\s+(?:if\s+not\s+exists\s+)?["`[]?([\w.]+)/i]],
  [/\.html?$/, 'element', [/\bid=["']([\w-]+)["']/, /<title>([^<]{2,80})</]]
]
const keywordsOnly = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'constructor', 'else', 'new', 'await'])

export function extractSymbols(rel: string, content: string): FileSymbol[] {
  const found: FileSymbol[] = []
  const seen = new Set<string>()
  const style = /<style/.test(content) && /\.(vue|svelte|astro|html?)$/.test(rel)
  const active = rules.filter(([ext, kind]) => ext.test(rel) || (style && kind === 'style'))
  if (!active.length) return found
  const lines = content.split('\n')
  for (let i = 0; i < lines.length && found.length < 600; i++) {
    const line = lines[i]!.replace(/\r$/, '')
    if (!line || line.length > 400) continue
    for (const [, kind, patterns] of active) for (const pattern of patterns) {
      const name = line.match(pattern)?.[1]
      if (!name || keywordsOnly.has(name) || seen.has(name)) continue
      seen.add(name)
      found.push({ name, kind, line: i + 1 })
      break
    }
  }
  return found
}

const extensions = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.css', '.scss', '.py', '/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/__init__.py']

/** Dosyanın bağlı olduğu proje dosyaları. Paket adları ve çözülemeyen yollar atlanır. */
export function extractImports(rel: string, content: string, exists: (path: string) => boolean): string[] {
  const raw = new Set<string>()
  if (/\.(m|c)?[jt]sx?$|\.(vue|svelte|astro)$/.test(rel)) {
    for (const m of content.matchAll(/(?:from\s*|import\s*\(?\s*|require\(\s*|new URL\(\s*)['"]([^'"\n]{1,200})['"]/g)) raw.add(m[1]!)
  }
  if (/\.(css|scss|sass|less)$/.test(rel)) for (const m of content.matchAll(/@(?:import|use|forward)\s+(?:url\()?['"]([^'"]+)['"]/g)) raw.add(/^[./]/.test(m[1]!) ? m[1]! : './' + m[1]!)
  if (/\.(html?|vue|svelte|astro)$/.test(rel)) for (const m of content.matchAll(/\b(?:src|href)=["']([^"'#?]+)["']/g)) raw.add(/^[./]/.test(m[1]!) ? m[1]! : './' + m[1]!)
  if (/\.py$/.test(rel)) {
    for (const m of content.matchAll(/^\s*(?:from\s+([.\w]+)\s+import|import\s+([.\w]+))/gm)) {
      const name = (m[1] ?? m[2])!
      const dots = name.match(/^\.+/)?.[0].length ?? 0
      raw.add((dots ? './' + '../'.repeat(dots - 1) : '/') + name.slice(dots).replaceAll('.', '/'))
    }
  }
  const found = new Set<string>()
  for (const target of raw) {
    const alias = target.match(/^(?:@|~)\/(.+)/)?.[1]
    const bases = alias ? [`src/${alias}`, alias, `app/${alias}`] : target.startsWith('/') ? [target.slice(1), `public${target}`, `src${target}`]
      : target.startsWith('.') ? [path.posix.join(path.posix.dirname(rel), target)] : []
    const hit = bases.flatMap(base => extensions.map(ext => base.replace(/\.js$/, ext.startsWith('.ts') ? '' : '.js') + ext)).find(p => p !== rel && !p.startsWith('..') && exists(p))
    if (hit) found.add(hit)
  }
  return [...found]
}
