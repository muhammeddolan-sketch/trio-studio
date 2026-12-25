// Çeviri, düzenleyicinin öbür modüllerinden önce yüklenmeli.
import 'monaco-editor/nls/lang/tr.js'
import 'monaco-editor/features/codeEditor/register.js'
import 'monaco-editor/features/codicon/register.js'
import 'monaco-editor/features/diffEditor/register.js'
import 'monaco-editor/features/bracketMatching/register.js'
import 'monaco-editor/features/caretOperations/register.js'
import 'monaco-editor/features/clipboard/register.js'
import 'monaco-editor/features/comment/register.js'
import 'monaco-editor/features/cursorUndo/register.js'
import 'monaco-editor/features/dnd/register.js'
import 'monaco-editor/features/find/register.js'
import 'monaco-editor/features/folding/register.js'
import 'monaco-editor/features/indentation/register.js'
import 'monaco-editor/features/lineSelection/register.js'
import 'monaco-editor/features/linesOperations/register.js'
import 'monaco-editor/features/links/register.js'
import 'monaco-editor/features/longLinesHelper/register.js'
import 'monaco-editor/features/multicursor/register.js'
import 'monaco-editor/features/readOnlyMessage/register.js'
import 'monaco-editor/features/smartSelect/register.js'
import 'monaco-editor/features/toggleTabFocusMode/register.js'
import 'monaco-editor/features/unusualLineTerminators/register.js'
import 'monaco-editor/features/wordOperations/register.js'
import 'monaco-editor/features/wordPartOperations/register.js'
import 'monaco-editor/languages/definitions/bat/register.js'
import 'monaco-editor/languages/definitions/cpp/register.js'
import 'monaco-editor/languages/definitions/csharp/register.js'
import 'monaco-editor/languages/definitions/css/register.js'
import 'monaco-editor/languages/definitions/dart/register.js'
import 'monaco-editor/languages/definitions/dockerfile/register.js'
import 'monaco-editor/languages/definitions/go/register.js'
import 'monaco-editor/languages/definitions/graphql/register.js'
import 'monaco-editor/languages/definitions/html/register.js'
import 'monaco-editor/languages/definitions/ini/register.js'
import 'monaco-editor/languages/definitions/java/register.js'
import 'monaco-editor/languages/definitions/javascript/register.js'
import 'monaco-editor/languages/definitions/kotlin/register.js'
import 'monaco-editor/languages/definitions/less/register.js'
import 'monaco-editor/languages/definitions/lua/register.js'
import 'monaco-editor/languages/definitions/markdown/register.js'
import 'monaco-editor/languages/definitions/php/register.js'
import 'monaco-editor/languages/definitions/powershell/register.js'
import 'monaco-editor/languages/definitions/python/register.js'
import 'monaco-editor/languages/definitions/ruby/register.js'
import 'monaco-editor/languages/definitions/rust/register.js'
import 'monaco-editor/languages/definitions/scss/register.js'
import 'monaco-editor/languages/definitions/shell/register.js'
import 'monaco-editor/languages/definitions/sql/register.js'
import 'monaco-editor/languages/definitions/swift/register.js'
import 'monaco-editor/languages/definitions/typescript/register.js'
import 'monaco-editor/languages/definitions/xml/register.js'
import 'monaco-editor/languages/definitions/yaml/register.js'
import { editor, languages } from 'monaco-editor/editor.js'
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import { baseName } from '../../lib/format.ts'

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }

// JSON'un kendi desteği ayrı bir işçi süreci ister; renklendirme için JavaScript kuralları yeter.
languages.register({ id: 'json', extensions: ['.json', '.jsonc', '.json5', '.webmanifest', '.map'] })
languages.registerTokensProviderFactory('json', { create: async () => (await import('monaco-editor/languages/definitions/javascript/javascript.js')).language })
void import('monaco-editor/languages/definitions/javascript/javascript.js').then(js => languages.setLanguageConfiguration('json', js.conf))
languages.register({ id: 'html', extensions: ['.vue', '.svelte', '.astro'] })
languages.register({ id: 'ini', extensions: ['.toml', '.conf', '.cfg'] })
languages.register({ id: 'shell', extensions: ['.bash', '.zsh'] })

