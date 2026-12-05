# Текущий срез — S1.5.1

База патча: `chaos(7).zip`, HEAD `1678ed4` (база знаний, Graph S1.4). S1.5.1 Staged Assault / Route Strength реализован: D009/D010, AI-041. Восемь Node suites, включая новый `ai_staged_assault.test.js`, проверяют алгоритмы; реальная партия Phaser пока не проверена. F9 показывает этапы и route strength.

## Сейчас

Установить патч, Ctrl+F5, проверить Graph vs Legacy (особенно одиночный corridor blocker, длинная операция с несколькими сборками, multiplayer). Не считать все старые safety abort устранёнными: hostile rooms и действительно небезопасная initial assembly по-прежнему могут отменять операцию. См. [EXP-004/005](../development/EXPERIMENTS.md).

## Далее

- AI-047 (P0), S1.5.2: общие режимы WIZARDLESS/CLEANUP, сохранение независимой защиты. Алгоритм согласован, не реализован.
- AI-042 (P1), S1.5.3: Web/Glue как defensive slot, cached assignments/fallback.
- AI-043 (P2), S1.5.4: предотвращение блокировки summon cells.
- T1/T2 затем экспериментальная настройка по [ROADMAP](ROADMAP.md).

Для нового чата: архив с docs, trace/snapshot по задаче, [BACKLOG](BACKLOG.md), [AI_GRAPH](../architecture/AI_GRAPH.md) и [решения](../decisions/AI_GRAPH.md).
