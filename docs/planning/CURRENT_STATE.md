# Текущий срез — Tactical Correctness / S1.7.4b frozen strategic baseline

База T1: `chaos(20261216-201820).zip`, HEAD `666ffbb` (S1.7.4b). По ручным наблюдениям S1.6 захватывал зоны без продолжения, общая assembly вызывала обратное движение передовых групп. D014/D015.

## Сейчас

Пять planner IDs: `legacy`, `graph` (S1.6, прежний allocator/assembly), `graph17` (S1.7.3a.1, save version3), `graph173b` (S1.7.4a заменяет S1.7.3b, save version4), `graph174b` (S1.7.4b Unlimited HOLD, save version5). Выбор в PlayerSettingsMenu до старта, F9/F8 live switch; предыдущие стратегии сохранены. S1.7.1 evaluator + S1.7.2 portfolio transition/future, combat bonuses, one TF per source HOLD, local GUARD groups, coordinated ETA contact, CAPTURE закрепление с reserved slot, CLEANUP, CONTESTED, release loss; no common rally. Default 2+2, кроме `graph174b` (2 operations, unlimited HOLD). См. [AI_GRAPH17](../architecture/AI_GRAPH17.md), [AI_POSITION](../architecture/AI_POSITION.md), EXP-010. Автоматические тесты Node и mock UI, не полноценная Phaser игра.

S1.7.3a (AI-054, D016, CORE-D008): Graph17 HOLD balanced без изменения HOLD logic, shared Beam/Macro move history, persistent CONTESTED, ETA-discounted zone threats и timely garrison. 12 Node suites; новая manual Phaser проверка ещё нужна. [AI_GRAPH17](../architecture/AI_GRAPH17.md), [AI_CORE](../architecture/AI_CORE.md), EXP-011.

S1.7.3a.1 (AI-056, D018, CORE-D009, EXP-012): tactical safety (GAS/forced progress/ability history/JUMP; WEB reset сохранён), Unified Wizard Defense NORMAL/PREALERT/INTERCEPT, домашняя зона без HOLD slot, динамический GUARD минимум и reliable position control, F9/trace. 13 Node suites; ручная Phaser игра не запускалась.

S1.7.3b (AI-055, D017/D019, EXP-013): actual vs projected territory control, forecast enemy arrivals/losses, REINFORCE_ZONE, shared four-state portfolio, conscious defense vs counterattack, no automatic extra contested aid, stable ties, GUARD one-turn lookahead, diagnostics and independent save. 14 Node suites; ручная Phaser игра не запускалась.

S1.7.4a (AI-058, D020, EXP-014): coordinated route contacts, synchronize objective arrival, exact minimum HOLD/GUARD rosters, same historical registry/save, diagnostics. 14 Node suites (extended Graph173b); approximate replay of six prior states still selected HOLD, no full new game. No changes to score, threat or 2+2.

S1.7.4b (AI-059, D021, EXP-015): отдельный эксперимент без HOLD/CAPTURE cap, 4a контроль. Добавлена диагностика числа проверенных портфелей и времени перебора. Approximate replay seven states from trace 1797280480201: на раунде25 retained Z2+Z5+Z10 вместо Z5+Z10; в остальных шести решения совпали. Полноценная Phaser игра не запускалась.

T1 (AI-044, INF-D003): GameRunController, Pause/F10 на safe boundary до следующего startTurn, включая завершение world phase; свободная камера, read-only inspection (F7 запрещён), watchdog pause/resume, tokenized scheduler, PlayersMenu control/planner. Стратегические алгоритмы, тактический policy и save schema не менялись.

T1 post-fix (EXP-017): GAS lethal fast path вызывал `this.target.die()` вместо `target.die()`; ошибка старше T1, исправлена без изменения AI/gameplay policy. См. `gas_ability.test.js`.

T2 (AI-045, INF-D004, EXP-018): F2 Developer Mode на странице выбора игроков, AI Tournament для all-computer, 1–500 games, round limit, fast mode, optional paired duels, progress, stop/export JSON/CSV. Новая игра использует GameScene/UIScene; парный старт восстанавливает снимок до первого хода и проверяет его до запуска, меняются только planner assignments. Ошибка/timeout/stall завершает серию и сохраняет результаты, не считается draw. T1 UI: Pause появляется только после F10, ширина PlayersMenu увеличена. 17 Node suites; lifecycle fixtures с production map/save/load и stub Phaser. Пользователь подтвердил запуск и работу T2 в браузере, но сообщил о большом числе ничьих по round limit. T2.1 (INF-D006, EXP-019): last surviving player wizard wins, no surviving wizards draw, independent factions/remaining armies не учитываются при определении победителя турнира. Обычная игра по-прежнему требует уничтожения всех чужих юнитов. Новый критерий записывается в отчёты.

