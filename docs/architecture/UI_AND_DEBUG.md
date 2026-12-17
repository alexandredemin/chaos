# UI и диагностика

UI:
- `ui.js`: `Menu`/`MenuItem` (BitmapText с циклическим выбором), `ScrollMsg`, `PickUpPanel`, `InventoryPanel`, `RangeRenderer`, `PlaceSelector`, `Arrow`, `FogLayer`, `DebugOverlay`.
- `bottombar.js`: `BottomBar`, `UIButton`, `UIButtonRow`, `SelectedUnitInfoPanel`, обновление доступных действий и характеристик.
- `magicbook.js`: `MagicBook`, отображение заклинаний, выбор spell.
- `index.html`: выбор юнита/клетки/сущностей, `selectAdjacentPlaces`, `selectFreeAdjacentPlaces`, `checkLineOfSight`, `selectOnLineOfSight`, `selectPlacesOnLineOfSight`, `computeFOV`, `updateFog`, `checkUnitVisibility`, `canSeeInvisibleUnit`, `resize`. Не менять visibility для обычного человека при debug.
- Диагностика F6/F7/F8 и F9 — отдельный слой, — см. ниже. Overlay может быть активен при закрытой панели. F10 реализован в T1; Developer Mode F2 и AI Tournament в T2.

## T1 — управление игрой

- `PlayersMenu` (ui.js) размещает control и AI selector в одной строке; Legacy default, все пять registry IDs. При human/off AI selector скрыт, выбор восстановится при computer. `playersSettings[].strategicPlanner` устанавливается в GameScene.initNewGame до первого хода; savedGame restore прежний.
- `GameRunController` (gameruncontroller.js): кнопка вверху по центру только при PAUSE_REQUESTED/PAUSED (RUNNING скрыта); F10 не зависит от F9, не перехватывает текстовый ввод/модификаторы/repeat. RUNNING → PAUSE_REQUESTED → PAUSED до следующего startTurn; повторное нажатие отменяет pending или продолжает. Камера свободна только при паузе (и обычном human input), gameplay pointer остаётся blocked. F8/F9, pick/debug/trace/export доступны; F7 во время pause запрещён. При fast all-computer без fog временно показываются обычные sprites, скрытые из-за showEnemyMoves=false; hidden/invisible не раскрываются, gameplay flags не меняются.
- Не останавливаем GameScene/UIScene или текущую анимацию; заканчиваем весь ход игрока и world phase при переходе раунда. Кнопка скрывается при победе, удаляется с key handler на shutdown. См. OVERVIEW.

## Диагностический инструментарий

### AITest (F6/F7/F8)

- F6 PLAN ONLY: расчёт plan, print breakdown, без исполнения действия.
- F7 AI STEP: одно тактическое действие; макродвижение до endpoint или abort, специальная single-step session (`finishAITestSingleStep`), не запускает обычный turn scheduler.
- F8 menu: выбрать debugUnit (любой подходящий unit, не путать с обычным selectedUnit), override order/profile/target/fixed position, clear override/use current. `getEffectiveState` возвращает override либо current game state; normal AI step также использует override. GAME и TEST показываются отдельно.
- Категории Orders, Strategy, Pathfinding, Map geometry, Guard, Hold, Danger, Engage, Move To; конкретный набор проверять в `renderMenu`. Goal distance/progress, attack/fire/gas/composite, danger breakdown; GuardScore, proximity/interception/fire/jump shield/congestion/pressure/path; HOLD geometry/control/exposure/directions/slot/focus; MOVE_TO waypoints; A* vs Dijkstra / diagnostic terminal goal; raw watershed, clearance, graph edges/zones. Overlay `*` — assignment slot, не глобальный максимум. При недостижимости показывать причину, а не пустую линию как успех.
- F8 Strategy может сменить AI per-player, max active goals, показать выбранные цели; F9 удобнее для наблюдения нескольких wizard. `exportGameDiagnostics` -> `chaos-ai-debug-v1` (current gameSave, units, selectedUnit, selectedPlayer, strategyPlayers, graph, details). Snapshot — состояние на данный момент + сохранённые recent operation events, **не хронология всех ходов**. F8 может вычислять диагностические матрицы/plan; F9 экспорт не должен запускать tactical planning.

