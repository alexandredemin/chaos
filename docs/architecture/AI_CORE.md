# Общее тактическое ядро AI

## Главная архитектурная идея

AI двухуровневый. Стратегия решает, **что** следует сделать, тактика — **как** выполнить это в текущем игровом ходу. Не создавать отдельные MOVE/ATTACK алгоритмы для каждой стратегии. Один и тот же тактический AI применяется Legacy, Graph и, с адаптацией целей, independent creatures. Старый tree search / MCTS существует в коде, но основной short-turn planner для обычных бойцов — `AITurnPlanner`, а не MCTS. Цели будущих ходов не симулируются стратегическим minimax.

```text
Player.startTurn / AIControl.startTurn
  -> visibility / threat caches / Traffic / coordinators
  -> AIControl.planning(midTurn)
     -> AIStrategicPlannerRegistry
        Legacy OR GraphStrategicPlanner
     -> AIOrder (type, reason, target, targetPos, profile, priority, state)
  -> AIControl.pass / step
     -> Traffic hooks, continueMacroMove, MOVE_TO arrival
     -> Wizard: stepWizard (отдельный spell policy)
     -> Creature: stepUnit
        -> effective order (AITest override либо настоящий order)
        -> tactical goal: direct target / GUARD slot / HOLD slot or focus / MOVE_TO waypoint
        -> AITurnPlanner (beam search)
        -> executeTacticalAction(first action)
        -> Unit/Ability callback -> step, pass or endTurn
```

`AIControl.startTurn()` сбрасывает временные состояния macro-move, начинает Traffic, Navigator, ThreatSystem, GUARD/HOLD coordinator turn; обновляет invisible memory, обнаруживает соседних невидимых; строит enemy attack maps, вызывает `planning(false)`, запускает очереди юнитов. `pass()` допускает несколько обычных проходов по юнитам с ресурсами и затем только traffic activations: `normalPassStages=3`, `maxPassStages=12`. `step()` обрабатывает обнаружение невидимого, возможный mid-turn replan, traffic, завершение MOVE_TO, продолжающийся macro-MOVE, F7 completion, а затем wizard/ordinary unit. `replanAfterInvisibleDetection()` инвалидирует threat, пересчитывает maps и вызывает `planning(true)`. Это не новый стратегический ход с увеличением turn и deadline. Уже походившие units не должны произвольно получать новую задачу в середине хода.

## Карта файлов (`Html/aicontrol/`)

| Файл | Ключевые классы / точки входа |
|---|---|
| `aiconfig.js` | AI_TACTICAL_PROFILES, AI_GUARD_CONFIG, AI_HOLD_CONFIG, AI_NAVIGATION_CONFIG, AI_CONTROL_CONFIG, AI_STRATEGIC_GEOMETRY_CONFIG, AI_GRAPH_S1_CONFIG |
| `aicontrol.js` | AIControl: scheduling, strategy dispatch, order lifecycle, tactical goal, matrices, Dijkstra, macro-move, wizard, execution, invisible detection, defense assignment |
| `aiorder.js` | AIOrder: normalizeType/create/type/reason/target/targetPos/goal/moveRadius/is/state |
| `aiturnplanner.js` | AIPlannerMatrixAdapter, AITurnActionProvider, AIMoveActionProvider, AIEscapeActionProvider, AIAttackActionProvider, AIFireActionProvider, AIGasActionProvider, AIWebActionProvider, AIJumpActionProvider, AITrafficRequestActionProvider, AITurnPlanner |
| `aithreat.js` | AICombatValue, AIThreatSystem: cached mobility, threat projections, ability coverage and danger |
| `aicellpolicy.js` | AICellPolicy.assess/transitionCost: unit-aware terrain/hazards/immunity/exit cost |
| `aipathfinder.js` | AIPathfinder.findPath: общая реализация A* |
| `aiheap.js` | AIDistanceMinHeap: общая min-heap |
| `ainavigator.js` | AIMoveToNavigator: global risk-aware route, waypoints, radius/allowedCells, reached |
| `aiguard.js` | AIGuardEvaluator, AIGuardCoordinator: guard score + согласованные defensive slots |
| `aihold.js` | AIHoldArea, AIHoldCoordinator: mask/entries, protection/control, incoming directions, focus, slots |
| `aislots.js` | AISlotAssignment.bestByRegret: общий regret-greedy kernel для defensive assignment |
| `aitraffic.js`, `aimessages.js` | AITrafficController, AIMessageBus: yield request/reply, цепочки, traffic step |
| `aistrategicplanner.js` | AIStrategicPlannerRegistry.register/create/list/has |
| `ailegacystrategicplanner.js` | AILegacyStrategicPlanner.plan — контрольный алгоритм |
| `aigraphstrategicplanner.js` | GraphStrategicPlanner — topology, goal candidates, portfolio, allocation, operation lifecycle |
| `aiassemblyplanner.js` | AIAssemblyPlanner: approaches, initial gathering, staged regrouping, ETA, безопасность |
| `aistrategicgeometry.js` | AIStrategicGeometry: EDT, maxima, raw watershed |
| `aitopologygraph.js`, `aitopologyruntime.js` | AITopologyGraph, AITopologyRuntime: фактические комнаты/рёбра/кэш |
| `independentai.js`, `behaviors.js` | IndependentAIControl extends AIControl, IndependentBehavior, Idle/Guard/RoamIndependentBehavior |
| `aitest.js` | AITest: F6/F7/F8, override, matrix/path/geometry overlays, snapshot |
| `aistrategymonitor.js` | AIStrategyView, AIStrategyOverlay, AIStrategyMonitor: F9, выбор AI, follow/manual/off, стратегия, export |
| `aitracerecorder.js` | AITraceRecorder: opt-in strategy/tactics/events, checkpoints, экспорт хронологии |
| `aitreesearch.js` | GameState, ActionRegistry, old search/MCTS compatibility; не считать основным тактическим алгоритмом. GameState также используется wizard для mana income/upkeep |

