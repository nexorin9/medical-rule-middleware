/**
 * HIS Adapter REST API
 * 接收 HIS 请求、调用规则引擎、返回结构化结果
 */

import Fastify, { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { RuleEngine, EvaluationInput } from '../engine/index';
import { HotReloadManager } from '../engine/hotreload';
import { RulePackage } from '../dsl/parser';

export interface ApiConfig {
  port?: number;
  host?: string;
  enableHotReload?: boolean;
  rulePackagePath?: string;
}

interface InternalApiConfig {
  port: number;
  host: string;
  enableHotReload: boolean;
  rulePackagePath: string | undefined;
}

export interface EvaluateRequest {
  data: Record<string, any>;
  metadata?: Record<string, any>;
  patient_id?: string;
  visit_id?: string;
  operator?: string;
}

export interface ReloadRequest {
  package_data?: RulePackage;
  file_path?: string;
  reason?: string;
  operator?: string;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  timestamp: string;
  uptime: number;
  version: string;
  loadedPackages: number;
  activeRules: number;
}

export interface RulesResponse {
  packages: Array<{
    package_id: string;
    version: string;
    active_rules: number;
  }>;
  total_rules: number;
}

export interface ReloadResponse {
  success: boolean;
  message: string;
  switch_log?: {
    timestamp: string;
    package_id: string;
    previous_version: string;
    new_version: string;
    reason: string;
    operator: string;
  };
  error?: string;
}

/**
 * HIS Adapter REST API Server
 */
export class HisAdapterApi {
  private app: FastifyInstance;
  private engine: RuleEngine;
  private hotReloadManager: HotReloadManager | null = null;
  private config: InternalApiConfig;
  private startTime: number;
  private rulePackagePath: string | undefined;

  constructor(engine: RuleEngine, config: ApiConfig = {}) {
    this.engine = engine;
    this.startTime = Date.now();
    this.config = {
      port: config.port ?? 3000,
      host: config.host ?? '0.0.0.0',
      enableHotReload: config.enableHotReload ?? false,
      rulePackagePath: config.rulePackagePath ?? undefined,
    };

    this.app = Fastify({
      logger: false,
    });

    this.registerRoutes();
  }

  private registerRoutes(): void {
    // Health check
    this.app.get('/api/v1/health', async (request: FastifyRequest, reply: FastifyReply) => {
      const stats = this.engine.getStats();
      const response: HealthResponse = {
        status: 'ok',
        timestamp: new Date().toISOString(),
        uptime: Math.floor((Date.now() - this.startTime) / 1000),
        version: '1.0.0',
        loadedPackages: stats.loadedPackages,
        activeRules: stats.activeRules,
      };
      return reply.send(response);
    });

    // POST /api/v1/evaluate - Rule evaluation
    this.app.post('/api/v1/evaluate', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const body = request.body as EvaluateRequest;

        if (!body.data || typeof body.data !== 'object') {
          return reply.status(400).send({
            error: 'Invalid request: "data" field is required and must be an object',
          });
        }

        const input: EvaluationInput = {
          data: body.data,
          metadata: body.metadata,
          patient_id: body.patient_id,
          visit_id: body.visit_id,
          operator: body.operator,
        };

        const result = this.engine.evaluate(input);

        return reply.send({
          success: true,
          transaction_id: result.transaction_id,
          summary: result.summary,
          results: result.results.map(r => ({
            rule_id: r.rule_id,
            version: r.version,
            result: r.result,
            reason_code: r.reason_code,
            message: r.message,
          })),
        });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        return reply.status(500).send({
          success: false,
          error: errorMessage,
        });
      }
    });

    // GET /api/v1/rules - Query active rules
    this.app.get('/api/v1/rules', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const packageIds = this.engine.getLoadedPackageIds();
        const packages: RulesResponse['packages'] = [];

        for (const pkgId of packageIds) {
          const versions = this.engine.getPackageVersions(pkgId);
          const activeVersion = versions[versions.length - 1]; // Latest version
          if (activeVersion) {
            this.engine.setActiveVersion(pkgId, activeVersion);
            const rules = this.engine.getActiveRules();
            packages.push({
              package_id: pkgId,
              version: activeVersion,
              active_rules: rules.length,
            });
          }
        }

        const totalRules = packages.reduce((sum, pkg) => sum + pkg.active_rules, 0);

        const response: RulesResponse = {
          packages,
          total_rules: totalRules,
        };

        return reply.send(response);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        return reply.status(500).send({
          success: false,
          error: errorMessage,
        });
      }
    });

    // POST /api/v1/rules/reload - Trigger hot update
    this.app.post('/api/v1/rules/reload', async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const body = request.body as ReloadRequest;

        if (!this.hotReloadManager) {
          // Initialize hot reload manager if not already done
          const { RuleEngineRuntime } = await import('../engine/runtime');
          const runtime = new RuleEngineRuntime();
          this.hotReloadManager = new HotReloadManager(runtime, {});
        }

        if (body.package_data) {
          // Reload with inline package data
          const log = await this.hotReloadManager.loadOrUpdatePackage(
            body.package_data,
            body.reason ?? 'api_reload',
            body.operator ?? 'api'
          );

          const response: ReloadResponse = {
            success: true,
            message: 'Rule package reloaded successfully',
            switch_log: {
              timestamp: log.timestamp,
              package_id: log.packageId,
              previous_version: log.previousVersion,
              new_version: log.newVersion,
              reason: log.reason,
              operator: log.operator,
            },
          };

          return reply.send(response);
        } else if (body.file_path) {
          // Reload from file path
          const fs = await import('fs');
          const content = fs.readFileSync(body.file_path, 'utf-8');
          const log = await this.hotReloadManager.loadOrUpdatePackage(
            content,
            body.reason ?? `file_reload: ${body.file_path}`,
            body.operator ?? 'api'
          );

          const response: ReloadResponse = {
            success: true,
            message: 'Rule package reloaded from file successfully',
            switch_log: {
              timestamp: log.timestamp,
              package_id: log.packageId,
              previous_version: log.previousVersion,
              new_version: log.newVersion,
              reason: log.reason,
              operator: log.operator,
            },
          };

          return reply.send(response);
        } else if (this.rulePackagePath) {
          // Reload from configured default path
          const fs = await import('fs');
          if (fs.existsSync(this.rulePackagePath)) {
            const content = fs.readFileSync(this.rulePackagePath, 'utf-8');
            const log = await this.hotReloadManager.loadOrUpdatePackage(
              content,
              body.reason ?? `default_file_reload`,
              body.operator ?? 'api'
            );

            const response: ReloadResponse = {
              success: true,
              message: 'Rule package reloaded from default path successfully',
              switch_log: {
                timestamp: log.timestamp,
                package_id: log.packageId,
                previous_version: log.previousVersion,
                new_version: log.newVersion,
                reason: log.reason,
                operator: log.operator,
              },
            };

            return reply.send(response);
          } else {
            return reply.status(400).send({
              success: false,
              error: `Configured rule package file not found: ${this.rulePackagePath}`,
            });
          }
        } else {
          return reply.status(400).send({
            success: false,
            error: 'Either "package_data" or "file_path" must be provided',
          });
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        return reply.status(500).send({
          success: false,
          error: errorMessage,
        });
      }
    });

    // GET /api/v1/rules/reload/logs - Get hot reload logs
    this.app.get('/api/v1/rules/reload/logs', async (request: FastifyRequest, reply: FastifyReply) => {
      if (!this.hotReloadManager) {
        return reply.send({ logs: [] });
      }
      const logs = this.hotReloadManager.getSwitchLogs();
      return reply.send({ logs });
    });
  }

  /**
   * Start the API server
   */
  async start(): Promise<void> {
    try {
      await this.app.listen({ port: this.config.port, host: this.config.host });
      console.log(`HIS Adapter API running at http://${this.config.host}:${this.config.port}`);
    } catch (error) {
      console.error('Failed to start API server:', error);
      throw error;
    }
  }

  /**
   * Stop the API server
   */
  async stop(): Promise<void> {
    await this.app.close();
    if (this.hotReloadManager) {
      this.hotReloadManager.stopWatching();
    }
  }

  /**
   * Get Fastify instance for testing
   */
  getApp(): FastifyInstance {
    return this.app;
  }
}

/**
 * Create HIS Adapter API instance
 */
export function createHisAdapterApi(engine: RuleEngine, config?: ApiConfig): HisAdapterApi {
  return new HisAdapterApi(engine, config);
}

export default HisAdapterApi;
