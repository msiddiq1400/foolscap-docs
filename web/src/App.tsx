import { useEffect, useState } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router';
import type { User } from '../../shared/types.ts';
import { api, ApiError, errorMessage } from './api.ts';
import { DocumentPage } from './DocumentPage.tsx';
import { Library } from './Library.tsx';
import { Avatar } from './ui.tsx';
import { safeToLeave } from './unsaved.ts';

export function App() {
  const [user, setUser] = useState<User | null>();
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    api.session().then(setUser, (cause) => {
      if (cause instanceof ApiError && cause.status === 401) setUser(null);
      else setError(errorMessage(cause));
    });
  }, []);

  if (error) {
    return (
      <main className="centered">
        <p role="alert">{error}</p>
        <button onClick={() => location.reload()}>Try again</button>
      </main>
    );
  }
  if (user === undefined) return <main className="centered muted">Loading…</main>;
  if (user === null) return <SignIn onSignedIn={setUser} />;

  const signOut = async () => {
    if (!(await safeToLeave())) return;
    await api.signOut().catch(() => {});
    navigate('/');
    setUser(null);
  };

  const account = (
    <div className="account">
      <Avatar user={user} />
      <span className="account-name">{user.name}</span>
      <button className="quiet" onClick={signOut}>Switch account</button>
    </div>
  );

  return (
    <Routes>
      <Route path="/" element={<Library user={user} account={account} />} />
      <Route path="/d/:id" element={<DocumentPage user={user} account={account} />} />
      <Route
        path="*"
        element={
          <main className="centered">
            <p>There is no page here.</p>
            <Link to="/">Go to your documents</Link>
          </main>
        }
      />
    </Routes>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api.users().then(setUsers, (cause) => setError(errorMessage(cause)));
  }, []);

  return (
    <main className="sign-in">
      <img src="/favicon.svg" alt="" width="40" height="40" />
      <h1>Foolscap</h1>
      <p className="muted">
        Write together, one page at a time. Pick a demo account. To see sharing from both sides, open a second account
        in a private window.
      </p>
      {error && <p className="notice error" role="alert">{error}</p>}
      <ul className="account-list">
        {users.map((user) => (
          <li key={user.id}>
            <button onClick={() => api.signIn(user.id).then(onSignedIn, (cause) => setError(errorMessage(cause)))}>
              <Avatar user={user} />
              <span>
                <strong>{user.name}</strong>
                <small>{user.email}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
