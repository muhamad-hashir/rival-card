// src/utils/copyText.ts - Puts text on the clipboard of the phone

/** True only when the text was really copied. */
export async function copyText(text: string): Promise<boolean> {
  try {
    // Loaded on tap: an app build without this native part must still open its screens
    const { setStringAsync } = await import('expo-clipboard');
    return await setStringAsync(text);
  } catch {
    return false;
  }
}
