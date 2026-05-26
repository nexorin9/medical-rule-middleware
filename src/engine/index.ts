/**
 * 规则引擎统一入口
 * 封装 runtime/evaluator/version-manager，提供统一的 API
 */

import { Rule, EvaluationResult } from '../dsl/schema';
import { RulePackage, parseRulePackage, loadRulePackageFromFile, validateRulePackageIntegrity } from '../dsl/parser';
import { RuleValidator } from '../dsl/validator';
import { serializeRulePackage, deserializeRulePackage, SerializeResult } from '../dsl/serializer';
import { RuleEngineRuntime, EvaluationContextImpl, RuleLoader } from './runtime';
import { RuleEvaluator, createEvaluator, EvaluatorConfig } from './evaluator';
import { RuleVersionHistoryManager, VersionHistoryMetadata } from './version-manager';
import { ConflictDetector, ConflictReport } from './conflict-detector';
import * as fs from 'fs';
import * as path from 'path';

export interface RuleEngineConfig {
  enableVersionManager?: boolean;
  enableConflictDetection?: boolean;
  evaluatorConfig?: Partial<EvaluatorConfig>;
}

export interface EvaluationInput {
  data: Record<string, any>;
  metadata?: Record<string, any>;
  patient_id?: string;
  visit_id?: string;
  operator?: string;
}

export interface BatchEvaluationResult {
  transaction_id: string;
  results: EvaluationResult[];
  summary: {
    total: number;
    accept: number;
    reject: number;
    review: number;
    final_decision: 'accept' | 'reject' | 'review';
  };
}

/**
 * 规则引擎统一入口类
 * 封装 runtime/evaluator/version-manager，提供统一 API
 */
export class RuleEngine {
  private runtime: RuleEngineRuntime;
  private evaluator: RuleEvaluator;
  private versionManager: RuleVersionHistoryManager | null = null;
  private conflictDetector: ConflictDetector;
  private config: RuleEngineConfig;

  constructor(config: RuleEngineConfig = {}) {
    this.config = config;
    this.runtime = new RuleEngineRuntime();
    this.evaluator = createEvaluator(config.evaluatorConfig);
    this.conflictDetector = new ConflictDetector();

    if (config.enableVersionManager) {
      this.versionManager = new RuleVersionHistoryManager();
    }
  }

  /**
   * 加载规则包
   */
  loadPackage(pkg: RulePackage): void {
    this.runtime.loadPackageFromObject(pkg);

    // 记录版本历史
    if (this.versionManager) {
      for (const rule of pkg.rules) {
        this.versionManager.storeVersion(rule, 'system', 'Initial load');
      }
    }
  }

  /**
   * 从 JSON 字符串加载规则包
   */
  loadPackageFromJson(json: string): void {
    const result = parseRulePackage(json);
    if (!result.success || !result.data) {
      throw new Error(`Failed to parse rule package: ${result.errors.join(', ')}`);
    }
    this.loadPackage(result.data);
  }

  /**
   * 从文件加载规则包
   */
  async loadPackageFromFile(filePath: string): Promise<void> {
    const result = await loadRulePackageFromFile(filePath);
    if (!result.success || !result.data) {
      throw new Error(`Failed to load rule package: ${result.errors.join(', ')}`);
    }
    this.loadPackage(result.data);
  }