const css = getComputedStyle(document.documentElement)
const color = (name: string) => css.getPropertyValue(`--${name}`).trim()
const rule = (name: string, ...tokens: string[]) => tokens.map(token => ({ token, foreground: color(name).slice(1) }))
editor.defineTheme('trio', {
  base: 'vs-dark', inherit: true,
  rules: [
    ...rule('ink', '', 'identifier'), ...rule('dim', 'delimiter'), { token: 'comment', foreground: '89928f' }, ...rule('peach', 'keyword', 'tag', 'metatag'),
    ...rule('lime', 'string', 'regexp', 'attribute.value'), ...rule('amber', 'number', 'attribute.name', 'attribute.value.number', 'attribute.value.unit', 'variable', 'constant'),
    ...rule('sky', 'type', 'entity', 'predefined'), ...rule('violet', 'annotation', 'meta', 'tag.id', 'tag.class'), ...rule('rose', 'invalid')
  ],
  colors: {
    'editor.background': color('bg'), 'editor.foreground': color('ink'), 'editorCursor.foreground': color('lime'), 'editorLineNumber.foreground': '#6d757d', 'editorLineNumber.activeForeground': color('dim'),
    'editor.lineHighlightBackground': '#ffffff08', 'editor.lineHighlightBorder': '#00000000', 'editor.selectionBackground': '#cff78c33', 'editor.inactiveSelectionBackground': '#cff78c1f',
    'editor.findMatchBackground': '#f2cd6d66', 'editor.findMatchHighlightBackground': '#f2cd6d2b',
    'editorBracketMatch.background': '#ffffff1a', 'editorBracketMatch.border': '#00000000',
    // Parantezler tek renk; yalnız eşi olmayan ayrılır.
    ...Object.fromEntries([1, 2, 3].map(n => [`editorBracketHighlight.foreground${n}`, color('dim')])), 'editorBracketHighlight.unexpectedBracket.foreground': color('rose'), 'editorIndentGuide.background1': '#ffffff0d', 'editorIndentGuide.activeBackground1': '#ffffff24',
    'editorWidget.background': '#25292d', 'editorWidget.border': '#00000000', 'widget.shadow': '#00000088', 'input.background': color('deep'), 'input.foreground': color('ink'), 'inputOption.activeBackground': '#cff78c33',
    'inputOption.activeBorder': '#00000000', focusBorder: color('lime'),
    'scrollbarSlider.background': '#ffffff1c', 'scrollbarSlider.hoverBackground': '#ffffff2e', 'scrollbarSlider.activeBackground': '#ffffff38', 'scrollbar.shadow': '#00000000', 'editorOverviewRuler.border': '#00000000',
    'diffEditor.insertedLineBackground': color('add'), 'diffEditor.removedLineBackground': color('del'), 'diffEditor.insertedTextBackground': '#cff78c26', 'diffEditor.removedTextBackground': '#ffa77e26',
    'diffEditor.diagonalFill': '#ffffff0a', 'diffEditor.unchangedRegionBackground': color('panel'), 'diffEditor.unchangedRegionForeground': color('dim')
  }
})

export function languageOf(path: string) {
  const name = baseName(path).toLowerCase()
  return languages.getLanguages().find(l => l.filenames?.some(f => f.toLowerCase() === name) || l.extensions?.some(e => name.endsWith(e)))?.id ?? 'plaintext'
}
export const createModel = (path: string, text: string) => editor.createModel(text, languageOf(path))
export const setLanguage = (model: editor.ITextModel, path: string) => editor.setModelLanguage(model, languageOf(path))

export const options = (fontSize: number, wrap: boolean): editor.IEditorOptions & editor.IGlobalEditorOptions => {
  const still = document.documentElement.dataset.motion === 'off'
  return {
    theme: 'trio', fontFamily: "'Cascadia Mono', Consolas, monospace", fontSize, lineHeight: 1.55, wordWrap: wrap ? 'on' : 'off', automaticLayout: true, fixedOverflowWidgets: true,
    minimap: { enabled: false }, stickyScroll: { enabled: false }, scrollBeyondLastLine: false, overviewRulerBorder: false, renderLineHighlight: 'all', roundedSelection: false,
    padding: { top: 6, bottom: 12 }, lineNumbersMinChars: 4, scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false }, cursorBlinking: still ? 'solid' : 'blink', smoothScrolling: !still
  }
}
export { editor }
