# История экспериментов и наблюдений

Фиксировать версию, условия, результат и ограничение. Следующие записи — отдельные ручные snapshots/исторические наблюдения, не статистический benchmark; ранние JSON не входят в текущий архив. Источник — handoff от 2026-12-04.

- **EXP-001 — standoff, до S1.1.** `1795984656818` wizard (25,5), assembly (14,15); `1795986888165`, turn42, wizard (24,4), gate outside (25,10), center (18,20), mask17 req6, strength24/19. Reversed path index8 (20,16) уже Cheb12; index12 (18,20) Cheb16. Offset от gate ошибочен. GRAPH-D006.
- **EXP-002 — CAPTURE vs ATTACK, до S1.4.** `1796145016065`, player4 turn25, CAPTURE10 ASSAULT strength7 req5.4 value8.9, enemy wizard (5,25), Chort (7,24). ATTACK value14.8 req10 не выбран. CAPTURE игнорировал wizard при requirement. GRAPH-D007.
- **EXP-003 — опасная сборка, до S1.4.** `1796158416380`, player2 turn8 CAPTURE12, Spider #6 strength5/4.05, staging (23,23) Z13, enemy wizard (25,25), Cheb2. Z13 cost36 vs Z11 cost41; relevant-wizards list empty. GRAPH-D008.

## EXP-004 — Graph S1.4 vs Legacy, turn85

Источник `chaos-ai-debug-1796246429494.json` (реально повторно прочитан при подготовке handoff), generatedAt 2026-12-02T21:20:29.484Z, random map, magicPoints300, random spells, ShowEnemyMoves=true, FogOfWar=false, active player index1. `gameSave` — состояние, `units` — диагностика фактических orders; `graph.events` — последние 20 завершений/отмен, не весь бой. **Это не AI Trace history**.

- Graph player1 wizard #1 (25,5), mana0, AP0; 15 живых обычных units: 14 GUARD + Imp #43 HOLD_ZONE4 (27,2), required3, assigned3, start77. Других active goals на turn85 нет. Spells остаются: Demon4, Chort2, Imp1, Rat1, Bat4 и прочие.
- Legacy player2 wizard #2 (5,25), 11 обычных units: 10 ENGAGE/attack и 1 GUARD.
- Непосредственные 8 соседей Graph wizard в снимке свободны от других units. В предыдущем анализе не нашли блокировки стенами, на одной клетке предмет. Но наличие free neighbors само по себе ещё не доказывает legal summon для каждого spell; проверить реальный `canSummonAt` и ресурсы. Невозможность summon сейчас объяснима уже mana/AP, не скоплением.
- Теоретическая проблема реальна: GUARD ideal radius3.5 не hard minimum, diverse slot pool расширяется, fallback текущая позиция. Если все допустимые adjacent summon cells заняты, `SummonSpell` stop(false); специализированного summon yield нет. Недостаточно силы для цели -> больше GUARD -> summon slots заполнены -> новых бойцов не вызвать -> потенциальный тупик. Не подтверждено, что это уже произошло в данной партии.
- Не путать «14 GUARD» с «14 units бесполезны»: это также стратегический резерв; проблема — неиспользуемая сила/блокировка, а не количество как таковое. Не вводить artificial maxGuard или обязательный процент наступающих без данных.

### Тупик S1.4 (подтверждён событиями)

Из 20 последних событий 10 `ABORTED: insufficient safe force on approach`, в 9 безопасная сила 0:

