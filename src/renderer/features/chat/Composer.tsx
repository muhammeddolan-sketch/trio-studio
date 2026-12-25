import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { providerIds, providerNames } from '../../../shared/constants/settings.ts'
import { effortNames, efforts } from '../../../shared/models.ts'
import type { Effort, ProviderId, RoutePreview, SelectedFile } from '../../../shared/types/domain.ts'
import { Brand, FileIcon, Icon, ProviderMark, type IconName } from '../../components/icons.tsx'
import { attempt, Button, Dialog, IconButton, Select, Textarea, toast, type Option } from '../../components/ui.tsx'
import { useDebounced, useQuery } from '../../hooks/use.ts'
import type { Mode } from '../../layouts/Shell.tsx'
import { call } from '../../lib/api.ts'
import { baseName, busyStatuses, kindNames } from '../../lib/format.ts'
import { addAttachments, addFile, app, attachDropped, currentDraft, currentProject, dropFile, editDraft, send, show } from '../../stores/app.ts'
import { openFile } from '../../stores/files.ts'
import { UnsavedHint } from '../files/UnsavedHint.tsx'

const slash: [name: string, hint: string][] = [
  ['plan', 'Uygulamadan önce plan çıkar'], ['goal', 'Hedefi uygula ve denetle'], ['fix', 'Hatayı düzelt'], ['review', 'Kodu incele, dosya değiştirme'], ['test', 'Test yaz'], ['design', 'Arayüz önerisi al'],
  ['summary', 'Sohbeti özetle'], ['memory', 'Proje hafızasına karar ekle'], ['undo', 'Bu sohbetin son değişikliğini geri al'], ['clear', 'Yeni sohbet başlat']
]
interface Suggestion { insert: string; label: string; hint: string; provider?: ProviderId; icon?: IconName }

function LocalAssistant({ close }: { close: () => void }) {
  const [models] = useQuery(() => attempt(() => call('ollama.models')).then(list => list ?? []), [])
  const [selected, select] = useState('')
  const [prompt, setPrompt] = useState('')
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const model = selected || models?.[0] || ''
  const ask = async () => {
    setBusy(true)
    setAnswer(await attempt(() => call('ollama.answer', { model, prompt })) ?? '')
    setBusy(false)
  }
  return <Dialog title="Ollama ile yerel soru" onClose={close}>
    <small>Yalnızca buraya yazdığın metin yerel Ollama sunucusuna gider. Proje dosyaları eklenmez.</small>
    {!models ? <p>Modeller aranıyor…</p> : !models.length ? <p>Yüklü yerel model bulunamadı.</p> :
      <Select label="Yerel model" value={model} options={models.map(name => ({ value: name, label: name }))} onChange={select} />}
    <Textarea aria-label="Yerel soru" rows={4} value={prompt} maxLength={16000} disabled={busy} onChange={e => setPrompt(e.target.value)} />
    <Button busy={busy} disabled={!model || !prompt.trim()} onClick={ask}>Ollama’ya sor</Button>
    {answer && <Textarea aria-label="Yerel yanıt" rows={10} value={answer} readOnly />}
  </Dialog>
}

