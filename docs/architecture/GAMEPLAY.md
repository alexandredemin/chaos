# Игровые объекты и контракты

## Gameplay model: Unit, Entity, Ability, Spell

| Файл | Классы и роль |
|---|---|
| `configs.js` | `unitConfigs`, `entityConfigs`, `spellConfigs`, `itemConfigs`, конфигурации abilities; базовые значения, sprite/animation, cost и признаки иммунитета. Центральный источник характеристик |
| `baseunit.js` | `BaseUnit`: Phaser объект, `setMapPosition`, `setPositionFromMap`, позиционирование/глубина. Координаты mapX/mapY — клетки; экранные/world — другая система |
| `unit.js` | `Unit extends BaseUnit`: `serialize/deserialize`, `moveTo`, `stepTo`, `canStepTo`, `atackTo`, `canAtackTo`, `processEntityStepOut`, `processBeforeEntityStepIn`, `processEntityStepIn`, `endStep`, `getCurrentFeatures`, `recover`, `addState/removeState`, `startAbility/endAbility/stopAbility`, `die/onCallback`, inventory |
| `abilities.js` | `UnitAbility`, `ConjureAbility`, `FireAbility`, `GasAbility`, `WebAbility`, `JumpAbility`, `SearchAbility`, `UseAbility`, `PickUpAbility`, `InventoryAbility`; `start/stop/setTarget/setPlace`; действие, расход ресурсов, async completion |
| `spell.js` | `Spell`, `SummonSpell`, `SelfSpell`, `UnitSpell`, `EntitySpell`, `AtackSpell`, `AtackPlaceSpell`; выбор/валидация цели, cast, success/failure callback, призыв |
| `unitstate.js` | `UnitState`, `InfectedState`, `GiganticState`, `StrengthState`, `DefenseState`, `SpeedState`, `InvisibleState`; эффекты, восстановление, runtime модификации, сериализация |
| `features.js` | `AtackFeature`, `InfectiousAtack` — дополнительные механизмы атаки |
| `entity.js` | `Entity`, `WebEntity`, `FireEntity`, `GlueBlobEntity`, `PentagramEntity`, `FrogEntity`, `DoorEntity`, `MonsterGeneratorEntity`, `MushroomEntity`; `evaluateStep`, `canStepOn` (где определён), `onBeforeStepIn/onStepIn/onStepOut`, `makeMove`, `canUse/use`, `getEntitiesAtMap`, serialize |
| `entityfeatures.js` | `LockSystem`, `OpenableSystem`, `HiddenSystem`, `playEntityVisualTransition`; reusable lock/open/hidden states |
| `item.js` | `Item`, `ItemEntity`, `ContainerEntity`, `createItemData`, ground stack, inventory, открытие и spill, spawn из контейнеров |
| `spawner.js` | `MonsterSpawner.spawn/createSpawnBatch/getAvailableSpawnCells`, independent faction creation, AI behavior config |
| `spawneffects.js` | `MonsterSpawnAnimator`: визуальное появление группы |
| `animation.js` | `LossesAnimationManager`, `HitAnimation`, `DamageAnimation`, `DisappearanceAnimation`, `PortalAnimation`, `ThrowSpellAnimation`, `FireballAnimation`, `GasAnimation`, `LightningAnimation`, `JumpAnimation` |

Важные контракты:

- `Unit.features` хранит runtime state, в т.ч. items. `getCurrentFeatures()` учитывает действующие эффекты. Не менять base config при действиях. Inventory обычно сериализуется как `{configName,params}`; пользоваться методами Unit/Item, а не копировать случайные поля вручную.
- `Unit.stepTo` -> exit hooks старой клетки -> pre-entry новой -> физический шаг -> entry hooks -> callback. Door может автоматически открыться перед шагом; Web/Glue замедляют движение, Fire наносит entry damage, состояния/предметы влияют на игровые ресурсы. AI cost должен соответствовать этой семантике.
- Игровая `canStepTo/canStepOn` и AI `AICellPolicy.assess` — не одно и то же. AI может отказаться от опасной клетки, которую человек вправе посетить. Сохранять игровой контракт, а не запрещать Web физически ради guard slot.
- `SummonSpell` выбирает `selectFreeAdjacentPlaces(wizard.mapX,wizard.mapY)`, фильтрует `canSummonAt`; при отсутствии места не призывает, `stop(false)`. AI `selectSummonPlace` выбирает случайный элемент допустимого списка. В текущей версии нет гарантированного резерва клеток или специального summon yield. Нельзя считать, что просто отсутствие стены означает место для призыва: важны сущности и проверки конкретного заклинания.
- `AIControl.stepWizard()` отличается от `stepUnit()` для обычных бойцов: отдельная политика plannedSpell, случайный выбор summon среди доступных с проверкой mana/upkeep, pentagram и т.д. Не подключать к strategic allocator автоматически без обсуждения. При анализе отсутствия призыва проверять mana, AP, запас заклинаний, `spellFailed`, plannedSpell, upkeep/expectedIncome, `canSummonAt`.
- Runtime анимация не является доказательством выполнения логического действия. Любой success/failure path обязан завершать соответствующий async lock/callback ровно один раз; избегать двойного `pass()` и потерянного callback.

