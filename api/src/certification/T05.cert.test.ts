import { expect } from 'vitest';
import { cert } from './support.js';

cert('T05', 'Customer TIN lookup (selectCustomer)', '#62', async ({ stack, attach, note }) => {
  const found = await stack.call('get', '/api/v1/rra/taxpayers/100600570');
  expect(found.status, JSON.stringify(found.body)).toBe(200);
  expect(found.body).toMatchObject({ tin: '100600570', name: 'SYNTHETIC BUYER LTD' });
  attach('response.json', found.body);
  const asked = (await stack.simRequests('/customers/selectCustomer')).at(-1)!;
  expect(asked.body).toMatchObject({ tin: stack.setup.company.tin, bhfId: '00', custmTin: '100600570' });
  attach('request.json', asked.body);
  note('The TIN is checked with RRA (selectCustomer) and the registered name comes back for the receipt.');

  // A TIN RRA has closed (status D) cannot be used; an unknown TIN is not found; a malformed TIN never reaches RRA.
  const closed = await stack.call('get', '/api/v1/rra/taxpayers/100600571');
  expect(closed.status).toBe(422);
  const unknown = await stack.call('get', '/api/v1/rra/taxpayers/100999999');
  expect(unknown.status).toBe(404);
  const calls = (await stack.simRequests('/customers/selectCustomer')).length;
  const malformed = await stack.call('get', '/api/v1/rra/taxpayers/12ab');
  expect(malformed.status).toBe(400);
  expect((await stack.simRequests('/customers/selectCustomer')).length).toBe(calls);
  attach('refusals.json', { closed: closed.body.error, unknown: unknown.body.error, malformed: malformed.body.error });
  note('Closed TIN → 422, unknown TIN → 404, malformed TIN → 400 without calling RRA.');
});
