import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AdminHeader } from '@/components/AdminHeader';
import { supabase } from '@/lib/supabase';
import { colors as Colors } from '@/lib/theme';
import { SafeAreaView } from 'react-native-safe-area-context';

type AccountRow = {
  role: string;
  name: string | null;
  mobile: string | null;
  email: string | null;
  auth_user_id: string | null;
  auth_linked: boolean;
  created_at: string | null;
};

const FILTERS = ['all', 'seeker', 'recruiter'] as const;

export default function UsersListScreen() {
  const [rows, setRows] = useState<AccountRow[] | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_list_accounts_auth');
    if (error || !Array.isArray(data)) {
      setRows([]);
      return;
    }
    setRows(data as AccountRow[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const confirmDelete = (row: AccountRow) => {
    Alert.alert(
      'Delete this account?',
      `${row.name || row.mobile || row.email || 'This account'} (${row.role}) will be PERMANENTLY removed — app profile, saved activity AND the Supabase login. The same email/mobile can then register as a brand-new user. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void doDelete(row) },
      ],
    );
  };

  const doDelete = async (row: AccountRow) => {
    if (!row.mobile) {
      Alert.alert('Cannot delete', 'This account has no mobile number on record.');
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('admin_delete_app_account_auth', {
        p_role: row.role,
        p_mobile: row.mobile,
      });
      if (error) throw new Error(error.message);
      if (data !== true) throw new Error('Server refused the delete (admin check failed).');
      setRows((prev) => prev?.filter((r) => !(r.role === row.role && r.mobile === row.mobile)) ?? []);
      Alert.alert(
        'Account deleted ✅',
        `${row.name || row.mobile} removed from the app AND from Supabase Auth (login deleted).`,
      );
    } catch (e) {
      Alert.alert('Delete failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const q = query.trim().toLowerCase();
  const visible = (rows ?? []).filter((r) => {
    if (filter !== 'all' && r.role !== filter) return false;
    if (!q) return true;
    return [r.name, r.mobile, r.email, r.role]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <AdminHeader title="Users List" />
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search name / mobile / email…"
          placeholderTextColor="#94a3b8"
          style={styles.search}
        />
        <View style={styles.filters}>
          {FILTERS.map((f) => (
            <TouchableOpacity
              key={f}
              onPress={() => setFilter(f)}
              style={[styles.chip, filter === f && styles.chipOn]}
            >
              <Text style={[styles.chipText, filter === f && styles.chipTextOn]}>
                {f === 'all' ? 'All' : f === 'seeker' ? 'Job Seekers' : 'Recruiters'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.count}>
          {rows === null ? 'Loading…' : `${visible.length} of ${rows.length} accounts`}
        </Text>

        {rows === null && <ActivityIndicator color="#0A4D8C" style={{ marginTop: 24 }} />}
        {rows?.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyGlyph}>👥</Text>
            <Text style={styles.emptyTitle}>No accounts yet</Text>
          </View>
        )}
        {visible.map((row) => (
          <View key={`${row.role}-${row.mobile}-${row.email}`} style={styles.card}>
            <View style={{ flex: 1 }}>
              <View style={styles.cardTop}>
                <Text style={styles.cardName} numberOfLines={1}>
                  {row.name || 'Unnamed account'}
                </Text>
                <View
                  style={[
                    styles.roleTag,
                    {
                      backgroundColor:
                        row.role === 'recruiter'
                          ? '#fef3c7'
                          : row.role === 'admin'
                            ? '#ede9fe'
                            : '#e0f2fe',
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.roleText,
                      {
                        color:
                          row.role === 'recruiter'
                            ? '#b45309'
                            : row.role === 'admin'
                              ? '#6d28d9'
                              : '#0369a1',
                      },
                    ]}
                  >
                    {row.role.toUpperCase()}
                  </Text>
                </View>
              </View>
              <Text style={styles.cardMeta} numberOfLines={1}>
                {row.mobile || 'no mobile'} • {row.email || 'no email'}
              </Text>
              <Text style={styles.cardMeta} numberOfLines={1}>
                {row.auth_linked ? '🔗 Auth linked' : '⚠️ No Auth user'}
                {row.created_at ? ` • joined ${String(row.created_at).slice(0, 10)}` : ''}
              </Text>
            </View>
            <TouchableOpacity
              disabled={busy}
              onPress={() => confirmDelete(row)}
              style={styles.delBtn}
            >
              <Text style={styles.delText}>Delete</Text>
            </TouchableOpacity>
          </View>
        ))}
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  body: { padding: 16, gap: 10 },
  search: {
    backgroundColor: '#fff',
    borderColor: '#cbd5e1',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 11,
    fontSize: 14,
    color: '#0f172a',
  },
  filters: { flexDirection: 'row', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  chipOn: { backgroundColor: '#0A4D8C', borderColor: '#0A4D8C' },
  chipText: { fontSize: 12.5, fontWeight: '700', color: '#475569' },
  chipTextOn: { color: '#fff' },
  count: { fontSize: 12, fontWeight: '800', color: '#64748b' },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 6 },
  emptyGlyph: { fontSize: 38 },
  emptyTitle: { fontSize: 15.5, fontWeight: '900', color: '#0f172a' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    borderColor: '#e2e8f0',
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardName: { fontSize: 14.5, fontWeight: '900', color: '#0f172a', flexShrink: 1 },
  roleTag: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  roleText: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 },
  cardMeta: { fontSize: 12, color: '#64748b', fontWeight: '600', marginTop: 3 },
  delBtn: {
    borderWidth: 1.5,
    borderColor: '#dc2626',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  delText: { color: '#dc2626', fontWeight: '900', fontSize: 12.5 },
});
