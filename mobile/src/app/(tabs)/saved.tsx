import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';

import { EmptyState } from '@/components/EmptyState';
import { JobCard } from '@/components/JobCard';
import { loadBookmarks, saveBookmarks, toggleBookmark } from '@/lib/bookmarks';
import type { Job } from '@/lib/jobs';
import { colors } from '@/lib/theme';

export default function SavedJobsScreen() {
  const router = useRouter();
  const [bookmarks, setBookmarks] = useState<Job[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadBookmarks().then((rows) => {
        if (active) setBookmarks(rows);
      });
      return () => {
        active = false;
      };
    }, []),
  );

  const onToggle = (job: Job) => {
    setBookmarks((prev) => {
      const next = toggleBookmark(prev, job);
      void saveBookmarks(next);
      return next;
    });
  };

  return (
    <View style={styles.safe}>
      <SafeAreaView edges={['top']} style={styles.topInset} />
      <View style={styles.header}>
        <Text style={styles.title}>Saved Jobs</Text>
        <Text style={styles.subtitle}>
          {bookmarks.length} {bookmarks.length === 1 ? 'bookmark' : 'bookmarks'} on this device
        </Text>
      </View>

      <FlatList
        data={bookmarks}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <JobCard
            job={item}
            saved
            onToggleSave={() => onToggle(item)}
            onPress={() => router.push({ pathname: '/job/[id]', params: { id: item.id } })}
          />
        )}
        ListEmptyComponent={
          <EmptyState
            emoji="🔖"
            title="No saved jobs yet"
            message="Open any vacancy and tap the bookmark to keep it here for later."
            actionLabel="Browse Jobs"
            onAction={() => router.push('/')}
          />
        }
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topInset: { backgroundColor: colors.primary },
  safe: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  title: { fontSize: 21, fontWeight: '900', color: colors.white },
  subtitle: { marginTop: 3, fontSize: 12, fontWeight: '700', color: '#BBD9F2' },
  listContent: { padding: 16, paddingBottom: 28, flexGrow: 1 },
});
