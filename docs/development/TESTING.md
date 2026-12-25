# Проверка и поставка

Работа с текущей версией из корня с `index.html`. Локальный HTTP server, не `file://`. Перед изменениями сохранить baseline. Проверять код, не только summaries. Node fixtures используют production классы с mock game/DOM; не заменяют браузерный тест.

```powershell
Get-ChildItem tests\*.test.js | ForEach-Object {
    node $_.FullName
    if ($LASTEXITCODE -ne 0) { throw 'Test failed' }
}
```

| Suite | Покрытие |
|---|---|
| `ai_assault_lifecycle.test.js` | lifecycle, roster, arrival, orders |
| `ai_assault_ready.test.js` | live defenders, readiness, bounded wait |
| `ai_assembly_fix.test.js` | standoff inclusive12, mask/capacity, fallback, relocation |
| `ai_graph_allocation_assembly.test.js` | exact delta/математические инварианты, timeout rescue, conflicts, ETA/WAIT/save |
| `ai_safe_assembly.test.js` | wizard/ordinary safety, exclusion, route checks, unsafe vs geometric fallback |
| `ai_strategy_monitor.test.js` | per-player, overlay modes/hotkeys, F8 isolation, snapshot, cleanup, S1.7.1 live position/arrived HOLD/known enemies/read-only |
| `ai_trace_events.test.js` | channels/off/cap/checkpoints, реальные hooks в mock, export/lifecycle |
| `ai_forward_reserves.test.js` | 2+2 limits, reserve amplification, HOLD preference, late exclusion/deadline, planned wait/freeze, threshold, 2-goal soft quota, contested/never arrived, approaching threat, save |
| `ai_staged_assault.test.js` | Dijkstra parents, mean/union, multiple wizard/players, known enemy, safe initial gather, tactical corridor blocker, refined PREPARING, multi-stage arrival/relocation/loss/cap/save |
| `ai_strategic_position.test.js` | key/redundant/complementary HOLD, weighted detours, corridor blockers, cleanup/capture, fixed scope, multiple players, snapshot purity, monotonicity, 32 direct cell BFS comparisons |

Ранние README упоминали отдельные `ai_graph_s1.test.js`, `ai_strategic_planner.test.js` и tests pathfinding/cell policy; этих файлов в актуальной базе нет, не заявлять их запуск. При изменении shared AI добавлять targeted fixtures для Web/Glue/immunity, occupied diagnostic goal, locked doors, Traffic chains, macro-MOVE, unseen enemy, callback/F7 и defensive slots. Не подгонять тест под неправильную политику.

Ручная проверка: F6/F7/F8 для plan/action/матриц, F9 для strategy, trace только нужных каналов на короткий эпизод. Snapshot не history. При stale JS Ctrl+F5 или Disable cache. Для S1.6 console check (дополнительно `AI_GRAPH_S1_CONFIG.maxOffensiveGoals`, `maxHoldGoals`, `guardReserveThreshold`, `holdForwardValue`):

```js
console.table({captureWizardStrength:AI_GRAPH_S1_CONFIG.captureWizardStrength,
    assemblyMinWizardDistance:AI_GRAPH_S1_CONFIG.assemblyMinWizardDistance,
    assemblyMinEnemyDistance:AI_GRAPH_S1_CONFIG.assemblyMinEnemyDistance,
    unsafeAssemblyCooldownTurns:AI_GRAPH_S1_CONFIG.unsafeAssemblyCooldownTurns,
    regroupDistance:AI_GRAPH_S1_CONFIG.regroupDistance});
```

Ожидается 4/12/5/3/15. В F9 следить за Assembly 1, 2…, REGROUPING, Route strength, Required at ready и неизменным составом после первого departure. T1: `node tests/game_run_control.test.js` — production boundary hooks в mock: pending/cancel, pause/resume, world phase, stale timer, empty/victory/human, watchdog pending/paused, observer visibility, camera, PlayersMenu и initNewGame. Ручной Phaser smoke: выбрать разные planners через меню (computer→human→off→computer сохраняет выбор), F10 на computer turn, дождаться PAUSE, проверить drag и F8/F9/snapshot/trace, F7 не выполняется; повторить в showEnemyMoves=false, с fog, при последнем игроке раунда, с continue и human turn. Resume должен начать новый ход один раз; ждать >8s на pause не должно создавать stall. T2: paired states, cleanup, error/draw distinction, normal save untouched. См. ROADMAP.

