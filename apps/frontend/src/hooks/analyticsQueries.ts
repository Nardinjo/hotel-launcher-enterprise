import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AnalyticsParams } from '@hle/shared';
import { analyticsApi } from '../api/analytics';

export const analyticsKeys = {
  report: (p: AnalyticsParams) => ['analytics', 'report', p] as const,
};

/** TVs upload usage every few minutes, so an open report refreshes every five. */
export const useAnalyticsReport = (p: AnalyticsParams, enabled = true) =>
  useQuery({ queryKey: analyticsKeys.report(p), queryFn: () => analyticsApi.report(p), placeholderData: keepPreviousData, refetchInterval: 300_000, enabled });
