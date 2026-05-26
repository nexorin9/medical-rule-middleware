/**
 * 医疗规则 DSL JSON Schema 定义
 * 规则描述语言：用于医保/药品/审核规则的解耦引擎
 */

export interface Condition {
  field: string;
  operator: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'not_in' | 'regex' | 'contains';
  value: string | number | boolean | string[] | number[];
}

export interface Action {
  type: 'accept' | 'reject' | 'review';
  reason_code: string;
  message: string;
}

export interface Audit {
  require_manual_review: boolean;
  reviewer_role?: string;
}

export interface Rule {
  rule_id: string;
  version: string;
  category: 'medical_insurance' | 'drug' | 'audit' | 'drg' | 'clinical';
  effective_date: string;
  expiration_date?: string;
  name?: string;
  description?: string;
  conditions: Condition[];
  condition_logic?: 'AND' | 'OR';
  actions: Action[];
  audit?: Audit;
  priority?: number;
  mutually_exclusive?: boolean;
  tags?: string[];
}

export const ConditionOperators = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'not_in', 'regex', 'contains'] as const;
export const ActionTypes = ['accept', 'reject', 'review'] as const;
export const RuleCategories = ['medical_insurance', 'drug', 'audit', 'drg', 'clinical'] as const;

/**
 * 规则 DSL JSON Schema（用于校验规则包格式）
 */
export const ruleSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  type: 'object',
  required: ['rule_id', 'version', 'category', 'effective_date', 'conditions', 'actions'],
  properties: {
    rule_id: {
      type: 'string',
      pattern: '^[A-Z0-9_-]+$',
      description: '规则唯一标识，大写字母/数字/下划线/连字符'
    },
    version: {
      type: 'string',
      pattern: '^\\d+\\.\\d+\\.\\d+$',
      description: '语义版本号，如 1.0.0'
    },
    category: {
      type: 'string',
      enum: ['medical_insurance', 'drug', 'audit', 'drg', 'clinical']
    },
    effective_date: {
      type: 'string',
      format: 'date',
      description: '规则生效日期'
    },
    expiration_date: {
      type: 'string',
      format: 'date',
      description: '规则失效日期（可选）'
    },
    name: {
      type: 'string',
      minLength: 1,
      maxLength: 200
    },
    description: {
      type: 'string',
      maxLength: 1000
    },
    conditions: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['field', 'operator', 'value'],
        properties: {
          field: { type: 'string' },
          operator: {
            type: 'string',
            enum: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'not_in', 'regex', 'contains']
          },
          value: {
            oneOf: [
              { type: 'string' },
              { type: 'number' },
              { type: 'boolean' },
              { type: 'array', items: { oneOf: [{ type: 'string' }, { type: 'number' }] } }
            ]
          }
        }
      }
    },
    condition_logic: {
      type: 'string',
      enum: ['AND', 'OR'],
      default: 'AND'
    },
    actions: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['type', 'reason_code', 'message'],
        properties: {
          type: {
            type: 'string',
            enum: ['accept', 'reject', 'review']
          },
          reason_code: {
            type: 'string',
            pattern: '^[A-Z0-9_-]+$'
          },
          message: {
            type: 'string',
            maxLength: 500
          }
        }
      }
    },
    audit: {
      type: 'object',
      properties: {
        require_manual_review: { type: 'boolean' },
        reviewer_role: { type: 'string' }
      }
    },
    priority: {
      type: 'integer',
      minimum: 0,
      maximum: 100,
      default: 50
    },
    mutually_exclusive: {
      type: 'boolean',
      default: false
    },
    tags: {
      type: 'array',
      items: { type: 'string' }
    }
  }
};

/**
 * 规则包 Schema（包含多条规则的容器）
 */
export const rulePackageSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  type: 'object',
  required: ['package_id', 'version', 'created_at', 'rules'],
  properties: {
    package_id: {
      type: 'string',
      pattern: '^[A-Z0-9_-]+$'
    },
    version: {
      type: 'string',
      pattern: '^\\d+\\.\\d+\\.\\d+$'
    },
    created_at: {
      type: 'string',
      format: 'date-time'
    },
    created_by: {
      type: 'string'
    },
    rules: {
      type: 'array',
      minItems: 1,
      items: { $ref: '#/definitions/Rule' }
    }
  },
  definitions: {
    Rule: ruleSchema
  }
};

/**
 * 评估上下文 Schema（规则引擎输入）
 */
