import {
  HotReloadManager,
  HotReloadConfig,
  VersionSwitchLog,
  createHotReloadManager,
  createHotReloadManagerForDir,
} from './hotreload';
import { RuleEngineRuntime } from './runtime';
import { RulePackage } from '../dsl/parser';

// Helper function to create a test rule package
function createTestPackage(packageId: string, version: string): RulePackage {
  const versionParts = version.split('.');
  const paddedVersion = versionParts.length === 2 ? `${version}.0` : version;
  return {
    package_id: packageId.toUpperCase(),
    version: paddedVersion,
    created_at: new Date().toISOString(),
    rules: [
      {
        rule_id: `${packageId.toUpperCase()}_RULE1`,
        version: paddedVersion,
        category: 'medical_insurance',
        effective_date: '2024-01-01',
        conditions: [
          { field: 'amount', operator: 'gt', value: 1000 },
        ],
        actions: [
          { type: 'review', reason_code: 'HIGH_AMOUNT', message: 'High amount requires review' },
        ],
        priority: 10,
        audit: { require_manual_review: true, reviewer_role: 'senior' },
      },
    ],
  };
}

describe('HotReloadManager', () => {
  let runtime: RuleEngineRuntime;
  let manager: HotReloadManager;

  beforeEach(() => {
    runtime = new RuleEngineRuntime();
    manager = new HotReloadManager(runtime, {
      maxHistorySize: 5,
      enableRollback: true,
    });
  });

  afterEach(() => {
    manager.stopWatching();
  });

  describe('constructor', () => {
    it('should create with default config', () => {
      const m = new HotReloadManager(runtime);
      expect(m).toBeInstanceOf(HotReloadManager);
    });

    it('should create with custom config', () => {
      const config: HotReloadConfig = {
        watchFile: '/path/to/rules.json',
        checkIntervalMs: 10000,
        maxHistorySize: 20,
        enableRollback: false,
      };
      const m = new HotReloadManager(runtime, config);
      expect(m).toBeInstanceOf(HotReloadManager);
    });
  });

  describe('loadOrUpdatePackage', () => {
    it('should load a new package successfully', async () => {
      const pkg = createTestPackage('test_pkg', '1.0');

      const log = await manager.loadOrUpdatePackage(pkg, 'initial_load', 'test_user');

      expect(log.success).toBe(true);
      expect(log.packageId).toBe('TEST_PKG');
      expect(log.previousVersion).toBe('none');
      expect(log.newVersion).toBe('1.0.0');
      expect(log.operator).toBe('test_user');
      expect(log.reason).toBe('initial_load');
    });

    it('should update an existing package version', async () => {
      const pkg1 = createTestPackage('test_pkg', '1.0');
      const pkg2 = createTestPackage('test_pkg', '2.0');

      await manager.loadOrUpdatePackage(pkg1, 'initial', 'user1');
      const log = await manager.loadOrUpdatePackage(pkg2, 'update', 'user2');

      expect(log.success).toBe(true);
      expect(log.previousVersion).toBe('1.0.0');
      expect(log.newVersion).toBe('2.0.0');
    });

    it('should throw when reloading is in progress', async () => {
      const pkg = createTestPackage('test_pkg', '1.0');

      // Simulate concurrent call by directly manipulating state
      (manager as any).isReloading = true;

      await expect(
        manager.loadOrUpdatePackage(pkg, 'test', 'user')
      ).rejects.toThrow('Hot reload in progress');

      (manager as any).isReloading = false;
    });

    it('should rollback on failure when enabled', async () => {
      // Load initial version
      const pkg1 = createTestPackage('test_pkg', '1.0');
      await manager.loadOrUpdatePackage(pkg1, 'initial', 'user');

      // Try to load invalid package (missing required fields)
      const invalidPkg = {
        package_id: 'test_pkg',
        version: '2.0',
        // missing rules array
      } as any;

      await expect(
        manager.loadOrUpdatePackage(invalidPkg, 'test', 'user')
      ).rejects.toThrow();

      // Verify still on version 1.0
      expect(runtime.getActiveVersion('TEST_PKG')).toBe('1.0.0');
    });

    it('should parse JSON string input', async () => {
      const pkg = createTestPackage('json_pkg', '1.0');
      const jsonStr = JSON.stringify(pkg);

      const log = await manager.loadOrUpdatePackage(jsonStr, 'json_load', 'user');

      expect(log.success).toBe(true);
      expect(log.packageId).toBe('JSON_PKG');
    });

    it('should record switch log on failure', async () => {
      const invalidPkg = {
        package_id: 'bad_pkg',
        version: '1.0',
      } as any;

      try {
        await manager.loadOrUpdatePackage(invalidPkg, 'bad', 'user');
        fail('Should have thrown');
      } catch {
        // Expected
      }

      const logs = manager.getSwitchLogs();
      const badLog = logs.find(l => l.packageId === 'bad_pkg');
      expect(badLog).toBeDefined();
      expect(badLog?.success).toBe(false);
    });
  });

  describe('getVersionHistory', () => {
    it('should return empty array for unknown package', () => {
      const history = manager.getVersionHistory('UNKNOWN_PKG');
      expect(history).toEqual([]);
    });

    it('should record version history on package load', async () => {
      const pkg = createTestPackage('hist_pkg', '1.0');
      await manager.loadOrUpdatePackage(pkg, 'test', 'user');

      const history = manager.getVersionHistory('HIST_PKG');
      expect(history).toHaveLength(1);
      expect(history[0].version).toBe('1.0.0');
    });

    it('should limit history size', async () => {
      const pkg1 = createTestPackage('size_pkg', '1.0');
      const pkg2 = createTestPackage('size_pkg', '2.0');
      const pkg3 = createTestPackage('size_pkg', '3.0');
      const pkg4 = createTestPackage('size_pkg', '4.0');
      const pkg5 = createTestPackage('size_pkg', '5.0');
      const pkg6 = createTestPackage('size_pkg', '6.0');

      await manager.loadOrUpdatePackage(pkg1, 'v1', 'user');
      await manager.loadOrUpdatePackage(pkg2, 'v2', 'user');
      await manager.loadOrUpdatePackage(pkg3, 'v3', 'user');
      await manager.loadOrUpdatePackage(pkg4, 'v4', 'user');
      await manager.loadOrUpdatePackage(pkg5, 'v5', 'user');
      await manager.loadOrUpdatePackage(pkg6, 'v6', 'user');

      const history = manager.getVersionHistory('SIZE_PKG');
      // maxHistorySize is 5, so oldest (1.0) should be removed
      expect(history).toHaveLength(5);
      expect(history.some(h => h.version === '1.0.0')).toBe(false);
      expect(history.some(h => h.version === '6.0.0')).toBe(true);
    });
  });

  describe('rollbackToVersion', () => {
    it('should rollback to previous version', async () => {
      const pkg1 = createTestPackage('rollback_pkg', '1.0');
      const pkg2 = createTestPackage('rollback_pkg', '2.0');

      await manager.loadOrUpdatePackage(pkg1, 'initial', 'user');
      await manager.loadOrUpdatePackage(pkg2, 'update', 'user');

      const log = await manager.rollbackToVersion('ROLLBACK_PKG', '1.0.0', 'manual', 'admin');

      expect(log.success).toBe(true);
      expect(log.previousVersion).toBe('2.0.0');
      expect(log.newVersion).toBe('1.0.0');
      expect(runtime.getActiveVersion('ROLLBACK_PKG')).toBe('1.0.0');
    });

    it('should throw for non-existent version', async () => {
      await expect(
        manager.rollbackToVersion('UNKNOWN_PKG', '99.0.0', 'test', 'user')
      ).rejects.toThrow('Version 99.0.0 not found');
    });

    it('should record rollback in switch logs', async () => {
      const pkg1 = createTestPackage('log_pkg', '1.0');
      const pkg2 = createTestPackage('log_pkg', '2.0');

      await manager.loadOrUpdatePackage(pkg1, 'initial', 'user');
      await manager.loadOrUpdatePackage(pkg2, 'update', 'user');
      await manager.rollbackToVersion('LOG_PKG', '1.0.0', 'revert', 'admin');

      const logs = manager.getSwitchLogsForPackage('LOG_PKG');
      const rollbackLog = logs.find(l => l.reason.includes('rollback'));
      expect(rollbackLog).toBeDefined();
      expect(rollbackLog?.success).toBe(true);
    });
  });

  describe('switch logs', () => {
    it('should track all switch logs', async () => {
      const pkg1 = createTestPackage('track_pkg', '1.0');
      const pkg2 = createTestPackage('track_pkg', '2.0');

      await manager.loadOrUpdatePackage(pkg1, 'v1', 'user1');
      await manager.loadOrUpdatePackage(pkg2, 'v2', 'user2');

      const logs = manager.getSwitchLogsForPackage('TRACK_PKG');
      expect(logs).toHaveLength(2);
    });

    it('should clear switch logs', async () => {
      const pkg = createTestPackage('clear_pkg', '1.0');
      await manager.loadOrUpdatePackage(pkg, 'test', 'user');

      expect(manager.getSwitchLogs()).toHaveLength(1);
      manager.clearSwitchLogs();
      expect(manager.getSwitchLogs()).toHaveLength(0);
    });

    it('should return empty array for package with no logs', () => {
      const logs = manager.getSwitchLogsForPackage('never_loaded');
      expect(logs).toEqual([]);
    });
  });

  describe('atomicUpdate', () => {
    it('should reject package without package_id', async () => {
      const invalidPkg = {
        version: '1.0',
        rules: [],
      } as any;

      await expect(
        manager.loadOrUpdatePackage(invalidPkg, 'test', 'user')
      ).rejects.toThrow();
    });

    it('should reject package without version', async () => {
      const invalidPkg = {
        package_id: 'test',
        rules: [],
      } as any;

      await expect(
        manager.loadOrUpdatePackage(invalidPkg, 'test', 'user')
      ).rejects.toThrow();
    });

    it('should reject package with duplicate rule_ids', async () => {
      const pkg: RulePackage = {
        package_id: 'dup_pkg',
        version: '1.0',
        created_at: new Date().toISOString(),
        rules: [
          {
            rule_id: 'dup_rule',
            version: '1.0',
            category: 'medical_insurance',
            effective_date: '2024-01-01',
            conditions: [],
            actions: [{ type: 'accept', reason_code: 'AUTO', message: 'Auto accept' }],
          },
          {
            rule_id: 'dup_rule', // Duplicate!
            version: '1.0',
            category: 'medical_insurance',
            effective_date: '2024-01-01',
            conditions: [],
            actions: [{ type: 'accept', reason_code: 'AUTO', message: 'Auto accept' }],
          },
        ],
      };

      await expect(
        manager.loadOrUpdatePackage(pkg, 'test', 'user')
      ).rejects.toThrow('Duplicate rule_id');
    });
  });

  describe('getActiveVersions', () => {
    it('should return empty map when no packages loaded', () => {
      const versions = manager.getActiveVersions();
      expect(versions.size).toBe(0);
    });

    it('should return active versions for loaded packages', async () => {
      const pkg1 = createTestPackage('active1', '1.0');
      const pkg2 = createTestPackage('active2', '2.0');

      await manager.loadOrUpdatePackage(pkg1, 'test', 'user');
      await manager.loadOrUpdatePackage(pkg2, 'test', 'user');

      const versions = manager.getActiveVersions();
      expect(versions.get('ACTIVE1')).toBe('1.0.0');
      expect(versions.get('ACTIVE2')).toBe('2.0.0');
    });
  });

  describe('isReloadInProgress', () => {
    it('should return false when not reloading', () => {
      expect(manager.isReloadInProgress()).toBe(false);
    });
  });

  describe('startWatching/stopWatching', () => {
    it('should start and stop watching without error', () => {
      // Should not throw
      manager.startWatching();
      manager.stopWatching();
    });

    it('should handle multiple stop calls', () => {
      manager.startWatching();
      manager.stopWatching();
      manager.stopWatching(); // Should not throw
    });
  });

  describe('factory functions', () => {
    it('should create manager with file path', () => {
      const m = createHotReloadManager(runtime, '/path/to/rules.json');
      expect(m).toBeInstanceOf(HotReloadManager);
    });

    it('should create manager with directory path', () => {
      const m = createHotReloadManagerForDir(runtime, '/path/to/rules');
      expect(m).toBeInstanceOf(HotReloadManager);
    });
  });
});