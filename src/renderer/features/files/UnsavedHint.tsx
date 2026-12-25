import { Button } from '../../components/ui.tsx'
import { files, saveFile, unsavedFiles } from '../../stores/files.ts'

/** Asistan ve Git dosyanın diskteki halini görür; düzenleyicide bekleyen değişiklik varsa söylenir. */
export function UnsavedHint({ text }: { text: string }) {
  const count = files.use(s => unsavedFiles(s).length)
  if (!count) return null
  return <div className="notice calm" role="status"><span>{count} dosya kaydedilmedi. {text}</span><Button small onClick={() => { for (const path of unsavedFiles(files.get())) void saveFile(path) }}>Kaydet</Button></div>
}