| Turn | Goal | Assigned | Required | Safe | Причина исключения (из selection.excluded) |
|---:|---|---:|---:|---:|---|
| 51 | zone:7 CAPTURE | 16 | 14.85 | 6 | hostile room Z7, enemy #24 (17,10), 1 excluded |
| 52 | wizard:1 ATTACK | 18 | 15.25 | 0 | enemy on route, areaZone0, #24 (16,9), 6 excluded |
| 53 | zone:9 CAPTURE | 21 | 20.20 | 0 | corridor #24 (17,7), 7 excluded |
| 55 | wizard:1 ATTACK | 27 | 25.25 | 0 | corridor #28 (19,7), 6 excluded |
| 59 | wizard:1 ATTACK | 26 | 25.25 | 0 | corridor #33 (16,8), 10 excluded |
| 71 | wizard:1 ATTACK | 24 | 22.75 | 0 | corridor #39 (17,7), 6 excluded |
| 72 | zone:9 CAPTURE | 27 | 26.95 | 0 | corridor #39 (17,7), 7 excluded |
| 74 | wizard:1 ATTACK | 26 | 25.25 | 0 | corridor #42 (17,7), 6 excluded |
| 75 | zone:9 CAPTURE | 34 | 33.70 | 0 | corridor #42 (17,7), 9 excluded |
| 85 | wizard:1 ATTACK | 32 | 31.50 | 0 | hostile room Z6 #66 (6,18), 7 excluded; corridor #45 (22,14), 5 excluded |

Cooldown wizard:1 -> 88. Другие события: elimination/critical losses/goal no longer selected; в том числе ранняя успешная сборка (на turn77 завершившийся CAPTURE7 имел 10/8.1 safe force, затем initial assault group eliminated). Не утверждать, что Graph вообще ни разу не нападал. И не выводить, что любой отказ — баг: например turn85 часть маршрутов проходит реально hostile room, что соответствует принятому ограничению.

Суть: S1.4 проверяет весь подход к entrance ещё **до** выбора assembly, и один известный обычный противник на коридорной клетке может аннулировать всю силу группы. `observed()` использует `areaZone`, поэтому enemy на `areaZone=0` не порождает CAPTURE для своего коридора. Противник блокирует планировщик, но не становится целью, которую он может последовательно устранить. Это противоречит идее постепенного расширения территории. Армия накоплена, но ей запрещено наступать. Коридорный gatekeeper — системная ошибка, а не просто недостаток силы или плохо подобранный cooldown. Snapshot не показывает полные real tactics/travel paths прошлых ходов; причинность подтверждается reason/excluded, а не полной реконструкцией боя.

Пользователь наблюдал, как Legacy GUARD становились на Web, созданную собственным Spider. По snapshot Rat #64 (2,24) стоит на Web, но сейчас у него **ENGAGE/attack** на wizard #1; Goblin #68 (7,23) GUARD с assignment (7,23), на Web не стоит. Единственный overlap unit/Web в этой выгрузке — Rat. Это не доказательство конкретного входа именно с GUARD, возможна смена приказа, появление Web под юнитом или проход в ходе attack. Нужен Events+Tactics trace/fixture.

Вывод: AI-041 подтверждён событиями; AI-042 возможен по коду, но Rat #64 в этом snapshot ENGAGE, не GUARD; AI-043 потенциальный, реальной блокировки summon нет. Нет полного trace причин каждого шага. Для следующего теста включить Strategy/Tactics/Events по нужному эпизоду (cap32 MiB). Массовый benchmark ещё не проводился.

## EXP-005 — S1.5.1 staged assault fixture

`tests/ai_staged_assault.test.js`, base 1678ed4. Production Graph/A*/Dijkstra/AITurnPlanner в Node; карта 74×13, 4 комнаты, 2 corridor blockers (в т.ч. игрок C), target и дополнительный wizard в комнате, 3 бойца различной скорости. Номинальные силы заданы fixture, arrival/deaths вручную, не полноценный battle simulation. Initial staging [9,4] перед blocker; два regroup, затем ASSAULT. Required 21.75 → 16.75 → 14 при удалении угроз. Проверено mean/unique union, third player, no double count, hidden enemy, Dijkstra parity, сохранение refined requirement при PREPARING, fixed stage deadline при relocation, cap, no new recruits, save/restore, insufficient force abort. Production tactical planner выбрал ATTACK blocker при отсутствии физического MOVE_TO route, с mock threat=0 и реальной формулой hit chance/damage. Все прежние 7 suites также проходят. Не является измерением win rate, боевой эффективности, производительности в браузере или доказательством устранения всех стратегических тупиков.


