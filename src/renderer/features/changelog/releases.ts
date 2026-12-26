/** Yeni sürüm en üste eklenir; ilk kayıt package.json sürümüyle aynı olmalı (tests/unit/changelog.test.ts). */
export const releases: { version: string; date: string; items: string[] }[] = [
  { version: '0.8.4', date: '26 Aralık 2026', items: [
    'Büyük projelerde bilgisayarı yoran tarama ve kopyalama hafifletildi: proje içindeki PostgreSQL veri klasörleri artık taranmıyor ve kopyalanmıyor.',
    'Taraması uzun süren projede dosyalar sürekli değişse de Trio taramalar arasında ara veriyor.',
    'Asistanlar ile derleme ve test komutları düşük öncelikte çalışıyor; o sırada başka işler daha az etkilenir.'
  ] },
  { version: '0.8.3', date: '26 Aralık 2026', items: [
    'Yeni Eklentiler ekranı: skill\'ler, eklentiler ve bağlantılar tek yerde. "Yeni sohbet"in altından açılır; Ayarlar\'daki sayfalar buraya taşındı.',
    'Klasörden veya herkese açık GitHub deposundan skill ekleyebilirsin. Eklenen skill kapalı başlar, metnini uygulamada okursun.',
    'Eklentinin skill\'leri ve bağlantıları tek düğmeyle açılıp kapanır.',
    'Açtığın skill\'i artık Antigravity de kendiliğinden kullanabilir.'
  ] },
  { version: '0.8.2', date: '25 Aralık 2026', items: [
    'Git çalışma klasörlerindeki .git dosyası artık yanlışlıkla silinmiyor.',
    '"Sen başlat", "çalıştır", "kapat" gibi istekler iş sayılıyor; asistan komutu sana yazdırmak yerine kendisi istiyor.',
    'Tam izin verdiğin projede sohbette istediğin komut da sormadan çalışıyor ve sonucuna göre yanıt geliyor.'
  ] },
  { version: '0.8.1', date: '25 Aralık 2026', items: [
    'Komut ve MCP onay kartında "Tam izin ver" düğmesi. Aynı seçim Ayarlar → Yetkiler\'de de var.',
    'Tam izin verince o projede bekleyen komut, dosya ve seçenek soruları kendiliğinden sonuçlanır.',
    'Tam izinli projede kararlar ve görev sonuçları Obsidian\'a sormadan yazılır. Önceden bekleyen notlar Hafıza panelinde kalır.',
    'Yanıttaki kabuk komutlarında "Terminalde çalıştır" düğmesi: komut proje klasöründe, uygulamanın terminalinde çalışır.',
    'Düzeltildi: dosya değiştikten sonra derleme ve test komutları aynı görevde yeniden çalışmıyordu.',
    'Düzeltildi: panel sürüklenirken yarıda kalabiliyor, eski boyutuna dönebiliyor veya bırakılınca fareyi izlemeyi sürdürebiliyordu.'
  ] },
  { version: '0.8.0', date: '25 Aralık 2026', items: [
    'Ana asistan işi uzmanlara dağıtır, her birine uygun model ve eforu seçer. Varsayılanı Opus 5.6 ve orta efordur, modeli Ayarlar\'dan değişir.',
    'Planı aynı görevde uygulama ve seçenek kartıyla devam etme.',
    'Proje bazında tam ve kısıtlı izin. Eski komut izni kısıtlıya taşınır.',
    '/goal ile hedefi uygulama, denetleme ve gerekirse yeniden çalışma.',
    'Görevi yeniden çalıştırma, otomatik doğrulama önerisi ve Obsidian için onaylı sonuç kaydı.',
    'Düzeltildi: "sorunları çöz" gibi istekler sohbet sayılıyor, iş başlamıyordu.'
  ] },
  { version: '0.7.4', date: '25 Aralık 2026', items: [
    'Çalışırken yapılacaklar listesi görünür: biten iş tiklenir, süren işin yanında dönen simge durur. Araç ayrıntısı satıra basınca açılır.',
    'Hazır uzmanlar tek asistana bağlı değil: her adımda işe uygunluğa ve kalan kotaya bakılır, boş duran asistan da kullanılır.',
    'Trio açıkken de birkaç saatte bir yeni sürüme bakar ve arka planda indirir.',
    'Yeni sürüm inince üst çubukta "Güncelle" düğmesi çıkar: basınca kurulur, Trio yeniden açılır.',
    'Bir asistanın yazdığı kodu artık başka bir asistan denetler. Şart bulduğu hata projeye yazılmadan düzeltilir. Ayarlar → Görevler\'den kapatılabilir.',
    'Test araçlarının bıraktığı tarayıcı profilleri kopyalanmaz, anahtar uyarısı görev başına bir kez çıkar.'
  ] },
  { version: '0.7.3', date: '25 Aralık 2026', items: [
    'Model işin ağırlığına göre seçilir: sohbet ve belge hafif, kod orta, plan ve güvenlik ağır modelle yapılır.',
    'Efor ayarı: Otomatik\'te işin ağırlığına göre seçilir, istersen yazma alanından değiştirirsin.',
    'Hazır ekipler kalktı. Ekibini kendin kurarsın veya Trio projene göre önerir. Değiştirdiğin ekipler durur.',
    '@ekip ve büyük işler, ekibin yoksa işe yetecek en küçük ekiple yapılır.',
    'Üst çubukta "Ne eklendi?" düğmesi.',
    '20.000 dosya sınırı kalktı, derleme önbellekleri atlanır.',
    'Düzeltildi: "bunları yapmaya başla" gibi onaylar sohbet sayılıyor, iş başlamıyordu.'
  ] },
  { version: '0.7.2', date: '25 Aralık 2026', items: [
    'Otomatik güncelleme: yeni sürüm açılışta iner, uygulamayı kapatınca kurulur.',
    'Komutu onaylayınca veya reddedince görev sonuçla devam eder.',
    '"Devam et" yazınca iş, sohbette son geliştirmeyi yapan uzmana gider.',
    'Proje yetkileri: salt okunur, özel ve komutlara tam izin.',
    'Başka projeye arka planda görev, görev önceliği ve onay bekleyenlerin listesi.',
    'Git ekranında dal açma, dal değiştirme ve pull.',
    'Karşılama adımları, Hesaplarım sayfası ve Ollama ile yerel soru.',
    'Düzeltildi: arka planda açılıp küçültülen pencerede Windows bildirimi gelmiyordu.',
    'Düzeltildi: %200 ölçekte en küçük pencerede yazma alanı sohbeti sıkıştırıyordu.'
  ] },
  { version: '0.7.1', date: '25 Aralık 2026', items: [
    'Düzeltildi: asistan bazı isteklerde dosyalara bakamadığını söylüyordu.',
    '"Hataları bul" isteği artık Kod Denetçisi\'ne gider.'
  ] },
  { version: '0.7.0', date: '25 Aralık 2026', items: [
    'Kod düzenleyici: sekmeler, bul ve değiştir, eski sürümle karşılaştırma.',
    'Yerel siteyi masaüstü, tablet ve telefon boyutunda önizleme.',
    'Git ekranı: değişiklikleri inceleme, commit, çakışma çözme ve onaylı push.',
    'İsteğe bağlı Obsidian notları.',
    'Görev sürerken limit dolarsa görev düşmez, bekler.',
    'Düzeltildi: yeniden denenen adım, o sırada değiştirdiğin dosyayı sormadan ezebiliyordu.'
  ] },
  { version: '0.6.0', date: '25 Aralık 2026', items: [
    'Windows kurulum dosyası ve uygulama simgesi.',
    'İnternet kesilince görev duraklar, biten adımlar korunur.',
    'Veritabanı bozulursa son yedek açılır ve ne olduğu söylenir.'
  ] },
  { version: '0.5.0', date: '25 Aralık 2026', items: ['Skill\'ler ve MCP sunucuları üç araçta da kullanılabilir.'] }
]
