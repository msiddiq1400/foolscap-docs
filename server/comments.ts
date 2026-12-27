import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Anchor, Comment } from '../shared/types.ts';
import type { DocumentStore } from './documents.ts';
import { HttpError } from './errors.ts';

interface Row {
  id: string;
  parent_id: string | null;
  user_id: string;
  name: string;
  email: string;
  body: string;
  anchor: string | null;
  resolved: number;
  created_at: string;
}

export interface NewComment {
  body: string;
  parentId: string | null;
  anchor: Anchor | null;
}

export class CommentStore {
  private readonly db: DatabaseSync;
  private readonly documents: DocumentStore;
  constructor(db: DatabaseSync, documents: DocumentStore) {
    this.db = db;
    this.documents = documents;
  }

  list(userId: string, documentId: string): Comment[] {
    this.documents.require(userId, documentId, 'viewer');
    const rows = this.db
      .prepare(
        `SELECT c.*, u.name, u.email FROM comments c JOIN users u ON u.id = c.user_id
         WHERE c.document_id = ? ORDER BY c.created_at, c.rowid`,
      )
      .all(documentId) as unknown as Row[];
    return rows.map((row) => ({
      id: row.id,
      parentId: row.parent_id,
      author: { id: row.user_id, name: row.name, email: row.email },
      body: row.body,
      anchor: row.anchor === null ? null : (JSON.parse(row.anchor) as Anchor),
      resolved: row.resolved === 1,
      createdAt: row.created_at,
    }));
  }

  add(userId: string, documentId: string, comment: NewComment): void {
    this.documents.require(userId, documentId, 'commenter');
    if (comment.parentId && this.find(documentId, comment.parentId).parent_id) {
      throw new HttpError(400, 'Reply to the first comment in the thread.');
    }
    this.db
      .prepare(
        `INSERT INTO comments (id, document_id, parent_id, user_id, body, anchor, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(), documentId, comment.parentId, userId, comment.body,
        comment.anchor && JSON.stringify(comment.anchor), new Date().toISOString(),
      );
  }

  setResolved(userId: string, documentId: string, commentId: string, resolved: boolean): void {
    this.documents.require(userId, documentId, 'commenter');
    this.find(documentId, commentId);
    this.db.prepare('UPDATE comments SET resolved = ? WHERE id = ?').run(resolved ? 1 : 0, commentId);
  }

  /** People can delete their own comments. The owner can delete any. */
  delete(userId: string, documentId: string, commentId: string): void {
    const role = this.documents.require(userId, documentId, 'commenter');
    if (role !== 'owner' && this.find(documentId, commentId).user_id !== userId) {
      throw new HttpError(403, 'You can only delete your own comments.');
    }
    this.db.prepare('DELETE FROM comments WHERE id = ? AND document_id = ?').run(commentId, documentId);
  }

  private find(documentId: string, commentId: string) {
    const row = this.db
      .prepare('SELECT user_id, parent_id FROM comments WHERE id = ? AND document_id = ?')
      .get(commentId, documentId) as { user_id: string; parent_id: string | null } | undefined;
    if (!row) throw new HttpError(404, 'That comment no longer exists.');
    return row;
  }
}
