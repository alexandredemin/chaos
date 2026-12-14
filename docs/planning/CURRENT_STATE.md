# Текущий срез — S1.7.4a

База патча: `chaos(20261214-184444).zip`, HEAD `77e6172` (S1.7.3b). По ручным наблюдениям S1.6 захватывал зоны без продолжения, общая assembly вызывала обратное движение передовых групп. D014/D015.

## Сейчас

Четыре planner IDs: `legacy`, `graph` (S1.6, прежний allocator/assembly), `graph17` (S1.7.3a.1, save version3), `graph173b` (S1.7.4a заменяет S1.7.3b, save version4). Выбор в F9/F8, предыдущая стратегия сохранена. S1.7.1 evaluator + S1.7.2 portfolio transition/future, combat bonuses, one TF per source HOLD, local GUARD groups, coordinated ETA contact, CAPTURE закрепление с reserved slot, CLEANUP, CONTESTED, release loss; no common rally. Default 2+2. См. [AI_GRAPH17](../architecture/AI_GRAPH17.md), [AI_POSITION](../architecture/AI_POSITION.md), EXP-010. Автоматические тесты Node и mock UI, не полноценная Phaser игра.

S1.7.3a (AI-054, D016, CORE-D008): Graph17 HOLD balanced без изменения HOLD logic, shared Beam/Macro move history, persistent CONTESTED, ETA-discounted zone threats и timely garrison. 12 Node suites; новая manual Phaser проверка ещё нужна. [AI_GRAPH17](../architecture/AI_GRAPH17.md), [AI_CORE](../architecture/AI_CORE.md), EXP-011.

S1.7.3a.1 (AI-056, D018, CORE-D009, EXP-012): tactical safety (GAS/forced progress/ability history/JUMP; WEB reset сохранён), Unified Wizard Defense NORMAL/PREALERT/INTERCEPT, домашняя зона без HOLD slot, динамический GUARD минимум и reliable position control, F9/trace. 13 Node suites; ручная Phaser игра не запускалась.

S1.7.3b (AI-055, D017/D019, EXP-013): actual vs projected territory control, forecast enemy arrivals/losses, REINFORCE_ZONE, shared four-state portfolio, conscious defense vs counterattack, no automatic extra contested aid, stable ties, GUARD one-turn lookahead, diagnostics and independent save. 14 Node suites; ручная Phaser игра не запускалась.

S1.7.4a (AI-058, D020, EXP-014): coordinated route contacts, synchronize objective arrival, exact minimum HOLD/GUARD rosters, same historical registry/save, diagnostics. 14 Node suites (extended Graph173b); approximate replay of six prior states still selected HOLD, no full new game. No changes to score, threat or 2+2.

## Далее

- AI-058: ручной тест S1.7.4a (`graph173b`) vs `graph17`, self-play и Legacy. Compare actual routes/contact, offensiveFeasibility and reserve. AI-055: продолжать проверять подкрепления.
- AI-059 (предложение, не реализовано): снять фиксированный HOLD cap только с измерением/ограничением полного перебора портфелей. После ручной проверки решать про advancement/transition score; без принудительной агрессии.
- AI-057: отдельный AI Benchmark (equal decks, fixed summon sequence, Pentagram timing/economy, paired starts; позже fixed army/scripted reinforcements).

- AI-052: ручная проверка `graph17` на реальных картах: CAPTURE→HOLD, совместная атака, потери S1/прибыль S2, удержание рубежей, новые резервы, throughput и `truncated`. Нужны trace новых игровых эпизодов. Калибровка coefficient/ETA только по результатам. Скорость/компактность TF отложены.
- AI-053: headless cell simulator и tournament после S1.7. Общие WIZARDLESS/CLEANUP (AI-047) до массовых benchmark.
- Graph S2 Moving Frontier (AI-049, D013), T1/T2 для реального движка и сравнение Legacy/S1.6/S1.7/S2; тактический HOLD, Web/Glue, summon slots и tuning отдельно.

Для нового чата: актуальный архив с docs, trace/snapshot по задаче, [BACKLOG](BACKLOG.md), [AI_GRAPH17](../architecture/AI_GRAPH17.md), [AI_GRAPH](../architecture/AI_GRAPH.md), [AI_POSITION](../architecture/AI_POSITION.md), [решения](../decisions/AI_GRAPH.md).
