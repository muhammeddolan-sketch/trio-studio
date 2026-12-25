import type { Settings, SettingKey } from '../../shared/constants/settings.ts'
import type { ShellLanguage } from '../../shared/shell.ts'
import type { Effort, Agent, AppEvent, Approval, Attachment, Checkpoint, Conversation, IndexStatus, Message, ProcessInfo, Project, ProviderId, ProviderInfo, QuotaState, Task, TaskEvent, Team } from '../../shared/types/domain.ts'
import { attempt, confirm, prompt, toast } from '../components/ui.tsx'
import { call, dropFiles, onEvent } from '../lib/api.ts'
import { activeStatuses, dateTime } from '../lib/format.ts'
import { chatTab, files, filesChanged, leaveFiles, showChat } from './files.ts'
import { git, refreshGit } from './git.ts'
import { createStore } from './store.ts'

export interface Draft {
  text: string
  files: string[]
  excluded: string[]
  attachments: Attachment[]
  teamId: string | null
  agentId: string | null
  provider: ProviderId | null
  model: string | null
  effort: Effort | null
  skip: number[]
}
export const emptyDraft: Draft = { text: '', files: [], excluded: [], attachments: [], teamId: null, agentId: null, provider: null, model: null, effort: null, skip: [] }

export type SettingsPage =
  | 'accounts'
  | 'general' | 'appearance' | 'providers' | 'agents' | 'teams' | 'quota' | 'memory' | 'index' | 'permissions' | 'tasks' | 'editor' | 'terminal' | 'obsidian' | 'shortcuts' | 'notifications' | 'storage' | 'about'
export type ExtensionsTab = 'skills' | 'plugins' | 'mcp'
export type View =
  | { kind: 'extensions'; tab: ExtensionsTab }
  | { kind: 'settings'; page: SettingsPage } | { kind: 'palette'; mode: 'commands' | 'files' } | { kind: 'projects' } | { kind: 'project' }
  | { kind: 'change'; checkpointId: string; fileId?: number } | { kind: 'git' } | { kind: 'vault' } | { kind: 'changelog' } | null
export type Page = 'left' | 'main' | 'right' | 'bottom'

interface State {
  ready: boolean
  settings: Settings
  projects: Project[]
  projectId: string | null
  conversations: Conversation[]
  conversationId: string | null
  messages: Message[]
  more: boolean
  loading: boolean
  tasks: Task[]
  texts: Record<string, string>
  events: Record<string, TaskEvent[]>
  approvals: Approval[]
  checkpoints: Checkpoint[]
  agents: Agent[]
  teams: Team[]
  /** İnmiş, kurulmayı bekleyen sürüm. */
  update: string | null
  providers: ProviderInfo[]
  quotas: QuotaState[]
  processes: ProcessInfo[]
  index: IndexStatus | null
  drafts: Record<string, Draft>
  view: View
  page: Page
  rightTab: 'team' | 'tasks' | 'memory'
  bottomTab: 'changes' | 'terminal' | 'processes' | 'errors'
  /** Komutun gönderildiği terminal. Her çalıştırmada yeni nesnedir: aynı terminal yeniden öne gelsin. */
  terminal: { id: string } | null
  /** Orta genişlikte sağ panel sohbetin üstüne açılır; bu durum kaydedilmez. */
  overlay: boolean
}

export const app = createStore<State>({
  ready: false, settings: {} as Settings, projects: [], projectId: null, conversations: [], conversationId: null, messages: [], more: false, loading: false,
  tasks: [], texts: {}, events: {}, approvals: [], checkpoints: [], agents: [], teams: [], update: null, providers: [], quotas: [], processes: [], index: null,
  drafts: {}, view: null, page: 'main', rightTab: 'team', bottomTab: 'changes', terminal: null, overlay: false
})
const { get, set } = app

export const currentProject = (s: State) => s.projects.find(p => p.id === s.projectId) ?? null
export const show = (view: View) => set({ view })

