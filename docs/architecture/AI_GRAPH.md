# Graph S1.6 — стратегический планировщик

S1.7.2: прежний `graph` остаётся S1.6 baseline, независимый `graph17` описан в [AI_GRAPH17](AI_GRAPH17.md), использует [Position Evaluator](AI_POSITION.md). Ниже — только прежний allocator и lifecycle S1.6, которые не изменены.

## TopologyGraph

`AIStrategicGeometry`: Euclidean Distance Transform от стены, local maxima/plateaus, marker-controlled **raw watershed**. На handmade raw оказался лучше merging basins; иерархическое prominence merging сознательно не используется для рабочего Graph, оставшиеся config/старый код не доказательство его использования. Узкие комнаты без выраженного максимума и длинные коридоры могут попасть в один basin — принятое ограничение G1.

`AITopologyGraph.build/fromTilemap`: generated rooms из metadata, handmade raw basins; строит `zones`, `connections`, `areaZone`, `cellZone`, `adjacency`, stats, mode. Каждая connection имеет физический путь, from/to, gateA/gateB, length (геометрическая, не movement cost). Может быть одна связь на пару зон даже при нескольких параллельных проходах. `areaZone` — реальная footprint, `cellZone` — catchment включая коридоры. Контроль/наблюдения в Graph используют areaZone; это сознательно не давало считать комнату захваченной при проходе мимо. Коридорный blocker не создаёт CAPTURE; S1.5.1 разрешает боевой контакт после первоначальной сборки, не меняя topology.

`AITopologyRuntime.get()` кэширует snapshot по map/layer/metadata/width/height/hash коллизий. Новое раскрытие скрытой двери меняет wall collision hash -> пересоздание graph; при изменении graph зависимые назначения должны переоцениваться, не применять старые zone IDs к другой геометрии. Физическая карта сама по себе не даёт разрешения читать невидимых врагов. Проверка visibleZones/isUnitKnown обязательна.

## Общая модель стратегии

Graph S1 не ищет дерево будущих ходов и не заменяет tactical planner. Коридор вне footprint = areaZone 0; не путать TopologyGraph с ZoneGraphSpec генератора. При изменении topology offensive operations отменяются, старые zone assignments и HOLD caches очищаются. При отсутствии topology fallbackGuard. Mid-turn с имеющимся lastDecision выполняет defense/fallback для новых юнитов, не пересчитывает portfolio.

`GraphStrategicPlanner` хранит `goals:Map`, `assignments:Map(unit,key)`, `activeKeys`, `cooldowns`, `turn`, `goalEvents` (последние 20 событий завершения/отмены), `lastDecision`, topology snapshot. `exportState/restoreState` версия 2. Полный runtime context/trace не сводится к save. Нормальный планировщик действует после defense; `midTurn` реагирует на реальное изменение знания, не продвигает стратегические clocks и не должен ломать уже выполненные действия.

### Основные этапы штатного plan

- `defendWizard()` с shared `computeEnemiesInfo/assignTargets`, резервирует текущих перехватчиков. INTERCEPT = ENGAGE с reason=intercept. Frozen operation membership при временном перехвате сохраняется, но сила временно недоступна.
- `advanceOperation` обновляет committed operations до выбора портфеля; завершённые удаляются.
- `visibleZones/observed` по известным единицам и реальным room footprints. Собственные/чужие юниты учитываются отдельно. Fog/hidden knowledge не обходить. Контроль комнаты определяется наличием в её area, а не проходом по catchment.
- `generateCandidates`: ATTACK_WIZARD, CAPTURE_ZONE, HOLD_ZONE. Раздельный shortlist до 4 offensive + 4 HOLD, включая активные; locked goals сохраняются независимо от ранга. Обновить существующие операции, сохранить locked goals. Cooldown исключает недоступные новые цели.
- `unitDistances` и `assessCandidateRoutes`: один forward Dijkstra с parents на доступного юнита, восстановление маршрутов к кандидатам и фиксированная предварительная сложность до trial.
- `allPortfolios` перечисляет портфели с независимыми `maxOffensiveGoals=2`, `maxHoldGoals=2` (по умолчанию всего до 4); UI позволяет менять каждый лимит отдельно. Уже committed операции и CONTESTED HOLD не отменяются при снижении лимита. `evaluatePortfolio` — чистое пробное распределение, без мутации real orders. Сравнить score с предыдущим портфелем и применить replacement hysteresis. Не более одной неполной offensive PREPARING цели на портфель; committed operation roster фиксирован.
- `distributeReserves` после выбора портфеля, до freeze: draft assembly/ETA, усиление offensive, оставшиеся силы -> HOLD либо GUARD. `commit` применяет назначения, фазовые переходы, assembly/ready/assault orders, `fallbackGuard`. Отказ выбранной операции освобождает её участников для уже выбранных HOLD, без повторного portfolio search. После успешной/отменённой операции освобождённые units доступны следующему штатному распределению. Не запускать вторую глобальную оптимизацию специально из-за unsafe route.

