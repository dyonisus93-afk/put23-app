'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { Buffer } = require('node:buffer');
const core = require('../core.js');

const {
  REPO, BRANCH,
  bkkNow, addDays, currentSlot, isPlanned, isSkipped, editable,
  daysOf, findSlot, swap, move, moveUp, moveDown, setSkip,
  parseWhen, statusIcon, PLATFORM_NAMES, warnings,
  GitHubStore,
} = core;

const NOW = new Date('2026-12-08T03:00:00Z'); // 10:00 Bangkok

const cases = [];

function case$(name, fn) {
  cases.push([name, fn]);
  test(name, fn);
}

function slot(id, date, time, stream, file_id, path, status) {
  return { id, date, time, stream, file_id, path, status: status || { ig: 'planned', vk: 'planned' }, error: null, posted_at: null };
}

function baseQueue() {
  return {
    version: 1,
    updated: '2026-12-08T10:00:00+07:00',
    platforms: ['ig', 'vk'],
    schedule: [
      { time: '09:00', stream: 'A' },
      { time: '12:00', stream: 'A' },
      { time: '15:00', stream: 'B' },
      { time: '18:00', stream: 'A' },
    ],
    slots: [
      slot('2026-12-08T09:00', '2026-12-08', '09:00', 'A', 'f-a1', 'p1.jpg', { ig: 'planned', vk: 'planned' }),
      slot('2026-12-08T12:00', '2026-12-08', '12:00', 'A', 'f-a2', 'p2.jpg', { ig: 'planned', vk: 'planned' }),
      slot('2026-12-08T15:00', '2026-12-08', '15:00', 'B', 'f-b1', 'p3.jpg', { ig: 'done', vk: 'done' }),
      slot('2026-12-08T18:00', '2026-12-08', '18:00', 'A', 'f-a3', 'p4.jpg', { ig: 'planned', vk: 'planned' }),
      slot('2026-12-09T09:00', '2026-12-09', '09:00', 'A', null, null, { ig: 'planned', vk: 'planned' }),
      slot('2026-12-09T12:00', '2026-12-09', '12:00', 'A', 'f-a4', 'p5.jpg', { ig: 'planned', vk: 'planned' }),
      slot('2026-12-07T18:00', '2026-12-07', '18:00', 'A', 'f-old', 'p0.jpg', { ig: 'done', vk: 'done' }),
      slot('2026-12-07T09:00', '2026-12-07', '09:00', 'A', 'f-old2', 'p00.jpg', { ig: 'skipped', vk: 'skipped' }),
      slot('2026-12-08T15:00~0915', '2026-12-08', '15:00', 'B', 'f-x', 'p-extra.jpg', { ig: 'planned', vk: 'planned' }),
    ],
    pool: { A: [{ id: 'pool-a-1', path: 'pool/a.jpg' }], B: [] },
    stock: { A: { count: 5, per_day: 1, days: 5, active: true, low: false }, B: { count: 0, per_day: 1, days: 0, active: true, low: true } },
    last_alert: null,
  };
}

case$('REPO and BRANCH', () => {
  assert.strictEqual(REPO, 'dyonisus93-afk/put23-stories');
  assert.strictEqual(BRANCH, 'data');
});

case$('bkkNow converts UTC to Bangkok (UTC+7)', () => {
  const r = bkkNow(NOW);
  assert.strictEqual(r.date, '2026-12-08');
  assert.strictEqual(r.time, '10:00');
  assert.strictEqual(r.minutes, 600);
  const r2 = bkkNow(new Date('2026-12-08T17:00:00Z'));
  assert.strictEqual(r2.date, '2026-12-09');
  assert.strictEqual(r2.time, '00:00');
});

