/**
 * 规则版本管理器
 * 提供规则版本历史存储、查询、回滚与对比功能
 */

import { Rule } from '../dsl/schema';
import { VersionManager } from '../dsl/parser';

export interface VersionHistoryEntry {
  rule_id: string;
  version: string;
  rule: Rule;
  stored_at: string;
  stored_by?: string;
  change_note?: string;
}

export interface VersionHistoryMetadata {
  rule_id: string;
  versions: Array<{
    version: string;
    stored_at: string;
    stored_by?: string;
    change_note?: string;
  }>;
}

export interface VersionDiff {
  rule_id: string;
  from_version: string;
  to_version: string;
  differences: VersionDiffItem[];
}

export interface VersionDiffItem {
  path: string;
  field: string;
  from_value: any;
  to_value: any;
  change_type: 'added' | 'removed' | 'modified';
}

export interface VersionQueryResult {
  rule_id: string;
  version: string;
  rule: Rule;
  metadata: {
    stored_at: string;
    stored_by?: string;
    change_note?: string;
  };
}

/**
 * 规则版本历史管理器
 * 提供持久化存储、版本查询、回滚与对比功能
 */
export class RuleVersionHistoryManager {
  private historyStore: Map<string, VersionHistoryEntry[]> = new Map();
  private storagePath?: string;
  private currentVersionManager: VersionManager;

  constructor(storagePath?: string) {
    this.storagePath = storagePath;
    this.currentVersionManager = new VersionManager();
  }

  /**
   * 存储规则版本
   */
  storeVersion(rule: Rule, storedBy?: string, changeNote?: string): void {
    const { rule_id, version } = rule;

    // 检查是否已存在相同版本
    const existingEntries = this.historyStore.get(rule_id);
    if (existingEntries) {
      const exists = existingEntries.some(e => e.version === version);
      if (exists) {
        throw new Error(`版本 ${version} 已存在，请使用新版本号`);
      }
    }

    const entry: VersionHistoryEntry = {
      rule_id,
      version,
      rule: { ...rule },
      stored_at: new Date().toISOString(),
      stored_by: storedBy,
      change_note: changeNote
    };

    if (!this.historyStore.has(rule_id)) {
      this.historyStore.set(rule_id, []);
    }
    this.historyStore.get(rule_id)!.push(entry);

    // 同时更新当前版本管理器
    this.currentVersionManager.addRule(rule);
  }

  /**
   * 批量存储规则
   */
  storeRules(rules: Rule[], storedBy?: string, changeNote?: string): void {
    for (const rule of rules) {
      this.storeVersion(rule, storedBy, changeNote);
    }
  }

  /**
   * 查询某规则的所有版本
   */
  getVersions(ruleId: string): VersionHistoryMetadata {
    const entries = this.historyStore.get(ruleId) || [];
    return {
      rule_id: ruleId,
      versions: entries.map(e => ({
        version: e.version,
        stored_at: e.stored_at,
        stored_by: e.stored_by,
        change_note: e.change_note
      }))
    };
  }

  /**
   * 查询指定版本的规则详情
   */
  getVersion(ruleId: string, version: string): VersionQueryResult | null {
    const entries = this.historyStore.get(ruleId) || [];
    const entry = entries.find(e => e.version === version);

    if (!entry) {
      return null;
    }

    return {
      rule_id: entry.rule_id,
      version: entry.version,
      rule: entry.rule,
      metadata: {
        stored_at: entry.stored_at,
        stored_by: entry.stored_by,
        change_note: entry.change_note
      }
    };
  }

  /**
   * 获取最新版本
   */
  getLatestVersion(ruleId: string): VersionQueryResult | null {
    const entries = this.historyStore.get(ruleId) || [];
    if (entries.length === 0) {
      return null;
    }

    // 按版本号排序（假设使用语义版本号）
    const sorted = [...entries].sort((a, b) => {
      return compareVersions(b.version, a.version);
    });

    const latest = sorted[0];
    return {
      rule_id: latest.rule_id,
      version: latest.version,
      rule: latest.rule,
      metadata: {
        stored_at: latest.stored_at,
        stored_by: latest.stored_by,
        change_note: latest.change_note
      }
    };
  }

  /**
   * 回滚到指定版本
   * 返回回滚后的规则
   */
  rollback(ruleId: string, targetVersion: string): Rule | null {
    const versionInfo = this.getVersion(ruleId, targetVersion);
    if (!versionInfo) {
      throw new Error(`规则 ${ruleId} 版本 ${targetVersion} 不存在`);
    }

    // 创建一个新版本存储当前回滚后的规则（回滚也是一种变更）
    const rolledBackRule = { ...versionInfo.rule };
    const newVersion = this.generateNextAvailableVersion(ruleId, targetVersion);

    rolledBackRule.version = newVersion;
    this.storeVersion(rolledBackRule, 'system', `回滚到版本 ${targetVersion}`);

    return rolledBackRule;
  }

  /**
   * 为指定规则生成下一个可用版本号
   */
  private generateNextAvailableVersion(ruleId: string, baseVersion: string): string {
    const existingVersions = this.historyStore.get(ruleId) || [];
    const existingVersionSet = new Set(existingVersions.map(e => e.version));

    // 从 baseVersion 的 patch 版本开始递增，直到找到不存在的版本号
    let patch = 0;
    const baseParts = baseVersion.split('.');
    const major = parseInt(baseParts[0], 10);
    const minor = parseInt(baseParts[1], 10);

    let candidate: string;
    do {
      candidate = `${major}.${minor}.${patch}`;
      patch++;
    } while (existingVersionSet.has(candidate));

    return candidate;
  }

