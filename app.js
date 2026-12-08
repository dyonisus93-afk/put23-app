'use strict';

const core = window.StoriesCore;
const GitHubStore = core.GitHubStore;

const WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const TOKEN_KEY = 'put23_token';
const APP_VERSION = 'v9';

const PLATFORM_LABELS = { ig: 'IG', vk: 'ВК', vku: 'ВК-я', fb: 'FB', tg: 'TG', pin: 'PIN', tgbot: 'БОТ' };
function platformLabel(k) { return PLATFORM_LABELS[k] || k; }

let store = null;
let queue = null;
let lastLoad = 0;
let saving = false;
let syncTimer = null;

let activeTab = 'feed';

let galleryOpen = false;
let galleryPushed = false;
let galleryKeyHandler = null;
let galleryItems = [];
let galleryIndex = 0;

let sheetOverlay = null;

let drag = null; // { id, row, cell, x, y, raf }

const root = document.getElementById('root');
let toastEl = null;
let lazyObserver = null;

function el(tag, cls) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

function toast(msg) {
  if (!toastEl) {
    toastEl = el('div', 'toast');
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastEl._t);
  toastEl._t = setTimeout(() => toastEl.classList.remove('show'), 2500);
}

function dayLabel(date) {
  const bkk = core.bkkNow();
  const d = new Date(Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10))
  ));
  const wd = WEEKDAYS[d.getUTCDay()];
  const dd = date.slice(8, 10), mm = date.slice(5, 7);
  if (date === bkk.date) return `Сегодня, ${wd} ${dd}.${mm}`;
  if (date === core.addDays(bkk.date, 1)) return `Завтра, ${wd} ${dd}.${mm}`;
  return `${wd} ${dd}.${mm}`;
}

