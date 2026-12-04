# Graph S1.4 — стратегический планировщик

## TopologyGraph

`AIStrategicGeometry`: Euclidean Distance Transform от стены, local maxima/plateaus, marker-controlled **raw watershed**. На handmade raw оказался лучше merging basins; иерархическое prominence merging сознательно не используется для рабочего Graph, оставшиеся config/старый код не доказательство его использования. Узкие комнаты без выраженного максимума и длинные коридоры могут попасть в один basin — принятое ограничение G1.

`AITopologyGraph.build/fromTilemap`: generated rooms из metadata, handmade raw basins; строит `zones`, `connections`, `areaZone`, `cellZone`, `adjacency`, stats, mode. Каждая connection имеет физический путь, from/to, gateA/gateB, length (геометрическая, не movement cost). Может быть одна связь на пару зон даже при нескольких параллельных проходах. `areaZone` — реальная footprint, `cellZone` — catchment включая коридоры. Контроль/наблюдения в Graph используют areaZone; это сознательно не давало считать комнату захваченной при проходе мимо. Сейчас выявило edge case обычного врага в коридоре (см. [BACKLOG](../planning/BACKLOG.md)).

`AITopologyRuntime.get()` кэширует snapshot по map/layer/metadata/width/height/hash коллизий. Новое раскрытие скрытой двери меняет wall collision hash -> пересоздание graph; при изменении graph зависимые назначения должны переоцениваться, не применять старые zone IDs к другой геометрии. Физическая карта сама по себе не даёт разрешения читать невидимых врагов. Проверка visibleZones/isUnitKnown обязательна.

## Общая модель стратегии

Graph S1 не ищет дерево будущих ходов и не заменяет tactical planner. Коридор вне footprint = areaZone 0; не путать TopologyGraph с ZoneGraphSpec генератора. При изменении topology offensive operations отменяются, старые zone assignments и HOLD caches очищаются. При отсутствии topology fallbackGuard. Mid-turn с имеющимся lastDecision выполняет defense/fallback для новых юнитов, не пересчитывает portfolio.

`GraphStrategicPlanner` хранит `goals:Map`, `assignments:Map(unit,key)`, `activeKeys`, `cooldowns`, `turn`, `goalEvents` (последние 20 событий завершения/отмены), `lastDecision`, topology snapshot. `exportState/restoreState` версия 2. Полный runtime context/trace не сводится к save. Нормальный планировщик действует после defense; `midTurn` реагирует на реальное изменение знания, не продвигает стратегические clocks и не должен ломать уже выполненные действия.

### Основные этапы штатного plan

- `defendWizard()` с shared `computeEnemiesInfo/assignTargets`, резервирует текущих перехватчиков. INTERCEPT = ENGAGE с reason=intercept. Frozen operation membership при временном перехвате сохраняется, но сила временно недоступна.
- `advanceOperation` обновляет committed operations до выбора портфеля; завершённые удаляются.
- `visibleZones/observed` по известным единицам и реальным room footprints. Собственные/чужие юниты учитываются отдельно. Fog/hidden knowledge не обходить. Контроль комнаты определяется наличием в её area, а не проходом по catchment.
- `generateCandidates`: ATTACK_WIZARD, CAPTURE_ZONE, HOLD_ZONE. Top maxCandidates (8) + уже активные/committed. Обновить существующие операции, сохранить locked goals. Cooldown исключает недоступные новые цели.
- `allPortfolios` перечисляет подмножества goals до maxActiveGoals (default 2, UI 1/2/3). `evaluatePortfolio` — чистое пробное распределение, без мутации real orders. Сравнить score с предыдущим портфелем и применить replacement hysteresis. Не более одной неполной offensive PREPARING цели на портфель; committed operation roster фиксирован.
- `commit` применяет назначения, фазовые переходы, assembly/ready/assault orders, `fallbackGuard`. После успешной/отменённой операции освобождённые units доступны следующему штатному распределению. Не запускать вторую глобальную оптимизацию специально из-за unsafe route.

Архитектурный принцип: defense, strategy, tactical execution независимы. Удалять только устаревшие назначения конкретной операции, не независимый INTERCEPT. PREPARING может резервировать юнита со старым HOLD, пока не готова наступательная группа.

