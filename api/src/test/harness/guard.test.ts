import { describe, expect, it } from 'vitest';
import { assertSafeHarnessEnv, harnessEnvProblems } from './guard.js';

describe('harness guard', () => {
  it('accepts a local test database and the local simulator', () => {
    expect(harnessEnvProblems({ DATABASE_URL: 'postgresql://erp:erp@localhost:5432/erp_cmsr_test', VSDC_BASE_URL: 'http://127.0.0.1:8089' })).toEqual([]);
    expect(harnessEnvProblems({ DATABASE_URL: 'postgresql://erp:erp@postgres-harness:5432/erp_cmsr_harness', VSDC_BASE_URL: 'http://vsdc-sim:8089' })).toEqual([]);
  });

  it('refuses production databases, real VSDC hosts and production modes', () => {
    expect(() => assertSafeHarnessEnv({ DATABASE_URL: 'postgresql://erp:erp@db.example.com:5432/erp_cmsr_test' })).toThrow(/not local/);
    expect(() => assertSafeHarnessEnv({ DATABASE_URL: 'postgresql://erp:erp@localhost:5432/erp_cmsr' })).toThrow(/not a test or harness database/);
    expect(() => assertSafeHarnessEnv({ DATABASE_URL: 'postgresql://erp:erp@localhost:5432/erp_cmsr_test', VSDC_BASE_URL: 'https://vsdc.rra.example:8080/rra' })).toThrow(/not the local simulator/);
    expect(() => assertSafeHarnessEnv({ DATABASE_URL: 'postgresql://erp:erp@localhost:5432/erp_cmsr_test', VSDC_MODE: 'production' })).toThrow(/VSDC_MODE/);
    expect(() => assertSafeHarnessEnv({})).toThrow(/DATABASE_URL/);
  });
});
