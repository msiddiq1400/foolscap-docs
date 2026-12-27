interface Saver {
  readonly hasUnsavedWork: boolean;
  flush(): Promise<void>;
}

const active = new Set<Saver>();

/** Tracks an open document's saver. Call the result when the document closes. */
export function trackSaver(saver: Saver): () => void {
  active.add(saver);
  return () => {
    if (saver.hasUnsavedWork) void saver.flush().finally(() => active.delete(saver));
    else active.delete(saver);
  };
}

/** Waits for every save, so nothing reads old content or signs out too early. */
export const finishSaving = () => Promise.all([...active].map((saver) => saver.flush()));

/** Asks before leaving only if saving did not work. */
export async function safeToLeave(): Promise<boolean> {
  await finishSaving();
  return (
    ![...active].some((saver) => saver.hasUnsavedWork) ||
    confirm('Your latest changes could not be saved. Leave and lose them?')
  );
}
