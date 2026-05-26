/**
 * 规则冲突检测器单元测试
 */

import {
  ConflictDetector,
  RulePriorityQueue,
  detectConflicts,
  createConflictDetector
} from './conflict-detector';
import { Rule } from '../dsl/schema';

describe('RulePriorityQueue', () => {
  let queue: RulePriorityQueue;

  beforeEach(() => {
    queue = new RulePriorityQueue();
  });

  describe('add and getSorted', () => {
    it('should return rules sorted by priority (highest first)', () => {
      queue.add(createRule('RULE_1', 30));
      queue.add(createRule('RULE_2', 70));
      queue.add(createRule('RULE_3', 50));

      const sorted = queue.getSorted();

      expect(sorted[0].rule.rule_id).toBe('RULE_2');
      expect(sorted[1].rule.rule_id).toBe('RULE_3');
      expect(sorted[2].rule.rule_id).toBe('RULE_1');
    });

    it('should sort by rule_id when priorities are equal', () => {
      queue.add(createRule('RULE_C', 50));
      queue.add(createRule('RULE_A', 50));
      queue.add(createRule('RULE_B', 50));

      const sorted = queue.getSorted();

      expect(sorted[0].rule.rule_id).toBe('RULE_A');
      expect(sorted[1].rule.rule_id).toBe('RULE_B');
      expect(sorted[2].rule.rule_id).toBe('RULE_C');
    });

    it('should use default priority of 50 when not specified', () => {
      queue.add(createRule('RULE_NO_PRIORITY'));
      queue.add(createRule('RULE_HIGH', 80));

      const sorted = queue.getSorted();

      expect(sorted[0].rule.rule_id).toBe('RULE_HIGH');
      expect(sorted[1].rule.rule_id).toBe('RULE_NO_PRIORITY');
    });
  });

  describe('addBatch', () => {
    it('should add multiple rules at once', () => {
      const rules = [
        createRule('RULE_1', 30),
        createRule('RULE_2', 70),
        createRule('RULE_3', 50)
      ];

      queue.addBatch(rules);

      expect(queue.size()).toBe(3);
    });
  });

  describe('clear', () => {
    it('should remove all rules', () => {
      queue.add(createRule('RULE_1'));
      queue.add(createRule('RULE_2'));
      queue.clear();
      expect(queue.size()).toBe(0);
    });
  });

  describe('getByPriority', () => {
    it('should return rules with specified priority', () => {
      queue.add(createRule('RULE_1', 50));
      queue.add(createRule('RULE_2', 50));
      queue.add(createRule('RULE_3', 70));

      const priority50 = queue.getByPriority(50);

      expect(priority50.length).toBe(2);
      expect(priority50.map(i => i.rule.rule_id)).toContain('RULE_1');
      expect(priority50.map(i => i.rule.rule_id)).toContain('RULE_2');
    });
  });

  describe('getMaxPriority / getMinPriority', () => {
    it('should return correct max and min priorities', () => {
      queue.add(createRule('RULE_1', 30));
      queue.add(createRule('RULE_2', 70));
      queue.add(createRule('RULE_3', 50));

      expect(queue.getMaxPriority()).toBe(70);
      expect(queue.getMinPriority()).toBe(30);
    });

    it('should return null for empty queue', () => {
      expect(queue.getMaxPriority()).toBeNull();
      expect(queue.getMinPriority()).toBeNull();
    });
  });

  describe('getPriorityGapPairs', () => {
    it('should return pairs with gap >= 50', () => {
      queue.add(createRule('RULE_HIGH', 90));
      queue.add(createRule('RULE_MID', 50));
      queue.add(createRule('RULE_LOW', 20));

      const gaps = queue.getPriorityGapPairs();

      // HIGH-MID gap = 40 < 50 threshold, not included
      // HIGH-LOW gap = 70 >= 50, included
      expect(gaps.length).toBe(1);
      expect(gaps[0].gap).toBe(70);
      expect(gaps[0].high.rule.rule_id).toBe('RULE_HIGH');
      expect(gaps[0].low.rule.rule_id).toBe('RULE_LOW');
    });

    it('should not return pairs with gap < 50', () => {
      queue.add(createRule('RULE_1', 60));
      queue.add(createRule('RULE_2', 50));
      queue.add(createRule('RULE_3', 40));

      const gaps = queue.getPriorityGapPairs();

      expect(gaps.length).toBe(0);
    });
  });
});