T2.2/T2.3 (INF-D007, EXP-020, base 7e3836f): компактный PlayersMenu, optional Player Settings с сохранением planner по слоту, developer tournament только на второй странице. Отдельный collector/view `aitournamenttelemetry.js`: snapshots round0/после world phase/partial final, два Canvas графика count/strength, losses/summon counters, wizard HP и combat activity без trace, per-game aggregate JSON/CSV, optional latest round history. 18 Node suites; реальный browser smoke и оценка throughput открыты. T2.3.1/T2.3.2 (INF-D008, EXP-021): opt-in автоматический trace archive по партиям, выбор каналов и cap, итоговые проценты/средние и online average dynamics. T2.4 (INF-D009, EXP-022): единый DeveloperTools (F2 session mode, default OFF, available=false для release), отдельные DevConsole/DevGameControl, centralized scene/keyboard/tournament hooks, watchdog diagnostics opt-in; AsyncGuard и core GameRunController остаются runtime. Исправлен folder picker (видимая диагностика, независимый Choose folder). S1.7.4b и tactical policy не изменены.

Tactical Correctness (AI-061, CORE-D010, EXP-023): точные MOVE/JUMP effects Web/Glue, явный ESCAPE без displacement, согласованный local path и enemy mobility, special action flag до конца player turn, после него нет Forced Progress и voluntary traffic override, сравнение ROOT/score; расширенный opt-in Tactics trace с альтернативами и actual action result. T2.4 пользователь подтвердил работу инструмента/выгрузки. 21 Node suite; реальный Phaser playthrough и A/B ещё открыты. Стратегия S1.7.4b, tactical coefficients, tournament и gameplay rules неизменны.

TC2 (AI-042, CORE-D011, EXP-025): declarative movementTrap, optional immunity, safe-first Traffic yield/requests, defensive slot/assembly suitability и revalidation, safe fallback без фиктивного assignment; interrupted MOVE trace до turn boundary. S1.7.4b frozen (только shared cell eligibility/capacity), no score/weights/scheduler changes. 21 Node suites с расширенными targeted fixtures; Phaser/tournament validation открыт.

P1 — Animation Lifecycle Correctness (INF-D010, PERF-001, EXP-026): после замеров пользователя исправлены lifetime одноразовых эффектов, lazy sequential losses, cleanup tweens/particles/render textures, safety on timeout and scene shutdown. Сохранены gameplay callback и AI; 22 Node suites, включая новую Phaser API fixture. Реальные FPS/heap/scene object counts после патча пока не измерены.

TC3 (AI-062, CORE-D012, EXP-027): exact physical MOVE vs weighted global route. Door/ordinary passable extra=0, impassable blocker; shared legal edge, actual occupancy, trap endpoint/escape, Threat/HOLD coverage, Speed/cache/JUMP, route diagnostics. Stacked exit hooks and animated Glue callback corrected. All 22 Node suites + independent randomized route oracles; checkpoint replay successful, browser validation open. S1.7.4b strategy frozen.

## Далее

- T2.4 базовая выгрузка подтверждена пользователем; дополнительных улучшений Tournament пока не планировать; сравнивать только результаты с одинаковым victoryCondition. AI Benchmark (AI-057, equal decks, fixed summon sequence; позже fixed army/scripted reinforcements) по отдельному согласованию. Сейчас обычные случайные колоды и выбор заклинаний сохранены; paired starts — часть T2. WIZARDLESS/CLEANUP (AI-047) остаётся open для обычной игры и multiplayer; не блокирует дуэльный wizard-victory benchmark.
- S1.7.4b — frozen strategic baseline. AI-060 (Adaptive Offensive Operations, в том числе SUPPORT) только отдельный эксперимент после Tournament & Benchmark. Не менять score/лимиты сейчас.
- Повторить замеры P1 на границах раундов 28/52/97 и проверить все типы визуальных эффектов, включая GAS, JUMP, portal, смерть и Restart.
- Проверить TC1/TC2/TC3 в реальных боях и нескольких tournament traces: Web/Glue/traffic, GUARD/HOLD slot, attack→retreat, action_result/forcedProgress; затем Defensive Tactics.
- Defensive Tactics: AI-050 HOLD/GUARD/INTERCEPT, choke/room-aware defense, WEB value. После этого повторная оценка baseline.
- Specialized Operations без отдельного перехвата управления войсками (RAID/HARASS/INFECTION/AMBUSH); group coordination, S2, headless позже.

Для нового чата: актуальный архив с docs, trace/snapshot по задаче, [BACKLOG](BACKLOG.md), [ROADMAP](ROADMAP.md), [AI_GRAPH17](../architecture/AI_GRAPH17.md), [AI_GRAPH](../architecture/AI_GRAPH.md), [AI_POSITION](../architecture/AI_POSITION.md), [решения](../decisions/AI_GRAPH.md).
