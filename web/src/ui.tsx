import { useEffect, useRef, type ReactNode } from 'react';
import type { Role, ShareRole, User } from '../../shared/types.ts';

export function Avatar({ user }: { user: User }) {
  const initials = user.name.split(' ').map((part) => part[0]).join('').slice(0, 2);
  return <span className="avatar" aria-hidden="true">{initials}</span>;
}

export const shareRoles: ShareRole[] = ['editor', 'commenter', 'viewer'];

export const roleLabel: Record<Role, string> = { owner: 'Owner', editor: 'Can edit', commenter: 'Can comment', viewer: 'Can view' };

/** The browser's own dialog: focus trapping and Escape come for free. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(event) => event.target === ref.current && ref.current.close()}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <button className="quiet" onClick={() => ref.current?.close()}>Done</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function timeAgo(iso: string): string {
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60_000);
  if (minutes > -1) return 'just now';
  if (minutes > -60) return relative.format(minutes, 'minute');
  if (minutes > -60 * 24) return relative.format(Math.round(minutes / 60), 'hour');
  if (minutes > -60 * 24 * 7) return relative.format(Math.round(minutes / 60 / 24), 'day');
  return new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
}
