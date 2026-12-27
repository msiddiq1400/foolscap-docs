# Foolscap

A small shared document editor: write with rich text, import a file, and share with a teammate as editor, commenter or viewer.

## Try it

**Live app:** https://docs.toolbox.services

Sign-in is a demo account picker, with no password:

| Account | Starts with |
| --- | --- |
| Maya Chen | Owns two documents. One is shared with Omar (can edit), one with Priya (can view). |
| Omar Farouk | Owns a private document, and can edit Maya's "Spring launch plan". |
| Priya Nair | Can only view Maya's "Support tone guide". |

**To test sharing:** sign in as Maya, and open a private window as Omar. The live app's data is shared by everyone who visits it, so please don't put anything confidential in it.

## Run it locally

You need Node 24 or newer. There is no database to install and no paid service.

```sh
npm install
npm run dev
```

Open http://localhost:5173. The SQLite file is created in `data/` with the demo accounts. Delete that folder to start again.

| Command | What it does |
| --- | --- |
| `npm test` | Automated tests |
| `npm run typecheck` | TypeScript check |
| `npm run build && npm start` | Production build, served at http://localhost:3000 |

### With Docker

```sh
docker build -t foolscap-docs .
docker run -p 3000:3000 -e SESSION_SECRET=change-me -e COOKIE_SECURE=false -v foolscap:/data foolscap-docs
```

`COOKIE_SECURE=false` is only for plain HTTP on your own machine. Leave it out behind HTTPS.

## What it does

- **Documents:** create, rename, edit, delete. Changes save by themselves shortly after you stop typing.
- **Formatting:** bold, italic, underline, three heading levels, bulleted and numbered lists, quotes, undo and redo.
- **Import:** `.txt`, `.md` and `.docx`, up to 5 MB, by button or drag and drop. Each file becomes a new document. Images are left out and tables become plain text, and the app says so when it happens.
- **Sharing:** the owner gives a person "can edit", "can comment" or "can view", and can change or remove it. Owned and shared documents are listed separately.
- **Others' changes:** appear in an open document within about 3 seconds, with no refresh.
- **Who is here:** pictures of the other people in the document, and who is typing.
- **Comments:** on selected text or the whole document, with replies and resolve.
- **Version history:** preview any earlier version and restore it. Editors only.
- **Export:** Markdown, or PDF through the browser's print dialog.
- **Conflicts:** if two people edit at once, the later save is refused rather than overwriting. That person can keep their text as a copy or load the newer version.

See [ARCHITECTURE.md](ARCHITECTURE.md) for decisions and limits.
