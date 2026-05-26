/**
 * 规则评估器 - 根据输入上下文执行规则条件判断，返回结构化评估结果
 */

import { Rule, Condition, Action, EvaluationResult } from '../dsl/schema';
import { evaluateCondition, evaluateConditions } from './runtime';

export interface EvaluatorConfig {
  defaultAction?: Action;
  timeout?: number;
  enableNestedConditions?: boolean;
}

const DEFAULT_CONFIG: EvaluatorConfig = {
  defaultAction: {
    type: 'review',
    reason_code: 'UNKNOWN',
    message: '规则评估异常'
  },
  timeout: 5000,
  enableNestedConditions: true
};

/**
 * 规则评估器
 * 核心职责：根据上下文执行规则条件判断，返回结构化结果
 */
export class RuleEvaluator {
  private config: EvaluatorConfig;

  constructor(config: Partial<EvaluatorConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * 评估单条规则
   */
  evaluate(
    rule: Rule,
    contextData: Record<string, any>,
    transactionId: string
  ): EvaluationResult {
    const startTime = Date.now();

    try {
      // 执行条件判断
      const conditionMet = this.evaluateRuleConditions(rule, contextData);

      // 记录评估时间
      const evaluatedAt = new Date().toISOString();

      if (!conditionMet) {
        // 条件不满足，规则不触发
        return {
          transaction_id: transactionId,
          rule_id: rule.rule_id,
          version: rule.version,
          result: 'accept',
          reason_code: 'CONDITION_NOT_MET',
          message: `规则 ${rule.rule_id} 条件未满足`,
          evaluated_at: evaluatedAt
        };
      }

      // 条件满足，执行 actions
      const action = this.selectAction(rule.actions);
      return {
        transaction_id: transactionId,
        rule_id: rule.rule_id,
        version: rule.version,
        result: action.type,
        reason_code: action.reason_code,
        message: action.message,
        evaluated_at: evaluatedAt
      };
    } catch (error) {
      // 评估异常，返回 review
      const errorMessage = error instanceof Error ? error.message : '未知错误';
      return {
        transaction_id: transactionId,
        rule_id: rule.rule_id,
        version: rule.version,
        result: 'review',
        reason_code: 'EVALUATION_ERROR',
        message: `规则评估异常: ${errorMessage}`,
        evaluated_at: new Date().toISOString()
      };
    }
  }

  /**
   * 评估规则条件
   * 支持 AND/OR 逻辑，以及嵌套条件
   */
  private evaluateRuleConditions(rule: Rule, contextData: Record<string, any>): boolean {
    if (!rule.conditions || rule.conditions.length === 0) {
      return true; // 无条件，默认通过
    }

    const logic = rule.condition_logic || 'AND';
    return this.evaluateConditionsWithLogic(rule.conditions, contextData, logic);
  }

  /**
   * 根据条件逻辑求值
   */
  private evaluateConditionsWithLogic(
    conditions: Condition[],
    contextData: Record<string, any>,
    logic: 'AND' | 'OR'
  ): boolean {
    if (logic === 'OR') {
      // OR: 任一条件满足即通过
      return conditions.some(cond =>
        evaluateCondition(cond.field, cond.operator, cond.value, contextData)
      );
    } else {
      // AND: 所有条件满足才通过
      return conditions.every(cond =>
        evaluateCondition(cond.field, cond.operator, cond.value, contextData)
      );
    }
  }

  /**
   * 选择 action
   * 优先选择 reject > review > accept
   */
  private selectAction(actions: Action[]): Action {
    if (!actions || actions.length === 0) {
      return this.config.defaultAction!;
    }

    // 优先级: reject > review > accept
    const priorityOrder: Action['type'][] = ['reject', 'review', 'accept'];
    for (const type of priorityOrder) {
      const action = actions.find(a => a.type === type);
      if (action) {
        return action;
      }
    }

    return actions[0];
  }

  /**
   * 批量评估多条规则
   */
  evaluateMultiple(
    rules: Rule[],
    contextData: Record<string, any>,
    transactionId: string
  ): EvaluationResult[] {
    const results: EvaluationResult[] = [];

    for (const rule of rules) {
      const result = this.evaluate(rule, contextData, transactionId);
      results.push(result);

      // 如果是 reject，可能需要立即停止（根据配置）
      // 这里默认评估所有规则
    }

    return results;
  }

  /**
   * 获取最终汇总结果
   * 多个规则评估结果的聚合
   */
  aggregateResults(results: EvaluationResult[]): {
    finalDecision: 'accept' | 'reject' | 'review';
    decisions: EvaluationResult[];
    summary: {
      total: number;
      accept: number;
      reject: number;
      review: number;
    };
  } {
    const summary = {
      total: results.length,
      accept: 0,
      reject: 0,
      review: 0
    };

    // 优先级: reject > review > accept
    let finalDecision: 'accept' | 'reject' | 'review' = 'accept';

    for (const result of results) {
      summary[result.result]++;

      // 更新最终决策
      if (result.result === 'reject') {
        finalDecision = 'reject';
      } else if (result.result === 'review' && finalDecision === 'accept') {
        finalDecision = 'review';
      }
    }

    return {
      finalDecision,
      decisions: results,
      summary
    };
  }

  /**
   * 验证规则可评估性
   */
  validateRule(rule: Rule): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!rule.rule_id) {
      errors.push('缺少 rule_id');
    }

    if (!rule.version) {
      errors.push('缺少 version');
    }

    if (!rule.conditions || !Array.isArray(rule.conditions)) {
      errors.push('缺少 conditions 或格式错误');
    }

    if (!rule.actions || !Array.isArray(rule.actions) || rule.actions.length === 0) {
      errors.push('缺少 actions 或为空');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }
}

/**
 * 创建默认评估器实例
 */
export function createEvaluator(config?: Partial<EvaluatorConfig>): RuleEvaluator {
  return new RuleEvaluator(config);
}

/**
 * Reason code 到可读消息的映射
 */
export const ReasonCodeMessages: Record<string, string> = {
  // 医保规则
  INSURANCE_LIMIT_EXCEEDED: '超出医保限制范围',
  INSURANCE_NOT_COVERED: '不在医保报销范围内',
  INSURANCE_REQUIRE_REVIEW: '需人工审核医保报销资格',

  // 药品规则
  DRUG_INTERACTION: '存在药品相互作用禁忌',
  DRUG_DOSAGE_EXCEEDED: '超出药品剂量限制',
  DRUG_NOT_IN_FORMULARY: '不在药品目录内',

  // 审核规则
  DIAGNOSIS_INCONSISTENT: '诊断与处方不一致',
  DUPLICATE_ORDER: '重复医嘱',
  ABNORMAL_LAB_VALUE: '实验室检查值异常',

  // DRG 规则
  DRG_WEIGHT_MISMATCH: 'DRG 权重与诊断不匹配',
  DRG_PRIMARY_SECONDARY_MISMATCH: '主次诊断不匹配',

  // 通用
  CONDITION_NOT_MET: '条件未满足',
  EVALUATION_ERROR: '规则评估异常',
  UNKNOWN: '未知原因'
};