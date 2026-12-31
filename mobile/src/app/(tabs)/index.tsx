import { useFocusEffect, useRouter } from 'expo-router';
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

import { BannerAd } from '@/components/BannerAd';
import { EmptyState } from '@/components/EmptyState';
import { JobCard } from '@/components/JobCard';
import { SkeletonList } from '@/components/Skeleton';
import { Image } from 'react-native';
import { useJobs } from '@/context/jobs';
import { supabase } from '@/lib/supabase';
import { missingRequiredLabels, pickSeekerAccount } from '@/lib/profile';
import { FilterButton } from '@/components/FilterButton';
import { loadBookmarks, saveBookmarks, toggleBookmark } from '@/lib/bookmarks';
import {
  EMPTY_FILTERS,
  SALARY_BUCKETS,
  countActiveFilters,
  filterJobs,
  type Job,
  type JobFilters,
} from '@/lib/jobs';
import { colors, radius } from '@/lib/theme';
import { sheetBottomRoom } from '@/lib/layout';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const brandLogo = require('@/assets/images/icon.png');

const FILTER_LABELS: Record<string, string> = {
  state: 'State',
  hq: 'City',
  exp: 'Experience',
  division: 'Category',
  type: 'Job Type',
  salary: 'Salary',
};

/**
 * One labeled section of the filter sheet: a title plus wrapped option pills.
 * Selected pills are solid blue, unselected are outlined — with the number of
 * live vacancies next to every option.
 */
