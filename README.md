# 医疗规则服务化中间件

**Medical Rule Middleware** — 医保/药品/审核规则的解耦引擎

## 产品定位

医院信息科零厂商介入自主完成规则配置 → 热更新 → HIS 验证 → 全程审计的规则服务化中间件。

## 目标用户

- **医院信息科工程师**：自主配置规则、热更新生效、零厂商介入
- **医保办审核员**：审核结果可解释、差异归因清晰
- **医务部质控专员**：规则冲突时会签与复议
- **临床科室**：规则变化有通知、不影响诊疗

## 核心功能

### 规则 DSL（JSON Schema + 自定义函数）

- `rule_id` / `version` / `category` / `effective_date`
- `conditions`：field / operator / value，支持 in / not_in / eq / gt / lt / regex 等
- `actions`：reject / accept / review + 原因码 + 消息
- `audit`：require_manual_review / reviewer_role

### 规则引擎运行时

- **热更新**：规则包动态加载，无需进程重启
- **版本管理**：多版本并存，支持回滚与版本对比
- **冲突检测**：同一字段多条规则触发时报错
- **评估调度**：按优先级排序执行

### HIS Adapter

- REST API 网关（Node.js + Python FastAPI）
- 降级兜底机制（规则不可用时返回结构化降级结果）
- Webhook / SSE 实时推送规则变更

### 审计链

- 每次评估生成结构化审计日志（audit_id / rule_id / version / context / result / timestamp / operator）
- 日志归档（gzip 压缩 + 过期删除）
- 规则变更审计（who changed what, when, previous version）

### 规则沙箱

- 离线验证规则正确性（使用脱敏样例数据）
- 批量模拟执行 + 评估报告生成
- 边界条件测试（空值、极值、异常值）

## 技术栈

| 层级 | 技术 |
|------|------|
| API 网关 | Node.js / TypeScript + Express |
| 规则引擎 | Node.js / TypeScript |
| 分析服务 | Python FastAPI + Pydantic |
| 持久化 | SQLite + JSON 文件 |
| 测试 | Jest + pytest |

## 快速开始

### 安装依赖

```bash
# Node.js 依赖
npm install

# Python 依赖
pip install -r requirements.txt
```

### 启动服务

```bash
# Node.js API 服务
npm run dev

# Python FastAPI 后端
cd python-backend && uvicorn server:app --reload --port 8000
```

### 运行测试

```bash
# Node.js 测试
npm test

# Python 测试
cd python-backend && pytest
```

## 目录结构

```
medical-rule-middleware/
├── src/
│   ├── dsl/           # 规则 DSL（schema/parser/validator/serializer）
│   ├── engine/        # 规则引擎运行时（runtime/hotreload/evaluator/version-manager）
│   ├── adapter/       # HIS Adapter（api/his-stub/fallback/webhook）
│   ├── audit/         # 审计链（logger/archiver/audit-api/rule-change-logger）
│   └── sandbox/       # 规则沙箱（simulator/reporter/offline-validator）
├── python-backend/    # Python FastAPI 分析服务
├── data/             # 示例规则包与演示数据
├── tests/            # 测试文件
└── README.md         # 本文件
```

## 示例规则包

示例规则包位于 `data/sample-rule-package.json`，包含：

- 医保限制药品规则（3-5 条）
- DRG 分组辅助规则（2-3 条）
- 合理用药规则（药品相互作用禁忌）

## 适用场景

1. **医保局发布新规则后**：信息科导入规则包，热更新生效，HIS 调用验证
2. **规则冲突排查**：系统自动检测同一字段的多条规则冲突，生成报告
3. **飞检准备**：导出合规格式审计报告，满足"操作可追溯"要求
4. **规则变更演练**：在沙箱中模拟规则变更对现有业务的影响

## 数据格式

### 输入示例

```json
{
  "patient_id": "<PATIENT_ID>",
  "diagnosis_codes": ["J06.901"],
  "drug_codes": ["医保目录内药品编码"],
  "surgery_codes": [],
  "context": {
    "department": "门诊",
    "attending_physician": "<PHYSICIAN_NAME>"
  }
}
```

### 输出示例

```json
{
  "result": "reject",
  "reason_code": "INSURANCE_RESTRICTED_DRUG",
  "message": "该药品在当前诊断下不符合医保报销条件",
  "rule_id": "insurance-restricted-drug-001",
  "rule_version": "1.2.0",
  "audit_id": "AUD-20260526-001"
}
```

## 许可证

MIT License

---

## 支持作者

如果您觉得这个项目对您有帮助，欢迎打赏支持！
Wechat:gdgdmp
![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| 币种 | 地址 |
|------|------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