## EXP-006 — две ручные партии S1.5.1 (пользователь)
`hold_enemy_zone.json`: turn11, Chort #7 (13,22) ещё вне footprint Z11 (y23..27); HOLD формально корректен, но подход врага и большой ETA гарнизона не учитываются достаточно. `histiry.json` (1754 records, 52 strategy decisions, 1256 tactical decisions). На turn25 Z7 Rat#7 + Spider#8 сила7, Chort#3 вошёл -> HOLD заменена CAPTURE -> hostile-room exclusion -> ABORT -> GUARD. На turn34 Z6 Spider#8 сила5, Imp#14 вошёл (2,16), CAPTURE required4.05 safe0 -> GUARD; turn33 Imp у двери (2,15), Spider оставался в slot (7,16), cautious/no progressing action, slot score detail не записан. Turn40 attack13, HOLD7, GUARD30; turn52 16 creatures strength65: 2 attack13, 2 HOLD7, 12 GUARD45; no reserved interceptors. Saturated GoalScore + `goal full` и preseed old HOLD, limit2 -> неиспользуемый резерв. Дальнейшая политика D011/D012. Tactical HOLD tuning отложен.

## EXP-007 — S1.6 reserve/defense fixtures и проверка trace-derived решений
База b1a92e8. Новый `ai_forward_reserves.test.js`: 74×13 synthetic dungeon, force64, 10 minimum attack -> planned48, 2 preserved front garrison units, 1 slow excluded by deadline -> HOLD, no unused strength. Actual initial draft deadline48 at turn40, waits timely roster; at deadline release laggards, no late auto recruitment. Proportional two attack extras with V=7/14: 6/10 (unit strength2, indivisible), all assigned. Проверки contested, threat inside+approach (third player, hidden excluded), never-arrived CAPTURE, save, 2+2, GUARD batch10, no eligible target. Восемь прежних suites: изменены ожидаемые attempts (2 gates вместо1) и UI controls, прежние математические/assault проверки сохранены.

Дополнительная локальная реконструкция по `histiry.json`: production Graph/A*/Dijkstra/TopologyGraph, positions/orders из strategy_start, предыдущий strategy state, walls/entities из последнего checkpoint. Mock entity traversal (locked/hidden door, wardrobe/chest, Web/Glue approximated), simplified defense callbacks; **не детерминированный replay**. В одном и том же fixture:

| Turn | S1.5.1 | S1.6 |
|---|---|---|
| 25 | CAPTURE Z7 отменена, GUARD26 (в mock также отменена атака) | HOLD Z7 CONTESTED strength8, прежние #7/#8 сохранены, HOLD Z6 strength18, GUARD0 |
| 34 | CAPTURE Z6 отменена, GUARD35, CAPTURE Z7 strength7 | HOLD Z6 CONTESTED strength13, #8 сохранён, HOLD Z10 strength22, CAPTURE Z7 strength7, GUARD0 |
| 40 | ATTACK13, HOLD7, GUARD30 | ATTACK17, CAPTURE19, HOLD9+5, GUARD0 |

На 25/34 wizard attack в mock всё ещё отменяется из-за unsafe approach; допустимая реакция, не доказательство отсутствия тупиков. Нет новой полной игры Phaser или win rate. Статистика времени в mock не benchmark браузера.


## EXP-008 — Ручная игра S1.6 (наблюдения пользователя)
Старт улучшился: HOLD/CAPTURE и нет скопления у wizard. Затем CAPTURE заканчивается уходом из захваченной комнаты, общая assembly вынуждает соседнюю HOLD-группу идти назад. Причины/гипотеза архитектуры: цель без post-capture intent, unit allocator с общей сборкой; это описание наблюдений, новой trace выгрузки для данного эпизода нет. D014/D015.

