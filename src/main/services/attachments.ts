import fs from 'node:fs'
import path from 'node:path'
import type { Attachment } from '../../shared/types/domain.ts'
import { newId } from '../database/db.ts'
import { hasSecretContent, isSecret } from '../projects/safety.ts'

const maxImage = 15_000_000
const maxText = 400_000
const magic: [string, (b: Buffer) => boolean][] = [
  ['png', b => b.subarray(0, 4).toString('hex') === '89504e47'], ['jpg', b => b.subarray(0, 3).toString('hex') === 'ffd8ff'],
  ['gif', b => b.subarray(0, 4).toString('latin1') === 'GIF8'], ['webp', b => b.subarray(8, 12).toString('latin1') === 'WEBP']
]

export class Attachments {
  readonly #dir: string
  constructor(dir: string) { this.#dir = dir }

  add(name: string, data: Buffer): Attachment {
    const base = path.basename(name).slice(0, 120) || 'dosya'
    if (isSecret(base)) throw new Error(`Gizli dosya eklenemez: ${base}`)
    const type = magic.find(([, test]) => test(data))?.[0]
    if (type && data.length > maxImage) throw new Error('Görsel 15 MB sınırını geçiyor.')
    if (!type) {
      if (data.length > maxText) throw new Error(`Metin dosyası 400 KB sınırını geçiyor: ${base}`)
      let text: string
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(data) } catch { throw new Error(`Desteklenmeyen dosya türü: ${base}`) }
      if (text.includes('\0')) throw new Error(`Desteklenmeyen dosya türü: ${base}`)
      if (hasSecretContent(text)) throw new Error(`Dosyada anahtar görünüyor: ${base}`)
    }
    const attachment: Attachment = { id: newId(), name: type ? base.replace(/\.\w+$/, '') + '.' + type : base, kind: type ? 'image' : 'file', size: data.length }
    fs.mkdirSync(this.#dir, { recursive: true })
    fs.writeFileSync(this.path(attachment), data)
    return attachment
  }
  path(attachment: Pick<Attachment, 'id' | 'name' | 'kind'>) {
    if (!/^[\w-]{1,64}$/.test(attachment.id)) throw new Error('Geçersiz ek.')
    const ext = attachment.kind === 'image' ? attachment.name.match(/\.(png|jpg|gif|webp)$/)?.[0] ?? '.png' : '.txt'
    return path.join(this.#dir, attachment.id + ext)
  }
  /** Hiçbir mesajda geçmeyen eski ekleri siler. */
  cleanup(used: Set<string>, olderThanMs = 7 * 86_400_000) {
    for (const file of fs.existsSync(this.#dir) ? fs.readdirSync(this.#dir) : []) {
      const full = path.join(this.#dir, file)
      if (!used.has(file.split('.')[0]!) && Date.now() - fs.statSync(full).mtimeMs > olderThanMs) fs.rmSync(full, { force: true })
    }
  }
}