GAS fast-path regression (EXP-017): `node tests/gas_ability.test.js` — снимок Muddy#15 → Imp#13, lethal fast path, actual Unit/Player roster removal, несколько целей, hit/miss/immune/outside/collateral, AP и ровно один AI callback, animated parity только с mock visual callbacks. При ручной проверке выключить show enemy moves и проверить смертельную GAS attack.

## Patch workflow

1. Проверить актуальный ZIP, preserve EOL/encoding (Windows CRLF), baseline copy; `git diff --check`. Не включать `.git` и IDE. Для CRLF при проверке whitespace учитывать `core.whitespace=cr-at-eol`.
2. Узкий patch, targeted test, `node --check` для изменённых JS и все фактически существующие suites. При возможности real snapshot fixture и browser smoke. Docs-only patch: проверить ссылки, diff scope и применимость; тесты кода не доказывают содержание документации.
3. Создать `git diff --binary` (новые файлы `git add -N` или staged diff), проверить `git apply --check` на отдельной чистой копии той же базы, применить и повторить проверки. Не использовать ignore-whitespace для маскировки другой базы.
4. Выдать `.patch`, ZIP изменённых файлов с путями, точные удаления и README_INSTALL. Полный ZIP без `.git` только при необходимости. Из корня:

```powershell
git apply --check C:/path/to/chaos_fix.patch
git apply C:/path/to/chaos_fix.patch
```

5. Сообщить изменения, причины, тесты, ограничения/несогласованные решения; после JS изменений Ctrl+F5. Обновить соответствующие docs вместе с кодом, не все подряд.

## S1.7.2
`node tests/ai_graph17.test.js`: чистые trials и совместная оценка, контакт двух TF, freeze, actual HOLD, CAPTURE→HOLD, CLEANUP, неполная feasibility, roundtrip version3. F9 registry/portfolio details и настоящий `buildGameSave()` в существующих mock suites. При ручной игре выбрать Graph S1.7 (F9) и Ctrl+F5 после патча. Сравнить S0/S1/S2, TF origin/memberIds/start/contact, отсутствие общей сборки, сохранение гарнизона и захваченной зоны, delayed/early contact, no progress, trace `positionPortfolio.truncated`. Не считать nominal ETA гарантированным временем боя.

S1.7.3a.1: `ai_tactical_safety.test.js` — actual production Beam/dispatcher/Unit/Ability callbacks, negative/zero GAS, positive GAS/FIRE/WEB reset, stale dispatch, JUMP landing/cancel, 48 profile/order/depth combinations. `ai_graph17.test.js` — home defense, PREALERT hysteresis/save, actual reserve exclusion, INTERCEPT, range, home migration, waiting TF, late guard. `ai_move_history.test.js` updated AP-only non-reset invariant. Ручная проверка: F9 Wizard defense и trace `wizardDefense`; GAS/WEB события при включённом events; не считать synthetic fixture полной партией.

S1.7.4a: extended `ai_graph173b.test.js` joint contacts and isolated/late support, minimum subset and capacity (100 exhaustive comparisons), full allocator and GUARD, compatible v4 state. F9 select Graph S1.7.4a (historical ID `graph173b`), record `routeContacts`/`offensiveFeasibility` and actual ETA/contact. EXP-014 approximate trace replay is not a Phaser playthrough.

S1.7.4b: extended `ai_graph173b.test.js` real allocator three-HOLD alternatives, identical common-portfolio scores, ready CAPTURE with two existing HOLD and conversion to third HOLD, operation cap, home GUARD after restore, v5 roundtrip, retarget and switch. `ai_strategy_monitor.test.js` five selectors, unlimited locked UI, restore limited settings and diagnostic counters. `ai_trace_events.test.js` real save builder/load dispatch in mocks. Manual A/B: F9 `Graph S1.7.4a` vs `Graph S1.7.4b (Unlimited HOLD)`, default Max attack2 both, Max HOLD2 vs Unlimited; save common starting state, swap sides. Watch `portfolioSearch` and `positionPortfolio.trials/truncated`; record strategy trace, export before size cap. Compare actual arrival and later release of redundant HOLD; not merely selected counts.