## EXP-009 — S1.7.1 Position Evaluator, Node
База `chaos(9).zip` HEAD `b899e87`, production topology/evaluator. Десять suites, новые синтетические карты: cut/redundancy/synergy, обход 4→8 шагов без утраты reachability, два параллельных коридора даже при одной topology connection, intruder, scope, cleanup/capture, фиксированная baseline близость, несколько игроков, 32 комбинации блокировок с эталонным клеточным BFS. Проверка monotonic HOLD: одинаковый endpoint оценки security во всех состояниях. F9 mock: arriving/insufficient HOLD не рубеж, unknown invisible ignored, known invisible учтён без изменения memory/order/state.

Дополнительно геометрия начального checkpoint `histiry.json` (30×30; collision по walls и 40/41 no-collision, только два wizard, условные HOLD sets): 16 зон, 13 в home component, 101 узел производного графа. На этом запуске build+snapshot ≈2.6ms, 1000 evaluate calls ≈75ms, исходный score39.18, hypothetical диапазон39.18–79.31. Это локальный Node microbenchmark одной геометрии, не performance allocator/Phaser и не фактические успешные захваты. Не экстраполировать на большие карты. S1.6 поведение не изменено; UI проверен mock, не браузером.

## EXP-010 — S1.7.2 Position & Group-based Strategy
База `chaos(10).zip`, HEAD `c5f7255`. Production Graph17/A*/Dijkstra/position evaluator в контролируемой карте 74×13: два происхождения, 28 силы, реальные отдельные HOLD/ENGAGE orders и общий contactTurn, сохранение гарнизонов, отсутствие пополнения зафиксированной группы, roundtrip. Отдельно проверены undiscounted transition loss, PREPARING без combat/territorial credit, contested HOLD, capture-to-HOLD pin, cleanup release, совместные ограничения и выбор CAPTURE vs CLEANUP при наличии/отсутствии полезного рубежа. F9 и save builder — mock среды с production функциями. Движение/смерти в fixture задаются вручную; это не сыгранная партия и не benchmark win rate.

## EXP-011 — S1.7.3a tactical/threat regression
База `chaos(20261211-210847).zip` HEAD `466e774`. Из предшествующего анализа trace `chaos-ai-trace-1796934983252.json`: 328 HOLD решений cautious; ход 28 Skeleton#17 (4,7)→(4,8)→(4,7) без атаки. Ходы 15/16 Z12 required 8→16, Z9 3.44→16, Z9 освобождена; ход 18 последний защитник вышел, CONTESTED отменён. Это ранее проанализированные наблюдения, не replay нового кода.
Node fixtures: `ai_move_history.test.js` real Beam, A*, Unit callbacks in stub environment, traffic, rejected vs actual miss, AP reset, same-position change HOLD/TF profile, intermediate path and cache; `ai_graph17.test.js` added smooth threat across 4→4.5 ETA, wizard4, route dedup, late vs timely actual portfolio credit, CONTESTED nearby save/load then distant retreat. Не моделируют полноценную игру, победы и качество balanced не измерены.

## EXP-012 — S1.7.3a.1 tactical safety + wizard defense
База `chaos(20261211-215040).zip` HEAD `682eb16`; trace `chaos-ai-trace-1797025503184.json`: ход70 Muddy#10 GAS actionScore−31.4286, MOVE обратно, Demon#27 HP3→2, wizard HP2 неизменён; ранее разобранные записи 3645–3651. Ходы33/35 угрозы домашней зоны без INTERCEPT, освобождение HOLD на35, повторный INTERCEPT на36. Это наблюдения предыдущей игры, не новый replay.

