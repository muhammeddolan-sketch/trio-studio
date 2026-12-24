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

## v0.5 – v0.9
v0.8 ve v0.9 ekranları eksik:
- [x] v0.5 hafıza ve dosya seçimi çekirdeği · [x] ekranı
- [x] v0.6 uzman, ekip, kota politikası çekirdeği · [x] ekranı
- [x] v0.7 paralel görev, izin kapısı, geri dönüş çekirdeği · [x] ekranı
- [x] v0.8 Obsidian okuma ve yazma (geçici kasada) · [ ] ekranı
- [x] v0.9 Git, terminal, önizleme çekirdeği · [x] terminal ekranı · [ ] Monaco, Git ve önizleme ekranları

## v1.0
- [x] Var olan ekranların Electron uçtan uca testleri
- [x] Uzun sohbet (2.000 mesaj) ve çok dosya (5.000) ölçümü; sanal liste gerekmiyor
- [ ] Hata senaryoları arayüzde: araç kurulu değil, internet yok, bozuk veritabanından dönüş
- [ ] Testi olmayanlar: Program yolu ayarı, Windows bildirimi, fiziksel monitörler arası DPI geçişi
- [x] Üç gerçek araçla birer küçük dosya değişikliği (`tests/live`)
- [ ] Gerçek araçlarla ekip, uzun görev, görsel ve limit dolması
- [ ] Kurulum paketi, ikon, güncellemede veri korunması
- [ ] electron-builder 27 kararlı olunca yükseltme: kalan 8 güvenlik uyarısı yalnız paketleme aracında
