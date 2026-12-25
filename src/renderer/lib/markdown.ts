import hljs from 'highlight.js/lib/common'
import { Marked } from 'marked'
import { isShellLanguage } from '../../shared/shell.ts'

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
const create = (runnable: boolean) => new Marked({
  gfm: true, breaks: true,
  renderer: {
    html: ({ text }) => escapeHtml(text),
    image: ({ text, href }) => escapeHtml(text || href),
    link({ href, tokens }) {
      const label = this.parser.parseInline(tokens)
      return /^https?:\/\//i.test(href) ? `<a href="${escapeHtml(href)}" title="${escapeHtml(href)}">${label}</a>` : label
    },
    code: ({ text, lang, raw }) => {
      const language = (lang ?? '').split(/\s/)[0]!.toLowerCase()
      // Kapanmamış çit yarım kalmış yanıttır; yarım komut çalıştırılmaz.
      const run = runnable && isShellLanguage(language) && text.trim() && /\n[ \t]*(`{3,}|~{3,})\s*$/.test(raw)
      return `<div class="code"><div class="code-bar"><span class="grow">${escapeHtml(language || 'metin')}</span>${run ? `<button type="button" data-run="${language}">Terminalde çalıştır</button>` : ''}<button type="button" data-copy>Kopyala</button></div><pre tabindex="0"><code>${highlight(text, language)}</code></pre></div>`
    },
    table(token) {
      const row = (cells: typeof token.header, tag: string) => `<tr>${cells.map(c => `<${tag}${c.align ? ` style="text-align:${c.align}"` : ''}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('')}</tr>`
      return `<div class="table"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map(r => row(r, 'td')).join('')}</tbody></table></div>`
    }
  }
})
const plain = create(false)
const withRun = create(true)
/** `runnable`: kabuk bloklarına "Terminalde çalıştır" düğmesi koyar; yalnız tamamlanmış asistan yanıtında açılır. */
export const renderMarkdown = (text: string, runnable = false) => (runnable ? withRun : plain).parse(text, { async: false })
