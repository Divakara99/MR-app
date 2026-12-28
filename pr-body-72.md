## Why the last attempt did not hold on your phone

I had anchored the sheets to the **reported safe-area inset**: `paddingBottom: 16 + Math.max(insets.bottom, 24)`. On Android a `Modal` is drawn in its **own window**, and `useSafeAreaInsets()` is measured on the *main* app window — so inside a Modal that value can arrive as **0** on exactly the devices that have a 3-button navigation bar. My floor of 24 dp is also *below* a standard 48 dp bar, so even when it kicked in the footer stayed partly covered.

That is the honest answer: the previous fix trusted a number that cannot be trusted in a Modal, and I had no test for the zero case.

## What changed

`src/lib/layout.ts` — one `sheetBottomRoom(inset, base)` used by **every** bottom-anchored sheet, taking the largest of three independent signals instead of one:

1. the reported safe-area inset, when it exists;
2. **`Dimensions.get('screen').height − Dimensions.get('window').height`** — the actual system-bar height whenever the app is not edge-to-edge, which does not depend on the Modal window;
3. a hard floor of **30 dp on Android** (10 dp elsewhere), which alone clears most gesture bars and never leaves the row flush against the edge.

Applied to all four sheets — Home **Filters**, ticket detail, job **Send application**, profile editor. The last two previously used a raw `insets.bottom` with no floor at all, so they had the same latent bug.

## Build identity, so this is never ambiguous again

`app.json` version **1.2.0 → 1.2.1** (and the stale `APP_VERSION` fallback fixed to match). **Account tab → "App version"** now reads **v1.2.1**; if your phone says v1.2.0 you are still on an older APK, regardless of what the Play entry claims. This has bitten us repeatedly, so it is now visible in the UI.

## Verification

- **The new test proves the failure mode is gone**: with `insets.bottom = 0` on an Android device whose screen/window differ by 48 dp, `sheetBottomRoom(0, 16)` returns **64 dp**, not 16. Also covered: edge-to-edge (window == screen) → 46 dp floor; a genuinely large inset still wins; iOS uses its own floor.
- A `src/`-wide scan asserts **no sheet adds a raw `insets.bottom` without the shared helper**, so this cannot regress into another screen.
- `npx tsc --noEmit` → 0 errors · smoke harness **158 passed / 0 failed** (was 149) · `npx expo export --platform web` builds and the compiled bundle calls the helper.

## Rebuild

Merged, then CI dispatched on `main` with `version_code=1016` for `expo-release-bundle.aab` + `expo-release.apk`.
