# Google Play Store — Listing & Publish Package

> Pharma Jobs Sales — The MR to NSM Jobs Network
> Prepared for Play Console submission. Production domain confirmed:
> `pharmajobssales.in` · package `in.pharmajobssales.app` (both final).

Related setup guide: [`android/README.md`](README.md) (TWA build, Play Billing, asset links).

---

## 0. Decisions & prerequisites

| Item | Status | Notes |
|---|---|---|
| Production domain | ✅ **Purchased `pharmajobssales.in`** (GoDaddy) | Do **not** change DNS of `medrepconnect.in` (protects MedRep Connect Pro). Next: attach `pharmajobssales.in` to Netlify + point **its own** DNS there. |
| Android package name | ✅ **Confirmed `in.pharmajobssales.app`** (permanent after publish) | Already written into `public/twa-manifest.json` + `public/.well-known/assetlinks.json`. |
| Google Play Console | ✅ **Account ready** — MedRep Connect Pro is **live in Production** | Account already released an app → **exempt from the 12-tester/14-day closed test**. Pharma Jobs Sales can go to Production directly (after listing forms + policy checks). |
| Netlify site | ✅ **`pharmajobssales.in` is live** on the mrnew site | Verified serving `/privacy-policy.html` (with the Google AdMob section), `/app-ads.txt` (publisher row) and `/account-deletion.html`. |
| Supabase Auth redirects | ✅ **Verified 2026-12-28** via connector | Allow list already contains `https://pharmajobssales.in`, `https://pharmajobssales.in/**`, `https://mrnew.netlify.app/**` and `https://deploy-preview-*--mrnew.netlify.app/**`. Google sign-in provider is enabled; email sign-in enabled, phone sign-in disabled. ⚠️ **Site URL is still `https://mrnew.netlify.app`** — it only sets the base for auth email links, so it is cosmetic, but flip it to `https://pharmajobssales.in` when convenient (Authentication → Sign In / Up → URL configuration). |
| Signing keystore | ✅ **Generated and reused** | `android.keystore` (alias `android`) is restored by CI from the run recorded in `.github/aab-keystore-run-id`, so every build from 1008 to 1019 carries the same certificate — that is what lets Play accept a new AAB as an update. Never regenerate; never commit. |
| Upload state | ✅ Builds **1008 → 1017** reached Play · **1018 built but never uploaded** · **1019 (`1.2.5`) = current target** | 1018 predates the ₹30/₹77 fallback fix, the Unlimited quota label and the prepaid billing disclosure. CI annotation for 1019: `versionCode=1019 (explicit dispatch override)`. |

---

## 1. Store listing copy (paste-ready)

### App title (max 30 characters — Play Console hard limit)
```
Pharma Jobs Sales
```
(17 characters. Alternative within 30: `Pharma Jobs Sales — MR to NSM` = 29.
The full tagline `The MR to NSM Jobs Network` lives in the full description.)

### Short description (max 80 characters)
```
Verified pharma jobs Trainee MR to NSM. Apply, unlock contacts, hire fast.
```
(76 characters)

### Full description (max 4000 characters)
```
Pharma Jobs Sales — The MR to NSM Jobs Network. Since 2026.

Find verified pharma field-force vacancies across India: Trainee MR, Field MR, Senior MR, ASM, RSM, ZSM and NSM roles. Built for job seekers and recruiters in pharmaceutical sales.

FOR JOB SEEKERS
• Browse verified vacancies with HQ, city, state, experience, CTC and qualification filters
• Save jobs and apply in one tap
• Free plan: 3 daily full-contact unlocks through sponsored ads, plus 7 extra jobs per day
• Starter ₹30 for 30 days: hiring phone number and email open directly, no ads while browsing vacancies and no ads to reveal contacts, Call and WhatsApp buttons on listings
• Pro ₹77 for 90 days: the same direct contact access, the value pick for an urgent or heavy daily search
• Both plans are one-time prepaid purchases — nothing is charged again automatically
• AI Assistant for resume, interview, salary and career guidance, included for every plan
• Paid plans remove browsing and contact-reveal ads; Apply Now still shows one sponsored ad
• Google or mobile/email login — stay logged in until you log out

FOR RECRUITERS
• Post vacancies free — every listing goes live only after Admin verification by M Divakar Reddy (App Founder)
• Hiring contact details (Manager / RBM / ZSM / HR) shown to candidates only after unlock rules
• Anonymous candidate directory: see job-fit data without candidate names, mobile numbers or email IDs
• Candidate contact requests go through Admin review and candidate consent

TRUST & SAFETY
• Every member-submitted vacancy is personally verified before going LIVE
• Privacy-first candidate profiles and masked recruiter contacts
• Clear plans, transparent pricing and a full privacy policy inside the app

Download Pharma Jobs Sales and build winning pharma teams — faster.
```
(~1,600 characters — safe under the 4,000 limit)

### Keywords / ASO terms
`pharma jobs, medical representative job, MR job, ASM job, RSM, ZSM, NSM, pharma vacancy, field sales job, pharma sales, medical sales India`

---

### Release notes — paste-ready (Play hard limit: 500 characters per language)

Release notes describe **only the delta the tester can feel**. Do **not** paste the store
description here (the old step in §5 said that — corrected).

**1022 / 1.2.8 — use this one (295 chars):**

```
Sign-in is now more reliable: in rare cases a correct login was rejected with "We couldn't find a member profile for this login". Please update and sign in again — the app opens straight to your feed. Admin payment and ad settings improved. Your plan, saved jobs and applications are unaffected.
```

**Short variant (142 chars)** if you want the note to stay minimal:

```
Fixed: rare sign-in failure for correct logins. Improved Admin payment and ad settings. Your plan, saved jobs and applications are unaffected.
```

**Internal/admin-facing wording (175 chars)** — never paste this into Play, it names internals:

```
Login race fixed (no_profile false negative after sign-in). AdMob unit IDs and Razorpay key are now editable from Admin without an app update. Ads self-test wording clarified.
```

**1031 / 1.2.12 — USE THIS ONE (490 chars, Play limit 500).** Written as the delta from the
1030 build alpha testers actually hold (gate-free sign-in only), so it does not re-announce sign-in:

