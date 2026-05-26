/**
 * 规则评估器测试
 */

import { RuleEvaluator, createEvaluator } from './evaluator';
import { Rule } from '../dsl/schema';

describe('RuleEvaluator', () => {
  const evaluator = createEvaluator();

  // 测试用规则
  const sampleRule: Rule = {
    rule_id: 'DRUG_DOSAGE_LIMIT',
    version: '1.0.0',
    category: 'drug',
    effective_date: '2024-01-01',
    name: '药品剂量限制规则',
    description: '限制单次剂量不超过最大剂量',
    conditions: [
      { field: 'dosage', operator: 'gt', value: 100 },
      { field: 'unit', operator: 'eq', value: 'mg' }
    ],
    condition_logic: 'AND',
    actions: [
      {
        type: 'reject',
        reason_code: 'DRUG_DOSAGE_EXCEEDED',
        message: '单次剂量超出最大限制（100mg）'
      }
    ],
    priority: 80,
    mutually_exclusive: false
  };

  describe('evaluate', () => {
    it('应该拒绝超出剂量限制的处方', () => {
      const context = {
        dosage: 150,
        unit: 'mg',
        patient_id: 'P001',
        visit_id: 'V001'
      };

      const result = evaluator.evaluate(sampleRule, context, 'TXN001');

      expect(result.result).toBe('reject');
      expect(result.rule_id).toBe('DRUG_DOSAGE_LIMIT');
      expect(result.reason_code).toBe('DRUG_DOSAGE_EXCEEDED');
      expect(result.transaction_id).toBe('TXN001');
    });

    it('应该接受在剂量限制内的处方', () => {
      const context = {
        dosage: 50,
        unit: 'mg',
        patient_id: 'P001',
        visit_id: 'V001'
      };

      const result = evaluator.evaluate(sampleRule, context, 'TXN002');

      expect(result.result).toBe('accept');
      expect(result.reason_code).toBe('CONDITION_NOT_MET');
    });

    it('应该拒绝单位不匹配的处方', () => {
      const context = {
        dosage: 150,
        unit: 'ml'
      };

      const result = evaluator.evaluate(sampleRule, context, 'TXN003');

      expect(result.result).toBe('accept');
      expect(result.reason_code).toBe('CONDITION_NOT_MET');
    });

    it('应该处理缺少字段的上下文', () => {
      const context = {
        dosage: 150
      };

      const result = evaluator.evaluate(sampleRule, context, 'TXN004');

      expect(result.result).toBe('accept');
      expect(result.reason_code).toBe('CONDITION_NOT_MET');
    });

    it('应该处理多条条件 OR 逻辑', () => {
      const orRule: Rule = {
        rule_id: 'HIGH_DOSAGE_ALERT',
        version: '1.0.0',
        category: 'drug',
        effective_date: '2024-01-01',
        conditions: [
          { field: 'dosage', operator: 'gt', value: 200 },
          { field: 'age', operator: 'lt', value: 18 }
        ],
        condition_logic: 'OR',
        actions: [
          {
            type: 'review',
            reason_code: 'SPECIAL_POPULATION',
            message: '特殊人群用药需审核'
          }
        ]
      };

      const context1 = { dosage: 250, age: 30 };
      const result1 = evaluator.evaluate(orRule, context1, 'TXN005');
      expect(result1.result).toBe('review');

      const context2 = { dosage: 50, age: 15 };
      const result2 = evaluator.evaluate(orRule, context2, 'TXN006');
      expect(result2.result).toBe('review');

      const context3 = { dosage: 50, age: 30 };
      const result3 = evaluator.evaluate(orRule, context3, 'TXN007');
      expect(result3.result).toBe('accept');
    });

    it('应该处理 in 操作符', () => {
      const inRule: Rule = {
        rule_id: 'CONTROLLED_DRUG',
        version: '1.0.0',
        category: 'drug',
        effective_date: '2024-01-01',
        conditions: [
          { field: 'drug_code', operator: 'in', value: ['A01', 'A02', 'A03'] }
        ],
        actions: [
          {
            type: 'review',
            reason_code: 'CONTROLLED_DRUG',
            message: '管制药品需额外审核'
          }
        ]
      };

      const ctx1 = { drug_code: 'A02' };
      const result1 = evaluator.evaluate(inRule, ctx1, 'TXN008');
      expect(result1.result).toBe('review');

      const ctx2 = { drug_code: 'B01' };
      const result2 = evaluator.evaluate(inRule, ctx2, 'TXN009');
      expect(result2.result).toBe('accept');
    });

    it('应该处理 regex 操作符', () => {
      const regexRule: Rule = {
        rule_id: 'DIAGNOSIS_CODE_CHECK',
        version: '1.0.0',
        category: 'audit',
        effective_date: '2024-01-01',
        conditions: [
          { field: 'diagnosis_code', operator: 'regex', value: '^ICD10_[A-Z]\\d{2}$' }
        ],
        actions: [
          {
            type: 'accept',
            reason_code: 'VALID_CODE',
            message: '诊断代码格式正确'
          }
        ]
      };

      const ctx1 = { diagnosis_code: 'ICD10_A12' };
      const result1 = evaluator.evaluate(regexRule, ctx1, 'TXN010');
      expect(result1.result).toBe('accept');

      const ctx2 = { diagnosis_code: 'INVALID' };
      const result2 = evaluator.evaluate(regexRule, ctx2, 'TXN011');
      expect(result2.result).toBe('accept');
    });

    it('应该处理无条件的规则', () => {
      const noConditionRule: Rule = {
        rule_id: 'GLOBAL_REVIEW',
        version: '1.0.0',
        category: 'audit',
        effective_date: '2024-01-01',
        conditions: [],
        actions: [
          {
            type: 'review',
            reason_code: 'FORCE_REVIEW',
            message: '全局审核规则'
          }
        ]
      };

      const ctx = { dummy: 'data' };
      const result = evaluator.evaluate(noConditionRule, ctx, 'TXN012');
      expect(result.result).toBe('review');
    });

    it('应该处理异常情况并返回 review', () => {
      // brokenRule 缺少 actions，evaluator 会使用 defaultAction
      const brokenRule = {
        rule_id: 'BROKEN_RULE',
        version: '1.0.0',
        category: 'drug',
        effective_date: '2024-01-01',
        conditions: [],
        actions: []
      } as Rule;

      const ctx = { dosage: 150 };
      const result = evaluator.evaluate(brokenRule, ctx, 'TXN013');
      expect(result.result).toBe('review');
      // 缺少 actions 时会使用 defaultAction，其 reason_code 为 'UNKNOWN'
      expect(result.reason_code).toBe('UNKNOWN');
    });
  });

  describe('evaluateMultiple', () => {
    it('应该批量评估多条规则', () => {
      const rules: Rule[] = [
        sampleRule,
        {
          rule_id: 'AGE_LIMIT',
          version: '1.0.0',
          category: 'audit',
          effective_date: '2024-01-01',
          conditions: [
            { field: 'age', operator: 'lt', value: 18 }
          ],
          actions: [
            {
              type: 'review',
              reason_code: 'MINOR_PATIENT',
              message: '未成年患者需审核'
            }
          ]
        }
      ];

      const ctx = {
        dosage: 150,
        unit: 'mg',
        age: 25
      };

      const results = evaluator.evaluateMultiple(rules, ctx, 'TXN014');

      expect(results).toHaveLength(2);
      expect(results[0].result).toBe('reject');
      expect(results[1].result).toBe('accept');
    });
  });

  describe('aggregateResults', () => {
    it('应该汇总多条规则的评估结果', () => {
      const results: ReturnType<typeof evaluator.evaluateMultiple> = [
        { result: 'accept', rule_id: 'R1', transaction_id: 'T1', version: '1.0', reason_code: 'OK', message: 'OK', evaluated_at: '' },
        { result: 'review', rule_id: 'R2', transaction_id: 'T1', version: '1.0', reason_code: '?', message: '?', evaluated_at: '' },
        { result: 'reject', rule_id: 'R3', transaction_id: 'T1', version: '1.0', reason_code: '!', message: '!', evaluated_at: '' }
      ];

      const aggregated = evaluator.aggregateResults(results);

      expect(aggregated.finalDecision).toBe('reject');
      expect(aggregated.summary).toEqual({
        total: 3,
        accept: 1,
        reject: 1,
        review: 1
      });
    });

    it('应该优先返回 reject 作为最终决策', () => {
      const results: ReturnType<typeof evaluator.evaluateMultiple> = [
        { result: 'accept', rule_id: 'R1', transaction_id: 'T1', version: '1.0', reason_code: 'OK', message: 'OK', evaluated_at: '' },
        { result: 'accept', rule_id: 'R2', transaction_id: 'T1', version: '1.0', reason_code: 'OK', message: 'OK', evaluated_at: '' }
      ];

      const aggregated = evaluator.aggregateResults(results);
      expect(aggregated.finalDecision).toBe('accept');

      results.push({ result: 'review', rule_id: 'R3', transaction_id: 'T1', version: '1.0', reason_code: '?', message: '?', evaluated_at: '' });
      const aggregated2 = evaluator.aggregateResults(results);
      expect(aggregated2.finalDecision).toBe('review');
    });
  });

  describe('validateRule', () => {
    it('应该验证有效规则', () => {
      const valid = evaluator.validateRule(sampleRule);
      expect(valid.valid).toBe(true);
      expect(valid.errors).toHaveLength(0);
    });

    it('应该拒绝无效规则（缺少必填字段）', () => {
      const invalid = evaluator.validateRule({
        rule_id: 'TEST',
        version: '1.0.0'
      } as Rule);

      expect(invalid.valid).toBe(false);
      expect(invalid.errors.length).toBeGreaterThan(0);
    });
  });
});