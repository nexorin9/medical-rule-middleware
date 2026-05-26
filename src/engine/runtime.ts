import { Rule } from '../dsl/schema';
import { parseRulePackage, loadRulePackageFromFile, RulePackage } from '../dsl/parser';

/**
 * Rule Loader - loads rule packages from files or REST API
 */
export class RuleLoader {
  private loadedPackages: Map<string, RulePackage> = new Map();

  async loadFromFile(filePath: string): Promise<RulePackage> {
    const result = await loadRulePackageFromFile(filePath);
    if (!result.success || !result.data) {
      throw new Error(`Failed to load rule package: ${result.errors.join(', ')}`);
    }
    const pkg = result.data;
    this.loadedPackages.set(pkg.package_id, pkg);
    return pkg;
  }

  loadFromObject(pkg: RulePackage): RulePackage {
    this.loadedPackages.set(pkg.package_id, pkg);
    return pkg;
  }

  loadFromParseResult(pkg: RulePackage): RulePackage {
    this.loadedPackages.set(pkg.package_id, pkg);
    return pkg;
  }

  getPackage(packageId: string): RulePackage | undefined {
    return this.loadedPackages.get(packageId);
  }

  getAllPackages(): RulePackage[] {
    return Array.from(this.loadedPackages.values());
  }
}

/**
 * Evaluation Context - carries data through rule evaluation
 */
export class EvaluationContextImpl {
  public data: Record<string, any>;
  public metadata: Record<string, any>;
  public patient_id?: string;
  public visit_id?: string;
  public operator?: string;

  constructor(data: Record<string, any> = {}, metadata: Record<string, any> = {}) {
    this.data = data;
    this.metadata = metadata;
  }

  setPatientId(id: string): void {
    this.patient_id = id;
  }

  setVisitId(id: string): void {
    this.visit_id = id;
  }

  setOperator(op: string): void {
    this.operator = op;
  }

  getData(field: string): any {
    return this.data[field];
  }

  setData(field: string, value: any): void {
    this.data[field] = value;
  }

  getMetadata(key: string): any {
    return this.metadata[key];
  }

  setMetadata(key: string, value: any): void {
    this.metadata[key] = value;
  }
}

/**
 * Scheduled Rule - rule with its scheduled priority for execution
 */
interface ScheduledRule {
  rule: Rule;
  priority: number;
  packageId: string;
}

/**
 * Scheduler - executes multiple rules sorted by priority
 */
export class Scheduler {
  private rules: ScheduledRule[] = [];

  addRule(rule: Rule, priority: number, packageId: string): void {
    this.rules.push({ rule, priority, packageId });
  }

  clear(): void {
    this.rules = [];
  }

  /**
   * Get rules sorted by priority (higher priority first)
   * Ties are broken by rule order in the package
   */
  getSortedRules(): ScheduledRule[] {
    return [...this.rules].sort((a, b) => {
      if (b.priority !== a.priority) {
        return b.priority - a.priority;
      }
      return a.rule.rule_id.localeCompare(b.rule.rule_id);
    });
  }
}

/**
 * Package Version Store - manages versions of a single package
 */
interface PackageVersion {
  version: string;
  package: RulePackage;
}

/**
 * Runtime Core - manages rule loading, versioning, context, and scheduling
 */
export class RuleEngineRuntime {
  private loader: RuleLoader;
  private packageVersions: Map<string, PackageVersion[]> = new Map();
  private activeVersions: Map<string, string> = new Map(); // packageId -> version
  private scheduler: Scheduler;

  constructor() {
    this.loader = new RuleLoader();
    this.scheduler = new Scheduler();
  }

  /**
   * Load a rule package from object
   */
  loadPackageFromObject(pkg: RulePackage): void {
    this.loader.loadFromObject(pkg);

    // Store package version
    if (!this.packageVersions.has(pkg.package_id)) {
      this.packageVersions.set(pkg.package_id, []);
    }
    this.packageVersions.get(pkg.package_id)!.push({
      version: pkg.version,
      package: pkg,
    });

    // Always update active version to latest loaded version
    this.activeVersions.set(pkg.package_id, pkg.version);
  }

  /**
   * Load a rule package from JSON string
   */
  loadPackageFromJson(json: string): void {
    const result = parseRulePackage(json);
    if (!result.success || !result.data) {
      throw new Error(`Failed to parse rule package: ${result.errors.join(', ')}`);
    }
    const pkg = result.data;
    this.loadPackageFromObject(pkg);
  }

  /**
   * Get active version for a package
   */
  getActiveVersion(packageId: string): string | undefined {
    return this.activeVersions.get(packageId);
  }

