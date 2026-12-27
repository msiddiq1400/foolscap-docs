import type { DatabaseSync } from 'node:sqlite';
import type { JSONContent } from '@tiptap/core';
import type { HistoryEntry } from '../shared/types.ts';
import { HttpError } from './errors.ts';

/** Saves by one person this close together become one entry, so autosave does not flood the list. */
const GROUP_MS = 2 * 60 * 1000;
const KEEP_ENTRIES = 100;

/** The newest entry always holds the current text. Access is checked by DocumentStore. */
export class History {
  private readonly db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
  }

  record(documentId: string, userId: string, content: string, options: { separate?: boolean } = {}): void {
    const now = new Date();
    const last = this.db
      .prepare('SELECT id, user_id, started_at FROM history WHERE document_id = ? ORDER BY id DESC LIMIT 1')
      .get(documentId) as { id: number; user_id: string; started_at: string } | undefined;

    const sameSitting = last?.user_id === userId && now.getTime() - Date.parse(last.started_at) < GROUP_MS;
    if (last && sameSitting && !options.separate) {
      this.db
        .prepare('UPDATE history SET content = ?, saved_at = ? WHERE id = ?')
        .run(content, now.toISOString(), last.id);
      return;
    }
    this.db
      .prepare('INSERT INTO history (document_id, user_id, content, started_at, saved_at) VALUES (?, ?, ?, ?, ?)')
      .run(documentId, userId, content, now.toISOString(), now.toISOString());
    this.db
      .prepare(
        `DELETE FROM history WHERE document_id = :id AND id NOT IN
           (SELECT id FROM history WHERE document_id = :id ORDER BY id DESC LIMIT :keep)`,
      )
      .run({ id: documentId, keep: KEEP_ENTRIES });
  }

  list(documentId: string): HistoryEntry[] {
    const rows = this.db
      .prepare(
        `SELECT h.id, h.saved_at, u.id AS user_id, u.name, u.email FROM history h JOIN users u ON u.id = h.user_id
         WHERE h.document_id = ? ORDER BY h.id DESC`,
      )
      .all(documentId) as { id: number; saved_at: string; user_id: string; name: string; email: string }[];
    return rows.map((row) => ({
      id: row.id,
      savedAt: row.saved_at,
      user: { id: row.user_id, name: row.name, email: row.email },
    }));
  }

  content(documentId: string, entryId: number): JSONContent {
    const row = this.db
      .prepare('SELECT content FROM history WHERE id = ? AND document_id = ?')
      .get(entryId, documentId) as { content: string } | undefined;
    if (!row) throw new HttpError(404, 'That version is no longer available.');
    return JSON.parse(row.content) as JSONContent;
  }
}
