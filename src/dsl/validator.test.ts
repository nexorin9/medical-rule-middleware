/**
 * 规则语法检查器测试
 */

import { RuleValidator, validateRule, validateRuleSet, validateRulePackage } from './validator';

// 测试数据辅助函数
function createMockRule(overrides: Partial<{
  rule_id: string;
  version: string;
  category: string;
  effective_date: string;
  expiration_date: string;
  conditions: any[];
  actions: any[];
  priority: number;
  mutually_exclusive: boolean;
  audit: any;
  condition_logic: string;
}> = {}): any {
  const defaultRule = {
    rule_id: 'TEST_RULE_001',
    version: '1.0.0',
    category: 'medical_insurance',
    effective_date: '2024-01-01',
    expiration_date: '2024-12-31',
    conditions: [
      {
        field: 'patient_type',
        operator: 'eq',
        value: 'inpatient'
      }
    ],
    actions: [
      {
        type: 'accept',
        reason_code: 'PASS',
        message: 'Test passed'
      }
    ],
    priority: 50,
    mutually_exclusive: false
  };

  return { ...defaultRule, ...overrides };
}

describe('RuleValidator', () => {
  describe('validate()', () => {
    it('should validate a correct rule', () => {
      const rule = createMockRule();
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject rule with empty rule_id', () => {
      const rule = createMockRule({ rule_id: '' });
      const result = new RuleValidator().validate(rule);
      // Empty string passes basic schema, but rule_id check for format will catch it
      // since empty string doesn't match the pattern ^[A-Z0-9_-]+$
      expect(result.valid).toBe(false);
      expect(result.errors.some((e: string) => e.includes('rule_id'))).toBe(true);
    });

    it('should reject invalid rule_id format', () => {
      const rule = createMockRule({ rule_id: 'invalid-id' });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e: string) => e.includes('rule_id'))).toBe(true);
    });

    it('should reject invalid version format', () => {
      const rule = createMockRule({ version: '1.0' });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e: string) => e.includes('version'))).toBe(true);
    });

    it('should reject invalid category', () => {
      const rule = createMockRule({ category: 'invalid_category' });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e: string) => e.includes('category'))).toBe(true);
    });

    it('should reject expiration_date before effective_date', () => {
      const rule = createMockRule({
        effective_date: '2024-12-31',
        expiration_date: '2024-01-01'
      });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e: string) => e.includes('expiration_date'))).toBe(true);
    });

    it('should validate condition operator types', () => {
      const validOperators = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'not_in', 'regex', 'contains'];
      validOperators.forEach((op: string) => {
        const rule = createMockRule({
          conditions: [{ field: 'test', operator: op, value: op === 'in' ? ['a', 'b'] : 'test' }]
        });
        const result = new RuleValidator().validate(rule);
        expect(result.errors.filter((e: string) => e.includes('operator'))).toHaveLength(0);
      });
    });

    it('should reject invalid condition operator', () => {
      const rule = createMockRule({
        conditions: [{ field: 'test', operator: 'invalid_op', value: 'test' }]
      });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e: string) => e.includes('operator'))).toBe(true);
    });

    it('should validate in/not_in operators require array values', () => {
      const rule = createMockRule({
        conditions: [{ field: 'test', operator: 'in', value: 'not-an-array' }]
      });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e: string) => e.includes('数组类型'))).toBe(true);
    });

    it('should validate numeric operators require numeric values', () => {
      const rule = createMockRule({
        conditions: [{ field: 'test', operator: 'gt', value: 'not-a-number' }]
      });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e: string) => e.includes('数字类型'))).toBe(true);
    });

    it('should validate regex operator with invalid regex', () => {
      const rule = createMockRule({
        conditions: [{ field: 'test', operator: 'regex', value: '[invalid(regex' }]
      });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e: string) => e.includes('正则表达式'))).toBe(true);
    });

    it('should validate action types', () => {
      const validTypes = ['accept', 'reject', 'review'];
      validTypes.forEach((type: string) => {
        const rule = createMockRule({
          actions: [{ type, reason_code: 'TEST', message: 'Test' }]
        });
        const result = new RuleValidator().validate(rule);
        expect(result.errors.filter((e: string) => e.includes('type'))).toHaveLength(0);
      });
    });

    it('should reject invalid action type', () => {
      const rule = createMockRule({
        actions: [{ type: 'invalid_type', reason_code: 'TEST', message: 'Test' }]
      });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e: string) => e.includes('type'))).toBe(true);
    });

    it('should warn about duplicate reason_code', () => {
      const rule = createMockRule({
        actions: [
          { type: 'accept', reason_code: 'DUP', message: 'First' },
          { type: 'reject', reason_code: 'DUP', message: 'Duplicate' }
        ]
      });
      const result = new RuleValidator().validate(rule);
      expect(result.warnings.some((e: string) => e.includes('重复'))).toBe(true);
    });

    it('should validate priority range', () => {
      const rule = createMockRule({ priority: 150 });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e: string) => e.includes('priority'))).toBe(true);
    });

    it('should accept valid priority range', () => {
      const rule = createMockRule({ priority: 75 });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(true);
    });

    it('should warn about audit require_manual_review without reviewer_role', () => {
      const rule = createMockRule({
        audit: { require_manual_review: true }
      });
      const result = new RuleValidator().validate(rule);
      expect(result.warnings.some((e: string) => e.includes('reviewer_role'))).toBe(true);
    });

    it('should validate condition_logic', () => {
      const rule = createMockRule({ condition_logic: 'AND' });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(true);

      const ruleOr = createMockRule({ condition_logic: 'OR' });
      const resultOr = new RuleValidator().validate(ruleOr);
      expect(resultOr.valid).toBe(true);
    });

    it('should reject invalid condition_logic', () => {
      const rule = createMockRule({ condition_logic: 'XOR' });
      const result = new RuleValidator().validate(rule);
      expect(result.valid).toBe(false);
    });
  });

  describe('validateRules() - conflict detection', () => {
    it('should detect mutually exclusive rules conflict', () => {
      const rules = [
        createMockRule({
          rule_id: 'RULE_A',
          conditions: [{ field: 'amount', operator: 'gt', value: 1000 }],
          mutually_exclusive: true
        }),
        createMockRule({
          rule_id: 'RULE_B',
          conditions: [{ field: 'amount', operator: 'gt', value: 1000 }],
          mutually_exclusive: true
        })
      ];
      const result = new RuleValidator().validateRules(rules);
      expect(result.errors.some((e: string) => e.includes('互斥规则'))).toBe(true);
    });

    it('should warn about large priority gap', () => {
      const rules = [
        createMockRule({ rule_id: 'RULE_A', priority: 100, conditions: [{ field: 'x', operator: 'eq', value: 1 }] }),
        createMockRule({ rule_id: 'RULE_B', priority: 0, conditions: [{ field: 'x', operator: 'eq', value: 1 }] })
      ];
      const result = new RuleValidator().validateRules(rules);
      expect(result.warnings.some((e: string) => e.includes('优先级差距'))).toBe(true);
    });

    it('should not report conflict for non-mutex rules', () => {
      const rules = [
        createMockRule({ rule_id: 'RULE_A', mutually_exclusive: false }),
        createMockRule({ rule_id: 'RULE_B', mutually_exclusive: false })
      ];
      const result = new RuleValidator().validateRules(rules);
      expect(result.errors.some((e: string) => e.includes('互斥规则'))).toBe(false);
    });
  });

  describe('validateRules() - circular dependency detection', () => {
    // Note: Circular dependency detection has limitations with simultaneous rules
    // because it only checks references to already-processed rules
    it('should handle rules with no circular dependencies', () => {
      const rules = [
        createMockRule({
          rule_id: 'RULE_A',
          conditions: [{ field: 'x', operator: 'eq', value: 'some_value' }]
        }),
        createMockRule({
          rule_id: 'RULE_B',
          conditions: [{ field: 'y', operator: 'eq', value: 'other_value' }]
        })
      ];
      const result = new RuleValidator().validateRules(rules);
      // No circular dependencies should be detected
      const circularErrors = result.errors.filter((e: string) => e.includes('循环依赖'));
      expect(circularErrors).toHaveLength(0);
    });
  });
});

describe('validateRule convenience function', () => {
  it('should return validation result for rule', () => {
    const rule = createMockRule();
    const result = validateRule(rule);
    expect(result.valid).toBe(true);
  });
});

describe('validateRulePackage', () => {
  it('should validate a correct rule package', () => {
    const pkg = {
      package_id: 'PKG_001',
      version: '1.0.0',
      created_at: '2024-01-01T00:00:00Z',
      rules: [createMockRule()]
    };
    const result = validateRulePackage(pkg);
    expect(result.valid).toBe(true);
  });

  it('should reject invalid package_id', () => {
    const pkg = {
      package_id: 'invalid-id',
      version: '1.0.0',
      created_at: '2024-01-01T00:00:00Z',
      rules: [createMockRule()]
    };
    const result = validateRulePackage(pkg);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e: string) => e.includes('package_id'))).toBe(true);
  });

  it('should reject empty rules array', () => {
    const pkg = {
      package_id: 'PKG_001',
      version: '1.0.0',
      created_at: '2024-01-01T00:00:00Z',
      rules: []
    };
    const result = validateRulePackage(pkg);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e: string) => e.includes('rules'))).toBe(true);
  });
});