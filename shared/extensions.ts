import StarterKit from '@tiptap/starter-kit';

/**
 * The one definition of what a document may contain. The browser edits with it,
 * and the server imports and validates with it, so the two cannot disagree.
 * StarterKit already includes underline, links and undo history.
 */
export const documentExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    // It edits the document on open, which would save (and conflict) without anyone typing.
    trailingNode: false,
    link: { openOnClick: false, defaultProtocol: 'https' },
  }),
];

export const IMPORT_EXTENSIONS = ['.txt', '.md', '.docx'];
export const MAX_UPLOAD_MB = 5;
export const MAX_TITLE_LENGTH = 200;
export const MAX_COMMENT_LENGTH = 2000;
export const MAX_QUOTE_LENGTH = 300;
export const ANCHOR_CONTEXT_LENGTH = 40;
