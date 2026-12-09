# Текущий срез — S1.7.1 (действующий planner S1.6)

База патча: `chaos(9).zip`, HEAD `b899e87` (S1.6). Ручная проверка пользователя: старт улучшился, но CAPTURE не имеет продолжения, после зачистки гарнизон уходит; общая площадка assembly заставляет ближайшие группы идти назад. Согласовано переработать S1 в позиционную стратегию с Task Forces, отдельно сохранить S1.6 для сравнения. GRAPH-D014/D015.

## Сейчас

S1.7.1 реализован: независимый `AIStrategicPosition`/`AIPositionGeometry`, бинарная и distance-weighted безопасность/доступность, offensive position, wizard security, сравнение гипотез. F9 и trace отображают оценку, **S1.6/Legacy продолжают прежнее поведение**. Десять Node suites, включая прямое сравнение расстояний с cell BFS и mock F9. Не полный Phaser playthrough. См. [AI_POSITION](../architecture/AI_POSITION.md) и EXP-008/009.

## Далее

- AI-052: второй патч S1.7.2 — отдельный planner, group allocator, transition/future portfolio score, CAPTURE/CLEANUP, HOLD lifecycle, ETA coordinated assault, без обязательной общей сборки. После обоих патчей ручное игровое тестирование. Скорость/компактность Task Forces отложены.
- AI-053: headless cell simulator и tournament после S1.7, переиспользовать AI/правила, не моделировать Phaser. Общие WIZARDLESS/CLEANUP (AI-047) остаются необходимыми до массового benchmark.
- Graph S2 Moving Frontier (AI-049, D013), T1/T2 для реального движка и сравнение Legacy/S1.6/S1.7/S2; тактический HOLD, Web/Glue, summon slots и tuning отдельно.

Для нового чата: актуальный архив с docs, trace/snapshot по задаче, [BACKLOG](BACKLOG.md), [AI_GRAPH](../architecture/AI_GRAPH.md), [AI_POSITION](../architecture/AI_POSITION.md), [решения](../decisions/AI_GRAPH.md).
