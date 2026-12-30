const running = new Set<Promise<void>>();

/** A hidden Harbor closes by itself after its last download. This work is finished first. */
export function finishBeforeClosing(work: Promise<unknown>): void {
  const tracked: Promise<void> = work
    .then(
      () => {},
      () => {},
    )
    .finally(() => running.delete(tracked));
  running.add(tracked);
}

export async function closingWorkDone(): Promise<void> {
  while (running.size > 0) await Promise.all(running);
}