// ── Ayarlar ───────────────────────────────────────────────────
let settingsTurn = 0
/** Yanıt beklenirken ayar değiştiyse eldeki eskidir, yazılmaz: her kayıt kendi olayıyla yeniden okutur. */
async function refreshSettings() {
  const turn = ++settingsTurn
  const [settings, providers] = await Promise.all([call('settings.all'), call('providers.list')])
  if (turn === settingsTurn) set({ settings, providers })
}
export async function saveSetting<K extends SettingKey>(key: K, value: Settings[K]) {
  const before = get().settings
  settingsTurn++
  set({ settings: { ...before, [key]: value } })
  const saved = await attempt(async () => { await call('settings.set', { key, value }); return true })
  if (saved) return
  set({ settings: before })
  await refreshSettings().catch(() => {})
}

// ── Proje ─────────────────────────────────────────────────────
const refreshProjects = async () => set({ projects: await call('projects.list') })
export async function openProject(id: string) {
  if (!await leaveFiles()) return
  await attempt(async () => {
    await flushDraft()
    const project = await call('projects.open', { id })
    // Liste önce yenilenir: kimlik listede yokken çizim yapılırsa ekran çöker.
    await refreshProjects()
    set({ projectId: project.id, conversationId: null, conversations: [], messages: [], tasks: [], checkpoints: [], approvals: [], processes: [], events: {}, texts: {}, index: null, page: 'main', overlay: false })
    git.set({ status: null, error: null })
    void refreshGit()
    const [conversations, tasks, checkpoints, approvals, processes, index] = await Promise.all([
      call('conversations.list', { projectId: id }), call('tasks.list', { projectId: id }), call('checkpoints.list', { projectId: id }),
      call('approvals.list'), call('processes.list', { projectId: id }), call('index.status', { projectId: id })
    ])
    if (get().projectId !== id) return
    set({ conversations, tasks, checkpoints, approvals: approvals.filter(a => a.projectId === id), processes, index })
    const latest = conversations.filter(c => !c.archivedAt).sort((a, b) => b.updatedAt - a.updatedAt)[0]
    if (latest) await openConversation(latest.id)
    else if (!project.archivedAt) await newChat()
  })
}
/** Tam izin ana süreçte bir kez onaylanır; vazgeçilirse seçim eskisi gibi kalır ve bu söylenir. */
export const setAutonomy = (id: string, autonomy: Project['settings']['autonomy']) => attempt(async () => {
  const saved = (await call('projects.update', { id, settings: { autonomy } })).settings.autonomy
  if (saved !== autonomy) toast('Tam izin verilmedi, çalışma biçimi değişmedi')
  else if (autonomy === 'full') toast('Tam izin açık, asistan onay istemeden sürdürecek', 'success')
})
/** Asistanın yazdığı komutu projenin terminalinde çalıştırır; yalnız kullanıcının tıklamasıyla çağrılır. */
export const runInTerminal = (language: ShellLanguage, command: string) => attempt(async () => {
  const { projectId } = get()
  if (!projectId) return
  const { id } = await call('terminal.run', { projectId, language, command })
  if (get().projectId !== projectId) return
  set({ terminal: { id } })
  openTerminal()
})
/** Terminal alt paneldedir; dar pencerede kendi sayfasında açılır. */
export function openTerminal() {
  set({ bottomTab: 'terminal', page: 'bottom', view: null })
  const layout = get().settings['appearance.layout']
  if (!layout.bottomOpen) void saveSetting('appearance.layout', { ...layout, bottomOpen: true })
}
export const pickProject = () => attempt(async () => { const project = await call('projects.pick'); if (project) await openProject(project.id) })
export async function createProject() {
  const name = await prompt({ title: 'Yeni proje', text: 'Bu adla boş bir klasör oluşturulur. Sonraki adımda yerini seçersin.', label: 'Proje adı', action: 'Yer seç' })
  if (name) await attempt(async () => { const project = await call('projects.create', { name }); if (project) await openProject(project.id) })
}
export async function closeProject() {
  if (!await leaveFiles()) return
  await flushDraft()
  await attempt(() => call('projects.close'))
  set({ projectId: null, conversationId: null, conversations: [], messages: [], tasks: [], checkpoints: [], approvals: [], processes: [], index: null })
}
export async function archiveProject(project: Project) {
  const running = (await call('tasks.list', { projectId: project.id })).filter(t => activeStatuses.includes(t.status)).length
  const yes = await confirm({
    title: `"${project.name}" arşivlensin mi?`, action: running ? 'Görevleri durdur ve arşivle' : 'Arşivle', danger: !!running,
    text: `${running ? `Süren ${running} görev durdurulur. ` : ''}Klasör ve dosyalar yerinde kalır. Sohbetler, hafıza ve geri dönüş noktaları saklanır.`
  })
  if (!yes || (get().projectId === project.id && !await leaveFiles())) return
  await attempt(async () => {
    await call('projects.archive', { id: project.id, cancelTasks: true })
    if (get().projectId === project.id) await closeProject()
  }, 'Proje arşivlendi')
}
export const relinkProject = (id: string) => attempt(async () => { if (await call('projects.relink', { id })) await openProject(id) })

