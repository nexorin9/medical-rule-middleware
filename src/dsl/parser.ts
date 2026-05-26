/**
 * 医疗规则解析器
 * 将 JSON/YAML 规则包解析为引擎内部数据结构，支持版本化存储
 */

import { Rule, validateRuleSchema } from './schema';

export interface RulePackage {
  package_id: string;
  version: string;
  created_at: string;
  created_by?: string;
  rules: Rule[];
}

export interface ParseResult<T> {
  success: boolean;
  data?: T;
  errors: string[];
  warnings: string[];
}

export class ParserRuleError extends Error {
  constructor(
    message: string,
    public readonly ruleId?: string,
    public readonly version?: string,
    public readonly field?: string
  ) {
    super(message);
    this.name = 'ParserRuleError';
  }
}

/**
 * 从 JSON 字符串解析单条规则
 */
export function parseRule(jsonString: string): ParseResult<Rule> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!jsonString || typeof jsonString !== 'string') {
    errors.push('输入必须是非空字符串');
    return { success: false, errors, warnings };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (e) {
    errors.push(`JSON 解析失败: ${(e as Error).message}`);
    return { success: false, errors, warnings };
  }

  if (!parsed || typeof parsed !== 'object') {
    errors.push('解析结果无效：不是对象');
    return { success: false, errors, warnings };
  }

  // Schema 校验
  const schemaValidation = validateRuleSchema(parsed);
  if (!schemaValidation.valid) {
    errors.push(...schemaValidation.errors);
    return { success: false, errors, warnings };
  }

  const rule = parsed as Rule;

  // 版本格式警告
  if (!rule.version) {
    warnings.push('规则缺少 version 字段');
  }

  return {
    success: true,
    data: rule,
    errors: [],
    warnings
  };
}

/**
 * 从 JSON 对象解析单条规则（不经过 JSON 字符串）
 */
export function parseRuleFromObject(obj: unknown): ParseResult<Rule> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!obj || typeof obj !== 'object') {
    errors.push('输入必须是对象');
    return { success: false, errors, warnings };
  }

  // Schema 校验
  const schemaValidation = validateRuleSchema(obj);
  if (!schemaValidation.valid) {
    errors.push(...schemaValidation.errors);
    return { success: false, errors, warnings };
  }

  const rule = obj as Rule;

  return {
    success: true,
    data: rule,
    errors: [],
    warnings
  };
}

/**
 * 从 JSON 字符串解析规则包
 */
export function parseRulePackage(jsonString: string): ParseResult<RulePackage> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!jsonString || typeof jsonString !== 'string') {
    errors.push('输入必须是字符串');
    return { success: false, errors, warnings };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (e) {
    errors.push(`JSON 解析失败: ${(e as Error).message}`);
    return { success: false, errors, warnings };
  }

  if (!parsed || typeof parsed !== 'object') {
    errors.push('解析结果无效');
    return { success: false, errors, warnings };
  }

  const pkg = parsed as Record<string, unknown>;

  // 必填字段校验
  const requiredFields = ['package_id', 'version', 'created_at', 'rules'];
  for (const field of requiredFields) {
    if (!(field in pkg) || pkg[field] === undefined || pkg[field] === null) {
      errors.push(`缺少必填字段: ${field}`);
    }
  }

  if (errors.length > 0) {
    return { success: false, errors, warnings };
  }

  // rules 数组校验
  if (!Array.isArray(pkg.rules)) {
    errors.push('rules 须为数组');
    return { success: false, errors, warnings };
  }

  if (pkg.rules.length === 0) {
    errors.push('rules 至少包含一条规则');
    return { success: false, errors, warnings };
  }

  // 解析并校验每条规则
  const rules: Rule[] = [];
  const ruleIdSet = new Set<string>();

  for (let i = 0; i < pkg.rules.length; i++) {
    const ruleResult = parseRuleFromObject(pkg.rules[i]);
    if (ruleResult.success && ruleResult.data) {
      rules.push(ruleResult.data);
      warnings.push(...ruleResult.warnings.map(w => `rules[${i}]: ${w}`));

      // 检测重复 rule_id
      if (ruleIdSet.has(ruleResult.data.rule_id)) {
        warnings.push(`rules[${i}]: 规则 ${ruleResult.data.rule_id} 重复出现`);
      }
      ruleIdSet.add(ruleResult.data.rule_id);
    } else {
      errors.push(...ruleResult.errors.map(e => `rules[${i}]: ${e}`));
    }
  }

  if (errors.length > 0) {
    return { success: false, errors, warnings };
  }

  return {
    success: true,
    data: {
      package_id: pkg.package_id as string,
      version: pkg.version as string,
      created_at: pkg.created_at as string,
      created_by: pkg.created_by as string | undefined,
      rules
    },
    errors: [],
    warnings
  };
}

