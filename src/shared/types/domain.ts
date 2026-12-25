export type ProviderId = 'claude' | 'codex' | 'antigravity'
export type StepKind = 'chat' | 'plan' | 'design' | 'code' | 'review' | 'test' | 'doc' | 'research'
export type TaskStatus =
  | 'queued' | 'preparing' | 'running' | 'approval' | 'quota' | 'paused'
  | 'succeeded' | 'failed' | 'cancelled' | 'recovery'
export type StepStatus = 'waiting' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'skipped'

export interface VerifyCommand {
  id: string
  command: string
  approved: boolean
  auto: boolean
}

export interface ProjectSettings {
  excludes: string[]
  verify: VerifyCommand[]
  obsidianPage: string | null
  autonomy: 'inherit' | 'controlled' | 'ask' | 'full' | 'limited' | 'readonly' | 'custom'
  denied?: (typeof projectDenyActions)[number][]
}

export interface Project {
  id: string
  name: string
  path: string
  favorite: boolean
  archivedAt: number | null
  createdAt: number
  openedAt: number
  missing: boolean
  settings: ProjectSettings
}

export interface Conversation {
  id: string
  projectId: string
  title: string
  autoTitle: boolean
  pinned: boolean
  archivedAt: number | null
  createdAt: number
  updatedAt: number
  draft: string
}

export interface Attachment {
  id: string
  name: string
  kind: 'image' | 'file'
  size: number
}

export interface Message {
  id: string
  seq: number
  conversationId: string
  role: 'user' | 'assistant' | 'system'
  content: string
  status: 'done' | 'streaming' | 'error' | 'cancelled'
  provider: ProviderId | null
  agentId: string | null
  agentName: string | null
  taskId: string | null
  createdAt: number
  editedAt: number | null
  attachments: Attachment[]
  files: string[]
}

/** İşin ağırlığı: modeli ve eforu belirler. */
export type Weight = 'light' | 'medium' | 'heavy'
export type Effort = 'low' | 'medium' | 'high' | 'xhigh'

export interface Agent {
  id: string
  slug: string
  name: string
  icon: string
  color: string
  description: string
  /** Boşsa her adımda işe ve kalan kotaya göre seçilir. */
  provider: ProviderId | null
  model: string | null
  fallbackProvider: ProviderId | null
  fallbackModel: string | null
  kind: StepKind
  instructions: string
  canWrite: boolean
  priority: 'low' | 'normal' | 'high'
  enabled: boolean
  projectIds: string[] | null
  builtinKey: string | null
  sort: number
}

export interface TeamMember {
  agentId: string
  kind: StepKind
  stage: number
  enabled: boolean
}

export interface Team {
  id: string
  name: string
  description: string
  builtinKey: string | null
  sort: number
  members: TeamMember[]
}

export interface RouteStep {
  agentId: string
  kind: StepKind
  stage: number
  coordinator?: boolean
  provider?: ProviderId | null
  model?: string | null
  weight?: Weight
  note?: string
}

export interface Route {
  teamId: string | null
  intent: StepKind
  complexity: 'simple' | 'normal' | 'complex'
  write: boolean
  project: boolean
  reason: string
  steps: RouteStep[]
}

export interface Usage {
  input: number
  cached: number
  output: number
}

export interface TaskStep {
  id: string
  taskId: string
  position: number
  stage: number
  kind: StepKind
  agentId: string
  agentName: string
  provider: ProviderId | null
  model: string | null
  effort: Effort | null
  status: StepStatus
  text: string
  error: string | null
  startedAt: number | null
  finishedAt: number | null
  usage: Usage | null
}

export interface Task {
  choice?: (TaskChoice & { stepId: string }) | null
  planReady?: boolean
  verifySuggestion?: string | null
  id: string
  projectId: string
  conversationId: string
  messageId: string
  replyId: string
  title: string
  prompt: string
  status: TaskStatus
  priority: number
  position: number
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
  error: string | null
  note: string | null
  route: Route
  attempt: number
  dependsOn: string[]
  steps: TaskStep[]
}

