/**
 * 医疗规则序列化工具
 * Rule 对象与 JSON 字符串的双向转换，支持规则包导入导出
 */

import { Rule, validateRuleSchema } from './schema';
import { RulePackage, VersionManager, validateRulePackageIntegrity } from './parser';

export interface SerializationOptions {
  pretty?: boolean;
  indent?: number;
  excludeFields?: string[];
}

export interface SerializeResult<T> {
  success: boolean;
  data?: T;
  errors: string[];
}

/**
 * Rule 对象序列化为 JSON 字符串
 */
export function serializeRule(rule: Rule, options: SerializationOptions = {}): SerializeResult<string> {
  const errors: string[] = [];

  if (!rule || typeof rule !== 'object') {
    errors.push('输入必须是 Rule 对象');
    return { success: false, errors };
  }

  // Schema 校验
  const schemaValidation = validateRuleSchema(rule);
  if (!schemaValidation.valid) {
    errors.push(...schemaValidation.errors);
    return { success: false, errors };
  }

  try {
    const jsonOptions = options.pretty ? { indent: options.indent ?? 2 } : {};
    let jsonStr = JSON.stringify(rule, null, jsonOptions.indent ?? 0);

    return { success: true, data: jsonStr, errors: [] };
  } catch (e) {
    errors.push(`序列化失败: ${(e as Error).message}`);
    return { success: false, errors };
  }
}

/**
 * JSON 字符串反序列化为 Rule 对象
 */
