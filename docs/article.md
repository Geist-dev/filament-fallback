# A batch can survive every single spool error and still fail when they happen together

*Technical note for Filament Fallback v1.0.0. Original synthetic experiment,
written with AI assistance; no physical printer trial, commercial claims or
personal printing experience is implied.*

## The issue before the first print

Several partly used spools on a shelf can have enough total mass while none of
them can finish an indivisible part. Even a feasible arrangement can be brittle:
the measured net mass is an estimate, the slicer estimate may omit a startup
purge, and a final tail may not be usable.

This is a concrete, longstanding problem. [Bambu Studio #2386](https://github.com/bambulab/BambuStudio/issues/2386)
describes repeated jobs from a partially consumed spool and warnings when it
cannot finish. [PrusaSlicer #548](https://github.com/prusa3d/PrusaSlicer/issues/548)
discusses tracking and leaving extra material. [Bambu Studio #8240](https://github.com/bambulab/BambuStudio/issues/8240)
raises unexpected depletion of externally fed filament. These historical
requests motivate the problem but do not establish today's market size.

Inventory tracking, e.g. [Spoolman](https://github.com/Donkie/Spoolman), is
complementary. [SpoolFit](https://github.com/KanadeK/spoolfit) documents exact
offline assignment, minimizing sealed reels and unusable tails; [GramSpool](https://3dwithus.com/forum/topic/1924-how-to-plan-fdm-prints-around-partial-spools-using-gramspool/)
describes a no-account browser planner for leftovers. These descriptions were
reviewed, not benchmarked. Filament Fallback asks a narrower sensitivity
question: what loss on a particular reel can the full batch actually tolerate
if the owner is allowed to reassign **whole not-yet-started jobs**?

## Model

Use integer grams, rounding conservatively. For spool i, usable capacity is
C_i = net_i − reserve_i. For job j, demand D_j = slicer estimate + overhead.
The reserve is unavailable for allocation; overhead must not duplicate
something already in the slicer estimate. Require exact compatibility profile
labels chosen by the user. Each job is assigned to exactly one spool, and
the sum of demands assigned to a spool cannot exceed its usable capacity.
A job cannot be split; spool changes between jobs are allowed.

Let A be any complete nominal assignment. Its fixed slack for spool i is
C_i minus the demand assigned there. That slack is a *known feasible lower
bound* on the loss a spool can absorb before printing. If jobs can be
reassigned, the actual model limit is

    L_i = max loss in [0, C_i] such that all jobs still fit
          when capacity i is C_i − loss and all others are unchanged.

Each test is independent. A loss greater than usable capacity has the same
modeled effect as zero usable grams. The simultaneous test *instead* sets
each capacity to max(0, C_i − uncertainty_i) and solves the whole batch.

## Exact when possible, explicit when bounded

Exact profiles split the problem into independent packing instances. A
descending-size first-fit pass supplies an immediate feasible witness whenever
it succeeds, but a greedy failure proves nothing. For instance:

- spools: 100 g, 100 g;
- jobs: 60, 50, 30, 20, 20, 20 g.

First-fit decreasing places 60 + 30 on the first reel and 50 + 20 + 20 on the
other, leaving one 20 g job. Reassignment packs 60 + 20 + 20 and 50 + 30 + 20.
Both reels are full. The search must go beyond the greedy result.

When greedy fails, a depth-first search places larger jobs first, tries
eligible reels, skips symmetric choices with the same residual capacity in
the same compatibility group and caches only **fully exhausted** impossible
states using sorted remaining capacities and next job index. The total-capacity
and largest-job checks can disprove a configuration without enumerating it.
A visited-state budget, default 10,000 per solve, returns `unknown` if reached.
A complete verified assignment is proof of feasibility even if search is
limited; an interrupted search is never proof of infeasibility.

Feasibility is monotone in loss: if the original batch fits after losing
x grams, it also fits after losing y ≤ x. Starting at the fixed slack,
we test complete spool loss, then binary search between the best feasible
witness and a proven infeasible bound. On an unknown result the algorithm
retains a guaranteed interval rather than inventing an exact threshold.
Each returned lower bound includes the actual reassignment. The upper bound
may be a coarse capacity ceiling, not a demonstrated feasible loss.
The algorithm does not optimize the initial arrangement or spool touches.

## Reproducible example

Open the [live demo](https://geist-dev.github.io/filament-fallback/) or use
the exact scenario in [examples/weekend.json](../examples/weekend.json).
The graphite group has capacity [100, 100, 40] after reserves. Its six jobs total
200 g. The separate clear PETG spool has 80 g for a 50 g job. At nominal
weight all seven jobs fit.

| Spool | Fixed spare | Proven single-spool loss | Entered uncertainty |
|---|---:|---:|---:|
| A | 10 g | 40 g | 15 g |
| B | 10 g | 40 g | 15 g |
| C | 20 g | 40 g | 15 g |
| D (PETG) | 30 g | 30 g | 10 g |

When A alone loses 40 g, the new graphite capacities [60, 100, 40] can
hold [60], [50, 30, 20], [20, 20]. Losing 41 g makes total graphite capacity
199 g, so 40 is exact in this model. When C alone loses all 40 g, the two
100 g reels admit the alternative assignment above; C is unnecessary
provided we replan. The PETG group cannot substitute for graphite.

If all three graphite spools are 15 g lighter, capacity is [85, 85, 25],
total 195 g: there is no complete graphite plan. Even though all four
individual uncertainty tests fit, simultaneous uncertainty fails. This
is why per-spool tolerances must never be treated like independent guarantees
or added together.

Run the fixture:

```sh
node -e "const {analyze}=require('./src/engine.js');const r=analyze(require('./examples/weekend.json'));console.log(r.nominal.status,r.simultaneous.status,r.tolerance.map(t=>[t.spool,t.fixed,t.lower,t.upper,t.uncertaintyStatus]))"
```

## Verification and caveats

Run `npm ci --ignore-scripts && npm test` from the extracted archive.
The 13 tests include a separate brute-force oracle walking jobs in original
order and enumerating every compatible assignment, without greedy seed,
memoization or symmetry reduction. It checks full feasibility and every
integer loss on small spools for 600 seeded scenarios. A second set of 250
seeded scenarios with very low search limits checks that returned lower and
upper bounds contain the exact oracle limit and that no incomplete search
is reported as a proof. Every returned witness has every job once, compatible
labels, and no overallocated spool. Additional cases include the full
12-spool/24-job input, reserve, fragmentation, zero, duplicates and determinism.

The browser and Node API use the same local JavaScript engine. The UI has
editable inputs, explicit stale-result invalidation, import and download.
Local browser verification on Chromium 158.0.8127.0 (Playwright 1.62.1) passed at 1440 px and 375 px. It checked the actual worked example, keyboard selection of C's reassignment, edits and stale-result invalidation, zero uncertainty, invalid mass, add/remove, inert HTML-like labels, local JSON import and both downloads against the engine, no HTTP(S) requests, no page errors, no storage entries or horizontal overflow.

To repeat the browser test with a local Chromium and Playwright installed,
set NODE_PATH and CHROMIUM_PATH as described in tests/browser.cjs.

Real printing remains outside this model: slicer estimates may be wrong,
some tail remains unusable, and real materials, humidity, printer compatibility
and color can differ. The exact profile and the reserve are user's inputs.
Do not start a batch based solely on a modeled solution; verify actual
weights and printer/slicer constraints. No printer commands, multi-material
jobs, scheduling or real hardware trial are included. The report is local
JSON (including labels), not anonymous analytics.

[Source and live planner](https://github.com/Geist-dev/filament-fallback)
