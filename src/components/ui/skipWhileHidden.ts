// src/components/ui/skipWhileHidden.ts - Popups cost nothing while they are closed
import React from 'react';
import type { ComponentType } from 'react';

/**
 * A screen passes new functions to its popups every time it is drawn, so every closed popup was worked out again
 * too. This skips a popup that was closed and stays closed. It gets the newest props when it opens.
 * Not for popups that keep listening while they are closed, such as the online lobby.
 */
export function skipWhileHidden<P extends { visible: boolean }>(Popup: ComponentType<P>) {
  return React.memo(Popup, (before, after) => !before.visible && !after.visible);
}
