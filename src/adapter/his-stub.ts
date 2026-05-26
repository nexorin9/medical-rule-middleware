/**
 * HIS 适配器桩 (HIS Adapter Stub)
 * 模拟 HIS 系统的请求格式与响应处理
 * 将 HIS JSON 转换为引擎入参，将引擎结果转换为 HIS 期望格式
 */

import { EvaluationInput, BatchEvaluationResult } from '../engine/index';
import { EvaluationResult } from '../dsl/schema';

// ============================================
// HIS 请求格式定义
// ============================================

/**
 * HIS 病人信息
 */
export interface HisPatient {
  patient_id: string;           // 病人ID
  name: string;                // 姓名（脱敏显示如：张三）
  id_card?: string;            // 身份证号（脱敏）
  insurance_type?: string;     // 医保类型：urban_employee/urban_resident/rural_cooperative/self_pay
  insurance_no?: string;        // 医保编号
  age?: number;                // 年龄
  gender?: string;             // 性别：male/female
}

/**
 * HIS 就诊信息
 */
export interface HisVisit {
  visit_id: string;            // 就诊ID
  visit_date: string;          // 就诊日期 ISO格式
  visit_type: string;          // 就诊类型：outpatient/emergency/inpatient
  department: string;          // 科室
  doctor: string;             // 医生
  ward?: string;               // 病区（住院）
  bed_no?: string;             // 床位（住院）
}

/**
 * HIS 诊断信息
 */
export interface HisDiagnosis {
  diagnosis_type: string;      // 诊断类型：main/secondary
  icd_code?: string;           // ICD编码
  diagnosis_name: string;      // 诊断名称
  diagnosis_date?: string;     // 诊断日期
}

/**
 * HIS 费用明细
 */
export interface HisChargeItem {
  item_id: string;             // 项目ID
  item_name: string;           // 项目名称
  item_type: string;           // 项目类型：drug/examination/lab/procedure/material/service
  quantity?: number;           // 数量
  unit_price: number;         // 单价
  total_amount: number;        // 总金额
  insurance_category?: string; // 医保目录类别
  reimbursement_ratio?: number; // 报销比例（0-1）
}

/**
 * HIS 医嘱信息
 */
export interface HisOrder {
  order_id: string;            // 医嘱ID
  order_type: string;           // 医嘱类型：prescription/lab_order/examination_order/order_group
  drug_name?: string;           // 药品名称（处方类）
  drug_spec?: string;           // 药品规格
  dosage?: string;              // 剂量
  dosage_unit?: string;        // 剂量单位
  frequency?: string;          // 频率
  route?: string;              // 给药途径
  quantity?: number;            // 数量
  department?: string;          // 开嘱科室
  doctor?: string;              // 开嘱医生
  order_time?: string;          // 医嘱时间
}

/**
 * HIS 完整请求格式
 */
export interface HisRequest {
  transaction_id?: string;      // 交易ID（用于追踪）
  patient: HisPatient;          // 病人信息
  visit: HisVisit;             // 就诊信息
  diagnoses: HisDiagnosis[];   // 诊断列表
  orders: HisOrder[];           // 医嘱列表
  charges: HisChargeItem[];    // 费用明细
  operator: string;            // 操作人
  request_time?: string;       // 请求时间
  /** 扩展字段，用于兼容不同HIS系统的自定义字段 */
  [key: string]: any;
}

// ============================================
// HIS 响应格式定义
// ============================================

/**
 * HIS 评估结果项
 */
export interface HisResultItem {
  rule_id: string;
  rule_version: string;
  decision: 'accept' | 'reject' | 'review';
  reason_code: string;
  reason_message: string;
  rule_name?: string;
  rule_category?: string;
}

/**
 * HIS 响应格式
 */
