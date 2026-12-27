import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import compression from 'compression';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import {
  ANCHOR_CONTEXT_LENGTH, MAX_COMMENT_LENGTH, MAX_QUOTE_LENGTH, MAX_TITLE_LENGTH, MAX_UPLOAD_MB,
} from '../shared/extensions.ts';
import type { Anchor, ImportResult, SyncResult, User } from '../shared/types.ts';
import { CommentStore, type NewComment } from './comments.ts';
import { emptyContent, parseContent } from './content.ts';
import { DocumentStore } from './documents.ts';
import { HttpError } from './errors.ts';
import { importFile } from './importer.ts';
import { PresenceTracker } from './presence.ts';
import { createSessions } from './session.ts';

interface Options {
  db: DatabaseSync;
  sessionSecret: string;
  secureCookies?: boolean;
  /** Folder with the built web app. Left out in tests and in development. */
  webRoot?: string;
}

function parseTitle(value: unknown): string {
  const title = typeof value === 'string' ? value.trim() : '';
  if (!title) throw new HttpError(400, 'A document needs a title.');
  if (title.length > MAX_TITLE_LENGTH) {
    throw new HttpError(400, `Titles can be at most ${MAX_TITLE_LENGTH} characters.`);
  }
  return title;
}

function parseAnchor(input: unknown): Anchor | null {
  if (input === undefined || input === null) return null;
  const { quote, before, position } = input as Record<string, unknown>;
  if (typeof quote !== 'string' || !quote || typeof before !== 'string' || !Number.isSafeInteger(position)) {
    throw new HttpError(400, 'The commented text is not valid.');
  }
  return {
    quote: quote.slice(0, MAX_QUOTE_LENGTH),
    before: before.slice(-ANCHOR_CONTEXT_LENGTH),
    position: position as number,
  };
}

function parseComment(input: Record<string, unknown> = {}): NewComment {
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (!body) throw new HttpError(400, 'Write a comment first.');
  if (body.length > MAX_COMMENT_LENGTH) {
    throw new HttpError(400, `Comments can be at most ${MAX_COMMENT_LENGTH} characters.`);
  }
  const parentId = typeof input.parentId === 'string' ? input.parentId : null;
  return { body, parentId, anchor: parentId ? null : parseAnchor(input.anchor) };
}

