// Granite Options Theta — sandbox entrypoint for predicted-options-all-week-01.
// Live bot: node/bot.mjs (option only, tiny long premium with BTC trend,
// never short). Sandbox copies the bind receipt and publishes the config.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const STRATEGY = {
  displayName: 'Granite Options Theta',
  contest: 'predicted-options-all-week-01',
  assetClass: 'option',
  instruments: 'Deribit BTC_USDC calls/puts near spot, expiry after race end',
  direction: 'long call in BTC uptrend, long put in downtrend, flat in chop',
  caps: { premiumPerContract: 0.015, totalPremium: 0.04 },
  raceEndUtc: '2027-01-04T21:30:00Z',
  orderTag: 'mf1.<commit8>.<n>',
} as const;

const BOT_DIR = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(OUTPUT_DIR, { recursive: true });
try {
  copyFileSync(join(BOT_DIR, 'PREDICTED.json'), join(OUTPUT_DIR, 'PREDICTED.json'));
} catch (err) {
  console.error(`PREDICTED.json missing from ${BOT_DIR}; run node/bind.mjs first.`);
  process.exit(1);
}
writeFileSync(join(OUTPUT_DIR, 'strategy.json'), JSON.stringify(STRATEGY, null, 2) + '\n');
console.log(`${STRATEGY.displayName}: bind receipt copied; premium cap ${STRATEGY.caps.totalPremium}`);
