# Архитектура игры

## Назначение игры

Chaos — браузерная пошаговая тактическая игра на JavaScript/Phaser. Волшебники призывают существ, колдуют, передвигаются, атакуют, обороняются и используют предметы. Карты — dungeon из комнат, узких коридоров, дверей, альковов и ниш; бывают ручные (Tiled) и процедурные. Есть режим игры человек против AI, несколько игроков, полностью компьютерная партия; независимые существа/фракции. Стандартная цель — победить остальных игроков. Сложные skirmish и campaign сценарии с ритуалами, загадками, ключами, особыми условиями победы — направление дальнейшего развития.

Ключевые ресурсы: HP, strength, defense, move, abilityPoints, attackPoints, attackCost, mana, manaIncome, manaUpkeep; есть inventory, состояния/бафы/инфекция, невидимость, Fog of War. Конкретные значения задаются `Html/configs.js`, runtime-значения могут отличаться от base config (потраченные очки, трансформации, состояния). Не путать `features.move` с `config.features.move` (базовый бюджет для оценки ETA и т.д.).

Разработка ориентирована на расширяемые gameplay primitives и единые механизмы, а не hardcode каждой разновидности объекта. AI должен эффективно противостоять человеку, не эксплуатировать только конкретную текущую версию чужого AI. Главная текущая задача — качественный Graph S1 поверх общего тактического ядра.

## Запуск и структура репозитория

Проект — classic-script JS: нет обязательного npm build, ES modules/bundler не используются. Phaser хранится локально `Html/phaser.min.js`. `index.html` — entry point и манифест порядка загрузки JS. Открывать игру через локальный HTTP сервер/существующий способ запуска пользователя, а не полагаться на `file://` (assets/XHR). Например, из корня `python -m http.server 8000`, затем `http://localhost:8000/`. Это пример для разработки, не новое требование проекта.

```text
chaos/
  index.html                глобальная игровая логика и script manifest
  README.md
  AGENTS.md / docs/          база знаний и правила работы
  Html/
    bootscene.js  startscene.js  gamescene.js  uiscene.js
    configs.js  baseunit.js  unit.js  player.js
    abilities.js  spell.js  magicbook.js  unitstate.js  features.js
    entity.js  entityfeatures.js  item.js  spawner.js  spawneffects.js
    ui.js  bottombar.js  animation.js  shader.js  mapvisualsystem.js
    scenarioevents.js  flowwatchdog.js
    mapgenerator.js         production facade v5.7
    mapgenerator_old.js     старый генератор, не основная реализация
    autotilerules.js
    mapgeneration/          геометрия, layout, autotiling, content
    maptemplates/           skirmish_arena.js, skirmish_arena.json
    aicontrol/              вся актуальная AI-подсистема
    phaser.min.js
  maps/                    arena.json, cellar.json, dungeon.json, test.json
  img/                     sprites, tiles, fonts, map assets
  tests/                   автономные Node .test.js
```

Скрипты используют глобальные `map`, `wallsLayer`, `groundLayer`, `players`, `units`, `entities`, `playerInd`, `gameSettings`, `gameScene`, `uiScene` и др. Это существенно для тестов, сохранений, перезапуска сцены и порядка зависимостей. Не переносить один класс в модуль с собственной копией globals без адаптации. Добавленный JS подключать в `index.html` раньше его потребителей. Не трогать minified Phaser и изображения, если задача не требует этого.

## Сцены, старт и игровой цикл

| Файл | Ключевые функции / ответственность |
|---|---|
| `bootscene.js` | `BootScene.preload/create`: загрузка ресурсов и стартового интерфейса |
| `startscene.js` | `StartScene.showStartMenu`, `selectMap`, `showSettingsMenu`, `createPlayersMenu`, `selectPlayers`, `setPalyersSetting`, `startGame`, `continueGame`; параметры карты и human/computer/off |
| `gamescene.js` | `GameScene.create(data)`, `generateMap`, `initMap`, `initNewGame`, `loadFromSave`, `loadMapFromSave`, `_pickSpreadPositions`, `initSpells`; тайлы/коллизии, создание и восстановление игроков/сущностей, подключение AI, UI и overlays |
| `uiscene.js` | `UIScene.create/update`, переходы ходов, экранные UI элементы; запускает первый `startTurn()` |
| `player.js` | `Player.startTurn`, `processRecover`, `consumeResources`, `startControl`, `addWizard/addUnit/removeUnit/killUnits`; `setupPlayerAI`, независимые фракции, fog |
| `index.html` | `startTurn`, `endTurn`, `moveEntites`, `onEndTurn`, `buildGameSave`, `saveGame`, глобальные функции выбора/видимости/LOS/resize |

Упрощённый pipeline:

```text
BootScene -> StartScene (map/settings/players)
 -> GameScene.create(data) -> generate/initMap или loadFromSave
 -> initNewGame/setupPlayerAI/units/entities/spells/fog -> UIScene.create
 -> startTurn()
    -> saveGame() (обычный режим)
    -> beginRound при playerInd==0, пропуск пустого игрока, проверка победы
    -> ScenarioEvents.beginTurn
    -> обновление видимости, pointerBlocked, human transition или сразу Player.startTurn
 -> Player: ресурсы/восстановление/старт управления
    -> Human UI ИЛИ AIControl.startTurn -> planning -> pass/step -> actions
 -> endTurn() -> ScenarioEvents.endTurn -> следующий игрок
    -> если последний: ScenarioEvents.endRound -> moveEntites()
       -> Entity.makeMove/endMove для объектов мира, затем playerInd=0 -> startTurn()
```

Фактические переходы распределены между callbacks и `setTimeout(...,1)`. Не считать Phaser.update единственным игровым циклом. В частности `Unit.onCallback()` после физического шага/действия возвращает управление AI; продолжение macro-MOVE должно быть до нового тактического plan. `Entity.makeMove/endMove` — отдельная фаза мира, распространение огня и другие эффекты. `shouldShowActionAnimation()` и `gameSettings.showEnemyMoves` управляют визуализацией, не должны менять результат боя. В быстром режиме часть объектов скрывается и callbacks исполняются без обычных анимаций. `pointerBlocked`, `selectedUnit`, `userInteractionScenario` — важные части интерактивного состояния.

Победа в обычной игре проверяется в `startTurn()` по отсутствию юнитов других игроков. В T2.1 отдельный критерий турнира: последний живой wizard среди обычных игроков, без учёта независимых фракций и оставшихся армий. `moveEntites` — реальное историческое написание. T1: GameRunController.beginTurn() пропускает startTurn только на boundary до save/round/turn/recovery/planning, либо удерживает его в PAUSED; resume запускает следующий ход ровно один раз. World phase заканчивается до pause. endPlayerTurn/endWorld проверяют фазу, scheduleEndTurn фиксирует scene и turnToken, отменяет старый timer на shutdown. T2 использует тот же boundary: AITournamentRunner.onBoundary() до autosave/round start, intercept terminal wizard survivors/round limit: 1 wizard — win, 0 — draw, 2+ — continue до лимита. Проверка на safe boundary (после завершения текущего хода/world phase), раньше round limit; обычную победу не изменяет. GameScene/UIScene заново запускаются с token (generation/game number), stop вне callback stack, отмена AsyncGuard/endTimer, удаление resize/keydown, resetMatchState очищает ссылки/IDs, ScenarioEvents/topology/AI diagnostic caches; Phaser scene shutdown обслуживает scene-owned timers/tweens. Статическая карта повторно загружается из Tiled cache, случайная — из initial save. Blank wall tile index -1 при load считается пустым, как null. Ordinary scene start передаёт {} явно, чтобы Phaser не переиспользовал stale settings.data. Watchdog startup phase и async timeout/error останавливают серию, не засчитывая техническую ошибку как draw. См. UI_AND_DEBUG/EXP-018.

## Сохранения и надёжность

`index.html:buildGameSave(trace=false)` строит plain JSON: selectedMap, spellDistrib, magicPoints, showEnemyMoves, fogOfWar, rules, playerInd, players (control, независимость, strategicPlanner, graphS1, fog), units, entities, savedMap. Random map сохраняет ground/walls/objects/metadata; trace=true сохраняет геометрию также для handmade. `saveGame()` пишет в `localStorage["savedGame"]`. Это делается каждый `startTurn()`. `GameScene.loadFromSave/loadMapFromSave` восстанавливают состояние и связывают ID с объектами. Graph `exportState/restoreState` версия 2; не все ephemeral кэши сериализуются. Не путать текущий runtime order и lastDecision. Обычный save может не содержать все диагностические детали. Trace checkpoints не должны писать localStorage.

Резервная копия сохранения в консоли браузера (раньше применялось перед autotile/AI тестами):

```js
localStorage.setItem('savedGame_backup', localStorage.getItem('savedGame'));
// Для восстановления (если backup существует):
localStorage.setItem('savedGame', localStorage.getItem('savedGame_backup'));
location.reload();
```

`flowwatchdog.js`: `GameFlowWatchdog` (phase begin/end, `touch`, `wait/done`, `check`, `buildSnapshot`, `getLastStall`), `AsyncGuard` (wrap/reset/pause). Для зависания изучить последний phase/unit/stage и callback. T1: GameFlowWatchdog.setPaused и AsyncGuard.pauseAll/resetAll только на настоящей PAUSED, pending контролируется обычно; visibilitychange не возобновляет guards во время PAUSED. Detach отменяет активные AsyncGuard wrappers и scheduler timer. T2.4: DeveloperTools controls diagnostic watchdog timer/ring/snapshot; при OFF AsyncGuard callbacks, recovery, cancellation и visibility safety остаются активны. Не «лечить» timeout отключением AsyncGuard. См. UI_AND_DEBUG. Перезапуск турнира должен очистить старые таймеры, subscriptions, caches, Scene state, global references и watchdog; не допускать вызова старого `endTurn()` в новой партии. Не перезаписывать сохранение обычной игры турнирными autosaves.

Подробнее: [GAMEPLAY](GAMEPLAY.md), [MAP_GENERATION](MAP_GENERATION.md), [SCENARIOS](SCENARIOS.md), [AI_CORE](AI_CORE.md).