```
Job Seekers: the “Complete your profile” warning is accurate now — it names exactly what is missing and clears once you save; Apply unlocks in the same tap as the contact reveal (one real ad, or your plan’s included reveal). Recruiters: your own listings never hide their contact from you, you can edit or delete a vacancy you posted, new posts show in Pending Approval at once, and a sent contact request blinks until checked. Admin: approval cards open the full vacancy before you decide.
```

**1031 / 1.2.12 — short variant (260 chars):**

```
Apply now unlocks with the contact reveal, in one tap, and the profile warning is accurate — it names what is missing. Recruiters can edit or delete their own vacancies, new posts reach Pending Approval at once, and a sent contact request blinks until checked.
```

**1031 / 1.2.12 — minimal variant (200 chars):**

```
Profile warning fixed: it names exactly what is missing and clears once filled. Apply unlocks with the contact reveal. Recruiters can edit or delete their own vacancies and see LIVE vs Pending status.
```

<details>
<summary><b>1030 / 1.2.11 — ALREADY ROLLED OUT to Closed testing – Alpha on 31 Dec 1:06 AM (keep for the record; the code cannot be reused)</b></summary>

**1030 / 1.2.11 — the note that went with that release (452 chars, Play limit 500):**

```
Sign-in opens straight on your dashboard — no “Checking your account…” wait. Job Seekers: the “Complete your profile” warning is accurate, names exactly what is missing and clears once filled; Apply unlocks only after you reveal the hiring contact (one real ad or your plan). Recruiters: your vacancy shows in Pending Approval at once, LIVE or PENDING is clear, you can edit or delete your own listings, and a sent contact request blinks until checked.
```

**1030 / 1.2.11 — short variant (266 chars):**

```
Sign-in is instant. The “Complete your profile” warning is now accurate and lists exactly what is missing. Apply unlocks after you reveal the hiring contact — one real ad or your plan. Recruiters can edit or delete their own vacancies and see LIVE vs Pending status.
```

**1030 / 1.2.11 — minimal variant (180 chars):**

```
Fixed: profile warning no longer sticks and names what is missing. Apply opens after the contact is revealed. Recruiters can edit or delete their own vacancies. Sign-in is instant.
```

</details>

Rules these notes follow: describe only what a member can feel, never name internals (no RPC, table,
PostgREST or version-code talk), no promises the build does not keep — and never claim a field the
app does not collect (the profile warning lists only fields My Profile actually asks for).

**1029 / 1.2.10 — SUPERSEDED (built, never uploaded):**

```
Sign-in fixed properly: a small number of members were shown "no member record is attached to this
sign-in" even though their account was correct. The app now re-checks your account instead of
stopping, and rewards for unlocking contact details load correctly. If a login ever needs
attention, the screen shows which account you are signed in as. Your plan, saved jobs and
applications are unaffected.
```

**1029 / 1.2.10 — short variant:**

```
Fixed: some members were wrongly shown "no member record for this sign-in". The app now re-checks your account instead of stopping. Plans, saved jobs and applications are unaffected.
```

**1027 / 1.2.9 (uploaded 30 Dec; 403 chars):**

```
Sign-in is now dependable: in a rare case a correct login was rejected and the screen would not
clear — the app now repairs that session by itself and opens your feed. Rewards for unlocking
contact details now load properly. If a login ever needs attention, the screen shows which account
you are signed in as, so support can fix it in one message. Your plan, saved jobs and applications
are unaffected.
```

**1027 / 1.2.9 — short variant (148 chars):**

```
Fixed: a rare sign-in lock-out after a correct login, and contact-unlock rewards not loading. Your plan, saved jobs and applications are unaffected.
```

Trim to the character count Play shows under the box; both fit. Do not add version numbers,
AdMob ids, Supabase, R8 or keystore words.

**Internal/admin-facing wording (284 chars)** — never paste into Play, it names internals:

```
Login dead-end root-caused to a session token restored from a different Supabase project; the RPC
now answers uid_mismatch / unknown_identity and the client heals the session. Rewarded unit id
corrected. This release is R8-shrunk (-dontobfuscate) with the mapping embedded in the AAB.
```

Rules that keep these notes safe for review:

  • No version codes, SDK names, AdMob unit IDs or key IDs in tester-visible notes.
  • Never promise "no ads" for paying users in one release and show ads in the next — the
    Starter/Pro ad-free promise is on the store listing and in the plan features.
  • Don't write "Google Play payments are now working" while the app is still in closed
    testing; Play reviewers read notes as claims about behaviour.

**Release name field:** leave Play's auto-filled `1022 (1.2.8)` — it is internal-only.
**Language:** add the note for **English (India)**; every other language listed needs one too
before the rollout button unlocks (or set the same English text for them).

---


### 🔴 1027 is live and the login dead-end is STILL happening — root cause found, fixed in 1029

### 🔴 1030 MUST BE REBUILT AGAIN — the three Job Seeker / Recruiter fixes below are NOT in run `52891873019`

| # | Screen | What was wrong / what the new 1030 does |
|---|---|---|
| 1 | Job Seeker → Home + My Profile | The “Complete your profile” warning could not switch off. The completeness engine asked for a separate **Year of passing** field that **no screen in the app has ever collected** (the Profile screen only ever asks for it inside an Education entry), so every fresher was reported missing forever, and Home read the record once per cold start. Now the year is accepted from `education[].year` (or a stored top-level year), the check re-runs on **every focus and on pull-to-refresh**, the Job Seeker account is picked explicitly when a login owns several rows, and the banner lists **exactly** what is empty (`Missing: Fresher or Experienced, Year of passing`) instead of truncating to four with “+N more”. A failed read hides the warning instead of nagging. Nothing new became required. |
| 2 | Job details → Apply | Applying already required the contact to be revealed first, but the prompt was a text message. The CTA itself is now the route: **🔓 Watch Ad to Reveal & Apply** (free) / **🔓 Unlock Contact, then Apply** (plan), one tap plays the real rewarded ad and then continues into the application; **Upgrade Plan** is offered beside it, and the last dead-end “Locked” alert left the screen. Rewarded rewards still have to be EARNED and the plan limit is untouched. |
| 3 | Recruiter → job details / job cards | A recruiter opening a job saw the Job Seeker page. Recruiters now get their own panel: **● LIVE / ● PENDING** status, their real contact-request counts, and **✏️ Edit / 🗂 Manage** — no Apply, no Reveal Contact, no plan buttons. My Vacancies cards gained the same Edit action plus a counts strip, and Edit opens the vacancy form prefilled. |

