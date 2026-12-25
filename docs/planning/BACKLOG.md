# Backlog — обязательные задачи

Статус алгоритма и реализации отдельно. ID стабильны; закрывать задачу с кратким результатом и ссылкой на решение/тест; идеи без обязательства в IDEAS.

## AI-041 — S1.5.1 Strategic Mobility (реализовано; два ручных теста выявили новые проблемы, см. AI-048)
D009/D010: strict safe initial assembly + combat continuation, staged regrouping 15, fixed roster/deadlines/stage cap, mean route danger перед allocator и exact union после выбора/READY CHECK, все hostile players, +4 extra wizard. `ai_staged_assault.test.js` + прежние 7 suites проверяют ключевые сценарии, включая реальный выбор тактической атаки на blocker в fixture. Игровые trace подтвердили, что остаются hostile-room abort и неиспользуемый резерв; см. AI-048. Не обещать отсутствие всех safety abort. См. [EXP-005](../development/EXPERIMENTS.md).

## AI-042 — Defensive Slots (P1, реализовано TC2; игровой тест открыт)
CORE-D006/011, EXP-025: `slotAllowed` отдельно от traversal, индивидуальная immunity, revalidate cached assignments, null при отсутствии пригодного слота, GUARD/HOLD/assembly и passive reposition. Проверки в `ai_tactical_correctness.test.js`, игровой тест открыт. Traffic двухуровневый выбор и корректность результатов MOVE trace входят в TC2; choke tactics, group scheduling, summon reservation и performance не входят.

## AI-043 — Summon Slots Reservation (P2, открыта; потенциальная проблема)
GUARD может занять все legal adjacent summon cells. Предложение CORE-D007: резерв до2 пригодных клеток с низкой defensive value, emergency override, свободный transit. Выбор legal terrain отдельно от occupancy, evacuation/reassignment при занятости, без гарантии если нет места отойти. Не путать локальный резерв summon cells с S1.6 пакетным threshold GUARD; threshold не гарантирует свободные клетки. Сначала проверить mana/AP/spells/upkeep/canSummonAt. Критерии: full ring, один legal neighbor, wizard move, newly spawned guard, emergency, low mana, без endless retry. Traffic summon yield/retry только при необходимости позже.

## AI-044 — T1 Game Control (реализовано; ручная проверка открыта)
Два независимых селектора control/planner до первого хода, F10 (кнопка только pending/paused), safe boundary включая world phase, cancel/resume, камера и diagnostics, watchdog и tokenized endTurn. `game_run_control.test.js`; см. ROADMAP, INF-D003.

## AI-045 — T2 Tournament (реализована базовая инфраструктура; браузерная проверка открыта)
Developer-only F2, all-computer setup, GameScene/UIScene restart, round limit/stop/error, paired starting snapshot + swap planners and validation, progress and CSV/JSON. Fast mode disables action animations and scene rendering, ordinary save untouched; T2.5 opt-in equal decks, no fixed summon order (AI-057). Node fixture EXP-018, пользователь подтвердил запуск T2. T2.1 (INF-D006, EXP-019): victoryCondition=last_surviving_wizard, проверка после хода/world phase; no live wizard → draw. AI-047 не блокирует дуэльный wizard-victory benchmark. T2.2/T2.3 реализованы: optional Player Settings, telemetry графики + агрегаты, opt-in latest history; проверить браузер и скорость. T2.3.1/T2.3.2: disk trace archive + final summary/dynamics реализованы, ручная проверка открыта. T2.4 isolation реализован (INF-D009): single session gate, developer UI/modules, runtime guards независимы; физическое исключение scripts не требуется. Проверить folder picker и toggles в Chrome. План в ROADMAP.

## AI-046 — Экспериментальная настройка (отложено до AI-045)
Baseline Graph vs Legacy, затем контролируемые сравнения config. Не менять одновременно всё и не оптимизировать против конкретного AI. Возможные гипотезы в IDEAS; результаты в EXPERIMENTS.

## AI-047 — S1.5.2 Wizardless / Cleanup (P0, согласовано; не реализовано)
После гибели своего wizard Graph продолжает обычное portfolio/HOLD; Legacy может сохранить HOLD, а при гибели последнего enemy wizard не имеет offensive target, GUARD crowding -> партия может не завершаться. Общая стратегическая policy для standard rules (не independent AI и не custom victory): NORMAL — прежний planner; WIZARDLESS — отменить операции и stale defensive orders, прямой ENGAGE ближайшего достижимого известного enemy wizard (если нет живых — обычных врагов); CLEANUP — существующая defense/INTERCEPT, свободные бойцы ENGAGE(reason:cleanup) ближайшего достижимого известного врага, без minStrength/assembly. Не обходить Fog; поиск неизвестного противника отдельно. Проверить обе стратегии, смерть обоих wizard, 3+ players, blocker/traffic, save и завершение партии. Не включено в S1.5.1. T2.1 меняет только критерий завершения турнира; не исправляет WIZARDLESS/CLEANUP и не отменяет AI-047 для обычной игры и multiplayer.


