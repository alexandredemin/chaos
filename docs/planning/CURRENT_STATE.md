# Текущий срез — S1.6

База патча: `chaos(8).zip`, HEAD `b1a92e8` (S1.5.1). Ручные тесты пользователя подтвердили пассивность и HOLD→GUARD при вторжении; см. EXP-006. S1.6 реализует GRAPH-D011/D012: 2 offensive + 2 HOLD, передовой резерв, batch GUARD strength10, дополнительное распределение до freeze, deadline-based admission, CONTESTED/ThreatStrength/ForwardValue, проверка альтернативных подходов. Shared tactics/Legacy/игровые правила не изменены. F9 показывает независимые лимиты и reserve diagnostics.

## Сейчас

Установить патч, Ctrl+F5, провести игровые партии (Graph vs человек/Legacy). Девять Node suites и приближённая реконструкция стратегических решений EXP-007; не полноценный Phaser replay/benchmark. Проверить использование армий, сохранение гарнизонов при вторжении, фактическое прибытие усиленных групп, снабжение фронта. Сравнить guardStrength, reserve rejection, aborted reasons, duration. Тактику HOLD пока не менять.

## Далее

- AI-047 (P0), общие WIZARDLESS/CLEANUP, не реализовано.
- T1/T2 (AI-044/045): приоритет выше прежних, нужны реальные массовые сравнения.
- AI-049: отдельный Graph S2 Moving Frontier (D013), согласована концепция, проектирование после инфраструктуры.
- AI-042/043: defensive slots Web/Glue, summon reservation; AI-050: улучшение тактики HOLD; позже настройка AI-046.

Для нового чата: актуальный архив с docs, trace/snapshot по задаче, [BACKLOG](BACKLOG.md), [AI_GRAPH](../architecture/AI_GRAPH.md), [решения](../decisions/AI_GRAPH.md).
