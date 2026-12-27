import type { JSONContent } from '@tiptap/core';
import { getSchema } from '@tiptap/core';
import { defaultMarkdownSerializer as base, MarkdownSerializer } from 'prosemirror-markdown';
import { Node } from '@tiptap/pm/model';
import { documentExtensions } from './extensions.ts';

const { nodes, marks } = base;

// The library's rules, under the names this editor uses.
const serializer = new MarkdownSerializer(
  {
    paragraph: nodes.paragraph!,
    text: nodes.text!,
    heading: nodes.heading!,
    blockquote: nodes.blockquote!,
    horizontalRule: nodes.horizontal_rule!,
    hardBreak: nodes.hard_break!,
    listItem: nodes.list_item!,
    bulletList: (state, node) => state.renderList(node, '  ', () => '- '),
    orderedList: (state, node) => {
      const start = (node.attrs.start as number | null) ?? 1;
      state.renderList(node, '   ', (index) => `${start + index}. `);
    },
    codeBlock: (state, node) => {
      state.write(`\`\`\`${node.attrs.language ?? ''}\n`);
      state.text(node.textContent, false);
      state.ensureNewLine();
      state.write('```');
      state.closeBlock(node);
    },
  },
  {
    bold: marks.strong!,
    italic: marks.em!,
    code: marks.code!,
    link: marks.link!,
    strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
    // Markdown has no underline. The import understands this tag too.
    underline: { open: '<u>', close: '</u>', mixable: true },
  },
);

const schema = getSchema(documentExtensions);

export const toMarkdown = (content: JSONContent): string =>
  `${serializer.serialize(Node.fromJSON(schema, content), { tightLists: true })}\n`;
