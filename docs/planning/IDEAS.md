# Идеи и гипотезы (не обязательства)

- Strategic wizard spell selection вместо общей текущей policy; fortification/Web, SEAL/BLOCKADE, стратегические цели коридоров, territory influence, retreat/operation sequencing. Отложено до устойчивого S1 и измерений.
- Более сложные allocation group search, safe detour search, dependency graph целей, adaptive HOLD risk; не вводить без подтверждённой проблемы и отдельного обсуждения. MCTS/полная simulation не входят в S1.
- После T2: controlled experiments attackValue 14 vs18, travelTau8 vs12, captureWizardStrength4 vs6, maxOffensiveGoals/maxHoldGoals 2+2 vs другие limits, assembly distance12 vs8, tactical profiles; это гипотезы, не новые defaults. Paired statistics, confidence intervals, map/size/param comparison, operation success/abort/assembly losses. 3/4-player rotations позже.
- Сценарии и campaign: ритуалы, загадки, ключи, readable/hints, triggers/actions, теги и альтернативные победные условия. Сначала общий events/rules pipeline; не считать утверждённым конкретный DSL или реализацию.
- Connection-based autotiling как возможная альтернатива при росте вариантов tiles; текущий rule-based оставлен.
- При необходимости summon-specific Traffic yield/retry (после базового AI-043), не усложнять сразу.

- Transit/chokepoint zones: самостоятельные коридоры, мосты, перекрёстки. Тип геометрии и intent HOLD независимы: BLOCK — перекрывать узкое место, по возможности за изгибом вне LOS; SECURE TRANSIT — охранять входы/выходы, не занимать сам путь своим гарнизоном. Не заменять areaZone на cellZone. Отложено до отдельного дизайна TopologyGraph/AIHoldCoordinator.
- Multiplayer: использовать взаимное ослабление врагов, выбирать момент вступления в чужое сражение; пока все hostiles учитываются одинаково. Возможное сравнение mean/max route strength в T2, прогноз losses и group-speed synchronization — только при необходимости и отдельно от S1.5.1.

- S2 Moving Frontier — согласованное отдельное направление (GRAPH-D013, AI-049), не новый режим S1. Возможный гибрид S1 special operations + S2 expansion только после независимого сравнения.

- **Scenario victory conditions:** в будущем определять победу декларативно из настроек сценария и разрешать выбор критерия в настройках обычной игры там, где сценарий это допускает (например all-units, last-wizard). Не включать в T2.1; сейчас два фиксированных критерия, normal vs Tournament (INF-D006).
