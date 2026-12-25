import type { SettingKey } from '../../../shared/constants/settings.ts'
import type { IconName } from '../../components/icons.tsx'
import type { SettingsPage } from '../../stores/app.ts'

export type Field = { key: SettingKey; label: string; hint?: string } & (
  | { type: 'switch' }
  | { type: 'number'; min: number; max: number; unit?: string }
  | { type: 'choice'; options: [value: string | number, label: string, hint?: string][] }
)
const verdicts: [string, string][] = [['ask', 'Sor'], ['deny', 'İzin verme']]

export const settingsPages: Record<SettingsPage, { label: string; icon: IconName; prefix?: string; intro?: string; fields?: Field[] }> = {
  general: { label: 'Genel', icon: 'settings', prefix: 'general', fields: [
    { key: 'general.autoUpdate', label: 'Otomatik güncelle', hint: 'Kurulu uygulama yeni sürümü arka planda indirir. Üst çubuktaki Güncelle ile hemen, basmazsan kapanışta kurulur.', type: 'switch' },
    { key: 'general.openLast', label: 'Açılışta son projeyi aç', type: 'switch' }, { key: 'general.confirmClose', label: 'Görev sürerken kapatmadan önce sor', type: 'switch' }] },
  appearance: { label: 'Görünüm', icon: 'palette', prefix: 'appearance', fields: [
    { key: 'appearance.scale', label: 'Ölçek', type: 'choice', options: [0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map(v => [v, `%${Math.round(v * 100)}`]) },
    { key: 'appearance.motion', label: 'Animasyonlar', type: 'choice', options: [['auto', 'Sistem', 'Windows ayarını izler'], ['on', 'Açık'], ['off', 'Kapalı']] }] },
  accounts: { label: 'Hesaplarım', icon: 'users' },
  providers: { label: 'Sağlayıcılar ve modeller', icon: 'link' },
  agents: { label: 'Uzmanlar', icon: 'chat' },
  teams: { label: 'Ekipler', icon: 'users' },
  quota: { label: 'Kota yönetimi', icon: 'gauge', prefix: 'quota', intro: 'Kalan kota bu eşiklerin altına indikçe Trio önce eforu düşürür, sonra yedek araca yönelir. Bitince bekler.', fields: [
    { key: 'quota.switching', label: 'Gerektiğinde yedek araca geç', hint: 'Her geçiş görevde bildirilir', type: 'switch' },
    { key: 'quota.normal', label: 'Normal kullanım eşiği', hint: 'Altında normal işler düşük eforla', type: 'number', min: 1, max: 100, unit: '%' },
    { key: 'quota.economy', label: 'Alternatif eşiği', hint: 'Altında yedek araca öncelik', type: 'number', min: 1, max: 100, unit: '%' },
    { key: 'quota.protect', label: 'Koruma eşiği', hint: 'Altında mümkünse hiç kullanma', type: 'number', min: 1, max: 100, unit: '%' },
    { key: 'quota.refreshMinutes', label: 'Yenileme aralığı', type: 'number', min: 1, max: 120, unit: 'dk' }] },
  memory: { label: 'Proje hafızası', icon: 'memory', prefix: 'memory', fields: [
    { key: 'memory.enabled', label: 'Hafızayı kullan', type: 'switch' }, { key: 'memory.summaries', label: 'Biten görevleri özetle', type: 'switch' },
    { key: 'memory.suggestions', label: 'Asistanın önerdiği kayıtlar', type: 'choice', options: [['ask', 'Bana sor'], ['auto', 'Kendiliğinden ekle'], ['off', 'Kapalı']] },
    { key: 'memory.items', label: 'Göreve eklenecek en çok kayıt', type: 'number', min: 0, max: 40 }] },
  index: { label: 'Dosya dizini', icon: 'search', prefix: 'index', fields: [
    { key: 'index.enabled', label: 'Projeyi dizinle', hint: 'Dosya arama ve otomatik seçim bununla çalışır', type: 'switch' }, { key: 'index.maxFiles', label: 'Otomatik seçilecek en çok dosya', type: 'number', min: 1, max: 40 },
    { key: 'index.contextChars', label: 'Bağlam sınırı', type: 'number', min: 8000, max: 400000, unit: 'karakter' }, { key: 'index.maxFileKb', label: 'Dizinlenecek en büyük dosya', type: 'number', min: 16, max: 4096, unit: 'KB' }] },
  permissions: { label: 'Yetkiler ve güvenlik', icon: 'shield', prefix: 'permissions', intro: 'Çalışma biçimi yalnız açık projeyi etkiler. Öbür ayarlar bütün projelerde geçerlidir: "İzin verme" dediğin işlem tam izinli projede de çalışmaz.', fields: [
    { key: 'permissions.autonomy', label: 'Kod değişiklikleri', type: 'choice', options: [['controlled', 'Yaz, geri dönüş noktası al'], ['ask', 'Her değişiklikte sor']] },
    { key: 'permissions.file.delete', label: 'Dosya silme', type: 'choice', options: [['allow', 'İzin ver'], ...verdicts] }, { key: 'permissions.command.run', label: 'Komut çalıştırma', type: 'choice', options: verdicts },
    { key: 'permissions.package.install', label: 'Paket yükleme', type: 'choice', options: verdicts }, { key: 'permissions.package.remove', label: 'Paket kaldırma', type: 'choice', options: verdicts }, { key: 'permissions.git.push', label: 'Git push', type: 'choice', options: verdicts }] },
  skills: { label: "Skill'ler", icon: 'book', prefix: 'skills', intro: "Claude, Codex ve Antigravity için kurduğun ve eklentilerinden gelen skill'ler. Mesajın başına / yazıp seçtiğin o görevde kullanılır. Burada açtıklarının adı ve açıklaması her proje görevine eklenir, asistan uygun görürse kendisi okur." },
  mcp: { label: 'MCP sunucuları', icon: 'server', prefix: 'mcp', intro: "Claude, Codex ve Antigravity'de tanımladığın ve eklentilerinden gelen sunucular. Burada açtığını hangi asistan çalışırsa çalışsın kullanabilir. Sunucuların yaptığını Trio geri alamaz; bu yüzden hepsi kapalı başlar." },
  tasks: { label: 'Görevler', icon: 'clipboard', prefix: 'tasks', fields: [
    { key: 'tasks.commandRounds', label: 'Komuttan sonra devam turu', hint: 'Yazma ve plan görevlerinde komut sonucu veya ret sonrası devam eder. Her tur ek model kotası kullanabilir. 0 kapatır.', type: 'number', min: 0, max: 10 },
    { key: 'tasks.crossReview', label: 'Kodu başka asistan denetlesin', hint: 'Kod değişince farkı, yazandan başka bir asistan inceler. Şart bulduğu hata projeye yazılmadan düzeltilir. Her denetim ek kota kullanır.', type: 'switch' },
    { key: 'tasks.docs', label: 'Kod değişince belgeleri de güncelle', hint: 'Yazma görevlerinde asistandan ilgili belgeleri güncellemesini ister.', type: 'switch' },
    { key: 'tasks.parallel', label: 'Aynı anda en çok görev', type: 'number', min: 1, max: 6 }, { key: 'tasks.perProvider', label: 'Araç başına en çok çağrı', type: 'number', min: 1, max: 4 },
    { key: 'tasks.timeoutMinutes', label: 'Adım süre sınırı', type: 'number', min: 1, max: 90, unit: 'dk' }, { key: 'tasks.fixRounds', label: 'Denetim hata bulursa düzeltme turu', type: 'number', min: 0, max: 3 },
    { key: 'tasks.goalRounds', label: 'Hedef tur sınırı', type: 'number', min: 1, max: 5 }] },
  editor: { label: 'Düzenleyici', icon: 'edit', prefix: 'editor', fields: [
    { key: 'editor.fontSize', label: 'Yazı boyutu', type: 'number', min: 9, max: 28, unit: 'px' }, { key: 'editor.wordWrap', label: 'Uzun satırı alta sar', type: 'switch' }] },
  terminal: { label: 'Terminal', icon: 'terminal', prefix: 'terminal', fields: [
    { key: 'terminal.shell', label: 'Kabuk', hint: 'Yeni açılan terminallerde geçerli', type: 'choice', options: [['powershell.exe', 'Windows PowerShell'], ['pwsh.exe', 'PowerShell 7'], ['cmd.exe', 'Komut İstemi']] }, { key: 'terminal.fontSize', label: 'Yazı boyutu', type: 'number', min: 9, max: 28, unit: 'px' }] },
  obsidian: { label: 'Obsidian', icon: 'layers', prefix: 'obsidian', intro: 'Projenin kasadaki takip sayfasını görevlerde asistana okutur, kararları ve ölçümleri o sayfaya yazar. Kasada AGENTS.md, Bilgi/Kayıt.md ve Projeler klasörü bulunmalıdır.' },
  shortcuts: { label: 'Klavye kısayolları', icon: 'keyboard', prefix: 'shortcuts' },
  notifications: { label: 'Bildirimler', icon: 'bell', prefix: 'notifications', intro: 'Yalnız pencere önde değilken gösterilir.', fields: [{ key: 'notifications.finish', label: 'Görev bitince', type: 'switch' }, { key: 'notifications.approval', label: 'Onay gerekince', type: 'switch' }] },
  storage: { label: 'Depolama ve yedekler', icon: 'database', prefix: 'storage', fields: [{ key: 'storage.checkpointDays', label: 'Geri dönüş noktalarını sakla', type: 'number', min: 1, max: 365, unit: 'gün' }, { key: 'storage.backups', label: 'Saklanan veritabanı yedeği', type: 'number', min: 1, max: 60 }] },
  about: { label: 'Hakkında', icon: 'info' }
}