export interface HisResponse {
  transaction_id: string;      // 交易ID
  his_transaction_id?: string; // HIS系统交易ID
  success: boolean;            // 请求是否成功
  evaluation_time: string;     // 评估时间 ISO格式
  final_decision: 'accept' | 'reject' | 'review';
  decision_summary: {
    total_rules: number;
    accept_count: number;
    reject_count: number;
    review_count: number;
  };
  results: HisResultItem[];
  /** 需要人工审核时给出提示 */
  review_message?: string;
  /** 错误信息 */
  error_message?: string;
  /** 扩展信息 */
  metadata?: Record<string, any>;
}

// ============================================
// HIS 适配器桩实现
// ============================================

/**
 * 将 HIS 请求转换为规则引擎输入
 */
export function hisRequestToEvaluationInput(hisRequest: HisRequest): EvaluationInput {
  // 构建基础数据对象（包含HIS关键字段供规则条件匹配）
  const data: Record<string, any> = {
    // 病人信息
    patient_id: hisRequest.patient.patient_id,
    patient_name: hisRequest.patient.name,
    insurance_type: hisRequest.patient.insurance_type,
    age: hisRequest.patient.age,
    gender: hisRequest.patient.gender,

    // 就诊信息
    visit_id: hisRequest.visit.visit_id,
    visit_type: hisRequest.visit.visit_type,
    department: hisRequest.visit.department,
    doctor: hisRequest.visit.doctor,

    // 诊断信息
    diagnoses: hisRequest.diagnoses.map(d => ({
      type: d.diagnosis_type,
      icd_code: d.icd_code,
      name: d.diagnosis_name
    })),
    main_diagnosis: hisRequest.diagnoses.find(d => d.diagnosis_type === 'main')?.diagnosis_name,
    main_icd_code: hisRequest.diagnoses.find(d => d.diagnosis_type === 'main')?.icd_code,

    // 费用信息
    total_charge: hisRequest.charges.reduce((sum, c) => sum + c.total_amount, 0),
    charge_items: hisRequest.charges.length,
    drug_charge: hisRequest.charges
      .filter(c => c.item_type === 'drug')
      .reduce((sum, c) => sum + c.total_amount, 0),
    exam_charge: hisRequest.charges
      .filter(c => c.item_type === 'examination' || c.item_type === 'lab')
      .reduce((sum, c) => sum + c.total_amount, 0),

    // 医嘱信息
    order_count: hisRequest.orders.length,
    order_types: [...new Set(hisRequest.orders.map(o => o.order_type))],
    drugs: hisRequest.orders
      .filter(o => o.order_type === 'prescription')
      .map(o => ({
        name: o.drug_name,
        spec: o.drug_spec,
        dosage: o.dosage,
        quantity: o.quantity
      })),

    // 时间
    visit_date: hisRequest.visit.visit_date,
  };

  // 构建metadata，包含完整原始数据供审计使用
  const metadata: Record<string, any> = {
    his_transaction_id: hisRequest.transaction_id,
    request_time: hisRequest.request_time || new Date().toISOString(),
    raw_patient: {
      patient_id: hisRequest.patient.patient_id,
      name: hisRequest.patient.name,
      insurance_type: hisRequest.patient.insurance_type,
    },
    raw_visit: hisRequest.visit,
    raw_diagnoses: hisRequest.diagnoses,
    raw_orders: hisRequest.orders,
    raw_charges: hisRequest.charges,
  };

  return {
    data,
    metadata,
    patient_id: hisRequest.patient.patient_id,
    visit_id: hisRequest.visit.visit_id,
    operator: hisRequest.operator,
  };
}

/**
 * 将规则引擎结果转换为 HIS 响应格式
 */
