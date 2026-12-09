import { describe, expect, it } from 'vitest';
import {
  buildFailureAlert,
  shouldSendFailureAlert,
} from '../../src/utils/failureAlertHelper.js';

describe('failureAlertHelper', () => {
  describe('shouldSendFailureAlert', () => {
    it('returns true if no failure alert has been sent for the current incident', () => {
      const job = { lastFailureAlertAt: null };
      expect(shouldSendFailureAlert(job)).toBe(true);
    });

    it('returns false if a failure alert was already sent for the ongoing incident', () => {
      const now = Date.now();
      const job = { lastFailureAlertAt: new Date(now - 1000 * 60 * 60) }; // 1h ago
      expect(shouldSendFailureAlert(job)).toBe(false);
    });

    it('continues returning false even days later until a successful run resets lastFailureAlertAt', () => {
      const now = Date.now();
      const job = {
        lastFailureAlertAt: new Date(now - 7 * 24 * 60 * 60 * 1000), // 7 days ago
      };
      expect(shouldSendFailureAlert(job)).toBe(false);
    });
  });

  describe('buildFailureAlert', () => {
    it('constructs a failure payload with structured fields', () => {
      const job = {
        id: 'job-123',
        userId: 'user-456',
        name: 'My Store',
        url: 'https://store.example.com',
        userPrompt: 'Track prices',
        notificationEmail: 'user@example.com',
        webhookUrl: 'https://webhook.example.com',
        webhookSecret: 'secret',
        lastFailureAlertAt: null,
      };

      const alert = buildFailureAlert({
        job,
        errorTitle: 'Website Session Needs Attention',
        errorDescription: 'Session cookies expired.',
        nextStep: 'Reconnect using the extension.',
        failureCode: 'SESSION_EXPIRED',
        requiresSessionRenewal: true,
      });

      expect(alert).toMatchObject({
        kind: 'failure',
        jobId: 'job-123',
        userId: 'user-456',
        monitorName: 'My Store',
        targetUrl: 'https://store.example.com',
        to: 'user@example.com',
        subject: '[Specter] Attention required: My Store',
        errorTitle: 'Website Session Needs Attention',
        errorDescription: 'Session cookies expired.',
        nextStep: 'Reconnect using the extension.',
        failureCode: 'SESSION_EXPIRED',
        requiresSessionRenewal: true,
      });
    });
  });
});
