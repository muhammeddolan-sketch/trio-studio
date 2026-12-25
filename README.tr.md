# Trio Studio

[English](README.md) · **Türkçe**

Claude Code, OpenAI Codex ve Google Antigravity'yi tek sohbette toplayan Windows uygulaması. İsteğini yazarsın, Trio bir araç seçer. Araç projenin ayrı bir kopyasında çalışır, sonuç geri alma noktasıyla dosyalarına yazılır.

![Biten görev: yanıt, değişen dosya ve geri alma düğmesi](docs/ekran.png)

## Ne yapar

- **Her istek için tek araç seçer.** Seçimi yerel kurallarla yapar, kota harcamaz. Kendin seçmek için `@Claude`, `@Codex` veya `@Antigravity`, ekip çalıştırmak için `@ekip` yaz.
- **Araçları proje klasörüne sokmaz.** Araçlar, `.env` ve benzeri gizli dosyaların bulunmadığı bir kopyada çalışır. Trio farkı alır, izin ayarlarına bakar ve değişikliği yazar. Bütün görevi, tek dosyayı veya dosyanın bir parçasını geri alabilirsin.
- **Projende komut çalıştırmadan önce sorar.** Araç yalnızca komut isteyebilir. Test gibi denetimler, ancak önceden onayladıysan kendiliğinden çalışır.
- **Skill'lerini ve MCP sunucularını üç araçta da kullanır.** Claude Code, Codex ve Antigravity'de kurulu olanları listeler; Claude Code ve Antigravity eklentilerinden gelenler de içindedir. Skill'i `/ad` ile seçersin veya açtıkların arasından Claude ve Codex seçer. Trio her MCP çağrısından önce sorar.
- **Claude hesabına bağlı hizmetleri kullanır:** Gmail, Google Drive, Slack gibi. Bunları yalnızca Claude çağırabilir; adını yazdığın istek bu yüzden Claude'a gider.
- **Limitlerinden ne kaldığını gösterir.** Limit azalınca daha ucuz modele veya başka araca geçer ve bunu söyler. Eşikleri sen belirlersin.
- **Görevleri aynı anda yürütür.** Ayrıca her proje için hafıza tutar, istekle ilgili dosyaları bulur ve terminal içerir.

![Değişikliği satır satır inceleme](docs/fark.png)

## Gerekenler

- Windows 11, 64 bit. Windows 10'da çalışması beklenir ama denenmedi
- [Node.js](https://nodejs.org) 24 veya üstü
- [Claude Code](https://code.claude.com/docs), [Codex](https://github.com/openai/codex) ve [Antigravity CLI](https://antigravity.google/docs/cli) araçlarından en az biri kurulu ve oturumu açık

## Çalıştır

```powershell
git clone https://github.com/muhammeddolan-sketch/trio-studio.git
cd trio-studio
npm install
npm run build
npm start
```

`npm run package`, `release/win-unpacked` içinde tek başına çalışan uygulamayı üretir. Kurulum paketi ve hazır indirme henüz yok.

`npm install` şu an güvenlik uyarıları gösterir. Hepsi `electron-builder` paketinden gelir; o yalnızca paketlemede kullanılır, uygulamanın içine girmez. Düzeltmeleri, hâlâ alfa aşamasındaki 27. sürümünde.

Trio araçları kendi kurulum klasörlerinde ve `PATH` içinde arar. Biri "kurulu değil" görünüyorsa Ayarlar → Sağlayıcılar ve modeller → Program yolu alanına `.exe` dosyasının yolunu yaz. npm'in oluşturduğu `.cmd` dosyaları orada çalışmaz.

## Kullanmadan önce

- **Kendi hesaplarını kullanır.** Trio resmi araçları değiştirmeden, zaten açık olan oturumunla çalıştırır. Araçların oturum dosyalarını ve anahtarlarını okumaz. Ortam değişkenlerindeki API anahtarlarını araçlara yalnızca ayarlardan açarsan verir. Açtığın MCP sunucusu kendi tanımındaki anahtarları alır. Tarayıcıdan oturum istiyorsa Trio bu oturumu bilgisayarında şifreli saklar.
- **Kodun sağlayıcılara gider.** İsteğin ve onun için kullanılan proje dosyaları, aracı doğrudan kullandığında olduğu gibi o aracın sağlayıcısına gönderilir.
- **MCP çağrıları geri alınamaz.** Geri alma yalnızca proje dosyalarını kapsar; gönderilen e-posta gönderilmiş kalır. Bütün sunucular ve hesap hizmetleri kapalı başlar. Okuyan çağrıların sorulmadan çalışmasını seçersen Trio, sunucunun kendi araçları için söylediğine güvenir.
- **Araçların koşullarını kontrol et:** [Claude Code](https://code.claude.com/docs/en/legal-and-compliance), [Codex](https://help.openai.com/en/articles/11369540), [Antigravity](https://antigravity.google/terms). Google'ın koşullarında 6. bölüm, komut satırından kullanıma ve üçüncü taraf arayüzlere izin verir; Antigravity'nin ham model aracısı olarak kullanılmasını yasaklar. Trio onu komut satırından, kendi araçları kapalı çalıştırır. O bölümü okuyup kararını kendin ver.
- **Codex kopyanın dışını okuyabilir.** Denemelerimizde kopyanın dışına yazamadı, `.ssh` ve `.gitconfig` dosyalarını okuyamadı. `C:\Users` klasörünün bazı bölümlerini ve `D:\` gibi başka yerleri ise okuyabildi.

## Durum

Sürüm 0.5.0, kişisel bir proje. Otomatik testler gerçek uygulamayı kullanır, ama araç yanıtları benzetilmiştir. Daha küçük bir test grubu gerçek araçları benzetilmiş modelle çalıştırır. Skill'leri, MCP çağrılarını ve projedeki kanca ve sunucuların kendiliğinden çalışmadığını sınar. Gerçek modellerle şimdiye kadar yalnızca birer küçük değişiklik denendi. Ekip, uzun görev, limitin dolması ve Gmail gibi bir hesap hizmetinin çağrılması denenmedi.

Henüz olmayanlar: Git, kod düzenleyici, web önizleme ve Obsidian ekranları, kurulum paketi, kod imzası. macOS ve Linux'ta denenmedi.

## Değiştir

Kopyala (fork) ve istediğin gibi değiştir. Aşağıdaki dosyalar kodlama asistanlarına da yol gösterir:

- [AGENTS.md](AGENTS.md): komutlar ve kod kuralları
- [docs/MIMARI.md](docs/MIMARI.md): mimari ve gerekçeleri
- [DESIGN.md](DESIGN.md): renk, boşluk, hareket
- [TASKS.md](TASKS.md): bitenler ve kalanlar

| Komut | Ne yapar |
|---|---|
| `npm run check` | Tip denetimi ve çekirdek testleri |
| `npm run test:e2e` | Derlenmiş uygulamayı benzetilmiş araçlarla kullanır |
| `npm run test:cli` | Kurulu araçları benzetilmiş modelle çalıştırır. Kota harcamaz |
| `npm run test:live` | Her araçla küçük bir gerçek görev. Kotandan harcar |

## Lisans

[MIT](LICENSE). Anthropic, OpenAI ve Google ile bağlantısı yoktur, onlar tarafından desteklenmez.