export function deserializeRule(jsonString: string, options: SerializationOptions = {}): SerializeResult<Rule> {
  const errors: string[] = [];

  if (!jsonString || typeof jsonString !== 'string') {
    errors.push('输入必须是非空字符串');
    return { success: false, errors };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (e) {
    errors.push(`JSON 解析失败: ${(e as Error).message}`);
    return { success: false, errors };
  }

  if (!parsed || typeof parsed !== 'object') {
    errors.push('解析结果无效：不是对象');
    return { success: false, errors };
  }

  // Schema 校验
  const schemaValidation = validateRuleSchema(parsed);
  if (!schemaValidation.valid) {
    errors.push(...schemaValidation.errors);
    return { success: false, errors };
  }

  return { success: true, data: parsed as Rule, errors: [] };
}

/**
 * 批量序列化规则包为单个 JSON 字符串
 */
export function serializeRulePackage(pkg: RulePackage, options: SerializationOptions = {}): SerializeResult<string> {
  const errors: string[] = [];

  if (!pkg || typeof pkg !== 'object') {
    errors.push('输入必须是 RulePackage 对象');
    return { success: false, errors };
  }

  // 完整性校验
  const integrity = validateRulePackageIntegrity(pkg);
  if (!integrity.valid) {
    errors.push(...integrity.errors);
    return { success: false, errors };
  }

  if (integrity.warnings.length > 0) {
    // 警告不影响序列化，但可以记录
  }

  try {
    const jsonOptions = options.pretty ? { indent: options.indent ?? 2 } : {};
    const jsonStr = JSON.stringify(pkg, null, jsonOptions.indent ?? 0);

    return { success: true, data: jsonStr, errors: [] };
  } catch (e) {
    errors.push(`序列化失败: ${(e as Error).message}`);
    return { success: false, errors };
  }
}

/**
 * 反序列化 JSON 字符串为 RulePackage
 */
export function deserializeRulePackage(jsonString: string, options: SerializationOptions = {}): SerializeResult<RulePackage> {
  const errors: string[] = [];

  if (!jsonString || typeof jsonString !== 'string') {
    errors.push('输入必须是非空字符串');
    return { success: false, errors };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (e) {
    errors.push(`JSON 解析失败: ${(e as Error).message}`);
    return { success: false, errors };
  }

  if (!parsed || typeof parsed !== 'object') {
    errors.push('解析结果无效：不是对象');
    return { success: false, errors };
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
    return { success: false, errors };
  }

  // 完整性校验
  const integrity = validateRulePackageIntegrity(pkg as unknown as RulePackage);
  if (!integrity.valid) {
    errors.push(...integrity.errors);
    return { success: false, errors };
  }

  return { success: true, data: pkg as unknown as RulePackage, errors: [] };
}

/**
 * 批量序列化多个规则包为一个 JSON 文件
 */
export interface MultiPackageContainer {
  exported_at: string;
  exported_by?: string;
  packages: RulePackage[];
}

export function serializeMultiPackage(packages: RulePackage[], options: SerializationOptions = {}): SerializeResult<string> {
  const errors: string[] = [];

  if (!Array.isArray(packages) || packages.length === 0) {
    errors.push('packages 必须是包含至少一个 RulePackage 的数组');
    return { success: false, errors };
  }

  // 校验每个包
  for (const pkg of packages) {
    const integrity = validateRulePackageIntegrity(pkg);
    if (!integrity.valid) {
      errors.push(`规则包 ${pkg.package_id} 校验失败: ${integrity.errors.join(', ')}`);
    }
  }

  if (errors.length > 0) {
    return { success: false, errors };
  }

  const container: MultiPackageContainer = {
    exported_at: new Date().toISOString(),
    packages
  };

  try {
    const jsonOptions = options.pretty ? { indent: options.indent ?? 2 } : {};
    const jsonStr = JSON.stringify(container, null, jsonOptions.indent ?? 0);
    return { success: true, data: jsonStr, errors: [] };
  } catch (e) {
    errors.push(`序列化失败: ${(e as Error).message}`);
    return { success: false, errors };
  }
}

/**
 * 反序列化多包 JSON 为 RulePackage 数组
 */
export function deserializeMultiPackage(jsonString: string, options: SerializationOptions = {}): SerializeResult<MultiPackageContainer> {
  const errors: string[] = [];

  if (!jsonString || typeof jsonString !== 'string') {
    errors.push('输入必须是非空字符串');
    return { success: false, errors };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (e) {
    errors.push(`JSON 解析失败: ${(e as Error).message}`);
    return { success: false, errors };
  }

  if (!parsed || typeof parsed !== 'object') {
    errors.push('解析结果无效');
    return { success: false, errors };
  }

  const container = parsed as Record<string, unknown>;

  if (!Array.isArray(container.packages)) {
    errors.push('缺少 packages 字段或不为数组');
    return { success: false, errors };
  }

  // 校验每个包
  for (let i = 0; i < container.packages.length; i++) {
    const pkg = container.packages[i];
    if (!pkg || typeof pkg !== 'object') {
      errors.push(`packages[${i}] 无效`);
      continue;
    }
    const integrity = validateRulePackageIntegrity(pkg as unknown as RulePackage);
    if (!integrity.valid) {
      errors.push(...integrity.errors.map(e => `packages[${i}]: ${e}`));
    }
  }

  if (errors.length > 0) {
    return { success: false, errors };
  }

  return { success: true, data: container as unknown as MultiPackageContainer, errors: [] };
}

/**
 * 从 VersionManager 导出所有规则为 JSON 字符串
 */
export function serializeFromVersionManager(vm: VersionManager, options: SerializationOptions = {}): SerializeResult<string> {
  const errors: string[] = [];

  try {
    const allRules = vm.getAllLatestRules();
    const pkg: RulePackage = {
      package_id: 'EXPORTED',
      version: '1.0.0',
      created_at: new Date().toISOString(),
      created_by: 'version-manager-export',
      rules: allRules
    };

    return serializeRulePackage(pkg, options);
  } catch (e) {
    errors.push(`从 VersionManager 导出失败: ${(e as Error).message}`);
    return { success: false, errors };
  }
}

/**
 * Rule 对象深拷贝（通过序列化/反序列化）
 */
export function deepCloneRule(rule: Rule): SerializeResult<Rule> {
  const result = serializeRule(rule, { pretty: false });
  if (!result.success) {
    return { success: false, errors: result.errors };
  }
  return deserializeRule(result.data!, { pretty: false });
}

/**
 * Rule 数组深拷贝
 */
export function deepCloneRules(rules: Rule[]): SerializeResult<Rule[]> {
  const errors: string[] = [];

  const cloned: Rule[] = [];
  for (const rule of rules) {
    const result = deepCloneRule(rule);
    if (!result.success) {
      errors.push(...result.errors);
      return { success: false, errors };
    }
    cloned.push(result.data!);
  }

  return { success: true, data: cloned, errors: [] };
}