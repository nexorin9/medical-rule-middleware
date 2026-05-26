import {
  RuleEngineRuntime,
  RuleLoader,
  EvaluationContextImpl,
  Scheduler,
  evaluateCondition,
  evaluateConditions,
} from './runtime';
import { Rule } from '../dsl/schema';
import { RulePackage } from '../dsl/parser';

describe('RuleLoader', () => {
  describe('loadFromObject', () => {
    it('should load a rule package from object', () => {
      const loader = new RuleLoader();
      const pkg: RulePackage = {
        package_id: 'test-pkg-1',
        version: '1.0.0',
        created_at: '2024-01-01T00:00:00Z',
        rules: [
          {
            rule_id: 'RULE-001',
            version: '1.0.0',
            name: 'Test Rule',
            category: 'medical_insurance',
            effective_date: '2024-01-01',
            conditions: [{ field: 'age', operator: 'gt', value: 18 }],
            actions: [{ type: 'accept', reason_code: 'AGE_OK', message: 'Age is acceptable' }],
            priority: 1,
          },
        ],
      };

      const result = loader.loadFromObject(pkg);
      expect(result.package_id).toBe('test-pkg-1');
      expect(loader.getPackage('test-pkg-1')).toBeDefined();
    });

    it('should store multiple packages', () => {
      const loader = new RuleLoader();
      const pkg1: RulePackage = {
        package_id: 'pkg-1',
        version: '1.0.0',
        created_at: '2024-01-01T00:00:00Z',
        rules: [],
      };
      const pkg2: RulePackage = {
        package_id: 'pkg-2',
        version: '1.0.0',
        created_at: '2024-01-01T00:00:00Z',
        rules: [],
      };

      loader.loadFromObject(pkg1);
      loader.loadFromObject(pkg2);

      expect(loader.getAllPackages()).toHaveLength(2);
    });
  });
});

describe('EvaluationContextImpl', () => {
  describe('constructor', () => {
    it('should create context with initial data', () => {
      const ctx = new EvaluationContextImpl({ name: 'test' }, { meta: 'value' });
      expect(ctx.data.name).toBe('test');
      expect(ctx.metadata.meta).toBe('value');
    });

    it('should create empty context', () => {
      const ctx = new EvaluationContextImpl();
      expect(ctx.data).toEqual({});
      expect(ctx.metadata).toEqual({});
    });
  });

  describe('setPatientId', () => {
    it('should set patient ID', () => {
      const ctx = new EvaluationContextImpl();
      ctx.setPatientId('P12345');
      expect(ctx.patient_id).toBe('P12345');
    });
  });

  describe('setVisitId', () => {
    it('should set visit ID', () => {
      const ctx = new EvaluationContextImpl();
      ctx.setVisitId('V001');
      expect(ctx.visit_id).toBe('V001');
    });
  });

  describe('setOperator', () => {
    it('should set operator', () => {
      const ctx = new EvaluationContextImpl();
      ctx.setOperator('Dr. Smith');
      expect(ctx.operator).toBe('Dr. Smith');
    });
  });

  describe('getData/setData', () => {
    it('should get and set data fields', () => {
      const ctx = new EvaluationContextImpl();
      ctx.setData('age', 25);
      expect(ctx.getData('age')).toBe(25);
    });
  });

  describe('getMetadata/setMetadata', () => {
    it('should get and set metadata', () => {
      const ctx = new EvaluationContextImpl();
      ctx.setMetadata('department', 'Cardiology');
      expect(ctx.getMetadata('department')).toBe('Cardiology');
    });
  });
});

