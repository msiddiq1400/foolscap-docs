export type SaveState =
  | { kind: 'saved' }
  | { kind: 'unsaved' }
  | { kind: 'saving' }
  /** Someone else saved first. Saving stops until the user decides what to do. */
  | { kind: 'conflict' }
  /** `stopped` means retrying cannot help, for example because access was removed. */
  | { kind: 'error'; message: string; stopped: boolean };

interface Options<T> {
  version: number;
  save: (content: T, version: number) => Promise<number>;
  onState: (state: SaveState) => void;
  delay?: number;
  retryDelay?: number;
}

const statusOf = (error: unknown) => (error as { status?: number }).status ?? 0;

/**
 * Saves shortly after typing stops. Only one save runs at a time, so our own
 * saves can never conflict with each other, and a failed save keeps its content.
 */
export class Autosaver<T> {
  private pending: { content: T } | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private halted = false;
  private savedVersion: number;
  private readonly options: Options<T>;

  constructor(options: Options<T>) {
    this.options = options;
    this.savedVersion = options.version;
  }

  get version(): number {
    return this.savedVersion;
  }

  get hasUnsavedWork(): boolean {
    return this.pending !== null || this.running !== null;
  }

  /** True if a version from the server is newer than ours and safe to show: nothing unsaved here. */
  canAccept(version: number): boolean {
    return !this.hasUnsavedWork && version > this.savedVersion;
  }

  accept(version: number): void {
    this.savedVersion = version;
  }

  change(content: T): void {
    this.pending = { content };
    if (this.halted) return;
    if (!this.running) this.options.onState({ kind: 'unsaved' });
    this.schedule(this.options.delay ?? 800);
  }

  flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.halted) return Promise.resolve();
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  private async run(): Promise<void> {
    while (this.pending) {
      const current = this.pending;
      this.pending = null;
      this.options.onState({ kind: 'saving' });
      try {
        this.savedVersion = await this.options.save(current.content, this.savedVersion);
      } catch (error) {
        this.pending ??= current;
        this.fail(error);
        return;
      }
    }
    this.options.onState({ kind: 'saved' });
  }

  private fail(error: unknown): void {
    const status = statusOf(error);
    if (status === 409) {
      this.halted = true;
      this.options.onState({ kind: 'conflict' });
      return;
    }
    this.halted = [401, 403, 404].includes(status);
    const message = error instanceof Error ? error.message : 'Could not save.';
    this.options.onState({ kind: 'error', message, stopped: this.halted });
    if (status === 0 || status >= 500) this.schedule(this.options.retryDelay ?? 5000);
  }
}