function fmtUpdated(updated) {
  if (!updated) return '—';
  const s = String(updated);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
    return `${s.slice(8, 10)}.${s.slice(5, 7)} ${s.slice(11, 13)}:${s.slice(14, 16)}`;
  }
  const d = new Date(s);
  return isNaN(d) ? '—' :
    `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ` +
    `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ---------- save pipeline: store.update on a fresh queue, then re-render ----------
async function mutate(fn, message) {
  if (!store) { render(); return; }
  saving = true;
  render();
  try {
    queue = await store.update(q => fn(q), message);
    render();
  } catch (e) {
    toast(e.message || 'Ошибка сохранения');
    render();
  } finally {
    saving = false;
    render();
  }
}

function ctrl(label, onClick) {
  const b = el('button', 'ctrl');
  b.textContent = label;
  if (saving) b.disabled = true;
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return b;
}

// ---------- lazy thumbnails via IntersectionObserver ----------
function setupLazy() {
  if (lazyObserver) lazyObserver.disconnect();
  lazyObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const img = entry.target;
      lazyObserver.unobserve(img);
      const fileId = img.dataset.file;
      if (!fileId) continue;
      store.imageBlobUrl('thumbs', fileId).then((url) => {
        img.src = url;
        img.classList.add('loaded');
      }).catch(() => {
        const ph = el('div', 'thumb-placeholder');
        ph.textContent = 'пусто';
        img.replaceWith(ph);
      });
    }
  }, { rootMargin: '200px', threshold: 0 });
  document.querySelectorAll('img.thumb.lazy:not([src])').forEach((img) => lazyObserver.observe(img));
}

// ---------- gallery ----------
function closeGallery() {
  if (!galleryOpen) return;
  galleryOpen = false;
  const ov = document.getElementById('gallery-overlay');
  if (ov) ov.remove();
  if (galleryKeyHandler) {
    document.removeEventListener('keydown', galleryKeyHandler);
    galleryKeyHandler = null;
  }
  if (galleryPushed) {
    galleryPushed = false;
    history.back();
  }
}

function openGallery(items, index) {
  galleryItems = items;
  galleryIndex = Math.max(0, Math.min(index, items.length - 1));
  galleryOpen = true;
  galleryPushed = true;
  history.pushState({ gallery: 1 }, '');

  const ov = el('div', 'gallery');
  ov.id = 'gallery-overlay';

  const btnClose = el('button', 'gallery-btn close'); btnClose.textContent = '×';
  const prev = el('button', 'gallery-btn nav prev'); prev.textContent = '‹';
  const next = el('button', 'gallery-btn nav next'); next.textContent = '›';
  const view = el('div', 'view');
  const img = document.createElement('img'); img.draggable = false; view.appendChild(img);
  const cap = el('div', 'cap');

  ov.appendChild(btnClose);
  ov.appendChild(prev);
  ov.appendChild(next);
  ov.appendChild(view);
  ov.appendChild(cap);
  document.body.appendChild(ov);
  requestAnimationFrame(() => ov.classList.add('open'));

  let sx = 0, sy = 0;

  function renderItem() {
    const it = galleryItems[galleryIndex];
    prev.disabled = galleryIndex === 0;
    next.disabled = galleryIndex >= galleryItems.length - 1;
    img.style.display = '';
    img.removeAttribute('src');
    store.imageBlobUrl('full', it.file_id).then((url) => {
      img.src = url;
    }).catch(() => {
      img.style.display = 'none';
    });
    cap.textContent = '';
    const line = el('div');
    if (it.time) {
      const t = el('span'); t.textContent = it.time + '  '; line.appendChild(t);
    }
    const p = el('span'); p.textContent = it.path || ''; line.appendChild(p);
    cap.appendChild(line);
    if (it.status) {
      const s = el('div');
      s.style.fontSize = '11px';
      let first = true;
      for (const k of Object.keys(it.status)) {
        if (!first) s.appendChild(document.createTextNode(' '));
        first = false;
        const b = el('span');
        b.textContent = core.statusIcon(it.status[k]) + ' ' + (core.PLATFORM_NAMES[k] || k);
        s.appendChild(b);
      }
      cap.appendChild(s);
    }
  }

  function goNext() {
    if (galleryIndex < galleryItems.length - 1) { galleryIndex += 1; renderItem(); }
  }
  function goPrev() {
    if (galleryIndex > 0) { galleryIndex -= 1; renderItem(); }
  }

  btnClose.addEventListener('click', (e) => { e.stopPropagation(); closeGallery(); });
  next.addEventListener('click', (e) => { e.stopPropagation(); goNext(); });
  prev.addEventListener('click', (e) => { e.stopPropagation(); goPrev(); });

  ov.addEventListener('pointerdown', (e) => { sx = e.clientX; sy = e.clientY; }, { passive: false });
  ov.addEventListener('pointerup', (e) => {
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      dx < 0 ? goNext() : goPrev();
    } else if (dy > 100) {
      closeGallery();
    }
  }, { passive: false });

  galleryKeyHandler = (e) => {
    if (e.key === 'Escape') closeGallery();
    else if (e.key === 'ArrowLeft') goPrev();
    else if (e.key === 'ArrowRight') goNext();
  };
  document.addEventListener('keydown', galleryKeyHandler);

  renderItem();
}

function openGalleryOfSlot(slot, daySlots) {
  const items = daySlots.filter((s) => s.file_id).map((s) => ({
    file_id: s.file_id, time: s.time, path: s.path, status: s.status,
  }));
  const index = items.findIndex((it) => it.file_id === slot.file_id);
  openGallery(items, Math.max(0, index));
}

// ---------- move bottom sheet "Перенести на…" ----------
function closeSheet() {
  if (!sheetOverlay) return;
  sheetOverlay.remove();
  sheetOverlay = null;
}

function openMoveSheet(slotId) {
  closeSheet();
  const now = new Date();
  const [curDate, curTime] = core.currentSlot(queue.schedule, now);
  const today = core.bkkNow().date;

  const ov = el('div', 'sheet-overlay');
  const panel = el('div', 'sheet');
  const head = el('div', 'head');
  const title = el('div', 'title'); title.textContent = 'Перенести на…';
  const btnCancel = el('button', 'btn'); btnCancel.textContent = 'Отмена';
  btnCancel.addEventListener('click', closeSheet);
  head.appendChild(title);
  head.appendChild(btnCancel);
  panel.appendChild(head);

  let any = false;
  for (let i = 0; i < 7; i++) {
    const date = core.addDays(today, i);
    const daySlots = (queue.slots || []).filter((s) => s.date === date);
    const byTime = {};
    for (const s of daySlots) byTime[s.time] = s;

    const sec = el('div', 'sheet-section');
    const dayHead = el('div', 'sheet-day'); dayHead.textContent = dayLabel(date);
    sec.appendChild(dayHead);

    for (const sched of (queue.schedule || [])) {
      const time = sched.time;
      const future = date > curDate || (date === curDate && time > curTime);
      if (!future) continue;

      const row = el('div', 'sheet-row');
      const left = el('div');
      const t = el('strong'); t.textContent = time;
      const st = el('div', 'slot-stream'); st.textContent = sched.stream;
      left.appendChild(t);
      left.appendChild(st);
      row.appendChild(left);

      const right = el('div');
      const slot = byTime[time];
      if (slot) {
        right.textContent = 'занято';
      } else {
        const free = el('span', 'free'); free.textContent = 'свободно';
        right.appendChild(free);
      }
      row.appendChild(right);

      row.addEventListener('click', () => {
        closeSheet();
        mutate(q => core.move(q, slotId, date, time, new Date()), `app: move ${slotId} ${date} ${time}`);
      });
      sec.appendChild(row);
      any = true;
    }
    panel.appendChild(sec);
  }

  if (!any) {
    const empty = el('div', 'sheet-row');
    empty.style.justifyContent = 'center';
    empty.textContent = 'Нет свободных времён';
    panel.appendChild(empty);
  }

  ov.appendChild(panel);
  document.body.appendChild(ov);
  sheetOverlay = ov;
  requestAnimationFrame(() => { ov.classList.add('open'); });
  ov.addEventListener('click', (e) => { if (e.target === ov) closeSheet(); });
}

// ---------- settings sheet ----------
function openSettings() {
  closeSheet();
  const ov = el('div', 'sheet-overlay');
  const panel = el('div', 'sheet');
  const head = el('div', 'head');
  const title = el('div', 'title'); title.textContent = 'Настройки';
  const btnCancel = el('button', 'btn'); btnCancel.textContent = 'Закрыть';
  btnCancel.addEventListener('click', closeSheet);
  head.appendChild(title);
  head.appendChild(btnCancel);
  panel.appendChild(head);

  const repo = el('div', 'sheet-row');
  repo.style.justifyContent = 'space-between';
  repo.style.cursor = 'default';
  const repoLabel = el('div'); repoLabel.textContent = 'Репозиторий';
  const repoValue = el('div'); repoValue.textContent = core.REPO;
  repo.appendChild(repoLabel);
  repo.appendChild(repoValue);
  panel.appendChild(repo);

  const harness = el('div', 'sheet-row');
  harness.style.flexDirection = 'column';
  harness.style.alignItems = 'stretch';
  harness.style.gap = '8px';
  harness.style.cursor = 'default';
  const hNote = el('div');
  hNote.textContent = 'DeepSeek Harness: скачайте оба файла, они лягут в «Загрузки».';
  const btnCli = el('button', 'btn');
  btnCli.textContent = 'Скачать команду stories-android.js';
  btnCli.addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = 'stories-android.js?v=' + APP_VERSION;
    a.download = 'stories-android.js';
    document.body.appendChild(a); a.click(); a.remove();
  });
  const btnTok = el('button', 'btn');
  btnTok.textContent = 'Файл токена для Harness';
  btnTok.addEventListener('click', () => {
    const token = localStorage.getItem(TOKEN_KEY) || '';
    if (!token) { toast('Сначала войдите'); return; }
    const url = URL.createObjectURL(new Blob([token], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'put23_token.txt';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
  harness.appendChild(hNote);
  harness.appendChild(btnCli);
  harness.appendChild(btnTok);
  panel.appendChild(harness);

  const btnExit = el('button', 'btn');
  btnExit.textContent = 'Выйти';
  btnExit.style.width = '100%';
  btnExit.addEventListener('click', () => {
    localStorage.removeItem(TOKEN_KEY);
    store = null;
    queue = null;
    closeSheet();
    render();
  });
  panel.appendChild(btnExit);

  ov.appendChild(panel);
  document.body.appendChild(ov);
  sheetOverlay = ov;
  requestAnimationFrame(() => { ov.classList.add('open'); });
  ov.addEventListener('click', (e) => { if (e.target === ov) closeSheet(); });
}

// ---------- slot row ----------
function bindThumbEvents(cell, img, slot, daySlots) {
  let timer = null;
  let startX = 0, startY = 0;

  const down = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    startX = e.clientX; startY = e.clientY;
    try { cell.setPointerCapture(e.pointerId); } catch (e) { /* ignore */ }
    timer = setTimeout(() => {
      timer = null;
      if (slot.file_id && core.editable(slot, queue.schedule, new Date())) {
        startDrag(cell, slot, e);
      }
    }, 300);
  };
  const move = (e) => {
    if (timer && (Math.abs(e.clientX - startX) > 8 || Math.abs(e.clientY - startY) > 8)) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const up = (e) => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
      if (slot.file_id) openGalleryOfSlot(slot, daySlots);
    }
  };
  cell.addEventListener('pointerdown', down, { passive: false });
  cell.addEventListener('pointermove', move, { passive: false });
  cell.addEventListener('pointerup', up);
  cell.addEventListener('pointercancel', () => { if (timer) { clearTimeout(timer); timer = null; } });
}

function buildSlotRow(slot, now, daySlots) {
  const row = el('div', 'slot-row');
  row.dataset.id = slot.id;
  const editable = core.editable(slot, queue.schedule, now);
  if (editable) row.classList.add('editable');
  if (core.isSkipped(slot)) row.classList.add('skipped');
  const [curDate, curTime] = core.currentSlot(queue.schedule, now);
  if (slot.date === curDate && slot.time === curTime) row.classList.add('current');
  const isFuture = slot.date > curDate || (slot.date === curDate && slot.time > curTime);

  // left column: time (bold), stream badge under it, "сейчас" tag under that
  const left = el('div', 'slot-left');
  const time = el('div', 'slot-time');
  time.textContent = slot.time;
  left.appendChild(time);
  const stream = el('div', 'slot-stream'); stream.textContent = slot.stream;
  left.appendChild(stream);
  if (slot.date === curDate && slot.time === curTime) {
    const tag = el('span', 'now-tag'); tag.textContent = 'сейчас';
    left.appendChild(tag);
  }
  row.appendChild(left);

  // thumbnail column
  const cell = el('div', 'thumb-cell');
  if (slot.file_id) {
    const img = document.createElement('img');
    img.className = 'thumb lazy';
    img.dataset.file = slot.file_id;
    img.draggable = false;
    img.alt = '';
    cell.appendChild(img);
    bindThumbEvents(cell, img, slot, daySlots);
  } else {
    const ph = el('div', 'thumb-placeholder'); ph.textContent = 'пусто';
    cell.appendChild(ph);
  }
  row.appendChild(cell);

  // info column
  const info = el('div', 'slot-info');

  const path = el('div', 'slot-path');
  path.textContent = slot.path || '';
  info.appendChild(path);

  const statuses = el('div', 'statuses');
  if (core.isSkipped(slot)) {
    const tag = el('span', 'status st-skipped'); tag.textContent = 'пропуск';
    statuses.appendChild(tag);
  } else {
    for (const k of Object.keys(slot.status || {})) {
      const b = el('span', 'status st-' + slot.status[k]);
      b.textContent = platformLabel(k) + ' ' + core.statusIcon(slot.status[k]);
      statuses.appendChild(b);
    }
  }
  info.appendChild(statuses);

  if (slot.error) {
    const err = el('div', 'error'); err.textContent = slot.error; info.appendChild(err);
  }

  if (editable) {
    const controls = el('div', 'controls');
    controls.appendChild(ctrl('▲', () => mutate(q => core.moveUp(q, slot.id, new Date()), `app: up ${slot.id}`)));
    controls.appendChild(ctrl('▼', () => mutate(q => core.moveDown(q, slot.id, new Date()), `app: down ${slot.id}`)));
    controls.appendChild(ctrl('↔', () => openMoveSheet(slot.id)));
    controls.appendChild(ctrl('⏭', () => {
      const skip = !core.isSkipped(slot);
      mutate(q => core.setSkip(q, slot.id, skip, new Date()), `app: ${skip ? 'skip' : 'unskip'} ${slot.id}`);
    }));
    info.appendChild(controls);
  } else if (core.isSkipped(slot) && isFuture) {
    const controls = el('div', 'controls');
    controls.appendChild(ctrl('↩ вернуть', () => {
      mutate(q => core.setSkip(q, slot.id, false, new Date()), `app: unskip ${slot.id}`);
    }));
    info.appendChild(controls);
  }
  row.appendChild(info);
  return row;
}

// ---------- drag & drop (pointer events, long-press 300 ms on the thumbnail) ----------
function startDrag(cell, slot, e) {
  drag = {
    id: slot.id,
    row: cell.closest('.slot-row'),
    cell: cell,
    x: e.clientX,
    y: e.clientY,
  };
  const clone = document.createElement('div');
  clone.className = 'clone';
  const visual = cell.firstElementChild;
  if (visual) {
    const copy = visual.cloneNode(true);
    if (copy.tagName === 'IMG' && copy.src) { copy.src = copy.src; }
    copy.style.width = '64px';
    copy.style.height = '114px';
    copy.style.fontSize = '11px';
    clone.appendChild(copy);
  }
  clone.style.left = (e.clientX - 32) + 'px';
  clone.style.top = (e.clientY - 57) + 'px';
  document.body.appendChild(clone);
  drag.clone = clone;

  drag.row.classList.add('drag-source');
  document.body.classList.add('dragging');

  drag._move = (ev) => onDragMove(ev);
  drag._up = (ev) => onDragUp(ev);
  cell.addEventListener('pointermove', drag._move, { passive: false });
  cell.addEventListener('pointerup', drag._up);
  cell.addEventListener('pointercancel', endDrag);

  drag.raf = requestAnimationFrame(autoscroll);
}

let dragOverRow = null;
function setDragOver(row) {
  if (dragOverRow === row) return;
  if (dragOverRow) dragOverRow.classList.remove('drag-over');
  dragOverRow = row;
  if (row) row.classList.add('drag-over');
}

function onDragMove(e) {
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (drag.clone) {
    drag.clone.style.left = (e.clientX - 32) + 'px';
    drag.clone.style.top = (e.clientY - 57) + 'px';
  }
  let over = null;
  const target = document.elementFromPoint(e.clientX, e.clientY);
  if (target) {
    const row = target.closest('.slot-row');
    if (row && row !== drag.row && row.classList.contains('editable')) over = row;
  }
  setDragOver(over);
}

function onDragUp(e) {
  if (!drag) return;
  onDragMove(e);
  endDrag();
}

function autoscroll() {
  if (!drag) return;
  const y = drag.y;
  if (y < 60) window.scrollBy(0, -6);
  else if (y > window.innerHeight - 60) window.scrollBy(0, 6);
  drag.raf = requestAnimationFrame(autoscroll);
}

function endDrag() {
  if (!drag) return;
  cancelAnimationFrame(drag.raf);
  if (drag._move) drag.cell.removeEventListener('pointermove', drag._move);
  if (drag._up) drag.cell.removeEventListener('pointerup', drag._up);
  drag.cell.removeEventListener('pointercancel', endDrag);
  try { drag.cell.releasePointerCapture(); } catch (e) { /* ignore */ }
  document.body.classList.remove('dragging');
  if (drag.row) drag.row.classList.remove('drag-source');
  setDragOver(null);
  if (drag.clone) drag.clone.remove();

  const target = document.elementFromPoint(drag.x, drag.y);
  const row = target ? target.closest('.slot-row') : null;
  if (row && row !== drag.row && row.dataset.id && row.classList.contains('editable')) {
    const fromId = drag.id, toId = row.dataset.id;
    mutate(q => core.swap(q, fromId, toId, new Date()), `app: swap-drag ${fromId} ${toId}`);
  } else {
    render();
  }
  drag = null;
}

// ---------- tabs / sections ----------
function renderFeed(now) {
  const feed = el('div', 'feed');
  const yesterday = core.addDays(core.bkkNow().date, -1);
  const days = (core.daysOf(queue) || []).filter((d) => d.date >= yesterday);
  for (const day of days) {
    const card = el('div', 'day-card');
    const head = el('div', 'day-head');
    head.textContent = dayLabel(day.date);
    card.appendChild(head);
    for (const slot of day.slots) {
      card.appendChild(buildSlotRow(slot, now, day.slots));
    }
    feed.appendChild(card);
  }
  return feed;
}

function renderPool() {
  const pool = el('div', 'pool');
  for (const stream of Object.keys(queue.pool || {})) {
    const stockItem = (queue.stock || {})[stream] || {};
    const head = el('div', 'pool-head');
    head.textContent = `Поток ${stream} — ${stockItem.count || 0} фото, хватит на ${stockItem.days || 0} дн.`;
    pool.appendChild(head);

    const grid = el('div', 'grid');
    const items = (queue.pool[stream] || []).map((p) => ({ file_id: p.id, path: p.path }));
    for (let i = 0; i < (queue.pool[stream] || []).length; i++) {
      const p = (queue.pool[stream] || [])[i];
      const cell = el('div', 'pool-cell');
      const img = document.createElement('img');
      img.className = 'thumb lazy';
      img.dataset.file = p.id;
      img.draggable = false;
      img.alt = '';
      cell.appendChild(img);
      cell.addEventListener('click', () => openGallery(items, i));
      grid.appendChild(cell);
    }
    pool.appendChild(grid);
  }
  return pool;
}

// ---------- load error state ----------
function renderLoadError(message) {
  root.innerHTML = '';

  const bar = el('div', 'topbar');
  const title = el('div', 'title'); title.textContent = 'Сторис';
  const btnReload = el('button', 'btn'); btnReload.textContent = '↻';
  btnReload.title = 'Перезагрузка';
  btnReload.addEventListener('click', reload);
  bar.appendChild(title);
  bar.appendChild(btnReload);
  root.appendChild(bar);

  const section = el('div', 'section');
  const box = el('div', 'load-error');
  const msg = el('div'); msg.textContent = 'Не удалось загрузить очередь: ' + message;
  const btn = el('button', 'btn'); btn.textContent = 'Повторить';
  btn.addEventListener('click', reload);
  box.appendChild(msg);
  box.appendChild(btn);
  section.appendChild(box);
  root.appendChild(section);

  const foot = el('div', 'footer');
  foot.textContent = 'Обновлено: ' + fmtUpdated(queue && queue.updated ? queue.updated : null) + ' · ' + APP_VERSION;
  root.appendChild(foot);
}

// ---------- main render ----------
function renderApp() {
  const now = new Date();
  const warns = core.warnings(queue || {});
  const yesterday = core.addDays(core.bkkNow().date, -1);

  root.innerHTML = '';

  const bar = el('div', 'topbar');
  const title = el('div', 'title'); title.textContent = 'Сторис';

  const btnReload = el('button', 'btn'); btnReload.textContent = '↻';
  btnReload.title = 'Перезагрузка';
  btnReload.addEventListener('click', reload);

  const btnSync = el('button', 'btn'); btnSync.textContent = 'Синк';
  btnSync.addEventListener('click', doSync);

  const btnSettings = el('button', 'btn'); btnSettings.textContent = '⚙';
  btnSettings.title = 'Настройки';
  btnSettings.addEventListener('click', openSettings);

  bar.appendChild(title);
  bar.appendChild(btnReload);
  bar.appendChild(btnSync);
  bar.appendChild(btnSettings);
  if (saving) {
    const sp = el('div', 'spinner'); bar.appendChild(sp);
  }
  root.appendChild(bar);

  const warnBox = el('div', 'warn');
  if (warns.length) {
    for (const w of warns) {
      const line = el('div', 'warn-line');
      if (w.startsWith('Поток ')) line.classList.add('low');
      line.textContent = w;
      warnBox.appendChild(line);
    }
  } else {
    warnBox.style.display = 'none';
  }
  root.appendChild(warnBox);

  const tabs = el('div', 'tabs');
  const tabFeed = el('button', 'tab'); tabFeed.textContent = 'Лента';
  const tabPool = el('button', 'tab'); tabPool.textContent = 'Пул';
  if (activeTab === 'feed') tabFeed.classList.add('active'); else tabPool.classList.add('active');
  tabFeed.addEventListener('click', () => { activeTab = 'feed'; render(); });
  tabPool.addEventListener('click', () => { activeTab = 'pool'; render(); });
  tabs.appendChild(tabFeed);
  tabs.appendChild(tabPool);
  root.appendChild(tabs);

  const section = el('div', 'section');
  if (!queue) {
    const loading = el('div', 'load-error');
    loading.textContent = 'Загружаю очередь…';
    section.appendChild(loading);
  } else if (activeTab === 'feed') {
    section.appendChild(renderFeed(now));
  } else {
    section.appendChild(renderPool());
  }
  root.appendChild(section);

  const foot = el('div', 'footer');
  foot.textContent = 'Обновлено: ' + fmtUpdated(queue && queue.updated ? queue.updated : null) + ' · ' + APP_VERSION;
  root.appendChild(foot);

  if (saving) root.classList.add('saving'); else root.classList.remove('saving');

  setupLazy();
}

function renderLogin() {
  root.innerHTML = '';
  const wrap = el('div', 'login');
  const card = el('div', 'card');
  wrap.appendChild(card);
  const p = el('p');
  p.textContent = 'Нужен токен GitHub (fine-grained) с доступом к репозиторию put23-stories: Contents — Read and write, Actions — Read and write. Создать: github.com → Settings → Developer settings → Fine-grained tokens.';
  const input = el('input'); input.type = 'password'; input.placeholder = 'Токен GitHub';
  const btn = el('button', 'btn'); btn.textContent = 'Сохранить';
  const msg = el('div', 'msg');
  btn.addEventListener('click', async () => {
    const token = input.value.trim();
    if (!token) { msg.textContent = 'Введите токен'; return; }
    msg.textContent = '';
    const s = new GitHubStore(token);
    let result;
    try {
      result = await s.getQueue();
    } catch (e) {
      msg.textContent = e.message || 'Ошибка';
      return;
    }
    store = s;
    queue = result.queue;
    localStorage.setItem(TOKEN_KEY, token);
    lastLoad = Date.now();
    render();
  });
  card.appendChild(p);
  card.appendChild(input);
  card.appendChild(btn);
  card.appendChild(msg);
  const ver = el('div', 'ver'); ver.textContent = 'версия ' + APP_VERSION; ver.style.cssText = 'margin-top:12px;font-size:12px;opacity:.6';
  card.appendChild(ver);
  root.appendChild(wrap);
}

function render() {
  root.classList.remove('saving');
  if (!store) { renderLogin(); return; }
  if (!queue) { renderApp(); return; }
  renderApp();
}

// ---------- network ----------
async function reload() {
  if (!store) { render(); return; }
  lastLoad = Date.now();
  try {
    const result = await store.getQueue();
    queue = result.queue;
    render();
  } catch (e) {
    console.error(e);
    if (e && e.message === 'Токен GitHub не подходит или истёк') {
      // stored token is dead: back to the login screen instead of a dead end
      localStorage.removeItem(TOKEN_KEY);
      store = null;
      queue = null;
      renderLogin();
      const m = document.querySelector('.login .msg');
      if (m) m.textContent = e.message + '. Вставь новый токен.';
      return;
    }
    toast(e.message || 'Ошибка загрузки');
    if (queue === null) renderLoadError(e.message || 'Ошибка загрузки');
  }
}

async function doSync() {
  if (!store) { render(); return; }
  try {
    await store.dispatch('queue-sync.yml');
    toast('Синк запущен, обновлю через 3 минуты');
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(reload, 180000);
  } catch (e) {
    toast(e.message || 'Ошибка синка');
  }
}

// ---------- lifecycle ----------
document.addEventListener('visibilitychange', () => {
  if (store && document.visibilityState === 'visible' && Date.now() - lastLoad > 60000) {
    reload();
  }
});

window.addEventListener('popstate', () => {
  // the back button already removed our history entry: don't go back a second time
  galleryPushed = false;
  if (galleryOpen) closeGallery();
});

function init() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    store = new GitHubStore(token);
    renderApp();
    reload();
  } else {
    renderLogin();
  }
}

init();