## Модель приказов (Order Model v2)

```js
{
    type: 'engage',
    target: unitObject,     // live target, при MOVE_TO null
    targetPos: [x,y],       // fixed / last position, может быть null
    reason: 'attack',      // attack, intercept, cleanup, ... либо null
    profile: 'auto',
    priority: null,
    state: {}              // order-specific metadata
}
```

`AIOrder.normalizeType` объединяет прежние attack/intercept/cleanup в `engage`, стратегическая причина сохранена в `reason`. `AIOrder.is(order,'intercept')` проверяет ENGAGE + reason, не строковое равенство type. Не создавать отдельный INTERCEPT тактический pipeline. `AIOrder.goal()` возвращает живые координаты цели или фиксированный targetPos; MOVE_TO всегда fixed. `AIControl.setOrder`, `setEngageOrder`, `setMoveToOrder`, `setHoldOrder`, `setMainTarget` (compatibility), `completeMoveToOrder`; использовать helpers, не оставлять устаревшие target/state/macroMove вручную.

| Приказ | Смысл | Тактическая цель |
|---|---|---|
| ENGAGE(target) | Атаковать конкретного противника; attack/intercept/cleanup отличаются причиной/приоритетом | Живая позиция цели, доступная атака, движение к ней |
| GUARD(friendly) | Защищать волшебника/дружественный anchor, резерв армии | Индивидуальный defensive slot в формации; разрешены полезные атаки |
| HOLD(position, radius/area) | Оборонять территорию и входы, держать позицию/сбор | Назначенный slot или intruder focus; граница области не жёсткий запрет движения |
| MOVE_TO(position, radius/allowedCells) | Дойти до фиксированной точки/маски, обычно транспорт/сбор | Риск-aware waypoint к области; допускает бой по пути; arrival вызывает завершение или assembly HOLD |

Traffic priority: Wizard на Pentagram 100, wizard 70; intercept 80, обычный engage 60, move_to 40, guard/hold 10 (явное order.priority может переопределять у обычных юнитов). Эти числа — текущая политика координации, не стратегическая сила. Не менять их в Graph patch без отдельной причины.

Стратегическое членство (`graphGoalKey`, `graphGoalType`, внутренняя `assignments`, roster) и текущий приказ различаются: временный INTERCEPT может оторвать бойца от операции, но не означает, что он исчез из frozen roster. PREPARING может сохранять HOLD бывшей цели физически, пока копит достаточно сил. `MOVE_TO` достигает любой разрешённой клетки маски; HOLD использует эту же маску, а не произвольный круг вокруг center. В save live references сериализуются IDs; `aiOrder`/graph state не должны содержать циклических ссылок. В последнем snapshot GUARD может быть `aiOrder:null` внутри gameSave, но присутствовать в верхнем `units` diagnostic list — анализировать оба источника, не делать вывод по одному полю.

## Тактический short-turn planner

### Поиск и оценка

`AITurnPlanner.plan()` начинает с root `(x,y,move,ap,attackPoints,actionScore,actions,used,terminal)`. Beam search ограничен maxDepth=5, beamWidth=16, maxMoveCandidates=10, maxJumpCandidates=10. Action providers формируют реальные доступные последовательности MOVE, ESCAPE, ATTACK, FIRE, GAS, WEB, JUMP и предусмотренные traffic fallback. Матрицы кэшируются по состоянию (`x,y,move,ap,attackPoints`), `AIPlannerMatrixAdapter.withState/build` временно моделирует состояние юнита и восстанавливает его. `pruneDominated` убирает дублирующие/доминируемые состояния, `informativeBest` выбирает информативные candidates, в т.ч. единичный допустимый кандидат. Не делать обычный planning мутирующим реальные HP/mana/позиции.

