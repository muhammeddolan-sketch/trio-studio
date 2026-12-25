# Trio Studio

[English](README.md) · **Türkçe**

Claude Code, OpenAI Codex ve Google Antigravity'yi tek sohbette toplayan Windows uygulaması. İsteğini yazarsın, Trio bir araç seçer. Araç projenin ayrı bir kopyasında çalışır, sonuç geri alma noktasıyla dosyalarına yazılır.

![Biten görev: yanıt, yeni dosyalar ve onay bekleyen test komutu](docs/ekran.png)

## Ne yapar

- **İşi uzmanlara dağıtır.** Uzmanı yerel kurallar seçer. Ana asistan işi böler, uygun model ve eforu belirler; bu adım kotandan harcar. Varsayılanı Opus 5.6 ve orta efordur, modeli Ayarlar'dan değişir. Aracı kendin seçmek için `@Claude`, `@Codex` veya `@Antigravity`, ekip çalıştırmak için `@ekip` yaz.
- **Model ve eforu işin ağırlığına göre seçer.** Sohbet ve belge hafif, kod ve inceleme orta; plan, güvenlik ve büyük işler ağır modelle yapılır. Göndermeden önce ikisini de değiştirebilirsin.
- **Asistanı işe ve kalan kotaya göre seçer.** Kotası boş duran asistan da işe girer. Yazılan kodu, yazandan başka bir asistan denetler. Çalışırken yapılacaklar listesi canlı tiklenir.
- **İşçiler hazır, ekip senin.** Ekibini uzmanlardan kendin kurarsın veya Trio projene göre önerir.
- **Araçları proje klasörüne sokmaz.** Araçlar, `.env` ve benzeri gizli dosyaların bulunmadığı bir kopyada çalışır. Trio farkı alır, izin ayarlarına bakar ve değişikliği yazar. Bütün görevi, tek dosyayı veya dosyanın bir parçasını geri alabilirsin.
- **Projende komut çalıştırmadan önce sorar.** Araç yalnızca komut isteyebilir. Yanıtından sonra görev, komutun sonucuyla devam eder. Test gibi denetimler, ancak önceden onayladıysan kendiliğinden çalışır. Kısıtlı izin yalnızca yüksek riskli komut, dosya silme, push ve MCP çağrılarında sorar. Tam izin bunları da sormadan çalıştırabilir, genel yasaklar geçerli kalır. İstediğin projeyi salt okunur da yapabilirsin.
- **Skill'lerini ve MCP sunucularını üç araçta da kullanır.** Claude Code, Codex ve Antigravity'de kurulu olanları listeler; Claude Code ve Antigravity eklentilerinden gelenler de içindedir. Skill'i `/ad` ile seçersin veya **Eklentiler** ekranında açtıkların arasından asistan seçer. Aynı ekrana klasörden veya herkese açık GitHub deposundan skill eklersin. Projeye tam izin vermediysen Trio MCP çağrısından önce sorar.
- **Claude hesabına bağlı hizmetleri kullanır:** Gmail, Google Drive, Slack gibi. Bunları yalnızca Claude çağırabilir; adını yazdığın istek bu yüzden Claude'a gider.
- **Limitlerinden ne kaldığını gösterir.** Limit azalınca daha ucuz modele veya başka araca geçer ve bunu söyler. Eşikleri sen belirlersin. Limit dolar ve işi alacak başka araç kalmazsa görev, limit yenilenene kadar bekler.
- **Görevleri aynı anda yürütür.** Ayrıca her proje için hafıza tutar ve istekle ilgili dosyaları bulur.
- **Sohbetin çevresindeki işleri de kapsar.** Kod düzenleyici, terminal, Git (inceleme, commit, push, pull, dallar) ve yerel sitenin masaüstü, tablet ve telefon boyutunda önizlemesi vardır. Seçtiğin kodu, bir konsol hatasını veya sayfanın görüntüsünü araca gönderebilir, yanıttaki komutu tek tıkla terminalde çalıştırabilirsin.
- **Karar ve ölçümleri Obsidian kasasına yazabilir.** Yazarın kendi kasasının düzenine uyar; kasanda `AGENTS.md`, `Bilgi/Kayıt.md` ve `Projeler` klasörü bulunmalıdır.

![Değişikliği satır satır inceleme](docs/fark.png)

İlk görselde Codex'in yazdığı uygulama, önizlemede telefon boyutunda:

![Önizlemede telefon genişliğinde küçük bir görev listesi](docs/onizleme.png)

## Kur

64 bit Windows 11 gerekir; Windows 10'da çalışması beklenir ama denenmedi. [Claude Code](https://code.claude.com/docs/en/setup), [Codex](https://developers.openai.com/codex/cli/) ve [Antigravity CLI](https://antigravity.google/docs/cli/install) araçlarından en az biri kurulu ve oturumu açık olmalı. Git ekranı için ayrıca [Git](https://git-scm.com) gerekir.

