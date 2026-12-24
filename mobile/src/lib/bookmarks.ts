import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Job } from '@/lib/jobs';

/** Bookmarks are stored locally on the device (AsyncStorage). */
const BOOKMARKS_KEY = 'pjs.bookmarks.v1';

export async function loadBookmarks(): Promise<Job[]> {
  try {
    const raw = await AsyncStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Job[]) : [];
  } catch {
    return [];
  }
}

export async function saveBookmarks(jobs: Job[]): Promise<void> {
  try {
    await AsyncStorage.setItem(BOOKMARKS_KEY, JSON.stringify(jobs));
  } catch {
    // Local-only best effort — a failed write never breaks the screen.
  }
}

export const isBookmarked = (bookmarks: Job[], jobId: string): boolean =>
  bookmarks.some((job) => job.id === jobId);

/** Returns the next bookmark list after toggling one job. */
export const toggleBookmark = (bookmarks: Job[], job: Job): Job[] =>
  isBookmarked(bookmarks, job.id)
    ? bookmarks.filter((item) => item.id !== job.id)
    : [job, ...bookmarks];
