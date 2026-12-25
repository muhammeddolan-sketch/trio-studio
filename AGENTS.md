# Trio Studio

Claude Code, Codex ve Antigravity'yi tek Windows uygulamasında birleştirir. Arayüz ve iletişim dili Türkçe; kod adları İngilizce.

## Önce oku
`TASKS.md` (durum) → gerekirse `docs/MIMARI.md` (kararlar). Klasörde `PROGRESS.md` varsa ilk onu oku: kişisel çalışma notudur, depoya girmez.

## Komutlar
- `npm run build` derler, `npm start` çalıştırır, `npm run check` tip denetimi ve testler.
- `npm run test:cli` kurulu gerçek araçları yerel sahte modelle sınar: kota harcamaz. Araç güncellenince veya `providers/` değişince çalıştır; yalıtım ve MCP yolu burada kanıtlanır.
- `npm run test:e2e` Electron testleri, `npm run test:live` gerçek CLI çağrıları (kota harcar, istenmeden çalıştırma). `TRIO_LIVE=codex` yalnız o aracı çalıştırır.
- `npm run package` (önce `build`) `release/win-unpacked`, `npm run setup` (derlemeyi kendi yapar) kurulum dosyasını da üretir. Kurulum dosyası depoya girmez, GitHub sürümüne aynı derlemenin `latest.yml` dosyasıyla birlikte eklenir; o eksikse otomatik güncelleme çalışmaz. Sürüm artınca `features/changelog/releases.ts` başına Türkçe notu ekle. Denemek için kurarsan Başlat menüsü ve masaüstü kısayolları ona döner.
- Paketi sınamak: `TRIO_EXE=<exe yolu>` ile `npm run test:e2e`. `TRIO_SHOTS=<klasör>` yerleşim görüntülerini yazar.

## Kurallar
- Noktalı virgül yok, tek tırnak, 2 boşluk. TypeScript yalnız silinebilir sözdizimi (enum, namespace yok), içe aktarmalar `.ts` uzantılı.
- Proje dosyasına yazan tek yer `checkpoints/`. Yol denetimi `projects/safety.ts`. İzin kararı `permissions/`.
- Renderer'a güvenme: her IPC girdisi `ipc/` içinde doğrulanır.
- Araç, MCP sunucusuna doğrudan bağlanmaz: her çağrı `mcp/` geçidinden ve izin kapısından geçer. Hesap bağlantıları Claude'da aynı kapıya sorar.
- Model çıktısı komut değildir. Komut yalnızca kullanıcı onayıyla çalışır; istisna, kullanıcının tam izin verdiği projedir.
- Sağlayıcı çıktısını yalnızca `providers/<ad>.ts` bilir.
- İstek yönlendirmesi `orchestrator/router.ts` içindeki kurallardır. Yanlış anlaşılan bir istek önce `tests/unit/routing.test.ts` tablosuna örnek olarak girer.
- Önizlenen sayfaya köprü (preload) verilmez; adres denetimi `integrations/previewPage.ts` içindedir.
- Gerçek bir Obsidian kasasına test yazmaz; testler geçici kasa kurar.
- Gerçek ve benzetilmiş test sonucu raporda ayrı yazılır.
