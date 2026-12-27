import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.ts';
import { openDatabase } from '../server/db.ts';
import { demoUsers } from '../server/seed.ts';

let app: ReturnType<typeof createApp>;

beforeEach(() => {
  const db = openDatabase(':memory:');
  for (const user of demoUsers) {
    db.prepare('INSERT INTO users (id, name, email) VALUES (?, ?, ?)').run(user.id, user.name, user.email);
  }
  app = createApp({ db, sessionSecret: 'test' });
});

async function signIn(userId: string) {
  const agent = request.agent(app);
  await agent.post('/api/session').send({ userId }).expect(200);
  return agent;
}

const contentOf = (text: string, ...marks: string[]) => ({
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text, ...(marks[0] && { marks: marks.map((type) => ({ type })) }) }] },
  ],
});

describe('documents', () => {
  it('keeps formatting and the new title after saving and reopening', async () => {
    const maya = await signIn('maya');
    const { body: created } = await maya.post('/api/documents').send({}).expect(201);
    const content = contentOf('Hello', 'bold', 'underline');

    await maya.put(`/api/documents/${created.id}/title`).send({ title: '  Plan  ' }).expect(200);
    await maya.put(`/api/documents/${created.id}/content`).send({ content, version: created.version }).expect(200);

    const { body } = await maya.get(`/api/documents/${created.id}`).expect(200);
    expect(body).toMatchObject({ title: 'Plan', content, role: 'owner' });
  });

  it('refuses a save based on an old version instead of overwriting', async () => {
    const maya = await signIn('maya');
    const { body: doc } = await maya.post('/api/documents').send({});
    const url = `/api/documents/${doc.id}/content`;
    await maya.put(url).send({ content: contentOf('first'), version: doc.version }).expect(200);
    await maya.put(url).send({ content: contentOf('stale'), version: doc.version }).expect(409);
    const { body } = await maya.get(`/api/documents/${doc.id}`);
    expect(body.content).toEqual(contentOf('first'));
  });

  it('rejects invalid titles and content', async () => {
    const maya = await signIn('maya');
    const { body: doc } = await maya.post('/api/documents').send({});
    await maya.put(`/api/documents/${doc.id}/title`).send({ title: '   ' }).expect(400);
    const script = { type: 'doc', content: [{ type: 'script' }] };
    await maya.put(`/api/documents/${doc.id}/content`).send({ content: script, version: 1 }).expect(400);
    await maya.put(`/api/documents/${doc.id}/content`).send({ content: null, version: 1 }).expect(400);
  });
});

describe('sharing', () => {
  it('goes from private, to view only, to editable, and back to private', async () => {
    const [maya, omar] = await Promise.all([signIn('maya'), signIn('omar')]);
    const { body: doc } = await maya.post('/api/documents').send({ title: 'Secret' });
    const url = `/api/documents/${doc.id}`;
    const edit = (version: number) => omar.put(`${url}/content`).send({ content: contentOf('from Omar'), version });

    await omar.get(url).expect(404);
    await edit(1).expect(404);
    expect((await omar.get('/api/documents')).body).toEqual([]);

    await maya.put(`${url}/shares/omar`).send({ role: 'viewer' }).expect(200);
    expect((await omar.get('/api/documents')).body).toMatchObject([
      { id: doc.id, role: 'viewer', owner: { id: 'maya' } },
    ]);
    await edit(1).expect(403);
    await omar.put(`${url}/title`).send({ title: 'Mine' }).expect(403);

    await maya.put(`${url}/shares/omar`).send({ role: 'editor' }).expect(200);
    await edit(1).expect(200);
    expect((await maya.get(url)).body.content).toEqual(contentOf('from Omar'));

    await maya.delete(`${url}/shares/omar`).expect(200);
    await omar.get(url).expect(404);
  });

  it('lets only the owner share or delete', async () => {
    const [maya, omar] = await Promise.all([signIn('maya'), signIn('omar')]);
    const { body: doc } = await maya.post('/api/documents').send({});
    const url = `/api/documents/${doc.id}`;
    await maya.put(`${url}/shares/omar`).send({ role: 'editor' });
    await omar.put(`${url}/shares/priya`).send({ role: 'viewer' }).expect(403);
    await omar.delete(url).expect(403);
    await maya.put(`${url}/shares/maya`).send({ role: 'viewer' }).expect(400);
    await maya.put(`${url}/shares/nobody`).send({ role: 'viewer' }).expect(404);
    await maya.delete(url).expect(204);
    await omar.get(url).expect(404);
  });
});

describe('sessions', () => {
  it('requires a session and rejects a forged cookie', async () => {
    await request(app).get('/api/documents').expect(401);
    await request(app).get('/api/documents').set('Cookie', 'foolscap_session=maya.forged').expect(401);
  });
});

describe('importing', () => {
  const upload = async (name: string, data: string | Buffer) =>
    (await signIn('maya')).post('/api/documents/import').attach('file', Buffer.from(data), name);

  it('turns Markdown into formatted content, and shows raw HTML as text', async () => {
    const { status, body } = await upload(
      'Café notes.md',
      '# Title\n\nSome **bold** text.\n\n- one\n- two\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1))\n\n![pic](a.png)',
    );
    expect(status).toBe(201);
    expect(body.document.title).toBe('Café notes');
    expect(body.document.content.content[0]).toMatchObject({ type: 'heading', attrs: { level: 1 } });
    const json = JSON.stringify(body.document.content);
    expect(json).toContain('"type":"bold"');
    expect(json).toContain('"type":"bulletList"');
    expect(json).toContain('<script>');
    expect(json).not.toContain('javascript:');
    expect(body.notes).toEqual(['Images were left out.']);
  });

  it('keeps headings, bold and underline from Word', async () => {
    const file = await Packer.toBuffer(
      new Document({
        sections: [
          {
            children: [
              new Paragraph({ text: 'Report', heading: HeadingLevel.HEADING_1 }),
              new Paragraph({
                children: [new TextRun({ text: 'strong', bold: true }), new TextRun({ text: 'under', underline: {} })],
              }),
            ],
          },
        ],
      }),
    );
    const { body } = await upload('report.docx', file);
    expect(body.document.content.content).toMatchObject([
      { type: 'heading', content: [{ text: 'Report' }] },
      {
        content: [
          { text: 'strong', marks: [{ type: 'bold' }] },
          { text: 'under', marks: [{ type: 'underline' }] },
        ],
      },
    ]);
  });

  it('keeps the lines of a text file', async () => {
    const { body } = await upload('a.txt', 'one\r\n\r\n<b>two</b>');
    expect(body.document.content.content).toMatchObject([
      { content: [{ text: 'one' }] },
      { type: 'paragraph' },
      { content: [{ text: '<b>two</b>' }] },
    ]);
  });

  it('explains what is wrong with a bad file', async () => {
    expect((await upload('a.pdf', 'x')).status).toBe(415);
    expect((await upload('a.txt', '')).status).toBe(400);
    expect((await upload('a.docx', 'not a zip')).status).toBe(400);
    const large = await upload('a.txt', Buffer.alloc(5 * 1024 * 1024 + 1, 'a'));
    expect(large.status).toBe(413);
    expect(large.body.error).toContain('5 MB');
  });
});