T2: `node tests/ai_tournament.test.js` — production map generator, GameScene.initNewGame/loadFromSave/Unit/Entity serialization и runner на mock graphics/AI turn execution. Verified actual initial snapshot parity, static Tiled fixture, random decks unchanged, pair swap and new seed, max round with victory precedence, wizard-only victory, neutral exclusion, no-wizard draw, stop/error/timeout/no ordinary autosave, generation check, aggregate and CSV. T1 suite проверяет скрытую RUNNING кнопку, larger PlayersMenu и developer gating. Browser smoke (открыто): обычное сохранение подготовить заранее; F2 на players menu, 2 computer (Legacy/Graph174b), 2 paired games maxRounds=2–5, fast on; проверить two verified initial states / swaps, повторить random и arena, 4 games/new seed, Stop, JSON/CSV, Main menu/Continue обычного save. Повторить fast off с show enemy moves on, trace on короткая игра; проверить 8+ сек watchdog на намеренном stall (отдельный error), отсутствие stale callbacks и двойного старта. Не считать короткие результаты сравнением качества AI.

T2.1 regression: `ai_tournament.test.js` — actual Unit.die/Player.removeUnit, enemy army surviving wizard, victory at round limit, last wizard wins with neutral faction alive, both wizard deaths with surviving armies/neutral → draw, 3-player continues with 2 wizards, ordinary startTurn does not declare victory until all hostile units are gone; JSON/CSV victoryCondition. Browser: сравнить обе версии на одинаковых настройках, не объединять победы по разным критериям.

T2.2/T2.3: `game_run_control.test.js` — compact menu, real StartScene navigation, active/off/human, planner restoration, hidden developer row, both Start actions; `ai_tournament.test.js` — Return to Player Settings, actual world-phase boundary with death before new round, reset per game/paired swap, wizard survival and final partial sample, subscriptions removed, telemetry off and reports; `ai_tournament_telemetry.test.js` — production event bus and combat value on fixtures, missed hostile attack, neutral exclusion, death dedup, summon, wizard HP, base vs remaining HP, partial round, mock Canvas and redraw throttle/metric toggles. Browser smoke: F2 only on Player Settings when 2+ all computer; toggle player off/human/back, both starts, Return, resize narrow/wide; fast paired games with metrics and latest history on, Graph174b/Legacy, switch Strength/Count on both graphs, check round0, actual deaths, partial final or round limit, Stop and export CSV/JSON; after finish keep final chart, no old-game listeners; start again with telemetry off and ordinary game. Compare durationMs/rounds of sufficiently many runs with same options; random outcomes limit direct speed comparison.

T2.3.1/T2.3.2: `ai_tournament.test.js` covers gated mock disk write/close, checkpoint and final manifest, stop/error and rescue; `ai_trace_events.test.js` covers real Blob JSON and cap metadata; `ai_tournament_summary.test.js` covers averages by planner, swap, same planner, partial/stopped exclusion and short rounds. Manual Chrome localhost: select all-trace folder, channels, 32 MiB, run 2 paired games, compare trace IDs/files and summary JSON/CSV; inspect charts and round sample counts; stop mid-game and validate partial trace; repeat latest-only and telemetry off. Browser UI/permissions and large-file speed need real run.

T2.4 smoke: ordinary game after reload (F2 OFF, no F6–F10 or five-tap console); F2 ON in menu/game, check F8/F9, trace, F10 pending/pause/resume, then F2 OFF clears overlays and test overrides and stops diagnostics. F2 should not disable tools in paused boundary/active tournament. Check F2 persists on return to main menu, but not reload. Release available=false disables activation. Use 2 paired tournament games; Choose folder without checking either trace checkbox, verify success enables both, cancel a second selection and verify original folder is preserved, inspect inline error on blocked selection. Confirm ordinary save untouched. `developer_tools.test.js`, tournament and previous 19 suites.


