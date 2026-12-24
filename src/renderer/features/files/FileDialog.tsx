import { useMemo } from 'react'
import { Button, Dialog, Loading, attempt } from '../../components/ui.tsx'
import { useQuery } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { bytes, parentName } from '../../lib/format.ts'
import { highlight } from '../../lib/markdown.ts'
import { addFile, app, show } from '../../stores/app.ts'

const image = /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif)$/i

const center = (el: Element | null) => el?.scrollIntoView({ block: 'center' })

export function FileDialog({ path, line }: { path: string; line?: number }) {
  const projectId = app.use(s => s.projectId)!
  const [file] = useQuery(() => call('files.read', { projectId, path }), [projectId, path], e => e.type === 'files' && e.projectId === projectId && (!e.dirs.length || e.dirs.includes(parentName(path))))
  const html = useMemo(() => (file ? highlight(file.content, path.slice(path.lastIndexOf('.') + 1).toLowerCase()) : ''), [file, path])
  const lines = useMemo(() => Array.from({ length: file ? file.content.split('\n').length : 0 }, (_, i) => i + 1).join('\n'), [file])
  const close = () => show(null)
  return <Dialog title={path} size="large" onClose={close} footer={<>
    {file && <small className="grow">{bytes(file.size)}</small>}
    <Button look="ghost" icon="open" onClick={() => attempt(() => call('files.reveal', { projectId, path }))}>Klasörde göster</Button>
    <Button look="primary" icon="plus" onClick={() => { addFile(path); close() }}>Göreve ekle</Button>
  </>}>
    {!file ? <Loading /> : image.test(path) ? <div className="image-view"><img src={`/dosya/${projectId}/${path.split('/').map(encodeURIComponent).join('/')}`} alt={path} /></div>
      : file.readonly ? <p className="faint">{file.readonly}</p>
        : <div className="source" tabIndex={0}><pre aria-hidden="true">{lines}</pre><pre><code dangerouslySetInnerHTML={{ __html: html }} /></pre>
          {line && <pre ref={center} className="source-line" style={{ top: `calc(10px + ${line - 1}lh)` }} />}</div>}
  </Dialog>
}