// ── Sohbet ────────────────────────────────────────────────────
export async function openConversation(id: string) {
  await flushDraft()
  const conversation = get().conversations.find(c => c.id === id)
  files.set({ tab: chatTab })
  set(s => ({
    conversationId: id, messages: [], more: false, loading: true, page: 'main',
    drafts: s.drafts[id] ? s.drafts : { ...s.drafts, [id]: { ...emptyDraft, text: conversation?.draft ?? '' } }
  }))
  const page = await attempt(() => call('conversations.messages', { id }))
  if (get().conversationId !== id) return
  set({ messages: page?.messages ?? [], more: page?.more ?? false, loading: false })
  for (const task of get().tasks) if (task.conversationId === id && activeStatuses.includes(task.status)) void loadEvents(task.id)
}
export async function loadOlder() {
  const { conversationId: id, messages, loading } = get()
  if (!id || !messages[0] || loading) return
  set({ loading: true })
  const page = await attempt(() => call('conversations.messages', { id, before: messages[0]!.seq }))
  if (get().conversationId !== id) return
  set(s => ({ messages: [...(page?.messages ?? []), ...s.messages], more: page?.more ?? false, loading: false }))
}
export async function newChat() {
  const { projectId, conversations, conversationId, drafts, messages } = get()
  if (!projectId) return
  // Hiç mesaj almamış sohbetin tarihi oluşturulduğu andaki gibi kalır.
  const unused = conversations.find(c => !c.archivedAt && c.autoTitle && c.updatedAt === c.createdAt && !(drafts[c.id]?.text ?? c.draft))
  if (unused && unused.id === conversationId && !messages.length) return showChat()
  const created = unused ?? await attempt(() => call('conversations.create', { projectId }))
  if (!created) return
  if (!unused) await refreshConversations(projectId)
  await openConversation(created.id)
  showChat()
}
async function refreshConversations(projectId: string) {
  const conversations = await call('conversations.list', { projectId })
  if (get().projectId === projectId) set({ conversations })
}
export async function removeConversation(conversation: Conversation) {
  if (!await confirm({ title: 'Sohbet silinsin mi?', text: `"${conversation.title}" ve mesajları kalıcı olarak silinir. Saklamak istersen arşivle.`, action: 'Sil', danger: true })) return
  await attempt(async () => {
    await call('conversations.remove', { id: conversation.id })
    if (get().conversationId === conversation.id) await leaveConversation(conversation.id)
  })
}
export async function archiveConversation(conversation: Conversation, archived: boolean) {
  await attempt(() => call('conversations.update', { id: conversation.id, archived }), archived ? 'Sohbet arşivlendi' : 'Sohbet geri yüklendi')
  if (archived && get().conversationId === conversation.id) await leaveConversation(conversation.id)
}
async function leaveConversation(id: string) {
  const { projectId } = get()
  if (!projectId) return
  set(s => ({ conversationId: null, messages: [], drafts: Object.fromEntries(Object.entries(s.drafts).filter(([k]) => k !== id)) }))
  await refreshConversations(projectId)
  const next = get().conversations.find(c => !c.archivedAt)
  await (next ? openConversation(next.id) : newChat())
}
export async function forkMessage(messageId: string) {
  const { projectId } = get()
  const created = await attempt(() => call('conversations.fork', { messageId }), 'Buraya kadarki konuşma yeni sohbete kopyalandı')
  if (created && projectId) { await refreshConversations(projectId); await openConversation(created.id) }
}

