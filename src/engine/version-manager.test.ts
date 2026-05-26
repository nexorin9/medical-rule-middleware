/**
 * 规则版本管理器测试
 */

import {
  RuleVersionHistoryManager,
  createVersionHistoryManager
} from './version-manager';
import { Rule } from '../dsl/schema';

describe('RuleVersionHistoryManager', () => {
  let manager: RuleVersionHistoryManager;

  const createMockRule = (ruleId: string, version: string, overrides: Partial<Rule> = {}): Rule => ({
    rule_id: ruleId,
    version,
    category: 'medical_insurance',
    effective_date: '2024-01-01',
    name: `规则 ${ruleId}`,
    description: `测试规则 ${ruleId} v${version}`,
    conditions: [
      { field: 'amount', operator: 'gt', value: 100 }
    ],
    actions: [
      { type: 'review', reason_code: 'AMOUNT_HIGH', message: '金额偏高' }
    ],
    priority: 50,
    ...overrides
  });

  beforeEach(() => {
    manager = createVersionHistoryManager();
  });

  describe('storeVersion', () => {
    it('应正确存储单个规则版本', () => {
      const rule = createMockRule('RULE001', '1.0.0');
      manager.storeVersion(rule, 'admin', '初始版本');

      const versions = manager.getVersions('RULE001');
      expect(versions.rule_id).toBe('RULE001');
      expect(versions.versions).toHaveLength(1);
      expect(versions.versions[0].version).toBe('1.0.0');
      expect(versions.versions[0].stored_by).toBe('admin');
      expect(versions.versions[0].change_note).toBe('初始版本');
    });

    it('同一规则多个版本应正确存储', () => {
      const rule1 = createMockRule('RULE001', '1.0.0');
      const rule2 = createMockRule('RULE001', '1.0.1');
      const rule3 = createMockRule('RULE001', '1.0.2');

      manager.storeVersion(rule1);
      manager.storeVersion(rule2);
      manager.storeVersion(rule3);

      const versions = manager.getVersions('RULE001');
      expect(versions.versions).toHaveLength(3);
    });

    it('重复版本号应抛出错误', () => {
      const rule1 = createMockRule('RULE001', '1.0.0');
      const rule2 = createMockRule('RULE001', '1.0.0');

      manager.storeVersion(rule1);
      expect(() => manager.storeVersion(rule2)).toThrow('版本 1.0.0 已存在');
    });

    it('批量存储应正确保存', () => {
      const rules = [
        createMockRule('RULE001', '1.0.0'),
        createMockRule('RULE002', '1.0.0'),
        createMockRule('RULE003', '1.0.0')
      ];

      manager.storeRules(rules, 'batch_user', '批量导入');

      expect(manager.getAllRuleIds()).toHaveLength(3);
      expect(manager.getTotalHistoryCount()).toBe(3);
    });
  });

  describe('getVersion', () => {
    beforeEach(() => {
      manager.storeVersion(createMockRule('RULE001', '1.0.0'));
      manager.storeVersion(createMockRule('RULE001', '1.0.1'));
      manager.storeVersion(createMockRule('RULE001', '2.0.0'));
    });

    it('应返回指定版本的规则详情', () => {
      const result = manager.getVersion('RULE001', '1.0.0');

      expect(result).not.toBeNull();
      expect(result!.rule_id).toBe('RULE001');
      expect(result!.version).toBe('1.0.0');
      expect(result!.rule.description).toBe('测试规则 RULE001 v1.0.0');
      expect(result!.metadata.stored_at).toBeDefined();
    });

    it('不存在的版本应返回 null', () => {
      const result = manager.getVersion('RULE001', '99.0.0');
      expect(result).toBeNull();
    });

    it('不存在的规则应返回 null', () => {
      const result = manager.getVersion('NONEXISTENT', '1.0.0');
      expect(result).toBeNull();
    });
  });

  describe('getVersions', () => {
    it('应返回规则的所有版本元数据', () => {
      manager.storeVersion(createMockRule('RULE001', '1.0.0'));
      manager.storeVersion(createMockRule('RULE001', '1.0.1'));

      const metadata = manager.getVersions('RULE001');

      expect(metadata.rule_id).toBe('RULE001');
      expect(metadata.versions).toHaveLength(2);
      expect(metadata.versions.map(v => v.version)).toEqual(['1.0.0', '1.0.1']);
    });

    it('不存在的规则应返回空数组', () => {
      const metadata = manager.getVersions('NONEXISTENT');
      expect(metadata.versions).toHaveLength(0);
    });
  });

  describe('getLatestVersion', () => {
    beforeEach(() => {
      manager.storeVersion(createMockRule('RULE001', '1.0.0'));
      manager.storeVersion(createMockRule('RULE001', '1.0.1'));
      manager.storeVersion(createMockRule('RULE001', '2.0.0'));
    });

    it('应返回最新版本', () => {
      const latest = manager.getLatestVersion('RULE001');

      expect(latest).not.toBeNull();
      expect(latest!.version).toBe('2.0.0');
    });

    it('不存在的规则应返回 null', () => {
      const latest = manager.getLatestVersion('NONEXISTENT');
      expect(latest).toBeNull();
    });
  });

  describe('rollback', () => {
    beforeEach(() => {
      manager.storeVersion(createMockRule('RULE001', '1.0.0'));
      manager.storeVersion(createMockRule('RULE001', '1.0.1'));
      manager.storeVersion(createMockRule('RULE001', '2.0.0'));
    });

    it('应回滚到指定版本并创建新版本', () => {
      const rolledBack = manager.rollback('RULE001', '1.0.0');

      expect(rolledBack).not.toBeNull();
      // 1.0.1 已存在，所以自动生成 1.0.2
      expect(rolledBack!.version).toBe('1.0.2');
      expect(rolledBack!.rule_id).toBe('RULE001');

      // 原有版本应该保留
      const versions = manager.getVersions('RULE001');
      expect(versions.versions).toHaveLength(4); // 原有3个 + 回滚新增1个
    });

    it('回滚不存在的版本应抛出错误', () => {
      expect(() => manager.rollback('RULE001', '99.0.0')).toThrow();
    });

    it('回滚不存在的规则应抛出错误', () => {
      expect(() => manager.rollback('NONEXISTENT', '1.0.0')).toThrow();
    });
  });

  describe('diff', () => {
    beforeEach(() => {
      manager.storeVersion(createMockRule('RULE001', '1.0.0'));
      manager.storeVersion(createMockRule('RULE001', '1.0.1', {
        description: '更新后的描述',
        priority: 80
      }));
      manager.storeVersion(createMockRule('RULE001', '2.0.0', {
        conditions: [
          { field: 'amount', operator: 'gt', value: 200 }
        ]
      }));
    });

    it('应正确对比两版本差异', () => {
      const diff = manager.diff('RULE001', '1.0.0', '1.0.1');

      expect(diff).not.toBeNull();
      expect(diff!.from_version).toBe('1.0.0');
      expect(diff!.to_version).toBe('1.0.1');
      expect(diff!.differences.length).toBeGreaterThan(0);

      // 找到 description 和 priority 的变更
      const descDiff = diff!.differences.find(d => d.field === 'description');
      expect(descDiff).toBeDefined();
      expect(descDiff!.from_value).toBe('测试规则 RULE001 v1.0.0');
      expect(descDiff!.to_value).toBe('更新后的描述');

      const priorityDiff = diff!.differences.find(d => d.field === 'priority');
      expect(priorityDiff).toBeDefined();
      expect(priorityDiff!.from_value).toBe(50);
      expect(priorityDiff!.to_value).toBe(80);
    });

    it('conditions 变更应被检测', () => {
      const diff = manager.diff('RULE001', '1.0.0', '2.0.0');

      expect(diff).not.toBeNull();
      const condDiff = diff!.differences.find(d => d.field === 'conditions');
      expect(condDiff).toBeDefined();
    });

    it('不存在的版本对比应返回 null', () => {
      expect(manager.diff('RULE001', '99.0.0', '1.0.0')).toBeNull();
      expect(manager.diff('RULE001', '1.0.0', '99.0.0')).toBeNull();
    });
  });

  describe('getAllRuleIds', () => {
    it('应返回所有有版本的规则 ID', () => {
      manager.storeVersion(createMockRule('RULE001', '1.0.0'));
      manager.storeVersion(createMockRule('RULE002', '1.0.0'));
      manager.storeVersion(createMockRule('RULE003', '1.0.0'));

      const ids = manager.getAllRuleIds();

      expect(ids).toHaveLength(3);
      expect(ids).toContain('RULE001');
      expect(ids).toContain('RULE002');
      expect(ids).toContain('RULE003');
    });

    it('空管理器应返回空数组', () => {
      expect(manager.getAllRuleIds()).toHaveLength(0);
    });
  });

  describe('getTotalHistoryCount', () => {
    it('应返回所有历史条目总数', () => {
      manager.storeVersion(createMockRule('RULE001', '1.0.0'));
      manager.storeVersion(createMockRule('RULE001', '1.0.1'));
      manager.storeVersion(createMockRule('RULE002', '1.0.0'));

      expect(manager.getTotalHistoryCount()).toBe(3);
    });
  });

  describe('clear', () => {
    it('应清空所有历史记录', () => {
      manager.storeVersion(createMockRule('RULE001', '1.0.0'));
      manager.storeVersion(createMockRule('RULE002', '1.0.0'));

      expect(manager.getTotalHistoryCount()).toBe(2);

      manager.clear();

      expect(manager.getTotalHistoryCount()).toBe(0);
      expect(manager.getAllRuleIds()).toHaveLength(0);
    });
  });

  describe('loadFromFile / saveToFile', () => {
    it('应正确保存和加载历史记录', async () => {
      manager.storeVersion(createMockRule('RULE001', '1.0.0'));
      manager.storeVersion(createMockRule('RULE001', '1.0.1'));
      manager.storeVersion(createMockRule('RULE002', '1.0.0'));

      const tempFile = '/tmp/test-version-history.json';
      await manager.saveToFile(tempFile);

      // 创建新管理器并加载
      const newManager = createVersionHistoryManager();
      await newManager.loadFromFile(tempFile);

      expect(newManager.getAllRuleIds()).toHaveLength(2);
      expect(newManager.getTotalHistoryCount()).toBe(3);

      const rule001Versions = newManager.getVersions('RULE001');
      expect(rule001Versions.versions).toHaveLength(2);
    });
  });

  describe('getVersionManager', () => {
    it('应返回内部版本管理器', () => {
      const rule = createMockRule('RULE001', '1.0.0');
      manager.storeVersion(rule);

      const vm = manager.getVersionManager();
      expect(vm.getVersions('RULE001')).toContain('1.0.0');
      expect(vm.getLatestVersion('RULE001')).toBe('1.0.0');
    });
  });
});

describe('createVersionHistoryManager', () => {
  it('应创建版本历史管理器实例', () => {
    const manager = createVersionHistoryManager();
    expect(manager).toBeInstanceOf(RuleVersionHistoryManager);
  });

  it('应支持传入存储路径', () => {
    const manager = createVersionHistoryManager('/custom/path.json');
    expect(manager).toBeInstanceOf(RuleVersionHistoryManager);
  });
});