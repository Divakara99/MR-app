import { useCallback, useState } from 'react';
import {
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

export default function ManageVacanciesScreen() {
  const { jobs, reload } = useJobs();
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [reload]);

  const confirmDelete = (id: string, label: string) => {
    Alert.alert('Delete this job?', `${label} will be removed from the feed for everyone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void doDelete(id) },
    ]);
  };

  const doDelete = async (id: string) => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('delete_app_sync_record', {
        p_collection_key: 'jobs',
        p_record_id: id,
      });
      if (error) throw new Error(error.message);
      await reload();
    } catch (e) {
      Alert.alert('Delete failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const confirmClearAll = () => {
    Alert.alert(
      'Clear ALL vacancies?',
      `This deletes all ${jobs.length} live jobs from the feed for every user. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete All', style: 'destructive', onPress: () => void doClearAll() },
      ],
    );
  };

  const doClearAll = async () => {
    setBusy(true);
    try {
      const results = await Promise.all(
        jobs.map((j) =>
          supabase.rpc('delete_app_sync_record', {
            p_collection_key: 'jobs',
            p_record_id: j.id,
          }),
        ),
      );
      const firstError = results.find((r) => r.error)?.error;
      if (firstError) throw new Error(firstError.message);
      await reload();
      Alert.alert('Cleared', 'All vacancies were removed from the feed.');
    } catch (e) {
      Alert.alert('Clear failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <AdminHeader title="Manage Vacancies" />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.toolbar}>
          <Text style={styles.count}>
            {jobs.length} live {jobs.length === 1 ? 'vacancy' : 'vacancies'}
          </Text>
          {jobs.length > 0 && (
            <TouchableOpacity disabled={busy} onPress={confirmClearAll} style={styles.clearBtn}>
              <Text style={styles.clearText}>Clear all</Text>
            </TouchableOpacity>
          )}
        </View>

        {jobs.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyGlyph}>🧳</Text>
            <Text style={styles.emptyTitle}>No live vacancies</Text>
            <Text style={styles.emptyText}>Post the first vacancy from Post Vacancy.</Text>
          </View>
        )}

        {jobs.map((job) => (
          <TouchableOpacity
            key={job.id}
            style={styles.card}
            activeOpacity={0.85}
            onPress={() => router.push({ pathname: '/job/[id]', params: { id: job.id } })}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {job.company} • {job.title}
              </Text>
              <Text style={styles.cardMeta} numberOfLines={1}>
                {[job.hq || job.state, job.ctc].filter(Boolean).join(' • ')}
              </Text>
              <View style={styles.tags}>
                {job.urgent && (
                  <View style={[styles.tag, { backgroundColor: '#fef3c7' }]}>
                    <Text style={[styles.tagText, { color: '#b45309' }]}>URGENT</Text>
                  </View>
                )}
                <View style={[styles.tag, { backgroundColor: '#e0f2fe' }]}>
                  <Text style={[styles.tagText, { color: '#0369a1' }]}>
                    {job.postedByRole === 'seeker' ? 'SEEKER' : 'RECRUITER'}
                  </Text>
                </View>
              </View>
            </View>
            {/* Full details first, then a real editor — the card itself opens
                the job, so Admin never has to guess what a posting says. */}
            <TouchableOpacity
              onPress={() => router.push({ pathname: '/admin/post', params: { edit: job.id } })}
              style={styles.editBtn}
            >
              <Text style={styles.editText}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={busy}
              onPress={() => confirmDelete(job.id, `${job.company} • ${job.title}`)}
              style={styles.delBtn}
            >
              <Text style={styles.delText}>Delete</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        ))}
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  body: { padding: 16, gap: 12 },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { fontSize: 13.5, fontWeight: '900', color: '#0f172a' },
  clearBtn: {
    borderWidth: 1.5,
    borderColor: '#dc2626',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  clearText: { color: '#dc2626', fontWeight: '900', fontSize: 12.5 },
  empty: { alignItems: 'center', paddingVertical: 46, gap: 6 },
  emptyGlyph: { fontSize: 40 },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a' },
  emptyText: { fontSize: 13, color: '#64748b' },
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
  cardTitle: { fontSize: 14.5, fontWeight: '900', color: '#0f172a' },
  cardMeta: { fontSize: 12, color: '#64748b', fontWeight: '600', marginTop: 3 },
  tags: { flexDirection: 'row', gap: 6, marginTop: 7 },
  tag: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  tagText: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 },
  editBtn: {
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  editText: { color: Colors.primary, fontWeight: '900', fontSize: 12.5 },
  delBtn: {
    borderWidth: 1.5,
    borderColor: '#dc2626',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  delText: { color: '#dc2626', fontWeight: '900', fontSize: 12.5 },
});