Основная функция оценки (с деталями terminal action и GUARD weights):

```
PlanScore = Woffense * sum(ActionUtility) + EndPositionScore
PositionScore = Wgoal * GoalProgress - Wdanger * Danger
GoalProgress = distance(root,goal) - distance(candidate,goal)
```

Goal map — reverse Dijkstra до цели/слота/waypoint, occupancy не должен разрывать геометрическую эвристику. Если rootGoalDistance<0, progress=0; недостижимая candidate клетка при достижимом root получает ограниченный отрицательный progress, а не прежние -1000. `terminalPositionScore` учитывает terminal state (например, sacrifice) отдельно. `focusScore` может слегка усиливать полезность атаки focus target. Не сводить весь planner к сортировке по одной матрице.

| Profile | goal | offense | danger |
|---|---:|---:|---:|
| cautious | .5 | 1 | 2 |
| balanced | 1 | 2 | 1 |
| aggressive | .75 | 3 | .5 |
| critical | 1.5 | 5 | .1 |

`AIControl.getTacticalProfile()` выбирает auto по приказу/ситуации; тест override может задавать профиль. GUARD pressure дополнительно двигает goal к минимуму 1.5 и danger к максимуму осторожности emergency (.1, если базовый danger выше), offense оставляет. Эти веса согласованно сохранялись во всех Graph S1 патчах, их настройку отложили до статистики.

Выполняется **только первое реальное действие** результата `plan()`. После фактического изменения мира — новый plan, а не гарантированное исполнение всей гипотетической последовательности. При обычном macro-MOVE новый plan после достижения конечной клетки, не каждого промежуточного шага. Терминальный ROOT = ничего не делать (hold), допустим для отсутствия полезных действий; committed orders при ROOT могут взять лучший progressing state **только до первого фактически выполненного ATTACK/FIRE/GAS/WEB в этом ходу**. После этого выбирается лучший admissible PlanScore, включая ROOT; GUARD также может чисто отступить, если score лучше. До special action `isGuardAdmissibleState` требует от чистого движения GUARD положительный goal progress либо полезное боевое действие. История перемещений отбрасывает посещённые клетки, включая intermediate path. MOVE + полезная атака + возвращение допустима. Это не гарантия отсутствия колебаний между разными ходами.

### Матрицы и combat value

В `AIControl` остались computeDistMatrix/computeAtackMatrix/computeFireMatrix/computeGasMatrix/computeWebMatrix/computeDangerMatrix/getAttackMap/computeEnemyAttackMaps. Adapter строит локальные доступные позиции и значения, учитывая ресурсы модели. Использовать эту инфраструктуру при добавлении способности, не писать отдельный стратегический simulation engine.

`AICombatValue.unitValue(unit)`:
- wizard = 100 (стратегическая ценность уничтожения);
- призываемый creature = mana cost положительного summon spell;
- fallback для прочих = .5*(strength+defense)*max(1,health), по runtime/default fields.

`hitChance(power,target)=power/(power+defense_current)`; `expectedDamageValue = hitChance * unitValue(target) / max(1,currentHP)`. Это AI модель ожидаемой полезности, не полный симулятор случайных результатов. Номинальная стратегическая сила тоже использует unitValue, но wizard=100 не должна попадать в оценку defensive RequiredStrength: S1.4 отдельная надбавка 4.

Основные матрицы:

| Матрица | Что отражает / применение |
|---|---|
| Forward distance / reachable places | стоимость движения, доступные клетки, остаток move, кандидаты MOVE |
| Reverse Goal Distance / Goal Progress | стоимость до tactical goal, разница относительно root; не то же самое, что distance от юнита |
| Attack | melee opportunities и expected damage с учётом reachability/resources |
| Fire | линии огня, firing positions, дальность, expected damage; возможность подготовительного MOVE |
| Gas | поражение области/врагов, ожидаемая полезность, дружественные потери по фактической модели |
| Web | существующая эвристика webPlan около wizard, создание Web; развитие стратегического fortification/blockade отложено |
| Jump | landing positions, атаки/suicide jump, ожидаемая выгода минус full unitValue при жертве; возможность MOVE->JUMP |
| Danger | ожидаемый риск от известных врагов с учётом их mobility envelope и доступных атак |
| Composite | комбинация action utility, progress, danger по профилю; конкретный plan зависит от последовательностей, а не только root matrix |
| Guard/Hold | геометрическая оценка defensive positions (разделы GUARD/HOLD), не замена tactical Danger |

Исторически было важно не потерять редкий единичный MOVE candidate при нормализации. ESCAPE заменяет прежний frontier entry: освобождение не является физическим шагом, но доступно даже при высокой стоимости выхода в глобальном маршруте. Для диагностики всегда отдельно смотреть матрицу goal, distance, danger, выбранный первый action и итоговую строку `plan: ... score=...`.