## Цели и баланс

Обозначения: S — сумма номинальных `AICombatValue.unitValue()` обычных известных защитников целевой комнаты; W — число известных вражеских волшебников; D — degree (число adjacency); A — площадь комнаты. `unitValue` для summon = mana cost, wizard = 100 как стратегическая ценность убийства. Не подставлять 100 как защитную силу. При изменении state/нескольких wizard в одной комнате сверить ATTACK filtering по фактическому коду; простые формулы рассчитаны на типичный один wizard в целевой комнате.

| Цель | Key | GoalValue | RequiredStrength |
|---|---|---|---|
| ATTACK_WIZARD | `wizard:<playerIndex>` | `14+min(8,.20*S)` | `max(10,4+1.25*S)` |
| CAPTURE_ZONE | `zone:<id>` | `7+min(6,.30*S)+min(2,.35*D)` | S1.4: `max(4,1.35*S)+4*W` |
| HOLD_ZONE | `zone:<id>` | `3.2+min(2,.4*D)+(nearbyEnemy?1.9:0)+(friends? .35:0)+(home?.25:0)` | `max(3,min(7,2+A/45)+(nearbyEnemy?1:0))` |

`nearbyEnemy` для HOLD — известные враги соседних зон. Зона площадью >maxHoldArea=160 считается слишком большой для обычного HOLD (arena transit). HOLD обычно без известных врагов/вражеского wizard; CAPTURE заменяет HOLD для той же zone key. Это не полноценная карта владения территорией. Исторический CAPTURE мог сохраняться, если операция committed либо враги ушли, но свои ещё не заняли цель. Новые CAPTURE обычных пустых зон не нужны: HOLD задаёт присутствие в доступной комнате. Успех CAPTURE — нет известных врагов в целевой комнате и свой боевой юнит занял её; не преследовать ушедших за пределы. ATTACK следует за wizard, успех — гибель целевого волшебника. HOLD — сменяемая бессрочная задача, отдельной assembly фазы нет.

## Greedy allocator — точная действующая формула

Ценность и readiness разделены, номинальная сила не дисконтируется. Для assignment unit i на goal g:

```
ETA_i = weighted distance to goal / max(1,baseMove_i)  # continuous travelTurns
q_i = (1/(1+ETA_i/tau)) * switchFactor_i
switchFactor = 1 (free/same goal), .9 (other PREPARING), .8 (other HOLD)
tau = 8
F(r) = r                     # HOLD
F(r) = (1-beta)*r+beta*r*r    # ATTACK/CAPTURE, beta=.5
```

Сортировать assignments по q убыванию, cumulative raw strength S_i, r_i=min(1,S_i/RequiredStrength), r_0=0:

```
GoalScore(g,group)=GoalValue(g)*sum(q_i*(F(r_i)-F(r_(i-1))))
Utility(unit,goal)=GoalScore(group+unit)-GoalScore(group)
PlanScore=sum(GoalScore for selected goals)
```

Пример: сильный медленный и слабый близкий юнит могут дать разную utility; готовность к операции определяется **суммой номинальных strengths**, не q-weighted score. Важность высокого q до cap автоматически учитывает качество и количество. F выпуклая для offensive (полная готовность выгоднее распределения по множеству неполных целей), linear для HOLD. Utility exact delta и монотонность: добавление достижимого положительного юнита не должно снижать GoalScore, порядок вставки не должен влиять на score. Полная группа не получает бесконечные добавки после R. Нет separate Completion Allocation, Completion Bonus, additive travel/switch penalty или readiness floor. Это было отдельно согласовано после старых проблем 98.77% и «невыгодной последней единицы силы».

