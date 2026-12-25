# Mimari

```
renderer (React)  ──IPC (tipli, doğrulanan)──  main
                                                ├─ database      SQLite, göç, yedek, kurtarma
                                                ├─ projects      proje, dosya, izleyici, yol güvenliği
                                                ├─ indexing      ayrı iş parçacığı, FTS5, simge, import
                                                ├─ memory        proje hafızası
                                                ├─ agents        uzman ve ekip
                                                ├─ orchestrator  yönlendirme, bağlam, çalışma kopyası, kuyruk
                                                ├─ providers     claude, codex, antigravity uyarlayıcıları, kota
                                                ├─ skills        üç aracın ve eklentilerin skill'leri, yalnız okunur; uygulamadan eklenenler `skiller/` klasöründe
                                                ├─ mcp           MCP geçidi, sunucu bağlantıları, oturumlar
                                                ├─ permissions   tek izin kapısı, onaylar
                                                ├─ checkpoints   geri dönüş noktaları
                                                └─ integrations  obsidian, git, terminal, önizleme
```

**Bir değişiklik görevinin yolu:** yönlendir → kuyruk → çalışma kopyası → uzman kopyada çalışır → fark çıkarılır → izin kapısı → geri dönüş noktası → projeye yazılır → onaylı doğrulama komutu → sonuç.

## Neden yalıtılmış kopya

| Desen | Artısı | Eksisi | Karar |
|---|---|---|---|
| Araçlar doğrudan proje klasöründe çalışsın | En az kod | Üç ayrı izin sistemi; paralel görevler çakışır; gizli dosyalar açık; Antigravity yalıtılamıyor | Hayır |
| Yalnız metin önerisi | En güvenli | Araç dosyayı arayamaz, büyük projede işe yaramaz | Yalnız Antigravity |
| Yalıtılmış kopyada çalış, farkı tek kapıdan geçir | Tek izin kapısı, tek geri alma, paralel çalışma, gizli dosya kopyaya hiç girmez | Kopya maliyeti | **Seçildi** |

Bedeli: araçların kendi oturum sürekliliği kullanılmaz, bağlamı uygulama kurar.

## Araçların sınırı (2026-12-23'te ölçüldü)

