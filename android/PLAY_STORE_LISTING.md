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
2. ~~Build AAB~~ 🔄 **run 52358014821 = build 1020 (`1.2.6`)** → download artifact `expo-release-bundle` (a **.zip**), unzip, keep `expo-release-bundle.aab`
   - **Do not re-upload 1019.** Play already holds it (uploaded Dec 28, 6:10 PM, release status **Inactive** = never rolled out) and rejects a used version code: *"Version code 1019 has already been used."* A version code is permanent, even if its release was discarded. If you ever must reuse an uploaded bundle, use **Add from library**, never **Upload**.
   - ⚠️ **1017 (1.2.3) is still the Active release on this track** — so every "installed from Play" test done so far ran the *pre-redesign* build. 1020 is the first Play-installable build with the new Plans screen, the in-app AdMob privacy text and the billing pre-flight.
3. Play Console → **Grow → Release → Testing → Closed testing → Create new release**
   - Upload the **.aab** (not the apk) → wait for *Processing* to finish
   - **Release name:** `1.2.6 (build 1020)`
   - The **"Not Included → 1017 (1.2.3)"** row can stay excluded — same API levels (24+), ABIs (2) and screen layouts (4), so 1020 serves every device 1017 did
   - **Release notes:** paste the block from §1 / the notes field
   - **Products included: tick BOTH `starter-prepaid` (Starter) and `pro-plan-3m` (Pro)** — leaving these unticked is what made build 1016 fail at checkout with "item not available"
   - **Save → Review release → Start rollout to Closed testing** at 100 %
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
