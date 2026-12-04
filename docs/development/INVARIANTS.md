# Инварианты и контракты

Нарушать только при явно согласованной замене решения, с регрессиями.

- Стратегия выбирает цель, общее тактическое ядро выполняет приказ. Legacy policy — контрольная; independent behavior отдельно. Fog/hidden: только known enemies и разрешённые last-known positions.
- Allocator: nominal strength не дисконтируется ETA; exact delta GoalScore монотонна для добавления reachable positive unit, инвариантна к порядку, capped readiness. Value wizard100 ≠ defensive strength. Один unit в одном strategic roster; временный INTERCEPT отдельно.
- Assault: fixed roster после freeze, no auto-refill после ASSAULT, actual ready strength, bounded deadlines/WAIT; relocation не reset. MOVE_TO и assembly HOLD используют одну mask/version; все cells safe, связность/capacity/2×2. Safety failure не обходит policy через direct fallback. Ordinary HOLD ≠ assembly.
- Directed movement: Web/Glue exit penalty, risk on entry; reverse Dijkstra корректен. Diagnostic occupied terminal exception не runtime; macro-MOVE соблюдает actual physical/weighted budget, frontier не даёт произвольного обхода бюджета. Traffic не teleport. F7 не запускает штатный scheduler.
- GUARD/HOLD: общий regret-greedy selection, разные scores. Оборонительный slot не равен movement legality; HOLD mask — responsibility, не запрет полезного движения. Изменения slot policy не меняют gameplay.
- Gameplay: base config отдельно от runtime features, двери/locks/key/hidden reveal и иммунитеты согласованы с collision. Callback/lock завершается ровно один раз; fast mode и diagnostics не меняют игровой результат. Trace opt-in не пишет ordinary save, не изменяет планирование.
- Генерация: явные gates и связность; диагональные контакты запрещены, ортогональный corridor along wall допустим; двери в проёмах, без DD короткого tunnel; keys вне собственной запертой комнаты. Hidden reveal обновляет tiles и collision.
- Save: IDs/plain data вместо cyclic refs, совместимость старых состояний, topology и ephemeral caches пересчитываются. Будущие pause/tournament — safe boundary, очистка stale callbacks, tournament не перезаписывает обычный save.
