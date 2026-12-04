# Решения — генерация

- **MAP-D001 (ACCEPTED, реализовано v5.7)**: вместо жёсткой иерархии зон универсальный ZoneGraphSpec; явные gates устранили изолированную нижнюю зону (20×20 seed1). Центральная арена и 8 perimeter slots в соответствующем layout, не универсальная константа. Special выбирается из BSP leaf; не заранее жёстко отрезанная зона. Не путать с AI graph.
- **MAP-D002 (ACCEPTED, реализовано)**: диагональные контакты комнат/коридоров запрещены ради autotiling; ортогональный коридор вдоль внешней стены допустим (v4.6). Loops после базовой связности; слишком строгий min-new-corridor ограничивал число циклов, разрешены короткие связи между уже соседними комнатами. Высокий loopRatio может давать параллельные коридоры.
- **MAP-D003 (ACCEPTED, реализовано)**: alcoves 2×2/3×3 и niches — сначала поиск свободной скалы, затем tunnel, после loops; alcoves перед niches, допустимы около границ и внутри special. Длинный tunnel — двери на входе и у alcove; короткий 0–1 — одна, избегать DD. Точный порог в DungeonPortalBuilder. Дверь в wall opening, не внутри комнаты и не на каждом corridor crossing. Lock на special; ключ доступен вне запертой комнаты. Hidden portals по seed, длинный tunnel скрывается у внешнего входа.
- **MAP-D004 (ACCEPTED, реализовано)**: production facade + отдельные geometry/autotiling/content, сохранять contract и metadata. Существующий rule-based autotiling оставить; connection-based обсуждался, но не утверждён как замена. Reveal меняет collision/tiles, не только visibility sprite.

См. [MAP_GENERATION](../architecture/MAP_GENERATION.md).
