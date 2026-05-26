/**
 * 规则冲突检测器
 * 多条规则同时触发同一字段时的优先级与互斥逻辑
 */

import { Rule } from '../dsl/schema';

export interface ConflictRule {
  rule: Rule;
  conflictType: 'mutually_exclusive' | 'priority_gap' | 'overlapping_condition';
  severity: 'error' | 'warning';
  message: string;
  triggeredFields: string[];
}

export interface ConflictReport {
  hasConflicts: boolean;
  errors: ConflictRule[];
  warnings: ConflictRule[];
  summary: {
    totalConflicts: number;
    totalErrors: number;
    totalWarnings: number;
    affectedRuleIds: string[];
    affectedFields: string[];
  };
  suggestions: ConflictResolution[];
}

export interface ConflictResolution {
  ruleIds: string[];
  field: string;
  type: string;
  suggestedAction: string;
  description: string;
}

export interface PriorityQueueItem {
  rule: Rule;
  priority: number;
  packageId?: string;
}

/**
 * 规则优先级队列
 * 基于 priority 字段决定规则执行顺序
 */
export class RulePriorityQueue {
  private items: PriorityQueueItem[] = [];

  /**
   * 添加规则到队列
   */
  add(rule: Rule, packageId?: string): void {
    const priority = rule.priority ?? 50;
    this.items.push({ rule, priority, packageId });
  }

  /**
   * 批量添加规则
   */
  addBatch(rules: Rule[], packageId?: string): void {
    for (const rule of rules) {
      this.add(rule, packageId);
    }
  }

  /**
   * 清空队列
   */
  clear(): void {
    this.items = [];
  }

  /**
   * 获取按优先级排序的规则（高优先级在前）
   * 优先级相同时按 rule_id 字母顺序排序
   */
  getSorted(): PriorityQueueItem[] {
    return [...this.items].sort((a, b) => {
      if (b.priority !== a.priority) {
        return b.priority - a.priority;
      }
      return a.rule.rule_id.localeCompare(b.rule.rule_id);
    });
  }

  /**
   * 获取队列大小
   */
  size(): number {
    return this.items.length;
  }

  /**
   * 获取指定优先级的规则
   */
  getByPriority(priority: number): PriorityQueueItem[] {
    return this.items.filter(item => item.priority === priority);
  }

  /**
   * 获取最高优先级
   */
  getMaxPriority(): number | null {
    if (this.items.length === 0) return null;
    return Math.max(...this.items.map(item => item.priority));
  }

  /**
   * 获取最低优先级
   */
  getMinPriority(): number | null {
    if (this.items.length === 0) return null;
    return Math.min(...this.items.map(item => item.priority));
  }

  /**
   * 获取优先级差距过大的规则对（差距 >= 50）
   */
  getPriorityGapPairs(): Array<{ high: PriorityQueueItem; low: PriorityQueueItem; gap: number }> {
    const sorted = this.getSorted();
    const gaps: Array<{ high: PriorityQueueItem; low: PriorityQueueItem; gap: number }> = [];

    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const gap = sorted[i].priority - sorted[j].priority;
        if (gap >= 50) {
          gaps.push({
            high: sorted[i],
            low: sorted[j],
            gap
          });
        }
      }
    }

    return gaps;
  }
}

/**
 * 规则冲突检测器
 * 检测互斥规则、优先级冲突、重叠条件等
 */
export class ConflictDetector {
  private rules: Rule[] = [];
  private fieldRules: Map<string, Rule[]> = new Map();

  /**
   * 加载规则集合
   */
  loadRules(rules: Rule[]): void {
    this.rules = rules;
    this.buildFieldIndex();
  }

  /**
   * 构建字段索引（同一字段触发的规则）
   */
  private buildFieldIndex(): void {
    this.fieldRules.clear();

    for (const rule of this.rules) {
      for (const cond of rule.conditions) {
        if (!this.fieldRules.has(cond.field)) {
          this.fieldRules.set(cond.field, []);
        }
        this.fieldRules.get(cond.field)!.push(rule);
      }
    }
  }

