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
import { colors as Colors } from '@/lib/theme';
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

const STATUS_TONE: Record<string, { bg: string; fg: string }> = {
  paid: { bg: '#dcfce7', fg: '#15803d' },
  pending: { bg: '#fef3c7', fg: '#b45309' },
  failed: { bg: '#fee2e2', fg: '#b91c1c' },
};

export default function PurchaseListScreen() {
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

  const confirmStatus = (row: PurchaseRow, status: 'paid' | 'pending' | 'failed') => {
    const verb = status === 'paid' ? 'mark as PAID' : status === 'failed' ? 'mark as FAILED' : 'move back to PENDING';
    Alert.alert(
      `Confirm: ${verb}?`,
      `${row.name || row.mobile || row.id} • ${row.plan || 'plan'} • ₹${row.amount_inr ?? '—'} (${row.method || '—'})`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm', style: status === 'failed' ? 'destructive' : 'default', onPress: () => void doStatus(row, status) },
      ],
    );
  };

  const doStatus = async (row: PurchaseRow, status: 'paid' | 'pending' | 'failed') => {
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
      Alert.alert('Updated', `Purchase marked ${status}.`);
    } catch (e) {
      Alert.alert('Update failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <AdminHeader title="Purchase List" />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Text style={styles.intro}>
          Every plan purchase with its payment status — UPI, Play Billing and manual reviews.
        </Text>

        {rows === null && <ActivityIndicator color="#0A4D8C" style={{ marginTop: 24 }} />}
        {rows?.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyGlyph}>🧾</Text>
            <Text style={styles.emptyTitle}>No purchases yet</Text>
            <Text style={styles.emptyText}>Paid plans will appear here instantly.</Text>
          </View>
        )}
        {rows?.map((row) => {
          const tone = STATUS_TONE[row.status ?? ''] ?? { bg: '#f1f5f9', fg: '#475569' };
          return (
            <View key={row.id} style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.cardName} numberOfLines={1}>
                  {row.name || row.mobile || row.email || row.id}
                </Text>
                <View style={[styles.statusTag, { backgroundColor: tone.bg }]}>
                  <Text style={[styles.statusText, { color: tone.fg }]}>
                    {(row.status ?? 'unknown').toUpperCase()}
                  </Text>
                </View>
              </View>
              <Text style={styles.cardMeta} numberOfLines={1}>
                {row.plan || 'plan'} • ₹{row.amount_inr ?? '—'} • {row.method || 'method n/a'}
              </Text>
              <Text style={styles.cardMeta} numberOfLines={1}>
                {row.transaction_id ? `TXN ${row.transaction_id}` : 'No transaction id'}
                {row.purchased_at ? ` • ${String(row.purchased_at).slice(0, 10)}` : ''}
                {row.expires_at ? ` → expires ${String(row.expires_at).slice(0, 10)}` : ''}
              </Text>
              <View style={styles.actions}>
                {row.status !== 'paid' && (
                  <TouchableOpacity
                    disabled={busyId === row.id}
                    onPress={() => confirmStatus(row, 'paid')}
                    style={styles.primaryBtn}
                  >
                    <Text style={styles.primaryText}>
                      {busyId === row.id ? '…' : 'Mark Paid'}
                    </Text>
                  </TouchableOpacity>
                )}
                {row.status !== 'failed' && (
                  <TouchableOpacity
                    disabled={busyId === row.id}
                    onPress={() => confirmStatus(row, 'failed')}
                    style={styles.dangerBtn}
                  >
                    <Text style={styles.dangerText}>Mark Failed</Text>
                  </TouchableOpacity>
                )}
                {row.status === 'paid' && (
                  <TouchableOpacity
                    disabled={busyId === row.id}
                    onPress={() => confirmStatus(row, 'pending')}
                    style={styles.ghostBtn}
                  >
                    <Text style={styles.ghostText}>Set Pending</Text>
                  </TouchableOpacity>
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
  screen: { flex: 1, backgroundColor: Colors.background },
  body: { padding: 16, gap: 12 },
  intro: { color: '#475569', fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 6 },
  emptyGlyph: { fontSize: 38 },
  emptyTitle: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  emptyText: { fontSize: 13, color: '#64748b' },
  card: {
    backgroundColor: '#fff',
    borderColor: '#e2e8f0',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 4,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardName: { fontSize: 14.5, fontWeight: '900', color: '#0f172a', flex: 1 },
  statusTag: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  statusText: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 },
  cardMeta: { fontSize: 12, color: '#64748b', fontWeight: '600', marginTop: 2 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 9 },
  primaryBtn: {
    backgroundColor: '#0A4D8C',
    borderRadius: 999,
    paddingHorizontal: 15,
    paddingVertical: 8,
  },
  primaryText: { color: '#fff', fontWeight: '900', fontSize: 12.5 },
  dangerBtn: {
    borderWidth: 1.5,
    borderColor: '#dc2626',
    borderRadius: 999,
    paddingHorizontal: 15,
    paddingVertical: 8,
  },
  dangerText: { color: '#dc2626', fontWeight: '900', fontSize: 12.5 },
  ghostBtn: {
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    borderRadius: 999,
    paddingHorizontal: 15,
    paddingVertical: 8,
  },
  ghostText: { color: '#475569', fontWeight: '900', fontSize: 12.5 },
});