describe('Scheduler', () => {
  describe('addRule', () => {
    it('should add rules with priority', () => {
      const scheduler = new Scheduler();
      const rule: Rule = {
        rule_id: 'R1',
        version: '1.0.0',
        name: 'Rule 1',
        category: 'medical_insurance',
        effective_date: '2024-01-01',
        conditions: [],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'OK' }],
        priority: 5,
      };

      scheduler.addRule(rule, 5, 'pkg1');
      const sorted = scheduler.getSortedRules();
      expect(sorted).toHaveLength(1);
      expect(sorted[0].priority).toBe(5);
    });
  });

  describe('clear', () => {
    it('should clear all rules', () => {
      const scheduler = new Scheduler();
      const rule: Rule = {
        rule_id: 'R1',
        version: '1.0.0',
        name: 'Rule 1',
        category: 'medical_insurance',
        effective_date: '2024-01-01',
        conditions: [],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'OK' }],
        priority: 1,
      };

      scheduler.addRule(rule, 1, 'pkg1');
      scheduler.clear();
      expect(scheduler.getSortedRules()).toHaveLength(0);
    });
  });

  describe('getSortedRules', () => {
    it('should sort rules by priority descending', () => {
      const scheduler = new Scheduler();
      const rule1: Rule = {
        rule_id: 'R1',
        version: '1.0.0',
        name: 'Rule 1',
        category: 'medical_insurance',
        effective_date: '2024-01-01',
        conditions: [],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'OK' }],
        priority: 1,
      };
      const rule2: Rule = {
        rule_id: 'R2',
        version: '1.0.0',
        name: 'Rule 2',
        category: 'medical_insurance',
        effective_date: '2024-01-01',
        conditions: [],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'OK' }],
        priority: 10,
      };

      scheduler.addRule(rule1, 1, 'pkg1');
      scheduler.addRule(rule2, 10, 'pkg1');
      const sorted = scheduler.getSortedRules();

      expect(sorted[0].rule.rule_id).toBe('R2');
      expect(sorted[1].rule.rule_id).toBe('R1');
    });

    it('should break ties by rule_id', () => {
      const scheduler = new Scheduler();
      const ruleA: Rule = {
        rule_id: 'AAA',
        version: '1.0.0',
        name: 'Rule A',
        category: 'medical_insurance',
        effective_date: '2024-01-01',
        conditions: [],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'OK' }],
        priority: 5,
      };
      const ruleB: Rule = {
        rule_id: 'BBB',
        version: '1.0.0',
        name: 'Rule B',
        category: 'medical_insurance',
        effective_date: '2024-01-01',
        conditions: [],
        actions: [{ type: 'accept', reason_code: 'OK', message: 'OK' }],
        priority: 5,
      };

      scheduler.addRule(ruleA, 5, 'pkg1');
      scheduler.addRule(ruleB, 5, 'pkg1');
      const sorted = scheduler.getSortedRules();

      expect(sorted[0].rule.rule_id).toBe('AAA');
      expect(sorted[1].rule.rule_id).toBe('BBB');
    });
  });
});

