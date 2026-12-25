# Trio Studio Tasarım Sistemi

Değerlerin tek kaynağı `src/renderer/styles/tokens.css`. Karar değişirse iki dosya birlikte güncellenir.

- **Kimlik:** üç eğik çizgi. Şeftali Claude, limon Codex, gök Antigravity. Bu üç renk yalnız araçları ve durumu anlatır, süs değildir. Birincil eylem limon. Üst çubuktaki "Ne eklendi?" yazısı mor.
- **Yüzey:** v0.2'nin koyu tonları. Bölgeler çizgiyle değil ton farkıyla ayrılır: zemin, panel, yükseltilmiş, üzerine gelinmiş. Kart içinde kart yok.
- **Yazı:** Segoe UI Variable, kod Cascadia Code. 13 px arayüz, 14 px sohbet. Georgia yalnız karşılama başlığında.
- **Boşluk:** 4'ün katları. Köşe: 6 küçük, 9 denetim, 14 yüzey.
- **İkon:** 24 ızgara, 1,75 çizgi, 16 px. Emoji yok.
- **Hareket:** 120–220 ms, yalnız `transform` ve `opacity`. `html[data-motion=off]` hepsini kapatır; Sistem seçeneği Windows ayarını izler.
- **Odak:** her denetimde 2 px limon halka.
- **Yerleşim:** 1060 px üstü üç sütun; 720–1060 arası sağ panel sohbetin üstüne açılır; altı tek bölge ve sekmeler. Sohbet hiçbir zaman 340 px'in altına itilmez.
- **Kırmızı çizgiler:** neon parıltı, degrade, native Windows menüsü, çalışmayan düğme, gerçekleşmemiş ilerleme.
