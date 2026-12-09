# База знаний Chaos

Единая документация в репозитории. Стартовая редакция: 2026-12-05, исходный архив `chaos(20261204-181515).zip`, HEAD `0beaa29` (Graph S1.4). Источники: четыре handoff-документа от 2026-12-04, прежние Markdown в `Html/aicontrol/`, текущий код и snapshot `chaos-ai-debug-1796246429494.json`. Старые патч-инструкции не являются действующим ТЗ; удалённые документы доступны в Git. История до handoff восстановлена по доступным материалам, не является полным протоколом чатов.

Начать с [AGENTS.md](../AGENTS.md) и [CURRENT_STATE](planning/CURRENT_STATE.md); затем выбрать нужную подсистему.

| Подсистема | Актуальное устройство | Причины решений |
|---|---|---|
| Игра, цикл, сохранение | [OVERVIEW](architecture/OVERVIEW.md), [GAMEPLAY](architecture/GAMEPLAY.md) | [GAMEPLAY](decisions/GAMEPLAY.md) |
| Генерация | [MAP_GENERATION](architecture/MAP_GENERATION.md) | [MAP_GENERATION](decisions/MAP_GENERATION.md) |
| AI | [AI_CORE](architecture/AI_CORE.md), [AI_LEGACY](architecture/AI_LEGACY.md) | [AI_CORE](decisions/AI_CORE.md) |
| Graph S1 | [AI_GRAPH](architecture/AI_GRAPH.md) (S1.6), [AI_GRAPH17](architecture/AI_GRAPH17.md), [AI_POSITION](architecture/AI_POSITION.md) | [AI_GRAPH](decisions/AI_GRAPH.md) |
| Сценарии | [SCENARIOS](architecture/SCENARIOS.md) | [SCENARIOS](decisions/SCENARIOS.md) |
| UI, диагностика | [UI_AND_DEBUG](architecture/UI_AND_DEBUG.md) | [INFRASTRUCTURE](decisions/INFRASTRUCTURE.md) |

- Planning: [CURRENT_STATE](planning/CURRENT_STATE.md), [ROADMAP](planning/ROADMAP.md), [BACKLOG](planning/BACKLOG.md), [IDEAS](planning/IDEAS.md).
- Development: [INVARIANTS](development/INVARIANTS.md), [TESTING](development/TESTING.md), [EXPERIMENTS](development/EXPERIMENTS.md).

## Как вести документацию

Architecture обновляется при изменении реализации; не хранит устаревшие инструкции. Decisions — компактные хронологические записи со стабильным ID, контекстом, решением, причинами, альтернативами и ссылками при необходимости. Статусы PROPOSED / ACCEPTED / REJECTED / SUPERSEDED; факт реализации отмечать отдельно. При замене сохранить старую запись и ссылку на новую. Не обязательно оформлять отдельный ADR для каждого мелкого исправления. Backlog — обязательные задачи с ID, статусом, причиной отложения и критерием завершения; Ideas — необязательное развитие. Current State — короткий handoff, не копия всего backlog. При экспериментах фиксировать версию, условия, результат и ограничения. Не создавать пустые разделы или копировать код; обновлять только затронутые файлы. Подробные значения defaults сверять с config, особенно после tuning.