Архитектурный принцип: defense, strategy, tactical execution независимы. Удалять только устаревшие назначения конкретной операции, не независимый INTERCEPT. PREPARING может резервировать юнита со старым HOLD, пока не готова наступательная группа.

## Цели и баланс

Обозначения: S — сумма номинальных `AICombatValue.unitValue()` обычных известных защитников целевой комнаты; R — дополнительная сила обычных противников на маршруте; W — известные вражеские wizard в цели и на маршруте (кроме самого target для ATTACK); D — degree (число adjacency); A — площадь комнаты. `unitValue` для summon = mana cost, wizard = 100 как стратегическая ценность убийства, **не defensive strength**. Для каждого дополнительного wizard используется 4; все игроки, кроме своего, считаются врагами по standard rules.

| Цель | Key | GoalValue | RequiredStrength |
|---|---|---|---|
| ATTACK_WIZARD | `wizard:<playerIndex>` | `14+min(8,.20*S)` | `max(10,4+1.25*(S+R))+4*W` |
| CAPTURE_ZONE | `zone:<id>` | `7+min(6,.30*S)+min(2,.35*D)` | `max(4,1.35*(S+R))+4*W` |
| HOLD_ZONE | `zone:<id>` | `3.2+min(2,.4*D)+(nearbyEnemy?1.9:0)+(friends? .35:0)+(home?.25:0)+ForwardValue` | `max(3,min(7,2+A/45)+(nearbyEnemy?1:0),ThreatStrength)` |

### Оценка маршрутов

- До allocator: `pathFromMap` восстанавливает путь из parents `getMultiSourceDistanceMap(...,{onUnit:()=>true,trackParents:true})`. `routeAssessment(...,mean=true)` усредняет сумму сил по физически достижимым маршрутам доступных положительно-сильных участников (не wizard, не INTERCEPT, не frozen другой операции). Пустой достижимый путь входит в знаменатель; недостижимый — нет. Один enemy учитывается один раз на маршрут, target/defenders footprint не дублируются. Доля маршрутов с enemy — мера распространённости текущей угрозы, не прогноз его движения. Для дополнительных wizard на маршруте усредняется число. GoalValue не зависит от route risk. RequiredStrength фиксирован во всех trial portfolios хода.
- После выбора initial area: `remainingAssessment` строит continuation каждого retained member от фактической/предполагаемой arrival cell. Объединение уникальных enemy IDs, без усреднения. Если силы ниже уточнённого R, оставить PREPARING и `routeRefinement` (plain mask/target/member IDs); на следующем ходу revalidate geometry/members/known enemies и переиспользовать уточнённую оценку, не запускать второй allocator. Старые угрозы не замораживаются навсегда. Если refinement невалидна, обычная mean. Safety rejection и физическая недостижимость остаются отдельными abort.
- На READY CHECK: фактически прибывшая пригодная группа, при дефиците — также прогнозируемые участники. Пересчитать union на оставшемся пути, исключить dead/unknown; не удерживать готовую группу только из-за отдельного опасного маршрута отставшего. Перед новым combat leg проверить union через выбранную промежуточную площадку до цели, отклонить её при недостатке силы. Учитывать войска любого hostile player, даже если они сражаются между собой. Соседние/будущие перехватчики вне маршрута не включаются. Это грубая консервативная модель силы, а не модель потерь.