## AIThreatSystem

`aithreat.js` — единый threat layer. `getDangerAt/getDangerBreakdown/getEnemyDangerAt`, `getEnemyCache/buildEnemyCache`, `buildMobilityEnvelope`, `getApproachMetrics`, `getFireCoverage/getJumpMask/getAbilityShieldCoverage`.

- Враг должен быть живым, чужим и известным через `isUnitKnown`; broad radius дешёво исключает тех, кто не может достать до клетки (move + jump + action range). Не использовать hidden позиции при Fog of War и invisible без знания.
- Web/Glue в one-turn enemy envelope имеют те же entry/exit эффекты: начало/вход в ловушку не позволяют melee, дальнейший MOVE или JUMP, но FIRE/GAS возможны. Изменение набора ловушек сбрасывает enemy mobility caches даже для transparent Web. Это не новый danger score.
- Mobility envelope учитывает состояния `(x,y,moveLeft,APLeft)` (и доступность соответствующих атак), MOVE, JUMP, комбинации MOVE/JUMP. Из достижимых positions проецируются melee, fire, gas, jump. Важно оценивать совместимые ресурсы, не суммировать несовместимые альтернативные действия одного врага как будто они происходят одновременно.
- HOLD coverage использует physical reach: для melee нужен минимум 1 остаточный MOVE и attack point, не полный attackCost; для shoot-and-return остаётся резерв половины MOVE, trapped endpoint не считается usable origin. Для FIRE ранее согласована flexibility/exposure: из N возможных firing origins, K угрожают клетке; K=0 -> 0; N=1,K=1 -> 1; иначе `.5+.5*(K-1)/(N-1)` для K>0. Это модель гибкости, не вероятность реального попадания. При изменении кода сверять актуальное `getEnemyDangerAt/getFireCoverage`; часть threat score учитывает возможность совместимых атак.
- `getApproachMetrics` использует envelope для оценки насколько быстро враг достигает melee range, urgency/ETA для GUARD. Не возвращаться к жёсткому произвольному distance cutoff для shield geometry.
- `getAbilityShieldCoverage` оценивает долю потенциальных threat origins, закрываемых данной клеткой. Для FIRE и JUMP сохранять **coverage = blockedOrigins/allThreatOrigins**, а не бинарный бонус за перекрытие одной траектории. Shield — защита anchor, Danger — риск самого защитника.
- `startTurn`/`invalidateAll` пересчитывают полную geometry. `syncDynamicBlockers`/`invalidateDynamic` сбрасывают LOS-dependent fire/jump/shield/danger caches, сохраняя дорогие mobility envelopes, если возможно. TC3: signature terrain/LOS учитывает wall revision, traps, entry hazard, locks, passability и blockers; при смене геометрии пересчитывается mobility (включая допустимые JUMP landings). Перемещения юнитов сбрасывают динамические LOS/dist caches. Следить за производительностью, но не делать кэш вечным.

## Общая стоимость клеток, маршруты и Traffic

### AICellPolicy — единый контракт

TC3 (CORE-D012): **физический MOVE и маршрутная оценка — разные величины**. В игре каждый обычный шаг (включая диагональ, вход/выход через дверь, проход через item, low chest, pentagram, frog, mushroom, passable monster_generator) списывает ровно 1 MOVE. Открывание/закрывание/разблокирование двери не списывает дополнительный MOVE; locked door без разрешения и непроходимый генератор — blocker, не дорогая клетка. Сохранённое legacy поле stepCost генератора не тратится в runtime.

tacticalTransitionCost возвращает 1 или null; все реальные occupants запрещены по умолчанию. Вход в trap достижим как endpoint, дальнейший MOVE запрещён; попытка escape — отдельное действие, не шаг. Danger/occupancy/выходные штрафы не вычитаются из MOVE. Threat/HOLD явно игнорируют временных occupants для прогнозной геометрии, но сохраняют остальную физическую достижимость. Для будущего хода используется восстановленный MOVE с учётом срока SpeedState. Текущий budget берётся из features.move, не config.features.move. Учитывать нулевой MOVE как нулевой лимит. Источник, фактически занятый юнитом, может покинуть entry hazard/запертую дверь, если не удерживается trap.


`AICellPolicy.assess(unit,x,y)` возвращает `{blocked,reason,movePenalty,slotPenalty,movementTrap,slotAllowed}`. Bounds/wall/canStepOn/evaluateStep=false блокируют. Fire/entryDamage без иммунитета AI считает непроходимым; иммунитет снимает AI penalty только при соответствующей runtime поддержке. Web/Glue — замедляющие, но не обязательно непроходимые; `evaluateStep` возвращает дополнительный traversal penalty. Для Spider `webImmunity=true` -> Web `evaluateStep=0`; Glue по-прежнему может замедлять.

