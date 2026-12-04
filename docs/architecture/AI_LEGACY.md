# Legacy и общая защита wizard

## Стратегическая защита wizard и Legacy

`AIStrategicPlannerRegistry` — выбор per-player, не глобальный переключатель. `AIControl.getStrategicPlannerName/getStrategicPlanner/setStrategicPlanner/planning`, `player.strategicPlannerId` и save. Зарегистрированы `legacy` и `graph`. При смене планировщика проверить cleanup старого graph state/orders и вступление нового решения на штатном planning. IndependentAIControl имеет собственный planning/behavior, не обычный Graph allocator.

Legacy (`AILegacyStrategicPlanner.plan`) — прежняя логика, вынесенная из AIControl:
1. `computeEnemiesInfo` оценивает армии/closeStr/sumStr. Сохраняет живой известный ENGAGE/attack, MOVE_TO до достижения, HOLD; перехват/cleanup могут перераспределяться. Mid-turn не трогает тех, кто уже не может действовать.
2. Wizard defense: известные враги, базово геометрическая область maxDist=10, weighted path к wizard и ETA <=3 turns. ThreatLevel = unitValue * urgency factor, сортировка. `distantThreats` — отдельный список ранее обнаруженных известных угроз, не равен обычному радиусу. `assignTargets/chooseTargetThreat` используют общие defense mechanisms и выдают engage/reason=intercept.
3. Свободные бойцы (не wizard, без приказа после очистки/резерва) суммируются. При strength>=10 сравниваются известные enemy wizards с близкой оборонительной силой меньше нашей. Выбор минимальной средней dmap distance среди достижимых участников, случайный tie; свободной группе ENGAGE/attack на wizard. Не topology/portfolio.
4. Остальные получают GUARD или перехват; без живого wizard — обычная атака известных целей. GUARD assignment строится в конце штатного planning, HOLD lazily.

Graph использует `defendWizard` прежде portfolio. `reserveDefenseTurns=3`, `interceptCost=12`: геометрическое/weighted ограничение и ETA для угрозы; `assignTargets` и shared logic могут также обрабатывать distantThreats. Поэтому 12 в S1.4 — независимая консервативная дистанция площадки, а не точная граница гарантированного отсутствия атаки. При proximity может измениться GuardScore и может быть назначен INTERCEPT — это разные механизмы. Не настраивать сбор под скорость/интерцепт алгоритм Legacy/Graph: против человека это бессмысленно.

Wizard spell policy общая: `stepWizard` отдельно от allocator, planned spell, mana/upkeep, pentagram и random summon; `onCastSpell`, `selectSpell`, `selectSummonPlace`; призыв не обязательно произойдёт каждый ход даже при свободных клетках. Graph S1 сравнивает стратегию существ, не отдельную оптимизацию заклинаний.

Legacy — контрольный алгоритм, выбор целей не менять при Graph-патчах. Независимые существа описаны в [AI_CORE](AI_CORE.md).