describe('ConflictDetector', () => {
  let detector: ConflictDetector;

  beforeEach(() => {
    detector = createConflictDetector();
  });

  describe('loadRules and basic detection', () => {
    it('should detect no conflicts for non-overlapping rules', () => {
      const rules: Rule[] = [
        createRule('RULE_1', 50, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'A' }]),
        createRule('RULE_2', 50, 'field_b', [{ field: 'field_b', operator: 'eq', value: 'B' }])
      ];

      detector.loadRules(rules);
      const report = detector.detect();

      expect(report.hasConflicts).toBe(false);
      expect(report.errors.length).toBe(0);
      expect(report.warnings.length).toBe(0);
    });

    it('should detect conflicts when no rules loaded', () => {
      detector.loadRules([]);
      const report = detector.detect();

      expect(report.hasConflicts).toBe(false);
      expect(report.summary.totalConflicts).toBe(0);
    });
  });

  describe('mutually exclusive detection', () => {
    it('should report error when multiple mutually exclusive rules trigger same field', () => {
      const rules: Rule[] = [
        createRule('RULE_1', 60, 'insurance_type', [{ field: 'insurance_type', operator: 'eq', value: 'TYPE_A' }], true),
        createRule('RULE_2', 50, 'insurance_type', [{ field: 'insurance_type', operator: 'eq', value: 'TYPE_B' }], true)
      ];

      detector.loadRules(rules);
      const report = detector.detect();

      expect(report.hasConflicts).toBe(true);
      expect(report.errors.length).toBe(2); // Both rules flagged
      expect(report.errors[0].conflictType).toBe('mutually_exclusive');
      expect(report.errors[0].severity).toBe('error');
      expect(report.suggestions.length).toBe(1);
      expect(report.suggestions[0].type).toBe('mutually_exclusive');
    });

    it('should not flag error when only one rule is mutually exclusive', () => {
      const rules: Rule[] = [
        createRule('RULE_1', 50, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'A' }], true),
        createRule('RULE_2', 50, 'field_b', [{ field: 'field_b', operator: 'eq', value: 'B' }], false)
      ];

      detector.loadRules(rules);
      const report = detector.detect();

      expect(report.hasConflicts).toBe(false);
    });

    it('should handle multiple mutually exclusive groups', () => {
      const rules: Rule[] = [
        createRule('RULE_A1', 50, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'X' }], true),
        createRule('RULE_A2', 50, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'Y' }], true),
        createRule('RULE_B1', 50, 'field_b', [{ field: 'field_b', operator: 'eq', value: 'P' }], true),
        createRule('RULE_B2', 50, 'field_b', [{ field: 'field_b', operator: 'eq', value: 'Q' }], true)
      ];

      detector.loadRules(rules);
      const report = detector.detect();

      expect(report.errors.length).toBe(4); // 4 rules in conflict
      expect(report.suggestions.length).toBe(2); // 2 groups
    });
  });

  describe('priority gap detection', () => {
    it('should warn when priority gap >= 50', () => {
      const rules: Rule[] = [
        createRule('RULE_HIGH', 90, 'amount', [{ field: 'amount', operator: 'gt', value: 1000 }]),
        createRule('RULE_LOW', 30, 'amount', [{ field: 'amount', operator: 'gt', value: 500 }])
      ];

      detector.loadRules(rules);
      const report = detector.detect();

      expect(report.warnings.length).toBe(2);
      expect(report.warnings[0].conflictType).toBe('priority_gap');
      expect(report.warnings[0].severity).toBe('warning');
      expect(report.suggestions.length).toBe(1);
      expect(report.suggestions[0].type).toBe('priority_gap');
    });

    it('should not warn when priority gap < 50', () => {
      const rules: Rule[] = [
        createRule('RULE_1', 60, 'amount', [{ field: 'amount', operator: 'gt', value: 1000 }]),
        createRule('RULE_2', 50, 'amount', [{ field: 'amount', operator: 'gt', value: 500 }])
      ];

      detector.loadRules(rules);
      const report = detector.detect();

      expect(report.warnings.filter(w => w.conflictType === 'priority_gap')).toHaveLength(0);
    });

    it('should not warn when only one rule has priority', () => {
      const rules: Rule[] = [
        createRule('RULE_1', 90, 'amount', [{ field: 'amount', operator: 'gt', value: 1000 }]),
        createRule('RULE_2', undefined, 'amount', [{ field: 'amount', operator: 'gt', value: 500 }])
      ];

      detector.loadRules(rules);
      const report = detector.detect();

      expect(report.warnings.filter(w => w.conflictType === 'priority_gap')).toHaveLength(0);
    });
  });

  describe('overlapping condition detection', () => {
    it('should warn about rules with identical conditions', () => {
      const sameCondition = [{ field: 'drug_code', operator: 'eq', value: 'D001' }];
      const rules: Rule[] = [
        createRule('RULE_1', 50, 'drug_code', sameCondition),
        createRule('RULE_2', 50, 'drug_code', sameCondition)
      ];

      detector.loadRules(rules);
      const report = detector.detect();

      expect(report.warnings.some(w => w.conflictType === 'overlapping_condition')).toBe(true);
    });
  });

  describe('getRulesForField', () => {
    it('should return all rules triggering a specific field', () => {
      const rules: Rule[] = [
        createRule('RULE_1', 50, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'A' }]),
        createRule('RULE_2', 50, 'field_b', [{ field: 'field_b', operator: 'eq', value: 'B' }]),
        createRule('RULE_3', 50, 'field_a', [{ field: 'field_a', operator: 'gt', value: 10 }])
      ];

      detector.loadRules(rules);
      const fieldARules = detector.getRulesForField('field_a');

      expect(fieldARules.length).toBe(2);
      expect(fieldARules.map(r => r.rule_id)).toContain('RULE_1');
      expect(fieldARules.map(r => r.rule_id)).toContain('RULE_3');
    });

    it('should return empty array for non-existent field', () => {
      detector.loadRules([createRule('RULE_1')]);
      const rules = detector.getRulesForField('non_existent');
      expect(rules).toHaveLength(0);
    });
  });

  describe('getTriggeredFields', () => {
    it('should return all unique fields', () => {
      const rules: Rule[] = [
        createRule('RULE_1', 50, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'A' }]),
        createRule('RULE_2', 50, 'field_b', [{ field: 'field_b', operator: 'eq', value: 'B' }]),
        createRule('RULE_3', 50, 'field_a', [{ field: 'field_a', operator: 'gt', value: 10 }])
      ];

      detector.loadRules(rules);
      const fields = detector.getTriggeredFields();

      expect(fields.sort()).toEqual(['field_a', 'field_b']);
    });
  });

  describe('createPriorityQueue', () => {
    it('should create a queue with all loaded rules', () => {
      const rules: Rule[] = [
        createRule('RULE_1', 30),
        createRule('RULE_2', 70)
      ];

      detector.loadRules(rules);
      const queue = detector.createPriorityQueue();

      expect(queue.size()).toBe(2);
      const sorted = queue.getSorted();
      expect(sorted[0].rule.rule_id).toBe('RULE_2');
    });
  });

  describe('detectForRule', () => {
    it('should detect conflicts for a specific rule in isolation', () => {
      // When detecting conflicts for a single rule in isolation (no other rules),
      // there can be no conflicts since mutual exclusion requires multiple rules
      const rule: Rule = createRule('RULE_1', 50, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'A' }]);

      const report = detector.detectForRule(rule);

      // No conflicts when only one rule is checked
      expect(report.hasConflicts).toBe(false);
      expect(report.summary.totalConflicts).toBe(0);
    });

    it('should restore original rules after detection', () => {
      const rules: Rule[] = [
        createRule('RULE_1', 50, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'A' }], true),
        createRule('RULE_2', 50, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'B' }], true)
      ];

      detector.loadRules(rules);
      expect(detector.getTriggeredFields()).toContain('field_a');

      // Call detectForRule with a different rule
      const otherRule = createRule('RULE_OTHER', 50, 'other_field', [{ field: 'other_field', operator: 'eq', value: 'X' }]);
      detector.detectForRule(otherRule);

      // Original rules should be restored
      expect(detector.getTriggeredFields()).toContain('field_a');
    });
  });

  describe('summary', () => {
    it('should correctly count affected rules and fields', () => {
      const rules: Rule[] = [
        createRule('RULE_1', 90, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'A' }], true),
        createRule('RULE_2', 30, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'B' }], true)
      ];

      detector.loadRules(rules);
      const report = detector.detect();

      expect(report.summary.totalConflicts).toBe(4); // 2 errors + 2 warnings
      expect(report.summary.affectedRuleIds.sort()).toEqual(['RULE_1', 'RULE_2']);
      expect(report.summary.affectedFields).toEqual(['field_a']);
    });
  });
});