`transitionCost(unit, fromX,fromY,toX,toY, options)` — **направленная взвешенная multi-turn оценка**, не физический MOVE:

```
1 + floor(from.movePenalty + .5) * baseMove
  + occupancyPenalty + optionalPenaltyMap + optionalRiskPenalty(destination)
```

Web/Glue штрафуется при **выходе из source**, не при входе в destination. Штраф — эвристическая оценка задержки (escape случаен), не гарантированное ETA. Обычная сущность имеет movePenalty=0. Risk — отдельно при входе. Это критическая договорённость после нескольких багов. `onEntity` callback сохраняет старую специальную семантику фильтрации без обычных movement penalties; не использовать его для обычных путей, если нужен реальный cost. Occupancy — выбираемая policy: `occupantAt`, `occupantCost`, `onUnit`, `canEnter`; default penalties и блокировки зависят от задачи. `null` transition = недоступен. Не путать dmap sentinel и фактическую нулевую стоимость источника; пользоваться `getBaseCost` и документацией конкретного вызова.

TC2: `features.movementTrap:true` обозначает runtime-эффект исчерпания MOVE на входе и попытки escape на выходе; optional `movementTrapImmunity` задаёт имя immunity (Web: web; Glue: отсутствует). `evaluateStep` по-прежнему задаёт weighted departure cost; новая сущность обязана реализовать соответствующие runtime hooks. `AICellPolicy.isMovementTrap` и `movementTrapSignature` используются без проверки имени сущности. `slotAllowed = !blocked && !movementTrap` отделяет постоянную позицию от перемещения; `slotPenalty` остаётся мягким штрафом для других допустимых сущностей.

### A*, Dijkstra, Navigator

`AIPathfinder.findPath(unit,start,goal,options)` — одна общая A* реализация, optional maxSteps/maxCost/risk, occupancy/callbacks. Возвращает cells/cost и диагностические детали. Path cells не включают исходную клетку; включают шаги к цели. Стратегические оценки обычно игнорируют временную занятость, runtime учитывает физические blockers. Не использовать diagnostic goal exception как разрешение runtime зайти на клетку врага/союзника.

`AIControl.getMultiSourceDistanceMap(unit,sources,{reverse:true,...})` — Dijkstra, общий heap, directed reverse edge cost; результат distances и nearestSource (для маски); `trackParents:true` опционально сохраняет predecessor array для Graph route risk, не меняя distances. Reverse — стоимость **к** источнику, не от него. `getDistanceMap` — compatible forward wrapper. Применяется для tactical goal map, movement, ETA, slot travel, оценок угроз; отличия callback options имеют значение. Прежняя wave implementation может остаться закомментированной, не вводить вторую актуальную.

`AIMoveToNavigator`: `areaCells`, `reached`, `routeToArea`, `build`, `ensure`, `goalFor`, `validSegments`, `findPath`. physicalDistance — кратчайшая геометрическая длина допустимого multi-turn пути без мягких штрафов, не ETA. Risk-aware global A* только для MOVE_TO, сравнение обычного и безопасного маршрута, ограниченный detour (`detourTolerance=.25`, `riskScale=.5`), промежуточные waypoints (`waypointTurns=3`). ENGAGE/GUARD/HOLD не должны автоматически запускать global risk A* на каждый ход. Для radius/allowedCells цель — достижение допустимой клетки, а не обязательно center. MOVE_TO самостоятельно перестраивает путь, поэтому стратегическая проверка S1.4 не гарантирует, что тактическое движение не отклонится.

**Macro-MOVE:** planner выбирает достижимый endpoint за текущий ход; `AIControl.findMacroMovePath/startMacroMove/continueMacroMove` проверяет и исполняет путь из выбранного первого действия, при stale path строит новый. Лимит маршрута и исполнение используют одну и ту же physical transition model, независимо от weighted goal map и danger. Traffic — отдельный fallback, не дополнительный MOVE в симуляции. Вход в Web/Glue для неиммунного юнита обнуляет остаток MOVE, дальнейшего расширения из клетки в этом ходу нет. `Unit.onCallback` после обычного шага продолжает macro; перепланировать между физическими шагами только при реальном событии (blocker, detection, traffic, invalidation) или завершении. Ранее поштучный replanning давал oscillation между двумя клетками. F7 — одно тактическое действие, целый macro-MOVE, а не один tile. Не менять эту семантику.