`ai_tactical_safety.test.js`: production planner/dispatch/Unit/Ability callbacks (mock graphics); friendly-only GAS returns STOP, zero GAS rejected, useful GAS/FIRE/WEB with return allowed, melee reset, pure JUMP visits new landing, failed JUMP AP cost retains history, stale visited JUMP rejected in dispatch and canJump, stale GAS rejected, actual useful GAS/FIRE miss reset, actual WEB reset, harmful generic provider veto. 48 profile/order/depth combinations no negative GAS. Forced risky MOVE still selected (score−49.25). `ai_graph17.test.js`: physical Dijkstra fixture 74×13, PREALERT guard13 vs threat ~10.5, reserve exclusion, home HOLD release, S0/S1 home credit, alert hysteresis roundtrip, immediate INTERCEPT distinct guard IDs, FIRE attack ETA, home migration, waiting GUARD, corridor no home credit, late guard no future credit. No real Phaser game/replay, win rate, full planner benchmark or definitive WEB exploit resolution.

## EXP-013 — S1.7.3b defensive operations
Base `b3e59b0`, trace-derived motivation from 1797187017633 (S1.7.3a.1). New `tests/ai_graph173b.test.js`, real graph planner/Dijkstra/position evaluator on 74×13 controlled four-room map, controlled positions/strength/speed/arrivals (not replay/Phaser battles). Small-deficit fixture actual8 vs required9.6594: retain transition delta0, release −34.4044, forecast loss retained. Contested local14 vs defender4: two independent timely forces5+6 rescue, score0→4.2031, partial0.3152, no combat bonus/kill; late aid rejected even if it would reduce later deficit. Exposed wizard fixture: rescue −0.1477 vs attack40.6731, attack selected, enemy ordinary army not deleted. Separate forces can defend and attack simultaneously. Test one enemy one forecast, donor minimum, tie stability, capacity/route rules, GUARD reserve and lookahead, frozen roster/merge/deadline, wizard moves, save v4, F9 and actual controller switches in both directions. 13 previous suites plus new suite pass; actual Phaser playthrough, exact trace replay, balance and timing calibration not performed. Benchmark mode separate AI-057.


## EXP-014 — S1.7.4a Offensive Feasibility
Base `77e6172`, `chaos(20261214-184444).zip`. Extended production planner Node fixture `ai_graph173b.test.js`: 2 independent TF strengths 10+10, each rejected by old graph17 vs room requirement13.5, combined now ready (unique route enemy10, objective arrival10). Separate corridor enemy8 requires10.8, TF10 rejected even with other group20; enemy6 passes, shared room strength30. Synthetic split/late support and first force sufficient, exact roster5+4+2=11 vs 8+8=16 for R10.66, 100 exhaustive subset comparisons with capacities, fractional values, present/earliest arrivals, insufficient pool, actual GUARD, allocator retains11 and mobilizes16 out of27, old v4 restore, no changes to older planners. 14 suites.
Trace `chaos-ai-trace-1797270142394.json`, P1 snapshots rounds25/30/35/40/45/50: approximate independent single-decision reconstruction (actual trace unit positions/orders/values, prior state, geometry and simplified dynamic entities from nearest preceding checkpoint, no combat/Phaser). S1.7.3b vs 4a with cap2: 587 subsets each, 2122→7212 assignment trials, no ready offensive portfolio and no attack chosen in either across six states. `maxHoldGoals=Infinity` only in separate 4a test override: 1344 subsets, 11959 assignment trials, no ready offense, selected HOLD unchanged. No truncation in these sampled states. Wall timings noisy single run; not a large-map/Phaser benchmark. Main bug fixed in controlled cases, deadlock resolution not demonstrated in replay. Replay script/results delivered in patch package, no private trace copied. Next test real games and large retained-HOLD search before changing limits/score.

