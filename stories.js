#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('./core.js');

const {
  REPO, BRANCH,
  bkkNow, addDays, currentSlot, isPlanned, isSkipped, editable,
  daysOf, findSlot, swap, move, moveUp, moveDown, setSkip,
  parseWhen, statusIcon, warnings,
  GitHubStore,
} = core;

const WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

const PLAT_LABELS = { ig: 'IG', vk: 'ВК', vku: 'ВК-я', fb: 'FB', tg: 'TG', pin: 'PIN', tgbot: 'БОТ' };

function platLabel(p) {
  return PLAT_LABELS[p] || p;
}

function fmtDay(date) {
  const d = new Date(Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
  ));
  return `${WEEKDAYS[d.getUTCDay()]} ${date.slice(8, 10)}.${date.slice(5, 7)}`;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function normTime(t) {
  const parts = String(t).split(':');
  return `${pad2(parts[0])}:${pad2(parts[1] || '0')}`;
}

function parseSlotArg(dateArg, timeArg, now) {
  const date = parseWhen(dateArg, now);
  return `${date}T${normTime(timeArg)}`;
}

const TOKEN_FILE_NAME = 'put23_token.txt';

function tokenCandidates() {
  const list = [];
  if (process.env.PUT23_TOKEN_FILE) list.push(process.env.PUT23_TOKEN_FILE);
  list.push(path.join(os.homedir(), '.config', 'put23', 'token'));
  list.push(path.join(__dirname, TOKEN_FILE_NAME));
  list.push(path.join('/storage/emulated/0/Download', TOKEN_FILE_NAME));
  list.push(path.join('/sdcard/Download', TOKEN_FILE_NAME));
  return list;
}

function loadToken() {
  const env = process.env.GITHUB_TOKEN;
  if (env) return env.trim();
  for (const file of tokenCandidates()) {
    try {
      const t = fs.readFileSync(file, 'utf8').trim();
      if (t) return t;
    } catch {
      // try next
    }
  }
  return null;
}

class MissingTokenError extends Error {}

function tokenHelp() {
  console.error('Токен GitHub не найден.');
  console.error('');
  console.error('Положите файл put23_token.txt рядом со скриптом или в папку Download');
  console.error('(в приложении «Сторис»: Настройки → «Файл токена для Harness»),');
  console.error('или задайте GITHUB_TOKEN, или файл ~/.config/put23/token.');
  console.error('');
  console.error('Создать токен: https://github.com/settings/tokens');
  printHelp();
}

async function openStore() {
  const token = loadToken();
  if (!token) throw new MissingTokenError();
  return new GitHubStore(token);
}

async function getQueue() {
  const store = await openStore();
  const { queue } = await store.getQueue();
  return { store, queue };
}

function slotLine(s, queue, now) {
  const skipped = isSkipped(s);
  const icons = (queue.platforms || []).map(p => {
    const v = s.status && s.status[p];
    return `${platLabel(p)}${statusIcon(v)}`;
  }).join(' ');
  const tail = skipped ? '(пропуск)' : icons;
  const line = `${s.time} ${s.stream} ${s.path || ''}  ${tail}`;
  return s.error ? `${line}\n  ${s.error}` : line;
}

function dayBlock(date, queue, now) {
  const daySlots = (queue.slots || [])
    .filter(s => s.date === date)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const today = bkkNow(now).date;
  const tomorrow = addDays(today, 1);
  const prefix = date === today ? 'Сегодня, ' : date === tomorrow ? 'Завтра, ' : '';
  const lines = [`${prefix}${fmtDay(date)}`, ...daySlots.map(s => slotLine(s, queue, now))];
  return lines.join('\n');
}

function resultDates(queue, ids) {
  const dates = new Set();
  for (const id of ids) {
    const s = findSlot(queue, id);
    if (s) dates.add(s.date);
  }
  return [...dates].sort();
}