`unitDistances` uses `getDistanceMap(...onUnit=>true)`, travelTurns делит на baseMove (без округления, в отличие от assembly ETA). `evaluatePortfolio` сначала сохраняет fixed/retained members при условиях достижимости (locked переживает временное obstruction); eligible unused -> максимальная delta utility по парам -> add; повторить, пока есть underfilled eligible goal. Недостижимый travel / zero strength / full goal / frozen membership исключают pair, нет произвольного epsilon cutoff. Один greedy проход на портфель, не global optimal solver; предыдущая mutable цель может смениться, если новый портфель выгоднее. `replacementMargin=.65` даёт hysteresis, не отдельную добавку к цели. Проверка PREPARING timeout **после** trial: `turn-lastProgressTurn > preparingTimeout(5)` и сила ещё недостаточна и нет meaningful gain (`minProgress=.1`) -> ABORT, preparingCooldown=2, новая оценка без expired goals. Late recruit может спасти цель перед timeout.

## Lifecycle наступательной операции

```text
PREPARING (reserving units, no premature attack)
  -> ASSEMBLING (frozen initial roster, fixed area, MOVE_TO + HOLD)
  -> READY CHECK (existing periodic assessment / decision, not a long separate phase)
     -> optional single WAIT_REINFORCEMENTS -> READY CHECK
     -> ASSAULT -> COMPLETED or ABORTED
     -> ABORTED if insufficient / no safe assembly / deadline etc.
```

### PREPARING / freeze

`startOperation` только при nominal assigned strength >= required. До этого бойцы GUARD либо остаются на прежнем HOLD (reservation не обязательно изменение физического приказа). После перехода состав `initialGroup`/`activeMembers` фиксируется, новые обычные юниты не вливаются автоматически. `isCommitted` phases ASSEMBLING, WAIT_REINFORCEMENTS, ASSAULT; READY CHECK — момент принятия решения. Frozen roster в trial не меняется даже если temporarily reserved by defense или temporarily unreachable. На старых save migrate отсутствующие поля относительно original start, не давать новый бесконечный deadline.

### Assembly area и arrival

В текущем соглашении площадка N+max(2,ceil(N*.5)) cells (N participants). radius 3 (connected BFS 4-neighbor, не просто геометрический квадрат), должен быть хотя бы один открытый 2×2 участок. Center и **все allowedCells** допустимы, запрещённые клетки не соединяют компоненты. Не целевая комната; достижима каждым оставшимся участником, не один узкий queue corridor. `AIAssemblyPlanner.area/passable/eta/reachable/select`. `cells` обычно ключи y*map.width+x. `required` у area — число клеток, а `requiredStrength` операции — сила, не смешивать.

Геометрическая часть выбора площадки (дополнительные проверки безопасности S1.4 ниже):
1. Для каждого connection целевой зоны определить gate inside/outside, previousZone. Проверить физический A* к inner entrance и outside от каждого члена. Игнорировать временную unit occupancy, но учитывать terrain/doors/key/web/immune. Rank по сумме A* cost, **не** по одному пути самого дальнего юнита.
2. Для выбранного входа искать площадку в previousZone, centers в пределах maxZoneAssemblyDistance=15 по Чебышёву от outside, ближайшие первыми.
3. Если нет площадки — взять самый длинный по числу cells индивидуальный путь к outside, развернуть (начиная от gate), искать первую допустимую площадку. Это опорный путь для поиска center, не общий маршрут армии. `referenceUnitId` идентифицирует опорный путь; exported route относится к surviving member. Не считать диагностическую линию фактическим маршрутом каждого бойца.
4. Переход к другому entry и direct READY CHECK допустимы только при чисто геометрическом отказе, а не для обхода safety.

После выбора: `assemblyOrder` -> MOVE_TO center с radius/allowedCells/assemblyKey/graphGoalKey; `completeMoveToOrder`/`onAssemblyArrival` сразу после реального шага превращает в HOLD `areaMode:'assembly'` **с той же маской**. Не считать юнита пришедшим только по proximity center без маски. Cache/order equivalence включает geometry version (`selectedTurn` и т.п.), чтобы пересчитанная маска с прежним center вступила в силу. Assembly focus disabled, иначе прибытие может привести к преждевременному преследованию врага.

### READY CHECK и deadlines