Tactical Correctness: `node tests/ai_tactical_correctness.test.js` — real Beam, tactical/global route, Macro, Unit/Entity/Ability callbacks with mock graphics: both traps, immunity, detour, successful/failed escape (including Web animated callback and jump AP), FIRE from trapped cell, no false melee, JUMP landing, enemy envelope and cache invalidation, pre/post special forced and GUARD retreat, repeated attack, startTurn reset, trace ROOT/alternatives/parts and expected/actual via decisionId, trace-off parity. Existing `ai_tactical_safety.test.js` actual callback cases confirm fire/gas/web mark, failed AP/JUMP do not; `ai_move_history.test.js` actual attack/miss. Manual: same map/settings, enable F2 / Tactics (and Events for combat detail), inspect `action_result.matches` and `forcedProgress` before/after attack, esp. Bat and doors with Web/Glue; compare 4b vs Legacy and 4b vs 4a only within same tactical build; evaluate prior build separately. Do not equate fixtures with Phaser games.

TC2: extended `node tests/ai_tactical_correctness.test.js` covers config-driven future trap/immunity/signature, safe visited yield versus trap, all-trapped fallback, safe-first chain/request, GUARD/HOLD newly trapped cached slots, no-slot cache, removal, Spider vs Glue, assembly arrival/capacity, stationary defensive reposition vs transit/ENGAGE, trapped HOLD escape and post-special STOP, actual traffic callback and end-turn trace closure (interrupted, matches=null; stale round actual=null). Manual: F2 Tactics + Events; forced yield with free non-trap vs all trap; Spider; newly webbed slot and assembly; multiple tournament traces, inspect true mismatches separately from interrupted. Real browser and performance not measured by Node fixtures.

P1: `node tests/animation_lifecycle.test.js` executes real animation classes and AsyncGuard against deterministic Phaser 3.55-style API fixture: over 1,000 effect completions, bounded objects/tweens/emitters/render textures, single lethal callback, interleaved losses, duplicate callbacks, ordinary timeout, tournament failure, stale GAS callback, camera follow ownership, scene shutdown/destroy. Fixture asserts that engine callbacks do not synchronously destroy objects or remove tweens within an update. Real browser smoke: Ctrl+F5, repeat user diagnostics at a quiet boundary after completed animation around rounds 28, 52, 97; watch normal death, damage/miss, summon portal, FIRE, GAS, JUMP, Lightning, F10 and scene restart. One GAS anchor per scene is expected. Check no GAME FLOW STALL or JS error, no cumulative inactive animation growth. Compare heap only with comparable trace mode and browser focus; GC varies. No real Phaser render/FPS or memory claim from Node fixtures.

TC3: node tests/ai_tactical_correctness.test.js validates exact runtime Unit.stepTo entry/exit of every ordinary entity, open/closed/key/scenario doors, tall/low chest, generators including legacy stepCost, fire immunity/escape, stacked traps and animated Glue, zero MOVE, weighted reverse and geometry, Speed, JUMP and threat cache. Independent BFS oracle on 45 deterministic maps (2,250 cells each compared across Dijkstra/A*/macro/threat/HOLD); independent Bellman-Ford forward/reverse weighted oracle on 15 maps with directed trap and risk edges. Full 22 Node suites. Manual browser follow-up: Ctrl+F5, same Legacy-vs-Graph map, watch full door crossings with MOVE 2/3/1, locked doors, Web/Glue escape, multiple entities, macro action_result.matches, and compare actual tournament traces. Real Phaser rendering/gameplay and multi-game strength not established by Node fixtures. Multi-turn trap/traffic cost remains estimate; route searches use a snapshot, not per-path key inventory or group schedule.

T2.5: node tests/ai_tournament.test.js checks opt-in checkbox wiring/default OFF, real initNewGame() deck copy before first turn with unchanged RNG, distinct mutable spell inventories, unchanged global config/initial report, duplicate readiness, paired swap/restore and failure on mismatched saved deck, new random deck per fresh pair, 3-player unlimited, opt-out and ordinary game, first trace checkpoint boundary and archived/manual trace metadata. Phaser/FS/trace boundary fixtures, not a played tournament. Browser: F2 -> Player Settings -> AI Tournament, tick Identical starting spells, run paired and/or unpaired with random Magic Points and trace export; compare initial players[].spells and initial checkpoints (all equal within game/pair, freshly generated across independent games). With unchecked option they remain independently generated. Verify actual games/trace output before interpreting win rates.
