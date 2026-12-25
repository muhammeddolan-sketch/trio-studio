export interface Migration {
  version: number
  sql: string
}

const fts = "tokenize='unicode61 remove_diacritics 2'"

export const migrations: Migration[] = [{
  version: 1,
  sql: `
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL) WITHOUT ROWID;

CREATE TABLE projects(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL, path_key TEXT NOT NULL UNIQUE,
  favorite INTEGER NOT NULL DEFAULT 0, archived_at INTEGER, created_at INTEGER NOT NULL, opened_at INTEGER NOT NULL,
  settings TEXT NOT NULL DEFAULT '{}');

CREATE TABLE conversations(
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL, auto_title INTEGER NOT NULL DEFAULT 1, pinned INTEGER NOT NULL DEFAULT 0,
  archived_at INTEGER, draft TEXT NOT NULL DEFAULT '', forked_from TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX conversations_project ON conversations(project_id, archived_at, updated_at DESC);

CREATE TABLE messages(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('user','assistant','system')),
  content TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'done',
  provider TEXT, agent_id TEXT, agent_name TEXT, task_id TEXT,
  created_at INTEGER NOT NULL, edited_at INTEGER,
  attachments TEXT NOT NULL DEFAULT '[]', files TEXT NOT NULL DEFAULT '[]');
CREATE INDEX messages_conversation ON messages(conversation_id, seq);
CREATE VIRTUAL TABLE messages_fts USING fts5(body, ${fts});

CREATE TABLE agents(
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, icon TEXT NOT NULL, color TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '', provider TEXT NOT NULL, model TEXT, fallback_provider TEXT, fallback_model TEXT,
  kind TEXT NOT NULL, instructions TEXT NOT NULL DEFAULT '', can_write INTEGER NOT NULL DEFAULT 0,
  priority TEXT NOT NULL DEFAULT 'normal', enabled INTEGER NOT NULL DEFAULT 1, project_ids TEXT,
  builtin_key TEXT UNIQUE, sort INTEGER NOT NULL DEFAULT 0);

CREATE TABLE teams(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  builtin_key TEXT UNIQUE, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE team_members(
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, kind TEXT NOT NULL, stage INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(team_id, position)) WITHOUT ROWID;

CREATE TABLE tasks(
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL, reply_id TEXT NOT NULL, title TEXT NOT NULL, prompt TEXT NOT NULL,
  status TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 0, position REAL NOT NULL,
  created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER,
  error TEXT, note TEXT, route TEXT NOT NULL, options TEXT NOT NULL DEFAULT '{}', attempt INTEGER NOT NULL DEFAULT 1);
CREATE INDEX tasks_project ON tasks(project_id, created_at DESC);
CREATE INDEX tasks_status ON tasks(status, priority DESC, position);
CREATE TABLE task_dependencies(
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  depends_on TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY(task_id, depends_on)) WITHOUT ROWID;
CREATE TABLE task_steps(
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, stage INTEGER NOT NULL, kind TEXT NOT NULL,
  agent_id TEXT NOT NULL, agent_name TEXT NOT NULL, provider TEXT, model TEXT,
  status TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', error TEXT,
  started_at INTEGER, finished_at INTEGER, usage TEXT);
CREATE INDEX task_steps_task ON task_steps(task_id, position);
CREATE TABLE task_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  step_id TEXT, at INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL);
CREATE INDEX task_events_task ON task_events(task_id, id);

CREATE TABLE approvals(
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE, action TEXT NOT NULL, title TEXT NOT NULL,
  details TEXT NOT NULL, risk TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, decided_at INTEGER);

CREATE TABLE memories(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  category TEXT NOT NULL, content TEXT NOT NULL, source TEXT NOT NULL, source_ref TEXT,
  files TEXT NOT NULL DEFAULT '[]', importance INTEGER NOT NULL DEFAULT 2, pinned INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX memories_project ON memories(project_id, status);
CREATE VIRTUAL TABLE memories_fts USING fts5(body, ${fts});

CREATE TABLE checkpoints(
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id TEXT, name TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX checkpoints_project ON checkpoints(project_id, created_at DESC);
CREATE TABLE checkpoint_files(
  id INTEGER PRIMARY KEY AUTOINCREMENT, checkpoint_id TEXT NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
  path TEXT NOT NULL, action TEXT NOT NULL, status TEXT NOT NULL,
  before_hash TEXT, after_hash TEXT, added INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0,
  UNIQUE(checkpoint_id, path));
CREATE INDEX checkpoint_files_path ON checkpoint_files(path);

CREATE TABLE quota_snapshots(
  id INTEGER PRIMARY KEY AUTOINCREMENT, provider TEXT NOT NULL, quota_group TEXT NOT NULL, label TEXT NOT NULL,
  quota_window TEXT NOT NULL, left_percent REAL NOT NULL, reset_at INTEGER, taken_at INTEGER NOT NULL);
CREATE INDEX quota_snapshots_provider ON quota_snapshots(provider, taken_at DESC);

CREATE TABLE obsidian_sync(
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, page TEXT NOT NULL, content TEXT NOT NULL, content_hash TEXT NOT NULL,
  status TEXT NOT NULL, error TEXT, created_at INTEGER NOT NULL, written_at INTEGER,
  UNIQUE(project_id, content_hash));
`
}, {
  version: 2,
  sql: `
ALTER TABLE task_steps ADD COLUMN effort TEXT;
UPDATE settings SET key=replace(key, '.economy', '.medium') WHERE key LIKE 'providers.%.economy';
`
}, {
  // Boş sağlayıcı otomatik seçimdir. Kullanıcının değiştirmediği hazır uzmanlar sabit asistandan çıkar.
  version: 3,
  sql: `
UPDATE agents SET provider='', fallback_provider=NULL
WHERE model IS NULL AND fallback_model IS NULL AND (builtin_key, provider, fallback_provider) IN (VALUES
  ('chat','claude','antigravity'), ('manager','claude','codex'), ('architect','claude','codex'), ('backend','codex','claude'),
  ('frontend','codex','claude'), ('design','antigravity','claude'), ('test','antigravity','codex'), ('review','claude','codex'),
  ('docs','antigravity','claude'), ('performance','claude','codex'), ('security','claude','codex'));
`
}]
