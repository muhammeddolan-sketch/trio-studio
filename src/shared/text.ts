/** Türkçe harfleri ve büyük/küçük farkını kaldırır; arama iki tarafta da bununla eşleşir. */
export const fold = (text: string) =>
  text.replace(/[İIı]/g, 'i').toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '')

/** LoginButton ve login_button → "Login Button": tanımlayıcı parçaları tek tek aranabilsin. */
export const splitIdentifiers = (text: string) =>
  text.replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2').replace(/_/g, ' ')

export const words = (text: string) => fold(splitIdentifiers(text)).match(/[\p{L}\p{N}]{2,}/gu) ?? []

export const clip = (text: string, max: number) => (text.length <= max ? text : text.slice(0, max - 1).trimEnd() + '…')

export const isLocalUrl = (value: string) => {
  try { const u = new URL(value); return /^https?:$/.test(u.protocol) && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) && !u.username } catch { return false }
}
/** Sunucusuz düz sitenin önizleme adresi. Baştaki harf, kimliği sayı sanan adres ayrıştırıcısı içindir. */
export const pageUrl = (projectId: string, rel: string) => `proje://p${projectId}/${rel.split('/').map(encodeURIComponent).join('/')}`
export const isPreviewUrl = (value: string) => value.startsWith('proje://') || isLocalUrl(value)

export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

const suffix = /(?:l[ae]r|[iu]n|n[iu]|[dt][ae]n?|ki|y[iuae]|s[iu]|l[ae]|[iuae])$/
/** "butonun", "butonlar" → "buton". Ön ek aramasıyla birlikte kullanılır, bu yüzden kaba olması yeter. */
export function stem(word: string) {
  while (word.length > 4) {
    const next = word.replace(suffix, '')
    if (next === word || next.length < 4) break
    word = next
  }
  return word
}

const stopWords = new Set('ve veya ile icin bir bu su o da de mi mu ki ne cok daha en gibi ama sonra once her hem ya the a an and or of to in on is it for with bana ben sen lutfen olan olarak var yok'.split(' '))
export const keywords = (text: string) => [...new Set(words(text).filter(w => !stopWords.has(w)))]