**ESCAPE (Tactical Correctness):** вместо optimistic frontier MOVE используется явная попытка освободиться через легальный step/attack или JUMP (если обычная попытка недоступна). Движение обнуляется, позиция неизменна даже при уничтожении Web/Glue; jump-attempt расходует AP, melee-attempt не расходует attack point. Результат случайный; продолжение перепланировать по факту, не предполагать снятие ловушки. FIRE/GAS остаются доступны по своим правилам. Spider/Web immunity действует и в модели, Glue не имеет такого исключения. JUMP на ловушку учитывает onStepIn. Global exit cost/reverse Dijkstra и strategic ETA не изменены.

### Traffic

`AITrafficController` + `AIMessageBus`: блокер-союзник получает yield request, при разрешении двигается в свободную подходящую соседнюю клетку; если блокирует другой, request может цепочкой пройти дальше. State incoming/outgoing/deferred, cycle protection, tried targets, reply. `getRequestPriority/canRequestYield` учитывают traffic priorities, busy state, направление; `findYieldCell/openDegree` сначала выбирают свободные legal non-trap cells (даже visited), затем trap cells при отсутствии альтернатив; прежние openDegree/history ties внутри tier; chain/voluntary request также предпочитают legal non-trap destinations; `onFriendlyBlock` создаёт request; `beforeStep/beforePass`, `beforeNormalStep`, `handleIncoming/handleDeferred/resolveOutgoing`, `startTrafficStep/finishPendingStep/stepOnly` интегрируются в общий scheduler. После обычных pass stages ещё возможны traffic passes, в т.ч. для уже активированных юнитов при имеющемся ресурсе. Не подменять traffic teleport, не делать движение сквозь занятые клетки физически допустимым.

TRAFFIC_REQUEST — fallback при отсутствии полезного обычного плана до первого special action, не замена выбранного MOVE/ATTACK/FIRE/GAS/JUMP. После special action voluntary request не заменяет ROOT; response на обязательный yield остаётся отдельной traffic policy. См. [историю](../decisions/AI_CORE.md). Не переписывать алгоритм цепочек ради стратегической сборки. Обязательные регрессии: положительный progress при единственном кандидате, недостижимый goal не freeze, блокер может уступить, F7 single step не вызывает общий `pass` с null availableUnits.

## GUARD — геометрия, формация, tactical behavior

GUARD — осмысленная оборонительная формация с согласованным распределением слотов, не «каждый выбирает глобально лучшую клетку».

`AIGuardEvaluator` строит общую оценку для одного anchor, `AIGuardCoordinator` выбирает diverse slots и сопоставляет защитников с ними через `AISlotAssignment.bestByRegret`. `ensureAssignment()` использует effective order, учитывает round/player turnStamp, anchorMoved, состав группы; `rebuildGroup`, `selectDiverseSlots`, `buildGuardOptions`, `assignGuards`, `assignMissingUnit`, `storeAssignment`, `storeFallbackAssignment`. Assignment сохраняется в `AIOrder.state(order).assignment`; в AITest жёлтая `*` — назначенный конкретному юниту slot, не обязательно максимум матрицы.

`AI_GUARD_CONFIG` (base): minRadius=1, maxRadius=5, idealRadius=3.5, minIdealRadius=1; pressureStartDistance=4.5, pressureFullDistance=1.5; proximityBase=2, proximityFalloff=.4, proximityEmergencyReduction=.75, interceptHalfWidth=1.5, congestionPenalty=.35, anchorTolerance=0; slotPoolMultiplier=2, slotMinDistance=2, slotNearBestRatio=.9, slotNearBestTolerance=.25, travelWeight=.15.

Кандидаты: Euclidean ring 1..5 вокруг защищаемого, не стена, LOS, без занятых внешними units клеток; допустимость для хотя бы одного guard через AICellPolicy, индивидуальная проверка на этапе assignment. Слот pool near-best spatial diversity; при нехватке расширяется. Regret-greedy: сначала наиболее критичная разница между лучшим и следующим вариантом назначения (общий kernel); slot assignment utility учитывает baseScore, `slotPenalty`, travel cost. Точную normalization dmap сверять в `buildGuardOptions`.

### Оценочные компоненты

`q = clamp((4.5-dNearest)/(4.5-1.5), 0,1)` (нет врагов ->0), `idealR=clamp(dNearest-1,1,3.5)` (далеко ->3.5). `dNearest` Euclidean до ближайшего известного противника.

```
Proximity = 2 - .4*(1-.75*q)*abs(r-idealR)
Interception = sum(LineFactor * ETAUrgency * MeleeHitThreat)
LineFactor = max(0,1-distanceToSegment/1.5)  # только между enemy и wizard
FireShield = sum(Coverage_fire * hitChance_fire_to_anchor)
JumpShield = sum(Coverage_jump * hitChance_jump_to_anchor)
Congestion = sum(.35*(1-q) per adjacent non-GUARD friendly)
GuardScore = Proximity + Interception + FireShield + JumpShield - Congestion
```

