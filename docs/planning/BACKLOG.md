# Backlog — обязательные задачи

Статус алгоритма и реализации отдельно. ID стабильны; закрывать задачу с кратким результатом и ссылкой на решение/тест; идеи без обязательства в IDEAS.

## AI-041 — Strategic Mobility (P0, открыта; алгоритм обсуждается)
Full approach safety до выбора assembly (AIAssemblyPlanner.select/unsafeRoute/areaRouteIssue) отменяет даже сильную армию при обычном enemy на corridor `areaZone=0`. Предложение GRAPH-D009: сохранять безопасную площадку (12/5, hostile room), не запрещать боевой contact после неё; ранний veto нельзя просто оставить и снять финальный. До сборки отдельно проверять путь каждого, достаточную safe силу; intermediate hostile rooms остаются ограничением. Обсудить manual-map routeNear, direct fallback и фактическую тактическую очистку (ENGAGE wizard за blocker / CAPTURE ограничивает targets footprint). Не добавлять detour search или новый goal без согласования. Критерий: безопасная сборка до одиночного blocker возможна, нет регрессии Spider near wizard, unsafe pre-assembly members, true hostile room, insufficient roster, unsafe direct fallback; mixed causes turn85 не обязаны пропускаться. Нужен targeted fixture и при возможности trace.

## AI-042 — Defensive Slots (P1, открыта; алгоритм обсуждается)
Web/Glue сейчас проходимы, `slotPenalty` не исключает постоянный slot; cached assignments и current-cell fallback могут обходить suitability. Предложение CORE-D006: `slotAllowed`/predicate в AICellPolicy, индивидуальная immunity, revalidate перед использованием слота, fallback без признания опасной клетки валидным slot. Не менять traversal/attacks, проверить GUARD и HOLD (включая assembly), no safe slots и newly created hazard; не инвалидировать все matrices каждый frame. Общий fix для обеих стратегий. Уточнить capacity assembly при появлении Web.

## AI-043 — Summon Slots Reservation (P2, открыта; потенциальная проблема)
GUARD может занять все legal adjacent summon cells. Предложение CORE-D007: резерв до2 пригодных клеток с низкой defensive value, emergency override, свободный transit. Выбор legal terrain отдельно от occupancy, evacuation/reassignment при занятости, без гарантии если нет места отойти. Не ограничивать число GUARD. Сначала проверить mana/AP/spells/upkeep/canSummonAt. Критерии: full ring, один legal neighbor, wizard move, newly spawned guard, emergency, low mana, без endless retry. Traffic summon yield/retry только при необходимости позже.

## AI-044 — T1 Game Control (запланировано; согласовано, не реализовано)
Селекторы и F10 safe boundary, см. ROADMAP. После S1.5 по рабочему порядку; проверить текущую ветку перед реализацией.

## AI-045 — T2 Tournament (запланировано; согласовано, не реализовано)
После T1; реальный paired benchmark и cleanup, см. ROADMAP. До него нет статистического основания для tuning.

## AI-046 — Экспериментальная настройка (отложено до AI-045)
Baseline Graph vs Legacy, затем контролируемые сравнения config. Не менять одновременно всё и не оптимизировать против конкретного AI. Возможные гипотезы в IDEAS; результаты в EXPERIMENTS.
