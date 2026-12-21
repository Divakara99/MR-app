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
| Netlify site | ✅ mrnew.netlify.app | Attach new custom domain here (same site serves web + PWA + TWA). |
| Supabase Auth redirects | ⏳ After domain live | I update Site URL + Google OAuth redirect allowlist via connector. |
| Signing keystore | ⏳ Generate at first build | Never commit. Back up in 2 places (see §4). |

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
• Starter ₹99/month: 15 direct contacts per day, no reveal ads, unmasked phone and email, WhatsApp contact, AI resume builder
• Pro ₹499/month: unlimited direct contacts, recruiter chat, interview prep AI, featured profile and salary insights
• AI Assistant for resume, interview, salary and career guidance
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
- Ads: **Contains ads** once AdSense/direct ad slots are live (declare honestly; update later if needed)

**Content rating (IARC questionnaire)**
- Age: 18+ (Terms state 18+; employment service)
- Violence, horror, fear, sex, gambling, weapons, drugs, language: **None**
- User interaction: users communicate via support tickets / contact requests (through Admin, not open chat)
- Monetization: in-app subscriptions (Google Play Billing) + ads
- Expect rating: **Everyone / Teen** (jobs content) — questionnaire output decides

**Data safety (must match privacy policy)**
| Collected | Purpose | Required? |
|---|---|---|
| Name, mobile number, email | Account creation & login (Supabase Auth) | Required |
| Profile data (experience, qualification, company, package, HQ…) | Job matching / candidate directory | Optional (needed to apply) |
| Support ticket content, AI chat prompts | Support & AI features | Optional |
| Purchases (plan, reference, Google order IDs) | Subscriptions & billing | Optional |
| App activity (saved jobs, applies, unlocks) | Core features | Optional |
| Device/browser technical data | Security & basic analytics | — |

Not collected: precise location, photos, contacts, SMS. Transferred/sold: **No**. Deletion: in-app account-deletion request + Admin approval (as per policy).

**Target audience**
- Age groups: 18–20, 21–24, 25–34, 35–44, 45+ (all adults)
- Store listing directed to children: **No**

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

1. **Buy new domain** → attach to Netlify → verify `https://pharmajobssales.in` serves the app (same mrnew site)
2. I update repo: `twa-manifest.json`, `assetlinks.json`, Supabase Auth Site URL + OAuth redirects, docs
3. ~~Create **Play Console** account~~ ✅ already have (one app listed)
4. Create **new app** in the same console → fill listing (§1) → upload graphics (§2) → forms (§3)
5. Build AAB (§4) → upload to **Closed testing** track (or **Production** directly if account is exempt from the closed-test rule — see §0)
6. **Closed test (only if required): 12+ testers, 14 consecutive days** — testers opt in via the testing link, install from Play, keep installed
7. During closed test: verify Play Billing with license testers (see `supabase/README.md`), confirm Digital Asset Links (`assetlinks.json` green in Play Console → App integrity → Website association)
8. After 14 days + no policy issues → apply for **Production** access → full release

---

## 6. Policy cautions (read before submit)

- **Billing**: in-app digital plans must use Google Play Billing (already implemented) — UPI shown inside the app risks policy scrutiny; be ready to justify/hide it for the Play build if rejected (manual UPI stays on web)
- **Ads**: no misleading "watch ad" wording; rewarded-style internal flows are fine as feature unlocks
- **Jobs content**: no guarantees of employment; 18+; keep "never pay money for a job" notice (already in Terms)
- **Data safety form** must match the privacy policy exactly
- **Screenshots** must reflect the real current UI (no mockups with fake content)

---

*Owner decisions pending: new domain name, final package name, Play Console status.*
