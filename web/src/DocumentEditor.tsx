import type { Editor, JSONContent } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';
import { documentExtensions } from '../../shared/extensions.ts';
import type { Comment, DocumentDetail, SyncResult, User } from '../../shared/types.ts';
import { api, ApiError, errorMessage } from './api.ts';
import { Autosaver, type SaveState } from './autosaver.ts';
import { anchorsKey, type CommentAnchor, CommentAnchors } from './commentAnchors.ts';
import { CommentsPanel } from './CommentsPanel.tsx';
import { ExportMenu } from './ExportMenu.tsx';
import { HistoryPanel, type HistoryPreview, PreviewSheet } from './HistoryPanel.tsx';
import { Toolbar } from './Toolbar.tsx';
import { trackSaver } from './unsaved.ts';

export type Panel = 'comments' | 'history' | null;

interface Props {
  document: DocumentDetail;
  user: User;
  comments: Comment[];
  panel: Panel;
  saveState: SaveState;
  onPanel: (panel: Panel) => void;
  onComments: (comments: Comment[]) => void;
  onSaveState: (state: SaveState) => void;
  onReload: () => Promise<void>;
  onSync: (latest: SyncResult) => void;
  onSavedCopy: (id: string) => void;
}

const SYNC_EVERY_MS = 2000;
const TYPING_FOR_MS = 3000;

const extensions = [
  ...documentExtensions,
  CommentAnchors,
  Placeholder.configure({ placeholder: 'Start writing…' }),
];

/**
 * Changes only the part that differs, so this user's cursor stays where it is.
 * The change is not saved again and is not part of this user's undo history.
 */
function showRemoteContent(editor: Editor, content: JSONContent) {
  const { doc: current, tr } = editor.state;
  const next = editor.schema.nodeFromJSON(content);
  const start = current.content.findDiffStart(next.content);
  const end = current.content.findDiffEnd(next.content);
  if (start === null || !end) return;
  // With repeated text the two ends can overlap. Push them past the start.
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  tr.replace(start, end.a + overlap, next.slice(start, end.b + overlap));
  if (!tr.doc.eq(next)) tr.replaceWith(0, tr.doc.content.size, next.content);
  editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta('preventUpdate', true));
}

