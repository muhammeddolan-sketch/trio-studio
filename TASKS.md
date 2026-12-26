# Görevler

İşaretler: [x] bitti ve sınandı · [~] yazıldı, çalıştırılmadı · [ ] başlanmadı.

## v0.3 Çekirdek
- [x] Veritabanı, göç, yedek, bozuk dosyadan dönüş
- [x] Projeler, dosya işlemleri, yol güvenliği
- [x] Sohbetler, arama, dallanma, dışa aktarma
- [x] Üç aracın uyarlayıcıları (kayıtlı çıktılarla)
- [x] IPC (`src/main/ipc/handlers.ts`), ana süreç (`main.ts`), preload, `services/studio.ts`
- [x] `scripts/build.mjs`
- [x] İlk derleme ve pencerenin açılması; v0.2 verisinin kopya bir klasörle taşınma denemesi

## v0.4 Arayüz
- [x] `src/renderer`: tasarım değişkenleri, ikonlar, temel bileşenler
- [x] Yerleşim: sol, orta, sağ, alt paneller; boyutlandırma ve dar ekran sekmeleri
- [x] Sohbet: akış, Markdown, yazma alanı, `@` ve `/` tamamlama, canlı görünüm
- [x] Onay, değişiklik, çakışma ve geri alma ekranları
- [x] 5 ölçek × 8 pencere boyutu görsel kontrolü
- [x] `scripts/package.mjs` ve paketleme (`release/`)

## Skill ve MCP (0.5.0)
- [x] Üç aracın ve eklentilerin skill'leri: `/ad` ile seçim, Claude ve Codex için kendiliğinden kullanım
- [x] MCP geçidi: üç araçta da çalışır, her çağrı onaydan geçer
- [x] Oturum isteyen adresli sunucu: tarayıcıdan açma, şifreli saklama, yenileme (sahte hizmetle)
- [x] Claude hesabındaki bağlantılar Claude adımlarında (hesaptan liste gerçek, çağrılar sahte)
- [ ] Gerçek modelle gerçek bir bağlantıyı çağırma (kota harcar)
- [ ] Gerçek bir hizmette tarayıcıdan oturum açma
- [ ] ElevenLabs ve Shopify oturumu: Trio'yu tanıtan bir sayfanın yayımlanmasını ister

## Ekranlar ve gerçek denemeler (0.7.0)
- [x] Kod düzenleyici: sekmeler, bul ve değiştir, sürüm karşılaştırma, seçimi asistana gönderme, dış değişiklik uyarısı
- [x] Önizleme: yerel siteler ve sunucusuz sayfa, ekran boyutları, konsol, sayfa görüntüsünü göreve ekleme
- [x] Git: değişiklikler, seçili dosyalarla commit, çakışma, onaylı push, geçmiş
- [x] Obsidian: kasa ve takip sayfası, not yazma, onay bekleyen kararlar
- [x] Gerçek modellerle ekip (5 adım, 102 sn), sıfırdan küçük uygulama (Codex, 108 sn), Claude ve Codex'e görsel
- [x] Limit dolması: gerçek araçlar, limit hatası veren sahte modelle (`tests/cli/limit.test.ts`)
- [x] Denemelerde bulunanlar: "nasıl" geçen uzun istek araştırma sanılıyordu; Antigravity'ye bağlı dosyalar gitmiyordu; tek araçla çalışırken limit dolunca görev düşüyordu
- [x] Kod incelemesinde çıkan 13 hata, her biri testiyle. En önemlisi: yarıda kalan adım yeniden denenirken kullanıcının o sırada değiştirdiği dosya sorulmadan eziliyordu
- [x] Gerçek modelle iki dakikadan uzun görev (0.7.2): Codex 135 sn, komut onayından sonra kendisi devam etti
- [ ] Hesabın limitinin gerçekten dolması

## 0.8.4
- [x] PostgreSQL verisi taranmaz ve kopyalanmaz, uzun taramadan sonra izleyici dinlenir, araçlar düşük öncelikte (`walk.ts`, `indexer.ts`, `process.ts`)
- [ ] Arayüz testleri: kullanıcı isteğiyle çalıştırılmadan yayımlandı

## 0.8.3
- [x] Skill'ler, eklentiler ve bağlantılar tek ekranda (`features/extensions`); Ayarlar'dan taşındı
- [x] Klasörden ve GitHub'dan skill ekleme, metnini okuma, silme (`skills/github.ts`; GitHub yanıtları benzetilmiş)
- [x] Açık skill Antigravity'ye metniyle gider, toplam 24.000 karakter sınırı
- [x] Arayüz testleri ve gözle bakma
- [x] Kurulum dosyası, GitHub sürümü

