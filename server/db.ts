import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Each entry runs once, in order. Add new ones at the end; never edit an old one. */
const MIGRATIONS = [
  `
  CREATE TABLE IF NOT EXISTS users (
    id    TEXT PRIMARY KEY,
    name  TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS documents (
    id         TEXT PRIMARY KEY,
    owner_id   TEXT NOT NULL REFERENCES users(id),
    title      TEXT NOT NULL,
    content    TEXT NOT NULL,
    version    INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS documents_owner ON documents(owner_id);
  CREATE TABLE IF NOT EXISTS shares (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id),
    role        TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
    PRIMARY KEY (document_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS shares_user ON shares(user_id);
  `,
  // Adds the commenter role (SQLite cannot change a CHECK in place), history and comments.
  `
  CREATE TABLE shares_new (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id),
    role        TEXT NOT NULL CHECK (role IN ('viewer', 'commenter', 'editor')),
    PRIMARY KEY (document_id, user_id)
  );
  INSERT INTO shares_new SELECT document_id, user_id, role FROM shares;
  DROP TABLE shares;
  ALTER TABLE shares_new RENAME TO shares;
  CREATE INDEX shares_user ON shares(user_id);

  CREATE TABLE history (
    id          INTEGER PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id),
    content     TEXT NOT NULL,
    started_at  TEXT NOT NULL,
    saved_at    TEXT NOT NULL
  );
  CREATE INDEX history_document ON history(document_id, id);
  INSERT INTO history (document_id, user_id, content, started_at, saved_at)
    SELECT id, owner_id, content, updated_at, updated_at FROM documents;

  CREATE TABLE comments (
    id          TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    parent_id   TEXT REFERENCES comments(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id),
    body        TEXT NOT NULL,
    anchor      TEXT,
    resolved    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX comments_document ON comments(document_id);
  CREATE INDEX comments_parent ON comments(parent_id);
  `,
];

export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openDatabase(file: string): DatabaseSync {
  if (file !== ':memory:') mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  const { user_version: done } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  MIGRATIONS.slice(done).forEach((sql, index) => {
    transaction(db, () => db.exec(`${sql}; PRAGMA user_version = ${done + index + 1};`));
  });
  return db;
}
