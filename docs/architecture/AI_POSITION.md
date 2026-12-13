# S1.7.1 — Strategic Position Evaluator

`Html/aicontrol/aistrategicposition.js` — независимый расчёт позиции для будущего Graph S1.7. В S1.7.1 использовался только F9/diagnostics; S1.7.2 `graph17` использует его для оценки trial portfolios, см. [AI_GRAPH17](AI_GRAPH17.md). Graph S1.6 принимает прежние решения. Сам модуль не модель боя и не allocator.

## Вход и контракт

```js
const evaluator=new AIStrategicPosition(graph,{
    home:[wizardX,wizardY],
    heldZones:[zoneId1,zoneId2],
    enemies:[{id:enemyId,x:enemyX,y:enemyY,wizard:false,strength:4}]
});
const current=evaluator.evaluate();
const cleanup=evaluator.evaluate({removedEnemyIds:[enemyId]});
const capture=evaluator.evaluate({heldZones:[zoneId1,zoneId2,targetZoneId],removedEnemyIds:[enemyId]});
const comparison=evaluator.compare({heldZones:[zoneId1]},
    {heldZones:[zoneId1,targetZoneId],removedEnemyIds:[enemyId]});
```

`graph` — неизменяемый snapshot `AITopologyGraph` с `free/areaZone/zones`. `home` — живой собственный wizard на проходимой клетке; без него позиция не определена. `enemies` — только известные противники всех остальных игроков, уже подготовленные caller, обычная номинальная сила; wizard отдельно, не strength100. `heldZones` — ID зон с достаточным фактическим (либо гипотетическим) гарнизоном, не просто orders. При наличии известного противника внутри HOLD рубеж не считается надёжным. Выход — plain JSON: score, config, components [0..1], binary/distance/count, per-zone ETA (`null` = недостижима), reliable held zones, известные/оставшиеся враги, wizard ETA. `compare` возвращает current/transition/future, transitionDelta, futureDelta, gain. Аргументы гипотетических состояний абсолютны относительно исходного snapshot, не последовательные изменения. Не мутирует входные данные, реальные приказы, состояние планировщика или visibility. Физическая геометрия кэшируется по identity graph в WeakMap; не менять graph in place.

F9 `AIStrategyView.positionEvaluation` собирает живой snapshot на последней рассчитанной topology. Для HOLD учитываются только реально прибывшие живые участники действующей цели с соответствующим HOLD order; суммарная сила >= `requiredStrength` из последнего решения (для `graph173b` — базовый `controlMinimum`, прогноз надёжности отдельно). INTERCEPT, сборочные HOLD и идущие подкрепления не дают контроля. Не вызывает mutating `isUnitKnown` (использует тот же read-only predicate, что trace: non-invisible или обнаруженный invisible). Кэш по входному snapshot; F9 summary/details, JSON `graph.positionEvaluation` и strategy trace. Не пересчитывает tactical/strategic plans или threat requirements для диагностики; при отсутствии актуального graph/живого wizard — null. Нулевое число известных врагов не доказывает абсолютную безопасность.

## Геометрия

Основной graph хранит одну representative connection на пару зон, недостаточно для различения альтернативных проходов и врагов в коридорах. `AIPositionGeometry` строит производный взвешенный граф из исходной 4-connected физической карты, не меняет zone IDs или маски HOLD. Узлы: representative каждой связной части комнаты, клетки её границы с другой зоной/коридором, corridor cells (`areaZone=0`). Рёбра: фактические соседние переходы и кратчайшие внутренние пути между входами/representatives по клеткам внутри комнаты (BFS, cached). Поэтому нет фиктивного перехода через стену и не теряются параллельные коридоры, нет обязательного обхода через центр. Враги и wizard внутри комнаты аппроксимируются её representative, в коридоре — точная клетка. Размер карты N — число зон физического компонента home до блокировок, фиксированное для всех trials; sealed islands исключены. Если topology переиздана, создать новый evaluator.

Расстояния в шагах, перевод в приближённые ходы через `referenceMove=3`. Не unit-specific ETA. Не учитываются диагонали, locked doors/вредные entities, особые traversal/abilities, traffic и динамические боевые контакты; только стены и стратегические блокировки. В крупных открытых/handmade картах число порталов может быть больше, precompute и repeated evaluation ещё надо измерить.

## Формулы

Два Dijkstra: собственный от home без входа во вражеские комнаты и занятые врагом corridor cells; enemy multi-source от известных врагов без прохода через надёжные HOLD (входы HOLD достижимы, но не транзитны). Враги других игроков не мешают друг другу в этой модели. Если home уже hostile, доступность без боя нулевая. Security — время до ближайшего входа/representative для **всех** зон, не меняется способ измерения при назначении HOLD. HOLD на линии контакта не считается автоматически безопасным тылом. Access — расстояние до representative. При отсутствии маршрута d=∞.

`f(d,tau)=1/(1+d/tau)`, где d в ходах; f(∞)=0. `mix(b,c)=(wb*b+wc*c)/(wb+wc)`.

- `T_safe = mix(count(d_enemy=∞)/N, mean(1-f(d_enemy,territoryDistanceTau)))`.
- `T_access = mix(count(d_own<∞)/N, mean(f(d_own,territoryDistanceTau)))`.
- `W_safe` — такой же mix для enemy distance до комнаты собственного wizard (либо точной corridor cell).
- `F` — для каждого врага лучшая близость от home или надёжной HOLD, снабжаемой из home. Один multi-source Dijkstra без стратегических блокировок: физическое наступательное направление, не обещание безопасного маршрута. Среднее по wizard и средневзвешенное по обычной strength, mix .7/.3 если присутствуют обе категории, иначе только имеющаяся; если нет врагов, F=0. При удалении врага в гипотезе его вклад в F фиксируется на baseline (иначе менялась бы нормировка/близость при уничтожении цели); в T_safe/T_access угроза исчезает. Новый snapshot на следующем ходу пересчитывает reference enemies.

`V=100*(.35*T_safe+.25*T_access+.25*F+.15*W_safe)`; произвольные положительные суммы весов нормируются. `AI_STRATEGIC_POSITION_CONFIG` в `aiconfig.js`: binary/distance=.5/.5, territory/offensive tau=8, wizardWeight=.7. Reference speed 3 — рабочая аппроксимация. Настройки экспериментальные.

Добавление надёжного HOLD при фиксированных противниках не должно ухудшать позицию. Освобождение нескольких HOLD/совместный захват оценивать **вместе**, а не суммировать независимые delta. Нет боевых бонусов, дисконта времени, risk, feasibility, cost of garrison или выбора портфеля в этом модуле — они реализованы отдельно в [AI_GRAPH17](AI_GRAPH17.md). См. GRAPH-D014/D015, AI-051/052.

S1.7.3b: необязательный `enemyNodes` в `evaluate` задаёт гипотетическую позицию известных enemy IDs через node index в том же `AIPositionGeometry`. Веса, scope, denominator/reference set неизменны. Переезд не является уничтожением; removedEnemyIds имеет приоритет. По умолчанию (без overrides) формулы и поведение S1.7.1/3a.1 прежние. Planner задаёт прогноз потерь/вытеснения, сам evaluator не прогнозирует бой.
