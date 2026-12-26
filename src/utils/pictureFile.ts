// src/utils/pictureFile.ts - Makes a picture of a view and shares it
import type { ComponentRef } from 'react';
import type { View } from 'react-native';

type ViewOnScreen = ComponentRef<typeof View>;

// The packages are loaded on tap: an app build without their native part must still open its screens
async function takePicture(view: ViewOnScreen): Promise<string> {
  const { captureRef } = await import('react-native-view-shot');
  const path = await captureRef(view, { format: 'png', result: 'tmpfile', fileName: `RivalCard-${Date.now()}-` });
  return path.startsWith('file://') ? path : `file://${path}`;
}

/** Opens the share menu of the phone: WhatsApp, Instagram and every other app that takes pictures. False: it failed. */
export async function sharePicture(view: ViewOnScreen): Promise<boolean> {
  try {
    const { shareAsync } = await import('expo-sharing');
    await shareAsync(await takePicture(view), { mimeType: 'image/png', dialogTitle: 'Share your win' });
    return true;
  } catch (err) {
    console.warn('Could not share the picture:', err);
    return false;
  }
}
