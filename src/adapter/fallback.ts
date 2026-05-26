/**
 * HIS Adapter Fallback - Degradation mechanism
 * When rule service is unavailable, return structured degraded result
 * without blocking HIS main flow
 */

export interface FallbackConfig {
  /** API call timeout threshold in ms */
  timeoutMs?: number;
  /** Degradation mode: 'async' (non-blocking) or 'sync' (blocking with fallback) */
  mode?: 'async' | 'sync';
  /** Default action when degraded: 'accept', 'review', 'reject' */
  defaultAction?: 'accept' | 'review' | 'reject';
  /** Enable fallback logging */
  enableLogging?: boolean;
}

export interface FallbackResult {
  degraded: true;
  reason: string;
  fallback_action: 'accept' | 'review' | 'reject';
  transaction_id?: string;
  timestamp: string;
  original_error?: string;
}

export interface DegradationEvent {
  timestamp: string;
  reason: string;
  fallback_action: string;
  duration_ms: number;
  operator?: string;
}

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MODE: 'async' | 'sync' = 'sync';
const DEFAULT_ACTION: 'accept' | 'review' | 'reject' = 'review';

/**
 * FallbackManager - handles rule service degradation
 */
export class FallbackManager {
  private config: Required<FallbackConfig>;
  private degradationLog: DegradationEvent[] = [];

  constructor(config: FallbackConfig = {}) {
    this.config = {
      timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      mode: config.mode ?? DEFAULT_MODE,
      defaultAction: config.defaultAction ?? DEFAULT_ACTION,
      enableLogging: config.enableLogging ?? true,
    };
  }

  /**
   * Check if service call should timeout
   */
  shouldTimeout(startTime: number): boolean {
    return Date.now() - startTime > this.config.timeoutMs;
  }

  /**
   * Create a degraded result
   */
  createDegradedResult(
    reason: string,
    originalError?: string,
    transactionId?: string
  ): FallbackResult {
    const result: FallbackResult = {
      degraded: true,
      reason,
      fallback_action: this.config.defaultAction,
      timestamp: new Date().toISOString(),
    };

    if (transactionId) {
      result.transaction_id = transactionId;
    }

    if (originalError) {
      result.original_error = originalError;
    }

    this.logDegradation(result);

    return result;
  }

  /**
   * Log degradation event
   */
  private logDegradation(result: FallbackResult): void {
    if (!this.config.enableLogging) return;

    const event: DegradationEvent = {
      timestamp: result.timestamp,
      reason: result.reason,
      fallback_action: result.fallback_action,
      duration_ms: 0,
    };

    this.degradationLog.push(event);

    // Keep only last 1000 events
    if (this.degradationLog.length > 1000) {
      this.degradationLog.shift();
    }

    console.warn(
      `[Fallback] Degraded: reason=${result.reason}, action=${result.fallback_action}, transaction=${result.transaction_id ?? 'N/A'}`
    );
  }

  /**
   * Log a degradation event with duration
   */
  logDegradationEvent(
    reason: string,
    fallbackAction: string,
    durationMs: number,
    operator?: string
  ): void {
    if (!this.config.enableLogging) return;

    const event: DegradationEvent = {
      timestamp: new Date().toISOString(),
      reason,
      fallback_action: fallbackAction,
      duration_ms: durationMs,
      operator,
    };

    this.degradationLog.push(event);

    if (this.degradationLog.length > 1000) {
      this.degradationLog.shift();
    }

    console.warn(
      `[Fallback] Degraded: reason=${reason}, action=${fallbackAction}, duration=${durationMs}ms, operator=${operator ?? 'N/A'}`
    );
  }

  /**
   * Get degradation events
   */
  getDegradationEvents(limit?: number): DegradationEvent[] {
    if (limit) {
      return this.degradationLog.slice(-limit);
    }
    return [...this.degradationLog];
  }

  /**
   * Clear degradation log
   */
  clearLog(): void {
    this.degradationLog = [];
  }

  /**
   * Get current config
   */
  getConfig(): Readonly<Required<FallbackConfig>> {
    return { ...this.config };
  }

  /**
   * Wrap an async service call with fallback
   */
  async withFallback<T>(
    serviceCall: () => Promise<T>,
    fallbackContext?: {
      transactionId?: string;
      operator?: string;
    }
  ): Promise<T | FallbackResult> {
    const startTime = Date.now();

    try {
      const promise = serviceCall();

      if (this.config.mode === 'sync') {
        // Synchronous mode with timeout
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => {
            reject(new Error('Service timeout'));
          }, this.config.timeoutMs);
        });

        try {
          const result = await Promise.race([promise, timeoutPromise]);
          return result as T;
        } catch (error) {
          const duration = Date.now() - startTime;
          const reason = error instanceof Error ? error.message : String(error);

          this.logDegradationEvent(
            reason,
            this.config.defaultAction,
            duration,
            fallbackContext?.operator
          );

          return this.createDegradedResult(
            reason,
            error instanceof Error ? error.message : String(error),
            fallbackContext?.transactionId
          ) as unknown as T;
        }
      } else {
        // Async mode - fire and forget with fallback
        return await promise;
      }
    } catch (error) {
      const duration = Date.now() - startTime;
      const reason = error instanceof Error ? error.message : String(error);

      this.logDegradationEvent(
        reason,
        this.config.defaultAction,
        duration,
        fallbackContext?.operator
      );

      return this.createDegradedResult(
        reason,
        error instanceof Error ? error.message : String(error),
        fallbackContext?.transactionId
      ) as unknown as T;
    }
  }

  /**
   * Create a timeout wrapper for a service call
   */
  withTimeout<T>(
    serviceCall: () => Promise<T>,
    timeoutMs?: number
  ): Promise<T> {
    const timeout = timeoutMs ?? this.config.timeoutMs;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Service timeout'));
      }, timeout);

      serviceCall()
        .then((result) => {
          clearTimeout(timer);
          resolve(result);
        })
        .catch((error) => {
          clearTimeout(timer);
          reject(error);
        });
    });
  }

  /**
   * Check if result is a fallback result
   */
  isFallbackResult(result: unknown): result is FallbackResult {
    return (
      typeof result === 'object' &&
      result !== null &&
      'degraded' in result &&
      (result as FallbackResult).degraded === true
    );
  }
}

/**
 * Create a FallbackManager with default config
 */
export function createFallbackManager(config?: FallbackConfig): FallbackManager {
  return new FallbackManager(config);
}

export default FallbackManager;