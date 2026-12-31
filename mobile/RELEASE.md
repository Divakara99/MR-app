# Releasing the Expo app to Google Play (replaces the WebView shell)

The Expo app takes over the **same Play listing** — installs, reviews and the
`in.pharmajobssales.app` package carry over automatically. Nothing about the
shell's listing needs changing in Play Console.

## What stays identical (continuity contract)

| Item | Value | Where |
|---|---|---|
| Package | `in.pharmajobssales.app` | `mobile/app.json` |
| Upload keystore | same `android.keystore` (K3), alias `android` | GitHub artifact `keystore-backup` (pointer `.github/aab-keystore-run-id`) |
| AdMob app ID | `ca-app-pub-3694622521401615~3240843484` | `mobile/app.json` (plugin) |
| Ad units (fallbacks; live values now come from `payment.admob`) | banner `…/4502467616` ⚠️partner-bidding, rewarded `…/5019287070` ✅Standard, interstitial `…/6901400241` ⚠️partner-bidding | `mobile/src/lib/ads.ts` (+ `src/components/BannerAd.tsx`) |
| Who sees ads | Admin never · paid Starter/Pro seeker never · recruiter + free seeker yes | `mobile/src/lib/adRules.ts` |
| versionCode | 1007 + run number of *Build Expo AAB* (first build 1008, then 1009, …) | CI stamps it; `app.json` fallback 1008 |

Build **1018** (`1.2.4`) compiled successfully but was **never uploaded** — it
predated the ₹77 fallback fix, the Unlimited quota label and the prepaid billing
disclosure. The current upload target is **1019** (`1.2.5`). Every upload must
still be higher than anything Play has actually seen: 1017 is the last one that
was, so anything above 1017 is valid. — every upload must be higher than anything Play has seen
before. Bump `app.json` (`version` + `versionCode`) and `APP_VERSION` in
`src/lib/theme.ts` together: the smoke harness asserts the two agree, because
that string is the only way a tester can tell which build is installed.
Never regenerate the keystore — Play compares the upload certificate; a new
key would be rejected.

> ⚠️ **The shell build workflow (`build-shell-aab.yml`) is retired.** Its
> next build would be 1000 + 16 = 1016, which collides with the Expo counter
> after Expo's 9th build. Don't run it; if you ever truly need a shell
> emergency build, switch the Expo formula to a higher offset first (e.g.
> `2000 + run number`) in both the workflow and this table.

## Ship a release

1. **GitHub repo → Actions → "Build Expo AAB (Expo app release)" → Run workflow**
   (on `main`, after merging the PR that has your changes).
2. Wait ~20–35 min. Artifacts appear on the run page:
   - `expo-release-bundle` → the AAB for Play
   - `expo-release-apk` → sideload on a device to test first (installs as an
     update over the shell app — same key, higher versionCode)
3. **Play Console → your app → Testing/Production → create release → upload
   `expo-release-bundle.aab`** → review → roll out.
4. If your release track is closed testing, first verify the Expo build there,
   then promote to production — same as you did for shell releases.

## Notes

- The generated `mobile/android/` folder is gitignored; CI regenerates it via
  `expo prebuild`. For local builds: `npm ci` → `npx expo prebuild -p android
  --no-install` → `cd android && KEYSTORE_PATH=… KEYSTORE_PASSWORD=…
  ./gradlew bundleRelease --init-script <path to the CI init script>` (see
  `.github/workflows/build-expo-aab.yml` for the exact script).
- After the Expo build is live on Play you can retire the shell workflow
  (`build-shell-aab.yml`) — or keep it as an emergency fallback; both share
  the same keystore artifact, so they never conflict.
- Version name (`1.2.0`) lives in `mobile/app.json` — bump it per release.

## ⚠️ Keep R8 shrinking OFF