/**
 * 从文件路径加载并解析规则包
 */
export async function loadRulePackageFromFile(filePath: string): Promise<ParseResult<RulePackage>> {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const fs = await import('fs/promises');
    const content = await fs.readFile(filePath, 'utf-8');
    return parseRulePackage(content);
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code === 'ENOENT') {
      errors.push(`文件不存在: ${filePath}`);
    } else if (err.code === 'EISDIR') {
      errors.push(`路径是目录而非文件: ${filePath}`);
    } else {
      errors.push(`读取文件失败: ${err.message}`);
    }
    return { success: false, errors, warnings };
  }
}

/**
 * 版本管理器接口 - 支持同一 rule_id 多版本并存
 */
export interface VersionedRule {
  rule_id: string;
  versions: Rule[];
  latestVersion: string;
  latestRule: Rule;
}

export class VersionManager {
  private versionMap = new Map<string, Map<string, Rule>>();

  /**
   * 添加规则到版本管理器
   */
  addRule(rule: Rule): void {
    const { rule_id, version } = rule;
    if (!this.versionMap.has(rule_id)) {
      this.versionMap.set(rule_id, new Map());
    }
    const versionMap = this.versionMap.get(rule_id)!;
    versionMap.set(version, rule);
  }

  /**
   * 批量添加规则
   */
  addRules(rules: Rule[]): void {
    for (const rule of rules) {
      this.addRule(rule);
    }
  }

  /**
   * 获取某规则的所有版本
   */
  getVersions(ruleId: string): string[] {
    const versionMap = this.versionMap.get(ruleId);
    if (!versionMap) return [];
    return Array.from(versionMap.keys()).sort();
  }

  /**
   * 获取某规则的最新版本
   */
  getLatestVersion(ruleId: string): string | undefined {
    const versions = this.getVersions(ruleId);
    if (versions.length === 0) return undefined;
    return versions[versions.length - 1];
  }

  /**
   * 获取指定版本的规则
   */
  getRule(ruleId: string, version: string): Rule | undefined {
    return this.versionMap.get(ruleId)?.get(version);
  }

  /**
   * 获取最新版本的规则
   */
  getLatestRule(ruleId: string): Rule | undefined {
    const latestVersion = this.getLatestVersion(ruleId);
    if (!latestVersion) return undefined;
    return this.getRule(ruleId, latestVersion);
  }

  /**
   * 获取所有规则 ID
   */
  getAllRuleIds(): string[] {
    return Array.from(this.versionMap.keys());
  }

  /**
   * 获取所有规则（最新版本）
   */
  getAllLatestRules(): Rule[] {
    const rules: Rule[] = [];
    for (const ruleId of this.getAllRuleIds()) {
      const latestRule = this.getLatestRule(ruleId);
      if (latestRule) rules.push(latestRule);
    }
    return rules;
  }

  /**
   * 获取所有版本化规则信息
   */
  getAllVersionedRules(): VersionedRule[] {
    const result: VersionedRule[] = [];
    for (const ruleId of this.getAllRuleIds()) {
      const versionMap = this.versionMap.get(ruleId)!;
      const versions: Rule[] = [];
      for (const version of this.getVersions(ruleId)) {
        const rule = versionMap.get(version);
        if (rule) versions.push(rule);
      }
      const latestVersion = versions[versions.length - 1]?.version ?? '';
      const latestRule = versions[versions.length - 1];
      result.push({
        rule_id: ruleId,
        versions,
        latestVersion,
        latestRule
      });
    }
    return result;
  }

  /**
   * 清空版本管理器
   */
  clear(): void {
    this.versionMap.clear();
  }
}

/**
 * 规则完整性校验器
 */
export class RuleIntegrityValidator {
  private errors: string[] = [];
  private warnings: string[] = [];

  validate(rule: Rule): { valid: boolean; errors: string[]; warnings: string[] } {
    this.errors = [];
    this.warnings = [];

    // 基础 Schema 校验
    const schemaResult = validateRuleSchema(rule);
    if (!schemaResult.valid) {
      this.errors.push(...schemaResult.errors);
    }

    // 业务逻辑校验
    this.validateConditions(rule);
    this.validateActions(rule);
    this.validateAudit(rule);
    this.validateDates(rule);
    this.validateVersioning(rule);

    return {
      valid: this.errors.length === 0,
      errors: this.errors,
      warnings: this.warnings
    };
  }

