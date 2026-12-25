import { useEffect, useState } from 'react'
import { FileIcon, Icon } from '../../components/icons.tsx'
import { attempt, Button, Check, confirm, Dialog, Empty, Loading, Tabs, Textarea, toast } from '../../components/ui.tsx'
import { useQuery } from '../../hooks/use.ts'
import { call, type Output } from '../../lib/api.ts'
import { ago, baseName, dateTime, parentName } from '../../lib/format.ts'
import { app, openTerminal, show } from '../../stores/app.ts'
import { files as editor, openFile, unsavedFiles } from '../../stores/files.ts'
import { git, refreshGit } from '../../stores/git.ts'
import { DiffView } from '../changes/ChangeDialog.tsx'
import { UnsavedHint } from '../files/UnsavedHint.tsx'

type File = Output<'git.status'>['files'][number]
const codes: Record<File['code'], string> = { added: 'yeni', untracked: 'yeni', modified: '', deleted: 'silindi', renamed: 'adı değişti', conflict: 'çakışma' }

export function GitDialog() {
  const projectId = app.use(s => s.projectId)!
  const { status, error } = git.use(s => s)
  const [tab, setTab] = useState<'changes' | 'history'>('changes')
  const [selected, setSelected] = useState<string | null>(null)
  /** Kullanıcının değiştirdiği işaretler. Dokunulmayan dosya seçilidir; gizli dosya değildir. */
  const [marks, setMarks] = useState<Record<string, boolean>>({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState<'commit' | 'push' | 'update' | null>(null)
  const [branch, setBranch] = useState('')
  const [branches] = useQuery(async () => status?.repo ? call('git.branches', { projectId }) : [], [projectId, status?.repo, status?.branch])
  useEffect(() => void refreshGit(), [])

  const files = [...status?.files ?? []].sort((a, b) => Number(b.code === 'conflict') - Number(a.code === 'conflict') || Number(a.secret) - Number(b.secret) || a.path.localeCompare(b.path, 'tr'))
  const file = files.find(f => f.path === selected) ?? files[0]
  const [diff] = useQuery(async () => (file && !file.secret ? { path: file.path, result: await call('git.diff', { projectId, path: file.path }).catch((e: Error) => e.message) } : null), [file?.path, status])
  const [log] = useQuery(async () => (tab === 'history' ? await call('git.log', { projectId }) : null), [tab, status])
  const picked = files.filter(f => f.code !== 'conflict' && (marks[f.path] ?? !f.secret))
  const conflicts = files.filter(f => f.code === 'conflict').length
  const close = () => show(null)

  const work = async (kind: 'commit' | 'push' | 'update', run: () => Promise<unknown>) => { setBusy(kind); await attempt(async () => { await run() }); setBusy(null); await refreshGit() }
  const update = (operation: 'switch' | 'create' | 'pull', name: string) => work('update', async () => {
    if (unsavedFiles(editor.get()).length) throw new Error('Önce açık dosyaları kaydet.')
    if (!await call('git.update', { projectId, operation, branch: name })) return
    setBranch('')
    toast('Git işlemi tamamlandı.', 'success')
  })
  const commit = () => work('commit', async () => {
    const secrets = picked.filter(f => f.secret).map(f => f.path)
    if (secrets.length && !await confirm({ title: "Gizli dosya commit'e girsin mi?", text: `${secrets.join(', ')} anahtar veya parola içeriyor olabilir. Commit gönderildikten sonra geri almak zordur.`, action: 'Yine de ekle', danger: true })) return
    await call('git.commit', { projectId, paths: picked.map(f => f.path), message })
    setMessage('')
    // Kullanıcının dışarıda bıraktığı dosya sonraki commit'te de dışarıda başlar.
    setMarks(m => Object.fromEntries(Object.entries(m).filter(([, on]) => !on)))
    toast(`${picked.length} dosya commit edildi`, 'success')
  })
  const push = () => work('push', async () => {
    const approval = await call('git.push', { projectId })
    const approved = !approval || await confirm({ title: approval.title, text: approval.details.join('\n'), action: 'Gönder' })
    if (approval) await call('approvals.decide', { id: approval.id, approved })
    if (approved) toast('Gönderildi', 'success')
  })
  const terminal = <Button onClick={openTerminal}>Terminali aç</Button>

  if (!status?.repo) return <Dialog title="Git" onClose={close}>{error ? <Empty icon="alert" title={error} />
    : !status ? <Loading /> : <Empty icon="branch" title="Bu klasör bir Git deposu değil"><p>Terminalde git init çalıştırınca değişiklikler burada görünür.</p>{terminal}</Empty>}</Dialog>

  const canPush = !!status.target && (!status.upstream || status.ahead > 0)
  const canCommit = picked.length > 0 && !conflicts && !!message.trim()
  return <Dialog title={status.branch ? `Git: ${status.branch}` : 'Git: dal dışında'} size="large" busy={!!busy} onClose={close} footer={tab === 'changes' && (files.length > 0 || canPush) && <div className="commit">
    {files.length > 0 && <Textarea rows={2} aria-label="Commit mesajı" placeholder="Ne değişti?" value={message} onChange={e => setMessage(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey && canCommit && !busy) void commit() }} />}
    {canPush && <Button look={files.length ? 'plain' : 'primary'} icon="send" busy={busy === 'push'} disabled={!!busy} onClick={push}>{status.upstream ? `${status.ahead} commit gönder` : 'Dalı gönder'}</Button>}
    {files.length > 0 && <Button look="primary" busy={busy === 'commit'} disabled={!canCommit || !!busy} onClick={commit}>{picked.length ? `${picked.length} dosyayı commit et` : 'Commit et'}</Button>}
  </div>}>
    <div className="git-head"><Tabs label="Git" value={tab} onChange={setTab} tabs={[{ id: 'changes', label: 'Değişiklikler', badge: files.length }, { id: 'history', label: 'Geçmiş' }]} /><span className="grow" />
      <small>{[status.target ?? 'uzak depo yok', status.ahead && `${status.ahead} gönderilmedi`, status.behind && `${status.behind} alınmadı`].filter(Boolean).join(' · ')}</small></div>
    <details><summary>Dallar ve güncelleme</summary>
      {files.length > 0 ? <small>Önce değişikliklerini kaydet ve commit et.</small> : <div className="stack">
        <div className="inline"><input className="field" aria-label="Yeni dal" placeholder="Yeni dal adı" value={branch} onChange={e => setBranch(e.target.value)} />
          <Button small disabled={!!busy || !branch.trim()} onClick={() => update('create', branch.trim())}>Oluştur</Button></div>
        {status.upstream && status.branch && <Button small disabled={!!busy} onClick={() => update('pull', status.branch!)}>Pull · {status.upstream}</Button>}
        {branches?.filter(b => b !== status.branch).map(b => <Button small key={b} disabled={!!busy} onClick={() => update('switch', b)}>{b} dalına geç</Button>)}
      </div>}
    </details>
    {tab === 'history' ? !log ? <Loading /> : !log.length ? <Empty icon="clock" title="Henüz commit yok" />
      : <div className="scroll grow">{log.map(c => <div key={c.hash} className="row commit-row" title={dateTime(c.at)}><span className="grow">{c.subject}<small>{c.author} · {ago(c.at)}</small></span><code>{c.hash}</code></div>)}</div>
      : <>
        {conflicts > 0 && <div className="notice"><Icon name="alert" /><span>{conflicts} dosyada çakışma var. İşaretli yerleri düzenleyip kaydet, sonra çözüldü de. Commit ondan sonra açılır.</span></div>}
        {status.merging && !conflicts && <div className="notice calm"><span>Birleştirme sürüyor. Commit, birleşen bütün dosyaları kapsar.</span></div>}
        <UnsavedHint text="Git diskteki halini görür." />
        {!file ? <Empty icon="check" title="Commit bekleyen değişiklik yok" /> : <div className="diff-layout">
          <nav aria-label="Değişen dosyalar">{files.map(f => <div key={f.path} className="git-file">
            {f.code === 'conflict' ? <Icon name="alert" /> : <Check checked={picked.includes(f)} label={`${f.path}: commit'e ekle`} onChange={on => setMarks(m => ({ ...m, [f.path]: on }))} />}
            <button type="button" className="change-row" aria-current={f === file || undefined} data-status={f.code} title={f.path} onClick={() => setSelected(f.path)}><FileIcon name={f.path} secret={f.secret} /><span className="grow">{baseName(f.path)}<small>{[codes[f.code], parentName(f.path)].filter(Boolean).join(' · ')}</small></span></button></div>)}</nav>
          <section>
            <header><code className="grow path">{file.from && `${file.from} → `}{file.path}</code>
              {file.code !== 'deleted' && !file.secret && <Button small look="ghost" icon="edit" onClick={() => openFile(file.path)}>Düzenle</Button>}
              {file.code === 'conflict' && <Button small onClick={() => void attempt(async () => { await call('git.resolve', { projectId, path: file.path }); await refreshGit() })}>Çözüldü</Button>}</header>
            {file.secret ? <p className="faint pad">Gizli dosyanın içeriği gösterilmez.</p> : diff?.path !== file.path ? <Loading /> : typeof diff.result === 'string' ? <p className="faint pad">{diff.result}</p> : <DiffView diff={diff.result} />}
          </section>
        </div>}
      </>}
  </Dialog>
}
