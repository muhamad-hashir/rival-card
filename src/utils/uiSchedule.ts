// src/utils/uiSchedule.ts - Defer heavy modal/screen mounts past the immediate native press-feedback frame

/**
 * Schedules a UI transition on the next animation frame so UI-thread press
 * feedback renders immediately before mounting heavy modals or screens.
 */
export function deferAfterPress(callback: () => void): void {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      callback();
    });
  } else {
    setTimeout(callback, 0);
  }
}

/** Waits for the work, but not longer than `limitMs`. The work itself goes on; its errors are ignored after that. */
export async function waitAtMost(work: Promise<unknown>, limitMs: number): Promise<void> {
  let limit: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      work,
      new Promise<void>((resolve) => {
        limit = setTimeout(resolve, limitMs);
      }),
    ]);
  } finally {
    clearTimeout(limit);
  }
}
