/**
 * 医疗规则解析器单元测试
 */

import {
  parseRule,
  parseRuleFromObject,
  parseRulePackage,
  loadRulePackageFromFile,
  VersionManager,
  RuleIntegrityValidator,
  validateRulePackageIntegrity,
  RulePackage
} from './parser';

// 测试数据辅助函数
function createValidRule(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    rule_id: 'TEST_RULE_001',
    version: '1.0.0',
    category: 'medical_insurance',
    effective_date: '2024-01-01',
    description: '测试规则',
    conditions: [
      {
        field: 'patient_type',
        operator: 'eq',
        value: 'insured'
      }
    ],
    condition_logic: 'AND',
    actions: [
      {
        type: 'accept',
        reason_code: 'A001',
        message: '测试通过'
      }
    ],
    ...overrides
  };
}

function createValidRulePackage(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    package_id: 'PKG_TEST_001',
    version: '1.0.0',
    created_at: '2024-01-01T00:00:00Z',
    created_by: 'test_user',
    rules: [createValidRule()],
    ...overrides
  };
}

describe('parseRule', () => {
  test('应正确解析有效规则 JSON 字符串', () => {
    const ruleJson = JSON.stringify(createValidRule());
    const result = parseRule(ruleJson);

    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();
    expect(result.data?.rule_id).toBe('TEST_RULE_001');
    expect(result.data?.version).toBe('1.0.0');
    expect(result.errors).toHaveLength(0);
  });

  test('应正确解析包含所有可选字段的规则', () => {
    const rule = createValidRule({
      name: '完整规则测试',
      description: '包含所有可选字段的测试规则',
      expiration_date: '2025-12-31',
      priority: 75,
      mutually_exclusive: true,
      tags: ['tag1', 'tag2'],
      audit: {
        require_manual_review: true,
        reviewer_role: 'senior_auditor'
      }
    });

    const result = parseRule(JSON.stringify(rule));

    expect(result.success).toBe(true);
    expect(result.data?.name).toBe('完整规则测试');
    expect(result.data?.priority).toBe(75);
    expect(result.data?.mutually_exclusive).toBe(true);
    expect(result.data?.audit?.reviewer_role).toBe('senior_auditor');
  });

  test('应拒绝无效 JSON 字符串', () => {
    const result = parseRule('invalid json {');

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain('JSON 解析失败');
  });

  test('应拒绝空字符串', () => {
    const result = parseRule('');

    expect(result.success).toBe(false);
    expect(result.errors).toContain('输入必须是非空字符串');
  });

  test('应拒绝缺少必填字段的规则', () => {
    const invalidRule = {
      rule_id: 'TEST_RULE_001',
      // 缺少 version, category, effective_date, conditions, actions
    };

    const result = parseRule(JSON.stringify(invalidRule));

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  test('应拒绝无效 category 枚举值', () => {
    const rule = createValidRule({ category: 'invalid_category' });
    const result = parseRule(JSON.stringify(rule));

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('category'))).toBe(true);
  });

  test('应拒绝无效 rule_id 格式', () => {
    const rule = createValidRule({ rule_id: 'invalid-rule-id' }); // 小写不允许
    const result = parseRule(JSON.stringify(rule));

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('rule_id'))).toBe(true);
  });

  test('应拒绝无效 version 格式', () => {
    const rule = createValidRule({ version: '1.0' }); // 非语义版本
    const result = parseRule(JSON.stringify(rule));

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('version'))).toBe(true);
  });

  test('应拒绝空 conditions 数组', () => {
    const rule = createValidRule({ conditions: [] });
    const result = parseRule(JSON.stringify(rule));

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('conditions'))).toBe(true);
  });

  test('应拒绝无效 operator', () => {
    const rule = createValidRule({
      conditions: [{ field: 'test', operator: 'invalid_op', value: 'test' }]
    });
    const result = parseRule(JSON.stringify(rule));

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('operator'))).toBe(true);
  });

  test('应拒绝无效 action type', () => {
    const rule = createValidRule({
      actions: [{ type: 'invalid_action', reason_code: 'R001', message: 'test' }]
    });
    const result = parseRule(JSON.stringify(rule));

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('type'))).toBe(true);
  });

  test('应拒绝超出范围的 priority', () => {
    const rule = createValidRule({ priority: 150 }); // 最大100
    const result = parseRule(JSON.stringify(rule));

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('priority'))).toBe(true);
  });

  test('应正确处理 in 操作符与数组值', () => {
    const rule = createValidRule({
      conditions: [{ field: 'department', operator: 'in', value: ['内科', '外科'] }]
    });
    const result = parseRule(JSON.stringify(rule));

    expect(result.success).toBe(true);
    expect(result.data?.conditions[0].value).toEqual(['内科', '外科']);
  });

  test('应正确处理 regex 操作符', () => {
    const rule = createValidRule({
      conditions: [{ field: 'diagnosis', operator: 'regex', value: '^C[0-9]{2}' }]
    });
    const result = parseRule(JSON.stringify(rule));

    expect(result.success).toBe(true);
    expect(result.data?.conditions[0].operator).toBe('regex');
  });
});

