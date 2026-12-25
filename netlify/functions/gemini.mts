import type { Config } from '@netlify/functions';
import { handleGemini } from '../../lib/gemini';

// Production /api/gemini for the Netlify-hosted website. The Express server
// (server.ts) serves the same path in development; both call the shared
// handleGemini so validation, rate limits, login gating and the mock
// assistant stay identical in both environments.
export default async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const auth = req.headers.get('authorization') || '';
  const accessToken = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  const ip = (req.headers.get('x-nf-client-connection-ip') || '').trim()
    || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'unknown';
  const result = await handleGemini({ body, accessToken, ip });
  return Response.json(result.body, { status: result.status });
};

export const config: Config = {
  path: '/api/gemini',
  method: 'POST',
};
