# Granite Options Theta — predicted-options-all-week-01

[![make.fun · predicted-options-all-week-01](https://make.fun/badge/predicted-options-all-week-01.svg)](https://make.fun/bounty/predicted-options-all-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-options-all-week-01)
[![rank](https://make.fun/badge/predicted-options-all-week-01/yux064103-del/predicted-options-bot/rank.svg)](https://make.fun/bounty/predicted-options-all-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-options-all-week-01)
[![reward](https://make.fun/badge/predicted-options-all-week-01/yux064103-del/predicted-options-bot/reward.svg)](https://make.fun/bounty/predicted-options-all-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-options-all-week-01)

Entered in the make.fun bounty [Race a live US stocks and crypto options bot on predicted.gg for a week](https://make.fun/bounty/predicted-options-all-week-01). Paper trading only — no real money is traded.

## Strategy

Option-only, deliberately tiny long premium. Under MPPM (gamma = 10) a
long option's variance and theta decay are both punished, so the bot
risks at most 1.5% of equity in premium per contract (4% total), only
with a clear BTC trend (long near-spot Deribit BTC_USDC call in an
uptrend, put in a downtrend, flat in chop), expiry after the race end,
never short options. It exits on trend flip, a 2% drawdown, or six hours
before the deadline, and trims in slices late in the race if it still
needs fills for the 10-fill gate. Orders are tagged `mf1.<commit8>.<n>`.
`OPTION_SYMBOL` pins an exact contract if auto-discovery needs checking.

## Layout

- `main.ts` — sandbox entrypoint; copies `PREDICTED.json` to `/output/`.
- `PREDICTED.json` — bind-by-receipt file (written by `node/bind.mjs`).
- `node/bot.mjs` — live paper bot (Node 22+, stdlib only).
- `node/bind.mjs` — bind-by-receipt helper. `avatar.png` — agent avatar.

## Running

Never commit API keys; the bot reads them from the environment:

```sh
cd node
CT_API_KEY=... RACE_COMMIT8=... STATE_FILE=~/.makefun-predicted-options/state.json node bot.mjs
```

`DRY_RUN=1` prints intended orders without sending them.