export interface TaskChoice {
  question: string
  options: string[]
  recommended: number
}

export interface SendInput {
  /** Kullanıcı mesajının kimliği. Aynı kimlikle ikinci gönderim yeni görev açmaz. */
  id: string
  conversationId: string
  text: string
  attachments: Attachment[]
  files: string[]
  excluded: string[]
  teamId: string | null
  agentId: string | null
  provider: ProviderId | null
  model: string | null
  effort: Effort | null
  skip: number[]
  priority: number
  dependsOn: string[]
}

export interface RoutePreview {
  route: Route
  command: string | null
  skill: string | null
  steps: { agentId: string; agentName: string; kind: StepKind; stage: number; provider: ProviderId; model: string | null; effort: Effort; left: number | null; note: string | null; blocked: boolean }[]
  /** Kod yazılınca kendiliğinden eklenecek denetimi yapacak asistan. */
  review: ProviderId | null
}

export type TaskEventType =
  | 'stage' | 'context' | 'tool' | 'switch' | 'approval' | 'change' | 'command' | 'verify' | 'warning' | 'error'

export interface TaskEvent {
  id: number
  taskId: string
  stepId: string | null
  at: number
  type: TaskEventType
  data: Record<string, unknown>
}

export type ToolAction = 'read' | 'search' | 'edit' | 'create' | 'delete' | 'command' | 'mcp' | 'other'

export const projectDenyActions = [
  'file.create', 'file.modify', 'file.delete', 'command.run', 'package.install', 'package.remove', 'git.push'
] as const satisfies readonly ActionKind[]

export type ActionKind =
  | 'file.create' | 'file.modify' | 'file.delete' | 'package.install' | 'package.remove'
  | 'command.run' | 'git.commit' | 'git.push' | 'obsidian.write' | 'mcp.call'
export type Verdict = 'allow' | 'ask' | 'deny'

export interface Approval {
  id: string
  projectId: string
  taskId: string | null
  action: ActionKind
  title: string
  details: string[]
  risk: 'normal' | 'high'
  status: 'pending' | 'approved' | 'rejected' | 'expired'
  createdAt: number
  decidedAt: number | null
}

export type MemoryCategory =
  | 'purpose' | 'architecture' | 'stack' | 'design' | 'standards' | 'preference'
  | 'decision' | 'fix' | 'issue' | 'todo' | 'summary'

export interface Memory {
  id: string
  projectId: string
  category: MemoryCategory
  content: string
  source: 'user' | 'model' | 'auto' | 'obsidian'
  sourceRef: string | null
  files: string[]
  importance: 1 | 2 | 3
  pinned: boolean
  status: 'active' | 'suggested' | 'disabled' | 'outdated'
  createdAt: number
  updatedAt: number
}

export interface CheckpointFile {
  id: number
  path: string
  action: 'create' | 'modify' | 'delete'
  status: 'pending' | 'applied' | 'rejected' | 'reverted' | 'conflict'
  added: number
  removed: number
  beforeHash: string | null
  afterHash: string | null
}

export interface Checkpoint {
  id: string
  projectId: string
  taskId: string | null
  name: string
  kind: 'task' | 'edit' | 'undo'
  status: 'pending' | 'applying' | 'applied' | 'partial' | 'reverted' | 'rejected'
  createdAt: number
  files: CheckpointFile[]
}

export interface QuotaRow {
  group: string
  label: string
  window: '5h' | 'week' | 'other'
  left: number
  resetAt: number | null
}

export interface QuotaState {
  provider: ProviderId
  status: 'idle' | 'loading' | 'ready' | 'error'
  rows: QuotaRow[]
  updatedAt: number | null
  error: string | null
}

export interface ModelInfo {
  id: string
  name: string
  group?: string
}

export interface ProviderInfo {
  id: ProviderId
  name: string
  installed: boolean
  enabled: boolean
  path: string | null
  version: string | null
  models: ModelInfo[]
  files: boolean
}

