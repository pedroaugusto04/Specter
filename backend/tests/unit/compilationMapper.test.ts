import { describe, expect, it } from 'vitest';
import {
  MAX_RECOVERY_EVIDENCE,
  MAX_RECOVERY_ISSUES,
  buildRecoveryContext,
  buildSuccessfulCompilationJobPatch,
  buildSuccessfulCompilationRunInput,
  toConfigurationRequest,
} from '../../src/mappers/compilationMapper.js';
import { CompilationReason } from '../../src/queues/scheduler.interface.js';
import type { JobRunEntity, ScrapingJobEntity } from '../../src/types/domain.js';
import { ChangeStatus, JobStatus, RunStatus } from '../../src/types/enums.js';
import { ExtractionQuality, FailureCode } from '../../src/extraction/constants.js';
import type { ExtractionPlan, ExtractionReport } from '../../src/types/extractionPlan.js';
import type { FieldEvidence } from '../../src/extraction/contracts.js';
import { fixturePlan } from '../helpers/extractionFixtures.js';

describe('compilationMapper', () => {
  const dummyPlan: ExtractionPlan = fixturePlan();

  const dummyJob: ScrapingJobEntity = {
    id: 'job-123',
    userId: 'user-abc',
    url: 'https://example.com/product',
    name: 'Product Monitor',
    userPrompt: 'Extract price and stock',
    cronExpression: '*/15 * * * *',
    status: JobStatus.PendingCompilation,
    lastError: null,
    lastFailureAlertAt: null,
    bullmqRepeatableKey: 'repeatable-key-1',
    extractionPlan: dummyPlan,
    planRevision: 'rev-plan-1',
    contractRevision: 'rev-contract-1',
    recoveryAttempts: 0,
    recoveryWindowStartedAt: null,
    captureScreenshotOnChange: true,
    notificationEmail: 'user@example.com',
    webhookUrl: null,
    webhookSecret: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const createDummyEvidence = (idx: number): FieldEvidence => ({
    recordIdentity: `rec-${idx}`,
    field: 'title',
    sourceIndex: 0,
    source: { kind: 'dom', selector: 'h1', attribute: 'text' },
    raw: `Title ${idx}`,
    value: `Title ${idx}`,
  });

  const dummyFailureReport: ExtractionReport = {
    scope: 'page',
    pagesVisited: 1,
    sourcesUsed: {},
    quality: ExtractionQuality.Empty,
    failureCode: FailureCode.Source,
    failureReason: 'Could not find selector',
    issues: ['issue 1', 'issue 2', 'issue 3', 'issue 4', 'issue 5', 'issue 6', 'issue 7', 'issue 8', 'issue 9', 'issue 10'],
    evidence: Array.from({ length: 12 }, (_, i) => createDummyEvidence(i)),
  };

  describe('buildRecoveryContext', () => {
    it('returns undefined if failure is null or undefined', () => {
      expect(buildRecoveryContext(dummyJob, null)).toBeUndefined();
      expect(buildRecoveryContext(dummyJob, undefined)).toBeUndefined();
    });

    it('caps issues and evidence to MAX limits and extracts previous strategy', () => {
      const recovery = buildRecoveryContext(dummyJob, dummyFailureReport);
      expect(recovery).toBeDefined();
      expect(recovery!.failure.failureCode).toBe(FailureCode.Source);
      expect(recovery!.failure.failureReason).toBe('Could not find selector');
      expect(recovery!.failure.quality).toBe(ExtractionQuality.Empty);
      expect(recovery!.failure.issues).toHaveLength(MAX_RECOVERY_ISSUES);
      expect(recovery!.failure.issues).toEqual([
        'issue 1', 'issue 2', 'issue 3', 'issue 4', 'issue 5', 'issue 6', 'issue 7', 'issue 8'
      ]);
      expect(recovery!.failure.evidence).toHaveLength(MAX_RECOVERY_EVIDENCE);
      expect(recovery!.previousStrategy).toEqual(dummyPlan.strategy);
    });
  });

  describe('toConfigurationRequest', () => {
    it('maps request for initial compilation without intent or recovery', () => {
      const req = toConfigurationRequest({
        job: dummyJob,
        reason: CompilationReason.Initial,
        context: {
          storageState: { cookies: [] },
          pageLanguage: 'en-US',
        },
      });

      expect(req.jobId).toBe('job-123');
      expect(req.url).toBe('https://example.com/product');
      expect(req.prompt).toBe('Extract price and stock');
      expect(req.intent).toBeUndefined();
      expect(req.recovery).toBeUndefined();
      expect(req.storageState).toEqual({ cookies: [] });
      expect(req.pageLanguage).toBe('en-US');
      expect(req.captureScreenshot).toBe(true);
    });

    it('maps request for recovery with intent preservation and recovery context', () => {
      const dummyRun: JobRunEntity = {
        id: 'run-999',
        jobId: 'job-123',
        status: RunStatus.Failed,
        hasChanges: ChangeStatus.Unchanged,
        extractionReport: dummyFailureReport,
        extractedData: null,
        normalizedHash: null,
        errorMessage: 'Failed to extract',
        httpStatus: 200,
        durationMs: 1500,
        screenshotUrl: null,
        contractRevision: 'rev-contract-1',
        originQueueId: 'q-1',
        recoveredAutomatically: false,
        phase: null,
        metadata: { accessAttempts: 1, confirmations: 0, recoveryAttempts: 0, compilationAttempts: 0, reasons: [] },
        monitorUpdatedAt: new Date(),
        executedAt: new Date(),
        startedAt: new Date(),
        completedAt: new Date(),
        nextAttemptAt: null,
      };

      const req = toConfigurationRequest({
        job: dummyJob,
        run: dummyRun,
        reason: CompilationReason.Recovery,
        context: {
          storageState: null,
          pageLanguage: undefined,
        },
      });

      expect(req.intent).toEqual(dummyPlan.intent);
      expect(req.recovery).toBeDefined();
      expect(req.recovery?.previousStrategy).toEqual(dummyPlan.strategy);
      expect(req.recovery?.failure.failureCode).toBe(FailureCode.Source);
    });
  });

  describe('buildSuccessfulCompilationRunInput', () => {
    it('builds run input marking compilation charge and automatic recovery flag', () => {
      const preparedRun = {
        jobId: 'job-123',
        status: RunStatus.Success,
        hasChanges: ChangeStatus.Unchanged,
      };

      const initialRun = buildSuccessfulCompilationRunInput(preparedRun);
      expect(initialRun.chargeUsage).toBe('compilation');
      expect(initialRun.recoveredAutomatically).toBe(false);
      expect(initialRun.id).toBeUndefined();

      const recoveredRun = buildSuccessfulCompilationRunInput(preparedRun, 'run-prev-1');
      expect(recoveredRun.id).toBe('run-prev-1');
      expect(recoveredRun.recoveredAutomatically).toBe(true);
      expect(recoveredRun.chargeUsage).toBe('compilation');
    });
  });

  describe('buildSuccessfulCompilationJobPatch', () => {
    it('creates active job patch resetting failure states and updating plan/revisions', () => {
      const patch = buildSuccessfulCompilationJobPatch({
        extractionPlan: dummyPlan,
        planRevision: 'new-plan-rev',
        contractRevision: 'new-contract-rev',
        repeatableKey: 'repeat-key-abc',
      });

      expect(patch).toEqual({
        extractionPlan: dummyPlan,
        planRevision: 'new-plan-rev',
        contractRevision: 'new-contract-rev',
        status: JobStatus.Active,
        lastError: null,
        lastFailureAlertAt: null,
        bullmqRepeatableKey: 'repeat-key-abc',
      });
    });
  });
});