// ── Taslak ve gönderim ────────────────────────────────────────
let draftTimer = 0
let unsaved: { id: string; text: string } | null = null
async function flushDraft() {
  clearTimeout(draftTimer)
  const pending = unsaved
  unsaved = null
  if (pending) await call('conversations.update', { id: pending.id, draft: pending.text }).catch(() => {})
}
export function editDraft(patch: Partial<Draft>) {
  const id = get().conversationId
  if (!id) return
  set(s => ({ drafts: { ...s.drafts, [id]: { ...(s.drafts[id] ?? emptyDraft), ...patch } } }))
  if (patch.text === undefined) return
  if (unsaved && unsaved.id !== id) void flushDraft()
  unsaved = { id, text: patch.text }
  clearTimeout(draftTimer)
  draftTimer = window.setTimeout(() => void flushDraft(), 500)
}
export const currentDraft = (s: State) => (s.conversationId && s.drafts[s.conversationId]) || emptyDraft
/** Metni taslağa alıntı olarak ekler ve sohbete geçer. */
export function quote(title: string, text: string) {
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`{3,}/g)].map(m => m[0].length + 1)))
  editDraft({ text: `${currentDraft(get()).text}\n\n${title}:\n\n${fence}\n${text}\n${fence}\n\n`.trimStart() })
  showChat()
}
export function addFile(path: string) {
  const draft = currentDraft(get())
  if (!draft.files.includes(path)) editDraft({ files: [...draft.files, path].slice(-60), excluded: draft.excluded.filter(p => p !== path) })
}
export function dropFile(path: string) {
  const draft = currentDraft(get())
  editDraft({ files: draft.files.filter(p => p !== path), excluded: draft.excluded.includes(path) ? draft.excluded : [...draft.excluded, path] })
}
export const addAttachments = (items: Attachment[]) => editDraft({ attachments: [...currentDraft(get()).attachments, ...items].slice(0, 10) })
export const attachDropped = (files: File[]) => attempt(async () => {
  for (const item of await dropFiles(files, get().projectId)) item.path ? addFile(item.path) : item.attachment && addAttachments([item.attachment])
})

let sending = false
export async function send() {
  const { conversationId, projectId } = get()
  const draft = currentDraft(get())
  const text = draft.text.trim()
  if (sending || !conversationId || !projectId || (!text && !draft.attachments.length)) return
  const [, command, rest = ''] = text.match(/^\/(clear|memory|undo)(?:\s+([\s\S]*))?$/) ?? []
  if (command) {
    editDraft({ text: '' })
    if (command === 'clear') return newChat()
    if (command === 'undo') return undoLast()
    set({ rightTab: 'memory', overlay: true })
    if (rest.trim()) await attempt(() => call('memory.add', { projectId, category: 'decision', content: rest.trim() }), 'Hafızaya eklendi')
    return
  }
  sending = true
  await flushDraft()
  const task = await attempt(() => call('tasks.send', { ...draft, id: crypto.randomUUID(), conversationId, text, priority: 0, dependsOn: [] }))
  sending = false
  if (!task) return
  // Uzman ve model seçimi sohbette kalır; dosyalar ve ekler yalnız bu göreve aitti.
  const { teamId, agentId, provider, model, effort } = draft
  set(s => ({ drafts: { ...s.drafts, [conversationId]: { ...emptyDraft, teamId, agentId, provider, model, effort } } }))
}
async function undoLast() {
  const { checkpoints, tasks, conversationId } = get()
  const mine = new Set(tasks.filter(t => t.conversationId === conversationId).map(t => t.id))
  const last = checkpoints.find(c => c.kind === 'task' && c.taskId && mine.has(c.taskId) && c.files.some(f => f.status === 'applied'))
  if (last) await revert(last)
  else toast('Bu sohbette geri alınacak değişiklik yok')
}
export async function revert(checkpoint: Checkpoint, paths?: string[]) {
  const count = paths?.length ?? checkpoint.files.filter(f => f.status === 'applied').length
  if (!await confirm({ title: 'Değişiklik geri alınsın mı?', text: `"${checkpoint.name}": ${count} dosya önceki haline döner. Sonradan elle değiştirdiğin dosyalara dokunulmaz.`, action: 'Geri al' })) return
  const result = await attempt(() => call('checkpoints.revert', { id: checkpoint.id, paths }))
  if (!result) return
  if (result.conflicts.length) toast(`Sonradan değiştiği için geri alınmadı: ${result.conflicts.join(', ')}`, 'error')
  else toast(`${result.reverted.length} dosya geri alındı`, 'success')
}

// ── Olaylar ───────────────────────────────────────────────────
export async function loadEvents(taskId: string) {
  const events = await call('tasks.events', { id: taskId }).catch(() => [])
  set(s => ({ events: { ...s.events, [taskId]: events } }))
}
const upsert = <T,>(list: T[], item: T, same: (a: T) => boolean, front = false) => {
  const at = list.findIndex(same)
  return at < 0 ? (front ? [item, ...list] : [...list, item]) : list.with(at, item)
}

function handle(event: AppEvent) {
  const { projectId, conversationId } = get()
  switch (event.type) {
    case 'projects': return void refreshProjects()
    // Sağlayıcının açık olup olmadığı ayardan gelir; liste de birlikte tazelenir.
    case 'settings': return void refreshSettings()
    case 'conversations': if (event.projectId === projectId) void refreshConversations(projectId); return
    case 'message':
      if (event.message.conversationId === conversationId) set(s => ({ messages: upsert(s.messages, event.message, m => m.id === event.message.id).sort((a, b) => a.seq - b.seq) }))
      return
    case 'message.removed': if (event.conversationId === conversationId) set(s => ({ messages: s.messages.filter(m => m.id !== event.id) })); return
    case 'task':
      if (event.task.projectId !== projectId) return
      if (!get().events[event.task.id]) void loadEvents(event.task.id)
      return set(s => ({ tasks: upsert(s.tasks, event.task, t => t.id === event.task.id, true) }))
    case 'step.text': return set(s => ({ texts: { ...s.texts, [event.stepId]: event.text } }))
    case 'task.event': {
      const { taskId, id } = event.event
      if (get().events[taskId]) set(s => ({ events: { ...s.events, [taskId]: upsert(s.events[taskId]!, event.event, e => e.id === id) } }))
      return
    }
    case 'approval':
      if (event.approval.projectId === projectId) set(s => ({ approvals: event.approval.status === 'pending' ? upsert(s.approvals, event.approval, a => a.id === event.approval.id) : s.approvals.filter(a => a.id !== event.approval.id) }))
      return
    case 'checkpoint':
      if (event.projectId === projectId) void call('checkpoints.list', { projectId }).then(checkpoints => { if (get().projectId === projectId) set({ checkpoints }) })
      return
    case 'files': if (event.projectId === projectId) { filesChanged(event.dirs); void refreshGit() } return
    case 'git': if (event.projectId === projectId) void refreshGit(); return
    case 'agents': return void call('agents.list').then(set)
    case 'quota': return set(s => ({ quotas: upsert(s.quotas, event.quota, q => q.provider === event.quota.provider) }))
    case 'providers': return void call('providers.list').then(providers => set({ providers }))
    case 'index': if (event.status.projectId === projectId) set({ index: event.status }); return
    case 'process': if (event.process.projectId === projectId) set(s => ({ processes: upsert(s.processes, event.process, p => p.id === event.process.id, true) })); return
    case 'update': return set({ update: event.version })
    case 'toast': return toast(event.text, event.kind)
  }
}

export async function boot() {
  onEvent(handle)
  const [settings, projects, { agents, teams }, providers, quotas, info] = await Promise.all([
    call('settings.all'), call('projects.list'), call('agents.list'), call('providers.list'), call('quota.list'), call('app.info')
  ])
  set({ settings, projects, agents, teams, providers, quotas, update: info.update })
  const last = settings['general.openLast'] && projects.find(p => p.id === settings['ui.lastProject'] && !p.archivedAt)
  if (last) await openProject(last.id)
  set({ ready: true })
  // Kayıp verinin haberi birkaç saniyede kaybolan bildirimde durmaz.
  if (info.corruptFile) void confirm({
    title: info.restoredAt ? 'Veritabanı bozuktu, yedeğe dönüldü' : 'Veritabanı bozuktu, boş başlandı',
    text: `${info.restoredAt ? `${dateTime(info.restoredAt)} yedeği açıldı, sonraki sohbet ve ayarlar eksik olabilir.` : 'Sağlam yedek bulunamadı. Sohbetler ve ayarlar boş.'} Bozuk dosya veri klasöründe duruyor, proje dosyalarına dokunulmadı.`,
    action: 'Klasörü aç', cancel: 'Kapat'
  }).then(open => { if (open) void attempt(() => call('storage.open')) })
  addEventListener('beforeunload', () => void flushDraft())
}
