import { createStore } from './store.ts'

export type Size = 'fit' | 'desktop' | 'tablet' | 'mobile' | 'custom'

/** `turn` yalnız biz adres verince artar; sayfanın kendi gezinmesi `url`i değiştirir ama yeniden yükletmez. */
export const preview = createStore({ url: '', turn: 0, size: 'fit' as Size, width: 1024, height: 768 })
export const visit = (url: string) => preview.set(s => ({ url, turn: s.turn + 1 }))
