import { supabase } from '@/lib/supabase';
import { SUPPORT_EMAIL } from '@/lib/legal';
import { formatStamp } from '@/lib/format';

/**
 * Raise Ticket / Support tracking — standalone (no AI chat).
 * Tickets live in app_sync_records (collection_key='support_tickets'), the
 * same store Admin's Support dashboard reads. Payload shape matches the
 * website + admin app exactly, so statuses/replies stay in sync.
 */

export type TicketStatus = 'open' | 'in-progress' | 'resolved' | 'closed';

export type SupportTicket = {
  id: string;
  ticketNo?: string;
  name?: string;
  mobile?: string;
  email?: string;
  role?: string;
  category?: string;
  subject?: string;
  details?: string;
  status?: string;
  source?: string;
  reply?: string;
  adminReply?: string;
  createdAt?: string;
  updatedAt?: string;
  /**
   * Machine timestamps. `createdAt` / `updatedAt` are human-readable text for
   * the Admin ticket list, so they cannot be parsed or sorted — these ISO
   * fields are what the screens format and order by.
   */
  createdAtIso?: string;
  updatedAtIso?: string;
};

type Profile = { role: string; name: string; mobile: string; email: string };

const normalizeMobile = (value: string) => value.replace(/[^0-9]/g, '').slice(-10);

export const statusLabel = (status?: string): string => {
  switch (status) {
    case 'in-progress':
      return 'In Progress';
    case 'resolved':
      return 'Resolved';
    case 'closed':
      return 'Closed';
    default:
      return 'Open';
  }
};

export const statusColors = (
  status?: string,
): { bg: string; fg: string } => {
  switch (status) {
    case 'open':
      return { bg: '#FEF3C7', fg: '#92400E' };
    case 'in-progress':
      return { bg: '#DBEAFE', fg: '#1E3A8A' };
    case 'resolved':
      return { bg: '#DCFCE7', fg: '#14532D' };
    case 'closed':
      return { bg: '#E2E8F0', fg: '#334155' };
    default:
      return { bg: '#FEF3C7', fg: '#92400E' };
  }
};

/** Loads the signed-in member's own tickets (newest first). */
export async function loadMyTickets(): Promise<SupportTicket[]> {
  const { data: profiles } = await supabase.rpc('list_auth_profiles_for_current_user');
  const mine = Array.isArray(profiles) ? (profiles as Profile[]) : [];
  const myMobiles = new Set(mine.map((p) => normalizeMobile(p.mobile ?? '')).filter(Boolean));
  const myEmails = new Set(mine.map((p) => (p.email ?? '').toLowerCase()).filter(Boolean));
  if (myMobiles.size === 0 && myEmails.size === 0) return [];
  const { data: records } = await supabase.rpc('list_app_sync_records', {
    p_collection_key: 'support_tickets',
  });
  if (!Array.isArray(records)) return [];
  return (records as { record_id: string; payload: Record<string, unknown> }[])
    .map((r) => ({ ...(r.payload as object), id: r.record_id } as SupportTicket))
    .filter((t) => {
      const m = normalizeMobile(String(t.mobile ?? ''));
      const e = String(t.email ?? '').toLowerCase();
      return (m && myMobiles.has(m)) || (e && myEmails.has(e));
    })
    .sort((a, b) => (b.createdAtIso ?? b.createdAt ?? '').localeCompare(a.createdAtIso ?? a.createdAt ?? ''));
}

/**
 * Render a ticket timestamp. Prefers the ISO field; falls back to the stored
 * human text (rows raised before ISO fields existed) instead of showing blank.
 */
export const ticketStamp = (
  ticket: Pick<SupportTicket, 'createdAt' | 'updatedAt' | 'createdAtIso' | 'updatedAtIso'>,
  which: 'created' | 'updated',
): string => {
  const iso = which === 'created' ? ticket.createdAtIso : ticket.updatedAtIso;
  return formatStamp(iso) || String((which === 'created' ? ticket.createdAt : ticket.updatedAt) ?? '');
};

/** Submits a new ticket (Subject, Category, Description). */
export async function submitTicket(input: {
  subject: string;
  category: string;
  details: string;
}): Promise<{ ticketNo: string }> {
  const { data: profiles } = await supabase.rpc('list_auth_profiles_for_current_user');
  const first = Array.isArray(profiles)
    ? (profiles as Profile[])[0]
    : undefined;
  if (!first?.mobile) {
    throw new Error('Your account needs a registered mobile number before raising a ticket.');
  }
  const now = formatStamp();
  const id = `support-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const ticketNo = `MR-SUP-2026-${String(Date.now()).slice(-6)}`;
  // ⚠️ upsert_app_sync_record REQUIRES payload.id === record_id — without it
  // the RPC silently returns false and the ticket is never saved.
  const payload = {
    id,
    ticketNo,
    name: first.name,
    mobile: first.mobile,
    email: first.email,
    role: first.role,
    category: input.category,
    subject: input.subject,
    details: input.details,
    status: 'open',
    source: 'app',
    createdAt: now,
    updatedAt: now,
    createdAtIso: new Date().toISOString(),
    updatedAtIso: new Date().toISOString(),
  };
  const { data: saved, error } = await supabase.rpc('upsert_app_sync_record', {
    p_collection_key: 'support_tickets',
    p_record_id: id,
    p_position: 0,
    p_payload: payload,
  });
  if (error) throw new Error(error.message);
  if (saved !== true) throw new Error('The server rejected this ticket — please try again.');
  return { ticketNo };
}

export { SUPPORT_EMAIL };
