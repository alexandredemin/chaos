# Graph S1.4 — Strategic Balance & Safe Assembly

Base: `chaos(5).zip`. This document supersedes the assembly safety and direct fallback rules in `GRAPH_S1_ASSEMBLY_FIX.md`. Strategy Monitor, AI Trace, tactical movement, and Legacy remain in place. T1/T2 are not included.

## Capture balance

- CAPTURE_ZONE and ATTACK_WIZARD remain separate alternatives. Their GoalValue formulas and mutual exclusion in the same zone are unchanged.
- Capture can be generated for a room with a known hostile wizard alone. RequiredStrength = max(minCaptureStrength, captureStrengthFactor * ordinaryDefenderStrength) + captureWizardStrength * knownWizardCount. Default wizard cost = 4, not the strategic kill value of 100. Ordinary capture without a wizard is unchanged.
- The same capture formula is used in candidate generation and the existing READY CHECK. For capture critical-loss checks, estimated hostile strength includes 4 per known wizard. No event-driven CAPTURE/ATTACK conversion or new target replan on each wizard move.

## Safety policy

- All assembly cells (including spare cells) must be at least `assemblyMinWizardDistance:12` Chebyshev cells from every known enemy wizard; exactly 12 is allowed. Existing last-known wizard positions may be retained during assembly, but unseen new positions are not read by this safety check.
- Generated maps: forbid assembly and ordinary approach paths through enemy-occupied physical `areaZone` footprints. A contested room (friendly and hostile occupants) is also forbidden. The target room is allowed only as the final attack segment, not a transit route to staging. Corridor catchments are not hostile rooms. Known occupied cells outside the final objective also reject routes.
- All maps: each assembly cell must be at least `assemblyMinEnemyDistance:5` unweighted physical steps from known ordinary enemies. Watershed maps use local distance rather than blocking an entire large basin. On watershed approaches, the same local radius applies to non-target enemies (including non-target wizards); the target can be approached normally. The bounded multi-source wave uses the wall layer and eight-neighbor movement. Potential door passages count as floor: this is a conservative spatial proximity heuristic, not a unit-specific ETA or INTERCEPT simulation.
- Safety checks are applied to ordinary A* routes, not to the underlying pathfinding cost or movement policy. No detour search is performed. A path excludes its source cell, so an immediately safe exit from a dangerous starting cell is permitted.

## Operation selection

1. Rank existing physically reachable approaches by the sum of all initial group members' ordinary A* costs as before. Preserve the existing all-member physical reachability prerequisite for approaches.
2. Inspect every member's ordinary paths to the outer and inner gate of the preferred approach. Drop members whose routes are unsafe. If retained nominal strength is insufficient, abort immediately; do not try a different approach to evade the safety rejection.
3. Keep the existing adjacent-room then longest retained individual route search, from the gate backward. Safety filtering occurs before mask connectivity, capacity and open-square checks. Choose the first reachable valid area, not an optimized site.
4. Check each retained member's ordinary path to the nearest usable assembly cell (selected using the existing reverse Dijkstra), and its ordinary continuation from that cell to the chosen entrance. Drop unsafe members again. Recheck strength and capacity requirement; do not restart selection after this final check.
5. Release excluded members from the operation and clear stale assembly orders (but not independent INTERCEPT orders). No second allocator pass is introduced. They may receive another task during an existing later allocation, otherwise GUARD. Excluded members cannot be recruited again as reserves for this same operation.
6. Abort safety failures using `unsafeAssemblyCooldownTurns:3` (eligible again at strategic turn t+3). Ordinary abort remains 6, PREPARING timeout remains 2. A purely geometric no-site failure may still consider the existing next approach, then direct READY CHECK on a checked safe route; the one-zone/already-in-objective no-approach exception is retained. Unsafe sites/routes never trigger direct READY CHECK. Physical unreachability uses the normal abort cooldown.

During the existing normal-turn assembly safety recheck, an unsafe mask can be relocated or canceled; deadlines and one-time WAIT flags remain unchanged. An intact but now understrength roster still uses the normal READY CHECK and bounded reinforcement logic. Safety-based member removal requires sufficient retained nominal strength. New WAIT reinforcements must pass the same ordinary route checks. No continuous tactical route validation is added, so actual MOVE_TO may replan differently; ordinary HOLD has no new restriction.

## Diagnostics and save compatibility

`assemblySelection` includes known wizards, hostile zone IDs, distances, approach ranks, candidate masks, `referenceUnitId`, `excluded` (memberId, strength, stage, blocking enemy/zone/cell/reason), `safeStrength`, `requiredStrength`, `memberIds`, and result. `assemblyReserveRejected` records rejected reserves. The committed diagnostic goal assignments exclude dropped members, and `allocationScore` preserves the pre-safety portfolio score separately from the reported committed score. The initial reference route remains identifiable by `referenceUnitId`; the exported area's route is from a surviving member.

Save format version 2 is unchanged; added fields are optional. Existing unsafe masks are rechecked on the next normal strategic turn, not instantly on load. Existing safe masks are not globally replanned just because this patch was installed. Goal events and Strategy Monitor/AI Trace snapshots include selection/abort details.

## Tests

Run `node tests/ai_safe_assembly.test.js` or all seven `tests/*.test.js` suites. Existing Assembly Fix and assault-ready tests are updated only where S1.4 intentionally supersedes old expectations. Tests use actual production A*/Dijkstra and planner classes, with lightweight game/DOM fixtures. The second post-selection exclusion branch is also tested with an injected route failure. No full Phaser playthrough or long-running tournament benchmark has been performed.
