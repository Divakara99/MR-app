import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { AdminHeader } from '@/components/AdminHeader';
import { useJobs } from '@/context/jobs';
import { supabase } from '@/lib/supabase';
import { colors as Colors } from '@/lib/theme';
import { SafeAreaView } from 'react-native-safe-area-context';

type MenuEntry = {
  key: string;
  glyph: string;
  label: string;
  route?: string;
};

const MENU: { section: string; items: MenuEntry[] }[] = [
  {
    section: 'VACANCIES',
    items: [
      { key: 'post', glyph: '➕', label: 'Post Vacancy', route: '/admin/post' },
      { key: 'approvals', glyph: '✅', label: 'Approvals', route: '/admin/approvals' },
      { key: 'manage', glyph: '🧳', label: 'Manage Vacancies', route: '/admin/manage' },
    ],
  },
  {
    section: 'PEOPLE & SALES',
    items: [
      { key: 'users', glyph: '👥', label: 'Users List', route: '/admin/users' },
      { key: 'purchases', glyph: '🧾', label: 'Purchase List', route: '/admin/purchases' },
      { key: 'payments', glyph: '💳', label: 'Payment List', route: '/admin/payments' },
    ],
  },
  {
    section: 'SETTINGS & SUPPORT',
    items: [
      { key: 'plan-settings', glyph: '📋', label: 'Plan Settings', route: '/admin/plan-settings' },
      { key: 'payment-settings', glyph: '💰', label: 'Payment Settings', route: '/admin/payment-settings' },
      { key: 'accounts', glyph: '🧩', label: 'Account Requests', route: '/admin/accounts' },
      { key: 'support', glyph: '🎫', label: 'Support Tickets', route: '/admin/support' },
      { key: 'settings', glyph: '⚙️', label: 'Settings', route: '/admin/settings' },
    ],
  },
];

function Stat({ value, label, tone }: { value: string; label: string; tone?: string }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, tone ? { color: tone } : null]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export default function AdminDashboard() {
  const { jobs, reload } = useJobs();
  const [pendingCount, setPendingCount] = useState<number | null>(null);
  const [ticketCount, setTicketCount] = useState<number | null>(null);
  const [userCount, setUserCount] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadStats = useCallback(async () => {
    const [pending, tickets, users] = await Promise.all([
      supabase.rpc('list_app_sync_records', { p_collection_key: 'pending_jobs' }),
      supabase.rpc('list_app_sync_records', { p_collection_key: 'support_tickets' }),
      supabase.rpc('admin_list_accounts_auth'),
    ]);
    if (!pending.error && Array.isArray(pending.data)) setPendingCount(pending.data.length);
    if (!tickets.error && Array.isArray(tickets.data)) setTicketCount(tickets.data.length);
    if (!users.error && Array.isArray(users.data)) setUserCount(users.data.length);
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([reload(), loadStats()]);
    setRefreshing(false);
  }, [reload, loadStats]);

  const openItem = (item: MenuEntry) => {
    if (item.route) router.push(item.route as never);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <AdminHeader title="Admin Dashboard" onBack={() => router.replace('/')} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Founder hero — mirrors the website Admin welcome card */}
        <View style={styles.hero}>
          <View style={styles.heroTop}>
            <View style={styles.crownCircle}>
              <Text style={styles.crown}>👑</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroName}>M Divakar Reddy</Text>
              <Text style={styles.heroRole}>App Founder • Pharma Jobs Sales</Text>
            </View>
            <View style={styles.livePill}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>Logged in</Text>
            </View>
          </View>
          <Text style={styles.heroLine}>
            Admin Dashboard — you have full access: post vacancies, delete jobs, unlimited contact
            reveal.
          </Text>
        </View>

        {/* Live stats */}
        <View style={styles.statsGrid}>
          <Stat value={String(jobs.length)} label="Live Vacancies" tone="#0A4D8C" />
          <Stat
            value={pendingCount === null ? '…' : String(pendingCount)}
            label="Pending Approval"
            tone="#b45309"
          />
          <Stat
            value={ticketCount === null ? '…' : String(ticketCount)}
            label="Support Tickets"
            tone="#0A4D8C"
          />
          <Stat
            value={userCount === null ? '…' : String(userCount)}
            label="Registered Users"
            tone="#0A4D8C"
          />
        </View>

        {/* Full Admin menu — same 12 options as the website */}
        {MENU.map((group) => (
          <View key={group.section}>
            <Text style={styles.sectionLabel}>{group.section}</Text>
            <View style={styles.menuGrid}>
              {group.items.map((item) => {
                const ready = Boolean(item.route);
                return (
                  <TouchableOpacity
                    key={item.key}
                    activeOpacity={0.75}
                    onPress={() => openItem(item)}
                    style={[styles.menuItem, !ready && styles.menuItemSoon]}
                  >
                    <Text style={styles.menuGlyph}>{item.glyph}</Text>
                    <Text style={[styles.menuLabel, !ready && styles.menuLabelSoon]} numberOfLines={2}>
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ))}

        <Text style={styles.footer}>
          Supabase Live • Every action writes through admin-signed RPCs — server-side verified.
        </Text>
        <View style={{ height: 40 }} />
      </ScrollView>
      {refreshing && (
        <View style={styles.busy}>
          <ActivityIndicator color="#0A4D8C" />
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  body: { padding: 16, gap: 14 },
  hero: {
    backgroundColor: '#eef6ff',
    borderColor: '#cfe4fb',
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  crownCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#0A4D8C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  crown: { fontSize: 22 },
  heroName: { color: '#0A4D8C', fontSize: 16, fontWeight: '900' },
  heroRole: { color: '#3b6ea5', fontSize: 12, fontWeight: '700', marginTop: 2 },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#dcfce7',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#16a34a' },
  liveText: { color: '#15803d', fontSize: 11, fontWeight: '800' },
  heroLine: { color: '#123', fontSize: 13, lineHeight: 19, fontWeight: '600' },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: {
    flexGrow: 1,
    flexBasis: '46%',
    backgroundColor: '#fff',
    borderColor: '#e2e8f0',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  statValue: { fontSize: 24, fontWeight: '900', color: '#0A4D8C' },
  statLabel: { fontSize: 11, fontWeight: '700', color: '#64748b', marginTop: 3 },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1.2,
    color: '#64748b',
    marginTop: 6,
    marginBottom: 8,
  },
  menuGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  menuItem: {
    flexGrow: 1,
    flexBasis: '30%',
    backgroundColor: '#fff',
    borderColor: '#e2e8f0',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 6,
    minHeight: 92,
    justifyContent: 'center',
  },
  menuItemSoon: { backgroundColor: '#f8fafc', borderStyle: 'dashed', opacity: 0.75 },
  menuGlyph: { fontSize: 22 },
  menuLabel: { fontSize: 12, fontWeight: '800', color: '#0f172a', textAlign: 'center' },
  menuLabelSoon: { color: '#94a3b8' },
  soonTag: { fontSize: 8, fontWeight: '900', letterSpacing: 0.8, color: '#94a3b8' },
  footer: { textAlign: 'center', color: '#94a3b8', fontSize: 11, marginTop: 8, lineHeight: 16 },
  busy: { position: 'absolute', top: 12, right: 16 },
});