## 0.8.2
- [x] Yok sayılan adı taşıyan dosya (git çalışma klasöründeki `.git`) silinmiş sanılıp projeden silinmez (`workspace.ts`)
- [x] "Sen başlat", "çalıştır" gibi istekler iş sayılır (`router.ts`); tam izinde sohbet ve araştırma adımı da komut ister, sonucu görüp yanıtlar (benzetilmiş araçlarla)
- [x] Arayüz testleri, kurulum dosyası, GitHub sürümü

## 0.8.1
- [x] Tam izinde Obsidian'a karar ve görev sonucu sorulmadan yazılır (`permissions.ts`, `obsidian.ts`; geçici kasada)
- [x] Fare yakalaması başlamadan kesilirse panel bırakılan fareyi izlemez (`Shell.tsx`); arayüz testleri gerçek fareden ve üst üste binen pencerelerden etkilenmez (`tests/e2e/app.ts`)
- [x] Kurulum dosyası
- [x] GitHub sürümü
- [x] Tam izin Ayarlar → Yetkiler'den ve onay kartından verilir; verilince bekleyen sorular da sonuçlanır (`engine.releaseWaiting`; benzetilmiş araçlarla)
- [x] Yanıttaki kabuk bloklarında "Terminalde çalıştır" (`integrations/terminal.ts`, `shared/shell.ts`; benzetilmiş yanıt, gerçek terminal)
- [x] Panel sürüklemesi fare yakalaması kesilince yarıda kalmaz; geç gelen eski ayar yeni seçimi ezmez (`Shell.tsx`, `stores/app.ts`)
- [x] Sürüklenirken kapanan panel fareyi izlemeyi bırakır, boyutu kaydedilmez (`Shell.tsx`)
- [x] Dosya değişince önceden geçen derleme ve test komutu aynı görevde yeniden çalışır; önceden sessizce atlanıyor, sonraki test eski derlemeyi sınıyordu

## 0.8.0
- [x] Ana asistanın iş dağıtımı, planı aynı görevde uygulama, seçenek kartı, `/goal` (benzetilmiş araçlarla)
- [x] "Çöz" fiilinin ve "sorun" sözcüğünün yönlendirmesi
- [x] Tam ve kısıtlı izin, görevi yeniden çalıştırma, doğrulama önerisi, Obsidian'a onaylı sonuç (benzetilmiş araçlarla)
- [x] Kurulum dosyası
- [x] GitHub sürümü

## 0.7.4
- [x] Açıkken de güncelleme denetimi ve üst çubukta Güncelle düğmesi
- [x] Çalışırken yapılacaklar listesi
- [x] Uzmanın asistanını işe ve kalan kotaya göre seçme
- [x] Kodu yazandan başka asistanın denetlemesi

## 0.7.3
- [x] Ağırlığa göre model ve efor (`shared/models.ts`, `orchestrator/policy.ts`), hazır ekipler yerine öneri (`agents/suggest.ts`)
- [x] "Ne eklendi?", dosya sınırının kalkması, "yapmaya başla" onayı

## 0.7.2
- [x] Komut onayından veya redden sonra görev devam eder; "devam et" son geliştirme uzmanına gider
- [x] Proje yetkileri: salt okunur, özel, komutlara tam izin
- [x] Arka planda başka projeye görev, görev önceliği, bildirim listesi, karşılama ve Hesaplarım ekranları
- [x] Git: dal açma, dal değiştirme, pull
- [~] Ollama ile yerel soru: yalnız sahte yanıtla sınandı
- [x] Otomatik güncelleme: kurulu uygulama yeni sürümü yerel sunucudan indirdi, kapanışta kurdu

## v0.5 – v0.9 aşamaları
- [x] v0.5 hafıza ve dosya seçimi çekirdeği · [x] ekranı
- [x] v0.6 uzman, ekip, kota politikası çekirdeği · [x] ekranı
- [x] v0.7 paralel görev, izin kapısı, geri dönüş çekirdeği · [x] ekranı
- [x] v0.8 Obsidian okuma ve yazma (geçici kasada) · [x] ekranı
- [x] v0.9 Git, terminal, önizleme çekirdeği · [x] ekranları

## v1.0
- [x] Var olan ekranların Electron uçtan uca testleri
- [x] Uzun sohbet (2.000 mesaj) ve çok dosya (5.000) ölçümü; sanal liste gerekmiyor
- [x] Hata senaryoları arayüzde: araç kurulu değil, internet yok, bozuk veritabanından dönüş
- [x] Windows bildirimi kurulu uygulamada elle denendi (otomatik testi yok)
- [ ] Farklı ölçekli fiziksel monitörler arası geçiş
- [x] Üç gerçek araçla birer küçük dosya değişikliği (`tests/live`)
- [x] Kurulum dosyası ve simge; kurma, açıkken üstüne kurma ve kaldırma gerçek dosyayla denendi, veri klasörü değişmedi
- [ ] Kod imzası (sertifika ister)
- [ ] electron-builder 27 kararlı olunca yükseltme: kalan 8 güvenlik uyarısı yalnız paketleme aracında
