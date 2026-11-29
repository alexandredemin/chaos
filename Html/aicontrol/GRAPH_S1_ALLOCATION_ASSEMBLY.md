# Chaos Graph S1 — allocation scoring and assembly readiness correction

Base: the attached `chaos.zip` (2026-11-27 conversation). No changes to Legacy, tactical profiles, shared A*/Dijkstra, MOVE_TO or HOLD execution rules.

## Install

From the repository directory containing `index.html`, unpack the patch archive and run:

```bash
git apply --check /path/to/chaos_graph_s1_allocation_assembly.patch
git apply /path/to/chaos_graph_s1_allocation_assembly.patch
```

Alternatively use the full patched ZIP, which omits `.git`. Do not overwrite the current working tree without a backup. The patch expects the exact supplied source version. No script-manifest changes are necessary.

## Allocator

- Retain the greedy pair-by-pair allocation and the portfolio search. No Completion Allocation/group search or separate Completion Bonus.
- `readinessValue(g,r)` is `r` for HOLD and `(1-beta)*r + beta*r*r` for offensive goals. `beta=.5` by default; zero restores linear readiness.
- Assignment quality `q = (1/(1+ETA/tau))*switchFactor`, with `tau=8` turns. Switch factors: unchanged/free = 1, another PREPARING goal = .9, another HOLD = .8. Frozen operation membership and current wizard-defense interceptors are hard eligibility constraints, not penalties.
- Sort a group's assignments by descending `q`. For capped cumulative nominal readiness `r_i`, `GoalScore = GoalValue*sum(q_i*(F(r_i)-F(r_(i-1)))`. The greedy utility is precisely `GoalScore(group+unit)-GoalScore(group)`. PlanScore is the sum of GoalScores; the existing replacement-margin hysteresis remains. Remove the additive travel/switch penalties, readiness floor and additive persistence bonuses. Nominal combat strength (for deciding whether PREPARING can end) is unchanged.
- Only reachable positive-strength assignments to underfilled, mutable goals are eligible. No absolute utility cutoff. Existing assignments to goals still selected in the trial are retained if reachable; frozen rosters are authoritative. A retained mutable goal may be replaced by a better portfolio, so completing any specific goal is not guaranteed.
- The PREPARING timeout uses `phase` and is checked after trial allocation, so a fresh recruit can rescue a stalled operation. If no meaningful strength gain and still insufficient, abort with a two-turn cooldown. Regular operation abort cooldown is unchanged.
- ATTACK_WIZARD and CAPTURE_ZONE of the same zone cannot coexist in a portfolio. An already committed goal blocks the conflicting optional goal; when migrating an old state containing *two* conflicting committed operations (or if wizard relocation creates the conflict), wizard attack takes priority and the redundant capture is explicitly aborted. No new units join an ongoing assault.

## Assembly and readiness

Every normal strategic turn of ASSEMBLING or WAIT_REINFORCEMENTS, evaluate current known defenders and actual arrived strength, not just when the old eight-turn timeout fires. ETA is weighted movement cost to any usable cell of the fixed assembly mask divided by base move, rounded up. In production this uses one reverse multi-source Dijkstra per unit; temporary unit occupancy is ignored as before. ETA is an estimate, not a guarantee (traffic, hazards, combat can delay arrival).

`ReadyStrength` includes only physically present living non-intercepting members. `PendingStrength` includes the other reachable roster members whose ETA fits the decision's deadline. `PotentialStrength=ReadyStrength+PendingStrength`. Detached and unreachable members are reported but excluded from potential. Required strength at READY CHECK is recalculated from the current known defenders in the objective zone using the existing attack/capture coefficients and minima; it may decrease as well as increase. Initial required strength is retained separately in operation state. Adjacent-zone threat estimation and the combat-value model remain unchanged.

Default time bounds in `AI_GRAPH_S1_CONFIG`:

- Initial deadline = start + min(15,max(8,max finite initial ETA + 2)). The assembly hard deadline is start+15. Old saves missing deadline fields are migrated relative to their original start.
- If ready force suffices: start ASSAULT immediately, unless an optional member can arrive within a fixed two-turn window that also fits the current deadline. Optional wait is not renewed every turn. Final assault roster contains only arrived available members; release the others.
- If ready force is insufficient but original pending members are reachable by deadline, continue assembly. If sufficient original force can arrive shortly after the soft deadline, allow one specific extension, capped by the original hard deadline.
- If still insufficient, the one existing WAIT_REINFORCEMENTS allowance is at most five turns (and never later than original hard deadline+5). It can be used for reachable original members alone, even below the old 80% cutoff, if they can cover the whole deficit. If those members cannot cover it, the 80% small-deficit test uses ready+reachable original strength; select a concrete external reserve wave only for the remaining deficit, respecting assembly capacity and other committed/trial assignments. No second reserve wave. The WAIT decision can end early when sufficient force actually arrives; the ultimate decision uses only arrived strength.
- Wizard relocation may change staging geometry, but does not reset the absolute assembly horizon or one-time reserve allowance. Assembly orders invalidate on geometry version changes. ASSAULT itself remains untimed.

## Diagnostics

AITest Strategy and exported AI diagnostics contain per-goal GoalScore, assigned unit quality factors, selected greedy additions (`gain`, `utility` = actual delta, ETA, quality), remaining eligible-pair rejection reasons, current/potential force, individual laggard ETA, decision and deadlines. Completed/aborted goal events retain the last readiness snapshot. Allocation entries are trial-time values; current unit orders and live assignment maps may differ after a phase transition. JSON output uses IDs and plain state only.

## Tests

```powershell
Get-ChildItem tests\*.test.js | ForEach-Object { node $_.FullName }
```

The uploaded ZIP contains two original headless test suites. `ai_assault_ready.test.js` now places real known defenders to test the live required-strength calculation, rather than relying on a fabricated old required strength. New `ai_graph_allocation_assembly.test.js` checks 18/19 late recruit and timeout rescue, actual timeout, 450 generated mathematical invariants for beta 0/.5/1, conflicting optional/locked goals and migration, actual reverse Dijkstra ETA, late-member extension with 14/19 ready, early assault, bounded optional/required waiting, interceptor exclusion and save/restore.

Headless Node tests cannot establish behavior of a real Phaser game or provide performance benchmarks. Defaults (tau, beta, switch factors, deadlines) are experimental and should be calibrated in-game. The greedy allocator remains non-optimal globally; no grouping search is introduced.
