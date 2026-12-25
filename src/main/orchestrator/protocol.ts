import type { MemoryCategory, TaskChoice } from '../../shared/types/domain.ts'
import { oneLine } from '../../shared/text.ts'

export interface FileBlock {
  path: string
  action: 'write' | 'edit' | 'delete'
  content: string
  edits: { from: string; to: string }[]
}
export interface Requests {
  commands: { command: string; reason: string }[]
  memories: { category: MemoryCategory; content: string }[]
  choice?: TaskChoice
}

const memoryNames: Record<string, MemoryCategory> = {
  amac: 'purpose', mimari: 'architecture', teknoloji: 'stack', tasarim: 'design', standart: 'standards', tercih: 'preference',
  karar: 'decision', cozum: 'fix', sorun: 'issue', yapilacak: 'todo'
}

/** Araç kullanamayan asistanın dosya blokları. Yarım gelen blok uygulanmaz. */
export function parseFileBlocks(text: string) {
  const blocks: FileBlock[] = []
  const lines = text.replaceAll('\r\n', '\n').split('\n')
  const kept: string[] = []
  let incomplete = false
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i]!.match(/^@@trio (dosya|degistir|sil) (.+?)\s*$/)
    if (!head) { kept.push(lines[i]!); continue }
    const path = head[2]!.replace(/^[`"']|[`"']$/g, '')
    if (head[1] === 'sil') { blocks.push({ path, action: 'delete', content: '', edits: [] }); kept.push(`\`${path}\` silinecek`); continue }
    const end = lines.findIndex((l, n) => n > i && /^@@trio son\s*$/.test(l))
    if (end < 0) { incomplete = true; kept.push(`\`${path}\` yazılıyor…`); break }
    const body = lines.slice(i + 1, end)
    if (head[1] === 'dosya') {
      if (/^```\S*$/.test(body[0] ?? '') && body.at(-1) === '```') { body.shift(); body.pop() }
      blocks.push({ path, action: 'write', content: body.join('\n') + '\n', edits: [] })
    } else {
      const edits = body.join('\n').split(/^@@eski\n/m).slice(1).map(part => {
        const [from = '', to = ''] = part.split(/^@@yeni\n?/m)
        return { from: from.replace(/\n$/, ''), to: to.replace(/\n$/, '') }
      })
      blocks.push({ path, action: 'edit', content: '', edits })
    }
    kept.push(`\`${path}\` hazır`)
    i = end
  }
  return { blocks, text: kept.join('\n').trim(), incomplete }
}

/** Bloğu mevcut içeriğe uygular; dosyanın satır sonu biçimini korur. */
export function applyBlock(block: FileBlock, current: string | null) {
  if (block.action === 'delete') return null
  const crlf = !!current?.includes('\r\n')
  let next = block.content
  if (block.action === 'edit') {
    if (current === null) throw new Error(`Değiştirilecek dosya yok: ${block.path}`)
    next = current.replaceAll('\r\n', '\n')
    if (!block.edits.length) throw new Error(`Değişiklik bölümü okunamadı: ${block.path}`)
    for (const { from, to } of block.edits) {
      const at = from ? next.indexOf(from) : -1
      if (at < 0 || next.indexOf(from, at + 1) >= 0) throw new Error(`Değiştirilecek bölüm ${at < 0 ? 'bulunamadı' : 'birden çok yerde geçiyor'}: ${block.path}`)
      next = next.slice(0, at) + to + next.slice(at + from.length)
    }
  }
  return crlf ? next.replaceAll('\n', '\r\n') : next
}

/** Modelin bıraktığı istekler. Hiçbiri kendiliğinden çalışmaz; izin kapısına gider. */
export function parseRequests(text: string): { text: string; requests: Requests } {
  const requests: Requests = { commands: [], memories: [] }
  const clean = text.replace(/```trio-(istek|hafiza|soru)\s*\n([\s\S]*?)```/g, (_, kind: string, body: string) => {
    if (kind === 'soru') {
      try {
        const item = JSON.parse(body)
        const label = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max
        if (label(item?.soru, 400) && Array.isArray(item.secenekler) && item.secenekler.length >= 2 && item.secenekler.length <= 4
          && item.secenekler.every((option: unknown) => label(option, 150))
          && Number.isInteger(item.oneri) && item.oneri >= 1 && item.oneri <= item.secenekler.length) {
          const options: string[] = item.secenekler.map(oneLine)
          if (new Set(options).size === options.length) requests.choice ??= { question: oneLine(item.soru), options, recommended: item.oneri - 1 }
        }
      } catch { /* Geçersiz seçim kartı gösterilmez. */ }
      return ''
    }
    for (const line of body.split('\n').filter(l => l.trim())) {
      let item: any
      try { item = JSON.parse(line) } catch { continue }
      if (!item || typeof item !== 'object') continue
      if (kind === 'istek' && typeof item.komut === 'string') {
        const command = item.komut.trim()
        if (command && command.length <= 500 && !/[\r\n\u0000]/.test(command)) requests.commands.push({ command, reason: oneLine(String(item.neden ?? '')).slice(0, 300) })
      } else if (kind === 'hafiza' && typeof item.metin === 'string' && item.metin.trim()) {
        requests.memories.push({ category: memoryNames[String(item.tur)] ?? 'decision', content: oneLine(item.metin).slice(0, 600) })
      }
    }
    return ''
  })
  requests.commands.splice(3)
  requests.memories.splice(5)
  return { text: clean.replace(/\n{3,}/g, '\n\n').trim(), requests }
}

/** İnceleme adımının kararı. İşaret yoksa düzeltme turu başlatılmaz. */
export function parseVerdict(text: string) {
  const mark = [...text.matchAll(/^\s*\**\s*TRIO-SONU[CÇ]\s*:\s*(ONAY|D[UÜ]ZELT)\b.*$/gim)].at(-1)
  return { fix: !!mark && /^D/i.test(mark[1]!), text: text.replace(/^\s*\**\s*TRIO-SONU[CÇ]\s*:.*$/gim, '').trim() }
}
