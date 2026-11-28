import type { ConfigurationRequest } from '../extraction/configuration.js';
import type { RecoveryContext } from '../extraction/model.js';
import { CompilationReason } from '../queues/scheduler.interface.js';
import type { CreateJobRunInput, UpdateJobPatch } from '../repositories/jobRepository.js';
import type { JobRunEntity, ScrapingJobEntity } from '../types/domain.js';
import { JobStatus } from '../types/enums.js';
import type { ExtractionPlan, ExtractionReport } from '../types/extractionPlan.js';

export const MAX_RECOVERY_ISSUES = 8;
export const MAX_RECOVERY_EVIDENCE = 8;

export interface ToConfigurationRequestParams {
  job: ScrapingJobEntity;
  run?: JobRunEntity | null;
  reason?: CompilationReason;
  context: {
    storageState?: unknown;
    pageLanguage?: string;
  };
  signal?: AbortSignal;
}

export function buildRecoveryContext(
  job: ScrapingJobEntity,
  failure?: ExtractionReport | null
): RecoveryContext | undefined {
  if (!failure) return undefined;

  return {
    failure: {
      failureCode: failure.failureCode,
      failureReason: failure.failureReason,
      quality: failure.quality,
      issues: failure.issues.slice(0, MAX_RECOVERY_ISSUES),
      evidence: failure.evidence?.slice(0, MAX_RECOVERY_EVIDENCE),
    },
    previousStrategy: job.extractionPlan?.strategy,
  };
}

export function toConfigurationRequest(params: ToConfigurationRequestParams): ConfigurationRequest {
  const { job, run, reason = CompilationReason.Initial, context, signal } = params;
  const isRecovery = reason === CompilationReason.Recovery;

  return {
    jobId: job.id,
    url: job.url,
    prompt: job.userPrompt,
    intent: isRecovery ? job.extractionPlan?.intent : undefined,
    recovery: isRecovery ? buildRecoveryContext(job, run?.extractionReport) : undefined,
    storageState: context.storageState,
    pageLanguage: context.pageLanguage,
    captureScreenshot: job.captureScreenshotOnChange,
    signal,
  };
}

export function buildSuccessfulCompilationRunInput(
  preparedRun: CreateJobRunInput,
  existingRunId?: string
): CreateJobRunInput {
  return {
    ...preparedRun,
    id: existingRunId,
    recoveredAutomatically: Boolean(existingRunId),
    chargeUsage: 'compilation',
  };
}

export function buildSuccessfulCompilationJobPatch(params: {
  extractionPlan: ExtractionPlan;
  planRevision: string;
  contractRevision: string;
  repeatableKey: string | null;
}): UpdateJobPatch {
  return {
    extractionPlan: params.extractionPlan,
    planRevision: params.planRevision,
    contractRevision: params.contractRevision,
    status: JobStatus.Active,
    lastError: null,
    lastFailureAlertAt: null,
    bullmqRepeatableKey: params.repeatableKey,
  };
}
