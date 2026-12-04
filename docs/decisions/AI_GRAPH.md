# Решения — Graph

Записи в порядке эволюции, восстановлены из handoff и прежних README. Формулы и алгоритмы текущей версии — [AI_GRAPH](../architecture/AI_GRAPH.md). ACCEPTED означает согласовано; реализация отмечена отдельно.

## GRAPH-D001 — TopologyGraph и контроль физической зоны (ACCEPTED, реализовано G1/G2)
Generated rooms из metadata, handmade raw watershed: raw лучше merging basins на испытанных картах. `areaZone` отдельно от `cellZone`, чтобы проход по коридору не считался захватом комнаты. Геометрические edges — не weighted travel cost. Collision hash после hidden reveal инвалидирует старые ID. Ограничения raw basin и corridor blocker не повод смешивать геометрию с тактикой.

## GRAPH-D002 — Portfolio S1 (ACCEPTED, реализовано)
Независимая защита wizard до стратегического allocation; несколько целей, перебор малых подмножеств и greedy назначения; trial не мутирует приказы. Остальные GUARD — оборона и резерв. Нет MCTS/minimax, глобального combinatorial solver и обязательной доли армии в наступлении. Первые readiness floor и persistence bonus заменены GRAPH-D004.

## GRAPH-D003 — Assault lifecycle (ACCEPTED, реализовано)
Старое бессрочное EXECUTING с постоянным пополнением (SUPERSEDED) отправляло подкрепления по одному. Ввести PREPARING, фиксированный roster при ASSEMBLING, фактически прибывших при READY CHECK, bounded WAIT и ASSAULT без автоматического пополнения. MOVE_TO и assembly HOLD используют одну маску; фокус сборки отключён. Временный INTERCEPT не стирает membership. Сохранить возможность обычного HOLD для ещё не готовой offensive группы.

## GRAPH-D004 — Монотонная allocation utility (ACCEPTED, реализовано)
Проблема: travel-discounted readiness/аддитивные штрафы могли делать последнего необходимого бойца невыгодным (наблюдалась готовность 98.77%). Номинальная сила отдельно от качества назначения; capped marginal readiness по q, exact delta. Выпуклая F для offensive концентрирует силу, linear для HOLD. Отказ от Completion Allocation/Bonus, readiness floor, additive travel/switch/persistence bonus. Retained mutable goal может уступить лучшему портфелю; replacement margin отдельно. Timeout после trial, поздний recruit может спасти цель. Тест: `ai_graph_allocation_assembly.test.js`.

## GRAPH-D005 — Assembly readiness и дедлайны (ACCEPTED, реализовано)
Считать ETA до любой usable cell маски reverse Dijkstra, а не до центра; реально прибывшая сила решает старт, pending только прогноз. Пересчитывать requirement по known defenders каждый normal turn. Absolute deadlines не продлевать при каждом ходе/relocation, одна reserve wave; дать исходным laggards время даже ниже 80%, если они покрывают весь deficit. Иначе 80% по ready+reachable originals. Причина — не отменять достижимую операцию слишком рано и не ждать бесконечно. ATTACK/CAPTURE одной зоны несовместимы; committed attack имеет приоритет при конфликте старого save/relocation.

## GRAPH-D006 — S1.1 standoff (ACCEPTED, реализовано; scope расширен D008)
`assemblyDistance=12` по шагам от gate (SUPERSEDED) давало неверные позиции и вообще не применялось в adjacent room. Считать Chebyshev >=12 от wizard для ВСЕХ клеток mask, включая center; ровно 12 разрешено. Не привязывать к Legacy intercept/speed/ETA: противник — человек. Сохранить geometry/capacity, adjacent room затем longest route, ranking sum all costs, versioned mask. Ordinary HOLD не ограничивать 12: стратегическая передовая позиция может контактировать с врагом. Прямая fallback без safety теперь запрещена D008.

## GRAPH-D007 — S1.4 CAPTURE с wizard (ACCEPTED, реализовано)
В старом snapshot CAPTURE10 (assigned7/required5.4) атаковал wizard, обходя ATTACK requirement10. Запрет CAPTURE при wizard отвергнут: цель захвата территории не эквивалентна убийству, особенно в будущих сценариях. +4 за известного wizard к RequiredStrength и оценке оставшейся обороны при critical loss; GoalValue не меняется, wizard kill value100 не является боевой силой. Не переключать цель при каждом перемещении wizard.

## GRAPH-D008 — S1.4 Safe Assembly (ACCEPTED, реализовано 0beaa29)
Spider собирался в комнате другого wizard на расстоянии2 от него (не target wizard). Проверять всех известных wizard; generated hostile/contested physical rooms запретить для staging/transit, ordinary enemies min5 физических шагов для staging; watershed локальная proximity вместо всего basin. Проверять обычные A* всех участников, не только reference. Исключить unsafe member, продолжить если safe nominal strength >= required; иначе abort cooldown3. Без повторного allocator, safe detour search и обхода safety через direct ready check. Подкрепления проверяются так же, исключённый unsafe member не возвращается. Geometry-only fallback остаётся, relocation не сбрасывает deadlines. Полный runtime путь MOVE_TO не гарантирован этой проверкой. Не добавлять постоянный запрет на ordinary HOLD.

## GRAPH-D009 — S1.5 (PROPOSED, не реализовано)
D008 полезен для сборки, но полный approach veto может блокировать наступление одним enemy в коридоре. Рассмотреть разделение safety до сборки и боевого continuation после; intermediate hostile rooms пока сохранять как ограничение. Не считать согласованным конкретное ослабление early veto, watershed routeNear или tactical clearing. Альтернативы: отдельная corridor clearing goal, привязка corridor enemy к cellZone — пока не приняты. Подробности и критерии: [AI-041](../planning/BACKLOG.md). Факты: [EXP-004](../development/EXPERIMENTS.md).