describe('parseRuleFromObject', () => {
  test('应正确解析有效对象', () => {
    const rule = createValidRule();
    const result = parseRuleFromObject(rule);

    expect(result.success).toBe(true);
    expect(result.data?.rule_id).toBe('TEST_RULE_001');
  });

  test('应拒绝非对象输入', () => {
    const result = parseRuleFromObject('string' as any);
    expect(result.success).toBe(false);
    expect(result.errors).toContain('输入必须是对象');
  });

  test('应拒绝 null', () => {
    const result = parseRuleFromObject(null);
    expect(result.success).toBe(false);
  });
});

describe('parseRulePackage', () => {
  test('应正确解析有效规则包', () => {
    const pkg = createValidRulePackage();
    const result = parseRulePackage(JSON.stringify(pkg));

    expect(result.success).toBe(true);
    expect(result.data?.package_id).toBe('PKG_TEST_001');
    expect(result.data?.rules).toHaveLength(1);
    expect(result.data?.rules[0].rule_id).toBe('TEST_RULE_001');
  });

  test('应拒绝缺少必填字段的规则包', () => {
    const pkg = {
      package_id: 'PKG_TEST_001',
      // 缺少其他必填字段
    };

    const result = parseRulePackage(JSON.stringify(pkg));

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  test('应拒绝空 rules 数组', () => {
    const pkg = createValidRulePackage({ rules: [] });
    const result = parseRulePackage(JSON.stringify(pkg));

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('rules'))).toBe(true);
  });

  test('应拒绝包含无效规则条目的规则包', () => {
    const pkg = createValidRulePackage({
      rules: [
        createValidRule({ rule_id: 'VALID_RULE' }),
        { rule_id: 'INVALID' } // 缺少必填字段
      ]
    });

    const result = parseRulePackage(JSON.stringify(pkg));

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('rules[1]'))).toBe(true);
  });

  test('应警告重复的 rule_id', () => {
    const pkg = createValidRulePackage({
      rules: [
        createValidRule({ rule_id: 'DUPLICATE_RULE' }),
        createValidRule({ rule_id: 'DUPLICATE_RULE', version: '1.0.1' })
      ]
    });

    const result = parseRulePackage(JSON.stringify(pkg));

    expect(result.success).toBe(true);
    expect(result.warnings.some(w => w.includes('重复'))).toBe(true);
  });
});

