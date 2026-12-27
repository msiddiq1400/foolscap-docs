import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { useState, type FormEvent } from 'react';
import { MAX_COMMENT_LENGTH } from '../../shared/extensions.ts';
import type { Comment, Role, User } from '../../shared/types.ts';
import { api, errorMessage } from './api.ts';
import { createAnchor } from './commentAnchors.ts';
import { Avatar, timeAgo } from './ui.tsx';

interface Props {
  documentId: string;
  role: Role;
  user: User;
  editor: Editor;
  comments: Comment[];
  onComments: (comments: Comment[]) => void;
  onClose: () => void;
}

export function CommentsPanel({ documentId, role, user, editor, comments, onComments, onClose }: Props) {
  const [error, setError] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  const canComment = role !== 'viewer';

  const selected = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const { from, to, empty } = current.state.selection;
      return empty ? null : createAnchor(current.state.doc, from, to);
    },
  });

  const run = async (change: Promise<Comment[]>): Promise<boolean> => {
    setError('');
    try {
      onComments(await change);
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    }
  };

  const threads = comments.filter((comment) => !comment.parentId);
  const open = threads.filter((thread) => !thread.resolved);
  const resolved = threads.filter((thread) => thread.resolved);

  const jumpTo = (thread: Comment) =>
    editor.view.dom.querySelector(`[data-comment="${thread.id}"]`)?.scrollIntoView({ block: 'center' });

  const renderThread = (thread: Comment) => (
    <li key={thread.id} className={thread.resolved ? 'thread resolved' : 'thread'}>
      {thread.anchor && (
        <button className="quote" title="Show in the document" onClick={() => jumpTo(thread)}>{thread.anchor.quote}</button>
      )}
      {[thread, ...comments.filter((comment) => comment.parentId === thread.id)].map((comment) => (
        <article key={comment.id}>
          <header>
            <Avatar user={comment.author} />
            <strong>{comment.author.name}</strong>
            <span className="meta">{timeAgo(comment.createdAt)}</span>
            {canComment && (role === 'owner' || comment.author.id === user.id) && (
              <button
                className="quiet danger"
                aria-label={`Delete comment by ${comment.author.name}`}
                onClick={() => void run(api.deleteComment(documentId, comment.id))}
              >
                Delete
              </button>
            )}
          </header>
          <p>{comment.body}</p>
        </article>
      ))}
      {canComment && (
        <>
          {!thread.resolved && (
            <CommentForm
              label="Reply"
              onSubmit={(body) => run(api.comment(documentId, { body, parentId: thread.id }))}
            />
          )}
          <button
            className="quiet"
            onClick={() => void run(api.resolveComment(documentId, thread.id, !thread.resolved))}
          >
            {thread.resolved ? 'Reopen' : 'Resolve'}
          </button>
        </>
      )}
    </li>
  );

  return (
    <aside className="panel" aria-label="Comments">
      <header><h2>Comments</h2><button className="quiet" onClick={onClose}>Close</button></header>
      {error && <p className="notice error" role="alert">{error}</p>}
      {canComment && (
        <div className="new-comment">
          {selected ? (
            <blockquote className="quote">{selected.quote}</blockquote>
          ) : (
            <p className="muted small">Select text to comment on it, or comment on the whole document.</p>
          )}
          <CommentForm
            label="Comment"
            onSubmit={(body) => run(api.comment(documentId, { body, anchor: selected ?? undefined }))}
          />
        </div>
      )}
      {open.length === 0 && <p className="muted">No open comments.</p>}
      <ul>{open.map(renderThread)}</ul>
      {resolved.length > 0 && (
        <button className="quiet" aria-expanded={showResolved} onClick={() => setShowResolved(!showResolved)}>
          {showResolved ? 'Hide' : 'Show'} resolved ({resolved.length})
        </button>
      )}
      {showResolved && <ul>{resolved.map(renderThread)}</ul>}
    </aside>
  );
}

function CommentForm({ label, onSubmit }: { label: string; onSubmit: (body: string) => Promise<boolean> }) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    if (await onSubmit(body)) setBody('');
    setBusy(false);
  };

  return (
    <form className="comment-form" onSubmit={submit}>
      <textarea
        aria-label={label}
        placeholder={`${label}…`}
        rows={label === 'Reply' ? 1 : 2}
        maxLength={MAX_COMMENT_LENGTH}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      {body.trim() && <button className="primary" disabled={busy}>{label}</button>}
    </form>
  );
}