| Araç | Kopyada dosya | Komut | Kopya dışı okuma | Kopya dışı yazma | Ağ |
|---|---|---|---|---|---|
| Claude `--restricted` | Okur, yazar | Yok | Engelli | Engelli | Yok |
| Codex sandbox | Okur, yazar | Kendi sandbox'ında | `.ssh` ve `.gitconfig` engelli; `C:\Users`'ın bir bölümü ve `D:\` okunabilir | Engelli | Engelli |
| Antigravity | Kapalı, dosyalar metinle verilir | Kapalı | Kapalı | Kapalı | Kapalı |

- Antigravity çalışma klasörüne hapsedilemedi: klasöre bağlı izinle bile dışarıyı okuyup yazdı. Bu yüzden dosya araçları ret kuralıyla kapalı. Alt ajan ve Python iş akışı da bu kuralları aşamadı (2026-12-24).
- Antigravity, açıldığı klasördeki `.agents/hooks.json` ve `.agents/mcp_config.json` komutlarını sormadan çalıştırıyor (2026-12-24). Bu yüzden proje kopyasında değil, boş bir klasörde açılır. Claude ve Codex aynı denemede projedeki hiçbir komutu çalıştırmadı.
- Codex'in `D:\` okumasını kapatmak gerçek klasörlerin erişim listesini kalıcı değiştiriyor. Kullanılmaz; gerçek proje yolu Codex'e söylenmez.
- Codex'te `--ignore-user-config` tek başına yetmedi: hesap bağlantıları (Gmail, GitHub…) ve kullanıcının skill listesi yine isteğe girdi (2026-12-24). İkisi de ayrıca kapatılır.
- Codex dosyayı yalnızca kabuk komutuyla okur. İstem salt okunur komutu yasaklarsa hiçbir işi yapamaz.

## MCP neden geçitten geçer

| Desen | Artısı | Eksisi | Karar |
|---|---|---|---|
| Her araç kendi sunucusuna bağlansın | En az kod | Üç ayrı izin sistemi; Codex çalışırken soramaz; bir araçta tanımlı sunucuyu öbürü görmez | Hayır |
| Sunucuya Trio bağlanır, araçlar Trio'nun yerel geçidine | Tek izin kapısı, tek kayıt, her sunucu üç araçta da çalışır | Oturumu Trio açmak zorunda; Trio'yu tanımayan hizmet (Google, Slack, HubSpot) açılamaz | **Seçildi** |
| Claude hesabındaki bağlantılar | Google ve Slack de çalışır, oturum hesapta durur | Yalnız Claude çağırabilir | Geçide ek olarak |

- Tanımlar araçların kendi ayarından okunur, hiçbirine yazılmaz. Hepsi kapalı başlar. Açıldıktan sonra tanımı değişen sunucu yeniden onay ister.
- Geçit yalnız bu bilgisayardan ve o adım için üretilen anahtarla açılır. Kullanıcının kararı beklenirken adımın süresi işlemez.
- Hesap bağlantısını Claude kendisi çağırır, önce Trio'ya sorar (`can_use_tool`). Trio yalnız kaynağı hesap olan ve ayarlardan açılmış bağlantıya izin verir; kalan adresler `allowedMcpServers` ile hiç bağlanmaz.
- Claude, MCP araçlarının tanımını gerektikçe yükler. Üç bağlantıda istek başına yük 45.700 token'dan 700'e indi (2026-12-25). Codex ve Antigravity'de tanımlar her istekte gider.
- Antigravity modele araçların yalnız adını gösterir; girdi şemaları isteme yazılır.
- Eklentilerden yalnız skill ve MCP sunucusu alınır. Kancaları, komutları ve ajanları çalıştırılmaz. Codex eklentileri kendi çalışma ortamına bağlı olduğu için alınmaz.
- ChatGPT hesabındaki bağlantılar kapalıdır: Codex çalışırken izin soramaz.

## Dosya açamayan asistana ne gider

Antigravity yalnız istemde yazanı görür. 25 Aralık'taki gerçek ekip denemesinde sayfanın stil dosyası gitmedi ve iki adım "eksik dosya" dedi. Bu yüzden seçilen sayfanın bağlı dosyaları istekte geçmese de eklenir; sonraki adımlar o görevde değişen dosyaları, test adımı ayrıca `package.json`'ı görür.

## Önizleme neden `<webview>`

| Desen | Artısı | Eksisi | Karar |
|---|---|---|---|
| `<iframe>` | En az kod | Uygulama yabancı site sayılır: çerez hiç gitmez, giriş yapılamaz. `X-Frame-Options` veya `frame-ancestors` kullanan sayfa açılmaz (2026-12-25'te ölçüldü) | Hayır |
| `WebContentsView` | Electron'un önerdiği yol | Sayfa her zaman üstte çizilir; menü, pencere ve bildirim arkasında kalır | Hayır |
| `<webview>` | Gerçek tarayıcı sayfası; çerez, giriş ve konsol çalışır, arayüzün altında kalabilir | Electron ileride değiştirebileceğini söylüyor; tıklama ve kısayol olayları uygulamaya gelmez | **Seçildi** |

- Sayfanın oturumu ayrıdır (`onizleme`), uygulamaya köprüsü yoktur. Yalnız bu bilgisayardaki adresler açılır; dış bağlantı engellenir ve tarayıcıda açma önerilir.
- Sunucusu olmayan düz site `proje://` adresiyle açılır. Bu adres yalnız proje klasörünü okur; gizli dosyaları ve `.git`'i vermez.
- Sayfadaki tıklama ve kısayollar `before-mouse-event` ve `before-input-event` ile uygulamaya taşınır: açık menü kapanır, `Ctrl+K` çalışır.

## Limit dolunca

Kurulu araçlara yerel bir sahte modelden limit hatası verildi (2026-12-25). Claude aboneliği 8, Codex 4, Antigravity 5 saniyede bırakıyor ve nedeni kendi sözüyle yazıyor. API anahtarıyla çalışan Claude ve ayrıntısız 429 alan Antigravity ise bunu geçici sayar; ikisi de 50 saniye sonra hâlâ deniyordu.

Trio limit hatasında önce kotayı okur, sonra öbür araca geçer. Başka araç yoksa görev düşmez: yenilenme saatine kadar bekler. Araç "doldu" derken gösterge birkaç yüzde kalmış diyorsa on dakika sonra yeniden dener. Bu yol `tests/cli/limit.test.ts` ile sınanır.

## Düzenleyici ve Git