  /**
   * 检测所有冲突
   */
  detect(): ConflictReport {
    const errors: ConflictRule[] = [];
    const warnings: ConflictRule[] = [];
    const suggestions: ConflictResolution[] = [];

    // 1. 检测互斥规则冲突
    const mutexResults = this.detectMutuallyExclusive();
    errors.push(...mutexResults.errors);
    suggestions.push(...mutexResults.suggestions);

    // 2. 检测优先级差距
    const priorityResults = this.detectPriorityGaps();
    warnings.push(...priorityResults.warnings);
    suggestions.push(...priorityResults.suggestions);

    // 3. 检测重叠条件
    const overlapResults = this.detectOverlappingConditions();
    warnings.push(...overlapResults.warnings);

    // 收集受影响的字段和规则
    const affectedRuleIds = new Set<string>();
    const affectedFields = new Set<string>();

    for (const conflict of [...errors, ...warnings]) {
      affectedRuleIds.add(conflict.rule.rule_id);
      for (const field of conflict.triggeredFields) {
        affectedFields.add(field);
      }
    }

    return {
      hasConflicts: errors.length > 0,
      errors,
      warnings,
      summary: {
        totalConflicts: errors.length + warnings.length,
        totalErrors: errors.length,
        totalWarnings: warnings.length,
        affectedRuleIds: Array.from(affectedRuleIds),
        affectedFields: Array.from(affectedFields)
      },
      suggestions
    };
  }

  /**
   * 检测互斥规则冲突
   * 同一字段的多条规则标记为 mutually_exclusive 时冲突
   */
  private detectMutuallyExclusive(): { errors: ConflictRule[]; suggestions: ConflictResolution[] } {
    const errors: ConflictRule[] = [];
    const suggestions: ConflictResolution[] = [];

    for (const [field, fieldRuleList] of this.fieldRules) {
      // 找出标记为互斥的规则
      const mutexRules = fieldRuleList.filter(r => r.mutually_exclusive === true);

      if (mutexRules.length > 1) {
        // 找出互斥规则中的高优先级规则
        const sortedMutex = [...mutexRules].sort((a, b) =>
          (b.priority || 50) - (a.priority || 50)
        );
        const highestPriority = sortedMutex[0];

        for (const rule of mutexRules) {
          errors.push({
            rule,
            conflictType: 'mutually_exclusive',
            severity: 'error',
            message: `字段 "${field}" 存在互斥规则同时触发: ${mutexRules.map(r => r.rule_id).join(', ')}`,
            triggeredFields: [field]
          });
        }

        suggestions.push({
          ruleIds: mutexRules.map(r => r.rule_id),
          field,
          type: 'mutually_exclusive',
          suggestedAction: '选择最高优先级规则执行，禁用其他互斥规则',
          description: `对于字段 ${field}，保留优先级最高的 ${highestPriority.rule_id} (priority: ${highestPriority.priority || 50})，其他互斥规则应设置为不生效或调整 mutually_exclusive 标志`
        });
      }
    }

    return { errors, suggestions };
  }

  /**
   * 检测优先级差距
   * 同一字段规则优先级差距 >= 50 时警告
   */
  private detectPriorityGaps(): { warnings: ConflictRule[]; suggestions: ConflictResolution[] } {
    const warnings: ConflictRule[] = [];
    const suggestions: ConflictResolution[] = [];

    for (const [field, fieldRuleList] of this.fieldRules) {
      if (fieldRuleList.length < 2) continue;

      // 获取有优先级的规则
      const rulesWithPriority = fieldRuleList.filter(r => r.priority !== undefined);

      if (rulesWithPriority.length < 2) continue;

      // 按优先级排序
      const sorted = [...rulesWithPriority].sort((a, b) =>
        (b.priority || 50) - (a.priority || 50)
      );

      const highest = sorted[0];
      const lowest = sorted[sorted.length - 1];
      const gap = (highest.priority || 50) - (lowest.priority || 50);

      if (gap >= 50) {
        for (const rule of sorted) {
          warnings.push({
            rule,
            conflictType: 'priority_gap',
            severity: 'warning',
            message: `字段 "${field}" 的规则优先级差距过大 (${highest.rule_id}: ${highest.priority}, ${lowest.rule_id}: ${lowest.priority})，可能导致意外执行顺序`,
            triggeredFields: [field]
          });
        }

        suggestions.push({
          ruleIds: [highest.rule_id, lowest.rule_id],
          field,
          type: 'priority_gap',
          suggestedAction: '重新评估规则优先级设置',
          description: `字段 ${field} 的规则优先级差距为 ${gap}，建议重新评估各规则的优先级，确保高优先级规则确实应该先于低优先级规则执行`
        });
      }
    }

    return { warnings, suggestions };
  }

