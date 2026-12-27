import { getSchema, type JSONContent } from '@tiptap/core';
import { Node } from '@tiptap/pm/model';
import { documentExtensions } from '../shared/extensions.ts';
import { HttpError } from './errors.ts';

const schema = getSchema(documentExtensions);

export const emptyContent: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] };

/** Rejects anything the editor itself could not have produced. */
export function parseContent(value: unknown): JSONContent {
  try {
    const node = Node.fromJSON(schema, value);
    if (node.type !== schema.topNodeType) throw new Error('not a document');
    node.check();
    return node.toJSON() as JSONContent;
  } catch {
    throw new HttpError(400, 'The document content is not valid.');
  }
}