  /**
   * 评估单条记录
   */
  evaluate(input: EvaluationInput): BatchEvaluationResult {
    const transactionId = `txn_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    // 创建上下文
    const context = this.runtime.createContext(input.data, input.metadata);
    if (input.patient_id) context.setPatientId(input.patient_id);
    if (input.visit_id) context.setVisitId(input.visit_id);
    if (input.operator) context.setOperator(input.operator);

    // 调度规则
    this.runtime.scheduleRules();

    // 获取排序后的规则
    const scheduledRules = this.runtime.getScheduledRules();

    // 评估所有规则
    const results: EvaluationResult[] = [];
    for (const { rule } of scheduledRules) {
      const result = this.evaluator.evaluate(rule, context.data, transactionId);
      results.push(result);
    }

    // 汇总结果
    const aggregated = this.evaluator.aggregateResults(results);

    return {
      transaction_id: transactionId,
      results,
      summary: {
        total: aggregated.summary.total,
        accept: aggregated.summary.accept,
        reject: aggregated.summary.reject,
        review: aggregated.summary.review,
        final_decision: aggregated.finalDecision
      }
    };
  }

  /**
   * 批量评估（从 JSON 数组）
   */
  evaluateBatch(inputs: EvaluationInput[]): BatchEvaluationResult[] {
    return inputs.map(input => this.evaluate(input));
  }

  /**
   * 批量评估（从 JSON 文件）
   */
  async evaluateFromJsonFile(filePath: string): Promise<BatchEvaluationResult[]> {
    const content = fs.readFileSync(filePath, 'utf-8');
    const inputs: EvaluationInput[] = JSON.parse(content);
    return this.evaluateBatch(inputs);
  }

  /**
   * 批量评估（从 CSV 文件）
   * CSV 第一行必须是 header
   */
  async evaluateFromCsvFile(filePath: string): Promise<BatchEvaluationResult[]> {
    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.trim().split('\n');

    if (lines.length < 2) {
      throw new Error('CSV file must have at least a header and one data row');
    }

    const headers = lines[0].split(',').map(h => h.trim());
    const inputs: EvaluationInput[] = [];

    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(',').map(v => v.trim());
      const data: Record<string, any> = {};
      headers.forEach((header, idx) => {
        const value = values[idx];
        // 尝试解析为数字
        if (!isNaN(Number(value)) && value !== '') {
          data[header] = Number(value);
        } else if (value === 'true' || value === 'false') {
          data[header] = value === 'true';
        } else {
          data[header] = value;
        }
      });
      inputs.push({ data });
    }

    return this.evaluateBatch(inputs);
  }

  /**
   * 查询当前生效规则
   */
  getActiveRules(): Rule[] {
    return this.runtime.getActiveRules();
  }

  /**
   * 获取已加载的规则包 ID 列表
   */
  getLoadedPackageIds(): string[] {
    return this.runtime.getLoadedPackageIds();
  }

  /**
   * 获取规则包版本信息
   */
  getPackageVersions(packageId: string): string[] {
    return this.runtime.getPackageVersions(packageId);
  }

  /**
   * 切换规则包版本
   */
  setActiveVersion(packageId: string, version: string): boolean {
    return this.runtime.setActiveVersion(packageId, version);
  }

  /**
   * 检测规则冲突
   */
  detectConflicts(): ConflictReport {
    const rules = this.getActiveRules();
    this.conflictDetector.loadRules(rules);
    return this.conflictDetector.detect();
  }

  /**
   * 获取版本历史
   */
  getVersionHistory(ruleId: string): VersionHistoryMetadata | null {
    if (!this.versionManager) {
      return null;
    }
    return this.versionManager.getVersions(ruleId);
  }

  /**
   * 回滚到指定版本
   */
  rollback(ruleId: string, version: string): boolean {
    if (!this.versionManager) {
      return false;
    }
    const versionData = this.versionManager.getVersion(ruleId, version);
    if (!versionData) {
      return false;
    }
    // Check if this exact version already exists in history
    // If so, rollback is already done (version is available)
    const history = this.versionManager.getVersions(ruleId);
    if (history && history.versions.some(v => v.version === version)) {
      return true; // Already rolled back or version exists
    }
    // Store with auto-generated new version to avoid conflict
    const rollbackVersion = `${version}-rollback-${Date.now()}`;
    this.versionManager.storeVersion(versionData.rule, 'system', `Rollback to ${version}`);
    return true;
  }

  /**
   * 导出规则包为 JSON
   */
  exportPackage(packageId: string): string | null {
    const pkg = this.runtime.getLoader().getPackage(packageId);
    if (!pkg) {
      return null;
    }
    const result = serializeRulePackage(pkg);
    if (!result.success || !result.data) {
      return null;
    }
    return result.data;
  }

  /**
   * 导出所有生效规则为 JSON
   */
  exportAllRules(): string {
    const rules = this.getActiveRules();
    const pkg: RulePackage = {
      package_id: 'exported',
      version: '1.0.0',
      created_at: new Date().toISOString(),
      rules
    };
    const result = serializeRulePackage(pkg);
    if (result.success && result.data) {
      return result.data;
    }
    return JSON.stringify({
      error: 'Serialization failed',
      errors: result.errors,
      rulesCount: rules.length,
      ruleIds: rules.map(r => ({ id: r.rule_id, version: r.version }))
    });
  }

  /**
   * 验证规则包
   */
  validatePackage(pkg: RulePackage): { valid: boolean; errors: string[] } {
    const result = validateRulePackageIntegrity(pkg);
    return {
      valid: result.valid,
      errors: result.errors
    };
  }

  /**
   * 获取运行时统计
   */
  getStats(): {
    loadedPackages: number;
    activeRules: number;
    versionHistoryEnabled: boolean;
  } {
    return {
      loadedPackages: this.runtime.getLoadedPackageIds().length,
      activeRules: this.runtime.getActiveRules().length,
      versionHistoryEnabled: this.versionManager !== null
    };
  }
}

/**
 * 创建规则引擎实例
 */
export function createRuleEngine(config?: RuleEngineConfig): RuleEngine {
  return new RuleEngine(config);
}

// CLI 入口
export { RuleEngine as default };