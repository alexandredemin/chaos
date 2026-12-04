# Решения — gameplay

- **GAME-D001 (ACCEPTED, реализовано)**: reusable LockSystem/OpenableSystem/HiddenSystem вместо отдельных правил каждой двери/контейнера; ключ по keyId, одноразовое содержимое контейнера отдельно от unlock. Hidden door до reveal выглядит и ведёт себя как стена, MapVisualSystem меняет реальные tiles. Debug не даёт AI скрытого знания.
- **GAME-D002 (ACCEPTED, реализовано)**: gameplay `canStepTo/canStepOn` отделено от AI hazard policy. Нельзя исправлять AI slot путём физического запрета клетки для человека.
- **GAME-D003 (ACCEPTED, реализовано)**: анимации и быстрый режим не меняют gameplay; callback завершается ровно один раз; watchdog диагностирует зависания, не заменяет корректный flow.

См. [GAMEPLAY](../architecture/GAMEPLAY.md), [OVERVIEW](../architecture/OVERVIEW.md).
