import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

const COOKIE = 'foolscap_session';

/** A signed cookie holding the user id. Sign-in is a demo account picker, so there is no password. */
export function createSessions(secret: string, secure: boolean) {
  const sign = (value: string) => createHmac('sha256', secret).update(value).digest('base64url');
  const options = { httpOnly: true, sameSite: 'lax', secure, path: '/' } as const;

  return {
    start(res: Response, userId: string) {
      res.cookie(COOKIE, `${userId}.${sign(userId)}`, { ...options, maxAge: 7 * 24 * 60 * 60 * 1000 });
    },
    end(res: Response) {
      res.clearCookie(COOKIE, options);
    },
    read(req: Request): string | null {
      const pair = req.headers.cookie?.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
      const [userId, signature] = pair?.slice(COOKIE.length + 1).split('.') ?? [];
      if (!userId || !signature) return null;
      const expected = Buffer.from(sign(userId));
      const actual = Buffer.from(signature);
      return actual.length === expected.length && timingSafeEqual(actual, expected) ? userId : null;
    },
  };
}
