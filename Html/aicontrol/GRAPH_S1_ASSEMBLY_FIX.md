# Graph S1 — S1.1 Assembly Fix

Base: `chaos(1).zip` supplied on 2026-11-30. This patch is independent of the proposed Strategy Monitor and AI Trace Recorder; neither is implemented here.

## Behavior

- Replace `assemblyDistance:12` (an offset from a graph gate) with `assemblyMinWizardDistance:12` (minimum Chebyshev distance to a known enemy wizard). A cell at exactly 12 is allowed. No coupling to INTERCEPT settings, enemy planner type, speed, route cost or ETA.
- ATTACK_WIZARD and CAPTURE_ZONE with a known hostile wizard in its target graph zone apply the fixed standoff to each allowed assembly cell. Friendly wizards and wizards in unrelated zones do not affect ordinary capture. If multiple known hostile wizards are in the target zone, each restriction applies. The original ATTACK target is also included. Previously observed wizard positions are retained if the wizard becomes unknown during assembly; the new safety filter does not obtain a new invisible position.
- Apply the same mask restriction in both neighbor-zone and route searches, before the connected flood fill and the existing capacity/2x2-square checks. The center must be allowed, and forbidden cells cannot connect otherwise separate parts of the mask. Capacity remains `N+max(2,ceil(N*.5))`, with the existing radius 3 and reachability check. This is a staging-cell rule, not a restriction on the entire approach route and not a guarantee of immunity from enemy attacks.
- Existing approach ranking (sum of per-unit A* costs), neighbor-zone preference and longest individual route remain unchanged. The fallback route search starts from its gate-side end at index 0. No new global optimization of sites. Without a suitable site, the existing direct READY CHECK fallback is used. If no graph approach is available, a direct path check explicitly returns `area:null`; a result object without geometry is never mistaken for a staging area.
- Each normal strategic turn in ASSEMBLING/WAIT_REINFORCEMENTS rechecks the mask against currently known relevant wizards. If unsafe (including a wizard entering a capture objective), select a new site. Preserve frozen members, existing absolute deadlines and one-time reserve allowance. Recheck is not continuous during tactical actions. Existing safe areas in an older save are retained until a reason to relocate or a new operation.
- Assembly HOLD order equivalence and cache keys include the geometry version so a new mask at the same center actually takes effect. Non-assembly HOLD is unaffected.
- AITest and JSON diagnostics include `assemblySelection`: last selection reason, known wizard positions, minimum distance, approach costs/ranks, candidate centers/modes, rejection reasons, capacity, open-square flag, and ETA for reachable-site evaluation. Current assembly mask records `safetyWizards`. Completed/aborted goal events retain the last selection. This is not a full history recorder.

## Install

From the repository directory containing `index.html`:

```powershell
git apply --check C:/path/to/chaos_graph_s1_assembly_fix.patch
git apply C:/path/to/chaos_graph_s1_assembly_fix.patch
```

Alternatively, overlay the `files/` directory from the patch archive onto the repository root, preserving paths. Do not apply both methods. No index.html or asset edits are needed. Full ZIP excludes `.git`. After updating, reload with Ctrl+F5 (or disable cache in DevTools) to ensure the actual loaded JS is current.

Console version check:

```js
console.table({assemblyMinWizardDistance:AI_GRAPH_S1_CONFIG.assemblyMinWizardDistance,
    oldAssemblyDistance:AI_GRAPH_S1_CONFIG.assemblyDistance,
    areaSafe:typeof AIAssemblyPlanner.prototype.areaSafe});
```

Expected: `12`, `undefined`, `function`.

## Tests

```powershell
Get-ChildItem tests\*.test.js | ForEach-Object { node $_.FullName }
```

All four suites pass. New suite checks fixed distance (inclusive 12), complete connected mask, neighbor-zone and actual A* route fallback, ordinary CAPTURE, CAPTURE with wizard, no knowledge leak for newly unseen wizard, no-suitable-site and no-approach fallback, same-zone relocation, capture wizard arrival, WAIT deadline preservation and versioned HOLD masks. Uses production reverse Dijkstra for staging ETA. The three prior suites remain unchanged and pass.

No full browser/Phaser playthrough or performance benchmark has been performed. Existing combat, interception, goal allocation, traffic and tactical decision policies are unchanged.