## EXP-015 — S1.7.4b Unlimited Territory Portfolio
Base `d272c04`, `chaos(20261215-183041).zip`. Real Node allocator on same four-room fixture: 3 HOLD candidates -> 7 visited/7 feasible with cap2, 8/8 without; scores for common subsets match. Ready CAPTURE plus two retained HOLD admitted and converted to third HOLD after controlled arrival/target removal. Roundtrip v5, GUARD, switch, real save builder and load dispatch mock, F9. All 14 Node suites pass (see delivery TEST_RESULTS).

Approximate paired single-decision replay of latest trace `chaos-ai-trace-1797280480201.json`, player0, rounds25/28/40/50/75/83/89. Use actual trace units/orders, prior state, geometry and approximate entities from previous checkpoint. For new class only offline state version conversion v4→v5. At round25 new portfolio retains Z2 (7/12.53) alongside Z5+Z10 and PREPARING wizard; score 11.484 vs 7.015. Z2 is an existing understrength HOLD, not newly captured. Other six selected goal sets/scores match. Totals cap2 vs unlimited: visited460→1152, feasible131→212, assignment leaves38438→71892, portfolio elapsed528→1020 ms; whole planner 1440→1838 ms in one Node run (not calibrated timings). No assignment truncation in these seven states. No full Phaser replay, no long-run performance/win-rate claims. Script/results in delivery ZIP. Follow-up actual games; cap removal doesn't solve stale committed operation or closed doors.

## EXP-016 — S1.7.4b manual A/B и решение о T1 (2026-12-17)

Пользователь: 4b vs 3a.1 проиграл, 4b vs 4a интенсивность наступления близкая, Unlimited HOLD не дал очевидного преимущества; Legacy часто побеждал при непрерывном давлении. Три trace (`S1_7_4b_vs_S1_7_3a_1.json`, `S1_7_4b_vs_S1_7_4a.json`, `S1_7_4b_vs_Legacy.json`): записи не с начала, events off, статистически недостаточно. В Legacy match раунды 29/42/47/57 планировал MOVE→attack или FIRE→retreat через собственную Web, actual onStepIn обнулял MOVE; раунд 21 GUARD troll вышел в проход и потерял здоровье. В 3a.1 match round80 Bat #21 менял endpoint после attack/retreat при повторном planning; danger альтернатив не записана, рост опасности не доказан. Вывод: тактика — вероятный существенный bottleneck; S1.7.4b policy frozen, T1/T2/Benchmark в приоритете, AI-060 только A/B после них; затем tactical correctness, defense, специализированные операции. Не считать причинность поражений доказанной.

T1: добавлен targeted Node fixture `game_run_control.test.js`; 14 существующих suites сохранены. Проверка не эквивалентна полной Phaser партии.

## EXP-017 — GAS lethal fast path fix

Base `92aab5f` (T1), `chaos(20261216-205019).zip`. Snapshot `chaos-ai-debug-1797454128091.json`: showEnemyMoves=false, player3 Graph S1.7.4b, Muddy#15 (15,2) AP0, Imp#13 (13,2) HP0/dead=false; stack GasAbility.atack line492 и watchdog phase_no_progress. GAS выбирает цели из targets.pop(), но lethal fast branch ссылался на несуществующий this.target (ошибка присутствовала до T1). Исправлено на target.die(); не изменены формула damage, target selection, AP, AI logic, pause or scheduler. `gas_ability.test.js` воспроизводит TypeError на старой реализации, PASS после исправления с реальными Unit.startAbility/die/endAbility и Player roster; также multi-target mixed outcomes, immunity, friendly damage, exact single completion, parity with stub animated branch. Не полноценный Phaser replay.

