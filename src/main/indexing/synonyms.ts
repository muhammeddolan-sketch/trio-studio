/** Türkçe istek ile İngilizce kod adları arasındaki köprü. Anahtar, ön ek olarak eşleşir. */
const table: Record<string, string> = {
  giris: 'login signin auth', oturum: 'session auth login', cikis: 'logout signout', kayit: 'register signup record', sifre: 'password', parola: 'password',
  buton: 'button btn', dugme: 'button btn', ekran: 'screen page view', sayfa: 'page view', renk: 'color colour theme', reng: 'color colour theme', yazi: 'text font typography',
  baslik: 'title header heading', menu: 'menu nav', gezin: 'nav navigation', ayar: 'settings config preferences', kullanic: 'user', profil: 'profile', ara: 'search', arama: 'search',
  liste: 'list', kaydet: 'save', sil: 'delete remove', hata: 'error bug', sunucu: 'server', veritaban: 'database db', odeme: 'payment checkout', sepet: 'cart basket', urun: 'product',
  resim: 'image img', gorsel: 'image img', kart: 'card', form: 'form', tablo: 'table', grafik: 'chart graph', animasyon: 'animation transition motion', tema: 'theme', dil: 'language i18n locale',
  bildirim: 'notification toast', pencere: 'window modal dialog', dosya: 'file', klasor: 'folder directory', proje: 'project', sohbet: 'chat conversation', mesaj: 'message', ses: 'audio sound voice',
  harita: 'map', takvim: 'calendar', performans: 'performance', stil: 'style css', ikon: 'icon', simge: 'icon', kenar: 'border sidebar side', yan: 'sidebar side', ust: 'header top', alt: 'footer bottom',
  panel: 'panel sidebar', sekme: 'tab', kaydir: 'scroll', yukle: 'load upload', indir: 'download', gonder: 'send submit', guncelle: 'update', ekle: 'add create', duzenle: 'edit', yonlendir: 'route redirect router',
  rota: 'route router', bilesen: 'component', durum: 'state status', magaza: 'store shop', siparis: 'order', musteri: 'customer', fiyat: 'price', tarih: 'date', saat: 'time clock', oyun: 'game', oyuncu: 'player',
  puan: 'score', yetki: 'permission auth role', izin: 'permission', guvenlik: 'security auth', test: 'test spec', surum: 'version release', yedek: 'backup', gecmis: 'history', filtre: 'filter', sirala: 'sort order',
  secim: 'select selection', acilir: 'dropdown select popover', kisayol: 'shortcut hotkey', bosluk: 'spacing padding margin gap', kota: 'quota limit usage', limit: 'limit quota', anasayfa: 'home index', ana: 'home main index',
  yorum: 'comment review', begen: 'like', takip: 'follow', arkadas: 'friend', davet: 'invite', oda: 'room', kanal: 'channel', eposta: 'email mail', telefon: 'phone', adres: 'address', kargo: 'shipping', fatura: 'invoice billing',
  abonelik: 'subscription', plan: 'plan', gorev: 'task job', kuyruk: 'queue', onbellek: 'cache', istek: 'request', yanit: 'response reply', baglan: 'connect connection', senkron: 'sync', yuklen: 'loading loader', bos: 'empty'
}
const keys = Object.keys(table).sort((a, b) => b.length - a.length)

export function translate(word: string) {
  // Kısa anahtarlar yalnız kendileri ve kısa ekleriyle eşleşsin: "ara" → "araba" olmasın.
  const key = keys.find(k => word.startsWith(k) && (k.length > 3 || word.length <= k.length + 2))
  return key ? table[key]!.split(' ') : []
}
