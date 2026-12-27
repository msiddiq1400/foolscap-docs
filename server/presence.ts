import type { Presence, User } from '../shared/types.ts';

const GONE_AFTER_MS = 7000;

/** Who has a document open right now. Kept in memory: it is worthless after a restart. */
export class PresenceTracker {
  private readonly documents = new Map<string, Map<string, Presence & { seenAt: number }>>();

  /** Notes that `user` is here, and returns everyone else who is. */
  checkIn(documentId: string, user: User, typing: boolean, now = Date.now()): Presence[] {
    const people = this.documents.get(documentId) ?? new Map();
    this.documents.set(documentId, people);
    people.set(user.id, { user, typing, seenAt: now });
    for (const [id, person] of people) {
      if (now - person.seenAt > GONE_AFTER_MS) people.delete(id);
    }
    return [...people.values()]
      .filter((person) => person.user.id !== user.id)
      .map(({ user: other, typing: otherTyping }) => ({ user: other, typing: otherTyping }));
  }

  leave(documentId: string, userId: string): void {
    const people = this.documents.get(documentId);
    people?.delete(userId);
    if (people?.size === 0) this.documents.delete(documentId);
  }
}
