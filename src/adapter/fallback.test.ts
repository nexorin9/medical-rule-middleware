/**
 * Fallback Unit Tests
 */

import { FallbackManager, createFallbackManager } from './fallback';

describe('FallbackManager', () => {
  let fallbackManager: FallbackManager;

  beforeEach(() => {
    fallbackManager = createFallbackManager({
      timeoutMs: 1000,
      mode: 'sync',
      defaultAction: 'review',
      enableLogging: false,
    });
  });

  afterEach(() => {
    fallbackManager.clearLog();
  });

  describe('shouldTimeout', () => {
    it('should return false if current time is within timeout', () => {
      const startTime = Date.now() - 500; // 500ms ago
      expect(fallbackManager.shouldTimeout(startTime)).toBe(false);
    });

    it('should return true if current time exceeds timeout', () => {
      const startTime = Date.now() - 1500; // 1500ms ago (> 1000ms timeout)
      expect(fallbackManager.shouldTimeout(startTime)).toBe(true);
    });
  });

  describe('createDegradedResult', () => {
    it('should create a degraded result with default action', () => {
      const result = fallbackManager.createDegradedResult('Service unavailable');

      expect(result.degraded).toBe(true);
      expect(result.reason).toBe('Service unavailable');
      expect(result.fallback_action).toBe('review');
      expect(result.timestamp).toBeDefined();
    });

    it('should include transaction_id when provided', () => {
      const result = fallbackManager.createDegradedResult(
        'Timeout',
        undefined,
        'tx_12345'
      );

      expect((result as any).transaction_id).toBe('tx_12345');
    });

    it('should include original_error when provided', () => {
      const result = fallbackManager.createDegradedResult(
        'Connection refused',
        'ECONNREFUSED'
      );

      expect((result as any).original_error).toBe('ECONNREFUSED');
    });
  });

  describe('withFallback', () => {
    it('should return successful result when service call succeeds', async () => {
      const result = await fallbackManager.withFallback(
        async () => ({ success: true, data: 'test' }),
        { transactionId: 'tx_001' }
      );

      expect(result).toEqual({ success: true, data: 'test' });
    });

    it('should return degraded result when service call throws', async () => {
      const result = await fallbackManager.withFallback(
        async () => {
          throw new Error('Service unavailable');
        },
        { transactionId: 'tx_002', operator: 'test_user' }
      );

      expect(fallbackManager.isFallbackResult(result)).toBe(true);
      const degradedResult = result as any;
      expect(degradedResult.degraded).toBe(true);
      expect(degradedResult.reason).toBe('Service unavailable');
      expect(degradedResult.fallback_action).toBe('review');
    });

    it('should return degraded result when service call times out', async () => {
      const shortTimeoutManager = createFallbackManager({
        timeoutMs: 50, // Very short timeout
        mode: 'sync',
        defaultAction: 'accept',
        enableLogging: false,
      });

      const result = await shortTimeoutManager.withFallback(
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 100)); // 100ms delay
          return { data: 'test' };
        },
        { transactionId: 'tx_003' }
      );

      expect(shortTimeoutManager.isFallbackResult(result)).toBe(true);
      const degradedResult = result as any;
      expect(degradedResult.degraded).toBe(true);
      expect(degradedResult.fallback_action).toBe('accept');
    });
  });

  describe('withTimeout', () => {
    it('should resolve when service responds within timeout', async () => {
      const result = await fallbackManager.withTimeout(
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 50));
          return { data: 'test' };
        },
        500
      );

      expect(result).toEqual({ data: 'test' });
    });

    it('should reject when service exceeds timeout', async () => {
      await expect(
        fallbackManager.withTimeout(
          async () => {
            await new Promise((resolve) => setTimeout(resolve, 100));
            return { data: 'test' };
          },
          50
        )
      ).rejects.toThrow('Service timeout');
    });
  });

  describe('isFallbackResult', () => {
    it('should return true for degraded results', () => {
      const degradedResult = {
        degraded: true,
        reason: 'test',
        fallback_action: 'review',
        timestamp: new Date().toISOString(),
      };

      expect(fallbackManager.isFallbackResult(degradedResult)).toBe(true);
    });

    it('should return false for normal results', () => {
      expect(fallbackManager.isFallbackResult({ data: 'test' })).toBe(false);
    });

    it('should return false for null', () => {
      expect(fallbackManager.isFallbackResult(null)).toBe(false);
    });

    it('should return false for undefined', () => {
      expect(fallbackManager.isFallbackResult(undefined)).toBe(false);
    });
  });

  describe('degradation events', () => {
    it('should log degradation events', () => {
      fallbackManager.logDegradationEvent('Timeout', 'review', 1500, 'user1');

      const events = fallbackManager.getDegradationEvents();
      expect(events.length).toBe(1);
      expect(events[0].reason).toBe('Timeout');
      expect(events[0].fallback_action).toBe('review');
      expect(events[0].duration_ms).toBe(1500);
      expect(events[0].operator).toBe('user1');
    });

    it('should limit events to 1000', () => {
      for (let i = 0; i < 1005; i++) {
        fallbackManager.logDegradationEvent(`Reason ${i}`, 'review', 100);
      }

      const events = fallbackManager.getDegradationEvents();
      expect(events.length).toBe(1000);
    });

    it('should return limited events when limit specified', () => {
      fallbackManager.logDegradationEvent('Reason1', 'review', 100);
      fallbackManager.logDegradationEvent('Reason2', 'accept', 200);

      const events = fallbackManager.getDegradationEvents(1);
      expect(events.length).toBe(1);
    });

    it('should clear log', () => {
      fallbackManager.logDegradationEvent('Reason1', 'review', 100);
      fallbackManager.clearLog();

      expect(fallbackManager.getDegradationEvents().length).toBe(0);
    });
  });

  describe('getConfig', () => {
    it('should return current config', () => {
      const config = fallbackManager.getConfig();

      expect(config.timeoutMs).toBe(1000);
      expect(config.mode).toBe('sync');
      expect(config.defaultAction).toBe('review');
      expect(config.enableLogging).toBe(false);
    });
  });

  describe('createFallbackManager (factory)', () => {
    it('should create manager with custom config', () => {
      const manager = createFallbackManager({
        timeoutMs: 2000,
        mode: 'async',
        defaultAction: 'reject',
        enableLogging: true,
      });

      const config = manager.getConfig();
      expect(config.timeoutMs).toBe(2000);
      expect(config.mode).toBe('async');
      expect(config.defaultAction).toBe('reject');
    });

    it('should use default config for undefined values', () => {
      const manager = createFallbackManager({});

      const config = manager.getConfig();
      expect(config.timeoutMs).toBe(5000);
      expect(config.mode).toBe('sync');
      expect(config.defaultAction).toBe('review');
    });
  });
});