case$('addDays shifts dates across month/year', () => {
  assert.strictEqual(addDays('2026-12-08', 1), '2026-12-09');
  assert.strictEqual(addDays('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(addDays('2026-12-08', -1), '2026-12-07');
});

case$('currentSlot returns last schedule time not past now', () => {
  const q = baseQueue();
  assert.deepStrictEqual(currentSlot(q.schedule, NOW), ['2026-12-08', '09:00']);
  assert.deepStrictEqual(currentSlot(q.schedule, new Date('2026-12-08T01:00:00Z')), ['2026-12-07', '18:00']); // 08:00 BKK, before first slot (last schedule time is 18:00)
  assert.deepStrictEqual(currentSlot(q.schedule, new Date('2026-12-08T08:59:59Z')), ['2026-12-08', '15:00']); // 15:59 BKK -> 15:00 same day
  assert.deepStrictEqual(currentSlot([{ time: '22:00', stream: 'A' }], new Date('2026-12-08T10:00:00Z')), ['2026-12-07', '22:00']);
});

case$('isPlanned and isSkipped', () => {
  const q = baseQueue();
  assert.ok(isPlanned(q.slots[0]));
  assert.ok(isPlanned({ ...q.slots[0], status: {} }));
  assert.ok(!isPlanned(q.slots[2]));
  assert.ok(isSkipped({ ...q.slots[0], status: { ig: 'skipped', vk: 'skipped' } }));
  assert.ok(!isSkipped(q.slots[0]));
  assert.ok(!isSkipped({ ...q.slots[0], status: {} }));
  assert.ok(!isSkipped({ ...q.slots[0], status: { ig: 'skipped', vk: 'planned' } }));
});

case$('editable rules', () => {
  const q = baseQueue();
  assert.ok(editable(q.slots[1], q.schedule, NOW)); // 12:00 after current 09:00
  assert.ok(!editable(q.slots[0], q.schedule, NOW)); // current slot, not strictly greater
  assert.ok(!editable(q.slots[6], q.schedule, NOW)); // past date
  assert.ok(!editable(q.slots[8], q.schedule, NOW)); // id has "~"
  assert.ok(!editable({ ...q.slots[1], status: { ig: 'done', vk: 'planned' } }, q.schedule, NOW)); // not planned
});

case$('daysOf groups and sorts', () => {
  const q = baseQueue();
  const days = daysOf(q);
  assert.strictEqual(days.length, 3);
  assert.strictEqual(days[0].date, '2026-12-07');
  assert.strictEqual(days[1].date, '2026-12-08');
  assert.strictEqual(days[2].date, '2026-12-09');
  assert.strictEqual(days[1].slots.length, 5); // including the manual "~" extra run
  assert.deepStrictEqual(days[1].slots.map(s => s.id), [
    '2026-12-08T09:00', '2026-12-08T12:00', '2026-12-08T15:00', '2026-12-08T15:00~0915', '2026-12-08T18:00',
  ]);
});

case$('findSlot', () => {
  const q = baseQueue();
  assert.strictEqual(findSlot(q, '2026-12-08T12:00').stream, 'A');
  assert.strictEqual(findSlot(q, 'nope'), undefined);
});

case$('swap exchanges file_id and path and returns a copy', () => {
  const q = baseQueue();
  const before = JSON.stringify(q);
  const next = swap(q, '2026-12-08T12:00', '2026-12-08T18:00', NOW);
  assert.notStrictEqual(next, q);
  assert.strictEqual(JSON.stringify(q), before);
  const a = findSlot(next, '2026-12-08T12:00');
  const b = findSlot(next, '2026-12-08T18:00');
  assert.strictEqual(a.file_id, 'f-a3');
  assert.strictEqual(a.path, 'p4.jpg');
  assert.strictEqual(b.file_id, 'f-a2');
  assert.strictEqual(b.path, 'p2.jpg');
  assert.deepStrictEqual(next.slots.map(s => s.id), [...next.slots.map(s => s.id)].sort());
});

case$('swap throws for missing slots', () => {
  const q = baseQueue();
  assert.throws(() => swap(q, 'ghost', '2026-12-08T12:00', NOW), /не найден/);
  assert.throws(() => swap(q, '2026-12-08T12:00', 'ghost', NOW), /не найден/);
});

case$('swap throws for non-editable slots', () => {
  const q = baseQueue();
  assert.throws(() => swap(q, '2026-12-08T09:00', '2026-12-08T12:00', NOW), /уже нельзя менять/);
  assert.throws(() => swap(q, '2026-12-08T12:00', '2026-12-08T09:00', NOW), /уже нельзя менять/);
  assert.throws(() => swap(q, '2026-12-08T15:00~0915', '2026-12-08T12:00', NOW), /уже нельзя менять/);
});

case$('swap creates an empty planned slot for a future idB', () => {
  const q = baseQueue();
  const next = swap(q, '2026-12-08T12:00', '2026-12-09T15:00', NOW);
  const created = findSlot(next, '2026-12-09T15:00');
  assert.ok(created);
  assert.strictEqual(created.date, '2026-12-09');
  assert.strictEqual(created.time, '15:00');
  assert.strictEqual(created.stream, 'B');
  assert.strictEqual(created.file_id, 'f-a2'); // took idA's file on swap
  assert.deepStrictEqual(created.status, { ig: 'planned', vk: 'planned' });
  const moved = findSlot(next, '2026-12-08T12:00');
  assert.strictEqual(moved.file_id, null);
  assert.strictEqual(moved.path, null);
});

case$('swap does not create idB when time is not in schedule or not in future', () => {
  const q = baseQueue();
  assert.throws(() => swap(q, '2026-12-08T12:00', '2026-12-08T09:00', NOW), /уже нельзя менять/);
  assert.throws(() => swap(q, '2026-12-08T12:00', '2026-12-08T10:30', NOW), /не найден/);
  assert.throws(() => swap(q, '2026-12-08T12:00', '2026-12-07T12:00', NOW), /не найден/);
});

case$('move with targetTime swaps', () => {
  const q = baseQueue();
  const next = move(q, '2026-12-08T12:00', '2026-12-09', '12:00', NOW);
  assert.strictEqual(findSlot(next, '2026-12-08T12:00').file_id, 'f-a4');
  assert.strictEqual(findSlot(next, '2026-12-09T12:00').file_id, 'f-a2');
});

case$('move without time picks free editable slot with null file_id', () => {
  const q = baseQueue();
  const next = move(q, '2026-12-08T12:00', '2026-12-09', undefined, NOW);
  assert.strictEqual(findSlot(next, '2026-12-08T12:00').file_id, null);
  assert.strictEqual(findSlot(next, '2026-12-09T09:00').file_id, 'f-a2');
});

case$('move without time creates slot at first future schedule time with no slot', () => {
  const q = baseQueue();
  const next = move(q, '2026-12-08T12:00', '2026-12-10', undefined, NOW);
  assert.ok(findSlot(next, '2026-12-10T09:00'));
  assert.strictEqual(findSlot(next, '2026-12-10T09:00').file_id, 'f-a2');
  assert.strictEqual(findSlot(next, '2026-12-10T09:00').stream, 'A');
});

case$('move without time falls back to last editable slot of the day', () => {
  const q = baseQueue();
  const next = move(q, '2026-12-08T12:00', '2026-12-08', undefined, NOW);
  // free editable with null file_id: none on 12-08; future schedule times with no slot on 12-08: none;
  // last editable slot of 12-08 is 18:00 (15:00 is done, not editable; 09:00 is not strictly in the future)
  assert.strictEqual(findSlot(next, '2026-12-08T12:00').file_id, 'f-a3');
  assert.strictEqual(findSlot(next, '2026-12-08T18:00').file_id, 'f-a2');
});

case$('move without time throws when the day has no free place', () => {
  const q = baseQueue();
  assert.throws(() => move(q, '2026-12-09T12:00', '2026-12-07', undefined, NOW), /нет свободного места/);
});

case$('moveUp and moveDown swap with adjacent editable slots', () => {
  const q = baseQueue();
  // editable slots of 12-08: 12:00 and 18:00 (09:00 is current, 15:00 is done, ~ is manual)
  const up = moveUp(q, '2026-12-08T18:00', NOW);
  assert.strictEqual(findSlot(up, '2026-12-08T18:00').file_id, 'f-a2');
  assert.strictEqual(findSlot(up, '2026-12-08T12:00').file_id, 'f-a3');
  const down = moveDown(q, '2026-12-08T12:00', NOW);
  assert.strictEqual(findSlot(down, '2026-12-08T12:00').file_id, 'f-a3');
  assert.strictEqual(findSlot(down, '2026-12-08T18:00').file_id, 'f-a2');
});

case$('moveUp/moveDown throw when nowhere to move', () => {
  const q = baseQueue();
  assert.throws(() => moveUp(q, '2026-12-08T12:00', NOW), /Дальше двигать некуда/);
  assert.throws(() => moveDown(q, '2026-12-08T18:00', NOW), /Дальше двигать некуда/);
});

case$('setSkip marks all statuses skipped and back to planned', () => {
  const q = baseQueue();
  const skipped = setSkip(q, '2026-12-08T12:00', true, NOW);
  const s = findSlot(skipped, '2026-12-08T12:00');
  assert.deepStrictEqual(s.status, { ig: 'skipped', vk: 'skipped' });
  assert.ok(isSkipped(s));
  const back = setSkip(skipped, '2026-12-08T12:00', false, NOW);
  assert.deepStrictEqual(findSlot(back, '2026-12-08T12:00').status, { ig: 'planned', vk: 'planned' });
  assert.ok(isPlanned(findSlot(back, '2026-12-08T12:00')));
});

case$('setSkip validates preconditions', () => {
  const q = baseQueue();
  assert.throws(() => setSkip(q, '2026-12-08T09:00', true, NOW), /уже нельзя менять/);
  assert.throws(() => setSkip(q, '2026-12-08T12:00', false, NOW), /не пропущен/);
  assert.throws(() => setSkip(q, '2026-12-07T09:00', false, NOW), /уже нельзя менять/); // skipped but in the past
  assert.throws(() => setSkip(q, 'ghost', true, NOW), /не найден/);
});

case$('parseWhen accepts relative and absolute dates', () => {
  assert.strictEqual(parseWhen('today', NOW), '2026-12-08');
  assert.strictEqual(parseWhen('сегодня', NOW), '2026-12-08');
  assert.strictEqual(parseWhen('tomorrow', NOW), '2026-12-09');
  assert.strictEqual(parseWhen('завтра', NOW), '2026-12-09');
  assert.strictEqual(parseWhen('послезавтра', NOW), '2026-12-10');
  assert.strictEqual(parseWhen('2026-12-25', NOW), '2026-12-25');
  assert.strictEqual(parseWhen('08.12', NOW), '2026-12-08');
  assert.strictEqual(parseWhen('01.01', NOW), '2027-01-01'); // more than 60 days in the past -> next year
  assert.strictEqual(parseWhen('01.01.2027', NOW), '2027-01-01');
});

case$('parseWhen throws for unknown input', () => {
  assert.throws(() => parseWhen('blabla', NOW), /Не понял дату: blabla/);
  assert.throws(() => parseWhen('99.99', NOW), /Не понял дату/);
});

case$('statusIcon', () => {
  assert.strictEqual(statusIcon('planned'), '⏳');
  assert.strictEqual(statusIcon('done'), '✅');
  assert.strictEqual(statusIcon('failed'), '❌');
  assert.strictEqual(statusIcon('skipped'), '⏭');
  assert.strictEqual(statusIcon('unknown'), '?');
  assert.strictEqual(statusIcon(undefined), '?');
});

case$('PLATFORM_NAMES', () => {
  assert.strictEqual(PLATFORM_NAMES.ig, 'Instagram');
  assert.strictEqual(PLATFORM_NAMES.vk, 'ВК');
  assert.strictEqual(PLATFORM_NAMES.fb, 'Facebook');
  assert.strictEqual(PLATFORM_NAMES.tg, 'Telegram');
});

case$('warnings: low stock and stale queue', () => {
  const q = baseQueue();
  assert.deepStrictEqual(warnings(q), [
    'Поток B: осталось 0 фото, хватит на 0 дн. Закинь новые фото на Google Диск.',
  ]);
  const old = { ...q, updated: new Date(Date.now() - 9 * 3600 * 1000).toISOString() };
  assert.deepStrictEqual(warnings(old), [
    'Поток B: осталось 0 фото, хватит на 0 дн. Закинь новые фото на Google Диск.',
    `Очередь давно не обновлялась (последний синк: ${old.updated})`,
  ]);
  const fresh = { ...q, updated: new Date(Date.now() - 10 * 60000).toISOString() };
  assert.deepStrictEqual(warnings(fresh), [
    'Поток B: осталось 0 фото, хватит на 0 дн. Закинь новые фото на Google Диск.',
  ]);
});

case$('GitHubStore.update retries on conflict and returns merged queue', async () => {
  const queueJson = JSON.stringify(baseQueue());
  const calls = [];
  let putCount = 0;
  const fetchImpl = async (url, opts) => {
    calls.push({ url, method: opts.method, headers: opts.headers, body: opts.body });
    if (opts.method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ content: Buffer.from(queueJson).toString('base64'), sha: 's1' }) };
    }
    putCount += 1;
    if (putCount === 1) return { ok: false, status: 409, statusText: 'Conflict' };
    return { ok: true, status: 200, json: async () => ({ sha: 's2' }) };
  };
  const store = new GitHubStore('token', { fetchImpl });
  const next = await store.update(q => swap(q, '2026-12-08T12:00', '2026-12-08T18:00', NOW), 'stories: test');
  assert.strictEqual(findSlot(next, '2026-12-08T12:00').file_id, 'f-a3');
  assert.strictEqual(calls.length, 4); // GET, PUT(409), GET, PUT(200)
  assert.ok(calls[0].url.includes('/contents/queue.json?ref=data'));
  assert.strictEqual(calls[0].method, 'GET');
  assert.strictEqual(calls[0].headers['Authorization'], 'Bearer token');
  assert.strictEqual(calls[1].method, 'PUT');
  const putBody = JSON.parse(calls[1].body);
  assert.strictEqual(putBody.sha, 's1');
  assert.strictEqual(putBody.branch, 'data');
  assert.ok(putBody.content);
});

