import { Dimensions, Platform } from 'react-native';

/**
 * Bottom room for a bottom-anchored Modal sheet.
 *
 * WHY THIS EXISTS (the reported bug, three times over): on Android a `Modal`
 * renders in its own window, and that window extends under the system
 * navigation bar. The safe-area hook is measured on the main app window, so
 * inside a Modal it can legitimately arrive as 0 on a device with a 3-button
 * bar — which puts "Reset All / Apply Filters" and "Reply to Admin" directly
 * under the bar even though the code looks correct. A single source is used by
 * every sheet, and it never trusts only one signal:
 *
 *   1. the reported safe-area inset (correct whenever it is available), or
 *   2. the physical screen height minus the usable window height (the real
 *      system-bar height when the app is not edge-to-edge), or
 *   3. a hard floor that clears a standard Android navigation bar.
 */
export const SHEET_FLOOR_ANDROID = 30;
export const SHEET_FLOOR_OTHER = 10;

/** Screen height minus window height, in dp — the classic system-bar measure. */
const systemBarRoom = (): number => {
  try {
    const screen = Dimensions.get('screen').height;
    const window = Dimensions.get('window').height;
    return Number.isFinite(screen) && Number.isFinite(window) ? Math.max(0, screen - window) : 0;
  } catch {
    return 0;
  }
};

/**
 * Returns the `paddingBottom` a sheet needs. Pass the sheet's own visual base
 * padding (the gap it always had) plus the inset from `useSafeAreaInsets()`.
 */
export const sheetBottomRoom = (insetBottom = 0, base = 0): number => {
  const floor = Platform.OS === 'android' ? SHEET_FLOOR_ANDROID : SHEET_FLOOR_OTHER;
  const measured = Platform.OS === 'android' ? systemBarRoom() : 0;
  return base + Math.max(insetBottom || 0, measured, floor);
};
