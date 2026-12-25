import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { handleGemini } from './lib/gemini';

dotenv.config();
dotenv.config({ path: '.env.local' });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

const isAllowedCorsOrigin = (origin: string | undefined, host: string | undefined): boolean => {
  if (!origin) return true;
  try {
    const url = new URL(origin);
    if (host && url.host === host) return true;
    if (['localhost', '127.0.0.1', '::1'].includes(url.hostname)) return true;
    return url.hostname.endsWith('.e2b.app')
      || url.hostname === 'mrnew.netlify.app'
      || url.hostname.endsWith('--mrnew.netlify.app');
  } catch {
    return false;
  }
};

app.use((req, res, next) => {
  res.header('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.header('Permissions-Policy', 'camera=(), geolocation=(), microphone=()');
  res.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.header('X-Content-Type-Options', 'nosniff');
  res.header('X-Frame-Options', 'DENY');
  if (req.path.startsWith('/api/')) res.header('Cache-Control', 'no-store');

  const origin = req.header('Origin');
  const originAllowed = isAllowedCorsOrigin(origin, req.header('Host'));
  if (origin && originAllowed) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Vary', 'Origin');
  }
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(originAllowed ? 204 : 403);
  next();
});

// Gemini proxy (shared logic lives in lib/gemini.ts — used by the Netlify
// Function in production and by this Express server in development).
app.post('/api/gemini', async (req, res) => {
  const authorization = req.header('Authorization') || '';
  const accessToken = authorization.toLowerCase().startsWith('bearer ') ? authorization.slice(7).trim() : '';
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const result = await handleGemini({ body: req.body, accessToken, ip });
  res.status(result.status).json(result.body);
});

// Serve vite build if exists, otherwise dev proxy note
import fs from 'fs';
const distPath = path.join(__dirname, 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
} else {
  app.get('/api/health', (_req, res) => res.json({ ok: true, mode: 'dev-proxy' }));
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on http://0.0.0.0:${PORT}`);
});