### Strategy Monitor F9 (S1.2 + S1.3)

`AIStrategyView`: planner/graph/fighters/orders, reports/goals, graphDiagnostics/playerDiagnostics. `AIStrategyOverlay` renderer; `AIStrategyMonitor.attach/detach/open/close/setMode/select/cycle/changePlanner/updateRows/tick`. Отдельная DOM панель для всех живых computer wizards; выбор Legacy/Graph, независимые Max attack/Max HOLD (default 2+2, каждый 1–3), цель/phase/value/required/assigned/readiness, arrival/live vs last READY CHECK, сборная mask и route, time/deadline/decision, список участников. S1.5.1: номер сборки, длина маршрута при последнем departure, ordinary route strength/other wizard count; JSON/trace включают mean/refined и актуальную route assessment. S1.6: CONTESTED, threat/forward value, plannedStrength, reserve assignments/rejections/drafts/unassigned в JSON/trace, unassigned strength в summary. Основной allocationDiagnostics остаётся trial до распределения surplus. Legacy — настоящие приказы, не придуманные Graph goals.

S1.7.1: F9 `Position (diagnostic)` — score/100, четыре компонента, reliable HOLD и числа защищённых/достижимых зон, known enemies в компоненте. Details: per-zone Own/Enemy ETA (`inf` = недостижима), Access/Security. `graph.positionEvaluation` в snapshot и strategy trace; не используется S1.6 allocator. См. [AI_POSITION](AI_POSITION.md).

Режимы Overlay: Off, Manual (выбранный AI), Auto follow (следовать за ходом computer, скрываться на human/independent turn). F9/X скрывает панель, **overlay остаётся**, пока пользователь его явно не отключит; hidden refresh отдельно throttled ~200ms и на turn events. F8/F9 стратегические overlays взаимоисключающие, тактические overlays F8 не выключать. Hotkeys `[`/`]` переключают living computer wizard, физические `BracketLeft/BracketRight` должны работать и при русской раскладке. Hidden+Off не реагирует, hidden+Manual переключает; Auto при явном bracket переходит Manual (предыдущее решение). Закрытие панели снимает фокус с её form controls; не перехватывать editing inputs, ctrl/alt/meta, repeats. UI не должен влиять на стратегическое planning.

### AI Trace Recorder S1.3

Опциональные чекбоксы F9 (все OFF по умолчанию, global game, не только текущий wizard):

| Channel | Что записывает |
|---|---|
| Strategy | `strategy_start`/`strategy_decision` по planningId, observed enemies/friendly/strategy/config, portfolio candidates и оценки, greedy assignments и rejected pairs, state/operation/assembly, reserved, order changes; Legacy attack candidates |
| Tactics | chosen plan и первый action с decisionId, profile/order/goal/resources/score/no progress, dispatch attempt/reject, wizard spell choice, Traffic requests/replies/steps, F7 labeled |
| Events | фактические ScenarioEvents: движение/смерти/раунды/ходы, атаки/спеллы и HP, doors/containers/items, summon/spawn, hidden reveal, web, buffs/status/infection/fire damage и т.д. |

Когда всё OFF — никаких новых recorder snapshots/serialization/buffer growth/subscription. Существующая latest decision диагностика остаётся. `AITraceRecorder.enabled(channel)` gating до построения дорогого payload. Не собирать весь beam tree/matrix на каждый action. `snapshot`/checkpoint при первом включении/возобновлении, каждые 5 round ends, active export, победа; plain game-save-compatible state и actual map даже handmade, не писать localStorage. При включённом одном канале checkpoint всё равно пишется. Остановка всех каналов сохраняет прошлую историю и отмечает gap; Clear history останавливает и очищает с подтверждением. Recording не ретроактивна. На victory/scene shutdown запись останавливается; buffer можно экспортировать, новую игру не смешивать со старой записью без clear. Browser reload теряет trace.

