/**
 * 规则 DSL Schema 单元测试
 */

import {
  Rule,
  Condition,
  Action,
  validateRuleSchema,
  ruleSchema,
  evaluationContextSchema
} from './schema';

describe('Rule Schema Validation', () => {
  describe('validateRuleSchema', () => {
    it('should accept a valid rule object', () => {
      const validRule: Rule = {
        rule_id: 'DRUG_INTERACTION_001',
        version: '1.0.0',
        category: 'drug',
        effective_date: '2026-01-01',
        name: '药品相互作用禁忌',
        description: '检测药品相互作用',
        conditions: [
          { field: 'drug_code', operator: 'in', value: ['A01', 'A02', 'A03'] }
        ],
        condition_logic: 'OR',
        actions: [
          { type: 'reject', reason_code: 'DRUG_INTERACT', message: '存在相互作用的药品' }
        ],
        priority: 80
      };

      const result = validateRuleSchema(validRule);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject rule without required fields', () => {
      const invalidRule = {
        rule_id: 'TEST_001',
        version: '1.0.0'
        // missing category, effective_date, conditions, actions
      };

      const result = validateRuleSchema(invalidRule);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(e => e.includes('category'))).toBe(true);
      expect(result.errors.some(e => e.includes('effective_date'))).toBe(true);
      expect(result.errors.some(e => e.includes('conditions'))).toBe(true);
      expect(result.errors.some(e => e.includes('actions'))).toBe(true);
    });

    it('should reject rule with invalid rule_id format', () => {
      const invalidRule = {
        rule_id: 'invalid_rule_id_with_lowercase', // lowercase not allowed
        version: '1.0.0',
        category: 'drug',
        effective_date: '2026-01-01',
        conditions: [{ field: 'code', operator: 'eq', value: 'test' }],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
      };

      const result = validateRuleSchema(invalidRule);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('rule_id'))).toBe(true);
    });

    it('should reject rule with invalid version format', () => {
      const invalidRule = {
        rule_id: 'TEST_001',
        version: '1.0', // should be 1.0.0
        category: 'drug',
        effective_date: '2026-01-01',
        conditions: [{ field: 'code', operator: 'eq', value: 'test' }],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
      };

      const result = validateRuleSchema(invalidRule);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('version'))).toBe(true);
    });

    it('should reject rule with invalid category', () => {
      const invalidRule = {
        rule_id: 'TEST_001',
        version: '1.0.0',
        category: 'invalid_category',
        effective_date: '2026-01-01',
        conditions: [{ field: 'code', operator: 'eq', value: 'test' }],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
      };

      const result = validateRuleSchema(invalidRule);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('category'))).toBe(true);
    });

    it('should reject rule with empty conditions', () => {
      const invalidRule = {
        rule_id: 'TEST_001',
        version: '1.0.0',
        category: 'drug',
        effective_date: '2026-01-01',
        conditions: [], // empty
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
      };

      const result = validateRuleSchema(invalidRule);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('conditions'))).toBe(true);
    });

    it('should reject rule with invalid condition operator', () => {
      const invalidRule = {
        rule_id: 'TEST_001',
        version: '1.0.0',
        category: 'drug',
        effective_date: '2026-01-01',
        conditions: [{ field: 'code', operator: 'invalid_op', value: 'test' }],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
      };

      const result = validateRuleSchema(invalidRule);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('operator'))).toBe(true);
    });

    it('should reject rule with empty actions', () => {
      const invalidRule = {
        rule_id: 'TEST_001',
        version: '1.0.0',
        category: 'drug',
        effective_date: '2026-01-01',
        conditions: [{ field: 'code', operator: 'eq', value: 'test' }],
        actions: [] // empty
      };

      const result = validateRuleSchema(invalidRule);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('actions'))).toBe(true);
    });

    it('should reject rule with invalid action type', () => {
      const invalidRule = {
        rule_id: 'TEST_001',
        version: '1.0.0',
        category: 'drug',
        effective_date: '2026-01-01',
        conditions: [{ field: 'code', operator: 'eq', value: 'test' }],
        actions: [{ type: 'invalid_type', reason_code: 'OK', message: 'ok' }]
      };

      const result = validateRuleSchema(invalidRule);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('type'))).toBe(true);
    });

    it('should reject rule with priority out of range', () => {
      const invalidRule = {
        rule_id: 'TEST_001',
        version: '1.0.0',
        category: 'drug',
        effective_date: '2026-01-01',
        conditions: [{ field: 'code', operator: 'eq', value: 'test' }],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }],
        priority: 150 // out of range (0-100)
      };

      const result = validateRuleSchema(invalidRule);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('priority'))).toBe(true);
    });

    it('should accept rule with multiple conditions', () => {
      const validRule: Rule = {
        rule_id: 'DRUG_DOSAGE_001',
        version: '1.0.0',
        category: 'drug',
        effective_date: '2026-01-01',
        name: '药品剂量限制',
        conditions: [
          { field: 'age', operator: 'lt', value: 18 },
          { field: 'weight', operator: 'lt', value: 50 },
          { field: 'drug_code', operator: 'in', value: ['C01', 'C02'] }
        ],
        condition_logic: 'AND',
        actions: [
          { type: 'review', reason_code: 'PEDIA_DOSAGE', message: '儿童用药需审核' }
        ],
        priority: 90
      };

      const result = validateRuleSchema(validRule);
      expect(result.valid).toBe(true);
    });

    it('should accept rule with all optional fields', () => {
      const validRule: Rule = {
        rule_id: 'DRG_GROUPING_001',
        version: '1.2.0',
        category: 'drg',
        effective_date: '2026-01-01',
        expiration_date: '2026-12-31',
        name: 'DRG分组辅助规则',
        description: '辅助DRG分组决策',
        conditions: [
          { field: 'diagnosis_code', operator: 'regex', value: '^[A-Z]\\d{2}' }
        ],
        actions: [
          { type: 'review', reason_code: 'DRG_REVIEW', message: '需人工审核分组' }
        ],
        audit: {
          require_manual_review: true,
          reviewer_role: 'medical_record_review'
        },
        priority: 60,
        mutually_exclusive: false,
        tags: ['drg', 'grouping', 'auxiliary']
      };

      const result = validateRuleSchema(validRule);
      expect(result.valid).toBe(true);
    });

    it('should reject null input', () => {
      const result = validateRuleSchema(null);
      expect(result.valid).toBe(false);
    });

    it('should reject non-object input', () => {
      const result = validateRuleSchema('string input');
      expect(result.valid).toBe(false);
    });
  });

  describe('Condition operators', () => {
    it('should support eq operator', () => {
      const rule: Rule = {
        rule_id: 'TEST_EQ',
        version: '1.0.0',
        category: 'audit',
        effective_date: '2026-01-01',
        conditions: [{ field: 'status', operator: 'eq', value: 'active' }],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
      };
      expect(validateRuleSchema(rule).valid).toBe(true);
    });

    it('should support neq operator', () => {
      const rule: Rule = {
        rule_id: 'TEST_NEQ',
        version: '1.0.0',
        category: 'audit',
        effective_date: '2026-01-01',
        conditions: [{ field: 'status', operator: 'neq', value: 'deleted' }],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
      };
      expect(validateRuleSchema(rule).valid).toBe(true);
    });

    it('should support gt/gte/lt/lte operators', () => {
      const rule: Rule = {
        rule_id: 'TEST_CMP',
        version: '1.0.0',
        category: 'audit',
        effective_date: '2026-01-01',
        conditions: [
          { field: 'age', operator: 'gt', value: 65 },
          { field: 'score', operator: 'gte', value: 60 },
          { field: 'balance', operator: 'lt', value: 0 },
          { field: 'limit', operator: 'lte', value: 100 }
        ],
        condition_logic: 'AND',
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
      };
      expect(validateRuleSchema(rule).valid).toBe(true);
    });

    it('should support in/not_in operators with array values', () => {
      const rule: Rule = {
        rule_id: 'TEST_IN',
        version: '1.0.0',
        category: 'medical_insurance',
        effective_date: '2026-01-01',
        conditions: [
          { field: 'drug_code', operator: 'in', value: ['A01', 'A02', 'A03'] },
          { field: 'department', operator: 'not_in', value: ['EMERGENCY', 'ICU'] }
        ],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
      };
      expect(validateRuleSchema(rule).valid).toBe(true);
    });

    it('should support regex operator', () => {
      const rule: Rule = {
        rule_id: 'TEST_REGEX',
        version: '1.0.0',
        category: 'clinical',
        effective_date: '2026-01-01',
        conditions: [
          { field: 'icd_code', operator: 'regex', value: '^[A-Z]\\d{2}\\.\\d+$' }
        ],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
      };
      expect(validateRuleSchema(rule).valid).toBe(true);
    });

    it('should support contains operator', () => {
      const rule: Rule = {
        rule_id: 'TEST_CONTAINS',
        version: '1.0.0',
        category: 'clinical',
        effective_date: '2026-01-01',
        conditions: [
          { field: 'diagnosis', operator: 'contains', value: '糖尿病' }
        ],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
      };
      expect(validateRuleSchema(rule).valid).toBe(true);
    });
  });

  describe('Action types', () => {
    it('should support accept action', () => {
      const rule: Rule = {
        rule_id: 'TEST_ACCEPT',
        version: '1.0.0',
        category: 'audit',
        effective_date: '2026-01-01',
        conditions: [{ field: 'amount', operator: 'lt', value: 1000 }],
        actions: [{ type: 'accept', reason_code: 'AMOUNT_OK', message: '金额在范围内' }]
      };
      expect(validateRuleSchema(rule).valid).toBe(true);
    });

    it('should support reject action', () => {
      const rule: Rule = {
        rule_id: 'TEST_REJECT',
        version: '1.0.0',
        category: 'audit',
        effective_date: '2026-01-01',
        conditions: [{ field: 'amount', operator: 'gt', value: 100000 }],
        actions: [{ type: 'reject', reason_code: 'AMOUNT_EXCEED', message: '超额度' }]
      };
      expect(validateRuleSchema(rule).valid).toBe(true);
    });

    it('should support review action', () => {
      const rule: Rule = {
        rule_id: 'TEST_REVIEW',
        version: '1.0.0',
        category: 'audit',
        effective_date: '2026-01-01',
        conditions: [{ field: 'flag', operator: 'eq', value: true }],
        actions: [{ type: 'review', reason_code: 'MANUAL_REVIEW', message: '需人工复核' }]
      };
      expect(validateRuleSchema(rule).valid).toBe(true);
    });
  });

  describe('Rule categories', () => {
    const categories = ['medical_insurance', 'drug', 'audit', 'drg', 'clinical'];

    categories.forEach(category => {
      it(`should accept category: ${category}`, () => {
        const rule: Rule = {
          rule_id: `TEST_${category.toUpperCase()}`,
          version: '1.0.0',
          category: category as Rule['category'],
          effective_date: '2026-01-01',
          conditions: [{ field: 'test', operator: 'eq', value: 'test' }],
          actions: [{ type: 'accept', reason_code: 'OK', message: 'ok' }]
        };
        expect(validateRuleSchema(rule).valid).toBe(true);
      });
    });
  });
});