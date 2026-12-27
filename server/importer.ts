import path from 'node:path';
import type { JSONContent } from '@tiptap/core';
import { generateJSON } from '@tiptap/html/server';
import mammoth from 'mammoth';
import { Marked } from 'marked';
import { documentExtensions, IMPORT_EXTENSIONS, MAX_TITLE_LENGTH } from '../shared/extensions.ts';
import { parseContent } from './content.ts';
import { HttpError } from './errors.ts';

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Raw HTML inside Markdown is shown as text: uploads are untrusted. The exception is
// a bare <u>, which our own Markdown export uses for underline.
const markdown = new Marked({
  renderer: { html: ({ text }) => (/^<\/?u>$/.test(text) ? text : escapeHtml(text)) },
});

function decodeText(file: Buffer): string {
  if (file.includes(0)) throw new HttpError(400, 'That file does not look like plain text (UTF-8).');
  return file.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

async function toHtml(extension: string, file: Buffer): Promise<string> {
  if (extension === '.docx') {
    try {
      // Mammoth ignores underline unless told otherwise.
      return (await mammoth.convertToHtml({ buffer: file }, { styleMap: ['u => u'] })).value;
    } catch {
      throw new HttpError(400, 'That .docx file could not be read. It may be damaged or password protected.');
    }
  }
  const text = decodeText(file);
  if (extension === '.md') return markdown.parse(text, { async: false });
  return text.split('\n').map((line) => `<p>${escapeHtml(line)}</p>`).join('');
}

export async function importFile(
  filename: string,
  file: Buffer,
): Promise<{ title: string; content: JSONContent; notes: string[] }> {
  const extension = path.extname(filename).toLowerCase();
  if (!IMPORT_EXTENSIONS.includes(extension)) {
    throw new HttpError(415, `Unsupported file type. Use ${IMPORT_EXTENSIONS.join(', ')}.`);
  }
  if (file.length === 0) throw new HttpError(400, 'That file is empty.');

  const html = await toHtml(extension, file);
  const notes: string[] = [];
  if (/<img\b/i.test(html)) notes.push('Images were left out.');
  if (/<table\b/i.test(html)) notes.push('Tables were turned into plain text.');

  return {
    title: path.basename(filename, path.extname(filename)).trim().slice(0, MAX_TITLE_LENGTH) || 'Untitled document',
    content: parseContent(generateJSON(html, documentExtensions)),
    notes,
  };
}
