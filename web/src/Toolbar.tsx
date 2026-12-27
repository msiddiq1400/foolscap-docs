import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import type { ReactNode } from 'react';

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);
const shortcut = (keys: string) => (isMac ? keys.replace('Ctrl', '⌘').replace('Shift', '⇧') : keys);

export function Toolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      style: ([1, 2, 3] as const).find((level) => current.isActive('heading', { level })) ?? 0,
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      underline: current.isActive('underline'),
      bulletList: current.isActive('bulletList'),
      orderedList: current.isActive('orderedList'),
      blockquote: current.isActive('blockquote'),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();

  const button = (
    label: string,
    keys: string,
    face: ReactNode,
    run: () => void,
    options: { pressed?: boolean; disabled?: boolean } = {},
  ) => (
    <button
      type="button"
      title={`${label} (${shortcut(keys)})`}
      aria-label={label}
      aria-pressed={options.pressed}
      disabled={options.disabled}
      // Keep the text selection when the button is clicked.
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      {face}
    </button>
  );

  return (
    <div className="formatting" role="toolbar" aria-label="Formatting">
      {button('Undo', 'Ctrl+Z', '↶', () => chain().undo().run(), { disabled: !state.canUndo })}
      {button('Redo', 'Ctrl+Shift+Z', '↷', () => chain().redo().run(), { disabled: !state.canRedo })}
      <i />
      <select
        aria-label="Text style"
        value={state.style}
        onChange={(event) => {
          const level = Number(event.target.value) as 0 | 1 | 2 | 3;
          if (level === 0) chain().setParagraph().run();
          else chain().setHeading({ level }).run();
        }}
      >
        <option value={0}>Normal text</option>
        <option value={1}>Heading 1</option>
        <option value={2}>Heading 2</option>
        <option value={3}>Heading 3</option>
      </select>
      <i />
      {button('Bold', 'Ctrl+B', <b>B</b>, () => chain().toggleBold().run(), { pressed: state.bold })}
      {button('Italic', 'Ctrl+I', <em>I</em>, () => chain().toggleItalic().run(), { pressed: state.italic })}
      {button('Underline', 'Ctrl+U', <u>U</u>, () => chain().toggleUnderline().run(), { pressed: state.underline })}
      <i />
      {button('Bulleted list', 'Ctrl+Shift+8', '• List', () => chain().toggleBulletList().run(), {
        pressed: state.bulletList,
      })}
      {button('Numbered list', 'Ctrl+Shift+7', '1. List', () => chain().toggleOrderedList().run(), {
        pressed: state.orderedList,
      })}
      {button('Quote', 'Ctrl+Shift+B', '“ Quote', () => chain().toggleBlockquote().run(), {
        pressed: state.blockquote,
      })}
    </div>
  );
}
