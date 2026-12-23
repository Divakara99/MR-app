import { mkdirSync, writeFileSync } from 'node:fs'

// Written into dist/ at build time. The native Play Store app (shell) fetches
// /version.json on every launch and compares it with the web version it was
// built against: on mismatch the app shows "Update available" instead of the
// new site content, so users only get changes by updating via Play Store.
const version = process.env.COMMIT_REF || process.env.GITHUB_SHA || 'dev'
mkdirSync('dist', { recursive: true })
writeFileSync(
  'dist/version.json',
  JSON.stringify({ version, generatedAt: new Date().toISOString() }) + '\n',
)
console.log(`version.json written: ${version}`)