describe('RuleEngineRuntime', () => {
  describe('constructor', () => {
    it('should initialize with empty state', () => {
      const runtime = new RuleEngineRuntime();
      expect(runtime.getLoadedPackageIds()).toHaveLength(0);
    });
  });

  describe('loadPackageFromObject', () => {
    it('should load a rule package', () => {
      const runtime = new RuleEngineRuntime();
      const pkg: RulePackage = {
        package_id: 'test-pkg',
        version: '1.0.0',
        created_at: '2024-01-01T00:00:00Z',
        rules: [
          {
            rule_id: 'RULE-001',
            version: '1.0.0',
            name: 'Test Rule',
            category: 'medical_insurance',
            effective_date: '2024-01-01',
            conditions: [{ field: 'age', operator: 'gt', value: 18 }],
            actions: [{ type: 'accept', reason_code: 'AGE_OK', message: 'Age is acceptable' }],
            priority: 1,
          },
        ],
      };

      runtime.loadPackageFromObject(pkg);
      expect(runtime.getLoadedPackageIds()).toContain('test-pkg');
    });
  });

  describe('getActiveRules', () => {
    it('should return all active rules from loaded packages', () => {
      const runtime = new RuleEngineRuntime();
      const pkg: RulePackage = {
        package_id: 'pkg-1',
        version: '1.0.0',
        created_at: '2024-01-01T00:00:00Z',
        rules: [
          {
            rule_id: 'R-001',
            version: '1.0.0',
            name: 'Rule 1',
            category: 'medical_insurance',
            effective_date: '2024-01-01',
            conditions: [],
            actions: [{ type: 'accept', reason_code: 'OK', message: 'OK' }],
            priority: 1,
          },
          {
            rule_id: 'R-002',
            version: '1.0.0',
            name: 'Rule 2',
            category: 'medical_insurance',
            effective_date: '2024-01-01',
            conditions: [],
            actions: [{ type: 'reject', reason_code: 'NO', message: 'Rejected' }],
            priority: 2,
          },
        ],
      };

      runtime.loadPackageFromObject(pkg);
      const rules = runtime.getActiveRules();
      expect(rules).toHaveLength(2);
    });
  });

  describe('getRulesForPackage', () => {
    it('should return rules for specific package', () => {
      const runtime = new RuleEngineRuntime();
      const pkg: RulePackage = {
        package_id: 'specific-pkg',
        version: '1.0.0',
        created_at: '2024-01-01T00:00:00Z',
        rules: [
          {
            rule_id: 'SP-001',
            version: '1.0.0',
            name: 'Specific Rule',
            category: 'medical_insurance',
            effective_date: '2024-01-01',
            conditions: [],
            actions: [{ type: 'accept', reason_code: 'OK', message: 'OK' }],
            priority: 1,
          },
        ],
      };

      runtime.loadPackageFromObject(pkg);
      const rules = runtime.getRulesForPackage('specific-pkg');
      expect(rules).toHaveLength(1);
      expect(rules[0].rule_id).toBe('SP-001');
    });
  });

  describe('createContext', () => {
    it('should create evaluation context', () => {
      const runtime = new RuleEngineRuntime();
      const ctx = runtime.createContext({ age: 25 }, { source: 'test' });
      expect(ctx.getData('age')).toBe(25);
      expect(ctx.getMetadata('source')).toBe('test');
    });
  });

  describe('scheduleRules', () => {
    it('should schedule rules from all packages', () => {
      const runtime = new RuleEngineRuntime();
      const pkg: RulePackage = {
        package_id: 'schedule-pkg',
        version: '1.0.0',
        created_at: '2024-01-01T00:00:00Z',
        rules: [
          {
            rule_id: 'S-001',
            version: '1.0.0',
            name: 'Rule S1',
            category: 'medical_insurance',
            effective_date: '2024-01-01',
            conditions: [],
            actions: [{ type: 'accept', reason_code: 'OK', message: 'OK' }],
            priority: 3,
          },
          {
            rule_id: 'S-002',
            version: '1.0.0',
            name: 'Rule S2',
            category: 'medical_insurance',
            effective_date: '2024-01-01',
            conditions: [],
            actions: [{ type: 'accept', reason_code: 'OK', message: 'OK' }],
            priority: 1,
          },
        ],
      };

      runtime.loadPackageFromObject(pkg);
      runtime.scheduleRules();
      const scheduled = runtime.getScheduledRules();

      expect(scheduled).toHaveLength(2);
      expect(scheduled[0].rule.rule_id).toBe('S-001');
    });
  });

  describe('setActiveVersion', () => {
    it('should set active version for loaded package', () => {
      const runtime = new RuleEngineRuntime();
      const pkg: RulePackage = {
        package_id: 'version-pkg',
        version: '1.0.0',
        created_at: '2024-01-01T00:00:00Z',
        rules: [],
      };

      runtime.loadPackageFromObject(pkg);
      expect(runtime.setActiveVersion('version-pkg', '1.0.0')).toBe(true);
    });

    it('should return false for non-existent package', () => {
      const runtime = new RuleEngineRuntime();
      expect(runtime.setActiveVersion('non-existent', '1.0.0')).toBe(false);
    });
  });

  describe('getLoader', () => {
    it('should return the rule loader', () => {
      const runtime = new RuleEngineRuntime();
      const loader = runtime.getLoader();
      expect(loader).toBeInstanceOf(RuleLoader);
    });
  });
});