function FilterGroup({
  title,
  options,
  value,
  onSelect,
  note,
  rawOptions,
}: {
  title: string;
  options: [string, number][];
  value: string;
  onSelect: (value: string) => void;
  note?: string;
  rawOptions?: string[];
}) {
  const items: [string, number][] =
    rawOptions && rawOptions.length > 0 ? rawOptions.map((label) => [label, 0]) : options;
  return (
    <View style={styles.group}>
      <View style={styles.groupHead}>
        <Text style={styles.groupTitle}>{title}</Text>
        {note ? <Text style={styles.groupNote}>{note}</Text> : null}
      </View>
      <View style={styles.groupPills}>
        <TouchableOpacity
          style={[styles.pill, !value && styles.pillOn]}
          onPress={() => onSelect('')}
          activeOpacity={0.85}
        >
          <Text style={[styles.pillText, !value && styles.pillTextOn]}>All</Text>
        </TouchableOpacity>
        {items.map(([label, count]) => {
          const on = value === label;
          return (
            <TouchableOpacity
              key={label}
              style={[styles.pill, on && styles.pillOn]}
              onPress={() => onSelect(on ? '' : label)}
              activeOpacity={0.85}
            >
              <Text style={[styles.pillText, on && styles.pillTextOn]} numberOfLines={2}>
                {label}
              </Text>
              {count > 0 ? (
                <Text style={[styles.pillCount, on && styles.pillCountOn]}>{count}</Text>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export default function JobFeedScreen() {
  const router = useRouter();
  // The filter sheet is a Modal (no inherited SafeAreaView), so its
  // Apply/Clear row needs the device's own bottom inset.
  const insets = useSafeAreaInsets();
  const { jobs, loading, refreshing, error, reload, refresh } = useJobs();
  const [filters, setFilters] = useState<JobFilters>(EMPTY_FILTERS);
  // One grouped filter sheet (instead of a sheet per chip). `draft` is only
  // committed to `filters` when Apply is pressed.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState<JobFilters>(EMPTY_FILTERS);
  const [bookmarks, setBookmarks] = useState<Job[]>([]);
  // Blocking profile gaps for this Job Seeker (empty array = profile is ready
  // to send to recruiters). null = not fetched yet.
  const [gaps, setGaps] = useState<string[] | null>(null);

  useEffect(() => {
    void loadBookmarks().then(setBookmarks);
  }, []);

  /**
   * Re-read the SAVED profile from Supabase. Owner fix: this used to run once per mount,
   * so filling the fields and coming back to Home kept showing "Complete your profile".
   * It now runs on every focus (tab switch, back-navigation) and on pull-to-refresh, and
   * it evaluates the member's Job Seeker row even when that auth user also owns a
   * Recruiter account (rows are ordered by creation, so rows[0] was not always it).
   */
  const loadGaps = useCallback(async () => {
    try {
      const { data } = await supabase.rpc('list_auth_profiles_for_current_user');
      const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
      if (rows.length === 0) {
        setGaps([]);
        return;
      }
      const me = pickSeekerAccount(rows) as {
        role?: string;
        name?: string;
        mobile?: string;
        email?: string;
        profile?: Record<string, unknown>;
      } | null;
      if (!me || me.role !== 'seeker') {
        setGaps([]);
        return;
      }
      setGaps(missingRequiredLabels(me.profile ?? {}, { name: me.name, mobile: me.mobile, email: me.email }));
    } catch {
      // A failed read must never nag the member about fields that may well be filled —
      // the banner stays hidden until the server answers.
      setGaps([]);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadGaps();
    }, [loadGaps]),
  );

  const onToggleSave = useCallback((job: Job) => {
    setBookmarks((prev) => {
      const next = toggleBookmark(prev, job);
      void saveBookmarks(next);
      return next;
    });
  }, []);

  // Option lists + counts for the sheet.
  const sheetData = useMemo(() => {
    const stateScoped = draft.state ? jobs.filter((j) => j.state === draft.state) : jobs;
    const tally = (key: keyof Job, scope: Job[] = jobs) => {
      const counts = new Map<string, number>();
      for (const job of scope) {
        const value = job[key];
        if (typeof value === 'string' && value.trim()) {
          counts.set(value.trim(), (counts.get(value.trim()) ?? 0) + 1);
        }
      }
      return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    };
    return {
      states: tally('state'),
      cities: tally('hq', stateScoped),
      divisions: tally('division'),
      exps: tally('exp'),
      types: tally('type'),
    };
  }, [jobs, draft.state]);

  // Live "matching jobs" preview for the sticky footer.
  const draftMatches = useMemo(() => filterJobs(jobs, draft).length, [jobs, draft]);
  const draftActive = countActiveFilters(draft);

  const filtered = useMemo(() => filterJobs(jobs, filters), [jobs, filters]);
  // filterJobs only matches state/hq/exp chips — division handled here.
  const divisionFiltered = useMemo(
    () => (filters.division ? filtered.filter((j) => j.division === filters.division) : filtered),
    [filtered, filters.division],
  );
  const hasActiveFilters = Boolean(
    filters.query || countActiveFilters(filters) > 0,
  );

  const activeCount = countActiveFilters(filters);

  const openFilters = () => {
    setDraft(filters);
    setFiltersOpen(true);
  };

  const setDraftValue = (key: keyof JobFilters, value: string) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const applyFilters = () => {
    setFilters((prev) => ({ ...prev, ...draft }));
    setFiltersOpen(false);
  };

  const resetDraft = () =>
    setDraft((prev) => ({ ...prev, state: '', hq: '', exp: '', division: '', type: '', salary: '' }));

  const clearAll = () => {
    setFilters(EMPTY_FILTERS);
    setDraft(EMPTY_FILTERS);
  };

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

        <View style={styles.searchRow}>
          <View style={[styles.searchBox, { flex: 1, marginTop: 0 }]}>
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

          {/* Directly beside the search field, standard sliders glyph. */}
          <FilterButton onPress={openFilters} activeCount={activeCount} tint={colors.primary} />
        </View>

        <View style={styles.chipsRow}>

          {(['state', 'hq', 'exp', 'division', 'type', 'salary'] as const).map((key) => {
            const value = String(filters[key] ?? '');
            if (!value) return null;
            return (
              <TouchableOpacity
                key={key}
                style={styles.activePill}
                onPress={() => setFilters((prev) => ({ ...prev, [key]: '' }))}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Text style={styles.activePillText} numberOfLines={1}>
                  {FILTER_LABELS[key]}: {key === 'salary' ? SALARY_BUCKETS.find((b) => b.key === value)?.label ?? value : value}
                </Text>
                <Text style={styles.activePillX}>✕</Text>
              </TouchableOpacity>
            );
          })}

          {hasActiveFilters ? (
            <TouchableOpacity style={styles.chipClear} onPress={clearAll} activeOpacity={0.8}>
              <Text style={styles.chipClearText}>✕ Clear</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Only ever rendered when a REQUIRED field is genuinely missing, and it names
          exactly which ones — never a generic warning, and nothing once complete. */}
      {gaps && gaps.length > 0 ? (
        <TouchableOpacity
          style={styles.profilePrompt}
          activeOpacity={0.85}
          onPress={() => router.push('/my-profile')}
          testID="profile-complete-prompt"
        >
          <Text style={styles.profilePromptGlyph}>📝</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.profilePromptTitle}>
              Complete your profile to get shortlisted
            </Text>
            <Text style={styles.profilePromptText}>
              Missing: {gaps.join(', ')}
            </Text>
            <Text style={styles.profilePromptSub}>
              {gaps.length} required field{gaps.length === 1 ? '' : 's'} still empty on your saved
              profile.
            </Text>
          </View>
          <Text style={styles.profilePromptCta}>Fill now ›</Text>
        </TouchableOpacity>
      ) : null}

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
        ListFooterComponent={<BannerAd testID="banner-jobs-feed" />}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              // A pull-to-refresh re-checks the feed AND the saved profile, so a member
              // who just filled the fields in Profile sees the banner disappear here.
              void loadGaps();
              void refresh();
            }}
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
        visible={filtersOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFiltersOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setFiltersOpen(false)}
        >
          /* The sheet IS the tap-sink: an extra wrapper here would be a
             non-shrinkable flex child (React Native defaults flexShrink to 0),
             so the list could not give up height and the footer overflowed the
             box. Collapsing the two keeps header + list + footer as direct
             children of the padded sheet. */
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => undefined}
            style={[styles.modalSheet, { paddingBottom: sheetBottomRoom(insets.bottom, 16) }]}
          >
              <View style={styles.modalHandle} />
              <View style={styles.modalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>Filter vacancies</Text>
                  <Text style={styles.modalSub}>
                    {draftMatches} of {jobs.length} {jobs.length === 1 ? 'job matches' : 'jobs match'}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setFiltersOpen(false)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.modalClose}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.modalList} showsVerticalScrollIndicator={false}>
                <FilterGroup
                  title="📍 State"
                  options={sheetData.states}
                  value={draft.state}
                  onSelect={(v) => setDraftValue('state', v)}
                />
                <FilterGroup
                  title="🏙️ City / HQ"
                  options={sheetData.cities}
                  value={draft.hq}
                  onSelect={(v) => setDraftValue('hq', v)}
                  note={draft.state ? `Cities in ${draft.state}` : undefined}
                />
                <FilterGroup
                  title="🧪 Category / Segment"
                  options={sheetData.divisions}
                  value={String(draft.division ?? '')}
                  onSelect={(v) => setDraftValue('division', v)}
                />
                <FilterGroup
                  title="🧑‍💼 Experience"
                  options={sheetData.exps}
                  value={draft.exp}
                  onSelect={(v) => setDraftValue('exp', v)}
                />
                <FilterGroup
                  title="💰 Salary"
                  options={[]}
                  rawOptions={SALARY_BUCKETS.map((b) => b.label)}
                  value={SALARY_BUCKETS.find((b) => b.key === (draft.salary ?? ''))?.label ?? ''}
                  onSelect={(label) =>
                    setDraftValue('salary', SALARY_BUCKETS.find((b) => b.label === label)?.key ?? '')
                  }
                />
                <FilterGroup
                  title="💼 Job Type"
                  options={sheetData.types}
                  value={String(draft.type ?? '')}
                  onSelect={(v) => setDraftValue('type', v)}
                />
                <View style={{ height: 12 }} />
              </ScrollView>

              {/* Sticky action bar: always visible while scrolling options */}
              <View style={styles.sheetFooter}>
                <TouchableOpacity style={styles.resetBtn} onPress={resetDraft} disabled={draftActive === 0}>
                  <Text style={[styles.resetBtnText, draftActive === 0 && { opacity: 0.45 }]}>
                    Reset All
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.applyBtn} onPress={applyFilters} activeOpacity={0.9}>
                  <Text style={styles.applyBtnText}>
                    Apply Filters{draftActive > 0 ? ` (${draftActive})` : ''} • {draftMatches}
                  </Text>
                </TouchableOpacity>
              </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  activePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#e8f1fb',
    borderWidth: 1,
    borderColor: '#c7ddf5',
    maxWidth: 190,
  },
  activePillText: { fontSize: 11.5, fontWeight: '800', color: colors.primaryDark },
  activePillX: { fontSize: 11, fontWeight: '900', color: '#64748b' },
  modalSub: { fontSize: 11.5, fontWeight: '700', color: '#64748b', marginTop: 1 },
  group: { marginBottom: 16 },
  groupHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 8 },
  groupTitle: { fontSize: 13, fontWeight: '900', color: '#0f172a' },
  groupNote: { fontSize: 11, fontWeight: '600', color: '#94a3b8', flexShrink: 1 },
  groupPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: '#dbe3ec',
  },
  pillOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { fontSize: 12.5, fontWeight: '800', color: '#334155', maxWidth: 190 },
  pillTextOn: { color: '#fff' },
  pillCount: { fontSize: 10.5, fontWeight: '900', color: '#94a3b8' },
  pillCountOn: { color: '#dbeafe' },
  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e2e8f0',
    backgroundColor: '#fff',
  },
  resetBtn: {
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  resetBtnText: { color: '#475569', fontSize: 13, fontWeight: '900' },
  applyBtn: {
    flex: 1,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
  },
  applyBtnText: { color: '#fff', fontSize: 13.5, fontWeight: '900' },
  profilePrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 14,
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  profilePromptGlyph: { fontSize: 20 },
  profilePromptTitle: { fontSize: 13, fontWeight: '900', color: '#92400e' },
  profilePromptText: { fontSize: 11.5, fontWeight: '700', color: '#b45309', marginTop: 1, lineHeight: 15 },
  profilePromptSub: { fontSize: 10, fontWeight: '600', color: '#92400e', opacity: 0.85, marginTop: 2 },
  profilePromptCta: { fontSize: 12, fontWeight: '900', color: colors.primary },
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
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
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
    maxHeight: '78%',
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
  // The sheet box is capped by maxHeight, so the list MUST be allowed to
  // shrink. With only flexGrow: 0 the options kept their natural height,
  // the sheet overflowed and its footer row was pushed below the padded
  // box — under the navigation bar. This is what the earlier paddingBottom
  // fixes could not solve.
  modalList: { flexGrow: 0, flexShrink: 1 },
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