Формат `chaos-ai-trace-v1`: header startedAt/exportedAt/flags/stopReason/recordCount/recordBytes/limitBytes, `records` со `{seq,type,time,round,activePlayer,data}`. Entries сериализуются, не хранят live refs. Cap 32 MiB на сериализованные записи + разделители, не на реальный heap (экспорт временно требует больше памяти). При лимите stop + предупреждение, предыдущие данные сохраняются. Dispatch attempt != successful action; lethal combat calculation != `unit_died`. Generic и specific events могут относиться к одному действию. Нет гарантии deterministic replay, не логируются все RNG draws и все внутренние эвристики. Full checkpoints содержат больше данных мира, чем доступны AI; стратегические observed inputs отдельно. Использовать seq/IDs/operation key/planningId/decisionId для сопоставления.

F9 Export snapshot, как F8, вызывает saveGame() и обновляет обычный localStorage save вне турнира; trace checkpoints этого не делают. Для восстановления причин поведения предпочтителен trace, а не только snapshot.

См. [TESTING](../development/TESTING.md).

## S1.7.2 — дополнительные поля
F9/F8 registry: `legacy`, `graph` (Graph S1.6), `graph17` (Graph S1.7.3a.1), `graph173b` (Graph S1.7.4a, replaces S1.7.3b), `graph174b` (Graph S1.7.4b, Unlimited HOLD). `positionPortfolio` — chosen actual transition future, deltas, combat bonus, ETA discount, prep, trials/portfolioCount/truncated, компоненты позиции; `taskForces` — origin, IDs, strength, startTurn/contactTurn, launched. Trace `strategy_portfolios` содержит аналогичные trial diagnostics. Позиционная live-диагностика остаётся read-only. Save version5 в `players[].graphS174b` (null = unlimited), version4 в `players[].graphS173b`, version3 в `players[].graphS17`; version2 S1.6 в graphS1. В `graph173b`/`graph174b` F9/trace дополнительно Sbase, прогнозируемые потери до/после операций, ценность/дефицит/ETA REINFORCE, GUARD lookahead rejections. При переключении между моделями stale graph orders сбрасываются.

S1.7.3a.1: F9 `Wizard defense` показывает mode, home Z, required, GUARD present+incoming и INTERCEPT; `Reliable control` для Graph17 включает надёжный home GUARD без HOLD slot. JSON `graph.wizardDefense` содержит дополнительно guardRequired, guardShortfall, guardIds, interceptIds, timelyInterceptStrength, controlled/futureControlled, enemy homeETA/attackETA. Live position snapshot пересчитывает фактических GUARD внутри ring по последнему required, не запускает strategy; defense snapshot обновляется при планировании. Обычная диагностика S1.6 unchanged.

S1.7.4a: F9 `Offensive trials` / trace `offensiveFeasibility` counts and bounded rejection examples; `routeContacts` per alternative records support at each physical contact, `arrivalTurn` common target arrival while `contactTurn` is per force. ID/save v4 unchanged. See [AI_GRAPH17](AI_GRAPH17.md), EXP-014.

S1.7.4b: Max HOLD в F9 фиксирован на Unlimited (disabled), в F8 текст Unlimited; у контрольных planner IDs прежние настройки 1–3. Max attack по-прежнему per-player. `portfolioSearch` в F9 и `strategy_decision.graph` для Graph17 descendants: число visited наборов целей (включая infeasible), feasible, elapsedMs перебора, mandatory/optional; `positionPortfolio.trials/portfolioCount/truncated` сохраняются. Счётчики не меняют решения.

## T2 — AI Tournament
В обычном меню задаются scenario/settings и control/planner. F2 на StartScene открывает developer mode; AI Tournament виден в PlayersMenu только при всех активных computer (>=2). PlayersMenu имеет собственный maxWidth 1100 и size .9 вместо 600/.75, с ограничением по высоте. Дополнительная строка не занимает место вне developer/all-computer mode. Setup DOM: games, max rounds, paired (двое + чётное число), fast, detailed trace (только последняя партия, cap recorder). Без изменений состава армий или выбора заклинаний. T2.1: в setup указан критерий победы last surviving player wizard; JSON/CSV содержат victoryCondition=last_surviving_wizard. Progress DOM сохраняется между GameScene/UIScene, показывает состояние, игру/раунд, wins/losses/draws per planner entry, decisive win rate, errors/stopped, verified pairs, Stop, JSON/CSV export, export latest trace (если включён), Main menu после серии. Fast mode использует штатное отключение action animation и скрывает render обеих сцен, не выключает игровую логику. F6–F10 в турнире отключены, для осмотра есть обычная игра.
