import { Extension } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { ANCHOR_CONTEXT_LENGTH, MAX_QUOTE_LENGTH } from '../../shared/extensions.ts';
import type { Anchor } from '../../shared/types.ts';

/** The document as one string, with the editor position of every character. */
function flatten(doc: Node) {
  let text = '';
  const positions: number[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock && text) {
      text += '\n';
      positions.push(pos);
    }
    if (node.isText) {
      for (let index = 0; index < node.text!.length; index++) positions.push(pos + index);
      text += node.text;
    }
  });
  return { text, positions };
}

/** What to store when someone comments on a selection. */
export function createAnchor(doc: Node, from: number, to: number): Anchor | null {
  const { text, positions } = flatten(doc);
  let start = positions.findIndex((position) => position >= from);
  if (start === -1) return null;
  let end = start;
  while (end < positions.length && positions[end]! < to) end++;
  while (start < end && /\s/.test(text[start]!)) start++;
  while (end > start && /\s/.test(text[end - 1]!)) end--;
  if (start === end) return null;
  return {
    quote: text.slice(start, Math.min(end, start + MAX_QUOTE_LENGTH)),
    before: text.slice(Math.max(0, start - ANCHOR_CONTEXT_LENGTH), start),
    position: positions[start]!,
  };
}

/** How many characters before `index` still match what was there originally. */
function matchingContext(text: string, index: number, before: string): number {
  let length = 0;
  while (length < before.length && index > length && text[index - 1 - length] === before[before.length - 1 - length]) {
    length++;
  }
  return length;
}

/**
 * Finds commented text again after edits. If it appears more than once, the best
 * match for the text before it wins, then the nearest. Comments live outside the
 * document, so commenting never changes it.
 */
export function locateAnchor(doc: Node, { quote, before, position }: Anchor): { from: number; to: number } | null {
  const { text, positions } = flatten(doc);
  let best: { index: number; context: number; distance: number } | null = null;
  for (let index = text.indexOf(quote); index !== -1; index = text.indexOf(quote, index + 1)) {
    const context = matchingContext(text, index, before);
    const distance = Math.abs(positions[index]! - position);
    if (!best || context > best.context || (context === best.context && distance < best.distance)) {
      best = { index, context, distance };
    }
  }
  return best && { from: positions[best.index]!, to: positions[best.index + quote.length - 1]! + 1 };
}

export type CommentAnchor = Anchor & { id: string };

export const anchorsKey = new PluginKey<{ anchors: CommentAnchor[]; decorations: DecorationSet }>('commentAnchors');

const decorate = (doc: Node, anchors: CommentAnchor[]) =>
  DecorationSet.create(
    doc,
    anchors.flatMap((anchor) => {
      const range = locateAnchor(doc, anchor);
      return range ? [Decoration.inline(range.from, range.to, { class: 'commented', 'data-comment': anchor.id })] : [];
    }),
  );

/** Highlights commented text. Update it with `tr.setMeta(anchorsKey, anchors)`. */
export const CommentAnchors = Extension.create({
  name: 'commentAnchors',
  addProseMirrorPlugins: () => [
    new Plugin({
      key: anchorsKey,
      state: {
        init: () => ({ anchors: [] as CommentAnchor[], decorations: DecorationSet.empty }),
        apply(tr, value) {
          const anchors = (tr.getMeta(anchorsKey) as CommentAnchor[] | undefined) ?? value.anchors;
          if (anchors === value.anchors && !tr.docChanged) return value;
          return { anchors, decorations: decorate(tr.doc, anchors) };
        },
      },
      props: { decorations: (state) => anchorsKey.getState(state)?.decorations },
    }),
  ],
});