RN 0.88's template enables `android.enableMinifyInReleaseBuilds=true`, but
R8 breaks androidx.startup/WorkManager initialization in this app — the
release APK crashed instantly on device ("Failed to create an instance of
androidx.work.impl.WorkDatabase", build 1010). `mobile/gradle.properties`
and the CI init script both force it off. Don't re-enable minification
unless you also add working keep rules for `androidx.work.impl.**` and
`androidx.room` generated classes — and verify on a real device.

## 1.2.6 / versionCode 1020 — because Play rejected a re-upload of 1019

The 1019 bundle **did** reach the Console (uploaded Dec 28, 6:10 PM) but sits in
"All app bundles" as **Inactive** — it was never rolled out. Play refuses to accept
the same version code twice ("Version code 1019 has already been used"), so the
redesigned build goes out as **1020**. Two consequences worth knowing:

- **1017 (1.2.3) is still the Active release on the closed track.** Anyone who
  "installed from Play" before tonight is on the *pre-redesign* build, and Play
  cannot bill a side-loaded APK. Re-test only after 1020 is rolled out and the
  phone is updated from the opt-in link.
- Uploading 1019 from **Add from library** would have avoided a rebuild, but that
  binary predates the in-app AdMob privacy text (#80) and the Play billing
  pre-flight diagnostic (#83), both of which are user-facing. 1020 is built from
  `main` so the shipped app matches the deployed privacy policy.

A version code is permanent: never reuse one, even if its release was discarded.
Always pass `version_code` explicitly on dispatch — the workflow's auto value
(`1007 + run number`) can collide with an explicitly stamped code.

## 1020 is being REBUILT in place — read this before uploading

Four fixes landed after the first 1020 artifact (run 52358014821) was produced, and
the version code stays **1020** as requested:

  1. Plans header: the bare `?` circle is now a labelled **Help** pill (it read as a
     broken glyph), and no copy tells anyone to "tap the ? button" any more.
  2. Profile: required-field asterisks are **red** (`reqStar`) and `Email (login)` is
     now marked, because `profileStatus()` treats email as a blocking gap.
  3. Admin → Payment Settings: the **Razorpay Key ID is locked behind ✏️ Edit** with a
     confirmation, exactly like the Play product IDs, and re-locks on save.
  4. Razorpay checkout could not run: the live key `rzp_live_Tmlda…` was saved while
     `payment.razorpay.enabled` stayed **false**, so `razorReady` was false and every
     Razorpay button on the Plans screen rendered dead. The production row is now
     `enabled: true` (verified via connector), and the app gained the missing
     diagnostics: the SDK's real `code — description` instead of a generic failure, a
     refusal of test/malformed keys, a retry instead of a permanent null cache when the
     module is not ready yet, and a 90 s guard so a killed checkout cannot spin forever.

⚠️ **Version-code risk:** 1020 is only burned once it is *uploaded*. If the first 1020
`expo-release-bundle.aab` (run 52358014821) has already been uploaded, this rebuilt file
will be rejected with "Version code 1020 has already been used" — check **All app
bundles** for a 1020 row before uploading. If it is there, the new code must be **1021**.
Discard the old draft release first; it does not free the number.

## 1020 rebuilt once more (run 52454167303 was CANCELLED, not shipped)

A fifth change arrived while 1020 was compiling: the vacancy forms' Role picker got an
**Others** entry. Rather than ship a build missing it, run 52454167303 was cancelled and
1020 was rebuilt from `main` so one artifact carries all five fixes.

  • `src/lib/jobRoles.ts` is now the single source of the role list — the same seven
    pharma roles (`Trainee MR … NSM`) plus `Others`, and the old duplicated
    `const JOB_ROLES = […]` in `post-vacancy.tsx` and `admin/post.tsx` is gone.
  • `vacancies.type` needs no migration: every `check (role in …)` constraint in
    `supabase/schema.sql` is on the *account* role (`seeker` / `recruiter`), so the job
    role column was always free text. Job Seekers could already type any role into
    "Required role / designation"; this makes the posting side match.
  • Naming the role (`resolveRole`) stores the actual words, so "District Manager" stays
    searchable in recruiter filters; leaving the box empty stores a valid `Others`.
  • `roleOptionsFor()` keeps a role that is already saved but not in the list visible in
    the picker, which matters for Admin → edit vacancy on entries approved from
    applications.

## 1.2.7 / versionCode 1021 — because 1020 is already live in Play

**1020 (1.2.6) reached the Play Console and is live on the closed track** — the first
Play-installable build carrying the redesigned Plans screen, the `Others` job role, the
red required stars, the ✏️-locked Razorpay key and the Play SKU pre-flight. That also
means version code 1020 is permanent and cannot be rebuilt, so the Razorpay fix ships as
**1021**.

The one thing 1020 is missing is `ef48567`: **Razorpay `amount` must be a string.**
react-native-razorpay's `Utils.readableMapToJson` converts JS numbers with
`getDouble()`, so ₹30 went out as `3000.0` and the Android SDK answered
`BAD_REQUEST_ERROR / Error in opening checkout / step: payment_authentication` — the
exact dialog seen on the phone. 1021 sends `"3000"`, omits blank `prefill` fields, keeps
`description`/`name` ASCII-only, and unwraps the SDK's JSON error envelope into a
readable sentence.

Practical consequence while 1021 is not yet uploaded:

  • **Google Play Billing on 1020 is testable right now** — install 1.2.6 from the
    closed-testing opt-in link (uninstall any side-loaded copy first) and tap Google Play.
  • **Razorpay on 1020 will keep failing** with that same error. It is not a key, KYC or
    permissions problem; it is the decimal amount. Do not chase it in the Razorpay
    dashboard until 1021 is on the phone.

## 1.2.8 / versionCode 1022 — the login dead-end, and ad units that no longer need a build

Two on-device reports from the 1021 closed test drove this build.

**1. Every correct login dead-ended on “We couldn't find a member profile for this login”.**
`fetchRole()` in `src/context/auth.tsx` retried on `unauthenticated` but accepted the FIRST
`no_profile` as a final answer. The first PostgREST call after sign-in can still carry the
previous session's JWT — or fire before the React Native client finished reading its stored
session — so `auth.uid()` is a valid-but-wrong user and `resolve_current_member_role`
correctly reports `no_profile` for an account that does exist. That is exactly why **Retry**
always worked. A `no_profile` verdict now has to be confirmed twice, with
`await supabase.auth.getSession()` in between (deliberately NOT `refreshSession()`, whose
failed refresh can sign a member out). Genuinely profile-less accounts still reach the
recovery screen, about a second later. No SQL changed — nothing to apply.

**2. The banner never served, and the reason was invisible from the app.**
The Admin self-test (added in 1021) did its job and returned
`googleMobileAds/error-code-invalid-request`. The AdMob console explains it: with
*Ad unit serving type → Standard*, the app has only **one** unit —
`pharma-rewarded-contact-unlock`. `pharma-banner-anchor` (…/4502467616) and
`pharma-interstitial-apply` (…/6901400241) are listed under **Partner bidding**, which marks
a unit as an ad-exchange object; your own SDK may not request it, so Google rejects the call
with code 2 / *invalid request*. The unit ids themselves were correct.

**So the ids are now configuration, not constants.** `src/lib/adUnits.ts` holds them,
`app_settings → commerce → payment.admob` carries the live values, and Admin → Payment
Settings → *AdMob ad units* (✏️-locked, validated against `ca-app-pub-<16 digits>/<id>`)
re-points banner / interstitial / rewarded **on the next screen, on every device, with no
build and no Play review**. Invalid values are ignored rather than stored, accepted values
are mirrored to AsyncStorage so a cold start offline keeps using the console-approved units,
and an old cache can never overwrite a fresh database answer. `ads.ts` keeps the compiled ids
as fallbacks only.

Also fixed on the way: `src/lib/ads.web.ts` did not export `adsModuleAvailable`,
`getLastBannerAttempt`, `adCodeLabel` or `explainAdError`, so Admin → Settings crashed on the
web build the moment the self-test card rendered. Metro resolves `.web.ts` and `tsc` never
looks at it, so `tools/smoke` now pins the two export lists against every name a screen
imports from `@/lib/ads`.

Smoke **352 passed / 0 failed**, `tsc --noEmit` clean, web export verified with zero
`react-native-google-mobile-ads` leaks.

### 1022 field result: `invalid-request` became `no-fill`

After 1021 was installed, the self-test on the phone changed class:

    Blocked — code googleMobileAds/error-code-no-fill: The ad request was successful,
    but no ad was returned due to lack of ad inventory.

That is **not** a regression — it is the promotion. `error-code-invalid-request` meant
Google refused to consider the request at all; `error-code-no-fill` means the request was
**accepted and answered**, with no inventory to sell. From the app's side the integration is
now proven end-to-end: manifest app id, module, unit id, gate, retry and readout all working.

What is left is entirely on Google's side and time-based: the app must clear AdMob's
confirmation/approval (`Apps to confirm`), and a fresh unit in India genuinely returns no fill
for a while. Re-run the self-test later, and remember the Admin result is a `force` request —
a Job Seeker on a live Starter/Pro plan sees no banner by design.

1021 still printed the raw code twice because the decoder shipped after that build. 1022 reads
`BLOCKED — NO FILL` followed by one sentence; `explainAdError` now also strips the SDK's
orphaned `AdMob error <code>:` prefix, which otherwise surfaced as
"Google: AdMob error : The ad request was successful…".

## 1.2.9 / versionCode 1024 — the login dead-end was never a race

> **⚠️ Superseded by 1.2.10 below:** the foreign-token layers in this section are
> real hardening and stay shipped, but they were NOT the cause of the reported dead-end.
> The cause was a null-session auth event settling the gate — see `## 1.2.10`.

**1.2.8 shipped the double-`no_profile` theory and it did not fix the phone.** The screenshot
came back from a device running `v1.2.8`: same ⚠️ screen, same "Retry works" behaviour. The
350 ms between the two probes was simply not a wait at all — `supabase.auth.getSession()`
resolves from memory. So the theory was wrong, and production data proved it:

  • `select … from auth.users u where not exists (app_admins.auth_user_id = u.id) and not
    exists (app_accounts.auth_user_id = u.id)` → **0 rows**.

**No identity in this project can legitimately produce `no_profile` right now.** Every auth
user is linked to an admin row or an account row. Therefore the server was not looking at one
of those users: it was looking at a `sub` that does not exist in `auth.users`. PostgREST never
validates a JWT's `sub` — `auth.uid()` returns whatever the token claims — so the RPC walked
past every lookup (empty email, empty phone, no match) and answered `no_profile`, which the
client treated as final.

Where does a token for a non-existent identity come from? **`supabase-js` persists the session
under `STORAGE_KEY = 'supabase.auth.token'`, which is not namespaced by project.** Any build
once compiled against another Supabase workspace leaves a session in AsyncStorage that every
later build restores and starts sending — surviving app updates, which is exactly why
reinstalling never cleared it.

The fix is layered, because each layer alone leaves a hole:

  • **Backend (applied to production 30 Dec, migration
    `20261230_resolve_member_role_identity_statuses.sql`).** The RPC now takes
    `p_expected_uid` and answers `uid_mismatch` when the token is somebody else's and
    `unknown_identity` when the `sub` is not an `auth.users` row here. `no_profile` is now
    emitted only for an identity this project actually knows. This alone already improves
    installed 1.2.8 devices: an unexpected status falls into the retry path and the
    recoverable "your connection dropped" screen instead of the dead end.
  • **`mobile/src/lib/supabase.ts`.** A storage adapter refuses to hand the auth client a
    session whose JWT `iss` host is not the configured project — it deletes that entry instead.
    The comparison is **one-sided**: only a host that is *provably* another `*.supabase.co`
    project is deleted, so a project serving auth through a custom domain can never be
    mass-logged-out. Unparsable and issuer-less payloads are left untouched, so nothing
    unrelated is destroyed. Deliberately not a storageKey change: that would log everyone out.
  • **`mobile/src/context/auth.tsx`.** The probe sends `p_expected_uid: session.user.id`,
    accepts `no_profile` only when the server echoes the *same* uid (twice), treats
    `uid_mismatch` / `unknown_identity` / `unauthenticated` / errors as transient, and escalates
    `getSession()` → `refreshSession()` → `signOut()`. `signOut()` fires **only** when the
    server proved the identity is foreign *and* our own auth server rejected the refresh token
    (`AuthRetryableFetchError` never counts) — an offline phone is never logged out.
  • **`mobile/src/app/(auth)/sign-in.tsx`.** Both recovery screens now print
    "Signed in as <email/phone> (id a1b2c3d4…)", which is the one line that would have made
    this diagnosis a screenshot instead of three build cycles.

Smoke **375 passed / 0 failed** (+15), `tsc --noEmit` clean, web export verified.
(The one-sided issuer rule was committed after 1024 was dispatched; `iss` for this project is
exactly `zrkkjgxgykpnzeginbpq.supabase.co`, so it is a no-op for that build and rides into the
next one.)

**Verified in production** (setting `request.jwt.claims` directly, then clearing it): empty
claims → `unauthenticated`; `sub = 00000000-0000-0000-0000-000000000000` — a token that is not a
user of this project, i.e. the exact input that dead-ended the phone — → `unknown_identity` with
that uid echoed; seeker token asked about an admin uid → `uid_mismatch` naming both sides; seeker
token asked about itself → `member/seeker`; and the **0-argument call an installed 1.2.7/1.2.8
device still makes → `member/seeker`**, so the migration is backward compatible with the builds
already in Play.

**Checked, no change needed:** the Vite marketing/admin surface (`src/supabase.ts`) never calls
`resolve_current_member_role`, so it has no equivalent dead-end, and browsers scope localStorage
per origin, so the poisoned entry cannot reach the phone. `mobile/src/lib/supabase.ts` is the only
client that persists a session into device storage — and it is also the one that fixes the exported
web build (async-storage falls back to localStorage there).

## 1.2.10 / versionCode 1029 — the screenshots proved my theory wrong

The member line did its job. Two screenshots from 1027 came back showing **the new copy and the
new uid line**, which turned a guess into a fact:

```
No member record is attached to this sign-in yet. …
Signed in as mglover961994@gmail.com   (id 787a4ab9…)
Signed in as divakar.reddy@nutrova.com (id 24370c19…)
```

Those uids are **not** foreign tokens. Queried live, both are email-confirmed `auth.users` rows,
each with a linked profile row, and the RPC answers happily:

| uid | row | forged-claims call result |
| --- | --- | --- |
| `787a4ab9-cf1a-4b6c-9996-c050e11aa503` | seeker, mobile 9573070385 | `{"status":"member","role":"seeker"}` |
| `24370c19-ecf4-44a3-90e2-757e946ccc55` | recruiter, mobile 8073002207 | `{"status":"member","role":"recruiter"}` |

So the backend was never the problem for these members, and my 1.2.9 conclusion ("a session
restored from another Supabase project") was **wrong for the accounts actually reporting the
bug**. The layers that shipped in 1.2.9 are still worth having — `unknown_identity`,
`uid_mismatch`, the `iss` filter — but they were not the cause.

### The actual bug: an auth event carrying no session, treated as authoritative

`onAuthStateChange` fires events with a **null session** around initialisation on React Native —
`INITIAL_SESSION` before AsyncStorage has been read, and sometimes a null `SIGNED_OUT` that the
client cancels a moment later with the real session. The old handler did three things in one tick:

```ts
if (!next) {
  resolveSeq.current += 1;   // 1. discarded the in-flight, CORRECT role lookup
  setRole(null);             // 2. no role
  setRoleSettled(true);      // 3. settled, with roleError left false
  return;                    //    = exactly the condition the dead-end screen renders on
}
```

Then the repair path was blocked by its own guard: `if (next !== roleFor.current)` compared
sessions **by object identity**, and `roleFor.current` had already been assigned that same session
object by the `getSession()` bootstrap — so the refetch that would have fixed the gate was
skipped. Result: a permanently locked screen for a valid member, and **Retry working every time**
because `refreshRole` calls `resolveRole` directly, bypassing the identity check. That matches
every report received since 1.2.7, and it explains why waiting longer (1.2.8) changed nothing.

### Four layers of fix, so no single ordering can reproduce it

1. `fetchRole(session)` with no uid returns `unknown: true`. Nothing was asked ⇒ nothing is
   settled. (It used to return `unknown: false` — the "definitive, no profile" answer.)
2. `resolveRole(null)` sets `roleSettled(false)`, never `true`.
3. The listener special-cases `INITIAL_SESSION`; a null event that contradicts a session already
   in hand re-reads `supabase.auth.getSession()` **before** it may bump `resolveSeq`; a genuine
   sign-out clears the gate to *unsettled*, not to a settled null.
4. Refetch is decided by `sameMember || !gateAnswered` (uid + whether the gate holds an answer)
   instead of object identity, and every settled answer records `roleUid`, which `sign-in.tsx`
   now requires to equal `session.user.id` before it will render the dead-end at all.

Smoke **387 passed / 0 failed** (+7 guards that reproduce each half of the race), `tsc --noEmit`
clean.

**Built:** run `52749768688` — success, `versionCode=1029`, `enable_r8=on`, built from `7368c99`.
`expo-release-bundle` artifact **18242436032** (`.aab` 49,942,909 B), `expo-release-apk` artifact
18242750249, `r8-mapping` artifact 18241737006. CI: `deobfuscation file embedded:
BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map` → **"Play will NOT show the
deobfuscation warning for this bundle"**, so the win from 1027 is preserved.

**The registration question, answered from live data** (asked because the first prompt collects an
email *and* a mobile number): 16 `app_accounts` rows, **0 unlinked**, 0 without email, **0 members
holding two rows**; 17 `auth.users`, **0 without a profile row**, 0 unconfirmed. The server therefore
cannot answer `no_profile` for anyone today — independent confirmation that the dead-end was purely
client-side. A follow-up commit also removed the last settled-without-a-session state (`signOut`),
so no path in the provider can report a settled answer while nobody is signed in.
Smoke **388 passed / 0 failed** (+8 total), `tsc --noEmit` clean.

### What 1027 already proved about R8, from the same screenshots

The admin card shows `Native ads module — Loaded ✓`, the live banner unit, the source label
(`compiled default`) and a self-test returning **no-fill** rather than `invalid-request`. On an
R8-shrunk build. So shrinking did not break the ad bridge, the storage layer, the settings fetch
or the gate rendering — the build-1010 class of failure did not recur. The remaining dead-end was
this client race, which 1029 fixes.

## 1.2.11 / versionCode 1030 — the spinner screenshots found a loop I had introduced

The very next screenshots after the dead-end analysis showed a **different** symptom: the same
member on `Checking your account…` at 8:27 and again at 8:28, no progress, and — the important
part — **that screen has no button**. The dead-end at least had Retry.

### Cause: my own 1.2.9 heal, fed back through the auth listener

```
fetchRole → healSession → supabase.auth.refreshSession()
        ↓ emits TOKEN_REFRESHED with a NEW Session object
onAuthStateChange → "the session object changed" → setRoleSettled(false) → resolveRole()
        ↓ the previous probe is now superseded (resolveSeq bumped) and returns without settling
fetchRole → healSession → refreshSession() → …
```

`refreshSession()` is not side-effect-free: it emits auth events. 1.2.8 only called
`getSession()`, which does not — which is exactly why this did not appear before 1.2.9, and why
**1029 still carries it**. `roleSettled` never becomes true, so the gate sits on the spinner and
the member has no way out short of force-stopping the app.

### Four closures, so the loop cannot re-open through any of them

1. **Heal events are recognised and ignored.** `healSession` records `authHealAt` /
   `authHealInProgress`; the listener returns (after storing the session) on any event inside a
   1.5 s window — our own repair is not a new sign-in.
2. **One probe per member.** `probeUid` holds the uid whose probe is running; a session change for
   that same uid while it runs is absorbed instead of restarting it. `resolveRole` clears it in a
   `finally`, and `refreshRole` (the Retry button) clears it first, so a deliberate retry can never
   be ignored.
3. **Token churn is capped.** `MAX_HEAL_REFRESHES = 1` per probe — a refresh that did not help will
   not be repeated, and `healSession(step, foreign, allowRefresh)` will not call `refreshSession()`
   at all when it is not allowed.
4. **The probe has a deadline.** `PROBE_BUDGET_MS = 11000`: past it, `fetchRole` returns
   `unknown`, which routes to the 📶 screen with Retry rather than an endless wait.

And the belt that makes the whole class of bug unrecoverable-proof: **the spinner screen now
renders `Retry` + `Sign out` after 12 s**, prints `Signed in as … (id …)` like the other two, so no
possible provider state can leave a member staring at a spinner with no action. `tsc` also caught a
TDZ hazard while wiring this (`staleGate` referenced by the effect's dependency array before its
declaration) — the declaration now precedes the effect.

Five new smoke guards reproduce each closure (heal-aware listener, single probe, budget+cap, Retry
bypass, spinner buttons) — **393 passed / 0 failed**, `tsc --noEmit` clean, web export with 0
native-ad leaks.

### What this means for the builds you have

| build | dead-end fixed | loop fixed | status |
| --- | --- | --- | --- |
| 1027 (live) | ❌ | ❌ | published; members can hit either screen |
| 1029 | ✅ | ❌ | **built, must NOT be uploaded** |
| **1030** | ✅ | ✅ | upload this one |

Until 1030 reaches a phone, a member stuck on either screen gets in by **force-stopping the app and
reopening it** — the role cache then routes them straight in (that is why the problem looked
intermittent: anyone who had once been in is cached).

### The 9:55 screenshot: the app did its job — the API gateway did not (root cause)

The side-loaded 1030 reached the member: the stuck screen showed **Retry + Sign out** and
`Signed in as mglover961994@gmail.com (id 787a4ab9…)`. The safety net worked — the probe could not
resolve. Probing production with the app's own exact call:

* `auth.users` has the member, confirmed, with a recent sign-in; `app_accounts` links them as
  **seeker**. (The `787a4ab9-552c-…` "proof" uid in earlier notes was a misread of the screen's
  truncated `787a4ab9…` — the real uid is `787a4ab9-cf1a-4b6c-9996-c050e11aa503`. Verified.)
* Running `resolve_current_member_role(p_expected_uid => <real uid>)` **as the `authenticated`
  role with the member's own JWT claims** returns `member/seeker`.
* `app_accounts` has RLS enabled with ZERO policies — the SECURITY DEFINER RPC is the only path
  through which the gate can ever answer. One callable function is a single point of failure.
* The 30 Dec migration changed that function's signature (`()` → `(uuid)`) and was applied through
  the raw Management-API SQL endpoint, which — unlike the dashboard SQL editor — does **not**
  notify PostgREST. The API gateway kept serving the old catalog, so every
  `POST /rest/v1/rpc/resolve_current_member_role` from a phone failed with `PGRST202`: no client
  build could have fixed it. Fresh sign-ins dead-ended while already-cached installs sailed past
  the gate on the role cache — which is exactly why it looked intermittent.

**Cleared server-side**: `pg_notify('pgrst', 'reload schema')` was issued against the project.
Retry on the already side-loaded 1030 should open with no reinstall and no version change.

**Second 1.2.11 / 1030 build (same versionCode — side-load only), so the class can never recur
invisible:**

* `markProbeFailure(...)` records every failure class (server error code, network, server status,
  timeout) and both waiting screens print `Last check: …` — a field screenshot is now a diagnosis.
  (GoTrue's postgres audit log is disabled, so the server keeps no diary; the screen is the log.)
* An **expired access token is refreshed BEFORE the probe starts** — this member's session had
  never refreshed once since the 16:23 sign-in, eleven hours before the screenshot, so every probe
  was throwing a dead token at the API.
* A refresh rejected by our own auth server now clears the stored session **unconditionally** with
  `scope: 'local'` (previously only for "foreign" identities), so an owner of a dead token lands on
  the sign-in form instead of a Retry that can never succeed.

Smoke suite: 396 assertions (three new ones pin all of the above).

### THE GATE IS REMOVED (owner directive 31 Dec): sign-in resolves, cache opens

After the tripwire proved the app was *discarding correct answers*, the owner asked for the
waiting system to be removed outright — so it is gone, for seekers and recruiters alike:

* `signIn()` now performs the role check **as part of the button press** (the one-probe path
  that was always the reliable "Retry"), and returns the confirmed role. Failure throws a
  concrete message onto the still-visible form (`Could not confirm your role (server: …)` /
  `no member record yet`) — never a screen that waits.
* Cold start is **cache-first**: a restored session opens instantly with the last confirmed
  role (every successful sign-in caches it), then `reconcile()` re-verifies against the
  server in the background — repointing the dashboard if the role genuinely changed and
  dropping a login whose profile row has since been deleted. Strict routing survives: the
  one-frame BootView only ever shows *before* a confirmed answer exists, and the app's
  contract is now "settle or drop the session locally" — a stuck screen is not a reachable
  state.
* Auto drops always use `signOut({ scope: 'local' })`: the **server session is never killed**
  by a flaky network; only this device's stale copy is cleared, so the next sign-in is clean.
* Deleted UI: "Checking your account…" + 12 s Retry/Sign-out pair, the 📶 offline screen,
  the ⚠️ "No member record" dead-end, `SignInAccountLine`, `ProbeNote`, `RoleRecoveryButtons`,
  and the `roleError` branch in `(tabs)/_layout.tsx`.
* Smoke suite rewritten: 5 gate-era guards replaced, 4 gate-free contract guards added
  (401 total) — including "no file may contain 'Checking your account'" again.

### Proof at last, from the database tripwire — and the double-probe dedupe (third 1030 build)

A temporary logging wrapper was placed around `resolve_current_member_role` in production
(table `public.diag_role_probe`, added 30 Dec, REMOVE AFTER DIAGNOSIS:
`drop function public.resolve_current_member_role(uuid); alter function public.resolve_current_member_role_inner(uuid) rename to resolve_current_member_role; drop table public.diag_role_probe;`).
It captured the member device's own requests:

* 17:50:54.737764 → member/seeker
* 17:50:54.737842 → member/seeker   ← the SAME request twice, **78 microseconds apart**
* 17:51:35 → member/seeker
* 17:52:12 → member/seeker

Every answer correct, every answer instant, every uid matched — **so the stuck screen was the
app discarding a right answer, not the server failing to give one.** The double 78 µs call is
the smoking gun: cold start fires `resolveRole` from BOTH the bootstrap `getSession()` path and
the auth-event path; the one-probe guard lived only in the listener, so both probes ran,
superseded each other via `resolveSeq`, and both correct results were dropped. Retry succeeded
because it is the only path that runs exactly one probe.

Fix in `resolveRole` (still versionCode 1030): the dedupe check moved to the function ENTRY,
BEFORE the `resolveSeq` bump (superseding-without-replacing is the poison), the `probeUid` claim
happens before any `await` (including the token pre-refresh), and every early return releases
the claim. One new smoke guard pins the ordering (397 total).

### 1030 was rebuilt (same versionCode — nothing uploaded yet)

Final build = run **`52814839204`** (gate-free, merged as PR #122): bundle artifact
**18268274792** (upload), apk **18267773784** (side-load), mapping 18268294521; the
entry-dedupe build `52807788707` (18267015558/18267045015/18266641614) is superseded;
the second build (`52794189130`: 18260072307 / 18258699927 / 18259822703) is superseded. CI prints
"Play will NOT show the deobfuscation warning for this bundle". The earlier 1030 run
`52783130337` (bundle 18256142098) is superseded — its APK is the one the member side-loaded at
9:55, which is what proved the spinner fallback works; only the server-side cache reload was
missing. Retry after that reload opened the app, closing the field investigation.

### Correction (same day): the schema-cache story was incomplete — the backend cause was the 1-hour token

The `pgrst_ddl_watch` event trigger exists on this project, so PostgREST **auto-reloads** its
schema cache on DDL. That means my `PGRST202`-stale-cache explanation was probably wrong: the
function was almost always visible to the gateway. The `pg_notify` reload did no harm, but the
reason "Retry opened it" was almost certainly that by the time the member tapped Retry,
supabase-js had finished refreshing the token in the background — i.e. a **transient expired-token
race**, not a dead gateway.

Evidence from the auth schema on 30 Dec:
* `jwt_exp` was **3600 s (1 h)** with refresh-token rotation ON and `security_refresh_token_reuse_interval` = **10 s**.
* A member whose saved access token is past 1 h opens the app → the FIRST auto role probe fires while
  the token is still dead → `auth.uid()` is null → `unauthenticated` → the probe returns `unknown` →
  the waiting screen. A moment later supabase-js refreshes, so Retry (or the second attempt) works.
  That is exactly the "correct account, stuck screen" the user kept seeing.
* The recruiter `divakar.reddy@nutrova.com` had **0 live refresh tokens** — a rotation/reuse race can
  silently revoke a session, and a client with a 10 s reuse grace is more likely to trip it.

**Backend fix applied (no build required):** `jwt_exp` 3600 → **86400 (24 h)** and
`security_refresh_token_reuse_interval` 10 → **120 s**. Fewer cold starts hit an expired token, and a
legitimate background refresh is no longer mistaken for token reuse. The rebuilt 1030 ALSO refreshes an
expired token before the first probe and prints `Last check: …`, so a correct login opens on the first
try instead of needing a manual Retry.

The SQL/RLS is confirmed sound and is NOT the cause: `resolve_current_member_role` is a single
`SECURITY DEFINER` overload owned by `postgres`, so it bypasses the (enabled, zero-policy) RLS on
`app_accounts`/`app_admins` entirely; direct execution as `authenticated` with the member's real JWT
claims returns `member/seeker` every time.

## AdMob: the exact console clicks, and why no build is needed any more

**App:** Pharma Jobs Sales (Android) · app id `3240843484` · publisher `3694622521401615` ·
package `in.pharmajobssales.app`.

Root cause of the ad failures — a partner-bidding ad unit is an **exchange object**, not an
inventory slot your own SDK may request. From the same device and build the banner returned
`error-code-invalid-request` (2) for a partner-bidding unit while the Standard unit returned no
fill (2019). Same code, different object type. **Confirm the app first**, then create **Standard**
units.

| # | Console click | Exact value to use |
| --- | --- | --- |
| 1 | Settings → **Apps to confirm** → *Pharma Jobs Sales (Android)* → **Confirm** | Fixes `code 3 "app not served"` on new units. Skip it and every unit below errors. |
| 2 | Grow → Monetize setup → **Create Ad unit** → Banner → name `pharma-banner-anchor-std` | Copy the new `ca-app-pub-3694622521401615/NNNNNNNNNN` |
| 3 | Create Ad unit → **Interstitial** → `pharma-interstitial-apply-std` | Copy that id |
| 4 | Existing **Rewarded** `pharma-rewarded-contact-unlock` | `ca-app-pub-3694622521401615/**5019287070**` — already Standard. 1.2.8 shipped `…5019287023`, which has never existed in the console; that single wrong digit is why contact unlock could not fill. |
| 5 | **Admin → Payment Settings → AdMob ad units** (🔒 → ✏️) → paste all three → Save | `app_settings.commerce.payment.admob` → every app applies it on next launch, and `BannerAd` remounts live when an admin is watching. **No AAB, no Play review.** |

**APPLIED TO PRODUCTION 30 Dec 07:50 UTC** — `payment.admob.rewardedUnitId` is now
`ca-app-pub-3694622521401615/5019287070` (verified live: the other 12 `payment` keys, the Razorpay
key id and all four plans are untouched). Banner and interstitial were deliberately left empty so
they keep the compiled fallback until the Standard units exist. **This took effect on every
installed build (1021, 1022) on its next launch** — no upload, no review. Revert in-app:
Admin → Payment Settings → 🔒 → ✏️ → clear → Save.

Do **not** paste the `pharma-banner-anchor` / `pharma-interstitial-apply` ids from the **Partner
bidding** tab — those are the objects that produced the invalid-request loop. They are still the
compiled fallbacks on purpose: if the database is unreachable, an honest `error 2` that the app
translates into "this unit is not a Standard ad unit" beats silently serving Google's test
inventory. The admin screen's "Where that id comes from" panel repeats this.

Test before shipping real impressions: Settings → **AdMob → Test tools → Add a test device** with
the device ID printed in logcat. A test device is the only way to see fill on a brand-new unit.

## 1025 re-measured the deobfuscation fix: R8 runs, AGP still does not embed the mapping

`enable_r8=on`, versionCode 1025, run 52706611539 — success in 16m, and the rewritten probe
(Python `zipfile`, so "no entry" can no longer be confused with "unzip misbehaved") reported:

    gradle ran minifyReleaseWithR8 1 time(s)
    AAB entries matching 'mapping': NONE
    mapping.txt saved for manual upload (41,948,534 bytes)
    expo-release-bundle.aab ready (49,942,543 bytes)

**⚠️ THAT CONCLUSION WAS A BROKEN PROBE, NOT A BUILD RESULT.** Every
"no app-mapping.txt in the AAB" line above came from this check:

    hits = [n for n in names if 'mapping' in n.lower()]
    if any('app-mapping.txt' in n for n in hits): ...

`base/META-INF/com/android/build/gradle/app-mapping.txt` is the **AGP 3–7** entry name. This
project builds on AGP 8.11, which embeds the mapping as
`BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map` — a name containing no
substring "mapping" at all. So 1023, 1025 and 1026 printed `NONE` whether or not the mapping was
inside, and "enable_r8=on does not clear Play's warning" was never actually observed. The probe
now checks both exact paths, prints every `BUNDLE-METADATA/` entry with its size, and only warns
"nothing embedded" when the archive genuinely has no known deobfuscation entry — so a future
rename shows up as an unknown entry instead of hiding behind `NONE`.

Two things learned, both worth having.
 `1 time(s)` is the PR #97 gate working: R8 runs exactly
once, for `:app`, and no library subproject is shrunk (1023's first death was
`:react-native-svg:minifyReleaseWithR8`). And shrinking is real — the bundle is ~4.6 MB smaller
than 1024's. But the AAB still carries no `app-mapping.txt`, so uploading it would not silence
Play's notice. AGP decides whether the bundle embeds the mapping while **creating the variant**;
`ci-signing.gradle` flips `minifyEnabled` in `afterEvaluate`, which is after that decision. The
fix is either to move the switch before variant creation, or to insert the mapping entry into the
finished AAB and re-sign it with the CI keystore (`apksigner verify` mandatory). Nothing about 1024
depends on either, and the notice stays cosmetic while nothing is renamed.

**Done — the first option, in CI.** When `enable_r8=on`, the stamping step now patches the freshly
generated `mobile/android/app/build.gradle` *before Gradle starts*: `minifyEnabled true // CI
enable_r8=on`, plus `new File(rootDir.parentFile, 'ci-r8-keep.pro').absolutePath` appended to `:app`'s
own `proguardFiles`. Only `:app` is edited, so libraries stay out of the shrinker. The
`afterEvaluate` block remains the R8-off enforcer and a fallback if the template changes shape, and
the `enable_r8=off` output is unchanged. Verified offline: extracted the block from the parsed YAML,
ran it against the real generated `build.gradle` — both needles matched, result is valid Groovy. Two
guards now sit in smoke: the stamp strings exist, and the stamp step declares `ENABLE_R8` (the first
draft read a variable that step never had, which would have made the whole experiment a silent
no-op — the same class of bug as PR #96). Run **1026** with `enable_r8=on` is the measurement; it
stays a measurement until its APK is side-load tested. 1025 must not be uploaded: an R8-shrunk build is side-load tested on a device first —
that is the entire build-1010 lesson.

## 1027 ANSWERED IT: the AAB does carry the mapping, and Play's warning goes away

Run **52713936634** — `main = 7570413`, dispatch `version_code=1027 enable_r8=on`, success in
19m. With the corrected probe:

    AAB deobfuscation entries: ['BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map']
    deobfuscation file embedded: …/proguard.map (41,948,534 bytes)
    Play will NOT show the deobfuscation warning for this bundle
    gradle ran minifyReleaseWithR8 1 time(s)
    expo-release-bundle.aab ready (49,942,548 bytes)
    expo-release.apk ready (69,250,765 bytes)

Everything the afterEvaluate path was suspected of missing was in fact embedded all along —
1023, 1025 and 1026 almost certainly were too, and the probe simply could not see the AGP 8 entry
name. The `afterEvaluate` → pre-build stamp change (#107) is still the right hardening: it makes
`:app` minify at variant creation instead of relying on a late DSL write, and it keeps libraries
out of the shrinker (1023's original death was `:react-native-svg:minifyReleaseWithR8`).

The bundle also now proves what else rides in there: `BUNDLE-METADATA/com.android.tools/r8.json`
and `com.android.tools.build.profiles/baseline.prof` — and shrinking saved **4,576,780 B** versus
the R8-off 1024 build (49,942,548 B vs 54,519,328 B).

### Which build to upload

| | 1024 | 1027 |
| --- | --- | --- |
| login dead-end fix | ✅ | ✅ |
| `p_expected_uid` probe + session `iss` filter | ✅ | ✅ |
| one-sided issuer rule (`*.supabase.co` only) | ❌ | ✅ |
| compiled rewarded unit `…/5019287070` | ✅ | ✅ |
| R8 shrinking | off | on, `-dontobfuscate` |
| Play deobfuscation warning | shows | **does not show** |
| bundle size | 54,519,328 B | 49,942,548 B |
| device-tested | the pipeline is the one every previous release used | **not yet — side-load first** |

1027 is the better release **if** its APK passes the device check that build 1010 taught us:
install `expo-release.apk` from run 52713936634 (artifact 18226259202) and walk launch → sign-in →
job detail → post a vacancy → raise a ticket, watching `adb logcat` for
`ClassNotFoundException` / `NoSuchMethodError` / `Failed to create an instance of`. Anything
wrong and the answer is simply to upload 1024 instead: same fixes, no shrinking, warning shown but
cosmetic (nothing is renamed, so stacks are already readable).

## Play's "no deobfuscation file associated with this App Bundle" warning (1021)

**It is a warning, not an error.** It does not block rollout, review or payments, and
today it is technically vacuous: the CI build runs with `minifyEnabled = false`, so
nothing in the app is obfuscated and there is no name mapping for anyone to need. Crash
stacks from Play vitals arrive already readable.

Why it appears anyway: AGP embeds `app-mapping.txt` inside the AAB
(`base/META-INF/com/android/build/gradle/app-mapping.txt`) **only when R8 runs**. No R8 →
no mapping → Play prints the notice on every release page.

### Fixed for the next update, without re-risking build 1010

R8 was disabled for a hard reason: enabling it produced an instant on-device crash,
`Failed to create an instance of androidx.work.impl.WorkDatabase` — Room/WorkManager
resolve classes **by name**, and R8 renamed them. That failure is *obfuscation*, not
shrinking, so the workflow now exposes an **`enable_r8` choice (default `off`)** which,
when set to `on`, runs R8 with `mobile/ci-r8-keep.pro`:

  • `-dontobfuscate` and `-dontoptimize` → class and member names are preserved, so the
    1010 crash mode cannot return, while code shrinking still removes unused classes;
  • explicit keeps for `androidx.work`, `androidx.room` (+ generated `*_Database` /
    `*_Impl`), `androidx.startup`, React Native/Hermes, Reanimated, AdMob, Razorpay,
    Expo modules;
  • `shrinkResources` stays **false** in both modes, because resource-id reflection is
    the other classic R8 breakage and it is not needed to silence this warning.

Result with `enable_r8=on`: smaller AAB, a mapping file embedded in the bundle (warning
gone), plus a `r8-mapping` artifact if you ever prefer attaching it manually from the
bundle row's ⋮ menu. The job also prints either
`deobfuscation file embedded in AAB` or a warning saying the AAB has none, so the Console
behaviour is predictable before uploading.

### Protocol before shipping an R8 build

Do **not** upload an `enable_r8=on` AAB straight to Play:

1. dispatch with `enable_r8=on`,
2. side-load the **APK** from that run on a real phone,
3. launch, sign in, open Jobs → job detail, post a vacancy, raise a ticket, and confirm
   no instant crash and no missing-activity error (that is exactly how 1010 announced
   itself),
4. only then upload the AAB as the next version code.

## 1030 rebuild: the five Recruiter / Admin fixes (owner ask)

Login work was accepted in the field ("It's good login system now"), then the owner reported five
Recruiter/Admin problems. All five are fixed here and **must be rebuilt into the same versionCode
1030** (standing instruction: no new version code while Play still runs 1027).

**1 · Candidates list — the sent request now blinks.**
`src/app/candidates.tsx`: the chip that replaces "🔒 Request Contact via Admin" used to sit there
looking like a finished button, so recruiters never came back for the status. It is now an
`Animated.createAnimatedComponent(TouchableOpacity)` driven by an `Animated.loop` (opacity
1 → 0.42, scale 1 → 1.035, 600 ms each way) while `requested.length > 0`, and a `refreshTick`
bumped in `load()` restarts the pulse on every focus and every pull-to-refresh. The un-requested
button never moves, so nothing pulses that is not waiting on Admin.

**2 · My Vacancies → "Pending Approval" was empty right after posting (the real bug).**
`list_app_sync_records('pending_jobs')` shows a submission back to a member only when an
`app_accounts` row for `auth.uid()` matched `payload->>'mobile'` **or** `payload->>'email'`.
`post-vacancy.tsx` never wrote `mobile` (only `phone`), and `email` on a vacancy is the *company HR*
address — so the poster's own list came back empty until Admin acted. Fixed on both sides:

* the payload now also carries `mobile: form.phone.replace(/\D/g, '').slice(-10)`;
* the SQL owner match additionally accepts `payload->>'phone'` (and an empty number/email can never
  match, because `app_accounts.mobile` is `NOT NULL` with a 10-digit check and the email side is
  wrapped in `nullif(..., '')`). Verified against production data: the predicate resolves exactly
  one member per vacancy — the poster — and matches nobody on the Admin-posted listing.

Both functions were applied to production and are **byte-identical to `supabase/schema.sql`**
(`md5(prosrc)` = `8b45f05b…` / `0b5b54d4…`), `authenticated` EXECUTE intact, followed by
`pg_notify('pgrst','reload schema')`.

**3 · A recruiter is never locked out of their own vacancy.**
`src/app/job/[id].tsx`: `revealedNow` / `contactVisible` / `companyVisible` gained an `isOwner` term,
computed from the signed-in account's mobile (last 10 digits) and email against the job's
`phone`/`email` — the same identity rule the server uses. No daily cap, no "Company hidden", no
ad/reward unlock for the person who wrote the listing. Ownership deliberately does **not** read the
role flag, so it cannot be spoofed by role data.

**4 · Delete for a recruiter's own vacancies.**
`src/app/recruiter-vacancies.tsx`: both tabs carry a 🗑 Delete action behind a confirm dialog
(`style: 'destructive'`). The pending card also prints the poster's own hiring contact back to them
("Your hiring contact: …"), since that is their data. Server side, `delete_app_sync_record` now
accepts `pending_jobs` for the owner, and `jobs` **only** when the member's mobile matches the
record's `mobile`/`phone` (`v_owns_number`) — a shared company HR email must not let one member wipe
another member's live listing. Admin rights are unchanged; other members still get `false`.

**5 · Admin console no longer mounts a test banner.**
`src/app/admin/settings.tsx`: the "Run banner self-test on this device" button, the
`<BannerAd force testID="banner-admin-selftest">` mount and its readout are gone, together with the
`BannerAd` / `adCodeLabel` / `explainAdError` / `getLastBannerAttempt` imports they needed. The card
still answers the only question it exists for — build, native module, live unit id and where that id
came from — plus the policy warning. `admin/settings.tsx` was added to the smoke list of screens that
must stay banner-free, so the test ad cannot creep back.

**6 · Admin approval cards open the whole vacancy before a decision.**
`src/app/admin/approvals.tsx`: each pending-vacancy card header is tappable (`approval-card-<id>`) and
expands into `DetailGroup`s — role, company, division, job type, experience, CTC, qualification,
vacancies, location, skills, perks, target roles, description — plus the hiring contact that goes
live on approval and a line stating what Approve/Reject actually do. Approve and Reject stay in their
own row *after* the expandable block, so reading details never triggers a decision.

Verification: `npx tsc --noEmit` clean · `node tools/smoke/run.mts` **419 passed, 0 failed** (18 new
guards, 2 stale self-test guards rewritten into "no self-test on the console" contracts) ·
`npx expo export --platform web` exports every route.

Next step (owner): dispatch the rebuild, side-load the new APK first, and only then upload the AAB as
1.2.11 / 1030 with the updated notes in `android/PLAY_STORE_LISTING.md` §1.

## 1.2.12 / versionCode 1031 — because Play burned 1030

Play Console shows **1030 (1.2.11) released to Closed testing – Alpha on 31 Dec 1:06 AM**
(1 version code, 19,830 supported devices). That rollout came from an **older** 1030 build — the
gate-free sign-in one — so it carries **neither** PR #125's five Recruiter/Admin fixes **nor** PR
#126's three fixes. A published version code can never be reused, no matter whether the release is
later stopped or removed, so:

- `app.json` → `"version": "1.2.12"`, `"versionCode": 1031`; `src/lib/theme.ts` → `APP_VERSION = '1.2.12'`.
- The two AABs CI stamped 1030 today (runs `52896934971`, `52899553549`) are **side-load only** — they
  install fine over the existing 1030 because the signing certificate is the restored one from run
  `50867168041`, but Play will reject them as an upload.
- Smoke now pins the identity pair (1.2.12 / 1031) **and** asserts the version code is strictly above
  the one already rolled out (1030), so a future bump cannot silently regress below it.
- Release notes were rewritten as the **delta from the 1030 build testers actually hold** — the profile
  warning truth-fix, apply-with-reveal in one tap, and the recruiter list/detail actions — instead of
  re-announcing sign-in. §1 of `android/PLAY_STORE_LISTING.md` carries the old 1030 notes inside a
  collapsed block for the record.

Verification: `npx tsc --noEmit` clean · `node tools/smoke/run.mts` **470 passed, 0 failed** ·
`npx expo export --platform web` exports every route.

Next step (owner): dispatch `build-expo-aab.yml` with `version_code=1031`, `enable_r8=on`; side-load
that APK first (three fixes + the five earlier ones), then upload **that** AAB to
Closed testing – Alpha with the **1031 / 1.2.12** notes.