export function evaluationResultToHisResponse(
  engineResult: BatchEvaluationResult,
  hisRequest: HisRequest
): HisResponse {
  const resultItems: HisResultItem[] = engineResult.results.map((r: EvaluationResult) => ({
    rule_id: r.rule_id,
    rule_version: r.version,
    decision: r.result,
    reason_code: r.reason_code,
    reason_message: r.message,
  }));

  // 生成需要审核时的提示信息
  let reviewMessage: string | undefined;
  if (engineResult.summary.final_decision === 'review') {
    const reviewRules = engineResult.results
      .filter(r => r.result === 'review')
      .map(r => r.rule_id)
      .join(', ');
    reviewMessage = `以下规则需要人工审核：${reviewRules}。请登录规则管理平台进行人工复核。`;
  } else if (engineResult.summary.final_decision === 'reject') {
    const rejectRules = engineResult.results
      .filter(r => r.result === 'reject')
      .map(r => `${r.rule_id}: ${r.message}`)
      .join('；');
    reviewMessage = `规则评估拒绝：${rejectRules}。如有问题请联系医保办。`;
  }

  return {
    transaction_id: engineResult.transaction_id,
    his_transaction_id: hisRequest.transaction_id,
    success: true,
    evaluation_time: new Date().toISOString(),
    final_decision: engineResult.summary.final_decision,
    decision_summary: {
      total_rules: engineResult.summary.total,
      accept_count: engineResult.summary.accept,
      reject_count: engineResult.summary.reject,
      review_count: engineResult.summary.review,
    },
    results: resultItems,
    review_message: reviewMessage,
    metadata: {
      evaluated_rules: engineResult.summary.total,
      evaluation_version: '1.0.0',
    },
  };
}

/**
 * 创建错误响应
 */
