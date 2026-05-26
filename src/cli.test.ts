/**
 * CLI 集成测试
 */

import { createRuleEngine, RuleEngine } from './engine/index';
import * as fs from 'fs';
import * as path from 'path';

describe('RuleEngine CLI Integration Tests', () => {
  let engine: RuleEngine;

  // 测试用规则包
  const testRulePackage = {
    package_id: 'test-pkg',
    version: '1.0.0',
    created_at: '2024-01-01T00:00:00Z',
    rules: [
      {
        rule_id: 'TEST001',
        version: '1.0.0',
        category: 'medical_insurance' as const,
        effective_date: '2024-01-01',
        description: 'Test rule for elderly patients',
        conditions: [
          { field: 'age', operator: 'gte' as const, value: 65 },
          { field: 'diagnosis', operator: 'in' as const, value: ['J15', 'J18', 'J20'] }
        ],
        condition_logic: 'AND' as const,
        actions: [
          { type: 'review' as const, reason_code: 'ELDERLY_PNEUMONIA', message: '老年肺炎患者需审核' }
        ],
        priority: 100,
        tags: ['test', 'elderly']
      },
      {
        rule_id: 'TEST002',
        version: '1.0.0',
        category: 'drug' as const,
        effective_date: '2024-01-01',
        description: 'Drug interaction rule',
        conditions: [
          { field: 'drug_a', operator: 'eq' as const, value: 'warfarin' },
          { field: 'drug_b', operator: 'eq' as const, value: 'aspirin' }
        ],
        condition_logic: 'AND' as const,
        actions: [
          { type: 'reject' as const, reason_code: 'DRUG_INTERACTION', message: '华法林与阿司匹林联用出血风险高' }
        ],
        priority: 90,
        tags: ['drug', 'interaction']
      },
      {
        rule_id: 'TEST003',
        version: '1.0.0',
        category: 'audit' as const,
        effective_date: '2024-01-01',
        description: 'High cost procedure rule',
        conditions: [
          { field: 'procedure_cost', operator: 'gt' as const, value: 10000 }
        ],
        actions: [
          { type: 'review' as const, reason_code: 'HIGH_COST', message: '高值耗材需审核' }
        ],
        priority: 50,
        tags: ['audit', 'cost']
      }
    ]
  };

  beforeEach(() => {
    engine = createRuleEngine({
      enableVersionManager: true,
      enableConflictDetection: true
    });
    engine.loadPackage(testRulePackage);
  });

  describe('Single Evaluation', () => {
    it('should evaluate elderly patient with pneumonia and return review', () => {
      const input = {
        data: {
          age: 75,
          diagnosis: 'J15',
          patient_id: 'P001',
          visit_id: 'V001'
        }
      };

      const result = engine.evaluate(input);

      expect(result.summary.total).toBe(3); // 3 rules evaluated
      expect(result.summary.final_decision).toBe('review'); // Highest priority review
      expect(result.results).toHaveLength(3);

      // TEST001 should return review for elderly pneumonia
      const test001Result = result.results.find(r => r.rule_id === 'TEST001');
      expect(test001Result).toBeDefined();
      expect(test001Result!.result).toBe('review');
      expect(test001Result!.reason_code).toBe('ELDERLY_PNEUMONIA');
    });

    it('should reject drug interaction case', () => {
      const input = {
        data: {
          drug_a: 'warfarin',
          drug_b: 'aspirin'
        }
      };

      const result = engine.evaluate(input);

      // TEST002 has highest priority (200) and is reject
      expect(result.summary.final_decision).toBe('reject');
      const test002Result = result.results.find(r => r.rule_id === 'TEST002');
      expect(test002Result!.result).toBe('reject');
    });

    it('should accept normal case that does not trigger rules', () => {
      const input = {
        data: {
          age: 30,
          diagnosis: 'A01',
          drug_a: 'none',
          drug_b: 'none',
          procedure_cost: 500
        }
      };

      const result = engine.evaluate(input);

      // Should see accept for TEST001 and TEST002 (conditions not met)
      const test001Result = result.results.find(r => r.rule_id === 'TEST001');
      expect(test001Result!.result).toBe('accept');

      const test002Result = result.results.find(r => r.rule_id === 'TEST002');
      expect(test002Result!.result).toBe('accept');

      // TEST003 should also be accept (cost < 10000)
      const test003Result = result.results.find(r => r.rule_id === 'TEST003');
      expect(test003Result!.result).toBe('accept');
    });

    it('should handle missing context data gracefully', () => {
      const input = {
        data: {}
      };

      const result = engine.evaluate(input);

      // Should still evaluate, rules with unmet conditions return accept
      expect(result.summary.total).toBe(3);
      const test001Result = result.results.find(r => r.rule_id === 'TEST001');
      expect(test001Result!.result).toBe('accept'); // age undefined, not >= 65
    });
  });

  describe('Batch Evaluation', () => {
    it('should evaluate batch from JSON array', () => {
      const inputs = [
        { data: { age: 75, diagnosis: 'J15' } },
        { data: { age: 30, diagnosis: 'A01' } },
        { data: { drug_a: 'warfarin', drug_b: 'aspirin' } }
      ];

      const results = engine.evaluateBatch(inputs);

      expect(results).toHaveLength(3);
      expect(results[0].summary.final_decision).toBe('review'); // elderly pneumonia
      expect(results[1].summary.final_decision).toBe('accept'); // normal case
      expect(results[2].summary.final_decision).toBe('reject'); // drug interaction
    });

    it('should evaluate batch from JSON file', async () => {
      // Create temp file
      const tempFile = path.join(__dirname, 'test-batch.json');
      const batchData = [
        { data: { age: 75, diagnosis: 'J15' } },
        { data: { drug_a: 'warfarin', drug_b: 'aspirin' } }
      ];
      fs.writeFileSync(tempFile, JSON.stringify(batchData), 'utf-8');

      try {
        const results = await engine.evaluateFromJsonFile(tempFile);

        expect(results).toHaveLength(2);
        expect(results[0].summary.final_decision).toBe('review');
        expect(results[1].summary.final_decision).toBe('reject');
      } finally {
        fs.unlinkSync(tempFile);
      }
    });

    it('should evaluate batch from CSV file', async () => {
      // Create temp CSV file
      const tempFile = path.join(__dirname, 'test-batch.csv');
      const csvContent = `age,diagnosis,procedure_cost
75,J15,5000
30,A01,500
70,J18,15000
`;
      fs.writeFileSync(tempFile, csvContent, 'utf-8');

      try {
        const results = await engine.evaluateFromCsvFile(tempFile);

        expect(results).toHaveLength(3);

        // Row 1: age=75, diagnosis=J15 -> review (TEST001)
        expect(results[0].summary.final_decision).toBe('review');

        // Row 2: age=30, diagnosis=A01, cost=500 -> accept
        expect(results[1].summary.final_decision).toBe('accept');

        // Row 3: age=70, diagnosis=J18, cost=15000 -> review (both TEST001 and TEST003)
        expect(results[2].summary.final_decision).toBe('review');
      } finally {
        fs.unlinkSync(tempFile);
      }
    });
  });

  describe('Rule Management', () => {
    it('should list all active rules', () => {
      const rules = engine.getActiveRules();

      expect(rules).toHaveLength(3);
      expect(rules.map(r => r.rule_id)).toEqual(['TEST001', 'TEST002', 'TEST003']);
    });

    it('should detect conflicts', () => {
      // Add a conflicting rule with mutually_exclusive: true on both rules
      // For mutually exclusive error, BOTH rules on same field need mutually_exclusive: true
      const conflictingRule = {
        rule_id: 'TEST001_V2',
        version: '2.0.0',
        category: 'medical_insurance' as const,
        effective_date: '2024-01-01',
        description: 'Conflicting rule with same conditions',
        conditions: [
          { field: 'age', operator: 'gte' as const, value: 65 },
          { field: 'diagnosis', operator: 'in' as const, value: ['J15', 'J18', 'J20'] }
        ],
        condition_logic: 'AND' as const,
        actions: [
          { type: 'accept' as const, reason_code: 'OK', message: 'OK' }
        ],
        priority: 100,
        mutually_exclusive: true,
        tags: ['test']
      };

      // Also set mutually_exclusive on original TEST001 for error to trigger
      const rules = engine.getActiveRules();
      const test001 = rules.find(r => r.rule_id === 'TEST001');
      if (test001) {
        test001.mutually_exclusive = true;
      }

      engine.loadPackage({
        package_id: 'conflict-pkg',
        version: '1.0.0',
        created_at: '2024-01-01T00:00:00Z',
        rules: [conflictingRule]
      });

      const conflicts = engine.detectConflicts();

      expect(conflicts.hasConflicts).toBe(true);
      expect(conflicts.errors.length).toBeGreaterThan(0);
    });

    it('should export all rules as JSON', () => {
      const exported = engine.exportAllRules();
      const parsed = JSON.parse(exported);

      expect(parsed.rules).toHaveLength(3);
      expect(parsed.package_id).toBe('exported');
    });
  });

  describe('Version Management', () => {
    it('should store and retrieve version history', () => {
      const history = engine.getVersionHistory('TEST001');

      expect(history).toBeDefined();
      expect(history).not.toBeNull();
      if (history) {
        expect(history.rule_id).toBe('TEST001');
        expect(Array.isArray(history.versions)).toBe(true);
      }
    });

    it('should rollback to specific version', () => {
      // First check we have versions
      const historyBefore = engine.getVersionHistory('TEST001');
      expect(historyBefore).not.toBeNull();
      if (historyBefore) {
        expect(historyBefore.versions.length).toBeGreaterThanOrEqual(1);
      }

      // Rollback to version 1.0.0
      const success = engine.rollback('TEST001', '1.0.0');
      expect(success).toBe(true);
    });
  });

  describe('Stats', () => {
    it('should return correct stats', () => {
      const stats = engine.getStats();

      expect(stats.loadedPackages).toBe(1);
      expect(stats.activeRules).toBe(3);
      expect(stats.versionHistoryEnabled).toBe(true);
    });
  });
});