### Locks, containers, hidden passages

Логика объектов строится на reusable features. `features.lock` содержит, в частности, locked/type/keyId/consumeKey (сверять config). `LockSystem.getLock/isLocked/findKey/canUnlock/prepareUnlock/commitUnlock` — общий слой дверей и контейнеров; `unlockByScenario` предусмотрен для событийного управления. `OpenableSystem` определяет closeMode и автоматическое закрытие. Ключ — предмет с идентификатором, а не отдельная дверь под каждый key. Закрытая дверь блокирует LOS, locked без ключа может вернуть `evaluateStep=false`, что делает маршрут недоступным для AI.

Контейнеры: low chest может быть проходим, wardrobe — блокировать. `ContainerEntity.processFirstOpen()` — одноразовое содержимое/spill/монстры, не смешивать с универсальным unlock. `prepareFirstOpenMonsterSpawn/spawnPreparedMonsters` и `MonsterSpawner` обрабатывают спавн. `getGroundItemEntityAtMap` и ground-stack — источник предметов на клетке.

`HiddenSystem` реализован; `SearchAbility` раскрывает скрытые сущности по searchPower/difficulty и допустимым клеткам. Скрытый дверной проём визуально и по коллизии соответствует стене до reveal. `DoorEntity.syncHiddenTilePatch/onHiddenRevealed` и `MapVisualSystem.applyPatch` обновляют wall/top/overlay, не только sprite.visible. Gameplay hidden и Fog of War/invisible — разные вещи. Debug overlay скрытых дверей не должен предоставлять AI скрытое знание. Ранее пользователь подтвердил, что скрытые двери работают.

## P1 — Animation Lifecycle Correctness

`AnimationLifecycle` (в `animation.js`) — runtime-владелец временных эффектов. Одна последовательность потерь создаёт только текущий эффект Hit → Damage → Disappearance; предыдущий уничтожается прежде, чем начинается следующий. `LossesAnimationManager` применяет lethal outcome ровно один раз после завершения визуального ряда (или обычного timeout), затем вызывает прежний gameplay callback. Прерывание/остановка сцены не продолжает действие.

Portal, Throw, Fireball, Jump, Lightning уничтожают sprite/image/graphics, связанные tweens, particle manager и emitter; несохранённый RenderTexture попадания тоже уничтожается. GAS сохраняет одну прежнюю сценовую точку привязки и уничтожает каждую временную систему частиц. Неиспользуемый scene-global Fireball удалён. Нет pool и static current animation. Общие определения explosion/portal регистрируются один раз. Camera follow снимается только если камера всё ещё привязана к эффекту.

Normal completion отложен на microtask, чтобы Phaser 3.55.2 закончил текущую итерацию обновления; освобождение ресурсов предшествует gameplay callback. Scene shutdown/destroy и cancellation AsyncGuard отменяют активные эффекты без новых действий; timeout при Tournament остаётся ошибкой серии, в обычной игре восстанавливает callback. Это runtime, не DeveloperTools; fast path без графики, RNG и правила не изменены.

См. [решения](../decisions/GAMEPLAY.md) и [инварианты](../development/INVARIANTS.md).

### TC3: movement cost
Unit.stepTo списывает ровно 1 MOVE после успешных before-step-in hooks; обычные сущности не создают дополнительного расхода. evaluateStep — AI route heuristic (0 для обычной сущности, false для запрета, numeric delay только при реальном препятствии); fire entry damage — отдельный hazard. Door opening/unlock не оплачиваются MOVE отдельно. Monster generator stepCost в старых saves не интерпретируется как расход: passable=true -> 0 extra, false -> blocker. processEntityStepOut обрабатывает все sync-success hooks, а не первый; trap в стеке с обычным предметом не пропускается. Animated Glue escape ждёт LossesAnimation callback как Web; оба режима заканчивают попытку без displacement. Урон, шанс escape, иммунитеты и правила боя не изменялись.