export function Composer({ mode }: { mode: Mode }) {
  const [local, setLocal] = useState(false)
  const draft = app.use(currentDraft)
  const project = app.use(currentProject)!
  const agents = app.use(s => s.agents)
  const teams = app.use(s => s.teams)
  const providers = app.use(s => s.providers)
  const coordinator = app.use(s => s.settings['providers.coordinator'])
  const running = app.use(s => s.tasks.find(t => t.conversationId === s.conversationId && busyStatuses.includes(t.status)))
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [caret, setCaret] = useState(0)
  const [at, setAt] = useState(0)
  const [hidden, setHidden] = useState('')
  const [plan, setPlan] = useState<{ route: RoutePreview; files: SelectedFile[] } | null>(null)
  const conversationId = app.use(s => s.conversationId)
  // Proje açılırken sohbet biraz sonra gelir; taslağın yeri olmadan yazılan metin kaybolurdu.
  const blocked = !!project.archivedAt || project.missing || !conversationId
  const usable = agents.filter(a => a.enabled && (!a.projectIds || a.projectIds.includes(project.id)))

  // ── Kim çalışacak, hangi dosyalar gidecek ──
  const { text, files, excluded, attachments, teamId, agentId, provider, model, effort } = draft
  const request = useDebounced(JSON.stringify({ text, files, excluded, attachments, teamId, agentId, provider, model, effort }), 300)
  useEffect(() => {
    const { excluded, ...input } = JSON.parse(request)
    if (!input.text.trim() || blocked || /^\/(clear|undo|memory)(\s|$)/.test(input.text.trim())) { setPlan(null); return }
    let live = true
    void (async () => {
      const route = await call('tasks.preview', { projectId: project.id, conversationId, ...input })
      const files = route.route.project ? await call('files.suggest', { projectId: project.id, text: input.text, files: input.files, excluded }) : []
      if (live) setPlan({ route, files })
    })().catch(() => { if (live) setPlan(null) })
    return () => { live = false }
  }, [request, project.id, conversationId, agents, teams, coordinator, blocked])

  // ── @ ve / tamamlama ──
  const before = text.slice(0, caret)
  const token = before.match(/^\/[\w.:-]*$/)?.[0] ?? before.match(/(?:^|\s)(@[\p{L}\p{N}-]*)$/u)?.[1] ?? null
  const lower = (s: string) => s.toLocaleLowerCase('tr')
  // Yeni kurulan skill hemen görünsün diye liste her "/" yazılışında okunur.
  const slashing = text.startsWith('/')
  const [skills] = useQuery(async () => (slashing ? await call('skills.list', { projectId: project.id }) : []), [slashing, project.id])
  const suggestions: Suggestion[] = !token || token === hidden ? [] : token[0] === '/'
    ? [...slash.filter(([name]) => name.startsWith(token.slice(1))).map(([name, hint]) => ({ insert: `/${name}`, label: `/${name}`, hint, icon: 'command' as const })),
      // Adı yazılanla başlayanlar üstte: "/s" yazan önce onları arıyordur.
      ...(skills ?? []).filter(k => k.name.toLowerCase().includes(token.slice(1).toLowerCase()) && !slash.some(([name]) => name === k.name))
        .sort((a, b) => Number(b.name.toLowerCase().startsWith(token.slice(1).toLowerCase())) - Number(a.name.toLowerCase().startsWith(token.slice(1).toLowerCase()))).map(k => ({ insert: `/${k.name}`, label: `/${k.name}`, hint: k.description || 'Skill', icon: 'book' as const }))]
    : [...providerIds.map(p => ({ insert: `@${providerNames[p]}`, label: providerNames[p], hint: 'Bu araçla çalış', provider: p })), { insert: '@ekip', label: 'Ekip', hint: 'Birden fazla uzman', icon: 'users' as const },
      ...usable.map(a => ({ insert: `@${a.slug}`, label: a.name, hint: a.description, ...(a.provider ? { provider: a.provider } : { icon: 'users' as const }) }))].filter(s => lower(s.insert).slice(1).startsWith(lower(token).slice(1)) || lower(s.label).startsWith(lower(token).slice(1)))
  const active = Math.min(at, suggestions.length - 1)
  useEffect(() => setAt(0), [token])
  const pick = (s: Suggestion) => {
    const head = text.slice(0, caret - token!.length) + s.insert + ' '
    // İmleç metinle aynı anda taşınır: sonraki kareyi beklerse arada yazılan harfler sona düşer.
    flushSync(() => { editDraft({ text: head + text.slice(caret).replace(/^ /, '') }); setCaret(head.length) })
    input.current?.focus()
    input.current?.setSelectionRange(head.length, head.length)
  }

  useLayoutEffect(() => {
    const el = input.current!
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text])
  useEffect(() => { if (mode !== 'narrow') input.current?.focus() }, [])

  const keys = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    if (suggestions.length) {
      const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
      if (move) { e.preventDefault(); setAt((active + move + suggestions.length) % suggestions.length); return }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && suggestions[active]!.insert !== token)) { e.preventDefault(); pick(suggestions[active]!); return }
      if (e.key === 'Escape') { e.preventDefault(); setHidden(token!); return }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!blocked) void send() }
  }
  const paste = async (items: DataTransfer) => {
    for (const file of items.files) {
      if (!file.type.startsWith('image/')) { await attachDropped([file]); continue }
      const added = await attempt(async () => call('attachments.image', { name: file.name || 'pano.png', data: new Uint8Array(await file.arrayBuffer()) }))
      if (added) addAttachments([added])
    }
  }

  const who = agentId ? `a:${agentId}` : teamId ? `t:${teamId}` : provider ? `p:${provider}` : ''
  const whoOptions: Option<string>[] = [
    { value: '', label: 'Otomatik', hint: 'İsteğe göre seçilir', mark: <Brand size={11} /> },
    ...providers.filter(p => p.enabled && p.installed).map((p, i) => ({ value: `p:${p.id}`, label: p.name, mark: <ProviderMark id={p.id} />, heading: i ? undefined : 'Araç' })),
    ...teams.map((t, i) => ({ value: `t:${t.id}`, label: t.name, hint: t.description, mark: <Icon name="users" />, heading: i ? undefined : 'Ekip' })),
    ...usable.map((a, i) => ({ value: `a:${a.id}`, label: a.name, hint: a.description, mark: <ProviderMark id={a.provider} />, heading: i ? undefined : 'Uzman' }))
  ]
  const choose = (value: string) => {
    const id = value.slice(2)
    editDraft({ agentId: value[0] === 'a' ? id : null, teamId: value[0] === 't' ? id : null, provider: value[0] === 'p' ? id as ProviderId : null, model: null, skip: [] })
  }
  const steps = plan?.route.steps ?? []
  const single = steps.length === 1 ? steps[0]! : null
  const modelOf = provider ?? (agentId ? agents.find(a => a.id === agentId)?.provider : single?.provider)
  const models = providers.find(p => p.id === modelOf)?.models ?? []
  const suggested = (plan?.files ?? []).filter(f => !files.includes(f.path) && !excluded.includes(f.path))
  const team = steps.length > 1
  const flip = (i: number) => {
    const skip = draft.skip.includes(i) ? draft.skip.filter(x => x !== i) : [...draft.skip, i]
    if (skip.length >= steps.length) toast('En az bir adım çalışmalı')
    else editDraft({ skip })
  }
  // Ekip değişince eski atlama seçimi başka bir uzmanı gizlice atlatmasın.
  const shape = steps.map(s => s.agentId).join()
  const lastShape = useRef(shape)
  useEffect(() => { if (shape && lastShape.current && shape !== lastShape.current && draft.skip.length) editDraft({ skip: [] }); if (shape) lastShape.current = shape }, [shape])
  const ready = !blocked && (!!text.trim() || attachments.length > 0)

  return <div className="composer">
    {local && <LocalAssistant close={() => setLocal(false)} />}
    {!providers.some(p => p.enabled && p.installed) && <div className="notice"><Icon name="alert" /><span>{providers.some(p => p.installed) ? 'Bütün araçlar kapalı.' : 'Claude Code, Codex veya Antigravity bulunamadı. Birini kurup oturumunu aç.'}</span><Button small onClick={() => show({ kind: 'settings', page: 'providers' })}>Ayarlar</Button></div>}
    {suggestions.length > 0 && <div className="suggest" role="listbox" id="oneriler" aria-label="Öneriler">{suggestions.map((s, i) =>
      <button key={s.insert} id={`oneri-${i}`} type="button" role="option" aria-selected={i === active} tabIndex={-1} ref={el => { if (i === active) el?.scrollIntoView({ block: 'nearest' }) }} onPointerDown={e => { e.preventDefault(); pick(s) }}>
        {s.provider ? <ProviderMark id={s.provider} /> : <Icon name={s.icon!} size={14} />}<b>{s.label}</b><small>{s.hint}</small></button>)}</div>}
    {steps.length > 0 && <div className="route" aria-label="Çalışacak uzmanlar">
      {plan!.route.skill && <span className="chip" data-tip="Bu görevde kullanılacak skill"><Icon name="book" size={12} />{plan!.route.skill}</span>}
      {steps.map((s, i) => { const off = draft.skip.includes(i); return <button key={i} type="button" className="chip" data-off={off || undefined} aria-pressed={team ? !off : undefined} disabled={!team}
        data-tip={[kindNames[s.kind], providerNames[s.provider] + (s.model ? ` ${s.model}` : ''), `${effortNames[s.effort]} efor`, s.left !== null ? `%${Math.round(s.left)} kota` : '', s.note, team ? (off ? 'Eklemek için tıkla' : 'Atlamak için tıkla') : ''].filter(Boolean).join(' · ')} onClick={() => flip(i)}>
        <ProviderMark id={s.provider} />{s.agentName}{s.blocked && <Icon name="alert" size={12} />}</button> })}
      {!team && steps[0]!.note && <small>{steps[0]!.note}</small>}
      {plan!.route.review && <small data-tip="Kod değişirse farkı inceler. Ayarlar → Görevler'den kapatabilirsin.">Sonra {providerNames[plan!.route.review]} denetler</small>}
    </div>}
    <UnsavedHint text="Asistan diskteki halini görür." />
    <div className="compose-box">
      {(files.length + suggested.length + attachments.length > 0) && <div className="chips">
        {attachments.map(a => <span key={a.id} className="chip">{a.kind === 'image' ? <img src={`/ek/${a.id}/${encodeURIComponent(a.name)}`} alt="" /> : <Icon name="clip" size={12} />}<span>{a.name}</span><button type="button" aria-label={`${a.name}: çıkar`} onClick={() => editDraft({ attachments: attachments.filter(x => x.id !== a.id) })}><Icon name="close" size={11} /></button></span>)}
        {[...files.map(path => ({ path, reason: 'Elle eklendi', auto: false })), ...suggested.map(f => ({ ...f, auto: true }))].map(f => <span key={f.path} className="chip" data-auto={f.auto || undefined}>
          <button type="button" className="chip-main" data-tip={`${f.path} · ${f.reason}`} onClick={() => openFile(f.path)}><FileIcon name={f.path} /><span>{baseName(f.path)}</span></button>
          {f.auto && <button type="button" aria-label={`${baseName(f.path)}: sabitle`} data-tip="Bu görevde kesin kullan" onClick={() => addFile(f.path)}><Icon name="pin" size={11} /></button>}
          <button type="button" aria-label={`${baseName(f.path)}: çıkar`} onClick={() => dropFile(f.path)}><Icon name="close" size={11} /></button></span>)}
      </div>}
      <textarea id="istek" ref={input} rows={1} value={text} disabled={blocked} aria-label="Mesaj" role="combobox" aria-expanded={suggestions.length > 0} aria-controls="oneriler" aria-activedescendant={suggestions.length ? `oneri-${active}` : undefined}
        placeholder={project.missing ? 'Proje klasörü yerinde değil' : project.archivedAt ? 'Arşivdeki projede yeni görev başlatılamaz' : 'Ne yapalım? @ uzman, / komut, Win + H sesle yazma'}
        onChange={e => { editDraft({ text: e.target.value }); setCaret(e.target.selectionStart); setHidden('') }} onSelect={e => setCaret(e.currentTarget.selectionStart)} onKeyDown={keys}
        onPaste={e => { if (e.clipboardData.files.length) { e.preventDefault(); void paste(e.clipboardData) } }} />
      <footer>
        <IconButton icon="clip" label="Dosya veya görsel ekle" disabled={blocked} onClick={() => picker.current!.click()} />
        <IconButton icon="server" label="Ollama ile yerel soru" onClick={() => setLocal(true)} />
        <input ref={picker} type="file" multiple hidden onChange={e => { void attachDropped([...e.target.files!]); e.target.value = '' }} />
        <Select label="Kim çalışsın" className="who" value={who} options={whoOptions} onChange={choose} />
        {modelOf && models.length > 0 && <Select label="Model" className="model" value={model} onChange={v => editDraft({ model: v, ...(v && !agentId ? { provider: modelOf, teamId: null } : v && !agents.find(a => a.id === agentId)?.provider ? { provider: modelOf } : {}) })} options={[{ value: null as string | null, label: single && !model ? `Otomatik: ${models.find(m => m.id === single.model)?.name ?? single.model ?? 'aracın modeli'}` : 'Otomatik model' }, ...models.map(m => ({ value: m.id, label: m.name, hint: m.group }))]} />}
        <Select label="Efor" className="model" value={effort} onChange={v => editDraft({ effort: v })} options={[{ value: null as Effort | null, label: 'Otomatik efor' }, ...efforts.map(e => ({ value: e as Effort | null, label: `${effortNames[e]} efor` }))]} />
        <span className="grow" />
        {running && !ready ? <IconButton icon="stop" className="send stop" label="Durdur" onClick={() => attempt(() => call('tasks.cancel', { id: running.id }))} />
          : <IconButton icon="send" className="send" label={running ? 'Sıraya ekle' : 'Gönder'} disabled={!ready} onClick={() => void send()} />}
      </footer>
    </div>
  </div>
}
