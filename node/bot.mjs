// Granite Options Theta — live paper bot for predicted-options-all-week-01.
// Option only (asset_class option). Long premium is a variance + theta
// bleed under MPPM(gamma=10), so sizing is deliberately tiny: at most 1.5%
// of equity in premium per contract, 4% total, directional only with the
// BTC trend (long call in uptrend, long put in downtrend, flat in chop),
// expiry after the race end, never short options (no margin/liquidation).
// Contract: Deribit-style BTC_USDC-<DDMMMYY>-<strike>-C/P, strike near
// spot, discovered from Deribit's public instrument list; override with
// OPTION_SYMBOL if the venue rejects the constructed name (check DRY_RUN
// and the first small order before trusting it).
// Env: CT_API_KEY, RACE_COMMIT8 (required, never commit), STATE_FILE
// (per-contest!), DRY_RUN=1, ONCE=1, OPTION_SYMBOL, POLL_INTERVAL_SEC.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const RACE_END = Date.parse('2027-01-04T21:30:00Z');
const MAX_PREMIUM_FRAC = 0.015, MAX_TOTAL_FRAC = 0.04;
const MONTHS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];

function need(n) { const v = process.env[n]?.trim(); if (!v) throw new Error(`Missing ${n}`); return v; }
async function getJson(url, init = {}) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  const t = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status} ${new URL(url).host}: ${t.slice(0, 200)}`);
  return JSON.parse(t);
}
const ema = (xs, p) => { const k = 2 / (p + 1); let e = xs[0]; for (const x of xs) e = x * k + e * (1 - k); return e; };

export function direction(closes) {
  const trend = ema(closes.slice(-96), 6) / ema(closes.slice(-192), 24) - 1;
  if (trend > 0.004) return 'C';
  if (trend < -0.004) return 'P';
  return null; // chop: theta wins, stay flat
}

async function pickContract(side, spot) {
  if (process.env.OPTION_SYMBOL?.trim()) return process.env.OPTION_SYMBOL.trim();
  const doc = await getJson(
    'https://www.deribit.com/api/v2/public/get_instruments?currency=BTC&kind=option&expired=false');
  const rows = (doc?.result ?? []).filter((r) =>
    r.option_type === (side === 'C' ? 'call' : 'put')
    && r.expiration_timestamp > RACE_END
    && r.expiration_timestamp < RACE_END + 21 * 86400e3);
  if (!rows.length) throw new Error('no Deribit BTC option expiring after race end');
  rows.sort((a, b) =>
    (Math.abs(a.strike - spot) + (a.expiration_timestamp - RACE_END) / 86400e3 * spot * 0.002)
    - (Math.abs(b.strike - spot) + (b.expiration_timestamp - RACE_END) / 86400e3 * spot * 0.002));
  const r = rows[0];
  const d = new Date(r.expiration_timestamp);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const yy = String(d.getUTCFullYear()).slice(2);
  return `BTC_USDC-${dd}${MONTHS[d.getUTCMonth()]}${yy}-${r.strike}-${side}`;
}

function loadState(p) {
  try { return JSON.parse(readFileSync(p, 'utf8')); }
  catch { return { seq: Math.floor(Date.now() / 1000), peak: 0, fills: 0, flatUntil: 0, heldSymbol: null }; }
}

async function step(cfg) {
  const api = (path, init = {}) => getJson(cfg.base + path, {
    ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.key}` },
  });
  const [acct, pos] = await Promise.all([api('/v1/account'), api('/v1/positions')]);
  const equity = Number(acct.equity ?? 0);
  if (!(equity > 0)) throw new Error('equity unavailable');
  const s = cfg.state;
  s.peak = Math.max(s.peak, equity);
  const dd = 1 - equity / s.peak;
  const doc = await getJson('https://api.kraken.com/0/public/OHLC?assetVersion=1&pair=BTC/USD&interval=60');
  const closes = (doc?.result?.['BTC/USD'] ?? []).map((r) => Number(r[4]));
  if (closes.length < 60) throw new Error('short BTC OHLC');
  const spot = closes.at(-1);
  const side = dd >= 0.02 ? null : direction(closes);
  const held = (pos.items ?? []).filter((p) => Number(p.qty ?? 0) !== 0);
  const needFills = s.fills < 10 && (RACE_END - Date.now()) < 3 * 86400e3;

  const send = async (order) => {
    s.seq += 1;
    order.client_order_id = `mf1.${cfg.commit8}.${s.seq}`;
    if (cfg.dry) { console.log('[dry]', JSON.stringify(order)); return; }
    const a = await api('/v1/orders', { method: 'POST', body: JSON.stringify(order) });
    s.fills += 1;
    console.log(new Date().toISOString(), order.side, order.symbol, a.order?.status ?? 'accepted', 'fills', s.fills);
  };

  // Exit anything held when trend flips / drawdown guard / race nearly over.
  for (const p of held) {
    const want = side && String(p.symbol).endsWith('-' + side) && Date.now() < RACE_END - 6 * 3600e3;
    if (!want) {
      try {
        await send({ symbol: String(p.symbol), asset_class: 'option', side: 'sell',
          type: 'market', time_in_force: 'gtc', qty: String(p.qty) });
      } catch (e) { console.error('exit refused:', e.message); }
    }
  }
  if (side && held.length === 0 && Date.now() < RACE_END - 6 * 3600e3) {
    try {
      const symbol = await pickContract(side, spot);
      await send({ symbol, asset_class: 'option', side: 'buy', type: 'market',
        time_in_force: 'gtc', notional: (equity * MAX_PREMIUM_FRAC).toFixed(2) });
      s.heldSymbol = symbol;
    } catch (e) { console.error('entry refused:', e.message); }
  } else if (needFills && held.length > 0) {
    // Bank fills with a small trim rather than new premium risk.
    const p = held[0];
    try {
      await send({ symbol: String(p.symbol), asset_class: 'option', side: 'sell',
        type: 'market', time_in_force: 'gtc',
        qty: (Number(p.qty) * 0.25).toFixed(4) });
    } catch (e) { console.error('trim refused:', e.message); }
  }
  mkdirSync(dirname(cfg.stateFile), { recursive: true });
  writeFileSync(cfg.stateFile, JSON.stringify(s, null, 2));
  console.log(new Date().toISOString(), 'equity', equity.toFixed(2), 'side', side ?? 'flat',
    'held', held.length, 'fills', s.fills, 'totalPremiumCap', MAX_TOTAL_FRAC);
}

async function main() {
  const commit8 = need('RACE_COMMIT8').toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(commit8)) throw new Error('RACE_COMMIT8 must be 8 hex');
  const stateFile = process.env.STATE_FILE?.trim()
    || resolve(process.env.HOME ?? '.', '.makefun-predicted-options/state.json');
  const cfg = {
    base: (process.env.PREDICTED_API_URL?.trim() || 'https://api.predicted.gg').replace(/\/+$/, ''),
    key: need('CT_API_KEY'), commit8, dry: process.env.DRY_RUN === '1',
    stateFile, state: loadState(stateFile),
  };
  while (Date.now() < RACE_END) {
    try { await step(cfg); } catch (e) { console.error('cycle:', e.message); }
    if (process.env.ONCE === '1') break;
    await new Promise((r) => setTimeout(r, Math.max(60, Number(process.env.POLL_INTERVAL_SEC) || 1800) * 1000));
  }
  console.log('race window ended; bot stopping');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