[Son sürümden](https://github.com/muhammeddolan-sketch/trio-studio/releases/latest) `Trio-Studio-Setup-<sürüm>.exe` dosyasını indir ve çalıştır. Yalnızca senin Windows hesabına kurulur, yönetici izni istemez.

**Kurulum dosyasında kod imzası yok.** Bu yüzden Windows "Windows kişisel bilgisayarınızı korudu" diye uyarabilir. Sürdürmek için **Ek bilgi → Yine de çalıştır**'ı seç. Her sürümün sayfasında dosyanın SHA-256 değeri yazar. İstersen kurulum dosyasını aşağıdaki gibi kendin de derleyebilirsin.

0.7.2'den başlayarak kurulu uygulama açılışta GitHub'da yeni sürüm arar ve indirir. 0.7.4'ten beri açıkken de birkaç saatte bir bakar. Üst çubuktaki **Güncelle** hemen kurar; basmazsan sen kapatınca kurulur. Bunu Ayarlar → Genel → Otomatik güncelle'den kapatabilirsin. Daha eski sürümden geçmek için yeni kurulum dosyasını eskisinin üstüne çalıştır. Sohbetler, ayarlar ve yedekler `%APPDATA%\Trio Studio` klasöründedir. Güncelleme de kaldırma da bu klasöre dokunmaz; verinin silinmesini istersen klasörü kendin sil.

## Kaynaktan çalıştır

Bunun için ayrıca [Node.js](https://nodejs.org) 24 veya üstü gerekir.

```powershell
git clone https://github.com/muhammeddolan-sketch/trio-studio.git
cd trio-studio
npm install
npm run build
npm start
```

`npm run setup` kurulum dosyasını `release` içinde üretir. `npm run package` yalnızca uygulamayı `release/win-unpacked` içine çıkarır.

`npm install` şu an güvenlik uyarıları gösterir. Neredeyse hepsi `electron-builder` paketinden gelir; o yalnızca paketlemede kullanılır, uygulamanın içine girmez. Düzeltmeleri, hâlâ alfa aşamasındaki 27. sürümünde. Biri uygulamanın içinde: güncelleyicinin kullandığı `semver`. Uyarı sürüm aralığı çözümlemeyle ilgili; güncelleyici yalnız tek sürüm numaralarını çözüp karşılaştırır.

Trio araçları kendi kurulum klasörlerinde, `PATH` içinde ve npm'in genel klasöründe arar. Biri "bulunamadı" görünüyorsa Ayarlar → Sağlayıcılar ve modeller → Program yolu alanına `.exe` dosyasının veya npm'in `.cmd` dosyasının yolunu yaz.

## Kullanmadan önce

- **Kendi hesaplarını kullanır.** Trio resmi araçları değiştirmeden, zaten açık olan oturumunla çalıştırır. Araçların oturum dosyalarını ve anahtarlarını okumaz. Ortam değişkenlerindeki API anahtarlarını araçlara yalnızca ayarlardan açarsan verir. Açtığın MCP sunucusu kendi tanımındaki anahtarları alır. Tarayıcıdan oturum istiyorsa Trio bu oturumu bilgisayarında şifreli saklar.
- **Kodun sağlayıcılara gider.** İsteğin ve onun için kullanılan proje dosyaları, aracı doğrudan kullandığında olduğu gibi o aracın sağlayıcısına gönderilir.
- **MCP çağrıları geri alınamaz.** Geri alma yalnızca proje dosyalarını kapsar; gönderilen e-posta gönderilmiş kalır. Bütün sunucular ve hesap hizmetleri kapalı başlar. Okuyan çağrıların sorulmadan çalışmasını seçersen Trio, sunucunun kendi araçları için söylediğine güvenir.
- **Araçların koşullarını kontrol et:** [Claude Code](https://code.claude.com/docs/en/legal-and-compliance), [Codex](https://help.openai.com/en/articles/11369540), [Antigravity](https://antigravity.google/terms). Google'ın koşullarında 6. bölüm, komut satırından kullanıma ve üçüncü taraf arayüzlere izin verir; Antigravity'nin ham model aracısı olarak kullanılmasını yasaklar. Trio onu komut satırından, kendi araçları kapalı çalıştırır. O bölümü okuyup kararını kendin ver.
- **Codex kopyanın dışını okuyabilir.** Denemelerimizde kopyanın dışına yazamadı, `.ssh` ve `.gitconfig` dosyalarını okuyamadı. `C:\Users` klasörünün bazı bölümlerini ve `D:\` gibi başka yerleri ise okuyabildi.

## Durum

Sürüm 0.8.2, kişisel bir proje. Otomatik testler gerçek uygulamayı kullanır, ama araç yanıtları benzetilmiştir. Daha küçük bir test grubu gerçek araçları benzetilmiş modelle çalıştırır. Skill'leri, MCP çağrılarını, limitin dolmasını ve projedeki kanca ve sunucuların kendiliğinden çalışmadığını sınar.

Gerçek modellerle şunlar birer kez denendi: her araçla küçük bir değişiklik, üç aracın birlikte çalıştığı beş adımlı ekip görevi, Codex'in iki dakikadan kısa sürede sıfırdan yazdığı küçük bir uygulama, Claude'a ve Codex'e görsel sorma. Daha uzun görevler ve Gmail gibi bir hesap hizmetinin çağrılması denenmedi.

Henüz olmayan: kod imzası. macOS ve Linux'ta denenmedi.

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