- Düzenleyici Monaco'dur, yalnız dosya açılınca yüklenir. Kaydederken dosyanın satır sonu biçimi korunur; diskte değişen dosya sessizce ezilmez.
- Git ekranı bilgisayardaki `git`'i çalıştırır. `.git` izlendiği için terminalde yapılan işlem de ekrana yansır. Yalnız işaretli dosyalar commit'e girer, gizli dosya işaretsiz gelir, push her seferinde sorulur. Yollar git'e `:(literal)` ile ve girdiden verilir: `[id]` gibi adlar kalıp sayılmaz, yüzlerce dosya komut satırına sığmama derdi olmadan tek commit'e girer. Pull (yalnız ileri sarma), dal açma ve dal değiştirme yalnız temiz depoda, etkin görev yokken ve onayla çalışır; depodaki kancalar çalıştırılmaz.

## En zayıf halka: araçların çıktı biçimi

Üç araç da kendini sık günceller ve biçim sözleşmesi vermez. Bir güncelleme uygulamayı bir gecede susturabilir. Önlem: her araç tek bir uyarlayıcı dosyasında (`src/main/providers/`); ayrıştırıcı bilmediği olayı atlar; gerçek çıktılardan alınmış kayıtlarla sınanır (`tests/fixtures`); kurulu araçlar sahte modelle kota harcamadan sınanır (`npm run test:cli`); canlı sınama tek komut (`npm run test:live`).

**İnternet yokken** araçlar 62–175 saniye bekleyip sonra yanlış neden bildiriyor; Antigravity "oturum açık değil" diyor (2026-12-25'te ölçüldü). Bu yüzden Trio her çağrıdan önce ve her hatadan sonra adres çözmeyi dener, çözemezse görevi duraklatır.

## Kurulum

NSIS, tek tıkla, yalnız o kullanıcıya. Veri (`%APPDATA%\Trio Studio`) kurulum klasörünün dışındadır; güncelleme ve kaldırma ona uğramaz. Kısayoldaki kimlik `main.ts` içindeki `setAppUserModelId` ile aynıdır, ayrılırsa Windows bildirimleri gelmez.

Güncelleme `electron-updater` ile GitHub sürümünden gelir: açılışta ve açıkken üç saatte bir bakılır; inen sürüm üst çubuktaki Güncelle ile hemen, basılmazsa kapanışta kurulur. Her sürüme kurulum dosyasıyla birlikte aynı derlemenin `latest.yml` dosyası da eklenir; eksikse açılışta "Güncelleme alınamadı" bildirimi çıkar. Dosya imzasız olduğu için denetim yalnız `latest.yml` içindeki SHA-512 ve HTTPS'e dayanır.

## Teknoloji

| Seçim | Gerekçe |
|---|---|
| `node:sqlite` ve FTS5 | Electron'un içinde geliyor, derlenecek native paket yok |
| Node'un kendi test aracı | TypeScript'i doğrudan çalıştırıyor, ek paket yok |
| Durum ve bileşen kütüphanesi yok | Küçük bir depo yeterli |

## Bilinçli olarak yapılmayanlar

- Sağlayıcı limitlerini aşma, oturum anahtarı kopyalama, kullanıcıdan habersiz ücretli API'ye geçme.
- Modelin ürettiği komutu kendiliğinden çalıştırma. Model yalnızca istek bırakır, kullanıcı onaylar. İki istisna kullanıcının projeye verdiği izindir: "Kısıtlı izin"de yalnız yüksek riskli işler sorulur; uyarısı onaylanan "Tam izin"de komut, silme, push, MCP ve Obsidian kaydı sorulmadan çalışabilir, genel yasaklar geçerli kalır. Tam izin verildiğinde o projede bekleyen onaylar ve seçimler de sonuçlanır; önceden bekleyen Obsidian notları ve dosya çakışması yine kullanıcıya kalır. Başarıyla biten komut aynı görevde yinelenmez; görev dosya değiştirince bu kayıt sıfırlanır, çünkü eski derleme ve test sonucu artık geçersizdir.
- Yanıttaki komutu kendiliğinden terminale yazma. "Terminalde çalıştır" yalnız tıklamayla çalışır ve yalnız tamamlanmış, dili kabuk olan blokta çıkar. Komut, proje klasöründe boşta duran terminale gider; yoksa yeni terminal açılır, böylece çalışan bir sunucunun girdisine yazılmaz. Ana asistanın son özeti uzman yanıtının yerine geçtiği için, özet istemi bu blokları aynen taşımasını ister.
- Çalışan bir çağrıyı "duraklatma". Araçlar desteklemiyor; duraklatma yalnız kuyrukta ve adım arasında var.
