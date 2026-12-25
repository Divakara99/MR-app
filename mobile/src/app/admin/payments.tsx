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
import { AdminHeader } from '@/components/AdminHeader';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';
import { SafeAreaView } from 'react-native-safe-area-context';

type PurchaseRow = {
  id: string;
  role: string;
  name: string | null;
  mobile: string | null;
  email: string | null;
  plan: string | null;
  amount_inr: number | null;
  method: string | null;
  status: string | null;
  transaction_id: string | null;
  purchased_at: string | null;
  expires_at: string | null;
};

const isGooglePlay = (row: PurchaseRow) =>
  (row.method ?? '').trim().toLowerCase().startsWith('google play');

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

export default function PaymentsListScreen() {
  const [rows, setRows] = useState<PurchaseRow[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_list_purchases_auth');
    if (error || !Array.isArray(data)) {
      setRows([]);
      return;
    }
    setRows(data as PurchaseRow[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const paid = (rows ?? []).filter((r) => r.status === 'paid');
  const totalRevenue = paid.reduce((sum, r) => sum + (Number(r.amount_inr) || 0), 0);
  const now = new Date();
  const thisMonthRevenue = paid
    .filter((r) => {
      if (!r.purchased_at) return false;
      const d = new Date(r.purchased_at);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    })
    .reduce((sum, r) => sum + (Number(r.amount_inr) || 0), 0);
  const failedPending = (rows ?? []).filter((r) => r.status !== 'paid').length;

  const confirmStatus = (row: PurchaseRow, status: 'paid' | 'failed') => {
    const verb = status === 'paid' ? 'confirm as PAID' : 'mark INVALID (failed)';
    Alert.alert(
      `Payment: ${verb}?`,
      `${row.name || row.mobile || row.id} • ₹${row.amount_inr ?? '—'} • ${row.transaction_id ?? 'no reference'}\n\nCross-check the reference in your receiving app first.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: status === 'paid' ? 'Confirm Paid' : 'Mark Invalid',
          style: status === 'paid' ? 'default' : 'destructive',
          onPress: () => void doStatus(row, status),
        },
      ],
    );
  };

  const doStatus = async (row: PurchaseRow, status: 'paid' | 'failed') => {
    setBusyId(row.id);
    try {
      const { data, error } = await supabase.rpc('admin_update_app_purchase_status_auth', {
        p_purchase_id: row.id,
        p_transaction_id: row.transaction_id ?? '',
        p_status: status,
      });
      if (error) throw new Error(error.message);
      if (data !== true) throw new Error('Server refused the update (admin check failed).');
      setRows((prev) => prev?.map((r) => (r.id === row.id ? { ...r, status } : r)) ?? []);
      Alert.alert('Updated', `Payment marked ${status}.`);
    } catch (e) {
      Alert.alert('Update failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <AdminHeader title="Payment List" />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Text style={styles.intro}>
          Every payment transaction with amount, method and status. Cross-check each manual UPI/bank
          reference in your receiving app. If a reference is fake or money was not received, mark it
          invalid; restore it if changed by mistake. Google Play rows are managed through Google Play
          Console, not the manual buttons.
        </Text>

        <View style={styles.statsGrid}>
          <View style={[styles.stat, { backgroundColor: '#ecfdf5' }]}>
            <Text style={[styles.statLabel, { color: '#047857' }]}>Total Collected</Text>
            <Text style={[styles.statValue, { color: '#047857' }]}>
              ₹{totalRevenue.toLocaleString('en-IN')}
            </Text>
          </View>
          <View style={[styles.stat, { backgroundColor: '#f0f9ff' }]}>
            <Text style={[styles.statLabel, { color: '#0369a1' }]}>This Month</Text>
            <Text style={[styles.statValue, { color: '#0369a1' }]}>
              ₹{thisMonthRevenue.toLocaleString('en-IN')}
            </Text>
          </View>
          <View style={[styles.stat, { backgroundColor: '#f8fafc' }]}>
            <Text style={styles.statLabel}>Successful</Text>
            <Text style={styles.statValue}>{paid.length}</Text>
          </View>
          <View style={[styles.stat, { backgroundColor: '#fef2f2' }]}>
            <Text style={[styles.statLabel, { color: '#b91c1c' }]}>Failed / Pending</Text>
            <Text style={[styles.statValue, { color: '#b91c1c' }]}>{failedPending}</Text>
          </View>
        </View>

        {rows === null && <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />}
        {rows?.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyGlyph}>💳</Text>
            <Text style={styles.emptyTitle}>No payments yet</Text>
            <Text style={styles.emptyText}>
              Starter and Pro payments will be listed here with transaction IDs.
            </Text>
          </View>
        )}

        {rows?.map((row) => {
          const google = isGooglePlay(row);
          const tone =
            row.status === 'paid'
              ? { bg: '#059669', fg: '#fff' }
              : row.status === 'pending'
                ? { bg: '#fef3c7', fg: '#b45309' }
                : { bg: '#dc2626', fg: '#fff' };
          return (
            <View key={row.id} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={[styles.methodIcon, { backgroundColor: google ? '#020617' : '#059669' }]}>
                  <Text style={styles.methodIconText}>{google ? '▶' : '₹'}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.txn} numberOfLines={1}>
                    {row.transaction_id || 'NO REFERENCE'}
                  </Text>
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    {row.name || '—'}
                    {row.plan ? ` • ${row.plan} Plan` : ''}
                    {row.mobile ? ` • +91 ${row.mobile}` : ''}
                  </Text>
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    {row.method || '—'} • {fmtDate(row.purchased_at)}
                    {google ? ' • Google order ID above' : ''}
                  </Text>
                </View>
                <View style={styles.amountBox}>
                  <Text style={styles.amount}>₹{Number(row.amount_inr) || 0}</Text>
                  <View style={[styles.statusTag, { backgroundColor: tone.bg }]}>
                    <Text style={[styles.statusText, { color: tone.fg }]}>
                      {row.status === 'paid' ? 'PAID' : (row.status ?? 'UNKNOWN').toUpperCase()}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.actions}>
                {google ? (
                  <View style={styles.googleTag}>
                    <Text style={styles.googleTagText}>GOOGLE VERIFIED • MANAGE IN PLAY CONSOLE</Text>
                  </View>
                ) : (
                  <>
                    {row.status === 'paid' && (
                      <TouchableOpacity
                        disabled={busyId === row.id}
                        onPress={() => confirmStatus(row, 'failed')}
                        style={styles.dangerBtn}
                      >
                        <Text style={styles.dangerText}>
                          {busyId === row.id ? 'Updating…' : 'Mark Invalid'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    {row.status === 'pending' && (
                      <>
                        <TouchableOpacity
                          disabled={busyId === row.id}
                          onPress={() => confirmStatus(row, 'paid')}
                          style={styles.primaryBtn}
                        >
                          <Text style={styles.primaryText}>
                            {busyId === row.id ? 'Updating…' : 'Confirm Paid'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          disabled={busyId === row.id}
                          onPress={() => confirmStatus(row, 'failed')}
                          style={styles.dangerBtn}
                        >
                          <Text style={styles.dangerText}>Mark Invalid</Text>
                        </TouchableOpacity>
                      </>
                    )}
                    {row.status === 'failed' && (
                      <TouchableOpacity
                        disabled={busyId === row.id}
                        onPress={() => confirmStatus(row, 'paid')}
                        style={styles.primaryBtn}
                      >
                        <Text style={styles.primaryText}>
                          {busyId === row.id ? 'Updating…' : 'Restore Paid'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </>
                )}
              </View>
            </View>
          );
        })}
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { padding: 16, gap: 12 },
  intro: { color: '#475569', fontSize: 12, lineHeight: 17, fontWeight: '600' },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { flexGrow: 1, flexBasis: '46%', borderRadius: 14, padding: 12 },
  statLabel: { fontSize: 11, fontWeight: '800', color: '#64748b' },
  statValue: { fontSize: 21, fontWeight: '900', color: '#0f172a', marginTop: 3 },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 6 },
  emptyGlyph: { fontSize: 38 },
  emptyTitle: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  emptyText: { fontSize: 12.5, color: '#64748b', textAlign: 'center' },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 14, padding: 12, gap: 10 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  methodIcon: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  methodIconText: { color: '#fff', fontSize: 17, fontWeight: '900' },
  txn: { fontFamily: 'monospace', fontSize: 12, fontWeight: '900', color: '#0f172a' },
  cardMeta: { fontSize: 11.5, color: '#64748b', fontWeight: '600', marginTop: 2 },
  amountBox: { alignItems: 'flex-end', gap: 5 },
  amount: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  statusTag: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  statusText: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primaryBtn: { backgroundColor: '#ecfdf5', borderWidth: 1.5, borderColor: '#a7f3d0', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  primaryText: { color: '#047857', fontWeight: '900', fontSize: 12 },
  dangerBtn: { borderWidth: 1.5, borderColor: '#fecaca', backgroundColor: '#fef2f2', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  dangerText: { color: '#b91c1c', fontWeight: '900', fontSize: 12 },
  googleTag: { backgroundColor: '#020617', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  googleTagText: { color: '#fff', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.4 },
});
