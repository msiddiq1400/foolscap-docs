import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getSchema, type JSONContent } from '@tiptap/core';
import { Node } from '@tiptap/pm/model';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.ts';
import { openDatabase } from '../server/db.ts';
import { importFile } from '../server/importer.ts';
import { PresenceTracker } from '../server/presence.ts';
import { demoUsers } from '../server/seed.ts';
import { documentExtensions } from '../shared/extensions.ts';
import { toMarkdown } from '../shared/markdown.ts';
import { createAnchor, locateAnchor } from '../web/src/commentAnchors.ts';

let app: ReturnType<typeof createApp>;

beforeEach(() => {
  const db = openDatabase(':memory:');
  for (const user of demoUsers) {
    db.prepare('INSERT INTO users (id, name, email) VALUES (?, ?, ?)').run(user.id, user.name, user.email);
  }
  app = createApp({ db, sessionSecret: 'test' });
});
afterEach(() => void vi.useRealTimers());

async function signIn(userId: string) {
  const agent = request.agent(app);
  await agent.post('/api/session').send({ userId }).expect(200);
  return agent;
}

const paragraphs = (...texts: string[]): JSONContent => ({
  type: 'doc',
  content: texts.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});

/** Maya's document, shared with Omar in the given role. */
async function shared(role: string) {
  const [maya, omar, priya] = await Promise.all([signIn('maya'), signIn('omar'), signIn('priya')]);
  const { body } = await maya.post('/api/documents').send({ content: paragraphs('original') });
  const url = `/api/documents/${body.id}`;
  await maya.put(`${url}/shares/omar`).send({ role }).expect(200);
  return { maya, omar, priya, url };
}

describe('history', () => {
  it('groups quick edits, separates people, and restores without losing the current text', async () => {
    const { maya, omar, url } = await shared('editor');
    const save = (who: typeof maya, text: string, version: number) =>
      who.put(`${url}/content`).send({ content: paragraphs(text), version }).expect(200);
    await save(omar, 'omar 1', 1);
    await save(omar, 'omar 2', 2);
    await save(maya, 'maya', 3);

    const { body: entries } = await maya.get(`${url}/history`).expect(200);
    expect(entries.map((entry: { user: { id: string } }) => entry.user.id)).toEqual(['maya', 'omar', 'maya']);
    expect((await maya.get(`${url}/history/${entries[1].id}`)).body).toEqual(paragraphs('omar 2'));

    await omar.post(`${url}/history/${entries[2].id}/restore`).expect(200);
    const { body: restored } = await maya.get(url);
    expect(restored).toMatchObject({ content: paragraphs('original'), version: 5 });
    const { body: after } = await maya.get(`${url}/history`);
    expect(after).toHaveLength(4);
    expect((await maya.get(`${url}/history/${after[1].id}`)).body).toEqual(paragraphs('maya'));
  });

  it('starts a new entry after two minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T10:00:00Z') });
    const maya = await signIn('maya');
    const { body: doc } = await maya.post('/api/documents').send({ content: paragraphs('a') });
    vi.setSystemTime(new Date('2026-01-01T10:03:00Z'));
    await maya.put(`/api/documents/${doc.id}/content`).send({ content: paragraphs('b'), version: 1 }).expect(200);
    expect((await maya.get(`/api/documents/${doc.id}/history`)).body).toHaveLength(2);
  });

  it('is hidden from people who cannot edit, and never crosses documents', async () => {
    const { maya, omar, priya, url } = await shared('commenter');
    const { body: entries } = await maya.get(`${url}/history`);
    await omar.get(`${url}/history`).expect(403);
    await omar.get(`${url}/history/${entries[0].id}`).expect(403);
    await omar.post(`${url}/history/${entries[0].id}/restore`).expect(403);
    await priya.get(`${url}/history`).expect(404);
    const { body: own } = await priya.post('/api/documents').send({});
    await priya.get(`/api/documents/${own.id}/history/${entries[0].id}`).expect(404);
  });
});

