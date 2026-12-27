import type { DatabaseSync } from 'node:sqlite';
import type { JSONContent } from '@tiptap/core';
import { DocumentStore } from './documents.ts';

export const demoUsers = [
  { id: 'maya', name: 'Maya Chen', email: 'maya@foolscap.test' },
  { id: 'omar', name: 'Omar Farouk', email: 'omar@foolscap.test' },
  { id: 'priya', name: 'Priya Nair', email: 'priya@foolscap.test' },
];

const text = (value: string, ...marks: string[]): JSONContent => ({
  type: 'text',
  text: value,
  ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }),
});
const paragraph = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const heading = (level: number, value: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: [text(value)],
});
const list = (type: 'bulletList' | 'orderedList', items: string[]): JSONContent => ({
  type,
  content: items.map((item) => ({ type: 'listItem', content: [paragraph(text(item))] })),
});

/** Adds the demo accounts, and sample documents the first time only. */
export function seed(db: DatabaseSync): void {
  const insert = db.prepare('INSERT OR IGNORE INTO users (id, name, email) VALUES (?, ?, ?)');
  for (const user of demoUsers) insert.run(user.id, user.name, user.email);
  if (db.prepare('SELECT 1 FROM documents LIMIT 1').get()) return;

  const store = new DocumentStore(db);
  const plan = store.create('maya', 'Spring launch plan', {
    type: 'doc',
    content: [
      heading(1, 'Spring launch plan'),
      paragraph(text('Goal: ', 'bold'), text('ship the new onboarding to every customer by the end of March.')),
      heading(2, 'Before launch'),
      list('orderedList', ['Finish the usability round', 'Agree on pricing copy', 'Dry run with support']),
      heading(2, 'Open questions'),
      list('bulletList', ['Who signs off the final copy?', 'Do we stagger by region?']),
    ],
  });
  store.setShare('maya', plan.id, 'omar', 'editor');
  const guide = store.create('maya', 'Support tone guide', {
    type: 'doc',
    content: [
      heading(1, 'Support tone guide'),
      paragraph(text('Answer the question '), text('first', 'italic'), text(', then explain.')),
      paragraph(text('Never', 'underline'), text(' blame the customer.')),
    ],
  });
  store.setShare('maya', guide.id, 'priya', 'viewer');
  store.create('omar', 'Interview notes', {
    type: 'doc',
    content: [paragraph(text('Private to Omar until he shares it.'))],
  });
}
