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
