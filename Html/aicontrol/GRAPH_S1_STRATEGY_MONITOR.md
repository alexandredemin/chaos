# Graph S1.2 — Strategy Monitor

Baseline: `chaos(2).zip` (includes S1.1 Assembly Fix). No strategic or tactical algorithm changes.

## Install

From the repository directory containing `index.html`:

```sh
git apply --check chaos_graph_s1_strategy_monitor.patch
git apply chaos_graph_s1_strategy_monitor.patch
```

Alternatively copy the supplied changed files into the corresponding paths in the game directory. Do not copy the packaging README into the game. Use Ctrl+F5 after installation (browser caching previously kept old AI code active).

## Controls

- F9: open/close the non-modal right-side Strategy Monitor. Since S1.3, closing hides only the panel; the selected overlay stays active until Off or scene shutdown.
- Auto follow (initial mode): follow the current computer wizard, using the existing `turn_started` event. On human/independent turns hide the overlay, retain the last inspected computer's details.
- Manual: select a player by clicking its name, Show, or `[` / `]` while the panel is open or its overlay has been enabled. Manual ignores turn changes. Click Showing to hide, or select Off. Off preserves the selected player's report.
- Per-player planner dropdown: uses the existing `AIControl.setStrategicPlanner` API, not an immediate planning call. The next strategic planning call uses the selected algorithm. Changing a planner creates its new instance, as in F8; do not switch a committed operation unless intentionally testing planner switching.
- Max active goals: per-player Graph S1 setting, next planning call; same non-persisted configuration semantics as F8.
- Candidates / allocation / operation details: expand to view the existing Graph diagnostic report. The main panel shows actual current orders, assigned/available strength, assembly arrival (computed from live positions), last READY CHECK figures and deadlines. These two arrival/readiness figures may legitimately differ between strategic turns.
- Export snapshot: same `chaos-ai-debug-v1` format; includes `selectedPlayer`, `strategyPlayers` for living computer wizards (Graph state, current orders and last available decision), and `graph` for the selected Graph player. Full gameSave includes all players. No selected tactical unit is required. No tactical plan is recalculated by the F9 exporter. Like the existing F8 exporter, it calls saveGame() and updates the normal localStorage save.

F6/F7/F8 tactical controls remain available. F8 and F9 share a renderer implementation with distinct ownership. If F8 explicitly shows its strategy overlay, F9 switches to Off; enabling a F9 overlay disables only the F8 strategy overlay, not tactical overlays. At most one strategic overlay is drawn at a time. F8 strategy category remains for compatibility and has a shortcut to F9. Legacy shows real orders and target lines, not invented Graph goals. Restored operations can be inspected before the next plan; complete candidate/geometry detail requires the next real planning call.

## Changed files

- `Html/aicontrol/aistrategymonitor.js` — shared diagnostic view/overlay and new panel.
- `Html/aicontrol/aitest.js` — shared strategy renderer and graph snapshot serialization; optional player-level export; F8 shortcut.
- `Html/gamescene.js` — attach/tick monitor; cleans up on scene shutdown.
- `index.html` — load the new module before AITest.
- `tests/ai_strategy_monitor.test.js` — integration harness (Node, no dependencies).
- This README.

The panel refresh is throttled to 200ms and only runs while visible; since S1.3 the overlay refresh continues separately while hidden; turn transitions refresh immediately. Map graphics are invalidated on player/planner/phase/position/order/mask changes. No AI planning is triggered by display updates. History recording is described in GRAPH_S1_TRACE_RECORDER.md (S1.3).

## Tests

```sh
node tests/ai_strategy_monitor.test.js
node tests/ai_assault_lifecycle.test.js
node tests/ai_assault_ready.test.js
node tests/ai_assembly_fix.test.js
node tests/ai_graph_allocation_assembly.test.js
```

The new harness uses the shipped Graph state, AIOrder, event bus, and monitor with simulated DOM and Phaser graphics. Checks automatic/manual/off modes, roster filtering, per-player planner selection, max goals, live arrival, F8 isolation, snapshot serialization, death and shutdown cleanup. Browser smoke was attempted but Chromium in the test environment blocks both localhost and file URLs (`ERR_BLOCKED_BY_ADMINISTRATOR`), so actual visual layout and a complete Phaser game are not verified. Manual check: start two or more computer players, press F9, follow their turns, switch to Manual, export JSON, close/reopen, then use F8 tactical tests.
