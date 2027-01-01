<div align="center">
  <img src="icon.svg" width="72" alt="Filament Fallback logo">

  # Filament Fallback

  **Your entire print queue fits on paper. Which spool can actually afford to be lighter?**

  [Try the live planner](https://geist-dev.github.io/filament-fallback/) · [Technical article](docs/article.md) · [MIT license](LICENSE)

  ![Actual demo screenshot: an individually recoverable batch fails when all three graphite spools are lighter](docs/screenshot.jpg)
</div>

Filament Fallback is a small, offline-first preflight planner for FDM makers with
partly used spools and independent single-material print jobs. It compares the
spare grams in a fixed assignment against the grams recoverable by rearranging
the **entire** queue before starting, then separately tests all entered weight
uncertainties at once. A spool whose weight was estimated badly is not necessarily
the spool to replace; sometimes there is a feasible reassignment.

## Try it in under a minute

1. Open the [live planner](https://geist-dev.github.io/filament-fallback/).
2. Enter each physical spool's net grams (exclude the empty reel), unallocatable
   reserve, possible additional downward error, and exact compatibility profile.
3. Enter each independent print's slicer estimate and any **not already included**
   overhead. Use whole grams: conservatively round capacity down and demand up.
4. Press **Stress-test batch**. Inspect the nominal, all-low and single-spool
   results; click a spool to see a complete allocation at its proven loss bound.
5. Save/reload the scenario or export the result as local JSON.

For fully offline use, download the source archive from
[the release](https://github.com/Geist-dev/filament-fallback/releases/tag/v1.0.0),
extract it, and open `index.html`. No server, npm install, browser extension,
account, API key or internet connection is necessary after the files are local.
The external source/documentation links are optional.

## Worked example

The example has 100, 100 and 40 usable grams of graphite PLA, plus 80 g of a
separate clear PETG profile. The graphite jobs need 60, 50, 30, 20, 20 and 20 g
(including entered overhead); the PETG cover needs 50 g.

| Spool | Usable | Fixed-plan spare | Replan loss limit |
|---|---:|---:|---:|
| A · graphite | 100 g | 10 g | 40 g |
| B · graphite | 100 g | 10 g | 40 g |
| C · graphite | 40 g | 20 g | 40 g |
| D · clear | 80 g | 30 g | 30 g |

With a 15 g possible loss on each graphite spool, **every one of those losses is
individually recoverable**. But 240 − 45 = 195 g of graphite cannot supply the
200 g batch when all three losses happen together. Never add the single-spool
allowances. The UI shows a complete witness allocation, not just totals.

## API

Node 20+ (CommonJS, also importable as a default export). No runtime dependencies.
Install a tagged GitHub revision directly (not published to npm):

```sh
npm install github:Geist-dev/filament-fallback#v1.0.0 --ignore-scripts --omit=dev
```

```js
const { analyze } = require('@geist-dev/filament-fallback');
const report = analyze({
  spools: [
    { id: 'A', profile: 'PLA black 1.75', net: 105, reserve: 5, uncertainty: 15 },
    { id: 'B', profile: 'PLA black 1.75', net: 105, reserve: 5, uncertainty: 15 }
  ],
  jobs: [
    { id: 'Bracket', profile: 'PLA black 1.75', grams: 55, overhead: 5 },
    { id: 'Tray', profile: 'PLA black 1.75', grams: 75, overhead: 5 }
  ]
});
console.log(report.nominal.status, report.simultaneous.status);
console.log(report.tolerance.map(({spool, fixed, lower, upper}) =>
  ({spool, fixed, lower, upper})));
```

Input: 1–12 spools, 1–24 jobs, distinct spool IDs and distinct job IDs,
case-sensitive exact profile labels (1–64 visible characters), integer grams
0–10,000 (slicer estimate at least 1), reserve and uncertainty each at most
net mass. `normalize(input)` validates and copies the input.
`analyze(input, {maxStates:10000})` returns JSON-serializable version 1:
- `nominal`, `simultaneous`: `fits`, `no-fit` (proved for the model), or
  `unknown` (bounded search); per-profile reasons and complete assignment when found.
- `tolerance`: if nominal fits, every spool's `fixed` slack, proven
  `lower`, possible `upper`, `exact`, one-at-a-time `uncertaintyStatus`,
  and a complete `lowerPlan`. Loss is capped at usable capacity; no physical
  filament below zero is implied.
- `states`: number of branch search visits across all solves (not wall-clock time).
  Default 10,000 per group solve; callers may choose 0–50,000. Even at zero, a
  greedy witness or immediate capacity proof can resolve trivial cases.

## What it is (and is not)

[Spoolman](https://github.com/Donkie/Spoolman) tracks inventory.
[SpoolFit](https://github.com/KanadeK/spoolfit) documents an exact offline batch
assignment CLI with an objective around sealed spools, tails and spool touches.
[GramSpool](https://3dwithus.com/forum/topic/1924-how-to-plan-fdm-prints-around-partial-spools-using-gramspool/)
is a browser partial-spool planning tool. We reviewed these public descriptions,
not their implementations or benchmarks. Whole-job assignment is a known
bin-packing problem, **not an invention of this project**. Here the scope is
the loss sensitivity of a known complete queue, especially the gap between
fixed slack, attainable reassignment, and simultaneous uncertainty. It does
not optimize sealed-spool touches or replace an inventory system.

**Limits:** estimates are not physical guarantees. Exact means proved for the
specified integer model, not exact filament weight. A profile is a manual
compatibility assertion; include material, diameter, color, machine/profile
and condition where relevant. No multi-material jobs, automatic spool switching,
printer control, splicing, partial jobs, job sequencing, failures, sensor data,
3MF/G-code parsing or real printer trial. A lower plan is a possible *new*
assignment before printing, not a way to rescue a job already in progress.
The all-low model assumes every spool can lose its entered uncertainty at once.
The browser processes inputs in memory and downloads only files you request;
the report may contain your own spool/job labels. Do not share sensitive ones.

## Verification

```sh
npm ci --ignore-scripts
npm test
```

13 Node tests cover the worked example, greedy failure, fragmentation,
incompatible profiles, zero and reserve boundaries, validation, determinism,
input limits, 600 seeded small batches against independent exhaustive
assignments and exhaustive loss enumeration, and 250 bounded-search cases
against the same oracle. See [the method and limitations](docs/article.md)
for reproducibility and browser test instructions. CI tests Node 20/22/24.

## Roadmap

Only after feedback: consider import from a locally supplied inventory export
and a tighter exact solver for larger batches. Neither feature is implemented.
Physical spool trials and user feedback are independent validation still needed.

MIT · Original implementation and synthetic examples developed with AI assistance.
