import { describe, expect, it } from 'vitest';
import { plan } from './startAll.js';

describe('start-all plan', () => {
  it('runs the API and the worker by default, after the database upgrade', () => {
    const { prepare, tasks } = plan({});
    expect(prepare).toBe(true);
    expect(tasks.map((task) => task.name)).toEqual(['api', 'worker']);
    expect(tasks.find((task) => task.name === 'api')!.restart).toBe(false);
  });

  it('adds the pretend VSDC and points the API and worker at it unless an address is set', () => {
    const { tasks, defaults } = plan({ START_VSDC_MOCK: 'true', VSDC_MOCK_PORT: '9000' });
    expect(tasks.map((task) => task.name)).toEqual(['vsdc-mock', 'api', 'worker']);
    expect(defaults).toEqual({ VSDC_BASE_URL: 'http://127.0.0.1:9000' });
    expect(plan({ START_VSDC_MOCK: 'true', VSDC_BASE_URL: 'https://vsdc.example' }).defaults).toEqual({});
  });

  it('can leave out the worker and the upgrade', () => {
    const { prepare, tasks } = plan({ START_WORKER: 'false', RUN_MIGRATIONS: 'false' });
    expect(prepare).toBe(false);
    expect(tasks.map((task) => task.name)).toEqual(['api']);
  });
});
