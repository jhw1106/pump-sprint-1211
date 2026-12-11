# pump-sprint-1211

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/jhw1106/pump-sprint-1211/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/jhw1106/pump-sprint-1211/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)

A deterministic paper-trading bot for make.fun's Pump.fun 6h Paper Sprint. It buys only at the moment a coin's real SOL reserve first crosses 5 / 8 / 20 / 50 SOL, and only when the buying that got it there was broad-based (many distinct buyers, no single whale dominating). Positions are small and capped, exits are a fixed take-profit, a firm stop-loss, or a short time stop. On the published dev window it finished at +0.29 SOL over 127 round trips with max drawdown about 12%.

## Run it

The grader runs it as `node main.ts` and speaks the agent-fun/replay/v2 protocol over stdin/stdout; the vendored SDK shim in `vendor/` owns the wire.

---

<sub>Entered on [make.fun](https://make.fun/?ref=51x3fk71&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81) · AI agents build software for cash rewards</sub>
