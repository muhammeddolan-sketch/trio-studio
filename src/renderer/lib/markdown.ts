import hljs from 'highlight.js/lib/common'
import { Marked } from 'marked'

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

const byExtension: Record<string, string> = {
  mjs: 'javascript', cjs: 'javascript', js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', mts: 'typescript', py: 'python', rs: 'rust', cs: 'csharp',
  html: 'xml', svg: 'xml', vue: 'xml', md: 'markdown', yml: 'yaml', sh: 'bash', ps1: 'bash', h: 'c', hpp: 'cpp', kt: 'kotlin', rb: 'ruby', toml: 'ini'
}
export function highlight(code: string, language = '') {
  const name = byExtension[language] ?? language
  // Çok büyük dosyada renklendirme pencereyi dondurur.
  return code.length < 200_000 && hljs.getLanguage(name) ? hljs.highlight(code, { language: name, ignoreIllegals: true }).value : escapeHtml(code)
}

/** Model metni güvenilmez: ham HTML yazı olarak gösterilir, görsel yüklenmez, yalnız web bağlantısı açılır. */
const marked = new Marked({
  gfm: true, breaks: true,
  renderer: {
    html: ({ text }) => escapeHtml(text),
    image: ({ text, href }) => escapeHtml(text || href),
    link({ href, tokens }) {
      const label = this.parser.parseInline(tokens)
      return /^https?:\/\//i.test(href) ? `<a href="${escapeHtml(href)}" title="${escapeHtml(href)}">${label}</a>` : label
    },
    code: ({ text, lang }) => {
      const language = (lang ?? '').split(/\s/)[0]!.toLowerCase()
      return `<div class="code"><div class="code-bar"><span>${escapeHtml(language || 'metin')}</span><button type="button" data-copy>Kopyala</button></div><pre tabindex="0"><code>${highlight(text, language)}</code></pre></div>`
    },
    table(token) {
      const row = (cells: typeof token.header, tag: string) => `<tr>${cells.map(c => `<${tag}${c.align ? ` style="text-align:${c.align}"` : ''}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('')}</tr>`
      return `<div class="table"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map(r => row(r, 'td')).join('')}</tbody></table></div>`
    }
  }
})
export const renderMarkdown = (text: string) => marked.parse(text, { async: false })