Конгестия исключает anchor и саму группу GUARD (их разнесение уже через slot selection). Pressure отражает formation -> bodyguard: далеко — спокойно расставиться на расстоянии; близко — важнее перекрыть угрозу, даже принимая риск. Снижает falloff, **не базовую величину 2**, чтобы near-best selection не ломался. Tactical weights тоже меняются в emergency. `Interception` здесь — оценка позиции защитника; это **не приказ** ENGAGE/intercept. Стратегический перехват назначается отдельно, см. [AI_LEGACY](AI_LEGACY.md).

GUARD cache по ходу и anchor; AITest override должен быть видим coordinator. TC2: слоты и fallback проверяются через slotAllowed индивидуально; cached assignments перепроверяются перед использованием; отсутствие безопасного слота хранится как null, не как валидная позиция на ловушке. Если меняется trap signature, повторная попытка для fallback/no slot; не перестраивать все группы на каждую анимацию. Скопление GUARD может занять все соседние клетки для призыва — AI-043 остаётся open.

## HOLD — защита территории, а не anchor wizard

`AIHoldArea`: фиксированная area mask (круг с radius по умолчанию 5, graphZone footprint, assembly allowedCells), связная геометрия, entries/entryBand, `buildGeometry/buildMatrices/buildExternalExposure`, bit masks для огня/ближнего боя. `AIHoldCoordinator`: кеширует area/group, `prepareApproach` для известных входящих врагов, `directionBonus`, `rebuild`, `assignFocus`, `ensureAssignment`, `getContext`. Общий `AISlotAssignment` с GUARD, но оценочные матрицы разные.

`AIHoldArea.breakdown`:
- FireProtection — защита от огня извне (externalExposure строится по лучам, с геометрией/LOS; `fireRayCount=16,fireRayRadius=20,fireExposureTau=16`).
- MeleeProtection = `1 - exposedAdjacentCount/8`, отражает число подходов к клетке.
- FireControl = доля входов, которые unit может обстрелять с позиции или после допустимого step-out/shoot/step-back. `coverageMask` использует local weighted positionsFrom, для FIRE max steps floor(move/2), ограничение range.
- MeleeControl = доля entryBand, достижимая после допустимого movement+attack (`move-attackCost`).
- Defense = (FireProtection+MeleeProtection)/2; Offense = max(FireControl,MeleeControl) для fire unit, иначе MeleeControl; base score = defense+offense.
- Дополнительно coordinator учитывает направления подхода врагов, congestion, travel, keep-slot bonus, unit-aware slotPenalty. `AI_HOLD_CONFIG` base: defaultRadius=5, slotSpacing=1, travelPenalty=.05, congestionPenalty=.35, approachMaxCost=20, approachTurns=4, directionWeight=.7, keepSlotBonus=.12.

HOLD сохраняет приказ, пока явно не заменён. Внутренний intruder может стать focusTarget, временно меняя tactical goal; focus не означает отмену зоны. Для `areaMode:'assembly'` focus отключён — цель сборки, а не активное преследование. Границы HOLD описывают область ответственности, а не абсолютный запрет выйти за mask при полезном тактическом действии. В отличие от обычного HOLD, assembly MOVE_TO должен завершиться внутри allowedCells, а назначение сборочного HOLD обязано использовать ту же маску и её geometry version. Не вводить blanket 12-cell exclusion для обычного HOLD: передовые позиции рядом с противником могут быть полезны. TC2 slot safety относится к общему HOLD/GUARD, включая assembly; trap не является допустимым slot или assembly arrival для неиммунного юнита. Frozen mask не изменяется в середине хода, доступная capacity/ETA/arrival учитывают пригодные клетки. Это не запрет HOLD близко к вражескому wizard.

## Independent AI

`IndependentAIControl extends AIControl`, переопределяет usesStructuredOrders/getBehavior/planning/getMainGoal/getTrafficPriority/replanAfterInvisibleDetection. `IndependentBehavior` family: Idle, Guard (home radius, patrol, target, возврат), Roam (выбор новых достижимых целей, roaming/chase, оценка силы и дистанции). Это отдельный смысл guard, **не** wizard formation GUARD. Поведение задаётся конфигом независимого существа/спавнера. Использует общий pathfinder/tactical action executor. Не переносить все правила strategic wizard goals на independent monsters. Проверять, что AI Trace записывает world events, но не гарантирует полное логирование внутренних решений independent policy.

`legacy/aicontrol_old.js` — архивный AIControl, не подключён в index.html. Новые настройки — в aiconfig.js. Детали стратегии: [AI_LEGACY](AI_LEGACY.md), [AI_GRAPH](AI_GRAPH.md); диагностика: [UI_AND_DEBUG](UI_AND_DEBUG.md).

## S1.7.3a — профиль и движение