  /**
   * 对比两个版本的规则差异
   */
  diff(ruleId: string, fromVersion: string, toVersion: string): VersionDiff | null {
    const fromEntry = this.getVersion(ruleId, fromVersion);
    const toEntry = this.getVersion(ruleId, toVersion);

    if (!fromEntry || !toEntry) {
      return null;
    }

    const differences: VersionDiffItem[] = [];
    const fromRule = fromEntry.rule;
    const toRule = toEntry.rule;

    // 比较顶层字段
    const fieldsToCompare: (keyof Rule)[] = [
      'category', 'effective_date', 'expiration_date', 'name',
      'description', 'priority', 'mutually_exclusive', 'condition_logic'
    ];

    for (const field of fieldsToCompare) {
      if (JSON.stringify(fromRule[field]) !== JSON.stringify(toRule[field])) {
        differences.push({
          path: field,
          field: field as string,
          from_value: fromRule[field],
          to_value: toRule[field],
          change_type: 'modified'
        });
      }
    }

    // 比较 conditions
    if (JSON.stringify(fromRule.conditions) !== JSON.stringify(toRule.conditions)) {
      differences.push({
        path: 'conditions',
        field: 'conditions',
        from_value: fromRule.conditions,
        to_value: toRule.conditions,
        change_type: 'modified'
      });
    }

    // 比较 actions
    if (JSON.stringify(fromRule.actions) !== JSON.stringify(toRule.actions)) {
      differences.push({
        path: 'actions',
        field: 'actions',
        from_value: fromRule.actions,
        to_value: toRule.actions,
        change_type: 'modified'
      });
    }

    // 比较 audit
    if (JSON.stringify(fromRule.audit) !== JSON.stringify(toRule.audit)) {
      differences.push({
        path: 'audit',
        field: 'audit',
        from_value: fromRule.audit,
        to_value: toRule.audit,
        change_type: 'modified'
      });
    }

    // 比较 tags
    if (JSON.stringify(fromRule.tags) !== JSON.stringify(toRule.tags)) {
      differences.push({
        path: 'tags',
        field: 'tags',
        from_value: fromRule.tags,
        to_value: toRule.tags,
        change_type: 'modified'
      });
    }

    return {
      rule_id: ruleId,
      from_version: fromVersion,
      to_version: toVersion,
      differences
    };
  }

  /**
   * 获取所有有版本的规则 ID
   */
  getAllRuleIds(): string[] {
    return Array.from(this.historyStore.keys());
  }

  /**
   * 获取所有规则的历史条目数
   */
  getTotalHistoryCount(): number {
    let count = 0;
    for (const entries of this.historyStore.values()) {
      count += entries.length;
    }
    return count;
  }

  /**
   * 从 JSON 文件加载历史
   */
  async loadFromFile(filePath: string): Promise<void> {
    try {
      const fs = await import('fs/promises');
      const content = await fs.readFile(filePath, 'utf-8');
      const data = JSON.parse(content);

      if (data.history && Array.isArray(data.history)) {
        for (const ruleEntry of data.history) {
          if (ruleEntry.rule_id && Array.isArray(ruleEntry.versions)) {
            const versions: VersionHistoryEntry[] = [];
            for (const v of ruleEntry.versions) {
              if (v.rule_id && v.version && v.rule && v.stored_at) {
                versions.push(v as VersionHistoryEntry);
                this.currentVersionManager.addRule(v.rule);
              }
            }
            if (versions.length > 0) {
              this.historyStore.set(ruleEntry.rule_id, versions);
            }
          }
        }
      }
    } catch (e) {
      const err = e as { code?: string; message?: string };
      if (err.code === 'ENOENT') {
        // 文件不存在，忽略
        return;
      }
      throw new Error(`加载历史记录失败: ${err.message}`);
    }
  }

  /**
   * 保存历史到 JSON 文件
   */
  async saveToFile(filePath: string): Promise<void> {
    const data: Record<string, any> = {
      saved_at: new Date().toISOString(),
      history: []
    };

    for (const [ruleId, entries] of this.historyStore) {
      data.history.push({
        rule_id: ruleId,
        versions: entries
      });
    }

    const fs = await import('fs/promises');
    await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  /**
   * 清空所有历史
   */
  clear(): void {
    this.historyStore.clear();
    this.currentVersionManager.clear();
  }

  /**
   * 获取内部版本管理器（用于当前版本查询）
   */
  getVersionManager(): VersionManager {
    return this.currentVersionManager;
  }
}

/**
 * 比较语义版本号
 * 返回正数表示 v1 > v2，负数表示 v1 < v2，0 表示相等
 */
function compareVersions(v1: string, v2: string): number {
  const parts1 = v1.split('.').map(Number);
  const parts2 = v2.split('.').map(Number);

  for (let i = 0; i < Math.max(parts1.length, parts2.length); i++) {
    const p1 = parts1[i] || 0;
    const p2 = parts2[i] || 0;
    if (p1 !== p2) {
      return p1 - p2;
    }
  }
  return 0;
}

/**
 * 生成下一个 patch 版本号
 * 例如: 1.0.0 -> 1.0.1
 */
function generateNextPatchVersion(version: string): string {
  const parts = version.split('.');
  if (parts.length !== 3) {
    return `${version}.1`;
  }
  const patch = parseInt(parts[2], 10) + 1;
  return `${parts[0]}.${parts[1]}.${patch}`;
}

/**
 * 创建版本历史管理器实例
 */
export function createVersionHistoryManager(storagePath?: string): RuleVersionHistoryManager {
  return new RuleVersionHistoryManager(storagePath);
}