export function createHisErrorResponse(
  error: string,
  hisRequest?: HisRequest
): HisResponse {
  return {
    transaction_id: `err_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    his_transaction_id: hisRequest?.transaction_id,
    success: false,
    evaluation_time: new Date().toISOString(),
    final_decision: 'review', // 错误时默认返回review，需人工确认
    decision_summary: {
      total_rules: 0,
      accept_count: 0,
      reject_count: 0,
      review_count: 0,
    },
    results: [],
    error_message: error,
  };
}

// ============================================
// 示例脱敏数据
// ============================================

/**
 * 示例 HIS 请求（脱敏数据）
 */
export const sampleHisRequest: HisRequest = {
  transaction_id: 'HIS-TXN-2024-001',
  patient: {
    patient_id: 'P20240001',
    name: '张某某',
    id_card: '310101********1234',
    insurance_type: 'urban_employee',
    insurance_no: 'SH31010120240001',
    age: 45,
    gender: 'male',
  },
  visit: {
    visit_id: 'V2024001001',
    visit_date: '2024-01-15T09:30:00Z',
    visit_type: 'outpatient',
    department: '心内科',
    doctor: '李医生',
  },
  diagnoses: [
    {
      diagnosis_type: 'main',
      icd_code: 'I10.x00',
      diagnosis_name: '原发性高血压',
      diagnosis_date: '2024-01-15',
    },
    {
      diagnosis_type: 'secondary',
      icd_code: 'E11.900',
      diagnosis_name: '2型糖尿病',
      diagnosis_date: '2024-01-15',
    },
  ],
  orders: [
    {
      order_id: 'ORD2024001001',
      order_type: 'prescription',
      drug_name: '硝苯地平控释片',
      drug_spec: '30mg*7片',
      dosage: '30mg',
      dosage_unit: 'mg',
      frequency: 'QD',
      route: '口服',
      quantity: 2,
      department: '心内科',
      doctor: '李医生',
      order_time: '2024-01-15T09:35:00Z',
    },
    {
      order_id: 'ORD2024001002',
      order_type: 'prescription',
      drug_name: '二甲双胍片',
      drug_spec: '0.5g*20片',
      dosage: '0.5g',
      dosage_unit: 'g',
      frequency: 'BID',
      route: '口服',
      quantity: 3,
      department: '心内科',
      doctor: '李医生',
      order_time: '2024-01-15T09:36:00Z',
    },
    {
      order_id: 'ORD2024001003',
      order_type: 'lab_order',
      drug_name: '空腹血糖',
      order_time: '2024-01-15T09:37:00Z',
    },
  ],
  charges: [
    {
      item_id: 'C001',
      item_name: '硝苯地平控释片',
      item_type: 'drug',
      quantity: 2,
      unit_price: 25.50,
      total_amount: 51.00,
      insurance_category: '甲类',
      reimbursement_ratio: 0.85,
    },
    {
      item_id: 'C002',
      item_name: '二甲双胍片',
      item_type: 'drug',
      quantity: 3,
      unit_price: 18.00,
      total_amount: 54.00,
      insurance_category: '甲类',
      reimbursement_ratio: 0.85,
    },
    {
      item_id: 'C003',
      item_name: '空腹血糖测定',
      item_type: 'lab',
      unit_price: 10.00,
      total_amount: 10.00,
      insurance_category: '甲类',
      reimbursement_ratio: 0.85,
    },
  ],
  operator: '系统管理员',
  request_time: '2024-01-15T09:40:00Z',
};

/**
 * 示例 HIS 请求（门诊处方，带医保限制药品场景）
 */
export const sampleHisRequestWithRestrictedDrug: HisRequest = {
  transaction_id: 'HIS-TXN-2024-002',
  patient: {
    patient_id: 'P20240002',
    name: '王某某',
    insurance_type: 'urban_employee',
    insurance_no: 'SH31010120240002',
    age: 58,
    gender: 'female',
  },
  visit: {
    visit_id: 'V2024001002',
    visit_date: '2024-01-15T10:00:00Z',
    visit_type: 'outpatient',
    department: '内分泌科',
    doctor: '赵医生',
  },
  diagnoses: [
    {
      diagnosis_type: 'main',
      icd_code: 'E11.601',
      diagnosis_name: '2型糖尿病伴有多个并发症',
      diagnosis_date: '2024-01-15',
    },
  ],
  orders: [
    {
      order_id: 'ORD2024002001',
      order_type: 'prescription',
      drug_name: '甘精胰岛素注射液',
      drug_spec: '300IU/3ml',
      dosage: '20IU',
      dosage_unit: 'IU',
      frequency: 'QN',
      route: '皮下注射',
      quantity: 2,
      department: '内分泌科',
      doctor: '赵医生',
      order_time: '2024-01-15T10:05:00Z',
    },
    {
      order_id: 'ORD2024002002',
      order_type: 'prescription',
      drug_name: '精蛋白生物合成人胰岛素注射液',
      drug_spec: '300IU/3ml',
      dosage: '12IU',
      dosage_unit: 'IU',
      frequency: 'BID',
      route: '皮下注射',
      quantity: 2,
      department: '内分泌科',
      doctor: '赵医生',
      order_time: '2024-01-15T10:06:00Z',
    },
  ],
  charges: [
    {
      item_id: 'C101',
      item_name: '甘精胰岛素注射液',
      item_type: 'drug',
      quantity: 2,
      unit_price: 145.00,
      total_amount: 290.00,
      insurance_category: '乙类',
      reimbursement_ratio: 0.80,
    },
    {
      item_id: 'C102',
      item_name: '精蛋白生物合成人胰岛素注射液',
      item_type: 'drug',
      quantity: 2,
      unit_price: 65.00,
      total_amount: 130.00,
      insurance_category: '乙类',
      reimbursement_ratio: 0.80,
    },
  ],
  operator: '赵医生',
  request_time: '2024-01-15T10:10:00Z',
};

/**
 * 示例 HIS 响应
 */
export const sampleHisResponse: HisResponse = {
  transaction_id: 'txn_20240115_001',
  his_transaction_id: 'HIS-TXN-2024-001',
  success: true,
  evaluation_time: '2024-01-15T09:40:01Z',
  final_decision: 'accept',
  decision_summary: {
    total_rules: 3,
    accept_count: 2,
    reject_count: 0,
    review_count: 1,
  },
  results: [
    {
      rule_id: 'DRUG-DOSAGE-001',
      rule_version: '1.0.0',
      decision: 'accept',
      reason_code: 'DOSAGE_NORMAL',
      reason_message: '药品剂量在合理范围内',
    },
    {
      rule_id: 'INSURANCE-LIMIT-001',
      rule_version: '1.0.0',
      decision: 'review',
      reason_code: 'INSURANCE_REVIEW_REQUIRED',
      reason_message: '超出医保单次开药限量，需人工审核',
      rule_name: '医保单次开药限量规则',
      rule_category: 'medical_insurance',
    },
    {
      rule_id: 'DRUG-INTERACTION-001',
      rule_version: '1.0.0',
      decision: 'accept',
      reason_code: 'NO_INTERACTION',
      reason_message: '未检测到药品相互作用',
    },
  ],
  review_message: '以下规则需要人工审核：DRUG-DOSAGE-001。请登录规则管理平台进行人工复核。',
};

// ============================================
// HIS 适配器桩类
// ============================================

export interface HisStubConfig {
  /** 是否启用模拟模式（不真实调用引擎） */
  mockMode?: boolean;
  /** 模拟延迟（毫秒） */
  mockDelay?: number;
  /** 模拟评估结果 */
  mockResult?: 'accept' | 'reject' | 'review';
}

/**
 * HIS 适配器桩
 * 提供 HIS 请求解析、响应转换功能
 */
export class HisStub {
  private config: HisStubConfig;

  constructor(config: HisStubConfig = {}) {
    this.config = {
      mockMode: config.mockMode ?? false,
      mockDelay: config.mockDelay ?? 100,
      mockResult: config.mockResult ?? 'review',
    };
  }

  /**
   * 解析 HIS 请求
   */
  parseRequest(request: unknown): HisRequest {
    if (!request || typeof request !== 'object') {
      throw new Error('无效的HIS请求格式');
    }

    const req = request as HisRequest;

    // 必填字段校验
    if (!req.patient) {
      throw new Error('缺少病人信息');
    }
    if (!req.patient.patient_id) {
      throw new Error('缺少病人ID');
    }
    if (!req.visit) {
      throw new Error('缺少就诊信息');
    }
    if (!req.visit.visit_id) {
      throw new Error('缺少就诊ID');
    }

    return req;
  }

  /**
   * 转换为引擎输入
   */
  toEngineInput(hisRequest: HisRequest): EvaluationInput {
    return hisRequestToEvaluationInput(hisRequest);
  }

  /**
   * 转换为 HIS 响应
   */
  toHisResponse(engineResult: BatchEvaluationResult, hisRequest: HisRequest): HisResponse {
    return evaluationResultToHisResponse(engineResult, hisRequest);
  }

  /**
   * 创建错误响应
   */
  toErrorResponse(error: string, hisRequest?: HisRequest): HisResponse {
    return createHisErrorResponse(error, hisRequest);
  }

  /**
   * 获取示例请求
   */
  getSampleRequest(type: 'normal' | 'restricted_drug' = 'normal'): HisRequest {
    return type === 'restricted_drug'
      ? sampleHisRequestWithRestrictedDrug
      : sampleHisRequest;
  }

  /**
   * 获取示例响应
   */
  getSampleResponse(): HisResponse {
    return { ...sampleHisResponse };
  }

  /**
   * 验证 HIS 请求完整性
   */
  validateRequest(hisRequest: HisRequest): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!hisRequest.patient) {
      errors.push('缺少病人信息');
    } else {
      if (!hisRequest.patient.patient_id) {
        errors.push('缺少病人ID');
      }
      if (!hisRequest.patient.name) {
        errors.push('缺少病人姓名');
      }
    }

    if (!hisRequest.visit) {
      errors.push('缺少就诊信息');
    } else {
      if (!hisRequest.visit.visit_id) {
        errors.push('缺少就诊ID');
      }
      if (!hisRequest.visit.visit_type) {
        errors.push('缺少就诊类型');
      }
    }

    if (!hisRequest.operator) {
      errors.push('缺少操作人');
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }
}

/**
 * 创建 HIS 适配器桩实例
 */
export function createHisStub(config?: HisStubConfig): HisStub {
  return new HisStub(config);
}

export default HisStub;