describe('VersionManager', () => {
  let vm: VersionManager;

  beforeEach(() => {
    vm = new VersionManager();
  });

  test('应正确添加单条规则', () => {
    const rule = createValidRule() as any;
    vm.addRule(rule);

    expect(vm.getAllRuleIds()).toContain('TEST_RULE_001');
    expect(vm.getVersions('TEST_RULE_001')).toEqual(['1.0.0']);
  });

  test('应正确添加多条规则', () => {
    const rules = [
      createValidRule({ rule_id: 'RULE_1', version: '1.0.0' }) as any,
      createValidRule({ rule_id: 'RULE_2', version: '1.0.0' }) as any
    ];
    vm.addRules(rules);

    expect(vm.getAllRuleIds()).toHaveLength(2);
  });

  test('应支持同一 rule_id 多版本并存', () => {
    const rule1 = createValidRule({ version: '1.0.0' }) as any;
    const rule2 = createValidRule({ version: '1.0.1' }) as any;
    const rule3 = createValidRule({ version: '2.0.0' }) as any;

    vm.addRules([rule1, rule2, rule3]);

    expect(vm.getVersions('TEST_RULE_001')).toHaveLength(3);
  });

  test('应返回所有版本', () => {
    const rules = [
      createValidRule({ version: '1.0.0' }) as any,
      createValidRule({ version: '1.0.1' }) as any,
      createValidRule({ version: '2.0.0' }) as any
    ];
    vm.addRules(rules);

    const versions = vm.getVersions('TEST_RULE_001');
    expect(versions).toEqual(['1.0.0', '1.0.1', '2.0.0']);
  });

  test('应获取最新版本', () => {
    const rules = [
      createValidRule({ version: '1.0.0' }) as any,
      createValidRule({ version: '1.0.1' }) as any,
      createValidRule({ version: '2.0.0' }) as any
    ];
    vm.addRules(rules);

    expect(vm.getLatestVersion('TEST_RULE_001')).toBe('2.0.0');
    expect(vm.getLatestRule('TEST_RULE_001')?.version).toBe('2.0.0');
  });

  test('应获取指定版本规则', () => {
    const rule1 = createValidRule({ version: '1.0.0' }) as any;
    const rule2 = createValidRule({ version: '1.0.1' }) as any;
    vm.addRules([rule1, rule2]);

    const specificRule = vm.getRule('TEST_RULE_001', '1.0.0');
    expect(specificRule?.version).toBe('1.0.0');
  });

  test('应返回所有最新版本规则', () => {
    const rules = [
      createValidRule({ rule_id: 'RULE_A', version: '1.0.0' }) as any,
      createValidRule({ rule_id: 'RULE_A', version: '2.0.0' }) as any,
      createValidRule({ rule_id: 'RULE_B', version: '1.0.0' }) as any
    ];
    vm.addRules(rules);

    const latestRules = vm.getAllLatestRules();
    expect(latestRules).toHaveLength(2);
    expect(latestRules.find(r => r.rule_id === 'RULE_A')?.version).toBe('2.0.0');
  });

  test('应正确清空版本管理器', () => {
    vm.addRule(createValidRule() as any);
    vm.clear();

    expect(vm.getAllRuleIds()).toHaveLength(0);
  });

  test('应获取所有版本化规则信息', () => {
    const rules = [
      createValidRule({ version: '1.0.0' }) as any,
      createValidRule({ version: '1.0.1' }) as any
    ];
    vm.addRules(rules);

    const versionedRules = vm.getAllVersionedRules();

    expect(versionedRules).toHaveLength(1);
    expect(versionedRules[0].versions).toHaveLength(2);
    expect(versionedRules[0].versions[0].version).toBe('1.0.0');
    expect(versionedRules[0].versions[1].version).toBe('1.0.1');
    expect(versionedRules[0].latestVersion).toBe('1.0.1');
  });
});

