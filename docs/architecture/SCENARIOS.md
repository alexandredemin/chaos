# Сценарии и независимые фракции

`Html/scenarioevents.js`: `ScenarioEventBus`, глобальный `ScenarioEvents`; `on/once/off/clear/emit/emitEntityAction`, `setMapMetadata/getRoomAt/getZoneAt/getSerializableMapMetadata`, `emitUnitPositionChange`, `beginRound/endRound/beginTurn/endTurn`. События отражают фактические действия мира и используются AI Trace. Событие не равно обработчику правил.

`player.js`: независимые logical players (`__independent__:...`), `createIndependentPlayer`, `getIndependentPlayer`, `ensureIndependentPlayer`, `createIndependentUnit`, `setupPlayerAI`. `MonsterSpawner` и контейнеры создают независимых существ, не обычные wizard armies. Их AI — [AI_CORE](AI_CORE.md).

Реализованы gameplay primitives и событийная инфраструктура. Полная система Scenario Rules и campaign в текущем архиве не подтверждена; это не действующие API. Будущее развитие — [решения](../decisions/SCENARIOS.md) и [IDEAS](../planning/IDEAS.md).