## AI-048 — S1.6 Forward Reserves / Contested HOLD (P0, реализовано; игровой тест открыт)
D011/D012, EXP-006/007: минимальные назначения pure allocator, доп. резерв до freeze, 2+2 limits, GUARD strength10, preference HOLD assembly/ETA deadline, CONTESTED locked, threat/forward value, alternative approaches. Новый `ai_forward_reserves.test.js`, 8 прежних suites (обновлены намеренно изменившиеся ожидания), trace-derived Node check. Проверить реальную стратегическую мобильность и качество групп, guard/hold/attack распределение и safety rejections.

## AI-049 — Graph S2 Moving Frontier (запланировано; концепция согласована)
D013: отдельная локальная expansion policy, память контроля, гарнизоны фронта/пустой тыл, захват соседней зоны при достаточной силе и сохранении необходимых защитников, deficit/ETA/incoming reinforcement, contested/recapture. Коэффициенты и детали safe transfer согласовать отдельно. После T1/T2, сравнить с S1/Legacy.

## AI-050 — Тактика HOLD (после Tactical Correctness / T2)
Проверить prepareApproach/directionBonus/slot scores, не реагирующий Spider при Imp в двери (EXP-006), WEB control и profile cautious. Не менять тактику до устойчивой стратегии и диагностики компонентов оценки. Не входит в S1.6.


## AI-051 — S1.7.1 Strategic Position Evaluator (реализовано)
D014, [AI_POSITION](../architecture/AI_POSITION.md): независимый evaluator, physical portal graph, fixed normalization, current/transition/future snapshots; F9 read-only, S1.6 не меняется. EXP-009, `ai_strategic_position.test.js` и расширенный monitor test.

## AI-052 — S1.7.2 Position & Group-based Strategy (P0, реализовано; игровой тест открыт)
D015: отдельный planner рядом с S1.6/Legacy, portfolio + целые Task Forces; transition/future position, feasibility, risk/ETA, combat bonuses; CAPTURE закрепление/зарезервированный HOLD slot, CLEANUP освобождение, оценка совместных release/occupation. Сохранить contested/intercept, 2+2, фиксацию составов, не менять тактику. ETA synchronized contact вместо общей сборки, одна TF из каждой HOLD. Проверить save/registry/diagnostics, actual garrison, взаимодополнение/избыточность, частичную реализуемость, дальние группы и устойчивость переходов. После этого ручное сравнение с S1.6.

## AI-053 — Headless Simulator / Tournament (согласовано, после S1.7)
Node.js клеточная карта и реальный shared AI, простой SimWorld/Unit/Player adapter, очередь действий вместо рекурсивных callback, базовое движение/бой/призыв/мана, без графики, мебели/дверей/инфекции и других сложных механик. Выключать отсутствующие abilities в config. По возможности общие combat rules; seeded RNG, paired initial states, CSV/JSON stats, replay позже. Не абстрактный графовый бой, не замена T2 в Phaser. Scope/формулы и fidelity проверить на реализации. Сначала S1.7, как уточнил пользователь; endgame AI-047 нужен до массовых сравнений.

AI-052 implementation: [AI_GRAPH17](../architecture/AI_GRAPH17.md), EXP-010, `ai_graph17.test.js`, F9/save tests. Следующий шаг — ручная игра с `graph17`, проверка фактического contact sync, замер времени allocator, оценка capture retention и распределения.

## AI-054 — S1.7.3a Tactical & Threat Corrections (реализовано; ручная проверка открыта)
D016/CORE-D008, EXP-011. Balanced только actual Graph17 HOLD, не менять slot policy или zone-boundary preference. Shared anti-cycle history, persistent CONTESTED, smooth threat, timely garrison, CAPTURE/CLEANUP external reinforcement dedup. Проверить реальные обороны, delayed arrivals и traffic chains. Остальная AI-050 остаётся отложенной.

## AI-055 — S1.7.3b Defensive Operations (реализовано; игровой тест открыт)
D017: REINFORCE_ZONE в operational cap, joint forecast loss/Sbase/S2, сравнение помощи с attack/capture, arrival deadlines, retain donor garrison, no double loss credit. Реализовано после теста AI-056: вариант A actual control, D019, EXP-013, `ai_graph173b.test.js`. Проверить реальные решения по помощи/контратаке, hold churn и производительность; baseline `graph17` сохранена.

