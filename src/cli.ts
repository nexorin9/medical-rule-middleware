/**
 * 规则引擎 CLI 工具
 * 支持评估单条记录、批量评估、规则包管理
 */

import { createRuleEngine, RuleEngine, EvaluationInput } from './engine/index';
import * as fs from 'fs';
import * as path from 'path';

interface CliConfig {
  rulePackage?: string;
  output?: string;
  format?: 'json' | 'csv' | 'table';
  verbose?: boolean;
}

interface EvaluateCommand {
  type: 'evaluate';
  input: string;
  data?: EvaluationInput;
}

interface BatchCommand {
  type: 'batch';
  input: string;
  format?: 'json' | 'csv';
}

interface RulesCommand {
  type: 'rules';
  packageId?: string;
}

interface ReloadCommand {
  type: 'reload';
  packagePath: string;
}

interface ConflictsCommand {
  type: 'conflicts';
}

interface VersionCommand {
  type: 'version';
  ruleId: string;
}

interface RollbackCommand {
  type: 'rollback';
  ruleId: string;
  version: string;
}

interface ExportCommand {
  type: 'export';
  packageId?: string;
  output: string;
}

type Command =
  | EvaluateCommand
  | BatchCommand
  | RulesCommand
  | ReloadCommand
  | ConflictsCommand
  | VersionCommand
  | RollbackCommand
  | ExportCommand;

/**
 * 打印帮助信息
 */
function printHelp(): void {
  console.log(`
医疗规则引擎 CLI 工具

用法: rule-engine <命令> [选项]

命令:
  evaluate <input>     评估单条记录
                       input: JSON 字符串或 @filepath（从文件读取）
                       例: rule-engine evaluate '{"data":{"age":75,"diagnosis":"J15"}}'
                       例: rule-engine evaluate @./test-data.json

  batch <input>        批量评估
                       input: JSON 文件路径或 CSV 文件路径
                       例: rule-engine batch ./batch-input.json
                       例: rule-engine batch ./batch-input.csv

  rules [packageId]   列出当前生效规则
                       不指定 packageId 时列出所有

  reload <packagePath> 重新加载规则包
                       例: rule-engine reload ./rules/insurance.json

  conflicts           检测规则冲突

  version <ruleId>    查看规则版本历史
                       例: rule-engine version INS001

  rollback <ruleId> <version>
                       回滚规则到指定版本
                       例: rule-engine rollback INS001 1.0.0

  export [packageId]   导出规则包
                       不指定 packageId 时导出所有生效规则

全局选项:
  --format json|csv|table  输出格式（默认: json）
  --output <filepath>      输出到文件
  --verbose                显示详细输出
  --help                   显示帮助信息

示例:
  # 评估单条记录
  rule-engine evaluate '{"data":{"age":75,"diagnosis":"J15"}}'

  # 批量评估（JSON 文件）
  rule-engine batch ./test-batch.json

  # 批量评估（CSV 文件）
  rule-engine batch ./test-batch.csv

  # 查看生效规则
  rule-engine rules

  # 检测冲突
  rule-engine conflicts

  # 导出所有规则
  rule-engine export -o ./all-rules.json
`);
}

/**
 * 解析命令行参数
 */
function parseArgs(args: string[]): { command: Command; config: CliConfig } {
  const config: CliConfig = {
    format: 'json',
    verbose: false
  };

  let command: Command | null = null;
  let i = 0;

  while (i < args.length) {
    const arg = args[i];

    switch (arg) {
      case 'evaluate':
        if (i + 1 >= args.length) {
          throw new Error('evaluate 命令需要输入参数');
        }
        const input = args[++i];
        // 支持 @filepath 语法
        if (input.startsWith('@')) {
          const filePath = input.substring(1);
          const content = fs.readFileSync(filePath, 'utf-8');
          command = { type: 'evaluate', input: content };
        } else if (input.startsWith('{')) {
          command = { type: 'evaluate', input };
        } else {
          // 尝试作为文件路径
          if (fs.existsSync(input)) {
            const content = fs.readFileSync(input, 'utf-8');
            command = { type: 'evaluate', input: content };
          } else {
            command = { type: 'evaluate', input: `{"data":${input}}` };
          }
        }
        break;

      case 'batch':
        if (i + 1 >= args.length) {
          throw new Error('batch 命令需要输入文件路径');
        }
        const batchFile = args[++i];
        if (!fs.existsSync(batchFile)) {
          throw new Error(`文件不存在: ${batchFile}`);
        }
        const batchFormat = batchFile.endsWith('.csv') ? 'csv' : 'json';
        command = { type: 'batch', input: batchFile, format: batchFormat };
        break;

      case 'rules':
        command = { type: 'rules', packageId: args[i + 1] || undefined };
        if (args[i + 1] && !args[i + 1].startsWith('-')) {
          i++;
        }
        break;

      case 'reload':
        if (i + 1 >= args.length) {
          throw new Error('reload 命令需要规则包路径');
        }
        command = { type: 'reload', packagePath: args[++i] };
        break;

      case 'conflicts':
        command = { type: 'conflicts' };
        break;

      case 'version':
        if (i + 1 >= args.length) {
          throw new Error('version 命令需要 ruleId 参数');
        }
        command = { type: 'version', ruleId: args[++i] };
        break;

      case 'rollback':
        if (i + 2 >= args.length) {
          throw new Error('rollback 命令需要 ruleId 和 version 参数');
        }
        const ruleId = args[++i];
        const version = args[++i];
        command = { type: 'rollback', ruleId, version };
        break;

      case 'export':
        let pkgId: string | undefined;
        if (args[i + 1] && !args[i + 1].startsWith('-')) {
          pkgId = args[++i];
        }
        command = { type: 'export', packageId: pkgId, output: '' };
        break;

      case '--format':
      case '-f':
        if (i + 1 >= args.length) {
          throw new Error('--format 需要值');
        }
        config.format = args[++i] as 'json' | 'csv' | 'table';
        break;

      case '--output':
      case '-o':
        if (i + 1 >= args.length) {
          throw new Error('--output 需要值');
        }
        config.output = args[++i];
        break;

      case '--verbose':
      case '-v':
        config.verbose = true;
        break;

      case '--help':
      case '-h':
        printHelp();
        process.exit(0);

      default:
        if (arg.startsWith('-')) {
          throw new Error(`未知选项: ${arg}`);
        }
    }
    i++;
  }

  if (!command) {
    throw new Error('缺少命令');
  }

  return { command, config };
}

