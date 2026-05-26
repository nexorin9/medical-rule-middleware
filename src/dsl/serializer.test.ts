/**
 * 序列化工具单元测试
 */

import {
  serializeRule,
  deserializeRule,
  serializeRulePackage,
  deserializeRulePackage,
  serializeMultiPackage,
  deserializeMultiPackage,
  deepCloneRule,
  deepCloneRules,
  serializeFromVersionManager
} from './serializer';
import { Rule } from './schema';
import { RulePackage, VersionManager } from './parser';

describe('Serializer', () => {
  const validRule: Rule = {
    rule_id: 'DRUG_INTERACTION_001',
    version: '1.0.0',
    category: 'drug',
    effective_date: '2025-01-01',
    name: '药品相互作用检测',
    description: '检测两种药品之间是否存在相互作用',
    conditions: [
      {
        field: 'drug_code',
        operator: 'in',
        value: ['ASP001', 'WAR001']
      }
    ],
    condition_logic: 'AND',
    actions: [
      {
        type: 'reject',
        reason_code: 'DRUG_INTERACTION',
        message: '检测到药品相互作用'
      }
    ],
    audit: {
      require_manual_review: true,
      reviewer_role: 'PHARMACIST'
    },
    priority: 80,
    tags: ['drug', 'safety']
  };

  const validRulePackage: RulePackage = {
    package_id: 'PKG_DRG_2025',
    version: '1.0.0',
    created_at: '2025-01-01T00:00:00.000Z',
    created_by: 'system',
    rules: [validRule]
  };

  describe('serializeRule', () => {
    it('should serialize a valid rule to JSON string', () => {
      const result = serializeRule(validRule);
      expect(result.success).toBe(true);
      expect(typeof result.data).toBe('string');
      const parsed = JSON.parse(result.data!);
      expect(parsed.rule_id).toBe('DRUG_INTERACTION_001');
    });

    it('should serialize rule with pretty printing', () => {
      const result = serializeRule(validRule, { pretty: true, indent: 2 });
      expect(result.success).toBe(true);
      expect(result.data).toContain('\n');
    });

    it('should fail for invalid rule', () => {
      const invalidRule = { rule_id: 'TEST' } as Rule;
      const result = serializeRule(invalidRule);
      expect(result.success).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should fail for non-object input', () => {
      const result = serializeRule(null as any);
      expect(result.success).toBe(false);
    });
  });

  describe('deserializeRule', () => {
    it('should deserialize valid JSON string to Rule', () => {
      const jsonStr = JSON.stringify(validRule);
      const result = deserializeRule(jsonStr);
      expect(result.success).toBe(true);
      expect(result.data?.rule_id).toBe('DRUG_INTERACTION_001');
    });

    it('should fail for invalid JSON', () => {
      const result = deserializeRule('not valid json');
      expect(result.success).toBe(false);
    });

    it('should fail for invalid rule structure', () => {
      const result = deserializeRule('{"rule_id": "TEST"}');
      expect(result.success).toBe(false);
    });

    it('should fail for empty string', () => {
      const result = deserializeRule('');
      expect(result.success).toBe(false);
    });
  });

  describe('serializeRulePackage', () => {
    it('should serialize a valid rule package', () => {
      const result = serializeRulePackage(validRulePackage);
      expect(result.success).toBe(true);
      const parsed = JSON.parse(result.data!);
      expect(parsed.package_id).toBe('PKG_DRG_2025');
      expect(parsed.rules.length).toBe(1);
    });

    it('should fail for invalid package', () => {
      const invalidPkg = { package_id: 'TEST' } as RulePackage;
      const result = serializeRulePackage(invalidPkg);
      expect(result.success).toBe(false);
    });
  });

  describe('deserializeRulePackage', () => {
    it('should deserialize valid JSON to RulePackage', () => {
      const jsonStr = JSON.stringify(validRulePackage);
      const result = deserializeRulePackage(jsonStr);
      expect(result.success).toBe(true);
      expect(result.data?.package_id).toBe('PKG_DRG_2025');
      expect(result.data?.rules.length).toBe(1);
    });

    it('should fail for missing required fields', () => {
      const incompletePkg = {
        package_id: 'TEST',
        version: '1.0.0',
        created_at: '2025-01-01',
        rules: []
      };
      const result = deserializeRulePackage(JSON.stringify(incompletePkg));
      expect(result.success).toBe(false);
    });
  });

  describe('serializeMultiPackage / deserializeMultiPackage', () => {
    it('should serialize multiple packages', () => {
      const result = serializeMultiPackage([validRulePackage], { pretty: true });
      expect(result.success).toBe(true);
      const parsed = JSON.parse(result.data!);
      expect(parsed.packages.length).toBe(1);
      expect(parsed.exported_at).toBeDefined();
    });

    it('should deserialize multiple packages', () => {
      const serializeResult = serializeMultiPackage([validRulePackage]);
      expect(serializeResult.success).toBe(true);

      const deserializeResult = deserializeMultiPackage(serializeResult.data!);
      expect(deserializeResult.success).toBe(true);
      expect(deserializeResult.data?.packages.length).toBe(1);
    });

    it('should fail for empty packages array', () => {
      const result = serializeMultiPackage([]);
      expect(result.success).toBe(false);
    });
  });

  describe('deepCloneRule', () => {
    it('should create a deep copy of a rule', () => {
      const result = deepCloneRule(validRule);
      expect(result.success).toBe(true);
      expect(result.data).toEqual(validRule);
      expect(result.data).not.toBe(validRule);
    });

    it('should detect modification of cloned rule', () => {
      const result = deepCloneRule(validRule);
      result.data!.name = 'Modified';
      expect(validRule.name).toBe('药品相互作用检测');
    });
  });

  describe('deepCloneRules', () => {
    it('should deep clone an array of rules', () => {
      const rules = [validRule];
      const result = deepCloneRules(rules);
      expect(result.success).toBe(true);
      expect(result.data?.length).toBe(1);
      expect(result.data?.[0]).toEqual(validRule);
      expect(result.data?.[0]).not.toBe(validRule);
    });

    it('should fail for invalid rule in array', () => {
      const invalidRule = { rule_id: 'TEST' } as Rule;
      const result = deepCloneRules([invalidRule]);
      expect(result.success).toBe(false);
    });
  });

  describe('serializeFromVersionManager', () => {
    it('should export rules from VersionManager', () => {
      const vm = new VersionManager();
      vm.addRule(validRule);

      const result = serializeFromVersionManager(vm);
      expect(result.success).toBe(true);
      const parsed = JSON.parse(result.data!);
      expect(parsed.rules.length).toBe(1);
      expect(parsed.rules[0].rule_id).toBe('DRUG_INTERACTION_001');
    });

    it('should handle empty VersionManager', () => {
      const vm = new VersionManager();
      const result = serializeFromVersionManager(vm);
      // Empty rules package fails validation - this is expected behavior
      expect(result.success).toBe(false);
    });
  });

  describe('round-trip serialization', () => {
    it('should maintain data integrity through serialize/deserialize cycle', () => {
      // Rule round-trip
      const ruleResult = serializeRule(validRule);
      expect(ruleResult.success).toBe(true);
      const deserializedRule = deserializeRule(ruleResult.data!);
      expect(deserializedRule.success).toBe(true);
      expect(deserializedRule.data).toEqual(validRule);

      // Package round-trip
      const pkgResult = serializeRulePackage(validRulePackage);
      expect(pkgResult.success).toBe(true);
      const deserializedPkg = deserializeRulePackage(pkgResult.data!);
      expect(deserializedPkg.success).toBe(true);
      expect(deserializedPkg.data).toEqual(validRulePackage);
    });
  });
});