# AI workflow note

## Tools

I used Claude Code (Claude Opus) for the whole build: planning, code, tests, documents and checks. It wrote most of the code. TipTap, Express, SQLite, Mammoth and Marked do the heavy lifting underneath.

## Where it sped things up

- Going from the brief to a scoped plan, with the cuts named before any code was written.
- Writing the API, the editor screens and the tests together, against shared types.
- Running a scripted browser session with three users signed in at once. That is slow to repeat by hand after each change.

## What was changed or rejected

Passing tests was not enough. These problems were found while checking the work:

| Problem in the AI's output | Found by | Fix |
| --- | --- | --- |
| Opening a document counted as an edit and saved it, because the editor added an empty last line. This could cause false conflicts for other people. | Claude reviewing screenshots: one said "Editing…" when nobody had typed | Turned that editor feature off, and added a browser check that opening never saves |
| The first way of showing other people's changes replaced the whole document, which could move your cursor | A code review while a browser check was failing | Only the part that differs is changed |
| A comment on a repeated word could move to the wrong copy of that word after edits | A new automated test that failed | Comments also remember the text just before them |
| Right after restoring a version, the old text could be edited for a moment, causing a false conflict | Running the browser checks on the live site, where the network is slower | The restored version stays on screen until the reload finishes |
| The live site was slow to open, because the script was sent uncompressed and never cached | Browser checks timing out on the live site, then measuring each request | Compression, and caching of built files |
| Switching account or reopening a document right after typing could race the last save | Claude re-reading its own save flow | The app now finishes saving first (`web/src/unsaved.ts`) |

**My own review:** I tested the first version with two accounts side by side and saw that one person's edits only reached the other after a refresh. The AI had accepted that as a known limit. I questioned it, and open documents now pick up changes within about 3 seconds.

Options considered and rejected:

- **Storing comment marks inside the document:** the usual approach, but then commenting would need edit access.
- **Live co-editing** in this timebox: a half-working version risks losing text, so conflict detection was the safer choice.
- **Last save wins:** simpler, but silently deletes a teammate's work.
- **Storing HTML:** quicker, but structured JSON can be validated.

## How it was verified

- **Automated tests (25):** access rules for each role, conflict refusal, forged sessions, all three import types, bad files, autosave with dropped connections, history, comments, presence, Markdown round trips, and upgrading an existing database.
- **Browser checks (26):** a scripted Chrome session with Maya, Omar and Priya covering formatting after a refresh, sharing, view-only mode, changes arriving without a refresh, a real conflict, going offline, import, comments, restoring a version, and export. This script is not part of the repo.
- **Looking at it:** screenshots of the main screens on desktop and phone widths.
