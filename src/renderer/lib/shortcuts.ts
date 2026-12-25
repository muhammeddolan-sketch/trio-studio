export const shortcutDefs = {
  newChat: ['Yeni sohbet', 'Ctrl+N'], palette: ['Komut paleti', 'Ctrl+K'], files: ['Dosya ara', 'Ctrl+P'], find: ['Sohbetlerde ara', 'Ctrl+F'],
  left: ['Sol panel', 'Ctrl+B'], right: ['Sağ panel', 'Ctrl+Shift+B'], bottom: ['Alt panel', 'Ctrl+J'], focus: ['Yalnız sohbet', 'Ctrl+Shift+F'], save: ['Dosyayı kaydet', 'Ctrl+S'], closeTab: ['Sekmeyi kapat', 'Ctrl+W'], settings: ['Ayarlar', 'Ctrl+,']
} as const satisfies Record<string, readonly [string, string]>
export type ShortcutId = keyof typeof shortcutDefs
export const shortcutIds = Object.keys(shortcutDefs) as ShortcutId[]

export function comboOf(event: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; key: string; code: string }) {
  if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(event.key)) return null
  const key = event.code.startsWith('Key') ? event.code.slice(3) : event.code.startsWith('Digit') ? event.code.slice(5) : event.key.length === 1 ? event.key.toUpperCase() : event.key
  return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', key].filter(Boolean).join('+')
}
export const comboFor = (id: ShortcutId, custom: Record<string, string>) => custom[id] ?? shortcutDefs[id][1]