describe('evaluateCondition', () => {
  it('should evaluate eq operator', () => {
    expect(evaluateCondition('status', 'eq', 'active', { status: 'active' })).toBe(true);
    expect(evaluateCondition('status', 'eq', 'active', { status: 'inactive' })).toBe(false);
  });

  it('should evaluate neq operator', () => {
    expect(evaluateCondition('status', 'neq', 'active', { status: 'inactive' })).toBe(true);
  });

  it('should evaluate gt operator', () => {
    expect(evaluateCondition('age', 'gt', 18, { age: 25 })).toBe(true);
    expect(evaluateCondition('age', 'gt', 18, { age: 15 })).toBe(false);
  });

  it('should evaluate gte operator', () => {
    expect(evaluateCondition('age', 'gte', 18, { age: 18 })).toBe(true);
    expect(evaluateCondition('age', 'gte', 18, { age: 17 })).toBe(false);
  });

  it('should evaluate lt operator', () => {
    expect(evaluateCondition('age', 'lt', 18, { age: 15 })).toBe(true);
    expect(evaluateCondition('age', 'lt', 18, { age: 20 })).toBe(false);
  });

  it('should evaluate lte operator', () => {
    expect(evaluateCondition('age', 'lte', 18, { age: 18 })).toBe(true);
  });

  it('should evaluate in operator', () => {
    expect(evaluateCondition('dept', 'in', ['cardio', 'neuro'], { dept: 'cardio' })).toBe(true);
    expect(evaluateCondition('dept', 'in', ['cardio', 'neuro'], { dept: 'ortho' })).toBe(false);
  });

  it('should evaluate not_in operator', () => {
    expect(evaluateCondition('dept', 'not_in', ['cardio', 'neuro'], { dept: 'ortho' })).toBe(true);
  });

  it('should evaluate contains operator', () => {
    expect(evaluateCondition('name', 'contains', 'John', { name: 'John Doe' })).toBe(true);
  });

  it('should evaluate regex operator', () => {
    expect(evaluateCondition('code', 'regex', '^R\\d+$', { code: 'R123' })).toBe(true);
    expect(evaluateCondition('code', 'regex', '^R\\d+$', { code: 'ABC' })).toBe(false);
  });

  it('should return false for unknown operator', () => {
    expect(evaluateCondition('field', 'unknown', 'value', { field: 'value' })).toBe(false);
  });
});

describe('evaluateConditions', () => {
  it('should return true for empty conditions', () => {
    expect(evaluateConditions([], {})).toBe(true);
  });

  it('should evaluate single condition', () => {
    expect(evaluateConditions([{ field: 'age', operator: 'gt', value: 18 }], { age: 25 })).toBe(true);
  });

  it('should evaluate AND logic', () => {
    const conditions: Array<{ field: string; operator: string; value: any; logic?: 'and' | 'or' }> = [
      { field: 'age', operator: 'gte', value: 18, logic: 'and' },
      { field: 'status', operator: 'eq', value: 'active', logic: 'and' },
    ];
    expect(evaluateConditions(conditions, { age: 20, status: 'active' })).toBe(true);
    expect(evaluateConditions(conditions, { age: 20, status: 'inactive' })).toBe(false);
  });

  it('should evaluate OR logic', () => {
    const conditions: Array<{ field: string; operator: string; value: any; logic?: 'and' | 'or' }> = [
      { field: 'age', operator: 'gte', value: 18, logic: 'or' },
      { field: 'vip', operator: 'eq', value: true, logic: 'or' },
    ];
    expect(evaluateConditions(conditions, { age: 15, vip: true })).toBe(true);
    expect(evaluateConditions(conditions, { age: 15, vip: false })).toBe(false);
  });

  it('should handle mixed AND/OR logic', () => {
    const conditions: Array<{ field: string; operator: string; value: any; logic?: 'and' | 'or' }> = [
      { field: 'age', operator: 'gte', value: 18 },
      { field: 'status', operator: 'eq', value: 'active' },
      { field: 'vip', operator: 'eq', value: true, logic: 'or' },
    ];
    expect(evaluateConditions(conditions, { age: 20, status: 'active', vip: false })).toBe(true);
  });
});