export const evaluationContextSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  type: 'object',
  required: ['transaction_id', 'timestamp', 'data'],
  properties: {
    transaction_id: {
      type: 'string'
    },
    timestamp: {
      type: 'string',
      format: 'date-time'
    },
    operator: {
      type: 'string'
    },
    data: {
      type: 'object',
      additionalProperties: true
    }
  }
};

/**
 * 评估结果 Schema（规则引擎输出）
 */
export interface EvaluationResult {
  transaction_id: string;
  rule_id: string;
  version: string;
  result: 'accept' | 'reject' | 'review';
  reason_code: string;
  message: string;
  evaluated_at: string;
  audit_id?: string;
}

export const evaluationResultSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  type: 'object',
  required: ['transaction_id', 'rule_id', 'version', 'result', 'reason_code', 'message', 'evaluated_at'],
  properties: {
    transaction_id: { type: 'string' },
    rule_id: { type: 'string' },
    version: { type: 'string' },
    result: { type: 'string', enum: ['accept', 'reject', 'review'] },
    reason_code: { type: 'string' },
    message: { type: 'string' },
    evaluated_at: { type: 'string', format: 'date-time' },
    audit_id: { type: 'string' }
  }
};

/**
 * 使用 JSON Schema 校验规则对象
 */
export function validateRuleSchema(rule: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!rule || typeof rule !== 'object') {
    return { valid: false, errors: ['规则对象无效'] };
  }

  const r = rule as Record<string, unknown>;

  // 必填字段检查
  const requiredFields = ['rule_id', 'version', 'category', 'effective_date', 'conditions', 'actions'];
  for (const field of requiredFields) {
    if (!(field in r) || r[field] === undefined || r[field] === null) {
      errors.push(`缺少必填字段: ${field}`);
    }
  }

  // rule_id 格式检查
  if (r.rule_id && typeof r.rule_id === 'string' && !/^[A-Z0-9_-]+$/.test(r.rule_id)) {
    errors.push('rule_id 格式错误：只允许大写字母、数字、下划线、连字符');
  }

  // version 格式检查
  if (r.version && typeof r.version === 'string' && !/^\d+\.\d+\.\d+$/.test(r.version)) {
    errors.push('version 格式错误：应为语义版本号如 1.0.0');
  }

  // category 枚举检查
  const validCategories = ['medical_insurance', 'drug', 'audit', 'drg', 'clinical'];
  if (r.category && !validCategories.includes(r.category as string)) {
    errors.push(`category 无效：可选值 ${validCategories.join(', ')}`);
  }

  // conditions 检查
  if (r.conditions) {
    if (!Array.isArray(r.conditions)) {
      errors.push('conditions 须为数组');
    } else if (r.conditions.length === 0) {
      errors.push('conditions 至少包含一条条件');
    } else {
      const validOperators = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'not_in', 'regex', 'contains'];
      r.conditions.forEach((cond: unknown, idx: number) => {
        if (!cond || typeof cond !== 'object') {
          errors.push(`conditions[${idx}] 无效`);
          return;
        }
        const c = cond as Record<string, unknown>;
        if (!c.field || typeof c.field !== 'string') {
          errors.push(`conditions[${idx}]: 缺少 field 或格式错误`);
        }
        if (!c.operator || !validOperators.includes(c.operator as string)) {
          errors.push(`conditions[${idx}]: operator 无效`);
        }
        if (!('value' in c)) {
          errors.push(`conditions[${idx}]: 缺少 value`);
        }
      });
    }
  }

  // actions 检查
  if (r.actions) {
    if (!Array.isArray(r.actions)) {
      errors.push('actions 须为数组');
    } else if (r.actions.length === 0) {
      errors.push('actions 至少包含一个动作');
    } else {
      const validActionTypes = ['accept', 'reject', 'review'];
      r.actions.forEach((act: unknown, idx: number) => {
        if (!act || typeof act !== 'object') {
          errors.push(`actions[${idx}] 无效`);
          return;
        }
        const a = act as Record<string, unknown>;
        if (!a.type || !validActionTypes.includes(a.type as string)) {
          errors.push(`actions[${idx}]: type 无效`);
        }
        if (!a.reason_code || typeof a.reason_code !== 'string') {
          errors.push(`actions[${idx}]: 缺少 reason_code 或格式错误`);
        }
        if (!a.message || typeof a.message !== 'string') {
          errors.push(`actions[${idx}]: 缺少 message`);
        }
      });
    }
  }

  // priority 范围检查
  if (r.priority !== undefined) {
    const p = r.priority as number;
    if (typeof p !== 'number' || p < 0 || p > 100) {
      errors.push('priority 须为 0-100 之间的整数');
    }
  }

  return { valid: errors.length === 0, errors };
}