export function createApp({ db, sessionSecret, secureCookies = false, webRoot }: Options) {
  const app = express();
  const documents = new DocumentStore(db);
  const comments = new CommentStore(db, documents);
  const presence = new PresenceTracker();
  const sessions = createSessions(sessionSecret, secureCookies);
  const findUser = (id: string) =>
    db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(id) as User | undefined;
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
    defParamCharset: 'utf8',
  });

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });
  app.use(compression());
  app.use(express.json({ limit: '2mb' }));

  const api = express.Router();
  app.use('/api', api);

  api.get('/health', (_req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ ok: true });
  });
  api.get('/users', (_req, res) => {
    res.json(db.prepare('SELECT id, name, email FROM users ORDER BY name').all());
  });
  api.post('/session', (req, res) => {
    const user = findUser(String(req.body?.userId ?? ''));
    if (!user) throw new HttpError(400, 'Unknown account.');
    sessions.start(res, user.id);
    res.json(user);
  });
  api.delete('/session', (_req, res) => {
    sessions.end(res);
    res.status(204).end();
  });

  // Everything below needs a signed-in user.
  api.use((req, res, next) => {
    const userId = sessions.read(req);
    const user = userId ? findUser(userId) : undefined;
    if (!user) throw new HttpError(401, 'Please sign in.');
    res.locals.user = user;
    next();
  });
  const me = (res: Response) => (res.locals.user as User).id;

  api.get('/session', (_req, res) => {
    res.json(res.locals.user);
  });

  api.get('/documents', (_req, res) => {
    res.json(documents.list(me(res)));
  });
  api.post('/documents', (req, res) => {
    const title = req.body?.title === undefined ? 'Untitled document' : parseTitle(req.body.title);
    const content = req.body?.content === undefined ? emptyContent : parseContent(req.body.content);
    res.status(201).json(documents.create(me(res), title, content));
  });
  api.post('/documents/import', upload.single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a file to import.');
    const { title, content, notes } = await importFile(req.file.originalname, req.file.buffer);
    const result: ImportResult = { document: documents.create(me(res), title, content), notes };
    res.status(201).json(result);
  });

  api.get('/documents/:id', (req, res) => {
    res.json(documents.get(me(res), req.params.id));
  });
  api.put('/documents/:id/title', (req, res) => {
    res.json(documents.rename(me(res), req.params.id, parseTitle(req.body?.title)));
  });
  api.put('/documents/:id/content', (req, res) => {
    const version: unknown = req.body?.version;
    if (!Number.isInteger(version)) throw new HttpError(400, 'A version number is required.');
    const content = parseContent(req.body.content);
    res.json({ version: documents.saveContent(me(res), req.params.id, content, version as number).version });
  });
  api.delete('/documents/:id', (req, res) => {
    documents.delete(me(res), req.params.id);
    res.status(204).end();
  });

  // One small request keeps an open document current: text, title, access, people and comments.
  api.post('/documents/:id/sync', (req, res) => {
    const { content, ...document } = documents.get(me(res), req.params.id);
    const result: SyncResult = {
      title: document.title,
      role: document.role,
      sharedWithCount: document.sharedWithCount,
      version: document.version,
      ...(req.body?.version !== document.version && { content }),
      people: presence.checkIn(document.id, res.locals.user as User, req.body?.typing === true),
      comments: comments.list(me(res), document.id),
    };
    res.json(result);
  });
  api.delete('/documents/:id/presence', (req, res) => {
    presence.leave(req.params.id, me(res));
    res.status(204).end();
  });

  api.get('/documents/:id/history', (req, res) => {
    res.json(documents.listHistory(me(res), req.params.id));
  });
  api.get('/documents/:id/history/:entryId', (req, res) => {
    res.json(documents.getHistoryContent(me(res), req.params.id, Number(req.params.entryId) || 0));
  });
  api.post('/documents/:id/history/:entryId/restore', (req, res) => {
    res.json(documents.restore(me(res), req.params.id, Number(req.params.entryId) || 0));
  });

  api.post('/documents/:id/comments', (req, res) => {
    comments.add(me(res), req.params.id, parseComment(req.body));
    res.status(201).json(comments.list(me(res), req.params.id));
  });
  api.put('/documents/:id/comments/:commentId/resolved', (req, res) => {
    comments.setResolved(me(res), req.params.id, req.params.commentId, req.body?.resolved === true);
    res.json(comments.list(me(res), req.params.id));
  });
  api.delete('/documents/:id/comments/:commentId', (req, res) => {
    comments.delete(me(res), req.params.id, req.params.commentId);
    res.json(comments.list(me(res), req.params.id));
  });

  api.get('/documents/:id/shares', (req, res) => {
    res.json(documents.listShares(me(res), req.params.id));
  });
  api.put('/documents/:id/shares/:userId', (req, res) => {
    const role: unknown = req.body?.role;
    if (role !== 'viewer' && role !== 'commenter' && role !== 'editor') {
      throw new HttpError(400, 'Choose viewer, commenter or editor.');
    }
    documents.setShare(me(res), req.params.id, req.params.userId, role);
    res.json(documents.listShares(me(res), req.params.id));
  });
  api.delete('/documents/:id/shares/:userId', (req, res) => {
    documents.removeShare(me(res), req.params.id, req.params.userId);
    res.json(documents.listShares(me(res), req.params.id));
  });

  api.use(() => {
    throw new HttpError(404, 'Not found.');
  });

  if (webRoot) {
    // Built files have a hash in their name, so they can be cached for good.
    app.use('/assets', express.static(path.join(webRoot, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(webRoot));
    app.get('/{*path}', (_req, res) => res.sendFile(path.join(webRoot, 'index.html')));
  }

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message });
    } else if ((error as { status?: number }).status === 404) {
      res.status(404).json({ error: 'Not found.' });
    } else if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      res
        .status(tooLarge ? 413 : 400)
        .json({ error: tooLarge ? `Files can be at most ${MAX_UPLOAD_MB} MB.` : 'The upload was not valid.' });
    } else if ((error as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'This document is too large to save (2 MB limit).' });
    } else if ((error as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'The request was not valid JSON.' });
    } else {
      console.error(error);
      res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
    }
  });

  return app;
}
