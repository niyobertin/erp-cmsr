import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T28', 'Notices from RRA', '#65', async ({ stack, attach, note }) => {
  const sync = await stack.send('/api/v1/rra/sync/notices', {});
  expect(sync.status, JSON.stringify(sync.body)).toBe(200);
  attach('request.json', (await stack.simRequests('/notices/selectNotices')).at(-1)?.body ?? {});
  attach('response.json', sync.body);
  expect(sync.body.received ?? sync.body.stored ?? 1).toBeGreaterThan(0);
  const list = await stack.call('get', '/api/v1/rra/notices');
  expect(list.body.data?.length ?? list.body.length).toBeGreaterThan(0);
  const first = (list.body.data ?? list.body)[0];
  expect(first).toMatchObject({ noticeNo: 1, title: 'Simulator notice' });
  const unread = await stack.call('get', '/api/v1/rra/notices/unread-count');
  expect(unread.body.count ?? unread.body.unread).toBeGreaterThan(0);
  // Syncing again does not duplicate; reading marks it.
  await stack.send('/api/v1/rra/sync/notices', {});
  expect(await prisma.notice.count({ where: { companyId: stack.setup.company.id } })).toBe(1);
  const read = await stack.send(`/api/v1/rra/notices/${first.noticeNo}/read`, {});
  expect(read.status).toBe(200);
  const after = await stack.call('get', '/api/v1/rra/notices/unread-count');
  expect(after.body.count ?? after.body.unread).toBe(0);
  note('The notice is pulled, stored once (a second sync adds nothing), counted as unread and cleared when read.');
});
