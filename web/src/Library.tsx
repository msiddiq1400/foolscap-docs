import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { IMPORT_EXTENSIONS, MAX_UPLOAD_MB } from '../../shared/extensions.ts';
import type { DocumentSummary, User } from '../../shared/types.ts';
import { api, errorMessage } from './api.ts';
import { roleLabel, timeAgo } from './ui.tsx';

export function Library({ user, account }: { user: User; account: ReactNode }) {
  const [documents, setDocuments] = useState<DocumentSummary[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'creating' | 'importing'>('');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    document.title = 'Your documents · Foolscap';
    const load = () => api.list().then(setDocuments, (cause) => setError(errorMessage(cause)));
    void load();
    // Picks up documents shared while this tab was in the background.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, []);

  const create = async () => {
    setBusy('creating');
    setError('');
    try {
      navigate(`/d/${(await api.create()).id}`);
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy('');
    }
  };

  const importFile = async (file: File | undefined) => {
    if (!file || busy) return;
    setError('');
    if (!IMPORT_EXTENSIONS.some((extension) => file.name.toLowerCase().endsWith(extension))) {
      setError(`“${file.name}” is not a supported file. Use ${IMPORT_EXTENSIONS.join(', ')}.`);
      return;
    }
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setError(`“${file.name}” is too large. Files can be at most ${MAX_UPLOAD_MB} MB.`);
      return;
    }
    setBusy('importing');
    try {
      const { document: imported, notes } = await api.importFile(file);
      navigate(`/d/${imported.id}`, { state: { notes } });
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy('');
    }
  };

  const remove = async (target: DocumentSummary) => {
    const warning = target.sharedWithCount > 0 ? ' People you shared it with will lose it too.' : '';
    if (!confirm(`Delete “${target.title}”? This cannot be undone.${warning}`)) return;
    try {
      await api.remove(target.id);
      setDocuments((current) => current?.filter((item) => item.id !== target.id));
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void importFile(event.dataTransfer.files[0]);
  };

  const owned = documents?.filter((item) => item.role === 'owner') ?? [];
  const shared = documents?.filter((item) => item.role !== 'owner') ?? [];

  return (
    <div
      className={`library ${dragging ? 'dragging' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <header className="topbar">
        <Link className="brand" to="/"><img src="/favicon.svg" alt="" width="22" height="22" />Foolscap</Link>
        {account}
      </header>
      <main>
        <div className="library-head">
          <h1>Documents</h1>
          <div className="actions">
            <button onClick={() => fileInput.current?.click()} disabled={busy !== ''}>
              {busy === 'importing' ? 'Importing…' : 'Import file'}
            </button>
            <button className="primary" onClick={create} disabled={busy !== ''}>New document</button>
          </div>
          <p className="muted hint">
            Import turns a {IMPORT_EXTENSIONS.join(', ')} file (up to {MAX_UPLOAD_MB} MB) into a new document. You can
            also drop one here.
          </p>
          <input
            ref={fileInput}
            type="file"
            hidden
            aria-label="File to import"
            accept={IMPORT_EXTENSIONS.join(',')}
            onChange={(event) => {
              void importFile(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
        </div>
        {error && <p className="notice error" role="alert">{error}</p>}
        {!documents && !error && <p className="muted">Loading…</p>}
        {documents && (
          <>
            <section aria-labelledby="owned">
              <h2 id="owned">Owned by you <span className="count">{owned.length}</span></h2>
              {owned.length === 0 && <p className="empty">Nothing yet. Start a new document or import a file.</p>}
              <ul className="documents">
                {owned.map((item) => (
                  <li key={item.id}>
                    <Link to={`/d/${item.id}`}>{item.title}</Link>
                    <span className="meta">
                      {item.sharedWithCount === 0
                        ? 'Private'
                        : `Shared with ${item.sharedWithCount} ${item.sharedWithCount === 1 ? 'person' : 'people'}`}
                    </span>
                    <span className="meta">Edited {timeAgo(item.updatedAt)}</span>
                    <button className="quiet danger" aria-label={`Delete ${item.title}`} onClick={() => remove(item)}>
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="shared">
              <h2 id="shared">Shared with you <span className="count">{shared.length}</span></h2>
              {shared.length === 0 && (
                <p className="empty">When someone shares a document with {user.email}, it shows up here.</p>
              )}
              <ul className="documents">
                {shared.map((item) => (
                  <li key={item.id}>
                    <Link to={`/d/${item.id}`}>{item.title}</Link>
                    <span className="meta">From {item.owner.name}</span>
                    <span className="meta">Edited {timeAgo(item.updatedAt)}</span>
                    <span className={`role ${item.role}`}>{roleLabel[item.role]}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