/**
 * 格式化输出
 */
function formatOutput(data: any, format: string): string {
  switch (format) {
    case 'table':
      return formatAsTable(data);
    case 'csv':
      return formatAsCsv(data);
    default:
      return JSON.stringify(data, null, 2);
  }
}

/**
 * 格式化为表格
 */
function formatAsTable(data: any): string {
  if (Array.isArray(data)) {
    if (data.length === 0) return '(empty)';

    const first = data[0];
    if (typeof first !== 'object') return String(data);

    const headers = Object.keys(first);
    const rows = data.map((item: any) =>
      headers.map(h => JSON.stringify(item[h])).join(' | ')
    );

    return [headers.join(' | '), '-'.repeat(headers.join(' | ').length), ...rows].join('\n');
  } else if (typeof data === 'object' && data !== null) {
    return Object.entries(data)
      .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
      .join('\n');
  }
  return String(data);
}

/**
 * 格式化为 CSV（仅对数组有效）
 */
function formatAsCsv(data: any): string {
  if (!Array.isArray(data) || data.length === 0) return JSON.stringify(data);

  const first = data[0];
  if (typeof first !== 'object') return JSON.stringify(data);

  const headers = Object.keys(first);
  const rows = data.map((item: any) =>
    headers.map(h => {
      const val = JSON.stringify(item[h]);
      return val.includes(',') ? `"${val}"` : val;
    }).join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

/**
 * 执行命令
 */
async function executeCommand(
  engine: RuleEngine,
  command: Command,
  config: CliConfig
): Promise<void> {
  let output: string;

  switch (command.type) {
    case 'evaluate': {
      const input = JSON.parse(command.input);
      const result = engine.evaluate(input);
      output = formatOutput(result, config.format || 'json');
      break;
    }

    case 'batch': {
      let results;
      if (command.format === 'csv') {
        results = await engine.evaluateFromCsvFile(command.input);
      } else {
        results = await engine.evaluateFromJsonFile(command.input);
      }
      output = formatOutput(results, config.format || 'json');
      break;
    }

    case 'rules': {
      const rules = engine.getActiveRules();
      if (command.packageId) {
        const pkgRules = rules.filter(r => {
          // 假设 package_id 可以从 rule 的 metadata 中获取
          return true; // 简化，实际需要从 runtime 获取
        });
        output = formatOutput(pkgRules, config.format || 'json');
      } else {
        output = formatOutput(
          rules.map(r => ({
            rule_id: r.rule_id,
            version: r.version,
            category: r.category,
            priority: r.priority,
            description: r.description
          })),
          config.format || 'json'
        );
      }
      break;
    }

    case 'reload': {
      await engine.loadPackageFromFile(command.packagePath);
      output = `规则包已重新加载: ${command.packagePath}`;
      if (config.verbose) {
        const stats = engine.getStats();
        output += `\n加载包数: ${stats.loadedPackages}, 规则数: ${stats.activeRules}`;
      }
      break;
    }

    case 'conflicts': {
      const conflicts = engine.detectConflicts();
      output = formatOutput(conflicts, config.format || 'json');
      break;
    }

    case 'version': {
      const history = engine.getVersionHistory(command.ruleId);
      output = formatOutput(history, config.format || 'json');
      break;
    }

    case 'rollback': {
      const success = engine.rollback(command.ruleId, command.version);
      output = success
        ? `已回滚规则 ${command.ruleId} 到版本 ${command.version}`
        : `回滚失败: 未找到规则 ${command.ruleId} 的版本 ${command.version}`;
      break;
    }

    case 'export': {
      if (command.packageId) {
        const json = engine.exportPackage(command.packageId);
        output = json || `未找到包: ${command.packageId}`;
      } else {
        output = engine.exportAllRules();
      }
      break;
    }

    default:
      throw new Error('未知命令');
  }

  // 输出结果
  if (config.output) {
    fs.writeFileSync(config.output, output, 'utf-8');
    console.log(`结果已写入: ${config.output}`);
  } else {
    console.log(output);
  }
}

/**
 * CLI 主入口
 */
export async function runCli(args: string[]): Promise<void> {
  try {
    const { command, config } = parseArgs(args);

    // 创建引擎实例
    const engine = createRuleEngine({
      enableVersionManager: true,
      enableConflictDetection: true
    });

    // 加载默认规则包（如果指定）
    // 注意：实际的包加载由 reload 命令处理

    await executeCommand(engine, command, config);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`错误: ${message}`);
    if (args.includes('--verbose') || args.includes('-v')) {
      console.error(error);
    }
    process.exit(1);
  }
}

// 如果直接运行此文件
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    printHelp();
    process.exit(0);
  }
  runCli(args).catch(err => {
    console.error(err);
    process.exit(1);
  });
}

export default runCli;