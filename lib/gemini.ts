// Shared Pharma Jobs Sales /api/gemini logic.
// Used by BOTH the local Express server (server.ts) and the Netlify Function
// (netlify/functions/gemini.mts) so development and production behave
// identically: prompt validation, rate limiting, login gating for the live
// model, and the built-in mock assistant when no server key is configured.
export type GeminiResult = { status: number; body: Record<string, unknown> };

const GEMINI_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const geminiRequestLog = new Map<string, number[]>();

const consumeGeminiRateLimit = (key: string, maxRequests: number): boolean => {
  const now = Date.now();
  const recentRequests = (geminiRequestLog.get(key) ?? []).filter(timestamp => now - timestamp < GEMINI_RATE_LIMIT_WINDOW_MS);
  if (recentRequests.length >= maxRequests) {
    geminiRequestLog.set(key, recentRequests);
    return false;
  }
  recentRequests.push(now);
  geminiRequestLog.set(key, recentRequests);
  if (geminiRequestLog.size > 1000) {
    for (const [storedKey, timestamps] of geminiRequestLog.entries()) {
      if (timestamps.every(timestamp => now - timestamp >= GEMINI_RATE_LIMIT_WINDOW_MS)) geminiRequestLog.delete(storedKey);
    }
  }
  return true;
};

const verifySupabaseAccessToken = async (accessToken: string): Promise<{ id: string } | null> => {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const supabasePublishableKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY
    || process.env.VITE_SUPABASE_PUBLISHABLE_KEY
    || process.env.VITE_SUPABASE_ANON_KEY
    || ''
  ).trim();
  if (!accessToken || !supabaseUrl || !supabasePublishableKey) return null;

  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabasePublishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const user = await response.json() as { id?: unknown };
    return typeof user.id === 'string' && user.id ? { id: user.id } : null;
  } catch {
    return null;
  }
};

