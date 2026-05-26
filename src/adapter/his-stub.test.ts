/**
 * HIS 适配器桩单元测试
 */

import {
  HisStub,
  HisRequest,
  HisResponse,
  hisRequestToEvaluationInput,
  evaluationResultToHisResponse,
  createHisErrorResponse,
  sampleHisRequest,
  sampleHisRequestWithRestrictedDrug,
  sampleHisResponse,
} from './his-stub';
import { BatchEvaluationResult } from '../engine/index';

describe('HisStub', () => {
  let hisStub: HisStub;

  beforeEach(() => {
    hisStub = new HisStub();
  });

  describe('HisStub instance', () => {
    it('should create instance with default config', () => {
      const stub = new HisStub();
      expect(stub).toBeDefined();
    });

    it('should create instance with custom config', () => {
      const stub = new HisStub({
        mockMode: true,
        mockDelay: 200,
        mockResult: 'reject',
      });
      expect(stub).toBeDefined();
    });
  });

  describe('parseRequest', () => {
    it('should parse valid HIS request', () => {
      const request = sampleHisRequest;
      const parsed = hisStub.parseRequest(request);
      expect(parsed).toBeDefined();
      expect(parsed.patient.patient_id).toBe('P20240001');
      expect(parsed.visit.visit_id).toBe('V2024001001');
    });

    it('should throw error for null request', () => {
      expect(() => hisStub.parseRequest(null)).toThrow('无效的HIS请求格式');
    });

    it('should throw error for undefined request', () => {
      expect(() => hisStub.parseRequest(undefined)).toThrow('无效的HIS请求格式');
    });

    it('should throw error for non-object request', () => {
      expect(() => hisStub.parseRequest('string' as any)).toThrow('无效的HIS请求格式');
    });

    it('should throw error for missing patient', () => {
      const request = { visit: { visit_id: 'V001' } } as HisRequest;
      expect(() => hisStub.parseRequest(request)).toThrow('缺少病人信息');
    });

    it('should throw error for missing patient_id', () => {
      const request = { ...sampleHisRequest, patient: { ...sampleHisRequest.patient, patient_id: '' } };
      expect(() => hisStub.parseRequest(request)).toThrow('缺少病人ID');
    });

    it('should throw error for missing visit', () => {
      const request = { patient: { patient_id: 'P001' } } as HisRequest;
      expect(() => hisStub.parseRequest(request)).toThrow('缺少就诊信息');
    });

    it('should throw error for missing visit_id', () => {
      const request = {
        ...sampleHisRequest,
        visit: { ...sampleHisRequest.visit, visit_id: '' },
      };
      expect(() => hisStub.parseRequest(request)).toThrow('缺少就诊ID');
    });
  });

  describe('validateRequest', () => {
    it('should validate valid request', () => {
      const result = hisStub.validateRequest(sampleHisRequest);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should return errors for missing patient', () => {
      const request = { ...sampleHisRequest, patient: undefined } as any;
      const result = hisStub.validateRequest(request);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('缺少病人信息');
    });

    it('should return errors for missing patient_id', () => {
      const request = { ...sampleHisRequest, patient: { ...sampleHisRequest.patient, patient_id: '' } };
      const result = hisStub.validateRequest(request);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('缺少病人ID');
    });

    it('should return errors for missing patient name', () => {
      const request = { ...sampleHisRequest, patient: { ...sampleHisRequest.patient, name: '' } };
      const result = hisStub.validateRequest(request);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('缺少病人姓名');
    });

    it('should return errors for missing visit', () => {
      const request = { ...sampleHisRequest, visit: undefined } as any;
      const result = hisStub.validateRequest(request);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('缺少就诊信息');
    });

    it('should return errors for missing visit_id', () => {
      const request = { ...sampleHisRequest, visit: { ...sampleHisRequest.visit, visit_id: '' } };
      const result = hisStub.validateRequest(request);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('缺少就诊ID');
    });

    it('should return errors for missing visit_type', () => {
      const request = { ...sampleHisRequest, visit: { ...sampleHisRequest.visit, visit_type: '' } };
      const result = hisStub.validateRequest(request);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('缺少就诊类型');
    });

    it('should return errors for missing operator', () => {
      const request = { ...sampleHisRequest, operator: '' };
      const result = hisStub.validateRequest(request);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('缺少操作人');
    });
  });

  describe('toEngineInput', () => {
    it('should convert HIS request to evaluation input', () => {
      const input = hisStub.toEngineInput(sampleHisRequest);
      expect(input).toBeDefined();
      expect(input.data).toBeDefined();
      expect(input.patient_id).toBe('P20240001');
      expect(input.visit_id).toBe('V2024001001');
      expect(input.operator).toBe('系统管理员');
    });

    it('should extract patient info into data', () => {
      const input = hisStub.toEngineInput(sampleHisRequest);
      expect(input.data.patient_id).toBe('P20240001');
      expect(input.data.patient_name).toBe('张某某');
      expect(input.data.insurance_type).toBe('urban_employee');
      expect(input.data.age).toBe(45);
      expect(input.data.gender).toBe('male');
    });

    it('should extract visit info into data', () => {
      const input = hisStub.toEngineInput(sampleHisRequest);
      expect(input.data.visit_id).toBe('V2024001001');
      expect(input.data.visit_type).toBe('outpatient');
      expect(input.data.department).toBe('心内科');
      expect(input.data.doctor).toBe('李医生');
    });

    it('should extract main diagnosis', () => {
      const input = hisStub.toEngineInput(sampleHisRequest);
      expect(input.data.main_diagnosis).toBe('原发性高血压');
      expect(input.data.main_icd_code).toBe('I10.x00');
    });

    it('should calculate total charge', () => {
      const input = hisStub.toEngineInput(sampleHisRequest);
      // 51 + 54 + 10 = 115
      expect(input.data.total_charge).toBe(115);
    });

    it('should calculate drug and exam charges separately', () => {
      const input = hisStub.toEngineInput(sampleHisRequest);
      // Drug charges: 51 + 54 = 105
      expect(input.data.drug_charge).toBe(105);
      // Exam charges: 10
      expect(input.data.exam_charge).toBe(10);
    });

    it('should extract drugs from orders', () => {
      const input = hisStub.toEngineInput(sampleHisRequest);
      expect(input.data.drugs).toBeDefined();
      expect(input.data.drugs).toHaveLength(2);
      expect(input.data.drugs[0].name).toBe('硝苯地平控释片');
      expect(input.data.drugs[1].name).toBe('二甲双胍片');
    });

    it('should include metadata with raw data', () => {
      const input = hisStub.toEngineInput(sampleHisRequest);
      expect(input.metadata).toBeDefined();
      if (input.metadata) {
        expect(input.metadata.his_transaction_id).toBe('HIS-TXN-2024-001');
        expect(input.metadata.raw_patient).toBeDefined();
        expect(input.metadata.raw_visit).toBeDefined();
        expect(input.metadata.raw_diagnoses).toBeDefined();
        expect(input.metadata.raw_orders).toBeDefined();
      }
    });
  });

  describe('toHisResponse', () => {
    it('should convert engine result to HIS response', () => {
      const engineResult: BatchEvaluationResult = {
        transaction_id: 'txn_001',
        results: [
          {
            transaction_id: 'txn_001',
            rule_id: 'RULE-001',
            version: '1.0.0',
            result: 'accept',
            reason_code: 'OK',
            message: '通过',
            evaluated_at: '2024-01-15T10:00:00Z',
          },
          {
            transaction_id: 'txn_001',
            rule_id: 'RULE-002',
            version: '1.0.0',
            result: 'review',
            reason_code: 'REVIEW_REQUIRED',
            message: '需要审核',
            evaluated_at: '2024-01-15T10:00:00Z',
          },
        ],
        summary: {
          total: 2,
          accept: 1,
          reject: 0,
          review: 1,
          final_decision: 'review',
        },
      };

      const response = hisStub.toHisResponse(engineResult, sampleHisRequest);

      expect(response).toBeDefined();
      expect(response.transaction_id).toBe('txn_001');
      expect(response.his_transaction_id).toBe('HIS-TXN-2024-001');
      expect(response.success).toBe(true);
      expect(response.final_decision).toBe('review');
      expect(response.results).toHaveLength(2);
      expect(response.decision_summary.total_rules).toBe(2);
      expect(response.decision_summary.accept_count).toBe(1);
      expect(response.decision_summary.review_count).toBe(1);
    });

    it('should generate review message for review decision', () => {
      const engineResult: BatchEvaluationResult = {
        transaction_id: 'txn_001',
        results: [
          {
            transaction_id: 'txn_001',
            rule_id: 'RULE-001',
            version: '1.0.0',
            result: 'review',
            reason_code: 'REVIEW_REQUIRED',
            message: '需要审核',
            evaluated_at: '2024-01-15T10:00:00Z',
          },
        ],
        summary: {
          total: 1,
          accept: 0,
          reject: 0,
          review: 1,
          final_decision: 'review',
        },
      };

      const response = hisStub.toHisResponse(engineResult, sampleHisRequest);

      expect(response.review_message).toBeDefined();
      expect(response.review_message).toContain('RULE-001');
    });

    it('should generate reject message for reject decision', () => {
      const engineResult: BatchEvaluationResult = {
        transaction_id: 'txn_001',
        results: [
          {
            transaction_id: 'txn_001',
            rule_id: 'RULE-001',
            version: '1.0.0',
            result: 'reject',
            reason_code: 'REJECTED',
            message: '超出医保限制',
            evaluated_at: '2024-01-15T10:00:00Z',
          },
        ],
        summary: {
          total: 1,
          accept: 0,
          reject: 1,
          review: 0,
          final_decision: 'reject',
        },
      };

      const response = hisStub.toHisResponse(engineResult, sampleHisRequest);

      expect(response.review_message).toBeDefined();
      expect(response.review_message).toContain('规则评估拒绝');
    });
  });

  describe('toErrorResponse', () => {
    it('should create error response', () => {
      const response = hisStub.toErrorResponse('引擎调用失败');

      expect(response.success).toBe(false);
      expect(response.final_decision).toBe('review');
      expect(response.error_message).toBe('引擎调用失败');
      expect(response.results).toHaveLength(0);
    });

    it('should preserve his_transaction_id', () => {
      const response = hisStub.toErrorResponse('错误', sampleHisRequest);

      expect(response.his_transaction_id).toBe('HIS-TXN-2024-001');
    });
  });

  describe('getSampleRequest', () => {
    it('should return normal sample request by default', () => {
      const request = hisStub.getSampleRequest();
      expect(request.patient.patient_id).toBe('P20240001');
    });

    it('should return normal sample request', () => {
      const request = hisStub.getSampleRequest('normal');
      expect(request.patient.patient_id).toBe('P20240001');
    });

    it('should return restricted drug sample request', () => {
      const request = hisStub.getSampleRequest('restricted_drug');
      expect(request.patient.patient_id).toBe('P20240002');
      expect(request.orders.some(o => o.drug_name?.includes('胰岛素'))).toBe(true);
    });
  });

  describe('getSampleResponse', () => {
    it('should return sample response', () => {
      const response = hisStub.getSampleResponse();
      expect(response.success).toBe(true);
      expect(response.results).toHaveLength(3);
    });
  });
});

