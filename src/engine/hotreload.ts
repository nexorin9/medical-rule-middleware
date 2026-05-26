import { RulePackage, parseRulePackage } from '../dsl/parser';
import { RuleEngineRuntime } from './runtime';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Version switch log entry
 */
export interface VersionSwitchLog {
  timestamp: string;
  packageId: string;
  previousVersion: string;
  newVersion: string;
  reason: string;
  operator: string;
  success: boolean;
  errorMessage?: string;
}

/**
 * Version history entry for rollback
 */
interface VersionHistoryEntry {
  version: string;
  package: RulePackage;
  timestamp: string;
}

/**
 * Hot reload configuration
 */
export interface HotReloadConfig {
  watchFile?: string;           // File path to watch for changes
  watchDir?: string;            // Directory to watch for changes
  checkIntervalMs?: number;    // Polling interval when not using fs.watch
  maxHistorySize?: number;     // Max number of versions to keep per package
  enableRollback?: boolean;    // Enable automatic rollback on failure
}

/**
 * Hot reload manager for rule packages
 */
export class HotReloadManager {
  private runtime: RuleEngineRuntime;
  private config: Required<HotReloadConfig>;
  private versionHistory: Map<string, VersionHistoryEntry[]> = new Map();
  private switchLogs: VersionSwitchLog[] = [];
  private fileWatcher?: fs.FSWatcher;
  private pollTimer?: NodeJS.Timeout;
  private isReloading: boolean = false;

  constructor(runtime: RuleEngineRuntime, config: HotReloadConfig = {}) {
    this.runtime = runtime;

    // Set default config
    this.config = {
      watchFile: config.watchFile || '',
      watchDir: config.watchDir || '',
      checkIntervalMs: config.checkIntervalMs || 5000,
      maxHistorySize: config.maxHistorySize || 10,
      enableRollback: config.enableRollback !== false,
    };
  }

  /**
   * Initialize hot reload with file watching
   */
  startWatching(): void {
    if (this.config.watchFile) {
      this.startFileWatching(this.config.watchFile);
    } else if (this.config.watchDir) {
      this.startDirWatching(this.config.watchDir);
    } else {
      // Start polling mode
      this.startPolling();
    }
  }

