import type { DashboardStatsDto } from '@specter/contracts';

export interface DashboardStatsCounts {
  totalJobs?: number;
  activeJobs?: number;
  recoveringOrCompilingJobs?: number;
  failedOrPausedJobs?: number;
  totalRuns?: number;
  changesCount?: number;
}

export const DashboardMapper = {
  toDto(counts: DashboardStatsCounts): DashboardStatsDto {
    return {
      totalJobs: counts.totalJobs ?? 0,
      activeJobs: counts.activeJobs ?? 0,
      recoveringOrCompilingJobs: counts.recoveringOrCompilingJobs ?? 0,
      failedOrPausedJobs: counts.failedOrPausedJobs ?? 0,
      totalRuns: counts.totalRuns ?? 0,
      DetectedChangesCount: counts.changesCount ?? 0,
    };
  },

  emptyDto(): DashboardStatsDto {
    return DashboardMapper.toDto({});
  },
};