describe('convenience functions', () => {
  it('detectConflicts should work as a standalone function', () => {
    const rules: Rule[] = [
      createRule('RULE_1', 50, 'field_a', [{ field: 'field_a', operator: 'eq', value: 'A' }]),
      createRule('RULE_2', 50, 'field_b', [{ field: 'field_b', operator: 'eq', value: 'B' }])
    ];

    const report = detectConflicts(rules);

    expect(report.hasConflicts).toBe(false);
    expect(report.summary.totalConflicts).toBe(0);
  });

  it('createConflictDetector should return a new instance', () => {
    const detector1 = createConflictDetector();
    const detector2 = createConflictDetector();

    expect(detector1).toBeInstanceOf(ConflictDetector);
    expect(detector2).toBeInstanceOf(ConflictDetector);
    expect(detector1).not.toBe(detector2);
  });
});

// Helper function to create test rules
function createRule(
  ruleId: string,
  priority?: number,
  firstFieldName?: string,
  conditions?: Array<{ field: string; operator: string; value: any }>,
  mutuallyExclusive?: boolean
): Rule {
  const rule: Rule = {
    rule_id: ruleId,
    version: '1.0.0',
    category: 'medical_insurance',
    effective_date: '2024-01-01',
    conditions: [],
    actions: [{ type: 'accept', reason_code: 'OK', message: 'OK' }]
  };

  if (priority !== undefined) {
    rule.priority = priority;
  }

  if (mutuallyExclusive !== undefined) {
    rule.mutually_exclusive = mutuallyExclusive;
  }

  if (conditions && conditions.length > 0) {
    rule.conditions = conditions.map(c => ({
      field: c.field,
      operator: c.operator as any,
      value: c.value
    }));
  } else if (firstFieldName) {
    rule.conditions = [{
      field: firstFieldName,
      operator: 'eq',
      value: 'test'
    }];
  }

  return rule;
}
