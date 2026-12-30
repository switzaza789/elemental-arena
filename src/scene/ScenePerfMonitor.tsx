import React, { Suspense } from 'react';

const isPerfQueryEnabled = (): boolean => {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('perf') === '1';
};

export const PERF_MONITOR_ENABLED =
  import.meta.env.DEV || (typeof window !== 'undefined' && isPerfQueryEnabled());

const LazyPerf = React.lazy(() => import('r3f-perf').then((m) => ({ default: m.Perf })));

interface ScenePerfMonitorProps {
  style?: React.CSSProperties;
}

/**
 * Renders r3f-perf overlay strictly in DEV or when `?perf=1` is present in the URL.
 * Zero production bundle cost when disabled (lazy chunk).
 */
export const ScenePerfMonitor: React.FC<ScenePerfMonitorProps> = ({ style }) => {
  if (!PERF_MONITOR_ENABLED) return null;

  return (
    <Suspense fallback={null}>
      <LazyPerf position="top-left" style={style} />
    </Suspense>
  );
};