  /**
   * 检测重叠条件
   * 同字段多条规则可能触发相同数据
   */
  private detectOverlappingConditions(): { warnings: ConflictRule[] } {
    const warnings: ConflictRule[] = [];

    for (const [field, fieldRuleList] of this.fieldRules) {
      if (fieldRuleList.length < 2) continue;

      // 检查是否有无条件规则（可能覆盖所有条件）
      const unconditionalRules = fieldRuleList.filter(r =>
        !r.conditions || r.conditions.length === 0 ||
        r.conditions.every(c => !c.operator || c.operator === 'eq' && c.value === undefined)
      );

      if (unconditionalRules.length > 1) {
        for (const rule of unconditionalRules) {
          warnings.push({
            rule,
            conflictType: 'overlapping_condition',
            severity: 'warning',
            message: `字段 "${field}" 存在 ${unconditionalRules.length} 条可能重叠的无条件规则`,
            triggeredFields: [field]
          });
        }
      }

      // 检查条件完全相同的规则
      const conditionSignatures = new Map<string, Rule[]>();
      for (const rule of fieldRuleList) {
        const sig = this.getConditionSignature(rule);
        if (!conditionSignatures.has(sig)) {
          conditionSignatures.set(sig, []);
        }
        conditionSignatures.get(sig)!.push(rule);
      }

      for (const [sig, rules] of conditionSignatures) {
        if (rules.length > 1 && sig !== 'empty') {
          for (const rule of rules) {
            warnings.push({
              rule,
              conflictType: 'overlapping_condition',
              severity: 'warning',
              message: `字段 "${field}" 存在 ${rules.length} 条条件完全相同的规则: ${rules.map(r => r.rule_id).join(', ')}`,
              triggeredFields: [field]
            });
          }
        }
      }
    }

    return { warnings };
  }

  /**
   * 获取规则条件的签名（用于比较条件是否相同）
   */
  private getConditionSignature(rule: Rule): string {
    if (!rule.conditions || rule.conditions.length === 0) {
      return 'empty';
    }

    const parts: string[] = [];
    for (const cond of rule.conditions) {
      parts.push(`${cond.field}:${cond.operator}:${JSON.stringify(cond.value)}`);
    }

    return parts.sort().join('|');
  }

  /**
   * 检测指定规则的冲突
   */
  detectForRule(rule: Rule): ConflictReport {
    const originalRules = this.rules;
    this.rules = [rule];
    this.buildFieldIndex();

    const report = this.detect();

    this.rules = originalRules;
    this.buildFieldIndex();

    return report;
  }

  /**
   * 获取指定字段的冲突规则
   */
  getRulesForField(field: string): Rule[] {
    return this.fieldRules.get(field) || [];
  }

  /**
   * 获取所有触发的字段
   */
  getTriggeredFields(): string[] {
    return Array.from(this.fieldRules.keys());
  }

  /**
   * 创建优先级队列（基于已加载的规则）
   */
  createPriorityQueue(): RulePriorityQueue {
    const queue = new RulePriorityQueue();
    queue.addBatch(this.rules);
    return queue;
  }
}

/**
 * 便捷函数：检测规则冲突
 */
export function detectConflicts(rules: Rule[]): ConflictReport {
  const detector = new ConflictDetector();
  detector.loadRules(rules);
  return detector.detect();
}

/**
 * 创建冲突检测器
 */
export function createConflictDetector(): ConflictDetector {
  return new ConflictDetector();
}
