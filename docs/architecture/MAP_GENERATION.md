# Генерация карт v5.7

## Генератор карт v5.7

Важно различать **ZoneGraphSpec генератора** (план зон и связей для построения dungeon) и **AITopologyGraph** (комнаты/регионы фактически получившейся карты для AI). Это разные уровни. У генератора зона может содержать несколько BSP комнат, у AI вершинами служат отдельные физические комнаты, а коридор — связь/прикреплённая территория.

### Production pipeline и файлы

`Html/mapgenerator.js` — facade `MapGenerator.generate()`, сохраняющая контракт `{width,height,ground,walls,objects,metadata}`. Старый монолит оставлен как `mapgenerator_old.js`, не использовать его для новой логики.

```text
MapGenerator._buildGeometryConfig()
 -> ZoneGraphMapGenerator / ZoneGraphSpec / layout planner
 -> DungeonGenerator: геометрия зон, BSP комнаты, gates, corridor routing, loops
 -> DungeonPortalBuilder.build: реальные точки установки дверей
 -> _assignSkirmishHiddenPortals: скрытые проходы
 -> MapAutotiler.build: semantic floor/rock -> tile arrays
 -> MapContentGenerator.generate: starts, doors, loot, containers, keys, monsters
 -> GameScene.initMap/initNewGame + ScenarioEvents metadata
```

| Путь в `Html/mapgeneration/` | Назначение |
|---|---|
| `zonegraph.js` | `RectGeometry`, `GridAllocator`, `ZoneGraphSpecValidator`, `RNG`, `ZoneGraphSpec`, `ZoneLayout`, planners layout; валидация IDs/edges, min sizes, weights, shared boundaries, manual/auto embedding |
| `dungeongenerator.js` | `DungeonGenerator`, `ZoneGraphMapGenerator`, `DungeonPortalBuilder`; seed-based carving, комнаты, связи, gates, alcoves/niches, валидация |
| `mapgenerationconfig.js` | `MAP_GENERATION_CONFIG`, общие defaults для геометрии, layout, content, skirmish; не разбрасывать magic constants по коду |
| `mapautotiler.js` | `MapAutotiler`: floor/rock/wall, 3×3 patterns, правила wall/door, готовые Ground/Walls |
| `mapcontentgenerator.js` | `MapContentGenerator`: `generate`, `_createDoors`, `_generateStartPositions`, items/chests/wardrobes, special content, ключи, guards/spawners, `_validate` |

`Html/maptemplates/skirmish_arena.js/.json` — шаблон skirmish. Layout определяется универсальным ZoneGraphSpec, поддерживает ручной и автоматический вариант. `metadata` содержит seed, zoneGraphSpec, zoneLayout, zones, edges, rooms, gates, portals, alcoves, generationStats/tests/contentStats; сохранение метаданных важно для AI, диагностики, дальнейшей сценарной системы.

Основные правила: универсальный ZoneGraphSpec; BSP для обычных комнат, special из BSP leaf; явные gates; loops после связности; alcoves перед niches; двери в проёмах; lock/key и hidden portals обрабатываются на этапе content. Не менять autotiling ради AI. История и ограничения — [MAP_GENERATION decisions](../decisions/MAP_GENERATION.md).
