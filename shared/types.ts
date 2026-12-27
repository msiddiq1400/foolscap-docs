import type { JSONContent } from '@tiptap/core';

export type Role = 'owner' | 'editor' | 'commenter' | 'viewer';
export type ShareRole = Exclude<Role, 'owner'>;

export interface User {
  id: string;
  name: string;
  email: string;
}

export interface DocumentSummary {
  id: string;
  title: string;
  owner: User;
  role: Role;
  updatedAt: string;
  sharedWithCount: number;
}

export interface DocumentDetail extends DocumentSummary {
  content: JSONContent;
  /** Goes up by one on every content save. Used to detect conflicting edits. */
  version: number;
}

export interface Share {
  user: User;
  role: ShareRole;
}

export interface HistoryEntry {
  id: number;
  user: User;
  savedAt: string;
}

/** Enough to find commented text again after the document has changed. */
export interface Anchor {
  quote: string;
  /** The text just before the quote, to tell repeated words apart. */
  before: string;
  /** Where the quote started when the comment was written. */
  position: number;
}

export interface Comment {
  id: string;
  /** Set on replies. Threads are one level deep. */
  parentId: string | null;
  author: User;
  body: string;
  /** The text it was written about. Null for a comment on the whole document. */
  anchor: Anchor | null;
  resolved: boolean;
  createdAt: string;
}

export interface Presence {
  user: User;
  typing: boolean;
}

/** What an open document asks for every couple of seconds. */
export interface SyncResult {
  title: string;
  role: Role;
  sharedWithCount: number;
  version: number;
  /** Only sent when the caller's version is out of date. */
  content?: JSONContent;
  people: Presence[];
  comments: Comment[];
}

export interface ImportResult {
  document: DocumentDetail;
  /** Things in the file we could not bring over, in plain words. */
  notes: string[];
}