describe('hisRequestToEvaluationInput', () => {
  it('should handle request with empty diagnoses', () => {
    const request: HisRequest = {
      ...sampleHisRequest,
      diagnoses: [],
    };
    const input = hisRequestToEvaluationInput(request);
    expect(input.data.main_diagnosis).toBeUndefined();
    expect(input.data.main_icd_code).toBeUndefined();
  });

  it('should handle request with no charges', () => {
    const request: HisRequest = {
      ...sampleHisRequest,
      charges: [],
    };
    const input = hisRequestToEvaluationInput(request);
    expect(input.data.total_charge).toBe(0);
    expect(input.data.drug_charge).toBe(0);
    expect(input.data.exam_charge).toBe(0);
  });

  it('should handle request with no orders', () => {
    const request: HisRequest = {
      ...sampleHisRequest,
      orders: [],
    };
    const input = hisRequestToEvaluationInput(request);
    expect(input.data.order_count).toBe(0);
    expect(input.data.drugs).toHaveLength(0);
  });
});

describe('evaluationResultToHisResponse', () => {
  it('should handle empty results', () => {
    const engineResult: BatchEvaluationResult = {
      transaction_id: 'txn_001',
      results: [],
      summary: {
        total: 0,
        accept: 0,
        reject: 0,
        review: 0,
        final_decision: 'accept',
      },
    };

    const response = evaluationResultToHisResponse(engineResult, sampleHisRequest);

    expect(response.success).toBe(true);
    expect(response.results).toHaveLength(0);
    expect(response.final_decision).toBe('accept');
    expect(response.review_message).toBeUndefined();
  });

  it('should handle all accept results', () => {
    const engineResult: BatchEvaluationResult = {
      transaction_id: 'txn_001',
      results: [
        {
          transaction_id: 'txn_001',
          rule_id: 'RULE-001',
          version: '1.0.0',
          result: 'accept',
          reason_code: 'OK',
          message: '通过',
          evaluated_at: '2024-01-15T10:00:00Z',
        },
      ],
      summary: {
        total: 1,
        accept: 1,
        reject: 0,
        review: 0,
        final_decision: 'accept',
      },
    };

    const response = evaluationResultToHisResponse(engineResult, sampleHisRequest);

    expect(response.final_decision).toBe('accept');
    expect(response.review_message).toBeUndefined();
  });
});

describe('createHisErrorResponse', () => {
  it('should create error response with default transaction_id', () => {
    const response = createHisErrorResponse('测试错误');

    expect(response.success).toBe(false);
    expect(response.error_message).toBe('测试错误');
    expect(response.transaction_id).toMatch(/^err_/);
  });

  it('should create error response with his request info', () => {
    const response = createHisErrorResponse('测试错误', sampleHisRequest);

    expect(response.his_transaction_id).toBe('HIS-TXN-2024-001');
  });
});