function printHelp() {
  console.log('Использование: stories <команда> [аргументы] [--json]');
  console.log('');
  console.log('Команды:');
  console.log('  show [today|tomorrow|Дата|week]  — очередь на день или неделю');
  console.log('  status                           — ближайший слот, последняя отправленная, пул, предупреждения');
  console.log('  pool [A|B]                       — фото в пуле по потоку');
  console.log('  swap ДАТА T1 T2                  — поменять два слота местами');
  console.log('  move ДАТА T [ДАТА2 [T2]]         — переместить слот');
  console.log('  up ДАТА T / down ДАТА T          — сдвинуть слот на позицию выше/ниже');
  console.log('  skip ДАТА T / unskip ДАТА T      — поместить слот на пропуск / вернуть в план');
  console.log('  sync                             — запустить синк очереди через GitHub Actions');
  console.log('  help                             — эта справка');
  console.log('');
  console.log('Дата: today, tomorrow, послезавтра, YYYY-MM-DD, DD.MM, DD.MM.YYYY');
  console.log('Токен: put23_token.txt рядом со скриптом или в Download, GITHUB_TOKEN, ~/.config/put23/token');
}

async function cmdShow(rest, json, now) {
  const today = bkkNow(now).date;
  const arg = rest[0] || 'today';
  let dates;
  if (arg === 'week') {
    dates = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  } else {
    dates = [parseWhen(arg, now)];
  }
  const { queue } = await getQueue();
  if (json) {
    console.log(JSON.stringify(dates.map(date => ({
      date,
      slots: (queue.slots || [])
        .filter(s => s.date === date)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    })), null, 2));
  } else {
    console.log(dates.map(date => dayBlock(date, queue, now)).join('\n\n'));
  }
}

