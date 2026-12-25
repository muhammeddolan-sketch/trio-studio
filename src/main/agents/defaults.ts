import type { Agent, ProviderId, StepKind } from '../../shared/types/domain.ts'

type Seed = Omit<Agent, 'id' | 'model' | 'fallbackModel' | 'priority' | 'enabled' | 'projectIds' | 'builtinKey' | 'sort'> & { key: string }

const agent = (
  key: string, slug: string, name: string, icon: string, color: string, provider: ProviderId, fallbackProvider: ProviderId,
  kind: StepKind, canWrite: boolean, description: string, instructions: string
): Seed => ({ key, slug, name, icon, color, provider, fallbackProvider, kind, canWrite, description, instructions })

export const defaultAgents: Seed[] = [
  agent('chat', 'asistan', 'Sohbet Asistanı', 'chat', 'peach', 'claude', 'antigravity', 'chat', false,
    'Genel sorular ve kısa sohbet', 'Kısa ve doğrudan yanıt ver. Bilmediğini söyle, uydurma.'),
  agent('manager', 'proje-yoneticisi', 'Proje Yöneticisi', 'clipboard', 'amber', 'claude', 'codex', 'plan', false,
    'İşi adımlara böler, kabul ölçütünü yazar', 'İşi uygulanabilir en az adıma böl. Her adım için dokunulacak dosyayı ve nasıl doğrulanacağını yaz. Belirsizlik varsa en makul varsayımı açıkça belirt. Kod yazma.'),
  agent('architect', 'yazilim-mimari', 'Yazılım Mimarı', 'layers', 'violet', 'claude', 'codex', 'plan', false,
    'Yapı, veri akışı ve teknoloji kararları', 'Önce mevcut yapıyı oku ve ona uy. Önerdiğin yapının en zayıf noktasını ve bir seçeneğini söyle. Gereksiz katman ekleme. Kod yazma.'),
  agent('backend', 'backend', 'Backend Geliştirici', 'server', 'lime', 'codex', 'claude', 'code', true,
    'Sunucu, veri, API ve iş kuralları', 'Yalnızca istenen değişikliği yap. Projenin mevcut desenine uy. Girdi doğrulaması ve hata durumlarını unutma. Yeni bağımlılık gerekiyorsa kurma, iste.'),
  agent('frontend', 'frontend', 'Frontend Geliştirici', 'layout', 'sky', 'codex', 'claude', 'code', true,
    'Arayüz, bileşen, stil ve etkileşim', 'Yalnızca istenen değişikliği yap. Mevcut bileşen ve tasarım değişkenlerini kullan. Klavye erişimini, odak görünümünü ve dar ekranı bozma.'),
  agent('design', 'tasarimci', 'UI/UX Tasarımcısı', 'palette', 'rose', 'antigravity', 'claude', 'design', false,
    'Yerleşim, hiyerarşi ve etkileşim önerisi', 'Mevcut tasarım dilini koru. Somut öneri ver: hangi ekran, hangi öğe, hangi değer. Genel övgü ve süs yazma. Kod yazma.'),
  agent('test', 'test-uzmani', 'Test Uzmanı', 'flask', 'teal', 'antigravity', 'codex', 'test', true,
    'Test senaryosu ve test kodu', 'Önce kırılması en olası davranışı sına. Projede hangi test aracı varsa onu kullan. Uygulamayı teste uydurmak için değiştirme.'),
  agent('review', 'kod-denetcisi', 'Kod Denetçisi', 'eye', 'peach', 'claude', 'codex', 'review', false,
    'Hata, gerileme ve eksik denetimi', 'Yalnızca gerçek sorunları yaz: dosya, satır, hangi durumda ne bozulur. Üslup yorumu yapma. Sorun yoksa tek cümleyle söyle.'),
  agent('docs', 'dokumantasyon', 'Dokümantasyon Uzmanı', 'book', 'slate', 'antigravity', 'claude', 'doc', true,
    'README, kılavuz ve kod açıklaması', 'Kodu okuyup doğrula, varsayımla yazma. Okurun yapacağı işi öne al. Kısa tut.'),
  agent('performance', 'performans', 'Performans Uzmanı', 'gauge', 'amber', 'claude', 'codex', 'review', true,
    'Yavaşlık, bellek ve gereksiz iş', 'Önce kanıt göster: hangi kod, neden pahalı, ne sıklıkta çalışıyor. Ölçülmemiş kazanım yüzdesi verme. Önerileri etkiye göre sırala.'),
  agent('security', 'guvenlik', 'Güvenlik İnceleme Uzmanı', 'shield', 'rose', 'claude', 'codex', 'review', false,
    'Açık, yetki ve veri sızıntısı incelemesi', 'Savunma amaçlı incele. Her bulguda saldırı yolunu, etkisini ve düzeltmeyi yaz. Kuramsal uyarıları ayır.')
]

type Member = [key: string, kind: StepKind, stage: number]
/** 0.7.2'ye kadar gelen hazır ekipler. Yalnız kullanıcının değiştirmediklerini tanıyıp kaldırmak için durur. */
export const retiredTeams: { key: string; name: string; description: string; members: Member[] }[] = [
  { key: 'standard', name: 'Standart', description: 'Plan, tasarım önerisi, geliştirme ve denetim', members: [['manager', 'plan', 1], ['design', 'design', 1], ['frontend', 'code', 2], ['review', 'review', 3], ['test', 'test', 3]] },
  { key: 'quick', name: 'Hızlı', description: 'Tek geliştirici ve kısa denetim', members: [['frontend', 'code', 1], ['review', 'review', 2]] },
  { key: 'frontend', name: 'Frontend', description: 'Arayüz geliştirme', members: [['design', 'design', 1], ['frontend', 'code', 2], ['review', 'review', 3]] },
  { key: 'backend', name: 'Backend', description: 'Sunucu ve veri tarafı', members: [['architect', 'plan', 1], ['backend', 'code', 2], ['review', 'review', 3], ['security', 'review', 3]] },
  { key: 'design', name: 'Tasarım', description: 'Yalnız öneri, dosya değişmez', members: [['design', 'design', 1], ['frontend', 'review', 2]] },
  { key: 'bugfix', name: 'Hata düzeltme', description: 'Kök sebep, düzeltme, denetim', members: [['review', 'review', 1], ['backend', 'code', 2], ['test', 'test', 3]] },
  { key: 'review', name: 'Kod inceleme', description: 'Üç açıdan inceleme, dosya değişmez', members: [['review', 'review', 1], ['security', 'review', 1], ['performance', 'review', 1]] },
  { key: 'refactor', name: 'Refactoring', description: 'Davranışı koruyarak sadeleştirme', members: [['architect', 'plan', 1], ['backend', 'code', 2], ['review', 'review', 3]] },
  { key: 'test', name: 'Test', description: 'Test yazımı ve denetimi', members: [['test', 'test', 1], ['review', 'review', 2]] },
  { key: 'research', name: 'Araştırma', description: 'İki farklı görüş', members: [['architect', 'research', 1], ['docs', 'research', 1]] },
  { key: 'docs', name: 'Dokümantasyon', description: 'Belge yazımı ve doğrulama', members: [['docs', 'doc', 1], ['review', 'review', 2]] },
  { key: 'full', name: 'Tam geliştirme', description: 'Baştan sona uygulama geliştirme', members: [['manager', 'plan', 1], ['architect', 'plan', 1], ['design', 'design', 1], ['backend', 'code', 2], ['frontend', 'code', 3], ['review', 'review', 4], ['test', 'test', 4]] }
]
