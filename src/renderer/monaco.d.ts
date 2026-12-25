/** Dil kurallarının tip dosyası pakette yok. */
declare module 'monaco-editor/languages/definitions/javascript/javascript.js' {
  import type { languages } from 'monaco-editor/editor.js'
  export const conf: languages.LanguageConfiguration
  export const language: languages.IMonarchLanguage
}