export interface Skill {
  /** Ayar skill'i bununla tanır: klasör yolu. Eklentide ad, çünkü eklenti güncellenince klasörü değişir. */
  id: string
  dir: string
  name: string
  description: string
  source: 'claude' | 'agents' | 'codex' | 'gemini' | 'trio' | 'project' | 'plugin'
  /** Yazarı, modelin kendiliğinden seçmesini kapatmış. */
  manual: boolean
}

export interface McpServer {
  id: string
  name: string
  source: ProviderId
  /** Yalnız açık projede geçerli. */
  project: boolean
  /** Komut veya adres; anahtara benzeyen parçalar örtülüdür. */
  target: string
  mode: 'off' | 'ask' | 'read'
  /** Açıldıktan sonra tanımı değişti; yeniden açılana kadar çalışmaz. */
  changed: boolean
}

/** Claude hesabına bağlı hizmet (Gmail, Takvim…). Oturumu Claude'da durur; yalnız Claude adımlarında çalışır. */
export interface McpConnector {
  name: string
  url: string
  /** Kapalıysa oturumu Claude hesabından açılmalı. */
  ready: boolean
  tools: number
  /** Kaçı yalnız okuduğunu bildiriyor. */
  reads: number
}

export interface McpCheck {
  error: string | null
  /** Sunucu oturum istiyor; tarayıcıdan açılabilir. */
  signIn: boolean
  /** Trio'da bu sunucu için açılmış oturum var. */
  signedIn: boolean
  tools: number
  /** Kaçı yalnız okuduğunu bildiriyor. */
  reads: number
  /** Araç tanımlarının her isteğe eklediği yaklaşık yük. */
  tokens: number
}

export interface FileEntry {
  path: string
  name: string
  dir: boolean
  size: number
  secret: boolean
}

export interface FileContent {
  path: string
  content: string
  hash: string
  size: number
  readonly: string | null
}

export interface SelectedFile {
  path: string
  score: number
  reason: string
  size: number
  pinned: boolean
}

export interface IndexStatus {
  projectId: string
  state: 'idle' | 'scanning' | 'ready' | 'error'
  files: number
  indexed: number
  updatedAt: number | null
  error: string | null
}

export interface ProcessInfo {
  id: string
  projectId: string
  taskId: string | null
  command: string
  startedAt: number
  finishedAt: number | null
  exitCode: number | null
  output: string
}

export type AppEvent =
  /** Yeni sürüm indi, kurulmaya hazır. */
  | { type: 'update'; version: string }
  | { type: 'projects' }
  | { type: 'conversations'; projectId: string }
  | { type: 'message'; message: Message }
  | { type: 'message.removed'; conversationId: string; id: string }
  | { type: 'task'; task: Task }
  | { type: 'step.text'; taskId: string; stepId: string; text: string }
  | { type: 'task.event'; event: TaskEvent }
  | { type: 'approval'; approval: Approval }
  | { type: 'checkpoint'; projectId: string }
  | { type: 'memories'; projectId: string }
  | { type: 'agents' }
  | { type: 'quota'; quota: QuotaState }
  | { type: 'providers' }
  | { type: 'files'; projectId: string; dirs: string[] }
  /** Commit, dal değişimi veya hazırlama: deponun kendi kaydı değişti. */
  | { type: 'git'; projectId: string }
  | { type: 'index'; status: IndexStatus }
  | { type: 'process'; process: ProcessInfo }
  | { type: 'terminal.data'; id: string; data: string }
  | { type: 'terminal.exit'; id: string; code: number }
  /** Önizlenen sayfa bu bilgisayarın dışına çıkmak istedi; açılmadı. */
  | { type: 'preview.outside'; url: string }
  /** Önizlenen sayfaya tıklandı. Uygulamanın penceresi bunu görmez; açık menü bununla kapanır. */
  | { type: 'preview.press' }
  /** Odak önizlemedeyken basılan tuş; uygulamanın kısayolları orada da çalışsın diye iletilir. */
  | { type: 'preview.key'; key: string; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }
  | { type: 'settings' }
  | { type: 'toast'; kind: 'info' | 'success' | 'error'; text: string }