`nearbyEnemy` для HOLD — известные враги соседних зон. Зона площадью >maxHoldArea=160 считается слишком большой для обычного HOLD (arena transit). HOLD без врагов обычно SECURE. Если враг вошёл в физическую зону с реально прибывшим существующим гарнизоном, HOLD остаётся целью с `contested:true`; цель и фактические защитники закреплены до исчезновения угрозы/потери гарнизона (экстренный INTERCEPT имеет приоритет). Если гарнизон ещё не прибыл или уничтожен, CAPTURE может заменить HOLD. Это не полноценная карта владения территорией. Исторический CAPTURE мог сохраняться, если операция committed либо враги ушли, но свои ещё не заняли цель. Новые CAPTURE обычных пустых зон не нужны: HOLD задаёт присутствие в доступной комнате. Успех CAPTURE — нет известных врагов в целевой комнате и свой боевой юнит занял её; не преследовать ушедших за пределы. ATTACK следует за wizard, успех — гибель целевого волшебника. HOLD — бессрочная задача, отдельной assembly фазы нет; SECURE сменяема, CONTESTED закреплена. Защитники продолжают пользоваться существующим `assignFocus`, tactical profiles/slot scoring не изменены.

### S1.6 — защита и передовая ценность HOLD

`holdThreats` включает уникальных известных врагов внутри footprint и достижимых за горизонт подхода HOLD (4 хода, max movement cost 20). Одна ограниченная forward Dijkstra на врага с его traversal/baseMove, затем агрегация по зонам; обычная сила +4 за wizard. Не прогноз намерений. Независимые враги тоже учитываются. Это отдельная стратегическая оценка, существующий tactical `prepareApproach` не меняется.

`ForwardValue=holdForwardValue(3)*max(0,1-d(zone,target)/d(home,target))`, максимум по перспективным offensive кандидатам. Используется обычный физический маршрут от позиции wizard (reference traversal одного собственного существа либо wizard), длины в шагах, только посещённые на нём зоны до первой hostile room; d от anchor зоны до цели уточняется A*. Home не получает бонуса. Это приближённая оценка перспективности, не новый risk model. Новые HOLD назначения проходят проверку известных врагов на пути и промежуточных hostile rooms, не требуют отдельного attack lifecycle.

## Greedy allocator — точная действующая формула

Ценность и readiness разделены, номинальная сила не дисконтируется. Для assignment unit i на goal g:

```
ETA_i = weighted distance to goal / max(1,baseMove_i)  # continuous travelTurns
q_i = (1/(1+ETA_i/tau)) * switchFactor_i
switchFactor = 1 (free/same goal, HOLD -> offensive), .9 (other PREPARING), .8 (other HOLD -> HOLD)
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

Пример: сильный медленный и слабый близкий юнит могут дать разную utility; готовность к операции определяется **суммой номинальных strengths**, не q-weighted score. Важность высокого q до cap автоматически учитывает качество и количество. F выпуклая для offensive (полная готовность выгоднее распределения по множеству неполных целей), linear для HOLD. Utility exact delta и монотонность: добавление достижимого положительного юнита не должно снижать GoalScore, порядок вставки не должен влиять на score. Полная группа не получает дополнительные utility после R; это ограничение основного trial, НЕ максимальная сила итоговой группы. Нет separate Completion Allocation, Completion Bonus, additive travel/switch penalty или readiness floor. Это было отдельно согласовано после старых проблем 98.77% и «невыгодной последней единицы силы».

`unitDistances` uses `getMultiSourceDistanceMap` с `trackParents:true` и `onUnit:()=>true`; travelTurns делит на baseMove (без округления, в отличие от assembly ETA). `evaluatePortfolio` сначала сохраняет fixed members и реально обороняющих CONTESTED (locked переживает временное obstruction), прежние mutable assignments — до минимальной nominal strength (приоритет прибывшим HOLD); eligible unused -> максимальная delta utility по парам -> add; повторить, пока есть underfilled eligible goal. Недостижимый travel / unsafe HOLD route / zero strength / full goal / frozen membership исключают pair, нет произвольного epsilon cutoff. Один greedy проход на портфель, не global optimal solver; предыдущая mutable цель может смениться, если новый портфель выгоднее. `replacementMargin=.65` даёт hysteresis, не отдельную добавку к цели. Проверка PREPARING timeout **после** trial: `turn-lastProgressTurn > preparingTimeout(5)` и сила ещё недостаточна и нет meaningful gain (`minProgress=.1`) -> ABORT, preparingCooldown=2, новая оценка без expired goals. Late recruit может спасти цель перед timeout.

## S1.6 — дополнительное распределение

После выбора основного портфеля `distributeReserves` использует свободных бойцов: unassigned GUARD, surplus сохранённой HOLD сверх минимального целочисленного гарнизона, все освобождённые бойцы вытесненной HOLD. INTERCEPT и frozen rosters не участвуют. Новые обычные юниты mid-turn получают GUARD до следующего нормального planning, как прежде. Приоритеты:

1. Все незакреплённые offensive goals (включая PREPARING). Draft безопасной сборки для минимальной группы до добавления резервов. Если достаточная сила уже в подходящей HOLD, сначала проверить её безопасную маску; непригодная HOLD не обязательна. Draft вычисляет фиксированный deadline по core ETA. Дополнительный участник допускается только при достижимости и безопасности маршрута до маски, ETA до deadline, совместимой маске/вместимости и допустимом continuation. Не продлевать deadline ради extras; проверять, что добавка врагов на новом continuation не делает достаточную группу недостаточной. Direct без сборки принимает только бойцов уже в целевом footprint. При отсутствии валидного draft не отправлять дополнительные силы вслепую.
2. Soft quota дополнительной nominal strength = totalReserve * GoalValue / sumGoalValue. Выбор пар предпочитает незаполненные доли, затем качество (ETA до цели, дисконт по мере заполнения доли), без штрафа за offensive transfer из HOLD. Индивиды неделимы; остаток недостижимой/переполненной цели может уйти в любую допустимую. При неполучении места в атаке — HOLD. Сохраняемый surplus HOLD остаётся на месте, если не понадобился для наступления. Освобождённая HOLD не ждёт GUARD threshold. Для остальных свободных GUARD без незакреплённой offensive: пакетная отправка в HOLD при nominal strength >=10, по GoalValue/ETA, иначе накопление. При невозможности назначить — GUARD даже выше 10. Учитывать capacity, включая физически занятые клетки/частично пересекающиеся assembly masks; грубая оценка вместимости, не tactical slot matching.
3. После freeze обычные резервы не пополняют ASSEMBLING/ASSAULT; существующее однократное initial WAIT — единственное исключение. Если уже выбранная атака отменена, пригодных released units направить в выбранные HOLD без повторного portfolio search. Минимальный гарнизон не высвобождается произвольно; CONTESTED защищён целиком. Никаких изменений Legacy/beam/tactical HOLD.

`RequiredStrength` остаётся порогом, `plannedStrength` фиксирует реально запланированную силу на stage, `assignedStrength`/ready/pending отражают снабжение. `reserveDiagnostics` содержит assignments, rejected, drafts (center/deadline/preferredHold), unassigned, guardStrength. `allocationDiagnostics` относится к основному trial (goal full нормально), reserveDiagnostics показывает последующие решения. State version2, новые поля optional.

## Lifecycle наступательной операции

```text
PREPARING (reserving units, no premature attack)
  -> ASSEMBLING stage 0 (safe initial gathering, MOVE_TO + HOLD)
  -> READY CHECK (existing periodic assessment / decision, not a long separate phase)
     -> optional single WAIT_REINFORCEMENTS -> READY CHECK
     -> ASSEMBLING stage 1..N (combat-capable regrouping) -> READY CHECK
     -> ASSAULT -> COMPLETED or ABORTED
     -> ABORTED if insufficient / no safe assembly / deadline etc.