describe('RuleIntegrityValidator', () => {
  let validator: RuleIntegrityValidator;

  beforeEach(() => {
    validator = new RuleIntegrityValidator();
  });

  test('应验证有效规则通过', () => {
    const rule = createValidRule() as any;
    const result = validator.validate(rule);

    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test('应检测 in 操作符与数组值不匹配', () => {
    const rule = createValidRule({
      conditions: [{ field: 'dept', operator: 'in', value: 'not_array' }]
    }) as any;

    const result = validator.validate(rule);

    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('in'))).toBe(true);
  });

  test('应检测数字操作符与数字值不匹配', () => {
    const rule = createValidRule({
      conditions: [{ field: 'age', operator: 'gt', value: 'not_number' }]
    }) as any;

    const result = validator.validate(rule);

    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('gt'))).toBe(true);
  });

  test('应检测无效正则表达式', () => {
    const rule = createValidRule({
      conditions: [{ field: 'code', operator: 'regex', value: '[invalid(regex' }]
    }) as any;

    const result = validator.validate(rule);

    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('正则表达式'))).toBe(true);
  });

  test('应警告未指定 reviewer_role 的手动审查', () => {
    const rule = createValidRule({
      audit: { require_manual_review: true }
    }) as any;

    const result = validator.validate(rule);

    expect(result.warnings.some(w => w.includes('reviewer_role'))).toBe(true);
  });

  test('应检测 expiration_date 早于 effective_date', () => {
    const rule = createValidRule({
      effective_date: '2024-12-31',
      expiration_date: '2024-01-01'
    }) as any;

    const result = validator.validate(rule);

    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('expiration_date'))).toBe(true);
  });

  test('应检测无效日期格式', () => {
    const rule = createValidRule({
      effective_date: 'invalid-date'
    }) as any;

    const result = validator.validate(rule);

    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('effective_date'))).toBe(true);
  });
});

describe('validateRulePackageIntegrity', () => {
  test('应验证有效规则包通过', () => {
    const pkg: RulePackage = {
      package_id: 'PKG_TEST_001',
      version: '1.0.0',
      created_at: '2024-01-01T00:00:00Z',
      created_by: 'test_user',
      rules: [createValidRule() as any]
    };
    const result = validateRulePackageIntegrity(pkg);

    expect(result.valid).toBe(true);
  });

  test('应检测规则包中无效规则', () => {
    const pkg: RulePackage = {
      package_id: 'PKG_TEST_001',
      version: '1.0.0',
      created_at: '2024-01-01T00:00:00Z',
      rules: [
        createValidRule({ version: '1.0.0' }) as any,
        createValidRule({ version: 'not_semver' }) as any
      ]
    };

    const result = validateRulePackageIntegrity(pkg);

    expect(result.valid).toBe(false);
  });

  test('应警告多版本规则', () => {
    const pkg: RulePackage = {
      package_id: 'PKG_TEST_001',
      version: '1.0.0',
      created_at: '2024-01-01T00:00:00Z',
      rules: [
        createValidRule({ version: '1.0.0' }) as any,
        createValidRule({ version: '1.0.1' }) as any
      ]
    };

    const result = validateRulePackageIntegrity(pkg);

    expect(result.warnings.some(w => w.includes('版本'))).toBe(true);
  });
});

// Mock fs/promises for loadRulePackageFromFile test
jest.mock('fs/promises', () => ({
  readFile: jest.fn()
}));

import * as fsPromises from 'fs/promises';

describe('loadRulePackageFromFile', () => {
  test('应从文件加载并解析规则包', async () => {
    const pkg = createValidRulePackage();
    (fsPromises.readFile as jest.Mock).mockResolvedValue(JSON.stringify(pkg));

    const result = await loadRulePackageFromFile('/path/to/package.json');

    expect(result.success).toBe(true);
    expect(result.data?.package_id).toBe('PKG_TEST_001');
  });

  test('应处理文件不存在错误', async () => {
    const error = new Error('File not found');
    (error as any).code = 'ENOENT';
    (fsPromises.readFile as jest.Mock).mockRejectedValue(error);

    const result = await loadRulePackageFromFile('/nonexistent/package.json');

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('不存在'))).toBe(true);
  });

  test('应处理读取错误', async () => {
    (fsPromises.readFile as jest.Mock).mockRejectedValue(new Error('Permission denied'));

    const result = await loadRulePackageFromFile('/protected/package.json');

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('读取文件失败'))).toBe(true);
  });
});
