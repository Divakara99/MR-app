import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useAuth } from '@/context/auth';
import { fetchJobs } from '@/lib/jobs';
import type { Job } from '@/lib/jobs';

type JobsContextValue = {
  jobs: Job[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  reload: () => Promise<void>;
  refresh: () => Promise<void>;
};

const JobsContext = createContext<JobsContextValue | undefined>(undefined);

/**
 * Loads live vacancies once per signed-in session through the existing
 * list_app_sync_records RPC, and re-loads whenever auth state changes.
 */
export function JobsProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(
    async (mode: 'initial' | 'refresh') => {
      if (!session) {
        setJobs([]);
        setError(null);
        setLoading(false);
        setRefreshing(false);
        return;
      }
      const id = ++requestId.current;
      if (mode === 'initial') setLoading(true);
      else setRefreshing(true);
      try {
        const rows = await fetchJobs();
        if (id !== requestId.current) return;
        setJobs(rows);
        setError(null);
      } catch (caught) {
        if (id !== requestId.current) return;
        setError(caught instanceof Error ? caught.message : 'Could not load vacancies.');
      } finally {
        if (id === requestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [session],
  );

  useEffect(() => {
    void load('initial');
  }, [load]);

  const reload = useCallback(() => load('initial'), [load]);
  const refresh = useCallback(() => load('refresh'), [load]);

  return (
    <JobsContext.Provider value={{ jobs, loading, refreshing, error, reload, refresh }}>
      {children}
    </JobsContext.Provider>
  );
}

export function useJobs(): JobsContextValue {
  const value = useContext(JobsContext);
  if (!value) throw new Error('useJobs must be used inside JobsProvider');
  return value;
}