async function cmdStatus(json, now) {
  const { queue } = await getQueue();
  const schedule = queue.schedule || [];
  const slots = [...(queue.slots || [])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const [curDate, curTime] = currentSlot(schedule, now);
  const next = slots.find(s => isPlanned(s) && (s.date > curDate || (s.date === curDate && s.time >= curTime)));
  const done = [...slots].reverse().find(s => s.status && Object.keys(s.status).length > 0 && Object.values(s.status).every(v => v === 'done'));
  const warn = warnings(queue);

  const iconLine = (s) => (queue.platforms || []).map(p => `${platLabel(p)}${statusIcon(s.status && s.status[p])}`).join(' ');
  if (json) {
    console.log(JSON.stringify({
      next: next || null,
      lastDone: done || null,
      stock: queue.stock || {},
      warnings: warn,
    }, null, 2));
    return;
  }
  console.log('Статус очереди:');
  if (next) {
    console.log(`Следующая: ${fmtDay(next.date)} ${normTime(next.time)}, поток ${next.stream}, ${next.path || '—'}`);
  } else {
    console.log('Следующая: запланированных нет');
  }
  if (done) {
    const icons = iconLine(done);
    console.log(`Последняя отправленная: ${fmtDay(done.date)} ${normTime(done.time)}, поток ${done.stream}, ${done.path || '—'}${icons ? ', ' + icons : ''}`);
    if (done.error) console.log(`  ошибка: ${done.error}`);
  } else {
    console.log('Последняя отправленная: нет');
  }
  for (const k of Object.keys(queue.stock || {})) {
    const e = queue.stock[k];
    console.log(`${k}: ${e.count} фото, хватит на ${e.days} дн.`);
  }
  if (warn.length) {
    console.log('Предупреждения:');
    for (const w of warn) console.log(`  ${w}`);
  } else {
    console.log('Предупреждений нет.');
  }
}

async function cmdPool(rest, json) {
  const { queue } = await getQueue();
  const streams = rest[0] ? [rest[0]] : Object.keys(queue.pool || {});
  if (json) {
    const out = {};
    for (const k of streams) {
      const arr = queue.pool[k] || [];
      out[k] = { count: arr.length, paths: arr.slice(0, 10).map(i => i.path) };
    }
    console.log(JSON.stringify(out));
    return;
  }
  for (const k of streams) {
    const arr = queue.pool[k] || [];
    console.log(`${k}: ${arr.length} шт.`);
    for (const item of arr.slice(0, 10)) console.log(`  ${item.path}`);
  }
}

async function cmdSwap(rest, json, now) {
  const [dateArg, t1, t2] = rest;
  const idA = parseSlotArg(dateArg, t1, now);
  const idB = parseSlotArg(dateArg, t2, now);
  const store = await openStore();
  const result = await store.update(q => swap(q, idA, idB, now), `stories: swap ${rest.join(' ')}`);
  const dates = resultDates(result, [idA, idB]);
  if (json) {
    console.log(JSON.stringify({ ok: true, slots: dates.flatMap(d => (result.slots || []).filter(s => s.date === d).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) }, null, 2));
  } else {
    console.log(dates.map(d => dayBlock(d, result, now)).join('\n\n'));
  }
}

async function cmdMove(rest, json, now) {
  const [dateArg, t1, date2, t2] = rest;
  const idA = parseSlotArg(dateArg, t1, now);
  const targetDate = parseWhen(date2, now);
  const store = await openStore();
  let result;
  if (t2) {
    result = await store.update(q => swap(q, idA, `${targetDate}T${normTime(t2)}`, now), `stories: move ${rest.join(' ')}`);
  } else {
    result = await store.update(q => move(q, idA, targetDate, undefined, now), `stories: move ${rest.join(' ')}`);
  }
  const dates = [...new Set([...resultDates(result, [idA]), targetDate])].sort();
  if (json) {
    console.log(JSON.stringify({ ok: true, slots: dates.flatMap(d => (result.slots || []).filter(s => s.date === d).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) }, null, 2));
  } else {
    console.log(dates.map(d => dayBlock(d, result, now)).join('\n\n'));
  }
}

async function cmdUpDown(rest, json, now, up) {
  const [dateArg, t1] = rest;
  const idA = parseSlotArg(dateArg, t1, now);
  const store = await openStore();
  const result = await store.update(q => (up ? moveUp(q, idA, now) : moveDown(q, idA, now)), `stories: ${up ? 'up' : 'down'} ${rest.join(' ')}`);
  const dates = resultDates(result, [idA]);
  if (json) {
    console.log(JSON.stringify({ ok: true, slots: dates.flatMap(d => (result.slots || []).filter(s => s.date === d).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) }, null, 2));
  } else {
    console.log(dates.map(d => dayBlock(d, result, now)).join('\n\n'));
  }
}

async function cmdSkip(rest, json, now, skip) {
  const [dateArg, t1] = rest;
  const idA = parseSlotArg(dateArg, t1, now);
  const store = await openStore();
  const result = await store.update(q => setSkip(q, idA, skip, now), `stories: ${skip ? 'skip' : 'unskip'} ${rest.join(' ')}`);
  const dates = resultDates(result, [idA]);
  if (json) {
    console.log(JSON.stringify({ ok: true, slots: dates.flatMap(d => (result.slots || []).filter(s => s.date === d).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) }, null, 2));
  } else {
    console.log(dates.map(d => dayBlock(d, result, now)).join('\n\n'));
  }
}

async function cmdSync(json) {
  const store = await openStore();
  await store.dispatch('queue-sync.yml');
  if (json) {
    console.log(JSON.stringify({ ok: true }));
  } else {
    console.log('Синк запущен, через 2–3 минуты очередь обновится');
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  const args = argv.filter(a => a !== '--json');
  const cmd = args[0];
  const rest = args.slice(1);
  const now = new Date();

  if (cmd === 'help' || !cmd) {
    printHelp();
    return 0;
  }

  try {
    switch (cmd) {
      case 'show': await cmdShow(rest, json, now); break;
      case 'status': await cmdStatus(json, now); break;
      case 'pool': await cmdPool(rest, json); break;
      case 'swap': await cmdSwap(rest, json, now); break;
      case 'move': await cmdMove(rest, json, now); break;
      case 'up': await cmdUpDown(rest, json, now, true); break;
      case 'down': await cmdUpDown(rest, json, now, false); break;
      case 'skip': await cmdSkip(rest, json, now, true); break;
      case 'unskip': await cmdSkip(rest, json, now, false); break;
      case 'sync': await cmdSync(json); break;
      default:
        throw new Error(`Неизвестная команда: ${cmd}`);
    }
  } catch (err) {
    if (err instanceof MissingTokenError) {
      tokenHelp();
      return 2;
    }
    if (json) {
      console.log(JSON.stringify({ ok: false, error: err.message }));
    } else {
      console.error(`Ошибка: ${err.message}`);
    }
    return 1;
  }
  return 0;
}

main().then(code => {
  process.exitCode = code || 0;
});
