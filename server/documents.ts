import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { JSONContent } from '@tiptap/core';
import type {
  DocumentDetail, DocumentSummary, HistoryEntry, Role, Share, ShareRole, User,
} from '../shared/types.ts';
import { transaction } from './db.ts';
import { HttpError } from './errors.ts';
import { History } from './history.ts';

const RANK: Record<Role, number> = { viewer: 0, commenter: 1, editor: 2, owner: 3 };
const REFUSAL: Record<Role, string> = {
  viewer: 'You cannot open this document.',
  commenter: 'You can view this document but not comment on it.',
  editor: 'You do not have permission to edit this document.',
  owner: 'Only the owner can do that.',
};

interface Row {
  id: string;
  title: string;
  content: string;
  version: number;
  updated_at: string;
  owner_id: string;
  owner_name: string;
  owner_email: string;
  role: Role;
  share_count: number;
}

// Every read goes through this query, so a document the user has no access to
// never leaves the database.
const VISIBLE_DOCUMENTS = `
  SELECT d.id, d.title, d.content, d.version, d.updated_at,
         o.id AS owner_id, o.name AS owner_name, o.email AS owner_email,
         CASE WHEN d.owner_id = :user THEN 'owner' ELSE s.role END AS role,
         (SELECT COUNT(*) FROM shares WHERE document_id = d.id) AS share_count
  FROM documents d
  JOIN users o ON o.id = d.owner_id
  LEFT JOIN shares s ON s.document_id = d.id AND s.user_id = :user
  WHERE (d.owner_id = :user OR s.user_id IS NOT NULL)
`;

const toSummary = (row: Row): DocumentSummary => ({
  id: row.id,
  title: row.title,
  owner: { id: row.owner_id, name: row.owner_name, email: row.owner_email },
  role: row.role,
  updatedAt: row.updated_at,
  sharedWithCount: row.share_count,
});

/** Documents and who may do what with them. All access rules live here. */
export class DocumentStore {
  private readonly db: DatabaseSync;
  private readonly history: History;
  constructor(db: DatabaseSync) {
    this.db = db;
    this.history = new History(db);
  }

  /** Every permission check in the app is a call to this. Returns the user's actual role. */
  require(userId: string, id: string, needed: Role): Role {
    const { role } = this.get(userId, id);
    if (RANK[role] < RANK[needed]) throw new HttpError(403, REFUSAL[needed]);
    return role;
  }

  list(userId: string): DocumentSummary[] {
    const rows = this.db.prepare(`${VISIBLE_DOCUMENTS} ORDER BY d.updated_at DESC`).all({ user: userId });
    return (rows as unknown as Row[]).map(toSummary);
  }

  get(userId: string, id: string): DocumentDetail {
    const row = this.db.prepare(`${VISIBLE_DOCUMENTS} AND d.id = :id`).get({ user: userId, id }) as unknown as
      | Row
      | undefined;
    // 404, not 403: do not reveal that a private document exists.
    if (!row) throw new HttpError(404, 'This document does not exist, or you do not have access to it.');
    return { ...toSummary(row), content: JSON.parse(row.content) as JSONContent, version: row.version };
  }

  create(userId: string, title: string, content: JSONContent): DocumentDetail {
    const id = randomUUID();
    const json = JSON.stringify(content);
    transaction(this.db, () => {
      this.db
        .prepare('INSERT INTO documents (id, owner_id, title, content, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, userId, title, json, new Date().toISOString());
      this.history.record(id, userId, json);
    });
    return this.get(userId, id);
  }

  rename(userId: string, id: string, title: string): DocumentDetail {
    this.require(userId, id, 'editor');
    this.db
      .prepare('UPDATE documents SET title = ?, updated_at = ? WHERE id = ?')
      .run(title, new Date().toISOString(), id);
    return this.get(userId, id);
  }

  /** Saves only if nobody else saved since `baseVersion` was loaded. */
  saveContent(userId: string, id: string, content: JSONContent, baseVersion: number): DocumentDetail {
    this.require(userId, id, 'editor');
    this.write(userId, id, content, baseVersion);
    return this.get(userId, id);
  }

  listHistory(userId: string, id: string): HistoryEntry[] {
    // Editors only: older versions can hold text that was removed on purpose.
    this.require(userId, id, 'editor');
    return this.history.list(id);
  }

  getHistoryContent(userId: string, id: string, entryId: number): JSONContent {
    this.require(userId, id, 'editor');
    return this.history.content(id, entryId);
  }

  /** Brings back an old version as a new one. The text it replaces stays in the history. */
  restore(userId: string, id: string, entryId: number): DocumentDetail {
    const content = this.getHistoryContent(userId, id, entryId);
    this.write(userId, id, content, this.get(userId, id).version, { separate: true });
    return this.get(userId, id);
  }

  delete(userId: string, id: string): void {
    this.require(userId, id, 'owner');
    this.db.prepare('DELETE FROM documents WHERE id = ?').run(id);
  }

  listShares(userId: string, id: string): Share[] {
    this.get(userId, id);
    const rows = this.db
      .prepare(
        `SELECT u.id, u.name, u.email, s.role FROM shares s JOIN users u ON u.id = s.user_id
         WHERE s.document_id = ? ORDER BY u.name`,
      )
      .all(id) as unknown as (User & { role: ShareRole })[];
    return rows.map(({ role, ...user }) => ({ user: { ...user }, role }));
  }

  setShare(userId: string, id: string, targetId: string, role: ShareRole): void {
    this.require(userId, id, 'owner');
    if (targetId === userId) throw new HttpError(400, 'You already own this document.');
    if (!this.db.prepare('SELECT 1 FROM users WHERE id = ?').get(targetId)) {
      throw new HttpError(404, 'That person does not have an account.');
    }
    this.db
      .prepare(
        `INSERT INTO shares (document_id, user_id, role) VALUES (?, ?, ?)
         ON CONFLICT (document_id, user_id) DO UPDATE SET role = excluded.role`,
      )
      .run(id, targetId, role);
  }

  removeShare(userId: string, id: string, targetId: string): void {
    this.require(userId, id, 'owner');
    this.db.prepare('DELETE FROM shares WHERE document_id = ? AND user_id = ?').run(id, targetId);
  }

  private write(
    userId: string,
    id: string,
    content: JSONContent,
    baseVersion: number,
    options?: { separate?: boolean },
  ): void {
    const json = JSON.stringify(content);
    transaction(this.db, () => {
      const result = this.db
        .prepare('UPDATE documents SET content = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?')
        .run(json, new Date().toISOString(), id, baseVersion);
      if (result.changes === 0) throw new HttpError(409, 'Someone else saved a newer version of this document.');
      this.history.record(id, userId, json, options);
    });
  }
}