  /**
   * Stop watching
   */
  stopWatching(): void {
    if (this.fileWatcher) {
      this.fileWatcher.close();
      this.fileWatcher = undefined;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  /**
   * Load or update a rule package with hot reload support
   */
  async loadOrUpdatePackage(
    packageData: RulePackage | string,
    reason: string = 'manual_update',
    operator: string = 'system'
  ): Promise<VersionSwitchLog> {
    if (this.isReloading) {
      throw new Error('Hot reload in progress, please wait');
    }

    this.isReloading = true;
    const packageId = typeof packageData === 'string'
      ? JSON.parse(packageData).package_id
      : packageData.package_id;

    const previousVersion = this.runtime.getActiveVersion(packageId) || 'none';

    // Store current version for rollback
    let rollbackVersion: string | undefined;
    let rollbackPackage: RulePackage | undefined;

    if (this.config.enableRollback && previousVersion !== 'none') {
      const currentPkg = this.runtime.getPackageVersion(packageId, previousVersion);
      if (currentPkg) {
        rollbackVersion = previousVersion;
        rollbackPackage = currentPkg;
      }
    }

    try {
      // Parse package if it's a string
      let pkg: RulePackage;
      if (typeof packageData === 'string') {
        const result = parseRulePackage(packageData);
        if (!result.success || !result.data) {
          throw new Error(`Failed to parse rule package: ${result.errors.join(', ')}`);
        }
        pkg = result.data;
      } else {
        pkg = packageData;
      }

      // Validate package structure
      if (!pkg.package_id || !pkg.version || !Array.isArray(pkg.rules)) {
        throw new Error('Invalid rule package structure');
      }

      // Atomic update: load into runtime
      await this.atomicUpdate(pkg);

      // Record version history
      this.recordVersionHistory(packageId, pkg);

      // Log successful switch
      const log: VersionSwitchLog = {
        timestamp: new Date().toISOString(),
        packageId,
        previousVersion,
        newVersion: pkg.version,
        reason,
        operator,
        success: true,
      };

      this.switchLogs.push(log);
      return log;

    } catch (error) {
      // Rollback on failure
      if (this.config.enableRollback && rollbackVersion && rollbackPackage) {
        await this.atomicUpdate(rollbackPackage);
      }

      const errorMessage = error instanceof Error ? error.message : String(error);

      const log: VersionSwitchLog = {
        timestamp: new Date().toISOString(),
        packageId,
        previousVersion,
        newVersion: 'failed',
        reason,
        operator,
        success: false,
        errorMessage,
      };

      this.switchLogs.push(log);
      throw error;

    } finally {
      this.isReloading = false;
    }
  }

  /**
   * Perform atomic update of a rule package
   * Ensures no intermediate states are visible during update
   */
  private async atomicUpdate(pkg: RulePackage): Promise<void> {
    // Validate package integrity before loading
    if (!pkg.package_id || !pkg.version || !Array.isArray(pkg.rules)) {
      throw new Error('Invalid package structure: missing required fields');
    }

    // Check for rule_id uniqueness within package
    const ruleIds = new Set<string>();
    for (const rule of pkg.rules) {
      if (!rule.rule_id) {
        throw new Error('Invalid rule: missing rule_id');
      }
      if (ruleIds.has(rule.rule_id)) {
        throw new Error(`Duplicate rule_id in package: ${rule.rule_id}`);
      }
      ruleIds.add(rule.rule_id);
    }

    // Load package into runtime (atomic operation)
    this.runtime.loadPackageFromObject(pkg);
  }

  /**
   * Record version history for a package
   */
  private recordVersionHistory(packageId: string, pkg: RulePackage): void {
    if (!this.versionHistory.has(packageId)) {
      this.versionHistory.set(packageId, []);
    }

    const history = this.versionHistory.get(packageId)!;

    history.push({
      version: pkg.version,
      package: pkg,
      timestamp: new Date().toISOString(),
    });

    // Trim history to max size
    while (history.length > this.config.maxHistorySize) {
      history.shift();
    }
  }

  /**
   * Get version history for a package
   */
  getVersionHistory(packageId: string): Array<{ version: string; timestamp: string }> {
    const history = this.versionHistory.get(packageId) || [];
    return history.map(entry => ({
      version: entry.version,
      timestamp: entry.timestamp,
    }));
  }

  /**
   * Rollback to a specific version
   */
  async rollbackToVersion(
    packageId: string,
    version: string,
    reason: string = 'manual_rollback',
    operator: string = 'system'
  ): Promise<VersionSwitchLog> {
    const history = this.versionHistory.get(packageId) || [];
    const entry = history.find(h => h.version === version);

    if (!entry) {
      throw new Error(`Version ${version} not found in history for package ${packageId}`);
    }

    const previousVersion = this.runtime.getActiveVersion(packageId) || 'none';

    try {
      await this.atomicUpdate(entry.package);

      // Record new version history entry (don't duplicate)
      this.recordVersionHistory(packageId, entry.package);

      const log: VersionSwitchLog = {
        timestamp: new Date().toISOString(),
        packageId,
        previousVersion,
        newVersion: version,
        reason: `rollback: ${reason}`,
        operator,
        success: true,
      };

      this.switchLogs.push(log);
      return log;

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);

      const log: VersionSwitchLog = {
        timestamp: new Date().toISOString(),
        packageId,
        previousVersion,
        newVersion: 'rollback_failed',
        reason: `rollback: ${reason}`,
        operator,
        success: false,
        errorMessage,
      };

      this.switchLogs.push(log);
      throw error;
    }
  }

  /**
   * Get switch logs
   */
  getSwitchLogs(): VersionSwitchLog[] {
    return [...this.switchLogs];
  }

  /**
   * Get switch logs for a specific package
   */
  getSwitchLogsForPackage(packageId: string): VersionSwitchLog[] {
    return this.switchLogs.filter(log => log.packageId === packageId);
  }

  /**
   * Clear switch logs
   */
  clearSwitchLogs(): void {
    this.switchLogs = [];
  }

  /**
   * Start file watching
   */
  private startFileWatching(filePath: string): void {
    let lastContent: string | undefined;

    try {
      if (fs.existsSync(filePath)) {
        lastContent = fs.readFileSync(filePath, 'utf-8');
      }
    } catch {
      // Ignore read errors
    }

    this.fileWatcher = fs.watch(filePath, (eventType) => {
      if (eventType === 'change') {
        this.handleFileChange(filePath, lastContent);
      }
    });
  }

  /**
   * Start directory watching
   */
  private startDirWatching(dirPath: string): void {
    this.fileWatcher = fs.watch(dirPath, { recursive: true }, (eventType, filename) => {
      if (filename && (filename.endsWith('.json') || filename.endsWith('.rules'))) {
        this.handleFileChange(path.join(dirPath, filename));
      }
    });
  }

  /**
   * Start polling mode
   */
  private startPolling(): void {
    this.pollTimer = setInterval(() => {
      // Polling implementation - subclasses or users can override
    }, this.config.checkIntervalMs);
  }

  /**
   * Handle file change event
   */
  private handleFileChange(filePath: string, previousContent?: string): void {
    try {
      // Re-read the file
      const content = fs.readFileSync(filePath, 'utf-8');

      // Skip if content hasn't changed
      if (previousContent && content === previousContent) {
        return;
      }

      // Parse and load the updated package
      const result = parseRulePackage(content);
      if (result.success && result.data) {
        this.loadOrUpdatePackage(result.data, `file_change: ${filePath}`, 'watcher');
      }
    } catch (error) {
      console.error(`Failed to handle file change for ${filePath}:`, error);
    }
  }

  /**
   * Check if hot reload is currently in progress
   */
  isReloadInProgress(): boolean {
    return this.isReloading;
  }

  /**
   * Get current active versions for all packages
   */
  getActiveVersions(): Map<string, string> {
    const packageIds = this.runtime.getLoadedPackageIds();
    const versions = new Map<string, string>();

    for (const packageId of packageIds) {
      const version = this.runtime.getActiveVersion(packageId);
      if (version) {
        versions.set(packageId, version);
      }
    }

    return versions;
  }
}

/**
 * Factory function to create hot reload manager with file watching
 */
export function createHotReloadManager(
  runtime: RuleEngineRuntime,
  filePath: string,
  config?: Partial<HotReloadConfig>
): HotReloadManager {
  const manager = new HotReloadManager(runtime, {
    ...config,
    watchFile: filePath,
  });
  return manager;
}

/**
 * Factory function to create hot reload manager with directory watching
 */
export function createHotReloadManagerForDir(
  runtime: RuleEngineRuntime,
  dirPath: string,
  config?: Partial<HotReloadConfig>
): HotReloadManager {
  const manager = new HotReloadManager(runtime, {
    ...config,
    watchDir: dirPath,
  });
  return manager;
}