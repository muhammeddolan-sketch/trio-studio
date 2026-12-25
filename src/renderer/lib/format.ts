import type { MemoryCategory, ProviderId, StepKind, TaskStatus } from '../../shared/types/domain.ts'

export const kindNames: Record<StepKind, string> = {
  chat: 'Sohbet', plan: 'Plan', design: 'Tasarım', code: 'Geliştirme', review: 'İnceleme', test: 'Test', doc: 'Belge', research: 'Araştırma'
}
export const statusNames: Record<TaskStatus, string> = {
  queued: 'Bekliyor', preparing: 'Hazırlanıyor', running: 'Çalışıyor', approval: 'Onay bekliyor', quota: 'Kota bekliyor', paused: 'Duraklatıldı',
  succeeded: 'Başarılı', failed: 'Başarısız', cancelled: 'İptal edildi', recovery: 'Kurtarma gerekli'
}
export const memoryNames: Record<MemoryCategory, string> = {
  purpose: 'Proje amacı', architecture: 'Mimari', stack: 'Teknoloji', design: 'Tasarım', standards: 'Kodlama standardı', preference: 'Tercih',
  decision: 'Karar', fix: 'Çözülen hata', issue: 'Bilinen sorun', todo: 'Yapılacak', summary: 'Görev özeti'
}
export const activeStatuses: TaskStatus[] = ['queued', 'preparing', 'running', 'approval', 'quota', 'paused', 'recovery']
export const busyStatuses: TaskStatus[] = ['queued', 'preparing', 'running']
export const providerColor: Record<ProviderId, string> = { claude: 'var(--peach)', codex: 'var(--lime)', antigravity: 'var(--sky)' }

export function duration(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000))
  if (total < 60) return `${total} sn`
  const minutes = Math.floor(total / 60)
  return minutes < 60 ? `${minutes} dk ${total % 60} sn` : `${Math.floor(minutes / 60)} sa ${minutes % 60} dk`
}
export function until(at: number, now: number) {
  const minutes = Math.round((at - now) / 60_000)
  if (minutes <= 0) return 'yenilendi'
  if (minutes < 60) return `${minutes} dk sonra`
  const hours = Math.floor(minutes / 60)
  return hours < 48 ? `${hours} sa ${minutes % 60} dk sonra` : `${Math.round(hours / 24)} gün sonra`
}
export function ago(at: number) {
  const minutes = Math.floor((Date.now() - at) / 60_000)
  if (minutes < 1) return 'şimdi'
  if (minutes < 60) return `${minutes} dk`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} sa`
  if (minutes < 10_080) return `${Math.floor(minutes / 1440)} gün`
  return new Date(at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })
}
export const time = (at: number) => new Date(at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
export const dateTime = (at: number) => new Date(at).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export function bytes(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(size < 10_240 ? 1 : 0)} KB`
  return `${(size / 1024 ** 2).toFixed(1)} MB`
}
export const isImage = (file: string) => /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif)$/i.test(file)
export const isPage = (file: string) => /\.html?$/i.test(file)
export const baseName = (file: string) => file.slice(file.lastIndexOf('/') + 1)
export const parentName = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf('/')))