Server side of fix 3: new `public.update_own_vacancy(text, text, jsonb)` — **deployed to production**
(`zrkkjgxgykpnzeginbpq`) and mirrored into `supabase/schema.sql`. Ownership is the vacancy's own
number against the member's `app_accounts.mobile` (a shared company HR email can never grant an edit),
the field list is a fixed allowlist (`verified` / `posted` / `postedBy` / `id` / `status` are
unreachable), blank values are dropped so an edit cannot erase a field, and a number can only move to
the editor's own account. Verified live in a rolled-back transaction: blank title / blank phone /
non-allowlist keys → `nothing_to_change`, `12345` → `bad_phone`, another member's number →
`not_owner`, a real edit → `ok` with `verified`/`posted`/`postedBy`/`id` preserved and `editedAt`
stamped. Owner ruling: a live edit publishes instantly, **no re-approval**; and **no new count RPC** was
added — applicant numbers are never invented, applications still reach the recruiter directly.

Smoke coverage went 419 → **469 assertions (0 failures)**, including the corrected fresher rule, the
reveal-before-apply gate, and “the recruiter panel contains no Apply / Reveal / plan CTA”.

**🔴 1030 is consumed.** Play Console shows **1030 (1.2.11) released to Closed testing – Alpha on
31 Dec 1:06 AM**, 1 version code, 19,830 supported devices. That upload came from an **older** 1030
build (gate-free sign-in only — it contains neither PR #125's five fixes nor PR #126's three), and a
published version code can never be reused, so **every AAB CI stamped with 1031.** The two 1030 AABs
built today (`18304740110`, `18303110182`) are **side-load only**.

**Build ledger for this delta:** PR **#126 → #130** merged → `main` = `b717c75`; identity bumped to
**1.2.12 / versionCode 1031** (`mobile/app.json`, `src/lib/theme.ts`, smoke-pinned).

**✅ CURRENT BUILD — run `52932690634`** (success, 16m42s, built from `e554547` = `main` after PR
#131, so identity + all three fixes are inside) — **this is the only AAB Play will accept.**

| Artifact | ID | Size | Use |
|---|---|---|---|
| `expo-release-bundle` | **18316522680** | 49,955,660 B | ← **upload this aab (versionCode 1031)** |
| `expo-release-apk` | **18316607460** | 69,280,273 B | side-load verification, never upload |
| `r8-mapping` | **18317351366** | 3,073,843 B zip (41,948,534 B mapping.txt) | crash deobfuscation |

CI annotations: **`versionCode=1031 (explicit dispatch override)`** · `gradle ran minifyReleaseWithR8
1 time(s)` · `deobfuscation file embedded … proguard.map` · **`Play will NOT show the deobfuscation
warning for this bundle`** · keystore restored from run `50867168041` (same certificate as every build
since 1008, so Play treats 1031 as an update to the 1030 alpha, not a new app).

Download both files with:

```bash
gh run download 52932690634 --repo Divakara99/MR-app -n expo-release-apk
gh run download 52932690634 --repo Divakara99/MR-app -n expo-release-bundle
```

**Superseded — versionCode 1030, will be rejected on upload** (use only if you want to side-load):
run `52899553549` (bundle 18304740110 / apk 18303008844 / mapping 18304161304, built from `8edadd4`),
run `52896934971` (bundle 18303110182 / apk 18302332030) and run `52891873019` (the five
Recruiter/Admin fixes without the three from PR #126).

### 🔴 1030 MUST BE REBUILT — the five Recruiter/Admin fixes are in `main` but NOT in run `52814839204`

The bundle below was built before these changes, so **do not upload it any more**. Dispatch a fresh
`version_code=1030` build from current `main` (standing instruction at the time: no new version code) and
side-load the new APK before touching Play.

> ⚠️ **That instruction is now void.** 1030 was rolled out to Closed testing – Alpha on 31 Dec
> 1:06 AM, so the code is permanently consumed and Play rejected the rebuild chain. The live upload
> target is **1031 / 1.2.12** (run `52932690634`) — see the ledger above.

| # | Screen | What was wrong / what the new 1030 does |
|---|---|---|
| 1 | Recruiter → Candidates list | The green "✓ Sent to Admin — tap to see status" chip looked like a finished button. It now **blinks** (pulsing opacity + scale) while any request is pending, and the pulse restarts on every open / pull-to-refresh, so the recruiter is pushed back to check the status. |
| 2 | Recruiter → My Vacancies → Pending Approval | **Bug fixed.** `post-vacancy` sent the poster's number only under `phone`, while `list_app_sync_records('pending_jobs')` matched owners on `payload->>'mobile'` — so after a successful post the recruiter's own list came back empty. The payload now also carries `mobile`, and the SQL owner match accepts `phone`/`email` too (applied to production and verified). A posted vacancy appears immediately. |
| 3 | Job details of a vacancy you posted | A recruiter was locked out of their **own** listing ("🔒 Company hidden", no phone/email). Company and contact details are now always visible to the poster. Ownership is measured from the account mobile/email against the job's phone/email — the same identity rule the server uses — never from the role flag. |
| 4 | Recruiter → My Vacancies | **Delete added** on both tabs: withdraw a submission still awaiting approval, or remove a live listing you posted (confirm dialog, destructive action). Server side `delete_app_sync_record` lets the owner delete `pending_jobs`; a published `jobs` row can only be deleted by the **number** it was posted with, so a shared company HR email cannot wipe another member's live job. |
| 5 | Admin → Settings | The **AdMob banner self-test is removed** — the button, the mounted test banner and its readout. No ad impression is ever requested from the Admin console; the card still reports build / module / live unit id / where that id came from. Smoke now requires `admin/settings.tsx` to stay banner-free. |
| 6 | Admin → Approvals | Every pending-vacancy card is **tappable**: it expands to the whole posting (role, company, division, job type, experience, CTC, qualification, vacancies, location, skills, perks, target roles, description) plus the hiring contact that goes live on approval — read before Approve / Reject. The buttons stay outside the tappable header so nothing fires by accident. |

### ✅ 1030 (`1.2.11`) WAS THE BUILD TO UPLOAD — run `52814839204` (GATE-FREE build) — **it is the one that went to alpha on 31 Dec 1:06 AM, and that is exactly why 1030 is burned**

Owner confirmed on-device (31 Dec): seeker AND recruiter logins open directly on the side-loaded
APK from this run. The temporary `diag_role_probe` table + wrapper function were added to
production for the diagnosis and have since been REMOVED (wrapper dropped, inner function
renamed back to `resolve_current_member_role`, table dropped — one transaction, verified:
1 live function, 0 leftovers, auth_exec=true). Nothing diagnostic remains in production.

Success, `enable_r8=on`, built from `e4d1a39` (all of the second build **plus** the resolveRole
entry-dedupe — the tripwire proved cold start fired two identical role RPCs 78 µs apart and
discarded both correct answers, which is the real "stuck until Retry" mechanism).
Same versionCode 1030 — never uploaded, bumped only for side-load per instruction:

- **`expo-release-bundle` artifact 18268274792** ← upload THIS aab
- `expo-release-apk` artifact **18267773784** (side-load check only, never upload)
- `r8-mapping` artifact 18268294521
- CI annotations: `versionCode=1030`, `minifyReleaseWithR8 1 time(s)`,
  `deobfuscation file embedded … proguard.map` → **Play warning stays cleared**

This build removes the waiting-gate system entirely (owner directive): role resolves inside
`signIn()`, cold start opens cache-first, no "Checking your account…"/Retry/dead-end screen
exists for seeker or recruiter.

Superseded (reference only): run `52807788707` (bundle 18267015558, apk 18267045015,
mapping 18266641614) and run `52794189130` (bundle 18260072307, apk 18258699927,
mapping 18259822703).
- CI annotations: `versionCode=1030`, `gradle ran minifyReleaseWithR8 1 time(s)`,
  `deobfuscation file embedded: BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map`
  → **"Play will NOT show the deobfuscation warning for this bundle"**

**Superseded (reference only):** first 1030 — run `52783130337`, bundle artifact 18256142098,
apk artifact 18256002404, mapping artifact 18256153865. Its APK WAS side-load tested on the
member device (the 9:55 screenshot proves the spinner buttons + identity line work); the rebuild
adds only the diagnostics/token preflight on top. Side-load the NEW apk before uploading the NEW aab.

Context for the ledger (corrected same day): the field "stuck on Checking" reports were NOT a
gateway problem — `pgrst_ddl_watch` auto-reloads PostgREST on DDL, so the PGRST202 theory is out.
The real backend fragility was **auth session config**: `jwt_exp` was 3600 s (1 h) with rotation on
and a 10 s refresh-token reuse grace, so any cold start after an hour probed the role with a dead
token → `unknown` → waiting screen; the background refresh that finished moments later is why
Retry worked. Applied server-side (no build): `jwt_exp` → 86400 s (24 h), reuse grace → 120 s.
The `pg_notify('pgrst','reload schema')` reload was harmless. SQL/RLS confirmed sound: single
`SECURITY DEFINER` overload (postgres-owned) bypasses RLS and answers `member/seeker` live.

Release notes: paste the **1031 / 1.2.12** block from §1 (490 chars, short 260, minimal 200).

### 🔴 1029 is built but DO NOT UPLOAD IT — it still has the self-restarting role probe

**1029 — run `52749768688` (success, built from `7368c99`, `enable_r8=on`)** fixed the dead-end, but the
same screenshots exposed a second bug that 1029 carries: `healSession()` calls
`supabase.auth.refreshSession()`, which emits `TOKEN_REFRESHED` with a *new* Session object; the
auth listener treated that as a new sign-in and restarted the probe, which healed again → loop.
`roleSettled` never turns true, and the only gate screen without a button —
"Checking your account…" — is where members stall (two screenshots, 8:27 and 8:28, one minute
apart, no progress). 1030 closes it. Keep the 1029 artifacts for reference only:
· `expo-release-bundle` artifact 18242436032 (`.aab` 49,942,909 B) → **do not upload**
· `expo-release-apk` artifact 18242750249 (side-load only, never upload)
· `r8-mapping` artifact 18241737006
· CI confirms both things that matter: `versionCode=1029`, and `deobfuscation file embedded:
  BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map` → **"Play will NOT show the
  deobfuscation warning for this bundle"**, so the warning stays cleared exactly as it was on 1027.

The screenshots answered it. 1027 printed `Signed in as mglover961994@gmail.com (id 787a4ab9…)` and
`Signed in as divakar.reddy@nutrova.com (id 24370c19…)` on the dead-end — and both uids are
**confirmed, linked, working accounts**: forging their exact tokens against the live RPC returns
`member/seeker` and `member/recruiter`. So the backend is innocent, my "foreign session" theory was
wrong for these members, and the bug is a **client race in my own auth provider**: a null-session
`onAuthStateChange` event discarded the in-flight role lookup, set `role=null`, `roleSettled=true`,
`roleError=false` — the exact state the dead-end renders on — and an object-identity guard then
blocked the refetch that would have repaired it. That is also why **Retry always worked**.

1029 fixes it in four layers (unsettled-not-definitive on no session, `INITIAL_SESSION` ignored, a
null event re-verified with `getSession()` before it can discard a lookup, `roleUid` required to
match the signed-in uid) and 7 new smoke guards reproduce the race. Same R8 configuration as 1027,
so the deobfuscation warning stays cleared. **Upload 1029.**

Good news the same screenshots carry: on this R8-shrunk build the native ads module loaded, the
settings card rendered live values, and the banner self-test returned **no-fill** instead of
`invalid-request` — the build-1010 class of breakage did not recur.

### ⚠️ 1027 was uploaded without the side-load test — do this 3-minute check today

1027 is the first build since 1010 where **R8 actually shrank the app**. 1010 did not crash at
upload time; it crashed on launch on a real device (`Failed to create an instance of
androidx.work.impl.WorkDatabase`), and no CI test can see that. The keep file makes it much safer
than 1010 (`-dontobfuscate`, `-dontoptimize`, keeps for WorkManager/Room/startup/RN/AdMob/Razorpay),
and the bundle is 4,576,780 B smaller, which proves shrinking really happened — so this is exactly
the build that needs one human run-through.

Install it from the closed track on any Android phone and click, in this order (each step covers a
different reflection surface):

1. **Launch cold** (kill the app, reopen) → WorkManager / Room / `androidx.startup` — 1010 died here
2. **Sign in** → the auth fix; it must land on the right dashboard, no ⚠️ screen
3. **Open a job detail** → the banner ad view (`BannerAd`) inflates
4. **Unlock a contact** → rewarded ad loads and pays out the reward
5. **Post a vacancy** (recruiter) → form state + image upload + RN serialization
6. **Buy/verify your plan** → Razorpay checkout opens. Do **not** pay again — open it and back out
7. **Raise a support ticket** → the ticket write path

Also useful, 20 seconds: plug the phone in and run `adb logcat -v time | grep -iE "ClassNotFound|NoSuchMethod|Failed to create an instance"`.

**Decision rule**

| Result | Action |
| --- | --- |
| All 7 clean | Done. Leave the rollout at 100%. |
| Anything crashes, or the app won't launch | **Release setup → Halt rollout** (instant, and Play keeps the users already on 1027 — halt is not a rollback). Then upload the **1028 standby build** as the next release: **already built** — run `52737923143`, success, dispatch `version_code=1028 enable_r8=off`, built from `7151f01`; `expo-release-bundle` artifact **18235534330** (zip 53,834,551 B, `.aab` 54,519,463 B), `expo-release-apk` artifact 18235974938. CI confirms `gradle ran minifyReleaseWithR8 0 time(s)` → identical app code, zero shrinking. |
| Ad-free paying users suddenly see ads, or rewards stop | That is the ad path, not R8 — screenshot the Admin → Payment Settings card and the ⚠️ text; do not halt. |

Because 1027 is now the highest code in Play, a rollback to 1022/1024 is not something you can
"upload" — the fallback is a **higher** version code, which is why 1028 was built before you needed
it. Never rebuild-and-hope: dispatch `enable_r8=off`.

---

## 2. Graphic assets

| Asset | Requirement | Status |
|---|---|---|
| App icon | 512×512 PNG, no transparency in corners | ✅ `public/icon-512.png` — verified exactly **512×512 RGB** |
| Feature graphic | 1024×500 PNG/JPG | ✅ **`android/assets/feature-graphic-1024x500.png`** — generated (logo + tagline + network motif), exact 1024×500 |
| Phone screenshots | min 2 (portrait recommended, 16:9 / 9:16) | ⚠️ `public/screenshot-narrow.png` (720×1280 ✓) and `screenshot-wide.png` (1280×720) exist — verify they show current UI; retake from final build if stale (Jobs list, Job Details Manager blocks, Pricing, AI Assistant) |
| Privacy policy URL | Live HTTPS page | ✅ `public/privacy-policy.html` → serves at `pharmajobssales.in/privacy-policy.html` |

Screenshot shot-list (capture on a phone or narrow browser window, final build):
1. Jobs page — small list-style cards with City/HQ chips
2. Job Details modal — Manager Name / Manager Role / Posted By blocks
3. Pricing / Plans page
4. AI Assistant or Profile page

---

## 3. Play Console form answers

**App**
- Name/title (≤30 chars, Play limit): `Pharma Jobs Sales` — the 41-char tagline title is NOT allowed on Play
- Default language: English (India)
- App type: App, Free
- Category: **Business** (sub: Business — other / jobs)
- Tags: Business, Productivity
- Contact email: your support email (the app's registered support email)
- Privacy policy: `https://pharmajobssales.in/privacy-policy.html`
- Ads: **Contains ads — YES.** AdMob is live in production: banner strips for Free-plan Job Seekers and all Recruiters, plus opt-in rewarded video unlocks. (Publisher `pub-3694622521401615`, app `ca-app-pub-3694622521401615~3240843484`, `app-ads.txt` served and verified.)
- **In-app purchases: YES.** Starter ₹30 / 30 days and Pro ₹77 / 90 days through Google Play Billing. Both Console base plans (`starter-prepaid`, `pro-plan-3m`) are type **prepaid** → no automatic renewal, so do NOT describe recurring billing in the listing.
- Prices live in `app_settings.commerce` (Admin → Plans). If Admin changes them, this file, the listing text and the Console prices must all move together — the app reads the row at runtime and never hardcodes a price.

**Content rating (IARC questionnaire)**
- Age: 18+ (Terms state 18+; employment service)
- Violence, horror, fear, sex, gambling, weapons, drugs, language: **None**
- User interaction: users communicate via support tickets / contact requests (through Admin, not open chat)
- Monetization: in-app purchases (Google Play Billing, **prepaid** base plans) + ads
- Expect rating: **Everyone / Teen** (jobs content) — questionnaire output decides

**Data safety (must match privacy policy)**
| Collected | Purpose | Required? |
|---|---|---|
| Name, mobile number, email | Account creation & login (Supabase Auth) | Required |
| Profile data (experience, qualification, company, package, HQ…) | Job matching / candidate directory | Optional (needed to apply) |
| Support ticket content, AI chat prompts | Support & AI features | Optional |
| Purchases (plan, reference, Google order IDs) | Subscriptions & billing | Optional |
| App activity (saved jobs, applies, unlocks) | Core features | Optional |
| Advertising identifiers — Android advertising ID, app-install info, device/OS/app version, IP-derived coarse region | **Advertising or marketing** (Google AdMob) | Not required · **Shared with Google: Yes** |
| Device/browser technical data | Security & basic analytics | — |

Not collected: precise **location** (AdMob derives a coarse region from the IP address — that is not "precise location", and the advertising row above is where it belongs), photos, contacts, SMS. Transferred/sold: **No**. Deletion: in-app account-deletion request + Admin approval (as per policy), plus `pharmajobssales.in/account-deletion.html`.

Ad personalisation opt-out is **Google's own control** (Settings › Google › Ads › "Opt out of Ads Personalisation"), and it is documented in the policy — there is no in-app ads switch yet, so answer **"No"** to the Data safety question asking whether users can request deletion/opt-out of ad data in-app until one ships.

**Target audience**
- Tick **only** the adult brackets (18–20, 21–24, 25–34, 35–44, 45+). Leave **Under 13, 13–15 and 16–17 unticked** — ticking any under-18 bracket drags in the Families policy, a self-certification form and AdMob personalisation restrictions that this app does not meet.
- Store listing directed to children: **No**
- Consistency check (all three must agree): policy **Children** section says *"intended for users who are 18 years or older"* ✅ · IARC answers were filled for an adult audience ✅ · this screen must say adults only ✅

---

## 4. Build & signing (from `android/README.md` summary)

```bash
# One-time: Bubblewrap CLI
npx @bubblewrap/cli init --manifest https://pharmajobssales.in/twa-manifest.json   # only if regenerating
npx @bubblewrap/cli update     # after changing twa-manifest.json
npx @bubblewrap/cli build      # produces app-release-signed.aab
```

**Keystore rules (critical):**
- `twa-manifest.json` signingKey path = `./android.keystore` (alias `android`) — file is **not** in git (good)
- Generate once, **back up in two safe places** — losing it blocks updates (unless Play App Signing recovery)
- Recommended: enable **Google Play App Signing** (Play stores the device key; you keep the upload key)
- Never commit the keystore or its passwords

**Before first build, update `public/twa-manifest.json`:**
```json
"packageId": "in.pharmajobssales.app",
"host": "pharmajobssales.in",
"iconUrl": "https://pharmajobssales.in/icon-512.png",
"maskableIconUrl": "https://pharmajobssales.in/icon-512.png"
```
Then publish `public/.well-known/assetlinks.json` with the **upload keystore SHA-256** (Play Console → Setup → App integrity → or `keytool -list -v -keystore android.keystore`).

---

## 5. Publish sequence (ordered)

1. ~~Buy domain / attach to Netlify~~ ✅ done — `pharmajobssales.in` serves the site, the policy and `app-ads.txt`
2. 🔴 **SUPERSEDED — build 1024 (`1.2.9`) is the login-dead-end fix.** 1022 shipped the wrong
   theory (a 350 ms "double check" that was not a wait at all), and the ⚠️ screen came back from a
   phone running `v1.2.8`. 1024 fixes it in three layers: the production RPC now answers
   `uid_mismatch` / `unknown_identity` instead of `no_profile` for a foreign token (already
   applied — it helps installed 1.2.8 immediately), `supabase.ts` refuses to restore a session
   whose JWT `iss` belongs to another Supabase project, and the role probe sends
   `p_expected_uid` + heals with `getSession → refreshSession → signOut`. Dispatch:
   → ✅ **BUILT — run `52702784440`, success (23m17s), dispatch `version_code=1024`,
   `enable_r8=off`, built from `fe8032f`:**
   · **`expo-release-bundle`** = artifact **18221956587**, zip **53,834,619 B** (the `.aab`
     inside is 54,519,328 B) → upload this
   · `expo-release-apk` = artifact 18221692288, zip 37,722,414 B (76,945,665 B) → optional, for
     direct testing; never upload it to Play

   · 🏆 **BETTER IF IT PASSES THE DEVICE TEST — build 1027** (run **52713936634**, success 19m,
     `enable_r8=on`, built from `7570413`): `expo-release-bundle` artifact **18227215617**
     (zip 49,253,822 B, `.aab` 49,942,548 B — 4,576,780 B smaller than 1024), `expo-release-apk`
     artifact **18226259202** (for the side-load test), `r8-mapping` artifact 18226108209.
     CI now proves the bundle carries
     `BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map` (41,948,534 B) and prints
     **"Play will NOT show the deobfuscation warning for this bundle"** → this is the build that
     closes the warning you asked about, and it also carries the one-sided `iss` rule.
     Mandatory first step (the build-1010 lesson): side-load 1027's APK and confirm launch,
     sign-in, job detail, post a vacancy and raise a ticket are crash-free with nothing like
     `ClassNotFoundException` / `NoSuchMethodError` / `Failed to create an instance of` in
     `adb logcat`. Clean → upload 1027. Anything wrong → upload 1024 and leave shrinking alone.
   · ✅ **PRODUCTION AD CONFIG IS ALREADY LIVE** (30 Dec 07:50 UTC, no build involved):
     `app_settings.commerce → payment.admob.rewardedUnitId` =
     `ca-app-pub-3694622521401615/5019287070`. Every installed build (1021, 1022) picks that up on
     its next launch, so contact-unlock rewards stop requesting `…5019287023`, a unit that has never
     existed in the console. `bannerUnitId` / `interstitialUnitId` are intentionally left EMPTY =
     compiled fallback, waiting for the two Standard units only you can create. Revert from the app:
     Admin → Payment Settings → 🔒 → ✏️ → clear the field → Save.
   · CI annotations confirm it: `versionCode=1024`, and
     `gradle ran minifyReleaseWithR8 0 time(s)` → nothing was shrunk or obfuscated, so crash
     stacks are readable WITHOUT a mapping file. `no app-mapping.txt in the AAB` still prints,
     which is expected on the R8-off path — see the note below on Play's advisory.
2. 🔄 **BUILD 1022 (installed — still shows the login dead-end)** — run **52551806856**, `1.2.8`, `enable_r8=off`,
   built from `main = 86c5c47` (contains #94 login fix and #95 live ad-unit config).

   **The run was re-executed, so it has TWO attempts and the artifacts are DIFFERENT FILES
   with DIFFERENT IDs. Always take the newest (attempt 2), and always confirm the byte size:**

   | Attempt | artifact id `expo-release-bundle` | zip | **.aab inside** | artifact id `expo-release-apk` | .apk |
   |---|---|---|---|---|---|
   | 1 (29 Dec) | 18159370741 | 53,831,701 B | 54,516,468 B | 18158652787 | 76,940,853 B |
   | **2 (30 Dec) ← use this** | **18205804431** | 53,831,607 B | **54,516,479 B** | 18206926789 | 76,940,853 B |

   Download URL form: `https://github.com/Divakara99/MR-app/actions/runs/52551806856/artifacts/<artifact-id>`
   Size ladder so far: **1022 a2 = 54,516,479** · 1022 a1 = 54,516,468 · 1021 = 54,510,715 ·
   1020 = 54,508,291 · first-1020 attempt = 54,505,866 · 1019 = 54,504,545.
   A re-run rebuilds the SAME commit — both attempts are functionally identical (11 bytes
   apart, from build timestamps), so re-running never picks up later merges.
   It carries the login dead-end fix (every correct login hit "couldn't find a member profile";
   Retry worked) and moves the AdMob unit ids into Admin → Payment Settings, so correcting an ad
   unit never needs a build again. **1021 stays rolled out** — 1022 only adds those two things.
   Command used, for the record:
   `gh workflow run build-expo-aab.yml --repo Divakara99/MR-app --ref main -f version_code=1022 -f enable_r8=off`
   After 1022 installs: create **Standard** banner + interstitial units in AdMob, paste their ids
   into Payment Settings → AdMob ad units → Save, then re-run Admin → Settings → Run banner
   self-test. (Razorpay needed nothing here — pasting the account's real Active key already made
   a live ₹30 payment succeed.)
   - **Already in the library — build 1021 (`1.2.7`)**: run 52514448339 → download the artifact
     `expo-release-bundle` (a **.zip**), unzip, keep `expo-release-bundle.aab`
   (**54,510,715 B**). Many downloads end up with that same filename, so always confirm
   the byte size before uploading: 1021 = 54,510,715 · 1020 = 54,508,291 · first 1020
   attempt = 54,505,866 · 1019 = 54,504,545.
   - **1019 and 1020 are both burned.** Play rejected a re-upload of 1019 with
     *"Version code 1019 has already been used"*; a version code is permanent once it
     exists in the library, even if its release was discarded. **1020 (1.2.6) is live on
     the closed track**, so it is the release testers are on right now.
   - 1020 carries the redesigned Plans screen, the `Others` job role, the labelled Help
     pill, red required stars, the ✏️-locked Razorpay key and the Play SKU pre-flight. It
     does **not** carry the Razorpay `amount`-as-string fix or the AdMob banner
     diagnostics — those are why 1021 exists.
   - If a bundle is already in the library, reach it with **Add from library**, never
     **Upload**.
2b. ⚖️ **`enable_r8=on` measured twice (1023 and 1025): it does NOT clear the warning as
   configured. Do not upload either.** Refined probe (Python `zipfile`, not `unzip`):

   | Build | R8 | minifyReleaseWithR8 ran | `.aab` | mapping.txt | `app-mapping.txt` in AAB |
   | --- | --- | --- | --- | --- | --- |
   | 1022 (run 52551806856) | off | 0× | 54,519,328 B | — | ❌ none |
   | 1023 (run 52555119138) | on | 1× | 49,939,566 B | 41,948,534 B | ❌ **none** |
   | 1025 (run 52706611539) | on | 1× | 49,942,543 B | 41,948,534 B | ❌ **none** |

   ⚠️ **Read that table as "the probe did not find the old filename", not "no mapping inside".**
   The check looked for `app-mapping.txt`; AGP 8.11 embeds the mapping as
   `BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map`, which the probe could not
   match. 1023/1025/1026 were therefore never actually measured, so "enable_r8=on does not clear
   the warning" is unproven. The probe now checks both exact paths and dumps every
   `BUNDLE-METADATA/` entry; run **1027** (`enable_r8=on`) is the first honest measurement.

   Also fixed: when `enable_r8=on`, CI now stamps `minifyEnabled true` + the keep file into the
   generated `mobile/android/app/build.gradle` **before** Gradle configures (AGP decides on bundle
   mapping embedding while creating the variant; the old `afterEvaluate` flip may have been too
   late). Both changes are inert on the `enable_r8=off` path that produced 1024.

   So R8 *did* run — and only once, which also proves the `proj.path == ':app'` gate from PR #97
   works: no library subproject is shrunk any more (that was 1023's first death). It shrank the
   bundle by ~4.6 MB. But AGP still does not embed the mapping, because it decides whether the
   bundle carries `base/META-INF/com/android/build/gradle/app-mapping.txt` when the **variant is
   created**, while our init script flips `minifyEnabled` in `afterEvaluate` — after that decision.
   Two candidate fixes for a future update, neither of them urgent:
   (a) set `minifyEnabled` before variant creation (needs the keep file path resolved at that
   point, and `expo prebuild` regenerates `android/app/build.gradle` every run);
   (b) add the mapping entry to the finished AAB and **re-sign it** with `apksigner` using the CI
   keystore — deterministic, and works with the proven R8-off build, but touches a signed artifact
   so it must be verified with `apksigner verify` before upload.

   **Decided by run 52713936634 (versionCode 1027, `enable_r8=on`): the AAB DOES carry
`BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map` (41,948,534 B) and CI prints
"Play will NOT show the deobfuscation warning for this bundle" — the earlier "none" verdicts came
from probing the AGP 7 filename, which AGP 8.11 no longer uses. So the warning is fixable, and
1027 is the build that fixes it (also 4.6 MB smaller, and it additionally carries the one-sided
`iss` rule). **Recommended: side-load 1027's APK (artifact 18226259202), run the build-1010 checks
(launch, sign-in, job detail, post a vacancy, raise a ticket, `adb logcat` free of
ClassNotFound/NoSuchMethod), then upload 1027.** If that test misbehaves, upload **1024** instead:
identical fixes, no shrinking, and the warning is cosmetic because nothing is renamed.

Upload **1031** (`1.2.12`) — **1030 is consumed** by the 31 Dec alpha rollout and cannot be reused. 1023/1025/1026 stay un-uploaded, and **1029 must not be uploaded either** (see below) (the build-1010 lesson: a shrunk build is
   side-load tested first, and here it would not even remove the warning). The notice itself is
   cosmetic in every one of these builds — nothing is renamed (`minifyEnabled=false` on 1024,
   `-dontobfuscate` on 1023/1025), so crash stacks arrive readable with no remapping.
   1023 succeeded →
   `expo-release-bundle.aab` = **49,939,566 B** (4,576,902 B smaller than 1022) and
   `expo-release.apk` = 69,245,853 B, plus artifact **`r8-mapping`** (`mapping.txt`
   41,948,534 B). **But CI reports `no app-mapping.txt in the AAB` for BOTH 1022 and 1023**,
   so uploading 1023 does not clear Play's warning as configured: R8 ran for the APK pass and
   the bundle pass was built without the embedded mapping. Decision: **upload 1022** (proven,
   no R8 risk). The workflow now prints the AAB's actual `mapping` entries via python3 and the
   number of `minifyReleaseWithR8` tasks gradle ran, so the next `enable_r8=on` build answers
   this from the archive instead of from `unzip`'s exit status. 1023 must never be uploaded
   without side-loading its APK first (build 1010 lesson).
3. Play Console → **Test and release → Release → Testing → Closed testing → Create new
   release** (older layout: *Grow → Release → Testing*)
   - Upload the **.aab** (not the apk) → the row must read **`1022 (1.2.8)`**, and the file
     must be **54,516,479 B** (attempt 2). CI also warns that no `app-mapping.txt` is embedded,
     so Play will still show the cosmetic deobfuscation notice on 1022 — expected while R8 is off.
   - **Release notes:** paste the **1022 block from §1 "Release notes — paste-ready"**
     (295 chars, inside Play's 500-character limit). Do not paste the store description.
   - ✅ **Scratch the per-product "Releases" step.** In this Console layout a
     subscription has **no separate track release**: the product becomes purchasable
     when (a) it has an **Active base plan** and (b) the **app** release is rolled out to
     that track. `Monetise with Google Play → Products → Subscriptions` proves both here —
     **Pro Plan** (`pro_monthly`) = 1 active base plan, **Starter Plan**
     (`starter_monthly`) = 1 active base plan. The app requests only the **product ID**,
     never the base-plan ID, so base-plan names are Console-internal.
   - Verified base-plan rows: `starter-prepaid` — **1 month, prepaid, India, Active** ✓
     matches ₹30 / 30 days. Two stray rows sit under Starter — `pro-prepaid` and
     `pro-prepaid-3m`, both 3 months prepaid and both **Inactive**: they were created
     against the wrong product. Inactive base plans cannot be bought and the app never
     references them, so they are harmless clutter. **Do not delete or change
     `starter-prepaid` or Pro's active plan**, and never delete a base plan that has
     purchase history.
   - Play's own note confirms the billing model we tell users: *"Offers aren't supported
     for prepaid base plans"* — there is no trial, no auto-renewal, so app copy must keep
     saying "prepaid, never charged again automatically".
   - **Tax and policy settings: Digital app sales • Service** ✓ correct for Indian
     subscriptions (Google collects and remits GST); age rating All ages.
   - ⚠️ **Countries = India only.** A tester whose Play account region is not India sees
     no such product and gets "This version of the application is not configured for
     billing…". Keep the test account on an India-region Play profile.
   - A **"Not Included → 1020 (1.2.6)"** row can stay excluded. Click *Include* only if
     the older bundle serves devices the new one cannot — compare the columns on the row:
     1021 shows API levels 24+, Target SDK 36, Screen layouts 4, ABIs 2, Required
     features 3, identical to 1020, so nothing is lost by dropping it.
   - The Console auto-fills the release name as `1021 (1.2.7)`; that is fine — it is an
     internal label and is never shown to users.
   - **Save as draft → Next → Review release → Start rollout to Closed testing** at 100 %
   - The warning *"There is no deobfuscation file associated with this App Bundle"* is
     **informational and does not block anything**: these builds ship with R8 off, so no
     code is obfuscated and there is nothing to remap. To clear it, dispatch the build
     with the workflow's `enable_r8=on` input (non-obfuscating R8, mapping embedded in the
     AAB) and device-test the APK first — see `mobile/RELEASE.md`.
4. **Testers tab → Create new email list** with your own Gmail → copy the **opt-in link** → open it on the phone → **Join** (once per Google account, in the browser that Play Store uses), then **uninstall the side-loaded APK first** and install 1.2.6 **from Play**
5. On the Play-installed build only: tap **Google Play** on each plan card → the Play sheet must show ₹30 / ₹77 and activate the plan. A **side-loaded** APK can never bill — 1020 says so up front instead of letting Google print its generic *"This version of the application is not configured for billing through Google Play"*, and lists the three real causes: installed outside Play / tester has not accepted the opt-in link / product not ticked on the release
6. **App content → Data safety** → publish, matching §3 exactly (name/mobile/email, profile, tickets, purchases, app activity, **advertising identifiers for Advertising or marketing, shared with Google: Yes**), deletion available, no sale of data
7. **App content → Target audience and content** → adults only: leave Under 13 / 13–15 / 16–17 **unticked** (policy Children section already states 18+)
8. **App content → Ads** declaration: keep it consistent with the live policy that now names Google AdMob; it is currently **In review** — avoid editing the AdMob app while it is in review because edits restart it
9. Store listing (§1 text + §2 graphics) — **retake the phone screenshots from 1.2.6**: the assets in `public/` are dated 2026-12-25 and predate the redesigned Plans screen
10. Production: request access and roll out once payments test clean and policy/ads/app-content pages are all green (this account already ships MedRep Connect Pro, so the 12-tester/14-day gate is very likely not required — confirm on the Production page)

---

## 6. Policy cautions (read before submit)

- **Billing**: in-app digital plans must use Google Play Billing (already implemented) — UPI shown inside the app risks policy scrutiny; be ready to justify/hide it for the Play build if rejected (manual UPI stays on web)
- **Ads**: no misleading "watch ad" wording; rewarded-style internal flows are fine as feature unlocks
- **Jobs content**: no guarantees of employment; 18+; keep "never pay money for a job" notice (already in Terms)
- **Data safety form** must match the privacy policy exactly
- **Screenshots** must reflect the real current UI (no mockups with fake content)

---

*Owner decisions pending: new domain name, final package name, Play Console status.*
