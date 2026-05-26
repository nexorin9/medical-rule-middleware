/**
 * 规则语法检查器
 * 对配置好的规则进行语法与语义检查，检测字段冲突、优先级矛盾
 */

import { Rule, Condition, Action } from './schema';

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export class RuleValidator {
  private errors: string[] = [];
  private warnings: string[] = [];
  private allRules: Map<string, Rule[]> = new Map();

  /**
   * 验证单条规则
   */
  validate(rule: unknown): ValidationResult {
    this.errors = [];
    this.warnings = [];

    if (!rule || typeof rule !== 'object') {
      this.errors.push('规则对象无效');
      return { valid: false, errors: this.errors, warnings: this.warnings };
    }

    const r = rule as Record<string, unknown>;

    // Schema-level validation
    this.validateRequiredFields(r);
    this.validateRuleId(r);
    this.validateVersion(r);
    this.validateCategory(r);
    this.validateDates(r);
    this.validateConditions(r);
    this.validateActions(r);
    this.validateAudit(r);
    this.validatePriority(r);
    this.validateConditionLogic(r);

    return {
      valid: this.errors.length === 0,
      errors: this.errors,
      warnings: this.warnings
    };
  }

  /**
   * 验证规则集合，检测冲突
   */
  validateRules(rules: Rule[]): ValidationResult {
    this.errors = [];
    this.warnings = [];

    // First pass: individual validation
    for (let i = 0; i < rules.length; i++) {
      const result = this.validate(rules[i]);
      if (!result.valid) {
        this.errors.push(...result.errors.map(e => `rules[${i}]: ${e}`));
      }
      this.warnings.push(...result.warnings.map(w => `rules[${i}]: ${w}`));
    }

    // Second pass: conflict detection
    this.detectConflicts(rules);

    // Third pass: circular dependency detection
    this.detectCircularDependencies(rules);

    return {
      valid: this.errors.length === 0,
      errors: this.errors,
      warnings: this.warnings
    };
  }

  private validateRequiredFields(r: Record<string, unknown>): void {
    const required = ['rule_id', 'version', 'category', 'effective_date', 'conditions', 'actions'];
    for (const field of required) {
      if (!(field in r) || r[field] === undefined || r[field] === null) {
        this.errors.push(`缺少必填字段: ${field}`);
      }
    }
  }

  private validateRuleId(r: Record<string, unknown>): void {
    if (r.rule_id !== undefined && r.rule_id !== null) {
      if (typeof r.rule_id !== 'string' || r.rule_id.length === 0) {
        this.errors.push('rule_id 须为非空字符串');
        return;
      }
      if (!/^[A-Z0-9_-]+$/.test(r.rule_id)) {
        this.errors.push('rule_id 格式错误：只允许大写字母、数字、下划线、连字符');
      }
    }
  }

  private validateVersion(r: Record<string, unknown>): void {
    if (r.version && typeof r.version === 'string') {
      if (!/^\d+\.\d+\.\d+$/.test(r.version)) {
        this.errors.push('version 格式错误：应为语义版本号如 1.0.0');
      }
    }
  }

  private validateCategory(r: Record<string, unknown>): void {
    const validCategories = ['medical_insurance', 'drug', 'audit', 'drg', 'clinical'];
    if (r.category && !validCategories.includes(r.category as string)) {
      this.errors.push(`category 无效：可选值 ${validCategories.join(', ')}`);
    }
  }

  private validateDates(r: Record<string, unknown>): void {
    if (!r.effective_date || typeof r.effective_date !== 'string') {
      return;
    }

    const effectiveDate = new Date(r.effective_date as string);
    if (isNaN(effectiveDate.getTime())) {
      this.errors.push('effective_date 格式无效');
      return;
    }

    if (r.expiration_date && typeof r.expiration_date === 'string') {
      const expirationDate = new Date(r.expiration_date);
      if (isNaN(expirationDate.getTime())) {
        this.errors.push('expiration_date 格式无效');
      } else if (expirationDate <= effectiveDate) {
        this.errors.push('expiration_date 必须晚于 effective_date');
      }
    }
  }

  private validateConditions(r: Record<string, unknown>): void {
    if (!r.conditions || !Array.isArray(r.conditions)) {
      return;
    }

    const conditions = r.conditions as unknown[];
    if (conditions.length === 0) {
      this.errors.push('conditions 至少包含一条条件');
      return;
    }

    const validOperators = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'not_in', 'regex', 'contains'];

    for (let i = 0; i < conditions.length; i++) {
      const cond = conditions[i] as Record<string, unknown>;

      if (!cond || typeof cond !== 'object') {
        this.errors.push(`conditions[${i}] 无效`);
        continue;
      }

      // Field validation
      if (!cond.field || typeof cond.field !== 'string') {
        this.errors.push(`conditions[${i}]: 缺少 field 或格式错误`);
      }

      // Operator validation
      if (!cond.operator || !validOperators.includes(cond.operator as string)) {
        this.errors.push(`conditions[${i}]: operator 无效，可选值: ${validOperators.join(', ')}`);
      }

      // Value presence check
      if (!('value' in cond)) {
        this.errors.push(`conditions[${i}]: 缺少 value`);
      }

      // Operator-specific value type validation
      if (cond.operator && cond.value !== undefined) {
        this.validateConditionValue(cond as unknown as Condition, i);
      }
    }
  }

  private validateConditionValue(cond: Condition, idx: number): void {
    const op = cond.operator;

    // Array operators
    if ((op === 'in' || op === 'not_in')) {
      if (!Array.isArray(cond.value)) {
        this.errors.push(`conditions[${idx}]: 操作符 ${op} 需要数组类型的值`);
      }
    }

    // Numeric comparison operators
    if (['gt', 'gte', 'lt', 'lte'].includes(op)) {
      if (typeof cond.value !== 'number') {
        this.errors.push(`conditions[${idx}]: 操作符 ${op} 需要数字类型的值`);
      }
    }

    // Regex operator
    if (op === 'regex' && typeof cond.value === 'string') {
      try {
        new RegExp(cond.value);
      } catch {
        this.errors.push(`conditions[${idx}]: 正则表达式无效: ${cond.value}`);
      }
    }
  }

  private validateActions(r: Record<string, unknown>): void {
    if (!r.actions || !Array.isArray(r.actions)) {
      return;
    }

    const actions = r.actions as unknown[];
    if (actions.length === 0) {
      this.errors.push('actions 至少包含一个动作');
      return;
    }

    const validTypes = ['accept', 'reject', 'review'];
    const seenReasonCodes = new Set<string>();

    for (let i = 0; i < actions.length; i++) {
      const act = actions[i] as Record<string, unknown>;

      if (!act || typeof act !== 'object') {
        this.errors.push(`actions[${i}] 无效`);
        continue;
      }

      // Type validation
      if (!act.type || !validTypes.includes(act.type as string)) {
        this.errors.push(`actions[${i}]: type 无效，可选值: ${validTypes.join(', ')}`);
      }

      // Reason code validation
      if (!act.reason_code || typeof act.reason_code !== 'string') {
        this.errors.push(`actions[${i}]: 缺少 reason_code 或格式错误`);
      } else {
        if (!/^[A-Z0-9_-]+$/.test(act.reason_code)) {
          this.errors.push(`actions[${i}]: reason_code 格式错误`);
        }
        if (seenReasonCodes.has(act.reason_code)) {
          this.warnings.push(`actions[${i}]: reason_code ${act.reason_code} 重复`);
        }
        seenReasonCodes.add(act.reason_code);
      }

      // Message validation
      if (!act.message || typeof act.message !== 'string') {
        this.errors.push(`actions[${i}]: 缺少 message`);
      } else if (act.message.length > 500) {
        this.warnings.push(`actions[${i}]: message 超过 500 字符限制`);
      }
    }
  }

  private validateAudit(r: Record<string, unknown>): void {
    if (!r.audit || typeof r.audit !== 'object') {
      return;
    }

    const audit = r.audit as Record<string, unknown>;

    if (audit.require_manual_review === true && !audit.reviewer_role) {
      this.warnings.push('audit.require_manual_review 为 true，但未指定 reviewer_role');
    }

    if (audit.reviewer_role && typeof audit.reviewer_role !== 'string') {
      this.errors.push('audit.reviewer_role 须为字符串');
    }
  }

  private validatePriority(r: Record<string, unknown>): void {
    if (r.priority !== undefined) {
      const p = r.priority;
      if (typeof p !== 'number' || !Number.isInteger(p) || p < 0 || p > 100) {
        this.errors.push('priority 须为 0-100 之间的整数');
      }
    }
  }

  private validateConditionLogic(r: Record<string, unknown>): void {
    if (r.condition_logic !== undefined) {
      const logic = r.condition_logic;
      if (logic !== 'AND' && logic !== 'OR') {
        this.errors.push('condition_logic 须为 AND 或 OR');
      }
    }
  }

  /**
   * 检测规则冲突
   * 同一 field 在多条规则中同时触发时的优先级与互斥逻辑
   */
  private detectConflicts(rules: Rule[]): void {
    // Build field -> rules mapping
    const fieldRules = new Map<string, Rule[]>();

    for (const rule of rules) {
      for (const cond of rule.conditions) {
        if (!fieldRules.has(cond.field)) {
          fieldRules.set(cond.field, []);
        }
        fieldRules.get(cond.field)!.push(rule);
      }
    }

    // Check for conflicts
    for (const [field, fieldRuleList] of fieldRules) {
      if (fieldRuleList.length < 2) continue;

      // Find mutually exclusive rules
      const mutexRules = fieldRuleList.filter(r => r.mutually_exclusive === true);
      if (mutexRules.length > 1) {
        this.errors.push(
          `字段 "${field}" 存在互斥规则同时触发: ${mutexRules.map(r => r.rule_id).join(', ')}`
        );
      }

      // Check for priority conflicts
      const hasPriority = fieldRuleList.filter(r => r.priority !== undefined);
      if (hasPriority.length > 1) {
        // Sort by priority
        const sorted = [...hasPriority].sort((a, b) => (b.priority || 50) - (a.priority || 50));
        const lowest = sorted[sorted.length - 1];
        const highest = sorted[0];
        if (Math.abs((highest.priority || 50) - (lowest.priority || 50)) >= 50) {
          this.warnings.push(
            `字段 "${field}" 的规则优先级差距过大 (${highest.rule_id}: ${highest.priority}, ${lowest.rule_id}: ${lowest.priority})，可能导致意外执行顺序`
          );
        }
      }
    }
  }

  /**
   * 检测规则循环依赖
   */
  private detectCircularDependencies(rules: Rule[]): void {
    // Build rule dependency graph (based on rule_id references in conditions)
    const dependencies = new Map<string, Set<string>>();

    for (const rule of rules) {
      if (!dependencies.has(rule.rule_id)) {
        dependencies.set(rule.rule_id, new Set());
      }

      // Check if any condition references another rule_id
      for (const cond of rule.conditions) {
        // Conditions can reference rule_ids in their value (for sub-rule evaluation)
        if (typeof cond.value === 'string' && cond.value.startsWith('RULE:')) {
          const referencedRuleId = cond.value.substring(5);
          if (dependencies.has(referencedRuleId)) {
            dependencies.get(rule.rule_id)!.add(referencedRuleId);
          }
        }
      }
    }

    // Detect cycles using DFS
    const visited = new Set<string>();
    const recursionStack = new Set<string>();

    const detectCycle = (ruleId: string, path: string[]): boolean => {
      if (recursionStack.has(ruleId)) {
        this.errors.push(`检测到规则循环依赖: ${path.join(' -> ')} -> ${ruleId}`);
        return true;
      }
      if (visited.has(ruleId)) {
        return false;
      }

      visited.add(ruleId);
      recursionStack.add(ruleId);

      const deps = dependencies.get(ruleId);
      if (deps) {
        for (const dep of deps) {
          if (detectCycle(dep, [...path, ruleId])) {
            return true;
          }
        }
      }

      recursionStack.delete(ruleId);
      return false;
    };

    for (const ruleId of dependencies.keys()) {
      if (!visited.has(ruleId)) {
        detectCycle(ruleId, []);
      }
    }
  }

  /**
   * 获取验证警告列表
   */
  getWarnings(): string[] {
    return this.warnings;
  }
}

