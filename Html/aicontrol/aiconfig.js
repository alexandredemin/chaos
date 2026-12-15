// Centralized AI tuning parameters. Keep gameplay and profile values unchanged
// during architecture refactors; calibrate them only with gameplay evidence.
// Loaded before all AI runtime components in index.html.

const AI_TACTICAL_PROFILES = {
	cautious:   {goal:.5, offense:1, danger:2},
	balanced:   {goal:1, offense:2, danger:1},
	aggressive: {goal:.75, offense:3, danger:.5},
	critical:   {goal:1.5, offense:5, danger:.1}
};

const AI_MATRIX_EPS = 1e-9;

const AI_GUARD_CONFIG = Object.freeze({
	minRadius: 1,
	maxRadius: 5,
	idealRadius: 3.5,
	minIdealRadius: 1,
	pressureStartDistance: 4.5,
	pressureFullDistance: 1.5,
	proximityBase: 2,
	proximityFalloff: .4,
	proximityEmergencyReduction: .75,
	interceptHalfWidth: 1.5,
	congestionPenalty: .35,
	anchorTolerance: 0,
	slotPoolMultiplier: 2,
	slotMinDistance: 2,
	slotNearBestRatio: .9,
	slotNearBestTolerance: .25,
	travelWeight: .15
});

const AI_HOLD_CONFIG=Object.freeze({defaultRadius:5,slotSpacing:1,travelPenalty:.05,congestionPenalty:.35,
	fireRayCount:16,fireRayRadius:20,fireExposureTau:16,approachMaxCost:20,approachTurns:4,directionWeight:.7,keepSlotBonus:.12});

const AI_NAVIGATION_CONFIG = Object.freeze({
	waypointTurns:3,
	detourTolerance:.25,
	riskScale:.5
});

const AI_CONTROL_CONFIG = Object.freeze({
    normalPassStages: 3,
    maxPassStages: 12,
    invisibleMemoryTurns: 2,
    tacticalPlannerOptions: Object.freeze({maxDepth:5,beamWidth:16,maxMoveCandidates:10,maxJumpCandidates:10})
});

// Static geometry segmentation. Not a tactical scoring weight and not a movement cost.
const AI_STRATEGIC_GEOMETRY_CONFIG = Object.freeze({
    minProminence:1.25, minRelativeProminence:0.30, minRegionArea:10
});

// Graph S1: provisional strategic weights. Tactical profiles are unchanged.
const AI_GRAPH_S1_CONFIG = Object.freeze({
    maxOffensiveGoals:2, maxHoldGoals:2, maxOffensiveCandidates:4, maxHoldCandidates:4, maxHoldArea:160,
    guardReserveThreshold:10, holdForwardValue:3,
    reserveDefenseTurns:3, interceptCost:12,
    attackStrengthFactor:1.25, captureStrengthFactor:1.35,
    minAttackStrength:10, minCaptureStrength:4, minHoldStrength:3, captureWizardStrength:4,
    travelTau:8, offensiveReadinessBeta:.5, switchPreparingFactor:.9, switchHoldFactor:.8,
    replacementMargin:.65,
    preparingTimeout:5, preparingCooldownTurns:2, minProgress:0.1,
    assemblyMinWizardDistance:12, assemblyMinEnemyDistance:5, assemblyRadius:3, maxZoneAssemblyDistance:15,
    minAssemblyTurns:8, maxAssemblyTurns:15, assemblyEtaSlack:2, optionalLagWaitTurns:2,
    minAssemblyOpenSquare:2, regroupDistance:15,
    // User-agreed spare capacity; these particular defaults can be tuned.
    assemblyFreeCells:2, assemblyFreeRatio:.5,
    strengthThreshold:1, smallDeficitThreshold:.80,
    maxWaitReinforcementTurns:5, abortLossThreshold:.35,
    abortCooldownTurns:6, unsafeAssemblyCooldownTurns:3, reinforcementEtaSlack:2
});

// Independent S1.7 position evaluation; not used by the S1.6 allocator.
const AI_STRATEGIC_POSITION_CONFIG=Object.freeze({
	positionWeights:Object.freeze({safeTerritory:.35,accessibleTerritory:.25,offensivePosition:.25,wizardSecurity:.15}),
	territoryBinaryWeight:.5,territoryDistanceWeight:.5,
	territoryDistanceTau:8,offensiveDistanceTau:8,offensiveWizardWeight:.7,
	referenceMove:3
});

// S1.7.2 experimental portfolio and synchronization parameters.
const AI_GRAPH_S17_CONFIG=Object.freeze({
	...AI_GRAPH_S1_CONFIG,strategicRisk:.6,operationTimeTau:8,
	wizardKillValue:100,armyKillMaxValue:20,armyKillStrengthScale:10,
	positionReplacementMargin:.65,preparationValue:.15,
	maxOperationETA:15,maxSyncWait:8,maxAssignmentTrials:2048,
	holdThreatHalfLife:4,holdThreatHorizon:12,contestedReturnETA:2,holdArrivalSlack:1,
	minGuardStrength:3,wizardPrealertETA:5,wizardInterceptETA:3,wizardAlertSlack:1
});

// S1.7.4a (historical graph173b ID): defensive forecast and coordinated offense.
const AI_GRAPH_S173B_CONFIG=Object.freeze({
	...AI_GRAPH_S17_CONFIG,
	defenseForecastHorizon:4,
	holdReinforcementMaxETA:4,
	routeSupportSlack:2
});

// S1.7.4b experiment: null is the JSON-safe marker for unlimited HOLD.
const AI_GRAPH_S174B_CONFIG=Object.freeze({...AI_GRAPH_S173B_CONFIG,maxHoldGoals:null});
