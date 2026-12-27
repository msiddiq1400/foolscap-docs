import type { Editor } from '@tiptap/core';
import { useRef } from 'react';

export function ExportMenu({ editor, title }: { editor: Editor; title: string }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => menu.current?.removeAttribute('open');

  const downloadMarkdown = async () => {
    close();
    // Loaded on demand: most visits never export.
    const { toMarkdown } = await import('../../shared/markdown.ts');
    const url = URL.createObjectURL(new Blob([toMarkdown(editor.getJSON())], { type: 'text/markdown' }));
    const link = document.createElement('a');
    link.href = url;
    // Characters that Windows and macOS do not allow in file names.
    link.download = `${title.replace(/[\\/:*?"<>|]/g, '-')}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const printPdf = () => {
    close();
    // The browser suggests the page title as the file name.
    const pageTitle = document.title;
    document.title = title;
    window.addEventListener('afterprint', () => (document.title = pageTitle), { once: true });
    window.print();
  };

  return (
    <details
      className="menu"
      ref={menu}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && close()}
      onKeyDown={(event) => event.key === 'Escape' && close()}
    >
      <summary>Export</summary>
      <div>
        <button onClick={downloadMarkdown}>Markdown (.md)</button>
        <button onClick={printPdf}>PDF (print dialog)</button>
      </div>
    </details>
  );
}
