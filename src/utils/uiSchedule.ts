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
