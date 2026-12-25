import { useEffect, useMemo, useState } from 'react'
import type { Output } from '../../lib/api.ts'
import { FileIcon, Icon } from '../../components/icons.tsx'
import { attempt, Button, Check, confirm, Dialog, Empty, IconButton, Loading, prompt } from '../../components/ui.tsx'
import { useQuery } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { baseName, dateTime } from '../../lib/format.ts'
import { app, revert, show } from '../../stores/app.ts'
import { fileStatus, Lines } from '../chat/TaskCard.tsx'

type Diff = Output<'checkpoints.diff'>

export function ChangeDialog({ checkpointId, fileId }: { checkpointId: string; fileId?: number }) {
  const checkpoint = app.use(s => s.checkpoints.find(c => c.id === checkpointId))
  const [selected, setSelected] = useState(fileId ?? checkpoint?.files.find(f => f.status === 'conflict' || f.status === 'pending')?.id ?? checkpoint?.files[0]?.id)
  const [busy, setBusy] = useState(false)
  const file = checkpoint?.files.find(f => f.id === selected)
  const [diff] = useQuery<Diff | null>(() => (selected ? call('checkpoints.diff', { fileId: selected }) : Promise.resolve(null)), [selected, file?.status, file?.afterHash])
  const [off, setOff] = useState<Set<number>>(new Set())
  useEffect(() => setOff(new Set()), [selected, file?.afterHash])
  const close = () => show(null)
  if (!checkpoint) return <Dialog title="Değişiklik" onClose={close}><Empty icon="diff" title="Kayıt bulunamadı" /></Dialog>

  const act = async (run: () => Promise<unknown>) => { setBusy(true); await attempt(async () => { await run() }); setBusy(false) }
  const { id } = checkpoint
  const waiting = checkpoint.files.filter(f => f.status === 'pending')
  const open = file && ['pending', 'conflict'].includes(file.status)
  const choosable = !!open && file.status === 'pending' && !!diff && diff.file.id === file.id && diff.hunks.length > 1
  const applyFile = () => act(async () => {
    if (choosable && off.size) await call('checkpoints.keep', { id, fileId: file.id, hunks: diff.hunks.map((_, i) => i).filter(i => !off.has(i)) })
    if (off.size < (diff?.hunks.length || 1)) await call('checkpoints.apply', { id, paths: [file!.path], force: false })
  })
  const force = async () => {
    if (await confirm({ title: 'Asistanın sürümü yazılsın mı?', text: `${file!.path} görev sürerken değişti. Şu anki sürüm geri dönüş noktasında saklanır ve üzerine yazılır.`, action: 'Üzerine yaz', danger: true })) await act(() => call('checkpoints.apply', { id, paths: [file!.path], force: true }))
  }
  return <Dialog title={checkpoint.name} size="large" onClose={close} footer={<>
    <small className="grow">{dateTime(checkpoint.createdAt)}</small>
    <IconButton icon="edit" label="Noktayı adlandır" onClick={async () => { const name = await prompt({ title: 'Geri dönüş noktasını adlandır', label: 'Ad', value: checkpoint.name, action: 'Kaydet' }); if (name) await attempt(() => call('checkpoints.rename', { id, name })) }} />
    {waiting.length > 0 ? <><Button look="ghost" disabled={busy} onClick={() => act(() => call('checkpoints.reject', { id }))}>Tümünü reddet</Button><Button look="primary" busy={busy} onClick={() => act(() => call('checkpoints.apply', { id, force: false }))}>Bekleyenleri uygula</Button></>
      : checkpoint.files.some(f => f.status === 'applied') && <Button icon="undo" onClick={() => revert(checkpoint)}>Tümünü geri al</Button>}
  </>}>
    <div className="diff-layout">
      <nav aria-label="Değişen dosyalar">{checkpoint.files.map(f => <button key={f.id} type="button" className="change-row" aria-current={f.id === selected || undefined} data-status={f.status} title={f.path} onClick={() => setSelected(f.id)}>
        <FileIcon name={f.path} /><span className="grow">{baseName(f.path)}{fileStatus[f.status] && <small>{fileStatus[f.status]}</small>}</span><Lines file={f} /></button>)}</nav>
      {file && <section>
        <header><code className="grow path">{file.path}</code>
          {file.status === 'pending' && <><Button small look="ghost" disabled={busy} onClick={() => act(() => call('checkpoints.reject', { id, paths: [file.path] }))}>Reddet</Button><Button small look="primary" busy={busy} onClick={applyFile}>{off.size ? 'Seçilenleri uygula' : 'Uygula'}</Button></>}
          {file.status === 'applied' && <Button small look="ghost" icon="undo" onClick={() => revert(checkpoint, [file.path])}>Dosyayı geri al</Button>}
        </header>
        {file.status === 'conflict' && <div className="notice"><Icon name="alert" /><span className="grow">Bu dosya görev sürerken dışarıda değişti.</span><Button small look="ghost" disabled={busy} onClick={() => act(() => call('checkpoints.reject', { id, paths: [file.path] }))}>Benimki kalsın</Button><Button small disabled={busy} onClick={force}>Asistanınkini yaz</Button></div>}
        {!diff || diff.file.id !== file.id ? <Loading /> : <DiffView diff={diff} off={off} onToggle={choosable ? i => setOff(s => { const next = new Set(s); if (!next.delete(i)) next.add(i); return next }) : undefined} />}
      </section>}
    </div>
  </Dialog>
}

const none = new Set<number>()
export function DiffView({ diff, off = none, onToggle }: { diff: Pick<Diff, 'binary' | 'hunks'>; off?: Set<number>; onToggle?: (index: number) => void }) {
  const hunks = useMemo(() => diff.hunks.map(h => {
    let old = h.oldStart
    let next = h.newStart
    return h.lines.map(line => {
      const kind = line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : line[0] === '\\' ? 'note' : 'same'
      return { kind, text: kind === 'note' ? 'Dosya satır sonuyla bitmiyor' : line.slice(1), old: kind === 'add' || kind === 'note' ? '' : old++, next: kind === 'del' || kind === 'note' ? '' : next++ }
    })
  }), [diff])
  if (diff.binary) return <p className="faint pad">İkili dosya, fark gösterilemiyor.</p>
  if (!hunks.length) return <p className="faint pad">İçerik farkı yok.</p>
  return <div className="diff" tabIndex={0}>{hunks.map((lines, i) => <div key={i} className="hunk" data-off={off.has(i) || undefined}>
    <div className="hunk-head">{onToggle && <Check checked={!off.has(i)} label={`${i + 1}. bölümü uygula`} onChange={() => onToggle(i)} />}Satır {diff.hunks[i]!.newStart}</div>
    {lines.map((l, n) => <div key={n} className={`line ${l.kind}`}><i>{l.old}</i><i>{l.next}</i><code>{l.text || ' '}</code></div>)}</div>)}</div>
}