export async function handleGemini(input: {
  body: unknown;
  accessToken: string;
  ip: string;
}): Promise<GeminiResult> {
  const body = input.body && typeof input.body === 'object' ? input.body as Record<string, unknown> : {};
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt || prompt.length > 4000) {
    return { status: 400, body: { error: 'Invalid prompt', text: 'Please enter a question of up to 4,000 characters.' } };
  }

  const requestedAudience = typeof body.audience === 'string' ? body.audience : 'seeker';
  const audience = ['admin', 'guest', 'recruiter', 'seeker'].includes(requestedAudience) ? requestedAudience : 'seeker';
  const isRecruiterAudience = audience === 'recruiter';
  const history = Array.isArray(body.history)
    ? body.history.slice(-6).flatMap(item => {
      if (!item || typeof item !== 'object') return [];
      const entry = item as Record<string, unknown>;
      const role = entry.role === 'model' ? 'model' : entry.role === 'user' ? 'user' : null;
      const text = typeof entry.text === 'string' ? entry.text.trim().slice(0, 2000) : '';
      return role && text ? [{ role, text }] : [];
    })
    : [];

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const ipRateLimitKey = `ip:${input.ip || 'unknown'}`;
  if (!consumeGeminiRateLimit(ipRateLimitKey, 40)) {
    return { status: 429, body: { error: 'Rate limit exceeded', text: 'Too many AI requests. Please wait a few minutes and try again.' } };
  }

  if (apiKey) {
    const verifiedUser = await verifySupabaseAccessToken(input.accessToken);
    if (!verifiedUser) {
      return { status: 401, body: { error: 'Login required', text: 'Please login to use the live AI Assistant.' } };
    }
    if (!consumeGeminiRateLimit(`user:${verifiedUser.id}`, 20)) {
      return { status: 429, body: { error: 'Rate limit exceeded', text: 'Too many AI requests. Please wait a few minutes and try again.' } };
    }
  }

  if (!apiKey) {
    // Mock response when no server key is configured.
    const lower = (prompt || '').toLowerCase();
    let mock = '';
    if (isRecruiterAudience) {
      if (lower.includes('vacancy') || lower.includes('jd') || lower.includes('job description') || lower.includes('post')) {
        mock = `Here is a strong pharma field-force vacancy format:\n\n**Role:** Select the exact level — Trainee MR / Field MR / Senior MR / ASM / RSM / ZSM / NSM\n**HQ / Territory:** Mention city + exact HQ for MR roles; mention region, zone or pan-India scope for manager roles.\n**Experience:** Match the role level (Fresher for Trainee MR; team-handling and target ownership for ASM and above).\n**Qualification:** B.Pharm / B.Sc / D.Pharm; MBA preferred for senior manager roles.\n**CTC:** Salary range + TA/DA/car allowance + incentives.\n**Work:** MR roles: doctor coverage, RCPA, chemist/stockist visits and reporting. Manager roles: team targets, coaching, primary/secondary sales, KOL and stockist strategy.\n\nPost it free from **Post Vacancy**. It goes LIVE after Admin verification. No Recruiter plan is needed.`;
      } else if (lower.includes('interview') || lower.includes('question')) {
        mock = `**Pharma field-force interview questions (MR to NSM):**\n1. Explain your doctor-coverage, RCPA and territory plan.\n2. How do you handle a doctor who gives very little time?\n3. How do you track chemist prescriptions and stockist movement?\n4. Give one example of achieving or recovering a sales target.\n5. Prepare a 2-minute product detailing call.\n6. For ASM and above: How do you coach a under-performing MR/team and improve territory productivity in 90 days?\n\nScore communication, HQ/territory knowledge, science basics, field discipline, leadership (for manager roles) and joining readiness separately.`;
      } else if (lower.includes('shortlist') || lower.includes('candidate') || lower.includes('screen')) {
        mock = `**Candidate shortlist checklist:**\n• Desired role matches your vacancy\n• HQ/state is workable without relocation risk\n• Experience/company/division fit\n• Current vs expected package is realistic\n• Qualification and two-wheeler confirmed\n• Notice period / immediate joining checked\n\nOpen **Candidates List**, tap a row to view anonymous details, and request contact through Admin after shortlisting.`;
      } else if (lower.includes('plan') || lower.includes('subscription') || lower.includes('pricing') || lower.includes('price')) {
        mock = `Recruiters do **not** need a subscription plan on Pharma Jobs Sales. Free, Starter and Pro are Job Seeker plans for job search, contact reveals and Apply Now. As a Recruiter, you can register free, post vacancies for Admin approval, and use the Candidates List.`;
      } else {
        mock = `Hi! I'm your Pharma Jobs Sales recruiter assistant 🤝\n\nI can help with:\n• Writing a vacancy / JD for MR to NSM roles\n• Interview questions for pharma field-force candidates\n• Candidate shortlist checklists\n• Improving vacancy response\n\nTry: "Write ASM vacancy JD for Hyderabad HQ" or "Candidate shortlist checklist".`;
      }
      return { status: 200, body: { text: mock, mocked: true } };
    }
    if (lower.includes('resume') || lower.includes('cv')) {
      mock = `Here's a tailored MR resume tip:\n\n**For Medical Representative roles:**\n• Highlight D.Pharm/B.Pharm/B.Sc qualification\n• Mention HQ knowledge, doctor coverage, chemist relations\n• Quantify achievements: "Achieved 112% of Q3 target in Hyderabad HQ"\n• Add driving license & willingness to relocate\n• Keep it 1 page, PDF format\n\nWould you like me to draft a cover letter for a specific company?`;
    } else if (lower.includes('interview')) {
      mock = `**Top MR Interview Questions:**\n1. Tell us about detailing aids & visual aid presentation\n2. How will you handle a doctor who gives no time?\n3. What is your daily work plan & RCPA?\n4. What is your stockist strategy?\n\n**Pro Tip:** Be ready with a 2-min product detailing demo. I can help you practice — tell me a product name!`;
    } else if (lower.includes('salary') || lower.includes('ctc')) {
      mock = `**Pharma Field-Force Salary Insights (India):**\n• Trainee/Fresher MR: ₹2.4 - 3.6 LPA + TA/DA\n• Field MR (2-5 yrs): ₹4 - 6.5 LPA + incentives\n• Senior MR (5.5+ yrs): ₹5.5 - 7.5 LPA + incentives\n• ASM (3-6 yrs): ₹8 - 12 LPA + car/incentives\n• RSM (8-12 yrs): ₹12 - 18 LPA + car/incentives\n• ZSM (10-15 yrs): ₹14 - 22 LPA + car/leadership incentives\n• NSM (15+ yrs): ₹25 - 40 LPA + car/leadership incentives\nActual CTC depends on company, therapy area, HQ/territory and performance history.`;
    } else {
      mock = `Hi! I'm your Pharma Jobs Sales AI Assistant 🤝\n\nI can help you with:\n• Finding best vacancies matching your HQ & experience\n• Resume & cover letter for Pharma jobs\n• Interview preparation & detailing practice\n• Salary & growth roadmap\n\nTry: "Suggest vacancies for B.Pharm fresher in Hyderabad" or "Prepare me for Mankind MR interview"`;
    }
    return { status: 200, body: { text: mock, mocked: true } };
  }

  try {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({ apiKey });
    const model = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash';
    const contents: Array<{ role: string; parts: Array<{ text: string }> }> =
      history.map(item => ({ role: item.role, parts: [{ text: item.text }] }));
    contents.push({ role: 'user', parts: [{ text: prompt }] });

    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: isRecruiterAudience
          ? `You are Pharma Jobs Sales AI for a logged-in Recruiter in India. The Recruiter gives jobs; they are not job searching. Help only with vacancy writing, hiring process, field-force interview questions across Trainee MR, Field MR, Senior MR, ASM, RSM, ZSM and NSM roles, candidate screening/shortlisting and support. Do not recommend job searching, Apply Now, saved jobs or Free/Starter/Pro subscriptions to the Recruiter. Clearly state that Recruiters do not need a plan if pricing is mentioned. Candidate name, mobile and email remain hidden; contact goes through Admin after candidate consent. Be concise and practical. Managed by M Divakar Reddy.`
          : `You are Pharma Jobs Sales AI — expert assistant for pharma field-force professionals in India seeking Trainee MR, Field MR, Senior MR, ASM, RSM, ZSM and NSM roles. You help with job search, resume, interview prep, pharma knowledge, RCPA, detailing, territory planning and sales-leadership growth. Be concise, friendly, use Indian pharma context (Sun, Cipla, Dr Reddy's, Mankind, Alkem, Torrent, Zydus, Lupin, Abbott, Glenmark, etc). Managed by M Divakar Reddy.`,
      },
    });
    const text = (response as { text?: string }).text
      || (response as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }).candidates?.[0]?.content?.parts?.[0]?.text
      || 'No response';
    return { status: 200, body: { text } };
  } catch (e) {
    console.error('Gemini error', e);
    const message = e instanceof Error ? e.message : 'Gemini failed';
    return { status: 500, body: { error: message, text: 'AI is temporarily unavailable. Please try again.' } };
  }
}
