import { fetchIncidents, ack } from './api.js';

const REFRESH_MS = 2000; // R4

const board = document.querySelector('[data-testid="board"]');
const loader = document.querySelector('[data-testid="loader"]');
const empty = document.querySelector('[data-testid="empty"]');
const list = document.querySelector('[data-testid="incident-list"]');
const status = document.querySelector('[data-role="status"]');

/** id -> <li>, so a refresh only adds what is new and keeps each row's ack state (R1, R2). */
const rows = new Map();
/** id -> ackedAt for incidents acked from this board. */
const acked = new Map();

// R5: the viewer's own zone and locale order (dd/mm for EU locales); the <time datetime> keeps full UTC.
const timeFormat = new Intl.DateTimeFormat(navigator.languages?.length ? navigator.languages : undefined, {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});
const zoneName = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function localTime(iso) {
  return timeFormat.format(new Date(iso));
}

function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function ackedMark(at) {
  return el('span', { 'data-testid': 'acked', class: 'acked', title: `acked ${at}` }, `acked ${localTime(at)}`);
}

function buildRow(i) {
  const li = el('li', { 'data-testid': 'incident-row', 'data-id': i.id, class: `row ${i.severity}` });
  li.append(
    el('span', { class: 'id' }, i.id),
    el('span', { class: 'sev' }, i.severity),
    el('span', { class: 'what' }, `${i.service} · ${i.region} · ${i.summary}`),
    el('time', { datetime: i.openedAt, title: `${i.openedAt} (UTC)` }, localTime(i.openedAt)),
  );
  const cell = el('span', { class: 'action' });
  if (acked.has(i.id)) {
    li.classList.add('is-acked');
    cell.append(ackedMark(acked.get(i.id)));
  } else {
    const btn = el('button', { type: 'button', 'data-testid': 'ack', class: 'ack' }, 'Ack');
    // R7: Ack asks to confirm first, naming the incident this row holds.
    btn.addEventListener('click', () => askToConfirm(i, () => onAck(i.id, li, cell, btn)));
    cell.append(btn);
  }
  li.append(cell);
  return li;
}

// R7: the confirm. It names the incident id the clicked row holds, so an Ack that landed on the wrong row
// (the list moves while new incidents arrive) shows the wrong id before anything is sent.
const confirmBox = document.querySelector('[data-testid="confirm"]');
const confirmText = confirmBox.querySelector('[data-role="confirm-text"]');
const confirmAck = confirmBox.querySelector('[data-testid="confirm-ack"]');
const confirmCancel = confirmBox.querySelector('[data-testid="confirm-cancel"]');
let onConfirm = null;

function askToConfirm(i, then) {
  onConfirm = then;
  confirmText.replaceChildren(
    'Ack ',
    el('strong', { class: 'confirm-id' }, i.id),
    ` · ${i.severity} · ${i.service} · ${i.region} · ${i.summary}?`,
  );
  confirmAck.textContent = `Ack ${i.id}`;
  if (!confirmBox.open) confirmBox.showModal();
  confirmAck.focus();
}

function closeConfirm() {
  onConfirm = null;
  if (confirmBox.open) confirmBox.close();
}

confirmAck.addEventListener('click', () => {
  const then = onConfirm;
  closeConfirm();
  then?.();
});
confirmCancel.addEventListener('click', closeConfirm);
confirmBox.addEventListener('close', () => (onConfirm = null)); // Escape closes it too

async function onAck(id, li, cell, btn) {
  btn.disabled = true;
  btn.textContent = 'Acking…';
  try {
    const reply = await ack(id); // R2: api.ack keeps the receipt and logs it
    acked.set(id, reply.ackedAt);
    li.classList.add('is-acked');
    cell.replaceChildren(ackedMark(reply.ackedAt));
  } catch (err) {
    console.error(err);
    btn.disabled = false;
    btn.textContent = 'Ack';
    setStatus(`ack failed for ${id}: retry`, true);
  }
}

/** Newest first (R1): new incidents go on top; rows already on screen stay as they are. */
function render(incidents) {
  const sorted = incidents; // the API answers newest first
  let anchor = null; // the node the next row goes after
  for (const i of sorted) {
    let li = rows.get(i.id);
    if (!li) {
      li = buildRow(i);
      rows.set(i.id, li);
      li.classList.add('is-new');
      setTimeout(() => li.classList.remove('is-new'), 1500);
    }
    const want = anchor ? anchor.nextSibling : list.firstChild;
    if (li !== want) list.insertBefore(li, want);
    anchor = li;
  }
  // drop rows the API no longer lists
  const live = new Set(sorted.map((i) => i.id));
  for (const [id, li] of rows) {
    if (!live.has(id)) {
      li.remove();
      rows.delete(id);
    }
  }
  empty.hidden = sorted.length > 0;
}

function setStatus(text, warn = false) {
  status.textContent = text;
  status.classList.toggle('warn', warn);
}

async function refresh() {
  try {
    const page = await fetchIncidents();
    render(page.incidents);
    loader?.remove(); // R3: gone once incidents load
    board.setAttribute('aria-busy', 'false');
    setStatus(`live · updated ${new Date(page.updatedAt).toLocaleTimeString()} · times in ${zoneName}`);
  } catch (err) {
    console.error(err);
    setStatus('connection problem: retrying', true);
  } finally {
    setTimeout(refresh, REFRESH_MS); // R4: every 2 s while the page is open
  }
}

board.setAttribute('aria-busy', 'true');
refresh();