  /**
   * Set active version for a package
   */
  setActiveVersion(packageId: string, version: string): boolean {
    const versions = this.packageVersions.get(packageId);
    if (!versions) return false;

    const exists = versions.some(v => v.version === version);
    if (!exists) return false;

    this.activeVersions.set(packageId, version);
    return true;
  }

  /**
   * Get all versions for a package
   */
  getPackageVersions(packageId: string): string[] {
    const versions = this.packageVersions.get(packageId);
    return versions ? versions.map(v => v.version) : [];
  }

  /**
   * Get package by version
   */
  getPackageVersion(packageId: string, version: string): RulePackage | undefined {
    const versions = this.packageVersions.get(packageId);
    if (!versions) return undefined;
    return versions.find(v => v.version === version)?.package;
  }

  /**
   * Get all active rules across all packages
   */
  getActiveRules(): Rule[] {
    const rules: Rule[] = [];
    for (const [packageId, version] of this.activeVersions) {
      const pkg = this.getPackageVersion(packageId, version);
      if (!pkg) continue;
      rules.push(...pkg.rules);
    }
    return rules;
  }

  /**
   * Get rules for a specific package
   */
  getRulesForPackage(packageId: string): Rule[] {
    const version = this.activeVersions.get(packageId);
    if (!version) return [];
    const pkg = this.getPackageVersion(packageId, version);
    return pkg ? pkg.rules : [];
  }

  /**
   * Create evaluation context from input data
   */
  createContext(data: Record<string, any>, metadata: Record<string, any> = {}): EvaluationContextImpl {
    return new EvaluationContextImpl(data, metadata);
  }

  /**
   * Schedule rules for evaluation
   */
  scheduleRules(packageId?: string): void {
    this.scheduler.clear();
    const packages = packageId
      ? [this.loader.getPackage(packageId)].filter(Boolean) as RulePackage[]
      : this.loader.getAllPackages();

    for (const pkg of packages) {
      const version = this.activeVersions.get(pkg.package_id);
      if (!version) continue;
      if (pkg.version !== version) continue;

      for (const rule of pkg.rules) {
        this.scheduler.addRule(rule, rule.priority || 0, pkg.package_id);
      }
    }
  }

  /**
   * Get scheduled rules sorted by priority
   */
  getScheduledRules(): Array<{ rule: Rule; priority: number; packageId: string }> {
    return this.scheduler.getSortedRules();
  }

  /**
   * Get loader for external access
   */
  getLoader(): RuleLoader {
    return this.loader;
  }

  /**
   * Get all loaded package IDs
   */
  getLoadedPackageIds(): string[] {
    return Array.from(this.packageVersions.keys());
  }
}

/**
 * Simple condition evaluator helper
 * Evaluates a single condition against context data
 */
export function evaluateCondition(
  field: string,
  operator: string,
  value: any,
  contextData: Record<string, any>
): boolean {
  const contextValue = contextData[field];

  switch (operator) {
    case 'eq':
      return contextValue === value;
    case 'neq':
      return contextValue !== value;
    case 'gt':
      return typeof contextValue === 'number' && typeof value === 'number' && contextValue > value;
    case 'gte':
      return typeof contextValue === 'number' && typeof value === 'number' && contextValue >= value;
    case 'lt':
      return typeof contextValue === 'number' && typeof value === 'number' && contextValue < value;
    case 'lte':
      return typeof contextValue === 'number' && typeof value === 'number' && contextValue <= value;
    case 'in':
      return Array.isArray(value) && value.includes(contextValue);
    case 'not_in':
      return Array.isArray(value) && !value.includes(contextValue);
    case 'contains':
      return String(contextValue).includes(String(value));
    case 'regex':
      try {
        const regex = new RegExp(value);
        return regex.test(String(contextValue));
      } catch {
        return false;
      }
    default:
      return false;
  }
}

/**
 * Evaluate multiple conditions with AND/OR logic
 */
export function evaluateConditions(
  conditions: Array<{ field: string; operator: string; value: any; logic?: 'and' | 'or' }>,
  contextData: Record<string, any>
): boolean {
  if (conditions.length === 0) return true;

  let result = evaluateCondition(
    conditions[0].field,
    conditions[0].operator,
    conditions[0].value,
    contextData
  );

  for (let i = 1; i < conditions.length; i++) {
    const cond = conditions[i];
    const condResult = evaluateCondition(cond.field, cond.operator, cond.value, contextData);
    const logic = cond.logic || 'and';

    if (logic === 'and') {
      result = result && condResult;
    } else {
      result = result || condResult;
    }
  }

  return result;
}