## EXP-018 — T2 basic AI Tournament / T1 UI corrections
Base chaos(20261216-210835).zip, HEAD 0fa496b (gas fast fix). User уточнил: только базовая механика T2, без equal decks/fixed summon sequence. Реализованы F2/setup/progress, paired starts validation, real scene restart, round limit/stop/error/export, no ordinary autosave, fast render off. T1 RUNNING pause button скрыта; PlayersMenu larger adaptive size. New `ai_tournament.test.js`: production MapGenerator on different seeded fixtures, GameScene init/load and real Unit/Entity serialization, mock Phaser graphics and AI/scene execution, verifies same reconstructed initial state/swapped planners, random spell decks unchanged, static Tiled fixture, new map seed, draw/winner/independent/all-dead/stop/timeout/stall/mismatch, save isolation, stats and CSV. 17 Node suites pass. Real Chromium launch attempted: shell wrapper present, actual /usr/lib/chromium/chromium unavailable. No Phaser playthrough, rendering check or throughput/strength benchmark; first live smoke pending. AI-047/057/060 and strategic/tactical policy unchanged.

## EXP-019 — T2.1 tournament wizard victory
Base chaos(20261217-185129).zip, HEAD 205c881 (t2 tournament). Пользователь подтвердил, что T2 запускается, сообщил о большом числе ничьих по round limit. Гипотеза — AI-047 (зачистка после гибели wizard), без анализа trace/чисел причина всех ничьих не доказана. По согласованию изменён только AITournamentRunner.onBoundary: 1 living regular player wizard → completed, 0 → draw, 2+ → previous round-limit check. Independent faction не может быть победителем по новому критерию. JSON/CSV записывает victoryCondition=last_surviving_wizard. Старые отчёты с all-units victory не объединять с новыми. Unit.die/Player.removeUnit test includes remaining army, neutral faction, 3 players, unchanged ordinary victory, limit precedence, exports. 17 Node suites, no new live Phaser playthrough. AI-047 остаётся open; настройка условий победы в игре/сценарии отложена по уточнению пользователя.

## EXP-020 — T2.2 Player Settings / T2.3 Tournament Telemetry
Base `chaos(20261217-210224).zip`, HEAD 7e3836f (t2_1_wizard_victory). Restored compact menu, separate settings page; no changes to planners, spell decks or victory. Added read-only collection from existing combat-value model and event bus; actual end-world sampling verified in production startTurn/endTurn/moveEntites with stub entities; partial finish, loss/summon/HP, pair reset, telemetry disabled, JSON/CSV and optional latest history. Menu uses real StartScene and BitmapText mock; Canvas renderer exercised with mock graphics context. 18 Node suites pass. Local Chromium launch attempted; wrapper exists but executable unavailable. Real rendering, playthrough and throughput comparison not performed.

## EXP-021 — T2.3.1 Trace archive / T2.3.2 Tournament summary

Base `chaos(20261218-214355).zip`, HEAD 50fd94b. 19 Node suites pass: production runner lifecycle with mock directory writer (wait for close, checkpoint/final manifest, stop, write failure, manual trace rescue, startup trace ownership, cap restore); actual trace JSON Blob, channels and truncation reason; independent online mean fixtures with swap, same planner, shorter games and partial/stopped exclusions. No real Chrome directory permission/write, final Canvas rendering or throughput measurement. S1.7.4b, combat and RNG unchanged.

## EXP-022 — T2.4 + folder picker hotfix

Base `chaos(20261221-202220).zip`, HEAD 3d0089b. User confirms final report works; native directory click no visible response. Existing button disabled until two flags and AbortError swallowed; actual local failure cause unconfirmed. Hotfix direct click, auto-enable both flags, near-button pending/error message. 20 Node suites: actual setup callback with mock picker success/cancel/security/insecure, existing archive lifecycle, F2 single gate/scene/hotkey routing, pause and tournament lock, override cleanup, runtime timeout recovery with watchdog off, real DevConsole DOM/hooks with stubs. Chromium wrapper present but binary unavailable; no real browser picker or Phaser playthrough. No AI policy changes.


## EXP-023 — Tactical Correctness

