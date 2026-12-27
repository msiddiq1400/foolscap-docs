import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { Comment, DocumentDetail, Presence, User } from '../../shared/types.ts';
import { api, errorMessage } from './api.ts';
import type { SaveState } from './autosaver.ts';
import { DocumentEditor, type Panel } from './DocumentEditor.tsx';
import { ShareDialog } from './ShareDialog.tsx';
import { Avatar, roleLabel } from './ui.tsx';
import { finishSaving, safeToLeave } from './unsaved.ts';

export function DocumentPage({ user, account }: { user: User; account: ReactNode }) {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState<DocumentDetail>();
  const [error, setError] = useState('');
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'saved' });
  const [sharing, setSharing] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [people, setPeople] = useState<Presence[]>([]);
  const [notes, setNotes] = useState<string[]>((location.state as { notes?: string[] } | null)?.notes ?? []);

  const load = useCallback(async () => {
    try {
      await finishSaving();
      const next = await api.get(id);
      setLoaded(next);
      setSaveState({ kind: 'saved' });
      setError('');
    } catch (cause) {
      setLoaded(undefined);
      setError(errorMessage(cause));
    }
  }, [id]);

  useEffect(() => {
    setLoaded(undefined);
    setComments([]);
    setPeople([]);
    setPanel(null);
    void load();
    return () => void api.leave(id).catch(() => {});
  }, [id, load]);

  useEffect(() => {
    if (loaded) document.title = `${loaded.title} · Foolscap`;
  }, [loaded]);

  if (error) {
    return (
      <main className="centered">
        <p role="alert">{error}</p>
        <Link to="/">Back to your documents</Link>
      </main>
    );
  }
  if (!loaded) return <main className="centered muted">Opening…</main>;

  const canEdit = loaded.role === 'owner' || loaded.role === 'editor';

  return (
    <div className="document-page">
      <header className="topbar">
        <Link
          className="brand"
          to="/"
          aria-label="All documents"
          onClick={async (event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            if (await safeToLeave()) navigate('/');
          }}
        >
          <img src="/favicon.svg" alt="" width="22" height="22" />
        </Link>
        <Title
          key={loaded.title}
          document={loaded}
          canEdit={canEdit}
          onRenamed={(title) => setLoaded((current) => current && { ...current, title })}
        />
        {canEdit ? <SaveIndicator state={saveState} /> : <span className="role viewer">{loaded.role === 'commenter' ? 'Comment only' : 'View only'}</span>}
        <div className="spacer" />
        <PeopleHere people={people} />
        {loaded.role === 'owner' ? (
          <button className="primary" onClick={() => setSharing(true)}>
            Share{loaded.sharedWithCount > 0 && ` · ${loaded.sharedWithCount}`}
          </button>
        ) : (
          <span className="meta">
            Shared by {loaded.owner.name} · {roleLabel[loaded.role]}
          </span>
        )}
        {account}
      </header>

      {notes.length > 0 && (
        <p className="notice">
          Imported. {notes.join(' ')} <button className="quiet" onClick={() => setNotes([])}>Dismiss</button>
        </p>
      )}

      {/* A new version means new starting content, so the editor is rebuilt. */}
      <DocumentEditor
        key={`${loaded.id}:${loaded.version}:${loaded.role}`}
        document={loaded}
        user={user}
        comments={comments}
        panel={panel}
        saveState={saveState}
        onPanel={setPanel}
        onComments={setComments}
        onSaveState={setSaveState}
        onReload={load}
        onSync={({ title, sharedWithCount, people: here, comments: latest }) => {
          setLoaded((current) => current && { ...current, title, sharedWithCount });
          setPeople(here);
          setComments(latest);
        }}
        onSavedCopy={(copyId) => navigate(`/d/${copyId}`)}
      />

      {sharing && (
        <ShareDialog
          document={loaded}
          user={user}
          onClose={() => setSharing(false)}
          onCount={(sharedWithCount) => setLoaded((current) => current && { ...current, sharedWithCount })}
        />
      )}
    </div>
  );
}

/** Everyone else who has this document open. */
function PeopleHere({ people }: { people: Presence[] }) {
  if (people.length === 0) return null;
  const typing = people.filter((person) => person.typing).map((person) => person.user.name.split(' ')[0]);
  return (
    <div className="people-here" role="group" aria-label="Also here now">
      {typing.length > 0 && (
        <span className="meta">{typing.join(' and ')} {typing.length === 1 ? 'is' : 'are'} typing…</span>
      )}
      {people.map(({ user }) => (
        <span key={user.id} className="here" title={`${user.name} is here now`}>
          <Avatar user={user} />
          <span className="visually-hidden">{user.name} is here now</span>
        </span>
      ))}
    </div>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  const label = {
    saved: 'Saved',
    unsaved: 'Editing…',
    saving: 'Saving…',
    conflict: 'Not saved',
    error: 'Not saved',
  }[state.kind];
  return <span className={`save-state ${state.kind}`} role="status">{label}</span>;
}

function Title(props: { document: DocumentDetail; canEdit: boolean; onRenamed: (title: string) => void }) {
  const { document, canEdit, onRenamed } = props;
  const [value, setValue] = useState(document.title);
  const [error, setError] = useState('');

  if (!canEdit) return <h1 className="title">{document.title}</h1>;

  const save = async () => {
    const title = value.trim();
    setError('');
    if (!title || title === document.title) {
      setValue(document.title);
      return;
    }
    try {
      onRenamed((await api.rename(document.id, title)).title);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  return (
    <>
      <input
        className="title"
        aria-label="Document title"
        maxLength={200}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onFocus={(event) => document.title === 'Untitled document' && event.target.select()}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      {error && <span className="save-state error" role="alert">Not renamed: {error}</span>}
    </>
  );
}
