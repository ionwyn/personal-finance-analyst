// ─── Collecting messages into larger writes ─────────────────────────────────
// ClickHouse wants few large inserts, not many small ones. This waits until there
// are enough messages or enough time has passed, then writes them all at once.

export type BufferOptions<T> = {
  maxItems: number;
  maxWaitMs: number;
  sizeOf: (item: T) => number;
  /** Must not return until everything is stored. Nothing after it runs before that. */
  write: (items: T[]) => Promise<void>;
};

export function createBuffer<T>({ maxItems, maxWaitMs, sizeOf, write }: BufferOptions<T>) {
  let items: T[] = [];
  let size = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing = Promise.resolve();
  let failure: unknown;

  /** Writes go one after another, so that progress is never recorded out of order. */
  function flush(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    const batch = items;
    items = [];
    size = 0;
    if (batch.length > 0) writing = writing.then(() => write(batch));
    return writing;
  }

  return {
    /** Resolves at once, or after the write when full, which slows the reading down. */
    async add(item: T) {
      if (failure) throw failure;
      items.push(item);
      size += sizeOf(item);
      if (size >= maxItems) return flush();
      timer ??= setTimeout(() => {
        flush().catch((error) => {
          failure = error;
        });
      }, maxWaitMs);
    },
    flush,
  };
}