/**
 * 便捷函数：验证单条规则
 */
export function validateRule(rule: unknown): ValidationResult {
  const validator = new RuleValidator();
  return validator.validate(rule);
}

/**
 * 便捷函数：验证多条规则并检测冲突
 */
export function validateRuleSet(rules: Rule[]): ValidationResult {
  const validator = new RuleValidator();
  return validator.validateRules(rules);
}

/**
 * 验证规则包完整性
 */
export function validateRulePackage(pkg: {
  package_id: string;
  version: string;
  created_at: string;
  rules: Rule[];
}): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Package level validation
  if (!pkg.package_id || !/^[A-Z0-9_-]+$/.test(pkg.package_id)) {
    errors.push('package_id 格式错误');
  }

  if (!pkg.version || !/^\d+\.\d+\.\d+$/.test(pkg.version)) {
    errors.push('package version 格式错误');
  }

  if (!pkg.created_at) {
    errors.push('缺少 created_at');
  }

  if (!pkg.rules || !Array.isArray(pkg.rules) || pkg.rules.length === 0) {
    errors.push('rules 须为非空数组');
  }

  // Validate each rule
  if (pkg.rules && pkg.rules.length > 0) {
    const validator = new RuleValidator();
    const result = validator.validateRules(pkg.rules);
    errors.push(...result.errors);
    warnings.push(...result.warnings);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}