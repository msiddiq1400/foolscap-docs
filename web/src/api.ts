import type { JSONContent } from '@tiptap/core';
import type {
  Anchor, Comment, DocumentDetail, DocumentSummary, HistoryEntry, ImportResult, Share, ShareRole, SyncResult, User,
} from '../../shared/types.ts';

export class ApiError extends Error {
  /** HTTP status, or 0 when the server could not be reached. */
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`/api${url}`, {
      method,
      headers: body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your connection.');
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, data?.error ?? 'Something went wrong. Please try again.');
  }
  return data as T;
}

const doc = (id: string) => `/documents/${encodeURIComponent(id)}`;

export const api = {
  users: () => request<User[]>('GET', '/users'),
  session: () => request<User>('GET', '/session'),
  signIn: (userId: string) => request<User>('POST', '/session', { userId }),
  signOut: () => request<void>('DELETE', '/session'),
  list: () => request<DocumentSummary[]>('GET', '/documents'),
  get: (id: string) => request<DocumentDetail>('GET', doc(id)),
  create: (input: { title?: string; content?: JSONContent } = {}) =>
    request<DocumentDetail>('POST', '/documents', input),
  importFile: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<ImportResult>('POST', '/documents/import', form);
  },
  rename: (id: string, title: string) => request<DocumentDetail>('PUT', `${doc(id)}/title`, { title }),
  saveContent: (id: string, content: JSONContent, version: number) =>
    request<{ version: number }>('PUT', `${doc(id)}/content`, { content, version }),
  sync: (id: string, version: number, typing: boolean) =>
    request<SyncResult>('POST', `${doc(id)}/sync`, { version, typing }),
  leave: (id: string) => request<void>('DELETE', `${doc(id)}/presence`),
  history: (id: string) => request<HistoryEntry[]>('GET', `${doc(id)}/history`),
  historyContent: (id: string, entryId: number) => request<JSONContent>('GET', `${doc(id)}/history/${entryId}`),
  restore: (id: string, entryId: number) => request<DocumentDetail>('POST', `${doc(id)}/history/${entryId}/restore`),
  comment: (id: string, input: { body: string; anchor?: Anchor; parentId?: string }) =>
    request<Comment[]>('POST', `${doc(id)}/comments`, input),
  resolveComment: (id: string, commentId: string, resolved: boolean) =>
    request<Comment[]>('PUT', `${doc(id)}/comments/${commentId}/resolved`, { resolved }),
  deleteComment: (id: string, commentId: string) =>
    request<Comment[]>('DELETE', `${doc(id)}/comments/${commentId}`),
  remove: (id: string) => request<void>('DELETE', doc(id)),
  shares: (id: string) => request<Share[]>('GET', `${doc(id)}/shares`),
  share: (id: string, userId: string, role: ShareRole) =>
    request<Share[]>('PUT', `${doc(id)}/shares/${userId}`, { role }),
  unshare: (id: string, userId: string) => request<Share[]>('DELETE', `${doc(id)}/shares/${userId}`),
};

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Please try again.';