Base `chaos(20261222-183058).zip`, HEAD 1612894 (developer tools). Пользователь подтвердил достаточность Tournament; правило Forced Progress только до первого действительно выполненного non-JUMP special action, после этого честный score включая ROOT. Подтверждённая причина Web/Glue — actual onStepIn исчерпывает MOVE и onStepOut не перемещает даже при break, старый Beam считал остаток weighted distance/optimistic frontier. Исправлены local paths, explicit ESCAPE, JUMP landing, one-turn enemy danger и trap cache. Новая диагностика позволяет проверить гипотезу EXP-016 о повторном приближении Bat; причинность из старых trace не доказана. 21 Node suite, actual Unit/Entity/Ability methods and callback stubs, no real Phaser playthrough or tournament strength/throughput benchmark. Global route cost, strategy, RNG, profile coefficients and DeveloperTools UI unchanged.

## EXP-025 — TC2 Traffic & Defensive Slot Correctness

Base `chaos(20261223-202940).zip`, HEAD 20d1b02. After manual TC1 tests, agreed safe-first yield with trap fallback, entity capability rather than names, slot correctness (AI-042) and interrupted macro MOVE trace. Observed prior traces could compare MOVE with renewed turn resources after Traffic interrupted scheduling; no scheduler change. Added config, shared policy, GUARD/HOLD caches and safe fallback, assembly destination/capacity, and trace boundary closure. Eight targeted regression scenarios in existing TC suite; 21 Node suites. No real Phaser games, Tournament wins or performance measurements in this patch. Choke defense, cooperative activation order, summon cell reservation and profile tuning remain separate.

## EXP-026 — P1 Animation Lifecycle Correctness

Base `chaos(20261224-183100).zip`, HEAD 17683aa. User diagnostics before P1: round 28/52/97 FPS 60/60/59, units 19/25/30, scene objects 174/373/809, inactive animations 27/199/628, heap MB 29/36/57. From rounds 28 to 97, 601 of 635 added scene objects were inactive animations. Source confirmed eager allocation of three visual objects per loss event and no destruction, plus lingering one-shot images/sprites. User selected create/destroy instead of pooling. Implemented INF-D010, scene-scoped cleanup and callback guards. 22 Node suites pass, including over 1,000 simulated effect completions/cleanup checks; tests use production animation/guard code with Phaser API fixtures, not browser rendering. No real post-P1 FPS, heap, gameplay or Tournament performance measurements; remeasure before concluding that background slowdown is fixed.

## EXP-027 — TC3 Movement & Pathfinding Correctness
Source: user trace chaos-ai-trace-1798137494858.json, Legacy chort #9 (21,11), MOVE 3, muddy #12 (19,9), MOVE 2. Open door inherited departure penalty 1 * baseMove, so even one legal step cost more than entire budget; ordinary Entity had same defect. In checkpoint VM replay with danger=0 before: no MOVE candidates; after: chort MOVE(23,10) -> ATTACK(troll), muddy MOVE(19,7) -> GAS. Not a complete replay of the game. TC3 CORE-D012 fixes semantics as described in AI_CORE; 22 Node suites with independent BFS/weighted forward-reverse oracle and runtime callbacks. Browser validation open. Strategic algorithms/profile weights unchanged, but corrected terrain/coverage costs affect all AI variants and must be compared using the same build.

## EXP-028 — T2.5 Identical starting spells
User reported after P1/TC3: no observed slowdown or growth of scene objects in test game, tactical play improved; qualitative validation, no numerical tournament results yet. Base 26b83cb (chaos(20261225-111026).zip). User requests identical spells option before tournament measurement, explicitly postpones fixed summon order. INF-D011: default-off sameStartingSpells, ordinary generated deck independently copied before first turn/initial snapshot/trace, paired second leg restores and verifies. Tests cover generated map, serialized decks, independent consumption, opt-out, unlimited, report/trace metadata; browser tournament still to be run. No AI or gameplay algorithm changes.
