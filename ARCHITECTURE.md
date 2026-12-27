# Architecture note

One Node process serves a REST API and the built React app. SQLite is the only storage.

```
web/     React + TipTap editor, autosave
shared/  document format, limits and API types used by both sides
server/  Express API, access rules, file import, history, comments, SQLite
tests/   automated tests
```

## What I prioritized

**1. Never lose or silently overwrite someone's text.** This is what makes a document tool trustworthy.
- Autosave sends one save at a time, keeps the text if a save fails, and retries when the connection returns.
- Earlier versions are kept, and restoring one adds a new version instead of removing any.
- Each document has a version number. A save based on an old version is refused (409), and the user chooses between keeping a copy and loading the newer text.

**2. Access rules in one place, on the server.** There are four levels: viewer, commenter, editor and owner. Every check is a call to `require()` in `server/documents.ts`, and every document read uses one query that only returns documents the user owns or was given. A document you can't access answers 404, so its existence isn't revealed. Hiding buttons in the browser is only for convenience.

**3. One definition of a document.** `shared/extensions.ts` sets what a document may contain. The browser edits with it, and the server imports and validates with it. Content is stored as structured JSON, not HTML, so uploaded or hand-made requests can't store scripts.

## The stretch items

I built and tested the core first, then added a small version of each suggested item.

| Item | How it works |
| --- | --- |
| Collaboration indicators | An open document sends one small sync request every 2 seconds. It returns new text, who is here, who is typing, and comments. |
| Comments | Stored outside the document with the quoted text and the words before it, then found again after edits. Commenting never changes the document, so people who can't edit can still comment. |
| Version history | Each save updates or adds a history entry. Saves by one person within 2 minutes share an entry. The latest 100 are kept. |
| Export | Markdown that imports back with its formatting. PDF uses print styles, so there is no PDF service to run. |
| Roles | "Can comment" sits between viewing and editing. |

## Choices and tradeoffs

| Choice | Why | Cost |
| --- | --- | --- |
| Polling and conflict detection, not live co-editing | Others' changes appear within about 3 seconds, and text is protected, without a sync server | If two people type at the same moment, one has to choose which text to keep |
| SQLite in one container | Nothing for reviewers to install, easy to back up | One server only. Moving to Postgres would mean rewriting the queries in `documents.ts` |
| Demo account picker | Lets reviewers switch users in seconds | Not real authentication: anyone can be any demo user |
| Import creates a new document | Never changes an existing draft by surprise | No import into the middle of a document |
| Whole document sent on each save | Simple and easy to reason about | Wasteful for very long documents (2 MB limit) |

## Left out on purpose

Live cursors, suggestion mode, folders, search, and images.

## Known limits

- Other people's changes appear within about 3 seconds, by polling, and not while you have unsaved text. There are no live cursors.
- Title changes are last-write-wins, and are not part of version history.
- If commented text is deleted, the comment stays in the panel without a highlight.
- If saving has failed, the browser's Back button inside the app doesn't warn before leaving. The app's own links do.
- There is no rate limiting on the public demo.

## With another 2–4 hours

1. Live co-editing with Yjs, which TipTap supports, replacing the conflict message.
2. Real sign-in, and invitations by email.
3. Suggestion mode, building on comments and history.
4. The browser checks described in `AI_WORKFLOW.md`, added to the repo and run in CI.
