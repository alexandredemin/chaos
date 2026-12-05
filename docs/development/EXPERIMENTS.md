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