```

### PREPARING / freeze

`startOperation` только при nominal assigned strength >= предварительного required; точная оценка может оставить PREPARING. До этого бойцы GUARD либо остаются на прежнем фактически занятом территориальном HOLD (reservation не обязательно изменение физического приказа). После перехода состав `initialGroup`/`activeMembers` фиксируется, новые обычные юниты не вливаются автоматически. `isCommitted` phases ASSEMBLING, WAIT_REINFORCEMENTS, ASSAULT; READY CHECK — момент принятия решения. Frozen roster в trial не меняется даже если temporarily reserved by defense или temporarily unreachable. На старых save migrate отсутствующие поля относительно original start, не давать новый бесконечный deadline.

### Assembly area и arrival

В текущем соглашении площадка N+max(2,ceil(N*.5)) cells (N participants). radius 3 по умолчанию (connected BFS 4-neighbor, не просто геометрический квадрат); `groupRadius` увеличивает radius если даже теоретический diamond не вместит roster, preferred HOLD может использовать более широкую связанную маску внутри своей комнаты; должен быть хотя бы один открытый 2×2 участок. Center и **все allowedCells** допустимы, запрещённые клетки не соединяют компоненты. Не целевая комната; достижима каждым оставшимся участником, не один узкий queue corridor. `AIAssemblyPlanner.area/passable/eta/reachable/select`. `cells` обычно ключи y*map.width+x. `required` у area — число клеток, а `requiredStrength` операции — сила, не смешивать.

Геометрическая часть выбора первой площадки (проверки безопасности ниже):
1. Для каждого connection целевой зоны определить gate inside/outside, previousZone. Проверить физический A* к inner entrance и outside от каждого члена. Игнорировать временную unit occupancy, но учитывать terrain/doors/key/web/immune. Rank по сумме A* cost, **не** по одному пути самого дальнего юнита.
2. Для выбранного входа искать площадку в previousZone, centers в пределах maxZoneAssemblyDistance=15 по Чебышёву от outside, ближайшие первыми.
3. Если нет площадки — взять самый длинный по числу cells индивидуальный путь к outside, развернуть (начиная от gate), искать первую допустимую площадку. Это опорный путь для поиска center, не общий маршрут армии. `referenceUnitId` идентифицирует опорный путь; exported route относится к surviving member. Не считать диагностическую линию фактическим маршрутом каждого бойца.
4. Для каждой кандидатной маски проверить индивидуальные пути до неё и боевое continuation до entrance/цели. Если недостаточно safe strength, продолжить поиск в рамках того же подхода назад. S1.6 при неудаче проверяет остальные уже рассчитанные entries. Direct READY CHECK допустим только при чисто геометрическом отказе без safety rejection (либо специальный one-zone / уже в целевой комнате); это не обход safety. Начальный сегмент выхода из целевой комнаты допустим для уже находящегося в ней бойца, но не через занятую врагом клетку до сборки.

После выбора: `assemblyOrder` -> MOVE_TO center с radius/allowedCells/assemblyKey/graphGoalKey; `completeMoveToOrder`/`onAssemblyArrival` сразу после реального шага превращает в HOLD `areaMode:'assembly'` **с той же маской**. Не считать юнита пришедшим только по proximity center без маски. Cache/order equivalence включает geometry version (`selectedTurn` и т.п.), чтобы пересчитанная маска с прежним center вступила в силу. Assembly focus disabled, иначе прибытие может привести к преждевременному преследованию врага.

### READY CHECK и deadlines

`assemblyReport`: ReadyStrength — living, actually inside mask, not reserved INTERCEPT. PendingMembers — прочие living roster с ETA/strength/reason (detached, unreachable, en route). ETA = ceil(weighted distance to ANY usable mask cell/baseMove), reverse multi-source Dijkstra (temporary occupancy ignored). PendingStrength для конкретного deadline = только те, чьё ETA укладывается; PotentialStrength=Ready+Pending. Недостижимые/детаченные не учитываются. ETA оценка, не обещание прибытия: Traffic, враги, obstacles могут задержать. `RequiredAtReady` пересчитывается по актуальным известным защитникам и remaining route на нормальном стратегическом ходу во время assembly/WAIT; может уменьшаться/увеличиваться. Initial RequiredStrength сохраняется отдельно. Реально пришедшая группа, не только forecast, необходима для начала ASSAULT.

Default timing:

```
assemblyStartTurn = t0
hardDeadline = t0+15
initialDeadline = t0+min(15,max(8,maxFiniteInitialETA+2))
optionalLagWaitTurns = 2  # legacy saved roster without plannedStrength
maxWaitReinforcementTurns = 5
strengthThreshold = 1
smallDeficitThreshold = .80
reinforcementEtaSlack = 2
```

- Если ready sufficient: новые операции с plannedStrength ожидают всех ещё достижимых по ETA участников до фиксированного stage deadline; если таких нет или deadline достигнут — перейти к следующей площадке/ASSAULT. Для старого сохранения без plannedStrength сохранён прежний короткий optional wait до 2 ходов. В конечный assault roster включаются только прибывшие доступные. Остальные освобождаются.
- Если pending original group can cover deficit within deadline: продолжить assembly. Если нужные original members могут прийти немного после soft deadline, одна конкретная extension в пределах hardDeadline, не rolling reset.
- Только на первой сборке, если сил всё ещё недостаточно: один WAIT до 5 ходов, абсолютный верхний bound hardDeadline+5. Можно использовать WAIT для ещё идущих original members, если они покрывают весь deficit даже при готовности <80%. Если они не покрывают, smallDeficit test по ready+reachable original force; выбрать одну конкретную волну external reserves для оставшегося deficit, sorted ETA/strength, capacity/available/trial/frozen assignments. Нельзя вытеснять units из committed других операций, wizard/INTERCEPT. Проверять безопасный маршрут до первой площадки и допустимое continuation. WAIT может завершиться раньше при достаточной фактической силе. Не давать вторую волну/повторный WAIT.
- Если нет достаточного потенциала или deadline истёк без ready force, abort и release. Перенос площадки при изменении известного wizard/unsafe mask не сбрасывает absolute horizon и WAIT-used.

### Повторная сборка (Staged Assault)

`departAssembly`/`nextAssembly`: после успешного READY CHECK выбрать обычный reference route (самый длинный путь по числу клеток от центра текущей маски среди прибывших). Если remaining distance <= `regroupDistance=15`, сразу ASSAULT. Иначе идти по этому пути от отметки 15, проверять что оставшийся путь сокращается минимум на 15, маска безопасна/вместительна, всем доступна и continuation допустимо. Первая подходящая маска, не самая дальняя; если подходящей нет — ASSAULT. Учитывается union врагов маршрутов через предложенную маску. Длина — число физических шагов обычного weighted shortest path, не Chebyshev и не movement cost.

`assemblyStage` (0 — initial, далее 1..N), `assemblyOrigin`, `assemblyVisited`, `remainingDistance` (на последнем departure), `maxRegroups=floor(initial remaining distance/15)` сохраняются в state v2. Новая стадия имеет собственные absolute soft/hard deadlines и ожидание запланированного состава; relocation внутри стадии сохраняет её deadlines, не добавляет этап. Избегать повторных centers, relocation повторно ищет от origin предыдущего этапа, при невозможности abort. Лимит фиксируется один раз после первой сборки; moving wizard не увеличивает его. С первой отправки `freezeArrived` оставляет только фактически пришедших доступных юнитов; далее состав может только уменьшаться, `reinforcementWaitUsed=true`, без свежих waves. После потерь снова READY CHECK: если силы не хватает и нет достаточного доступного потенциала в срок — abort.

Переход между площадками использует существующие MOVE_TO/HOLD с той же маской; отдельного tactical planner или phase string REGROUPING нет (`assemblyDecision` = REGROUPING). Передняя часть группы может вступить в бой раньше остальных; это периодическое восстановление концентрации, не синхронизация скорости/формация.

### ASSAULT / завершение

`beginAssault` фиксирует actually arrived available `activeMembers`, initial assault strength/turn. ATTACK -> ENGAGE на целевого wizard; CAPTURE -> nearest known enemy в целевом footprint, если нет — занять область; `success()` проверяет actual conditions. Никакого arbitrary timeout ASSAULT, и никакого автоматического пополнения после начала. Потери не возвращают в PREPARING. Важный критерий abort — критические потери (`abortLossThreshold=.35`) против более сильной оставшейся обороны; также elimination/unreachable/invalid objective по текущим условиям. В `advanceOperation` abort при remaining active strength < .35 × initial assault strength (fallback requiredStrength) и actualEnemyStrength > remaining active strength. `endOperation/finishGoal` записывает reason/status и освобождает roster, cooldown. Если отдельный боец временно INTERCEPT — не затирать его независимый защитный приказ. SECURE HOLD mutable; CONTESTED защищён, пока фактический гарнизон ведёт оборону.

## Действующая политика безопасности S1.5.1 / S1.6

- Все известные вражеские wizard (и допустимые last-known positions в текущей операции): Chebyshev >=12 от каждой assembly cell. Обычные известные враги: >=5 физических шагов, BFS по wall layer. На generated maps вся hostile/contested physical room исключена из маски; на watershed — локальная proximity вместо запрета целого basin. `areaZone` не расширяем на коридоры.
- `unsafeRoute(path,safety,allowTarget,combat)`: физическая недостижимость и промежуточные hostile rooms (generated) остаются запретом; целевая комната разрешена в continuation, нельзя выйти из неё дальше по маршруту; исключение — начальный префикс выхода уже находящегося внутри бойца при сборке, с обычными проверками контакта. До initial assembly и для reserve wave: `combat=false`, враг на пути запрещён; watershed также сохраняет прежний non-target local routeNear. После initial gathering: `combat=true`, разрешён боевой контакт на пути, в том числе в коридорах; на watershed местный routeNear не запрещает боевое продвижение после сборки. Standoff самой площадки неизменен. Не вводим safety-biased A*/detours.
- В initial `select` ранняя проверка подхода больше не отбрасывает unit только из-за corridor enemy: проверяет reachability/intermediate hostile room. Затем для каждой маски `areaRouteIssue` проверяет безопасный путь до неё и боевое continuation до entrance/цели. Исключить unsafe participants, если remaining nominal strength >= R; при недостатке продолжить существующий поиск ближе к исходной армии. S1.6 перебирает остальные существующие approaches при отказе; safety failure не разрешает unsafe direct fallback. Если нет подходящей площадки — abort с cooldown3; geometry-only fallback сохраняет строгую direct route safety. Не выполнять второй allocator. `assemblySelection`/`excluded`/`safeStrength`/`memberIds` сохраняют причины (в том числе отклонённые candidate areas).
- Повторная площадка и relocation используют ту же safe mask/capacity/2×2; combat leg разрешает встречу с hostile в corridor, но не промежуточную hostile room. Обычный shortest path может быть несовершенным; выбранная оценка не обещает соблюдение того же пути risk-aware navigator в runtime. Не меняем traversal, tactical weights, Traffic, Legacy или тактический ordinary HOLD. Tactical navigator при блокировке может использовать конечную MOVE_TO goal; AITurnPlanner учитывает живых врагов и не пропускает реальные MOVE через них.
- `unsafeAssemblyCooldownTurns:3`; regular abort6, preparing2. F9/JSON/trace показывают mean/refined `routeEstimate`, `routeAtReady` (ordinary, wizards, enemyIds, routeCount, issues), stage и remainingDistance. Save version2 остаётся: старые операции без stage считаются initial, поля optional. История событий содержит причины и последнюю оценку маршрута. Ограничения проверены Node fixtures; полноразмерная игра Phaser и статистика турниров ещё нужны.

Полный список актуальных параметров — `AI_GRAPH_S1_CONFIG` в `Html/aicontrol/aiconfig.js` (не дублируем весь config). История решений: [AI_GRAPH](../decisions/AI_GRAPH.md); открытые проблемы: [BACKLOG](../planning/BACKLOG.md).