`assemblyReport`: ReadyStrength — living, actually inside mask, not reserved INTERCEPT. PendingMembers — прочие living roster с ETA/strength/reason (detached, unreachable, en route). ETA = ceil(weighted distance to ANY usable mask cell/baseMove), reverse multi-source Dijkstra (temporary occupancy ignored). PendingStrength для конкретного deadline = только те, чьё ETA укладывается; PotentialStrength=Ready+Pending. Недостижимые/детаченные не учитываются. ETA оценка, не обещание прибытия: Traffic, враги, obstacles могут задержать. `RequiredAtReady` пересчитывается по актуальным известным защитникам на нормальном стратегическом ходу во время assembly/WAIT; может уменьшаться/увеличиваться. Initial RequiredStrength сохраняется отдельно. Реально пришедшая группа, не только forecast, необходима для начала ASSAULT.

Default timing:

```
assemblyStartTurn = t0
hardDeadline = t0+15
initialDeadline = t0+min(15,max(8,maxFiniteInitialETA+2))
optionalLagWaitTurns = 2
maxWaitReinforcementTurns = 5
strengthThreshold = 1
smallDeficitThreshold = .80
reinforcementEtaSlack = 2
```

- Если ready sufficient: начать ASSAULT сейчас; можно один короткий фиксированный optional wait до 2 ходов для близкого laggard в пределах deadline, без обновления этого окна каждый ход. В конечный assault roster включаются только прибывшие доступные. Остальные освобождаются.
- Если pending original group can cover deficit within deadline: продолжить assembly. Если нужные original members могут прийти немного после soft deadline, одна конкретная extension в пределах hardDeadline, не rolling reset.
- Если сил всё ещё недостаточно: один WAIT до 5 ходов, абсолютный верхний bound hardDeadline+5. Можно использовать WAIT для ещё идущих original members, если они покрывают весь deficit даже при готовности <80%. Если они не покрывают, smallDeficit test по ready+reachable original force; выбрать одну конкретную волну external reserves для оставшегося deficit, sorted ETA/strength, capacity/available/trial/frozen assignments. Нельзя вытеснять units из committed других операций, wizard/INTERCEPT. Проверять безопасный маршрут (S1.4). WAIT может завершиться раньше при достаточной фактической силе. Не давать вторую волну/повторный WAIT.
- Если нет достаточного потенциала или deadline истёк без ready force, abort и release. Перенос площадки при изменении известного wizard/unsafe mask не сбрасывает absolute horizon и WAIT-used.

### ASSAULT / завершение

`beginAssault` фиксирует actually arrived available `activeMembers`, initial assault strength/turn. ATTACK -> ENGAGE на целевого wizard; CAPTURE -> nearest known enemy в целевом footprint, если нет — занять область; `success()` проверяет actual conditions. Никакого arbitrary timeout ASSAULT, и никакого автоматического пополнения после начала. Потери не возвращают в PREPARING. Важный критерий abort — критические потери (`abortLossThreshold=.35`) против более сильной оставшейся обороны; также elimination/unreachable/invalid objective по текущим условиям. В `advanceOperation` abort при remaining active strength < .35 × initial assault strength (fallback requiredStrength) и actualEnemyStrength > remaining active strength. `endOperation/finishGoal` записывает reason/status и освобождает roster, cooldown. Если отдельный боец временно INTERCEPT — не затирать его независимый защитный приказ. HOLD goals mutable; не замораживать как attack.

## Действующая политика безопасности S1.4

