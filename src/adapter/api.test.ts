/**
 * HIS Adapter REST API 单元测试
 */

import { createHisAdapterApi, HisAdapterApi } from './api';
import { RuleEngine } from '../engine/index';
import Fastify, { FastifyInstance } from 'fastify';

describe('HisAdapterApi', () => {
  let api: HisAdapterApi;
  let engine: RuleEngine;
  let app: FastifyInstance;

  beforeAll(async () => {
    engine = new RuleEngine();
    api = createHisAdapterApi(engine, { port: 0 });
    app = api.getApp();
    await app.ready();
  });

  afterAll(async () => {
    await api.stop();
  });

  describe('GET /api/v1/health', () => {
    it('should return health status', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/health',
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.status).toBe('ok');
      expect(body.timestamp).toBeDefined();
      expect(body.uptime).toBeGreaterThanOrEqual(0);
      expect(body.version).toBe('1.0.0');
    });
  });

  describe('POST /api/v1/evaluate', () => {
    it('should return 400 if data field is missing', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/evaluate',
        payload: {},
      });

      expect(response.statusCode).toBe(400);
      const body = JSON.parse(response.body);
      expect(body.error).toContain('"data" field is required');
    });

    it('should return 400 if data is not an object', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/evaluate',
        payload: { data: 'not an object' },
      });

      expect(response.statusCode).toBe(400);
    });

    it('should accept valid evaluation request', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/evaluate',
        payload: {
          data: {
            patient_id: 'P001',
            visit_id: 'V001',
            drug_code: 'J01FA',
            drug_name: '阿莫西林',
            dosage: 500,
            unit: 'mg',
          },
          operator: 'test_operator',
        },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.success).toBe(true);
      expect(body.transaction_id).toBeDefined();
      expect(body.summary).toBeDefined();
      expect(body.results).toBeDefined();
    });

    it('should include optional metadata and IDs', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/evaluate',
        payload: {
          data: { test_field: 'test_value' },
          metadata: { department: '内科' },
          patient_id: 'P002',
          visit_id: 'V002',
          operator: 'nurse_wang',
        },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.success).toBe(true);
    });
  });

  describe('GET /api/v1/rules', () => {
    it('should return list of loaded packages', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/rules',
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.packages).toBeDefined();
      expect(Array.isArray(body.packages)).toBe(true);
      expect(body.total_rules).toBeDefined();
      expect(typeof body.total_rules).toBe('number');
    });
  });

  describe('POST /api/v1/rules/reload', () => {
    it('should return 400 if neither package_data nor file_path provided', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/rules/reload',
        payload: {},
      });

      expect(response.statusCode).toBe(400);
      const body = JSON.parse(response.body);
      expect(body.error).toContain('package_data');
    });

    it('should accept valid rule package for reload', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/rules/reload',
        payload: {
          package_data: {
            package_id: 'test-package',
            version: '1.0.0',
            created_at: new Date().toISOString(),
            rules: [],
          },
          reason: 'test_reload',
          operator: 'test_operator',
        },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.success).toBe(true);
      expect(body.message).toBeDefined();
    });

    it('should return 500 for invalid package data', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/rules/reload',
        payload: {
          package_data: {
            // missing required fields
            package_id: 'test-package',
            // no version, no rules
          },
        },
      });

      // Hot reload may fail with invalid package
      expect(response.statusCode).toBe(500);
    });
  });

  describe('GET /api/v1/rules/reload/logs', () => {
    it('should return reload logs', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/rules/reload/logs',
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.logs).toBeDefined();
      expect(Array.isArray(body.logs)).toBe(true);
    });
  });
});
