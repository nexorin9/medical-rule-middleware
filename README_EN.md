# Medical Rule Middleware

**Medical Rule Middleware** — Decoupled Engine for Medical Insurance / Drug / Audit Rules

## Product Positioning

A rule-as-a-service middleware enabling hospital IT departments to autonomously configure rules, hot-update, validate via HIS, and maintain full audit trails — without vendor intervention.

## Target Users

- **Hospital IT Engineers**: Self-configure rules, hot-update in production, zero vendor dependency
- **Medical Insurance Auditors**: Explainable audit results, clear difference attribution
- **Medical Quality Control Specialists**: Co-signature and review processes when rule conflicts occur
- **Clinical Departments**: Notifications on rule changes without impacting diagnosis/treatment

## Core Features

### Rule DSL (JSON Schema + Custom Functions)

- `rule_id` / `version` / `category` / `effective_date`
- `conditions`: field / operator / value, supporting in / not_in / eq / gt / lt / regex etc.
- `actions`: reject / accept / review + reason code + message
- `audit`: require_manual_review / reviewer_role

### Rule Engine Runtime

- **Hot Update**: Dynamic rule package loading without process restart
- **Version Management**: Multiple versions coexisting, rollback and version comparison supported
- **Conflict Detection**: Reports error when multiple rules trigger on the same field
- **Evaluation Scheduling**: Executes by priority order

### HIS Adapter

- REST API Gateway (Node.js + Python FastAPI)
- Fallback Mechanism: Returns structured degradation result when rules are unavailable
- Webhook / SSE for real-time rule change push notifications

### Audit Chain

- Structured audit log generated for each evaluation (audit_id / rule_id / version / context / result / timestamp / operator)
- Log Archiving (gzip compression + expiration deletion)
- Rule Change Audit (who changed what, when, previous version)

### Rule Sandbox

- Offline validation of rule correctness (using desensitized sample data)
- Batch simulation execution + evaluation report generation
- Boundary condition testing (null, extreme, abnormal values)

## Tech Stack

| Layer | Technology |
|-------|------------|
| API Gateway | Node.js / TypeScript + Express |
| Rule Engine | Node.js / TypeScript |
| Analytics Service | Python FastAPI + Pydantic |
| Persistence | SQLite + JSON files |
| Testing | Jest + pytest |

## Quick Start

### Install Dependencies

```bash
# Node.js dependencies
npm install

# Python dependencies
pip install -r requirements.txt
```

### Start Services

```bash
# Node.js API service
npm run dev

# Python FastAPI backend
cd python-backend && uvicorn server:app --reload --port 8000
```

### Run Tests

```bash
# Node.js tests
npm test

# Python tests
cd python-backend && pytest
```

## Directory Structure

```
medical-rule-middleware/
├── src/
│   ├── dsl/           # Rule DSL (schema/parser/validator/serializer)
│   ├── engine/        # Rule Engine Runtime (runtime/hotreload/evaluator/version-manager)
│   ├── adapter/       # HIS Adapter (api/his-stub/fallback/webhook)
│   ├── audit/         # Audit Chain (logger/archiver/audit-api/rule-change-logger)
│   └── sandbox/       # Rule Sandbox (simulator/reporter/offline-validator)
├── python-backend/    # Python FastAPI Analytics Service
├── data/             # Sample Rule Packages and Demo Data
├── tests/            # Test Files
└── README.md         # This file
```

## Sample Rule Package

Sample rule package is located at `data/sample-rule-package.json`, containing:

- Medical Insurance Restricted Drug Rules (3-5 rules)
- DRG Grouping Assistance Rules (2-3 rules)
- Rational Drug Use Rules (drug interaction contraindications)

## Use Cases

1. **After Medical Insurance Bureau Issues New Rules**: IT imports rule package, hot-update takes effect, HIS calls for validation
2. **Rule Conflict Investigation**: System automatically detects multiple rule conflicts on the same field, generates report
3. **Inspection Preparation**: Export compliance-formatted audit report to meet "operation traceability" requirements
4. **Rule Change Drill**: Simulate impact of rule changes on existing business in sandbox

## Data Format

### Input Example

```json
{
  "patient_id": "<PATIENT_ID>",
  "diagnosis_codes": ["J06.901"],
  "drug_codes": ["Medical insurance formulary drug code"],
  "surgery_codes": [],
  "context": {
    "department": "Outpatient",
    "attending_physician": "<PHYSICIAN_NAME>"
  }
}
```

### Output Example

```json
{
  "result": "reject",
  "reason_code": "INSURANCE_RESTRICTED_DRUG",
  "message": "This drug does not meet medical insurance reimbursement conditions under the current diagnosis",
  "rule_id": "insurance-restricted-drug-001",
  "rule_version": "1.2.0",
  "audit_id": "AUD-20260526-001"
}
```

## License

MIT License

---

## Support the Author

If you find this project helpful, feel free to buy me a coffee! ☕

![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| Chain | Address |
|-------|---------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