export function DocumentEditor(props: Props) {
  const { document: doc, user, comments, panel, saveState } = props;
  const { onPanel, onComments, onSaveState, onReload, onSync, onSavedCopy } = props;
  const canEdit = doc.role === 'owner' || doc.role === 'editor';
  const saver = useRef<Autosaver<JSONContent> | null>(null);
  const typedAt = useRef(0);
  const [copyError, setCopyError] = useState('');
  const [preview, setPreview] = useState<HistoryPreview | null>(null);

  const editor = useEditor({
    extensions,
    content: doc.content,
    editable: canEdit,
    editorProps: { attributes: { 'aria-label': 'Document body', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: ({ editor: current }) => {
      typedAt.current = Date.now();
      saver.current?.change(current.getJSON());
    },
  });

  // Not the editor's own autofocus: that waits a moment, and can take the cursor
  // from someone who has already started typing in the title.
  useEffect(() => {
    if (!canEdit || window.document.activeElement !== window.document.body) return;
    editor.commands.setTextSelection(editor.state.doc.content.size);
    editor.view.focus();
  }, []);

  // The parent rebuilds this component when the document, version or role changes.
  useEffect(() => {
    let mounted = true;
    const current = new Autosaver<JSONContent>({
      version: doc.version,
      save: async (content, version) => (await api.saveContent(doc.id, content, version)).version,
      onState: (state) => mounted && onSaveState(state),
    });
    saver.current = current;
    const untrack = trackSaver(current);

    // Brings in other people's work. New text waits while there is unsaved text here.
    let syncing = false;
    const sync = async () => {
      if (window.document.hidden || syncing) return;
      syncing = true;
      try {
        const latest = await api.sync(doc.id, current.version, Date.now() - typedAt.current < TYPING_FOR_MS);
        if (!mounted) return;
        if (latest.role !== doc.role && !current.hasUnsavedWork) return void onReload();
        if (latest.content && current.canAccept(latest.version)) {
          showRemoteContent(editor, latest.content);
          current.accept(latest.version);
        }
        onSync(latest);
      } catch (cause) {
        // Access was removed or the document was deleted. Other failures are retried next time.
        const gone = cause instanceof ApiError && cause.status === 404;
        if (mounted && gone && !current.hasUnsavedWork) void onReload();
      } finally {
        syncing = false;
      }
    };
    void sync();
    const timer = setInterval(sync, SYNC_EVERY_MS);

    const warn = (event: BeforeUnloadEvent) => {
      if (current.hasUnsavedWork) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      mounted = false;
      clearInterval(timer);
      window.removeEventListener('beforeunload', warn);
      // Saves what is left when moving to another page in the app.
      untrack();
    };
  }, []);

  useEffect(() => {
    const anchors: CommentAnchor[] = comments.flatMap(({ id, anchor, resolved }) =>
      anchor && !resolved ? [{ id, ...anchor }] : [],
    );
    const shown = anchorsKey.getState(editor.state)?.anchors;
    if (JSON.stringify(shown) !== JSON.stringify(anchors)) {
      editor.view.dispatch(editor.state.tr.setMeta(anchorsKey, anchors));
    }
  }, [editor, comments]);

  const saveCopy = async () => {
    try {
      const copy = await api.create({ title: `${doc.title} (my copy)`.slice(-200), content: editor.getJSON() });
      onSavedCopy(copy.id);
    } catch (cause) {
      setCopyError(errorMessage(cause));
    }
  };

  const showPanel = (next: Panel) => {
    setPreview(null);
    onPanel(panel === next ? null : next);
  };

  const stopped = saveState.kind === 'conflict' || (saveState.kind === 'error' && saveState.stopped);
  const openComments = comments.filter((comment) => !comment.parentId && !comment.resolved).length;

  return (
    <>
      <div className="toolbar">
        {canEdit && !preview && <Toolbar editor={editor} />}
        <div className="tools">
          <button aria-pressed={panel === 'comments'} onClick={() => showPanel('comments')}>
            Comments{openComments > 0 && ` · ${openComments}`}
          </button>
          {canEdit && (
            <button aria-pressed={panel === 'history'} onClick={() => showPanel('history')}>History</button>
          )}
          <ExportMenu editor={editor} title={doc.title} />
        </div>
      </div>
      {saveState.kind === 'error' && (
        <p className="notice error" role="alert">
          {saveState.message} {!saveState.stopped && 'Your text is still here.'}
          {!saveState.stopped && <button onClick={() => void saver.current?.flush()}>Save now</button>}
        </p>
      )}
      {stopped && (
        <div className="notice error" role="alert">
          <span>
            {saveState.kind === 'conflict'
              ? 'Someone else changed this document while you were editing. Your latest changes are not saved here.'
              : 'Your latest changes are not saved.'}
          </span>
          <button onClick={saveCopy}>Keep mine as a copy</button>
          {saveState.kind === 'conflict' && <button onClick={() => void onReload()}>Discard mine, load theirs</button>}
          {copyError && <span>{copyError}</span>}
        </div>
      )}
      <div className="workspace">
        {preview && <PreviewSheet key={preview.entry.id} preview={preview} />}
        {/* Hidden rather than removed during a preview, so nothing typed is lost. */}
        <main className="desk" hidden={preview !== null}>
          <div
            className="sheet"
            onClick={(event) => event.target === event.currentTarget && editor.commands.focus('end')}
          >
            <EditorContent editor={editor} />
          </div>
        </main>
        {panel === 'comments' && (
          <CommentsPanel
            documentId={doc.id}
            role={doc.role}
            user={user}
            editor={editor}
            comments={comments}
            onComments={onComments}
            onClose={() => showPanel(null)}
          />
        )}
        {panel === 'history' && canEdit && (
          <HistoryPanel
            documentId={doc.id}
            preview={preview}
            onPreview={setPreview}
            onRestored={() => {
              onPanel(null);
              // The preview stays until the reload rebuilds this component. Showing the old
              // text in between would let someone type into it and cause a conflict.
              void onReload();
            }}
            onClose={() => showPanel(null)}
          />
        )}
      </div>
    </>
  );
}
