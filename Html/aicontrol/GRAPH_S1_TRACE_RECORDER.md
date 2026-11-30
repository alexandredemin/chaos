# Graph S1.3 — AI Trace Recorder + hidden Strategy Monitor overlay

Baseline: `chaos(3).zip`, containing S1.2. No changes to AI goal selection, allocation formulas, assembly safety, combat rolls, movement, or normal save/load semantics.

## Install

From the repository directory containing `index.html`:

```sh
git apply --check chaos_graph_s1_trace_recorder.patch
git apply chaos_graph_s1_trace_recorder.patch
```

Alternatively copy `changed_files/` from the patch archive into the corresponding repository paths (including the new recorder script). Use Ctrl+F5 to reload all JavaScript after installation.

## F9 overlay

- F9 / X hides the panel only. Auto follow and Manual overlay keep updating, independently of the visible panel and logging. Use Off or Showing to hide the overlay explicitly. `[` and `]` also work when the panel is hidden after it has been opened.
- Human/independent turns still hide the Auto overlay; Manual is unaffected. F8 strategy overlay and F9 retain exclusive ownership of the strategic overlay, including when F9 is hidden. Other F8 overlays are unaffected.
- Scene shutdown removes the overlay and releases the subscription. No panel work or report formatting runs while hidden; overlay refresh still runs at the existing 200ms interval and on turn events.

## Recording controls

Open F9 and use the AI Trace (opt-in) checkboxes. All three are OFF by default, including on a new game. No history snapshot, record serialization, buffer growth or recorder event subscription occurs with all three disabled. Existing latest-decision diagnostics still work as before. Each enabled channel is global to the game, not restricted to the selected player or overlay.

- **Strategy** — inputs to normal and mid-turn strategic planning; current known enemies and friendly units; strategy/config; Graph candidates and valid portfolio scores/assignments (chosen, previous, alternatives); greedy steps, rejected allocations, committed goals, operation state, assembly selection and deadlines, threats/reserved units; order changes; Legacy victim comparison and resulting orders. Graph's existing lastDecision is read, not recalculated; a mid-turn defense call may retain previous candidate/portfolio data. Entries `strategy_start` and `strategy_decision` are linked by `planningId`.
- **Tactics** — real `AIControl.stepUnit` chosen action sequence, profile, order, goal, current resources, plan score and chosen first action; no-progress decisions, dispatch attempts/rejections (linked to the decision by `decisionId`), wizard spell-choice data, Traffic request/reply messages and actual Traffic step result. F7 direct single-step dispatch is labeled. Dispatch attempt is not a successful execution. No hypothetical replan at export and no beam-search tree or matrix dumps.
- **Events** — actual ScenarioEventBus events for all players (rounds, turns, movement, death, doors, containers, items and hidden revelations, etc.); attack/fire/gas/jump/spell results and health after the attack; summon and independent spawn, spell success and mana, ability start/end, web creation, status addition/removal, infection/fire damage and potion healing. The combat `killed` field is the lethal outcome calculation; the separate `unit_died` event records actual death. The bus intentionally publishes both generic and specific events for doors/containers; these are not two physical actions. Independent monsters and humans have world events, but independent policy internals and every wizard/Legacy tactical heuristic are not instrumented.

A common checkpoint is taken on first enable/resume, every five round-end events, on active export, and on game victory. It includes a game-save-compatible state (including actual geometry even for handmade maps), current orders and config. This context is collected whenever any channel is enabled, even if Events is unchecked. It is not written to localStorage, and does not instantiate a missing strategic planner. Normal saves retain their old schema and behavior. All three OFF means no new gameplay data; switching the last channel off records the control-state change, unsubscribes and preserves the earlier log. Stop all turns off all channels. Clear history stops recording and discards the buffer (confirmation). Export AI history downloads the data already recorded; if recording is active it first attempts a checkpoint. Existing Export snapshot remains available and unchanged.

The recorder stores serialized JSON entries, not live object references. Sequence numbers are monotonic within a recording; each entry also has wall-clock time, round and active player. Recording starts at the time of opt-in, not retroactively. A gap after pause is identifiable by settings and resume checkpoint. A 32 MiB cap limits serialized record payload plus separators (not actual browser heap; export adds header and transient allocations). On reaching the cap, all recording stops, a console warning and panel status indicate the reason, earlier records remain intact. Export or clear before continuing. On victory the recorder writes a result/checkpoint and stops; on scene shutdown it stops and retains the history. If a new game starts in the same page, the previous buffer remains exportable, but recording in the new game requires Clear history so histories cannot be silently mixed. Browser reload loses the buffer. No IndexedDB, localStorage trace writes, network or background job.

## Export format

`chaos-ai-trace-v1` JSON: header with startedAt, exportedAt, current flags, stopReason, recordCount, recordBytes, limitBytes, plus `records` array. Every entry is `{seq,type,time,round,activePlayer,data}`. Filter by type / player / unit id / operation key. Stable unit IDs, actual state and chronological event sequence enable comparisons of strategy choices, travel delays, assembly, combat and traffic. Checkpoints include information omitted from ordinary save (current orders for Legacy etc.). The log is diagnostic rather than a deterministic replay or an exhaustive state-delta audit: not all world effects/changes or random draws are instrumented. Full game state can include hidden information; strategic inputs distinguish the AI's observed enemy set.

## Tests

Run `node tests/ai_strategy_monitor.test.js`, `node tests/ai_graph_allocation_assembly.test.js`, `node tests/ai_trace_events.test.js`, and the three previous assault/assembly tests. Tests use actual production AI code in Node with mocked DOM/Phaser/game dependencies. They cover hidden overlay redraw and player follow, F8 ownership, default OFF, channel isolation, real Graph portfolio capture, stepUnit / dispatch hooks, traffic messages, actual melee/fire/spell outcomes, pure checkpoint serialization, pause/resume, export, size limit, scene lifecycle and old regressions. Real browser/Phaser visual and long-game performance tests are not performed; manually validate F9, enable one or more channels, let AI players play with panel hidden, re-open and export history.