case$('GitHubStore.update throws after exhausting retries', async () => {
  const queueJson = JSON.stringify(baseQueue());
  let puts = 0;
  const fetchImpl = async (url, opts) => {
    if (opts.method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ content: Buffer.from(queueJson).toString('base64'), sha: 's1' }) };
    }
    puts += 1;
    return { ok: false, status: 409, statusText: 'Conflict' };
  };
  const store = new GitHubStore('token', { fetchImpl });
  await assert.rejects(
    store.update(q => swap(q, '2026-12-08T12:00', '2026-12-08T18:00', NOW), 'stories: test', 1),
    /Не удалось сохранить: очередь меняется одновременно/
  );
  // retries=1 -> 2 attempts, each attempt: GET + PUT = 4 calls
  assert.strictEqual(puts, 2);
});

case$('GitHubStore.update propagates mutator errors without retry', async () => {
  const queueJson = JSON.stringify(baseQueue());
  let gets = 0;
  const fetchImpl = async (url, opts) => {
    if (opts.method === 'GET') {
      gets += 1;
      return { ok: true, status: 200, json: async () => ({ content: Buffer.from(queueJson).toString('base64'), sha: 's1' }) };
    }
    return { ok: true, status: 200, json: async () => ({ sha: 's1' }) };
  };
  const store = new GitHubStore('token', { fetchImpl });
  await assert.rejects(
    store.update(() => { throw new Error('бум'); }, 'stories: test')
  );
  assert.strictEqual(gets, 1);
});

case$('401 is reported as invalid token', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, statusText: 'Unauthorized' });
  const store = new GitHubStore('bad-token', { fetchImpl });
  await assert.rejects(store.getQueue(), /Токен GitHub не подходит или истёк/);
});

// Self-runner when executed directly with `node test/core.test.js` (the sandbox
// blocks the child processes that `node --test` spawns).
if (require.main === module) {
  (async () => {
    let failed = 0;
    for (const [name, fn] of cases) {
      try {
        if (fn.constructor.name === 'AsyncFunction') await fn(); else fn();
        console.log(`ok - ${name}`);
      } catch (e) {
        failed += 1;
        console.error(`not ok - ${name}: ${e.message}`);
      }
    }
    process.exit(failed ? 1 : 0);
  })();
}