describe('comments', () => {
  it('lets a commenter discuss but not edit', async () => {
    const { maya, omar, url } = await shared('commenter');
    await omar.put(`${url}/content`).send({ content: paragraphs('x'), version: 1 }).expect(403);
    const { body: added } = await omar
      .post(`${url}/comments`)
      .send({ body: ' Why? ', anchor: { quote: 'original', before: '', position: 1 } })
      .expect(201);
    expect(added).toMatchObject([{ body: 'Why?', anchor: { quote: 'original' }, author: { id: 'omar' }, resolved: false }]);

    const id = added[0].id;
    const { body: replied } = await maya.post(`${url}/comments`).send({ body: 'Because', parentId: id }).expect(201);
    expect(replied[1]).toMatchObject({ parentId: id, body: 'Because' });
    await maya.post(`${url}/comments`).send({ body: 'nested', parentId: replied[1].id }).expect(400);

    await omar.put(`${url}/comments/${id}/resolved`).send({ resolved: true }).expect(200);
    await omar.delete(`${url}/comments/${replied[1].id}`).expect(403);
    expect((await maya.delete(`${url}/comments/${id}`).expect(200)).body).toEqual([]);
  });

  it('is read only for viewers, and invisible to everyone else', async () => {
    const { maya, omar, priya, url } = await shared('viewer');
    const { body } = await maya.post(`${url}/comments`).send({ body: 'note' });
    await omar.post(`${url}/comments`).send({ body: 'hi' }).expect(403);
    await omar.put(`${url}/comments/${body[0].id}/resolved`).send({ resolved: true }).expect(403);
    expect((await omar.post(`${url}/sync`).send({ version: 1 })).body.comments).toHaveLength(1);
    await priya.post(`${url}/sync`).send({ version: 1 }).expect(404);
    await maya.post(`${url}/comments`).send({ body: '  ' }).expect(400);
    await maya.post(`${url}/comments`).send({ body: 'x', anchor: { quote: 5 } }).expect(400);
  });

  it('finds commented text again after edits, even when the words repeat', () => {
    const schema = getSchema(documentExtensions);
    const before = Node.fromJSON(schema, paragraphs('red apple', 'green apple'));
    const from = before.content.size - 6;
    const anchor = createAnchor(before, from, from + 6)!;
    expect(anchor.quote).toBe('apple');

    const after = Node.fromJSON(schema, paragraphs('red apple', 'intro', 'bright green apple'));
    const range = locateAnchor(after, anchor)!;
    expect(after.textBetween(range.from, range.to)).toBe('apple');
    expect(range.from).toBeGreaterThan(20);
    expect(locateAnchor(Node.fromJSON(schema, paragraphs('pear')), anchor)).toBeNull();
  });
});

describe('sync and presence', () => {
  it('sends text only when out of date, and shows who is here', async () => {
    const { maya, omar, url } = await shared('editor');
    await omar.post(`${url}/sync`).send({ version: 1, typing: true }).expect(200);
    const { body } = await maya.post(`${url}/sync`).send({ version: 1 }).expect(200);
    expect(body.people).toMatchObject([{ user: { id: 'omar' }, typing: true }]);
    expect(body.content).toBeUndefined();
    expect((await maya.post(`${url}/sync`).send({ version: 0 })).body.content).toEqual(paragraphs('original'));
    await omar.delete(`${url}/presence`).expect(204);
    expect((await maya.post(`${url}/sync`).send({ version: 1 })).body.people).toEqual([]);
  });

  it('forgets people who stop checking in', () => {
    const presence = new PresenceTracker();
    presence.checkIn('d', demoUsers[0]!, false, 0);
    expect(presence.checkIn('d', demoUsers[1]!, false, 5000)).toHaveLength(1);
    expect(presence.checkIn('d', demoUsers[1]!, false, 8000)).toHaveLength(0);
  });
});

it('exports Markdown that imports back to the same document', async () => {
  const text = (value: string, ...marks: string[]) => ({
    type: 'text', text: value, ...(marks.length && { marks: marks.map((type) => ({ type })) }),
  });
  const list = (type: string, ...items: string[]) => ({
    type, content: items.map((item) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [text(item)] }] })),
  });
  const content = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [text('Plan')] },
      { type: 'paragraph', content: [text('bold', 'bold'), text(' '), text('it', 'italic'), text(' '), text('un', 'underline'), text(' 2*3*4')] },
      list('bulletList', 'a', 'b'),
      list('orderedList', 'one', 'two'),
      { type: 'blockquote', content: [{ type: 'paragraph', content: [text('said')] }] },
    ],
  };
  const markdown = toMarkdown(content);
  expect(markdown).toContain('## Plan');
  expect(markdown).toContain('**bold** *it* <u>un</u>');
  const imported = await importFile('plan.md', Buffer.from(markdown));
  expect(toMarkdown(imported.content)).toBe(markdown);
});

it('upgrades a database made by the first release without losing anything', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'foolscap-'));
  const file = path.join(folder, 'old.db');
  const old = new DatabaseSync(file);
  old.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE);
    CREATE TABLE documents (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
      content TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
    CREATE TABLE shares (document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
      PRIMARY KEY (document_id, user_id));
    CREATE INDEX shares_user ON shares(user_id);
    INSERT INTO users VALUES ('a', 'A', 'a@x'), ('b', 'B', 'b@x');
    INSERT INTO documents VALUES ('d', 'a', 'Kept', '{"type":"doc"}', 7, '2026-01-01');
    INSERT INTO shares VALUES ('d', 'b', 'viewer');
  `);
  old.close();

  openDatabase(file).close();
  const db = openDatabase(file);
  expect(db.prepare('SELECT title, version FROM documents').get()).toMatchObject({ title: 'Kept', version: 7 });
  expect(db.prepare('SELECT role FROM shares').all()).toMatchObject([{ role: 'viewer' }]);
  expect(db.prepare('SELECT content FROM history').all()).toMatchObject([{ content: '{"type":"doc"}' }]);
  db.prepare("UPDATE shares SET role = 'commenter'").run();
  db.close();
  rmSync(folder, { recursive: true });
});
