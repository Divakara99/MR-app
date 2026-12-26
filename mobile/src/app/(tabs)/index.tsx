import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { JobCard } from '@/components/JobCard';
import { SkeletonList } from '@/components/Skeleton';
import { Image } from 'react-native';
import { useJobs } from '@/context/jobs';
import { loadBookmarks, saveBookmarks, toggleBookmark } from '@/lib/bookmarks';
import {
  EMPTY_FILTERS,
  filterJobs,
  uniqueJobValues,
  type Job,
  type JobFilters,
} from '@/lib/jobs';
import { colors, radius } from '@/lib/theme';

type ChipKey = 'state' | 'hq' | 'exp' | 'division';

const brandLogo = require('@/assets/images/icon.png');

const CHIP_LABELS: Record<ChipKey, string> = {
  state: 'State',
  hq: 'HQ',
  exp: 'Experience',
  division: 'Division',
};

export default function JobFeedScreen() {
  const router = useRouter();
  const { jobs, loading, refreshing, error, reload, refresh } = useJobs();
  const [filters, setFilters] = useState<JobFilters>(EMPTY_FILTERS);
  const [modal, setModal] = useState<ChipKey | null>(null);
  const [bookmarks, setBookmarks] = useState<Job[]>([]);

  useEffect(() => {
    void loadBookmarks().then(setBookmarks);
  }, []);

  const onToggleSave = useCallback((job: Job) => {
    setBookmarks((prev) => {
      const next = toggleBookmark(prev, job);
      void saveBookmarks(next);
      return next;
    });
  }, []);

  const options = useMemo(() => {
    if (modal) return uniqueJobValues(jobs, modal);
    return [];
  }, [modal, jobs]);

  // Occurrence counts so the filter sheet is easy to trust.
  const optionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (modal) {
      for (const job of jobs) {
        const value = job[modal];
        if (typeof value === 'string' && value.trim()) {
          counts.set(value.trim(), (counts.get(value.trim()) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [modal, jobs]);

  const filtered = useMemo(() => filterJobs(jobs, filters), [jobs, filters]);
  // filterJobs only matches state/hq/exp chips — division handled here.
  const divisionFiltered = useMemo(
    () => (filters.division ? filtered.filter((j) => j.division === filters.division) : filtered),
    [filtered, filters.division],
  );
  const hasActiveFilters = Boolean(
    filters.state || filters.hq || filters.exp || filters.division || filters.query,
  );

  const chipValue = (key: ChipKey): string => filters[key] ?? '';

  const setChipValue = (key: ChipKey, value: string) =>
    setFilters((prev) => ({ ...prev, [key]: value }));

  const openJob = (id: string) =>
    router.push({ pathname: '/job/[id]', params: { id } });

  const listEmpty = () => {
    if (loading) return <SkeletonList />;
    if (error && jobs.length === 0) {
      return (
        <EmptyState
          emoji="📡"
          title="Could not load vacancies"
          message={error}
          actionLabel="Retry"
          onAction={() => void reload()}
        />
      );
    }
    if (hasActiveFilters) {
      return (
        <EmptyState
          emoji="🔎"
          title="No matching vacancies"
          message="Try a different search or clear the filters."
          actionLabel="Clear filters"
          onAction={() => setFilters(EMPTY_FILTERS)}
        />
      );
    }
    return (
      <EmptyState
        emoji="🧳"
        title="No vacancies right now"
        message="New verified pharma jobs are added daily — check back soon."
        actionLabel="Refresh"
        onAction={() => void refresh()}
      />
    );
  };

  return (
    <View style={styles.safe}>
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <Image source={brandLogo} style={styles.brandLogo} resizeMode="contain" />
          <View>
            <Text style={styles.brand}>Pharma Jobs Sales</Text>
            <Text style={styles.tagline}>The MR to NSM Jobs Network</Text>
          </View>
        </View>

        <View style={styles.searchBox}>
          <Text style={styles.searchIcon}>🔍</Text>
          <TextInput
            style={styles.searchInput}
            value={filters.query}
            onChangeText={(value) => setFilters((prev) => ({ ...prev, query: value }))}
            placeholder="Search company, role, city, division…"
            placeholderTextColor="#94A3B8"
            returnKeyType="search"
          />
          {filters.query ? (
            <TouchableOpacity
              onPress={() => setFilters((prev) => ({ ...prev, query: '' }))}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.searchClear}>✕</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {(['state', 'hq', 'exp'] as ChipKey[]).map((key) => {
            const value = chipValue(key);
            return (
              <TouchableOpacity
                key={key}
                style={[styles.chip, value ? styles.chipActive : null]}
                onPress={() => setModal(key)}
                activeOpacity={0.8}
              >
                <Text style={[styles.chipText, value ? styles.chipTextActive : null]}>
                  {value ? `${CHIP_LABELS[key]}: ${value}` : `${CHIP_LABELS[key]} ▾`}
                </Text>
              </TouchableOpacity>
            );
          })}
          {hasActiveFilters ? (
            <TouchableOpacity
              style={styles.chipClear}
              onPress={() => setFilters(EMPTY_FILTERS)}
              activeOpacity={0.8}
            >
              <Text style={styles.chipClearText}>✕ Clear</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </View>

      <FlatList
        data={divisionFiltered}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <JobCard
            job={item}
            saved={bookmarks.some((b) => b.id === item.id)}
            onToggleSave={() => onToggleSave(item)}
            onPress={() => openJob(item.id)}
          />
        )}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
        ListHeaderComponent={
          loading || error ? undefined : (
            <View style={styles.countRow}>
              <Text style={styles.count}>
                {divisionFiltered.length} {divisionFiltered.length === 1 ? 'vacancy' : 'vacancies'}
                {divisionFiltered.length !== jobs.length ? ` of ${jobs.length}` : ''}
              </Text>
              <TouchableOpacity
                style={styles.refreshBtn}
                onPress={() => void refresh()}
                activeOpacity={0.7}
              >
                <Text style={styles.refreshText}>↻ Refresh</Text>
              </TouchableOpacity>
            </View>
          )
        }
        ListEmptyComponent={listEmpty()}
        showsVerticalScrollIndicator={false}
      />

      <Modal
        visible={modal !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setModal(null)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setModal(null)}
        >
          <View style={styles.modalSheet}>
            <TouchableOpacity activeOpacity={1} onPress={() => undefined}>
              <View style={styles.modalHandle} />
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  Filter by {modal ? CHIP_LABELS[modal] : ''}
                </Text>
                <TouchableOpacity
                  onPress={() => setModal(null)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.modalClose}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.modalList} showsVerticalScrollIndicator={false}>
                <TouchableOpacity
                  style={[
                    styles.optionRow,
                    modal && !chipValue(modal) && styles.optionRowActive,
                  ]}
                  onPress={() => {
                    if (modal) setChipValue(modal, '');
                    setModal(null);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      modal && !chipValue(modal) && styles.optionTextActive,
                    ]}
                  >
                    All
                  </Text>
                  {modal && !chipValue(modal) ? <Text style={styles.optionCheck}>✓</Text> : null}
                </TouchableOpacity>

                {options.map((option) => {
                  const active = modal !== null && chipValue(modal) === option;
                  return (
                    <TouchableOpacity
                      key={option}
                      style={[styles.optionRow, active && styles.optionRowActive]}
                      onPress={() => {
                        if (modal) setChipValue(modal, option);
                        setModal(null);
                      }}
                    >
                      <Text style={[styles.optionText, active && styles.optionTextActive]} numberOfLines={1}>
                        {option}
                        {optionCounts.get(option) ? `  (${optionCounts.get(option)})` : ''}
                      </Text>
                      {active ? <Text style={styles.optionCheck}>✓</Text> : null}
                    </TouchableOpacity>
                  );
                })}
                {options.length === 0 ? (
                  <Text style={styles.modalEmpty}>No options available yet.</Text>
                ) : null}
              </ScrollView>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandLogo: { width: 42, height: 42, borderRadius: 10, backgroundColor: '#fff' },
  brand: { fontSize: 21, fontWeight: '900', color: colors.white },
  tagline: { marginTop: 2, fontSize: 11.5, fontWeight: '700', color: '#BBD9F2' },
  searchBox: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    paddingHorizontal: 14,
    height: 46,
  },
  searchIcon: { fontSize: 14, marginRight: 8 },
  searchInput: { flex: 1, fontSize: 14.5, color: colors.text, paddingVertical: 0 },
  searchClear: { fontSize: 14, color: colors.textMuted, fontWeight: '800', paddingLeft: 6 },
  chipsRow: { gap: 8, paddingTop: 12 },
  chip: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: radius.xl,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  chipActive: { backgroundColor: colors.white, borderColor: colors.white },
  chipText: { color: colors.white, fontSize: 12.5, fontWeight: '800' },
  chipTextActive: { color: colors.primary },
  chipClear: {
    backgroundColor: colors.amber,
    borderRadius: radius.xl,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipClearText: { color: '#7C2D12', fontSize: 12.5, fontWeight: '900' },
  listContent: { padding: 16, paddingBottom: 28, flexGrow: 1 },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  count: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  refreshBtn: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.xl,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  refreshText: { fontSize: 12.5, fontWeight: '900', color: colors.primary },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingBottom: 28,
    maxHeight: '72%',
  },
  modalHandle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.border,
    marginTop: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  modalTitle: { fontSize: 16.5, fontWeight: '900', color: colors.text },
  modalClose: { fontSize: 17, fontWeight: '900', color: colors.textMuted, padding: 4 },
  modalList: { flexGrow: 0 },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: '#F8FAFC',
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  optionRowActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  optionText: { fontSize: 14.5, fontWeight: '700', color: colors.text, flex: 1 },
  optionTextActive: { color: colors.primary },
  optionCheck: { fontSize: 15, fontWeight: '900', color: colors.primary },
  modalEmpty: {
    textAlign: 'center',
    color: colors.textMuted,
    fontSize: 13.5,
    fontWeight: '600',
    paddingVertical: 18,
  },
});