  private validateConditions(rule: Rule): void {
    if (!rule.conditions || rule.conditions.length === 0) {
      this.errors.push('规则至少需要一条条件');
      return;
    }

    for (let i = 0; i < rule.conditions.length; i++) {
      const cond = rule.conditions[i];

      // 校验操作符与值的匹配
      if ((cond.operator === 'in' || cond.operator === 'not_in') && !Array.isArray(cond.value)) {
        this.errors.push(`conditions[${i}]: 操作符 ${cond.operator} 需要数组类型的值`);
      }

      if ((cond.operator === 'gt' || cond.operator === 'gte' || cond.operator === 'lt' || cond.operator === 'lte') &&
          typeof cond.value !== 'number') {
        this.errors.push(`conditions[${i}]: 操作符 ${cond.operator} 需要数字类型的值`);
      }

      if (cond.operator === 'regex') {
        try {
          new RegExp(cond.value as string);
        } catch {
          this.errors.push(`conditions[${i}]: 正则表达式无效: ${cond.value}`);
        }
      }
    }
  }

  private validateActions(rule: Rule): void {
    if (!rule.actions || rule.actions.length === 0) {
      this.errors.push('规则至少需要一个动作');
      return;
    }

    // 检测重复的 reason_code
    const reasonCodes = new Set<string>();
    for (let i = 0; i < rule.actions.length; i++) {
      const action = rule.actions[i];
      if (reasonCodes.has(action.reason_code)) {
        this.warnings.push(`actions[${i}]: reason_code ${action.reason_code} 重复`);
      }
      reasonCodes.add(action.reason_code);
    }
  }

  private validateAudit(rule: Rule): void {
    if (rule.audit) {
      if (rule.audit.require_manual_review === true && !rule.audit.reviewer_role) {
        this.warnings.push('audit.require_manual_review 为 true，但未指定 reviewer_role');
      }
    }
  }

  private validateDates(rule: Rule): void {
    const effectiveDate = new Date(rule.effective_date);
    if (isNaN(effectiveDate.getTime())) {
      this.errors.push('effective_date 格式无效');
      return;
    }

    if (rule.expiration_date) {
      const expirationDate = new Date(rule.expiration_date);
      if (isNaN(expirationDate.getTime())) {
        this.errors.push('expiration_date 格式无效');
      } else if (expirationDate <= effectiveDate) {
        this.errors.push('expiration_date 必须晚于 effective_date');
      }
    }
  }

  private validateVersioning(rule: Rule): void {
    if (!rule.version) {
      this.errors.push('缺少 version 字段');
      return;
    }

    if (!/^\d+\.\d+\.\d+$/.test(rule.version)) {
      this.errors.push('version 格式无效，应为语义版本号如 1.0.0');
    }
  }
}

/**
 * 校验规则包完整性
 */
export function validateRulePackageIntegrity(pkg: unknown): { valid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!pkg || typeof pkg !== 'object') {
    errors.push('规则包格式无效');
    return { valid: false, errors, warnings };
  }

  const p = pkg as Record<string, unknown>;

  // 必填字段校验
  if (!p.rules || !Array.isArray(p.rules)) {
    errors.push('rules 须为数组');
    return { valid: false, errors, warnings };
  }

  if (p.rules.length === 0) {
    errors.push('rules 至少包含一条规则');
    return { valid: false, errors, warnings };
  }

  const validator = new RuleIntegrityValidator();

  for (let i = 0; i < p.rules.length; i++) {
    const result = validator.validate(p.rules[i] as any);
    if (!result.valid) {
      errors.push(...result.errors.map(e => `rules[${i}]: ${e}`));
    }
    warnings.push(...result.warnings.map(w => `rules[${i}]: ${w}`));
  }

  // 检测同一 rule_id 的版本冲突
  const versionMap = new Map<string, string[]>();
  for (const rule of p.rules) {
    if (!versionMap.has(rule.rule_id)) {
      versionMap.set(rule.rule_id, []);
    }
    versionMap.get(rule.rule_id)!.push(rule.version);
  }

  for (const [ruleId, versions] of versionMap) {
    if (versions.length > 1) {
      warnings.push(`规则 ${ruleId} 存在 ${versions.length} 个版本: ${versions.join(', ')}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}
