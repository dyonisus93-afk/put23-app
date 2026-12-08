#!/usr/bin/env node
// Собрано из core.js и stories.js скриптом build-android.sh. Не править вручную.
'use strict';
const __put23core = (function () { const module = { exports: {} }; const exports = module.exports;
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StoriesCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const REPO = "dyonisus93-afk/put23-stories";
  const BRANCH = "data";

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function dayOf(iso) {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
    if (!parts) return new Date(NaN);
    return new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])));
  }

  function dayValid(y, m, d) {
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    return dt.getUTCFullYear() === Number(y) && dt.getUTCMonth() === Number(m) - 1 && dt.getUTCDate() === Number(d);
  }

  function cloneQueue(queue) {
    if (typeof structuredClone === 'function') return structuredClone(queue);
    return JSON.parse(JSON.stringify(queue));
  }

  function base64Decode(input) {
    if (typeof Buffer !== 'undefined') return Buffer.from(input, 'base64').toString('utf8');
    const binary = atob(input);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function base64Encode(input) {
    if (typeof Buffer !== 'undefined') return Buffer.from(input, 'utf8').toString('base64');
    const enc = new TextEncoder().encode(input);
    let binary = '';
    for (let i = 0; i < enc.length; i++) binary += String.fromCharCode(enc[i]);
    return btoa(binary);
  }

  function bkkNow(date = new Date()) {
    const d = new Date(date.getTime() + 7 * 3600 * 1000);
    const dateStr = pad2(d.getUTCFullYear()) + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
    const timeStr = pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
    return { date: dateStr, time: timeStr, minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }

  function addDays(isoDate, n) {
    const dt = dayOf(isoDate);
    dt.setUTCDate(dt.getUTCDate() + n);
    return pad2(dt.getUTCFullYear()) + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }

  function currentSlot(schedule, nowDate = new Date()) {
    const now = bkkNow(nowDate);
    const sorted = [...(schedule || [])].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    let cur = null;
    for (const s of sorted) {
      const [h, m] = String(s.time).split(':').map(Number);
      const minutes = h * 60 + m;
      if (minutes <= now.minutes) cur = s; else break;
    }
    if (cur) return [now.date, cur.time];
    const last = sorted[sorted.length - 1];
    return last ? [addDays(now.date, -1), last.time] : [now.date, null];
  }

  function isPlanned(slot) {
    return Object.values(slot.status || {}).every(v => v === 'planned');
  }

  function isSkipped(slot) {
    const status = slot.status || {};
    return Object.keys(status).length > 0 && Object.values(status).every(v => v === 'skipped');
  }

  function editable(slot, schedule, now) {
    if (!isPlanned(slot)) return false;
    if (String(slot.id || '').includes('~')) return false;
    const [curDate, curTime] = currentSlot(schedule, now);
    return slot.date > curDate || (slot.date === curDate && slot.time > curTime);
  }

  function daysOf(queue) {
    const map = new Map();
    for (const s of queue.slots || []) {
      const list = map.get(s.date) || [];
      list.push(s);
      map.set(s.date, list);
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([date, slots]) => ({
        date,
        slots: [...slots].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      }));
  }

  function findSlot(queue, id) {
    return (queue.slots || []).find(s => s.id === id);
  }

  function swap(queue, idA, idB, now) {
    const q = cloneQueue(queue);
    const slots = q.slots || [];
    const schedule = q.schedule || [];
    const a = slots.find(s => s.id === idA);
    if (!a) throw new Error(`Слот ${idA} не найден`);
    let b = slots.find(s => s.id === idB);
    if (!b) {
      const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(String(idB));
      if (m) {
        const [, date, time] = m;
        const streamSlot = schedule.find(s => s.time === time);
        const stream = streamSlot && streamSlot.stream;
        if (stream !== undefined) {
          const [curDate, curTime] = currentSlot(schedule, now);
          if (date > curDate || (date === curDate && time > curTime)) {
            b = {
              id: idB, date, time, stream,
              file_id: null, path: null,
              status: Object.fromEntries((q.platforms || []).map(p => [p, 'planned'])),
              error: null, posted_at: null,
            };
            slots.push(b);
          }
        }
      }
    }
    if (!b) throw new Error(`Слот ${idB} не найден`);
    if (!editable(a, schedule, now)) throw new Error(`Слот ${idA} уже нельзя менять`);
    if (!editable(b, schedule, now)) throw new Error(`Слот ${idB} уже нельзя менять`);
    const tmp = a.file_id; a.file_id = b.file_id; b.file_id = tmp;
    const tmp2 = a.path; a.path = b.path; b.path = tmp2;
    slots.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    return q;
  }

  function move(queue, idA, targetDate, targetTime, now) {
    const schedule = queue.schedule || [];
    const slots = queue.slots || [];
    const a = slots.find(s => s.id === idA);
    if (!a) throw new Error(`Слот ${idA} не найден`);
    if (targetTime) {
      return swap(queue, idA, `${targetDate}T${targetTime}`, now);
    }
    const [curDate, curTime] = currentSlot(schedule, now);
    const daySlots = slots.filter(s => s.date === targetDate).sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const freeEditable = daySlots.find(s => editable(s, schedule, now) && (s.file_id == null || s.file_id === ''));
    if (freeEditable) return swap(queue, idA, freeEditable.id, now);
    for (const s of [...schedule].sort((x, y) => (x.time < y.time ? -1 : x.time > y.time ? 1 : 0))) {
      const id = `${targetDate}T${s.time}`;
      if (slots.some(x => x.id === id)) continue;
      if (targetDate > curDate || (targetDate === curDate && s.time > curTime)) {
        return swap(queue, idA, id, now);
      }
    }
    const editableDay = daySlots.filter(s => editable(s, schedule, now));
    if (editableDay.length) return swap(queue, idA, editableDay[editableDay.length - 1].id, now);
    throw new Error("На этот день нет свободного места");
  }

  function moveUp(queue, id, now) {
    const slot = findSlot(queue, id);
    if (!slot) throw new Error(`Слот ${id} не найден`);
    const daySlots = (queue.slots || [])
      .filter(s => s.date === slot.date)
      .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const list = daySlots.filter(s => editable(s, queue.schedule || [], now));
    const i = list.findIndex(s => s.id === id);
    if (i <= 0) throw new Error("Дальше двигать некуда");
    return swap(queue, id, list[i - 1].id, now);
  }

  function moveDown(queue, id, now) {
    const slot = findSlot(queue, id);
    if (!slot) throw new Error(`Слот ${id} не найден`);
    const daySlots = (queue.slots || [])
      .filter(s => s.date === slot.date)
      .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const list = daySlots.filter(s => editable(s, queue.schedule || [], now));
    const i = list.findIndex(s => s.id === id);
    if (i < 0 || i === list.length - 1) throw new Error("Дальше двигать некуда");
    return swap(queue, id, list[i + 1].id, now);
  }

  function setSkip(queue, id, skip, now) {
    const q = cloneQueue(queue);
    const slot = findSlot(q, id);
    if (!slot) throw new Error(`Слот ${id} не найден`);
    const status = slot.status || {};
    if (skip) {
      if (!editable(slot, q.schedule || [], now)) throw new Error(`Слот ${id} уже нельзя менять`);
    } else {
      if (!isSkipped(slot)) throw new Error(`Слот ${id} не пропущен`);
      const [curDate, curTime] = currentSlot(q.schedule || [], now);
      if (!(slot.date > curDate || (slot.date === curDate && slot.time > curTime))) throw new Error(`Слот ${id} уже нельзя менять`);
    }
    for (const k of Object.keys(status)) status[k] = skip ? 'skipped' : 'planned';
    return q;
  }

  function parseWhen(text, now) {
    const today = bkkNow(now).date;
    const t = String(text).trim();
    const low = t.toLowerCase();
    if (low === 'today' || low === 'сегодня') return today;
    if (low === 'tomorrow' || low === 'завтра') return addDays(today, 1);
    if (low === 'послезавтра') return addDays(today, 2);
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
    if (iso) {
      if (dayValid(iso[1], iso[2], iso[3])) return t;
    }
    const dm = /^(\d{2})\.(\d{2})$/.exec(t);
    if (dm) {
      let year = Number(today.slice(0, 4));
      let cand = `${pad2(year)}-${dm[2]}-${dm[1]}`;
      if ((dayOf(today) - dayOf(cand)) / 86400000 > 60) {
        year += 1;
        cand = `${pad2(year)}-${dm[2]}-${dm[1]}`;
      }
      if (!dayValid(cand.slice(0, 4), cand.slice(5, 7), cand.slice(8, 10))) throw new Error(`Не понял дату: ${text}`);
      return cand;
    }
    const dmy = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(t);
    if (dmy) {
      if (!dayValid(dmy[3], dmy[2], dmy[1])) throw new Error(`Не понял дату: ${text}`);
      return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    }
    throw new Error(`Не понял дату: ${text}`);
  }

  function statusIcon(value) {
    const icons = { planned: '⏳', done: '✅', failed: '❌', skipped: '⏭' };
    return icons[value] || '?';
  }

  const PLATFORM_NAMES = { ig: "Instagram", vk: "ВК", vku: "ВК личная", fb: "Facebook", tg: "Telegram", pin: "Pinterest", tgbot: "TG-бот" };

  function warnings(queue) {
    const out = [];
    const stock = queue.stock || {};
    for (const k of Object.keys(stock)) {
      const e = stock[k];
      if (e && e.low) out.push(`Поток ${k}: осталось ${e.count} фото, хватит на ${e.days} дн. Закинь новые фото на Google Диск.`);
    }
    if (queue.updated) {
      const updatedMs = new Date(queue.updated).getTime();
      if (!isNaN(updatedMs) && Date.now() - updatedMs > 8 * 3600 * 1000) {
        out.push(`Очередь давно не обновлялась (последний синк: ${queue.updated})`);
      }
    }
    return out;
  }

  class GitHubStore {
    constructor(token, { repo = REPO, branch = BRANCH, fetchImpl } = {}) {
      this.token = token;
      this.repo = repo;
      this.branch = branch;
      // window.fetch must be called with window as `this`, not the store (Illegal invocation)
      this.fetchImpl = fetchImpl || ((...args) => globalThis.fetch(...args));
      this._imageCache = new Map();
    }

    _url(path) {
      return `https://api.github.com/repos/${this.repo}/${path}`;
    }

    _headers(accept) {
      return {
        Authorization: `Bearer ${this.token}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
      };
    }

    async getQueue() {
      const url = this._url(`contents/queue.json?ref=${this.branch}`);
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers: this._headers('application/vnd.github+json'),
        cache: 'no-store',
      });
      if (!res.ok) {
        let text = '';
        try { text = await res.text(); } catch (e) { text = ''; }
        const short = text || res.statusText || '';
        if (res.status === 401) throw new Error('Токен GitHub не подходит или истёк');
        throw new Error(`GitHub ${res.status}: ${short}`);
      }
      const data = await res.json();
      const queue = JSON.parse(base64Decode(data.content || ''));
      return { queue, sha: data.sha };
    }

    async putQueue(queue, sha, message) {
      const url = this._url(`contents/queue.json?ref=${this.branch}`);
      const body = JSON.stringify({
        message,
        content: base64Encode(JSON.stringify(queue, null, 1) + '\n'),
        sha,
        branch: this.branch,
      });
      const res = await this.fetchImpl(url, {
        method: 'PUT',
        headers: Object.assign({}, this._headers('application/vnd.github+json'), { 'Content-Type': 'application/json' }),
        body,
      });
      if (res.ok) {
        const data = await res.json();
        return data.sha;
      }
      let text = '';
      try { text = await res.text(); } catch (e) { text = ''; }
      const short = text || res.statusText || '';
      const err = new Error(`GitHub ${res.status}: ${short}`);
      if (res.status === 401) err.message = 'Токен GitHub не подходит или истёк';
      if (res.status === 409 || res.status === 422) err.conflict = true;
      throw err;
    }

    async update(mutator, message, retries = 4) {
      for (let i = 0; i <= retries; i++) {
        const { queue, sha } = await this.getQueue();
        const next = mutator(queue);
        try {
          await this.putQueue(next, sha, message);
          return next;
        } catch (err) {
          if (err && err.conflict) continue;
          throw err;
        }
      }
      throw new Error("Не удалось сохранить: очередь меняется одновременно");
    }

    async imageBlobUrl(kind, fileId) {
      const key = `${kind}/${fileId}`;
      if (this._imageCache.has(key)) return this._imageCache.get(key);
      const url = this._url(`contents/${encodeURIComponent(kind)}/${encodeURIComponent(fileId)}.jpg?ref=${this.branch}`);
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers: this._headers('application/vnd.github.raw'),
      });
      if (!res.ok) {
        let text = '';
        try { text = await res.text(); } catch (e) { text = ''; }
        const short = text || res.statusText || '';
        if (res.status === 401) throw new Error('Токен GitHub не подходит или истёк');
        throw new Error(`GitHub ${res.status}: ${short}`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      this._imageCache.set(key, blobUrl);
      return blobUrl;
    }

    async dispatch(workflowFile) {
      const url = this._url(`actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`);
      const res = await this.fetchImpl(url, {
        method: 'POST',
        headers: Object.assign({}, this._headers('application/vnd.github+json'), { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ ref: 'main' }),
      });
      if (res.status !== 204) {
        let text = '';
        try { text = await res.text(); } catch (e) { text = ''; }
        const short = text || res.statusText || '';
        const err = new Error(`GitHub ${res.status}: ${short}`);
        if (res.status === 401) err.message = 'Токен GitHub не подходит или истёк';
        throw err;
      }
    }
  }

  return {
    REPO,
    BRANCH,
    bkkNow,
    addDays,
    currentSlot,
    isPlanned,
    isSkipped,
    editable,
    daysOf,
    findSlot,
    swap,
    move,
    moveUp,
    moveDown,
    setSkip,
    parseWhen,
    statusIcon,
    PLATFORM_NAMES,
    warnings,
    GitHubStore,
  };
});
; return module.exports; })();
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = __put23core;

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