## AI-056 — S1.7.3a.1 Tactical Safety & Unified Wizard Defense (реализовано; ручная проверка открыта)
D018/CORE-D009: regression отрицательного GAS + forced progress, positive GAS/WEB/FIRE/attack, JUMP history/actual callback; home GUARD minimum, PREALERT/INTERCEPT, исключение home из territorial portfolio, guard reservation/control/diagnostics. WEB utility и возможный положительный WEB reset exploit исследовать позднее; user explicitly kept reset. Проверить реальные бои с wave attack Legacy, guard arrivals и F9. Не реализует AI-055.

## AI-057 — AI Benchmark (T2.5 equal decks реализовано; турнирные замеры открыты)
INF-D011/EXP-028: opt-in одинаковые стартовые spell inventories у всех AI в партии, новый случайный набор на новую партию/пару, leg2 restore+verify, режим указан в отчётах. Обычные mana/upkeep/placement, AI summon choices и gameplay RNG без изменения. Fixed summon sequence/cursor/seed, fixed army/scripted reinforcements и simulator seed streams пользователь отложил: разнообразие фактических армий важно. Не делать без отдельного согласования.


## AI-058 — S1.7.4a Offensive Feasibility (реализовано; игровой тест открыт)
D020/EXP-014: только совместные route contacts и minimum garrisons HOLD/GUARD. Joint support по physical site и ETA, synchronize target, keep TF atomic, no assembly, split after divergence. S1.7.3b replaced in selector, historical ID/save v4. Проверить trace self-play, routeSupportSlack, attack vs rejected, actual reserves, timing/truncation. S1.7.3a.1 baseline unchanged.

## AI-059 — S1.7.4b Unlimited Territory Portfolio (реализовано; A/B открыт)
D021/EXP-015: отдельный `graph174b` без HOLD/CAPTURE cap, 4a сохранён, прочая policy unchanged. `portfolioSearch` visited/feasible/elapsedMs + прежние trials/truncated. Current shortlist=4, existing HOLD remain, assignment limit=2048 per portfolio; no global cap yet. Проверить естественное продвижение, CAPTURE→HOLD, число active rooms, latency и trace size в парных играх. При росте перебора рассмотреть pruning/budget с гарантированным сравнением current portfolio.

## AI-060 — Adaptive Offensive Operations (предложение, отложено до AI-045/AI-057)
S1.7.4b фиксируем без изменения стратегической policy; CONTINUE/SUPPORT/ABORT тестировать отдельным A/B после Tournament & Benchmark.
Trace 1797280480201: CLEANUP Z4 раунды40–71, assigned30→13, required29.17→59.5, застревание у двери и накопление резервов в HOLD. Переоценивать readiness/progress/ETA, сравнивать CONTINUE/SUPPORT/ABORT без перетасовки старых TF. Отдельно coordinated combat (узкие проходы, скорости members), locked-door accessibility и initiative/score только после A/B; не входят в AI-059.


## AI-061 — Tactical Correctness (реализовано; игровой тест открыт)
CORE-D010/EXP-023: local MOVE/JUMP/ESCAPE Web/Glue vs global heuristic route cost; enemy one-turn mobility; actual action flag, Forced Progress until first non-JUMP special action, post-action ROOT honest score, opt-in Tactics alternatives/actual result. Проверить реальные баталии с Legacy/Graph, в т.ч. узкий проход с Web, успешное/неуспешное освобождение, Bat attack→retreat→STOP, repeated beneficial attack, MOVE_TO/assembly до действия. AI-042 реализовано отдельным TC2; AI-050, AI-057/060 и group tactics не входят в TC1.

## PERF-001 — P1 Animation Lifecycle Correctness (реализовано; browser validation открыта)

Временные эффекты освобождать после выполнения, без pool. Источник накопления подтверждён в исходном коде и диагностике пользователя (EXP-026). Реализация INF-D010, `animation.js`, `flowwatchdog.js`, `tests/animation_lifecycle.test.js`. Успех в реальном браузере: inactive animations и число scene objects не растут пропорционально накопленным атакам/кастам; после окончания действия нет оставшихся временных tweens/emitters. Heap может колебаться; FPS/GC и background throttling требуют отдельных измерений, если проблемы сохранятся.

## AI-062 — TC3 Movement & Pathfinding Correctness (реализовано; browser validation открыта)
CORE-D012/EXP-027. Door freeze, exact movement, route estimates and reverse search, blockers, threat/coverage, runtime stacked exit hooks. Check real games and tournament traces before Defensive Tactics. Still planned separately: multi-unit coordination, full set of special tactical operations, adaptive operations, and any further tuning of stochastic/traffic route heuristics.
