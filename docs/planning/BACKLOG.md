# Backlog — обязательные задачи

Статус алгоритма и реализации отдельно. ID стабильны; закрывать задачу с кратким результатом и ссылкой на решение/тест; идеи без обязательства в IDEAS.

## AI-041 — S1.5.1 Strategic Mobility (P0, реализовано; игровой тест открыт)
D009/D010: strict safe initial assembly + combat continuation, staged regrouping 15, fixed roster/deadlines/stage cap, mean route danger перед allocator и exact union после выбора/READY CHECK, все hostile players, +4 extra wizard. `ai_staged_assault.test.js` + прежние 7 suites проверяют ключевые сценарии, включая реальный выбор тактической атаки на blocker в fixture. Нужна игровая проверка/trace, затем закрыть задачу; не обещать отсутствие всех safety abort. См. [EXP-005](../development/EXPERIMENTS.md).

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

## AI-047 — S1.5.2 Wizardless / Cleanup (P0, согласовано; не реализовано)
После гибели своего wizard Graph продолжает обычное portfolio/HOLD; Legacy может сохранить HOLD, а при гибели последнего enemy wizard не имеет offensive target, GUARD crowding -> партия может не завершаться. Общая стратегическая policy для standard rules (не independent AI и не custom victory): NORMAL — прежний planner; WIZARDLESS — отменить операции и stale defensive orders, прямой ENGAGE ближайшего достижимого известного enemy wizard (если нет живых — обычных врагов); CLEANUP — существующая defense/INTERCEPT, свободные бойцы ENGAGE(reason:cleanup) ближайшего достижимого известного врага, без minStrength/assembly. Не обходить Fog; поиск неизвестного противника отдельно. Проверить обе стратегии, смерть обоих wizard, 3+ players, blocker/traffic, save и завершение партии. Не включено в S1.5.1.
