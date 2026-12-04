# token-launch-radar-kiko-v4

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Nr1414-dev/token-launch-radar-kiko-v4/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Nr1414-dev/token-launch-radar-kiko-v4/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks every pre-token protocol in the sealed DefiLlama snapshot by the implied value of a token it may one day issue — priced from the median market-cap-to-TVL multiples of live-token peers in its own category, adjusted for seven-day growth, age and chains — with a six-step farm plan, costs and times, for each protocol.

Version 4 of the model (this repository) keeps the version-3 base and fixes what version 3 got wrong:

- **Anchored hybrid valuation (the V3 fix).** Version 3 priced the board from a pure power law, which compressed the top of the board 3.7× (top-1 $552M → $149M). Version 4 blends instead of replacing: multiple = 0.8 × guarded multiple + 0.2 × fitted size curve. The weight 0.8 is the smallest weight on the guarded multiple that keeps top-1 inside ±20% of the $552M flat anchor ($456M). The curve is used only because it beat the flat median on both held-out tests (walk-forward and leave-one-out log-MAE); if either test failed, every row would fall back to the guarded multiple alone.
- **Guarded shrinkage (k=3), unchanged.** A category's peer multiple is its median shrunk toward the global multiple: (n × median + 3 × global) / (n + 3). The guard: a raw category median outside 0.05–2.00× is treated as an artefact of one or two extreme peers, not a price — those rows keep the global multiple.
- **Confidence (display only).** Each row carries a confidence score in [0, 1] — peer support, data completeness, and size — shown beside its price. Confidence never changes a rank or an implied value. The detail view also names the multiple's source, the peer count, and the reason in plain words.
- **Sort fixed, bug class killed (the V3 fix).** Version 3's dashboard sorted the board by the farm-cost column because a positional row array mapped rank to the wrong index. Version 4 rows are objects with named fields, and every sort key is a field name — there is no index mapping anywhere in the producer or the renderer. The default sort is rank ascending: the first row the page ever shows is #1.
- **Fitted terms: odds, EV, verdicts, integrity strip.** Odds are a descriptive base rate — the share of protocols in the row's age/TVL band that already have a token — never a forecast, never a rank. EV = implied value × odds. The farm verdict (FARM / THIN / SKIP) comes from the break-even share = total farm cost / EV (thresholds 0.03% / 0.06%, set from the computed distribution). Every row flags missing or thin data (7d, age, category, peers, global fallback, near floor, gas), and the strip above the board counts each flag.
- **Gas-audited farm costs.** Total farm cost = capital deployed + gas, with the breakdown shown. Gas per transaction by chain is a stated assumption table; a chain the table does not name shows gas "N/A" with a flag — never $0.00, never a silent default.

The farm plans vary by capital tier, category, seven-day trend, chain count, age band and watchlist status. Their cost and time figures are stated assumptions (capital tiers by TVL, gas per transaction by chain, 5–15 minutes per action), not snapshot data: the snapshot carries no gas price per chain and no points-page information, so no step claims either.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Ablation (one codebase, three configurations — see the harness definition):

```sh
MAKEFUN_OUTPUT_DIR=out-a node main.ts --config A --input ../input/snapshot.json  # V2 + sort fix
MAKEFUN_OUTPUT_DIR=out-b node main.ts --config B --input ../input/snapshot.json  # V2 + hybrid
MAKEFUN_OUTPUT_DIR=out-c node main.ts --config C --input ../input/snapshot.json  # V4 full
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=mzt460aw&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
