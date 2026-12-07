# Roadmap

Рабочий порядок: S1.6 (AI-048, реализовано, игровой тест открыт) → общие WIZARDLESS/CLEANUP (AI-047) → T1 (AI-044) → T2 (AI-045) → отдельный Graph S2 Moving Frontier (AI-049, D013) → экспериментальное сравнение и настройка (AI-046). Defensive slots (AI-042), summon reservation (AI-043), tactical HOLD (AI-050) остаются открытыми задачами. Graph S1.0–1.6 реализован; история в decisions. S2 не смешивать с S1 до независимого сравнения.

## Согласованный roadmap T1 — AI Game Control

В базе 0beaa29 не реализовано. Перед следующим патчем проверять текущую ветку.

###1. Меню до начала партии

Пользователь **не хочет** смешивать human/computer/off и Legacy/Graph в одном списке. Два независимых селектора в строке player: сначала control; если computer, справа отображается тип AI (Legacy/Graph), для human/off селектор скрыт. При Computer->Human->Computer сохранить выбор. Стилистика существующего меню, `MenuItem` BitmapText циклически переключает варианты; для двух planners не нужен тяжёлый dropdown. Небольшой специализированный `PlayersMenu` или дополнительный элемент, не усложнять generic Menu без нужды. `StartScene.createPlayersMenu`, `setPalyersSetting`, `playersSettings` separate `strategicPlanner`, `GameScene.initNewGame/setupPlayerAI` устанавливает выбранный planner **до первого хода**. Strategy Monitor остаётся live switch. Save per-player planner уже существует, проверить load/default/fallback. Обычное меню не должно показывать tournament по умолчанию.

###2. F10 pause — упрощённый вариант, принятый пользователем

Без отдельной Game Control панели, без Next turn/Next round в первой версии. F10 -> текущий компьютер завершает свой игровой ход -> следующий не начинается. Повторный F10 продолжает; если запрос отменён до boundary, не останавливать. Маленькая надпись `PAUSE REQUESTED` (pending) / `PAUSE` в углу, убрать при resume. Вариант реализации: `GameRunController` states RUNNING/PAUSE_REQUESTED/PAUSED, gating в `index.html:startTurn` (на безопасной границе, до мутаций/планирования следующего хода), не `scene.pause` как единственный механизм. Завершить также world entity phase если выполняется. F10 независимо от F9 visible; защититься от repeat, input/browser conflict, двойного старта/старых callbacks. Не блокировать camera, F8/F9 diagnostics, snapshot/trace, overlay brackets, AI type selection. В fast mode для pause желательно показать актуальные units без нарушения fog и после resume вернуть прежний show behavior. Suspend watchdog only while paused, not false stall. Scene shutdown/victory cleanup. Start paused не обязателен; не добавлять лишний menu/step controls без необходимости.

## Согласованный roadmap T2 — AI Tournament

Назначение: реальные быстрые игры Graph vs Legacy (или разные конфигурации Graph) по существующему движку, не новый headless simulator. Пользователь хочет видеть итоговое распределение побед/поражений, а также наблюдать одиночную игру. Developer-only: F2 в StartScene включает скрытый Developer Mode, появляется `AI Tournament` после выбора карты/игроков, доступен когда все активные players computer. Обычное меню и pipeline сохранить. Это предпочтительнее отдельной html страницы с дублированием startup или публичного режима.

Настройки: number games (например 10/20/50/100/200/500), max rounds (default 300), paired games/swap AI, fast mode true, detailed trace OFF по умолчанию. Остальные map/settings/magicPoints/spells/FOW/rules берутся из обычного меню. Первая версия ориентирована на 2 wizard duel; 3/4-player rotations позже, проверять independent factions victory.

**Парные игры:** 100 игр = 50 initial states, каждое дважды; сохранить plain initial `buildGameSave()` в памяти **до первого хода**, A: P1 Graph P2 Legacy, B: тот же initial map/positions/spells/entities/order of player turns, swap only planner assignments. Не копировать state после первой партии как старт второй. Это снижает влияние стартовой позиции, первого хода, random spell distribution; боевые RNG могут различаться, полноценный seeded replay не нужен для v1. Новый seed для следующей пары. Проверить, что save/load действительно восстанавливает всё существенное для fairness (initial state, resets, IDs, player index, wizard plannedSpell etc.). Если парный режим технически невозможен с текущим save, явно объяснить, не выдавать независимые игры за парные.

`AITournamentRunner` поверх `GameScene/UIScene`, intercept штатного результата `startTurn`/victory или round limit. Записать winner planner, players, map seed/pair ID, rounds, durationMs, status (completed/draw/error/stopped), при необходимости reason. Корректно завершить/очистить старые scenes/timers/caches/events/watchdog/recorder; перезапустить следующую игру. Идентификатор run/guard от stale callbacks, лимит round для вечной обороны. Watchdog stall — отдельная ошибка, не draw или win. Stop сохраняет результаты уже законченных игр, текущую незаконченной не считать поражением.

Fast mode: show animations off, autosave off (не перезаписывать обычный localStorage savedGame), verbose console off, overlays off, trace off, watchdog on. **Правила игры и AI calculations одинаковы**. Начать с нескольких партий для проверки cleanup, затем сотни. Не пытаться сразу вынести все Phaser dependencies в Node. Не обещать высокую скорость до измерений.

Progress panel во время серии: completed/total, wins per planner, draws, errors, current game/round, stop, export. Отчёт CSV/JSON: per-game rows, aggregate win/draw/error, win rate excluding draws clearly labelled, average rounds/duration. Не смешивать ошибки с ничьими. В дальнейшем парный анализ и доверительные интервалы, сравнение maps/sizes/params, operations success/abort/assembly losses. Не выдавать mockup за реальные результаты. Текущего benchmark ещё нет.
