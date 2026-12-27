import type { JSONContent } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect, useState } from 'react';
import { documentExtensions } from '../../shared/extensions.ts';
import type { HistoryEntry } from '../../shared/types.ts';
import { api, errorMessage } from './api.ts';
import { finishSaving } from './unsaved.ts';

export interface HistoryPreview {
  entry: HistoryEntry;
  content: JSONContent;
}

interface Props {
  documentId: string;
  preview: HistoryPreview | null;
  onPreview: (preview: HistoryPreview | null) => void;
  onRestored: () => void;
  onClose: () => void;
}

export const formatSavedAt = (iso: string) =>
  new Date(iso).toLocaleString('en', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function HistoryPanel({ documentId, preview, onPreview, onRestored, onClose }: Props) {
  const [entries, setEntries] = useState<HistoryEntry[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Save first, so the newest entry matches what is on screen.
    finishSaving()
      .then(() => api.history(documentId))
      .then(setEntries, (cause) => setError(errorMessage(cause)));
  }, [documentId]);

  const open = async (entry: HistoryEntry) => {
    setError('');
    try {
      onPreview({ entry, content: await api.historyContent(documentId, entry.id) });
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const restore = async () => {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      await finishSaving();
      await api.restore(documentId, preview.entry.id);
      onRestored();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  };

  return (
    <aside className="panel" aria-label="Version history">
      <header><h2>Version history</h2><button className="quiet" onClick={onClose}>Close</button></header>
      {error && <p className="notice error" role="alert">{error}</p>}
      {!entries && !error && <p className="muted">Loading…</p>}
      <ul className="history">
        {entries?.map((entry, index) => (
          <li key={entry.id}>
            <button
              aria-current={preview?.entry.id === entry.id || undefined}
              onClick={() => (index === 0 ? onPreview(null) : void open(entry))}
            >
              <strong>{index === 0 ? 'Current version' : formatSavedAt(entry.savedAt)}</strong>
              <small>{index === 0 && `${formatSavedAt(entry.savedAt)} · `}{entry.user.name}</small>
            </button>
          </li>
        ))}
      </ul>
      {preview && (
        <button className="primary" disabled={busy} onClick={restore}>
          {busy ? 'Restoring…' : 'Restore this version'}
        </button>
      )}
      <p className="muted small">
        Edits by one person within 2 minutes are kept together. Restoring keeps the current text in this list.
      </p>
    </aside>
  );
}

export function PreviewSheet({ preview }: { preview: HistoryPreview }) {
  const editor = useEditor({ extensions: documentExtensions, content: preview.content, editable: false });
  return (
    <main className="desk">
      <p className="preview-label" role="status">
        Viewing the version from {formatSavedAt(preview.entry.savedAt)} by {preview.entry.user.name}
      </p>
      <div className="sheet"><EditorContent editor={editor} /></div>
    </main>
  );
}
