import { useEffect, useState } from 'react';
import type { DocumentDetail, Share, ShareRole, User } from '../../shared/types.ts';
import { api, errorMessage } from './api.ts';
import { Avatar, Dialog, roleLabel, shareRoles } from './ui.tsx';

interface Props {
  document: DocumentDetail;
  user: User;
  onClose: () => void;
  onCount: (count: number) => void;
}

export function ShareDialog({ document, user, onClose, onCount }: Props) {
  const [shares, setShares] = useState<Share[]>();
  const [users, setUsers] = useState<User[]>([]);
  const [target, setTarget] = useState('');
  const [role, setRole] = useState<ShareRole>('editor');
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.shares(document.id), api.users()]).then(
      ([currentShares, allUsers]) => {
        setShares(currentShares);
        setUsers(allUsers);
      },
      (cause) => setError(errorMessage(cause)),
    );
  }, [document.id]);

  const apply = async (change: Promise<Share[]>) => {
    setError('');
    try {
      const next = await change;
      setShares(next);
      onCount(next.length);
      setTarget('');
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const available = users.filter((item) => item.id !== user.id && !shares?.some((share) => share.user.id === item.id));

  return (
    <Dialog title={`Share “${document.title}”`} onClose={onClose}>
      {error && <p className="notice error" role="alert">{error}</p>}
      {available.length > 0 && (
        <form
          className="share-form"
          onSubmit={(event) => {
            event.preventDefault();
            void apply(api.share(document.id, target, role));
          }}
        >
          <select aria-label="Person" required value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value="" disabled>Choose a person…</option>
            {available.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.email})</option>)}
          </select>
          <select aria-label="Access" value={role} onChange={(event) => setRole(event.target.value as ShareRole)}>
            {shareRoles.map((item) => <option key={item} value={item}>{roleLabel[item]}</option>)}
          </select>
          <button className="primary">Share</button>
        </form>
      )}
      <ul className="people">
        <li>
          <Avatar user={user} />
          <span><strong>{user.name} (you)</strong><small>{user.email}</small></span>
          <span className="meta">Owner</span>
        </li>
        {shares?.map((share) => (
          <li key={share.user.id}>
            <Avatar user={share.user} />
            <span><strong>{share.user.name}</strong><small>{share.user.email}</small></span>
            <select
              aria-label={`Access for ${share.user.name}`}
              value={share.role}
              onChange={(event) =>
                void apply(api.share(document.id, share.user.id, event.target.value as ShareRole))}
            >
              {shareRoles.map((item) => <option key={item} value={item}>{roleLabel[item]}</option>)}
            </select>
            <button
              className="quiet danger"
              aria-label={`Remove ${share.user.name}`}
              onClick={() => void apply(api.unshare(document.id, share.user.id))}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <p className="muted small">Editors can change the text and title, and see version history. Only you can share or delete.</p>
    </Dialog>
  );
}