Graph17 actual `HOLD_ZONE` с auto profile получает balanced, ожидающие offensive TF и S1.6 assembly сохраняют cautious; GUARD и прежние planners без изменения профиля. При смене graph17 strategic role одинаковая геометрия HOLD больше не сохраняет stale graphGoal metadata. Никаких новых штрафов/границ HOLD.

Shared Beam/Macro: history посещённых клеток с начала хода/после последнего выполненного боевого действия хранится в unit.aiControl (ephemeral). Unit.endStep записывает фактические завершённые физические шаги, включая промежуточные клетки macro и traffic. Unit.atackTo после расхода attack points сбрасывает history даже при промахе; endAbility больше не сбрасывает при одном лишь расходе AP (CORE-D009). Неуспешный dispatch, запрос yield, replanning, passStage не сбрасывают. Новая root history копируется в branch state, Dijkstra не проходит через visited cells, parents проверяют весь macro path, history включена в cache/dominance key; A* execution повторно фильтрует реальные visited cells. Traffic ordinary deferred/outgoing step не возвращается в history; forced yield предпочитает свежие клетки и допускает вынужденное исключение ради освобождения прохода, которое тоже записывается. `moveCycleRejected` — количество отклонённых проверок исторических клеток/путей в поиске, не количество фактических циклов. Не изменены combat rules, tactical utility, direct wizard movement и independent behavior policy. История не сериализуется: обычные сохранения на границе хода.

## S1.7.3a.1 — Tactical Safety

`AIActionSafety.admissible`: MOVE и traffic_request не требуют положительной боевой utility; остальные боевые действия, включая GAS, FIRE, WEB и terminal JUMP, требуют finite score>EPS. Non-combat JUMP — перемещение с нулевой action utility. Проверка при expansion и isProgressState, так что forced progress может выбрать опасное MOVE, но не вредную способность. GAS provider больше не использует abs(score); dispatch и начало GasAbility повторно проверяют net expected utility на текущей позиции. Human GAS gameplay unchanged. FIRE по живому врагу, полезный GAS даже с miss, melee и фактически установленная WEB сбрасывают историю; failed/отменённое действие и расход AP сам по себе — нет. Empty JUMP сохраняет историю, добавляет landing; visited landing запрещена в provider/branch, dispatch и canJump после проверки step-out. Terminal JUMP проверяется по прежней utility (expected damage value minus own value). При stale action не исполнять недопустимое. WEB reset сознательно сохранён по решению пользователя; улучшение WEB utility и потенциальный положительный, но бессмысленный WEB→MOVE cycle отложены. Forced traffic yield exception CORE-D008 остаётся. Не гарантия оптимальности всех полезностей; не менять combat RNG, HOLD slots или профили.


## Tactical Correctness (CORE-D010)

`unit.aiControl.tacticalSpecialAction` — ephemeral flag текущего player turn, ставится из реальных hooks уже выполненных attack (включая miss), FIRE, полезного GAS и созданной WEB. Не ставится при отмене, stale dispatch, AP-only, ESCAPE или JUMP; не очищается при перепланировании, смене приказа, macro-MOVE или pass. `AIControl.startTurn` очищает. Forced Progress остаётся механизмом выполнения committed orders до special action, после него score сравнивается с ROOT без принудительного продвижения. История перемещений сохраняет прежнюю отдельную семантику CORE-D008/009. Боевая формула, tactical weights и strategic portfolios неизменны. Диагностика — отдельный `AITraceRecorder.observeTactical` только для Tactics; не пересчитывает планы.

## TC2 — Traffic & Defensive Slot Correctness (CORE-D011)

- Пассивный юнит на goal GUARD/HOLD не выбирает MOVE/empty JUMP в movement trap; перемещение к другой позиции, ENGAGE/INTERCEPT и боевые действия остаются допустимыми. Уже попавший в ловушку HOLDER считается committed для escape, только до real special action; post-action STOP по-честному. При отсутствии slot coordinator отдаёт current position как tactical fallback, assignment остаётся null. Вынужденный Traffic yield сохраняет trap как последнюю доступную свободную клетку, без изменения scheduler и priority.
- Assembly area строится как связная пригодная для группы маска; runtime filters отсекают новые trap destinations при навигации/arrival/ETA и подсчёте вместимости, без запрета путей через них. Для старого frozen mask проверка structural compatibility разрешает trap, но capacity консервативна: клетка должна подходить всем участникам. Если A* блокирует враг, сохраняется fallback к пригодной цели для атаки.
- Tactical Trace: MOVE, окончание которого прошло через traffic callback, фиксируется в этот же ход; незавершённый macro закрывается как interrupted (matches=null) при сбросе, окончании хода или замене dispatch. Stale callback другого хода не сравнивается с обновлёнными ресурсами (actual=null). Реально завершённые действия сохраняют matches; диагностика не меняет порядок активаций.