- **Все** известные вражеские wizard: Chebyshev min 12 от каждой assembly cell. Ранее известные позиции могут сохраняться при временной потере видимости в существующей операции; не брать фактические новые invisible coordinates.
- Generated: hostile room если любой известный enemy unit/wizard на её физическом `areaZone` footprint, включая contested rooms. Исключить все её клетки из assembly mask и стратегического промежуточного подхода. Не считать коридор `cellZone` вражеской комнатой. Objective room допустима только на финальном attack segment, не transit при сборе.
- Все карты: min 5 физических проходимых шагов от известных обычных врагов для assembly (bounded 8-neighbor unweighted BFS по wall layer, potential door passage считается floor; это грубая локальная proximity, не unit-specific ETA). Handcrafted/watershed: вместо запрета всей большой зоны используется локальная проверка; на route применяется локальный радиус от non-target enemies, в том числе non-target wizard. Выбор пяти шагов предварительный, не откалиброван.
- Выбирать обычные shortest routes без нового safety-biased A*/detour search. Сохранить ranking по sum costs всех назначенных и прежнюю проверку physical reachability подхода. **Проверять все индивидуальные маршруты**, а не только самый длинный. Два пути могут отличаться; проверка longest alone неверна. S1.4 также запрещает клетки, занятые известным врагом вне target room (`enemy on route`), что вызвало последний тупик — см. [EXPERIMENTS](../development/EXPERIMENTS.md).
- Если маршрут отдельного бойца небезопасен, **исключить его из roster, не отменять цель автоматически**. S_safe >= R_required — естественный критерий важности, без коэффициента допуска. Если 21 сила, unsafe 3, safe18/required16 — продолжить. Если safe недостаточна — ABORT, cooldown3, без повторного allocator/подбора другой группы/обхода. Safety failure не должна запускать следующий подход только ради обхода. Учитывать исключения в reference path, area capacity, assignments, readiness, diagnostic, clear stale assembly HOLD/MOVE_TO; не трогать INTERCEPT.
- Оставшийся longest route для fallback; соседняя зона прежде route. Все cells проверяются до связности/capacity/2×2. Выбрать первую подходящую, без scoring all areas. После выбора проверить обычный маршрут каждого до ближайшей usable cell маски (nearestSource reverse Dijkstra + A*) и continuation до выбранного entrance; повторно исключить unsafe, recheck remaining strength/capacity. Не запускать ещё один глобальный search. Подкрепления тоже обязаны пройти check; ранее исключённый unsafe member не возвращается в WAIT той же операции.
- `unsafeAssemblyCooldownTurns:3`, eligibility t+3. Regular `abortCooldownTurns:6`, preparingCooldown2. Если no safe area/insufficient safe force -> ABORT, **никакого** direct READY CHECK, который обошёл бы safety. Чисто геометрическое отсутствие 2×2/вместимости при безопасном подходе может сохранить прежний fallback, а при однозонной карте/уже внутри objective — специальный direct attack. Физически unreachable обычно regular cooldown. В `select()` safetyBlocked или отсутствие safe cell завершает выбор отказом; только geometry-only failure допускает следующий approach.
- Штатный assembly safety recheck: unsafe mask при изменении известных угроз/target relocation может перенестись или отмениться, deadlines/one WAIT сохраняются. Intact roster, ставший understrength из-за роста defenses, всё ещё проходит штатный ready/WAIT; при **удалении** unsafe members требуется достаточная оставшаяся сила. Нет event-driven global replan на каждое перемещение врага.
- Tactical MOVE_TO по-прежнему самостоятельно строит risk-aware route. Стратегическая safety check не гарантирует безопасность фактического маршрута, это сознательная простая модель. Нет continuous forbidden zone mask для runtime, no change to Traffic/normal HOLD/Legacy/tactical weights.

Ключевые функции S1.4: `captureRequired`, `enemyAssessment`, `restrictAssemblyMembers`, `rejectAssembly`, `releaseAssemblyOrder`; `AIAssemblyPlanner.safety/nearEnemies/unsafeCell/unsafeRoute/pathToArea/areaRouteIssue`; сохранение state version2, optional fields. `assemblySelection` включает wizards/minWizardDistance/minEnemyDistance/hostileZones/approaches/candidates/excluded/referenceUnitId/safeStrength/requiredStrength/memberIds/result. `excluded` entries {memberId,strength,stage,reason,unitId,zoneId,cell,...}. `assemblyReserveRejected` для подкреплений, `allocationScore` pre-safety vs `score` committed. История goalEvents сохраняет selection reason. Old unsafe assembly recheck на ближайшем normal strategic turn, не мгновенная migration всех safe masks.

Полный список актуальных параметров — `AI_GRAPH_S1_CONFIG` в `Html/aicontrol/aiconfig.js` (не дублируем весь config). История решений: [AI_GRAPH](../decisions/AI_GRAPH.md); открытые проблемы: [BACKLOG](../planning/BACKLOG.md).
