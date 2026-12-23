/**
 * Host half of the 职场工作台 bundle.
 * Only job: persist the four widgets' data at <DSH_HOME>/workbench/data.json
 * through a same-origin HTTP API at /api/workbench/state.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const DATA_DIR = path.join(DSH_HOME, 'workbench');
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const MAX_BODY = 512 * 1024;

const DEFAULT_STATE = {
  version: 1,
  offTime: '18:00',
  notes: [],
  reviews: {},
  pomodoro: { focusMin: 25, breakMin: 5 },
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

function isoDate(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function clampInt(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, Math.round(n)));
}

export function normalizeState(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const offTime = typeof src.offTime === 'string' && /^\d{2}:\d{2}$/.test(src.offTime) ? src.offTime : DEFAULT_STATE.offTime;
  const notes = Array.isArray(src.notes)
    ? src.notes
        .filter((n) => n && typeof n === 'object' && typeof n.text === 'string' && n.text.trim())
        .slice(0, 2000)
        .map((n) => ({
          id: typeof n.id === 'string' && n.id ? n.id : 'n' + Math.random().toString(36).slice(2, 10),
          text: String(n.text).slice(0, 4000),
          category: typeof n.category === 'string' && n.category ? n.category : '待办',
          color: typeof n.color === 'string' && n.color ? n.color : 'yellow',
          done: n.done === true,
          createdAt: Number.isFinite(Number(n.createdAt)) ? Number(n.createdAt) : Date.now(),
        }))
    : [];
  const reviews = {};
  if (src.reviews && typeof src.reviews === 'object' && !Array.isArray(src.reviews)) {
    for (const [date, rec] of Object.entries(src.reviews)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !rec || typeof rec !== 'object') continue;
      reviews[date] = {
        done: typeof rec.done === 'string' ? rec.done.slice(0, 5000) : '',
        gain: typeof rec.gain === 'string' ? rec.gain.slice(0, 5000) : '',
        tomorrow: typeof rec.tomorrow === 'string' ? rec.tomorrow.slice(0, 5000) : '',
        updatedAt: Number.isFinite(Number(rec.updatedAt)) ? Number(rec.updatedAt) : 0,
      };
    }
  }
  const p = src.pomodoro && typeof src.pomodoro === 'object' ? src.pomodoro : {};
  return {
    version: 1,
    offTime,
    notes,
    reviews,
    pomodoro: {
      focusMin: clampInt(p.focusMin, 1, 180, 25),
      breakMin: clampInt(p.breakMin, 1, 60, 5),
    },
  };
}

async function loadState() {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    return normalizeState(JSON.parse(raw));
  } catch (err) {
    if (err && err.code === 'ENOENT') return normalizeState({});
    throw err;
  }
}

async function saveState(state) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.' + process.pid + '.' + Date.now() + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(state, null, 1), 'utf8');
  await fs.rename(tmp, DATA_FILE);
}

function sendJson(res, status, payload) {
  if (res.destroyed || res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('body too large'));
        try { req.destroy(); } catch { /* noop */ }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (err) {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });
}

async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    let sub = url.pathname;
    const marker = '/api/workbench';
    const i = sub.indexOf(marker);
    if (i >= 0) sub = sub.slice(i + marker.length);
    sub = sub.replace(/\/+$/, '') || '/';
    const method = String(req.method || 'GET').toUpperCase();

    if (method === 'GET' && (sub === '/state' || sub === '/')) {
      const data = await loadState();
      return sendJson(res, 200, { ok: true, data, file: DATA_FILE });
    }
    if (method === 'POST' && sub === '/state') {
      const body = await readBody(req);
      const next = normalizeState(body);
      await saveState(next);
      return sendJson(res, 200, { ok: true, data: next });
    }
    return sendJson(res, 404, { ok: false, error: 'not-found' });
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    return sendJson(res, msg === 'body too large' ? 413 : 400, { ok: false, error: msg });
  }
}

export function apply(ctx) {
  if (typeof ctx.inject !== 'function') return;
  ctx.inject(['webServer'], (scoped) => {
    try {
      scoped.effect(
        () => scoped.webServer.register({ kind: 'prefix', path: '/api/workbench', handler }),
        'dsh-workbench: /api/workbench state api',
      );
    } catch (err) {
      ctx.logger && ctx.logger.warn && ctx.logger.warn('dsh-workbench: api route failed', err);
    }
  });
}

export { isoDate, handler as __handler };
