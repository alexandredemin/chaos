// Shared zone threat snapshot: one bounded, unit-aware distance map per known enemy.
class AIZoneThreatEvaluator
{
	constructor(planner,graph,visible,enemies)
	{
		this.ai=planner.ai;
		this.zones=new Map();this.reports=new Map();this.maps=new Map();const c=planner.config;
		for(const e of enemies)
		{
			const speed=Math.max(1,e.config?.features?.move||1),local=planner.areaAt(graph,e.mapX,e.mapY),wizard=e===e.player?.wizard;
			const strength=wizard?c.captureWizardStrength:planner.strength(e),costs=new Map();
			const d=planner.ai.getMultiSourceDistanceMap(e,[[e.mapX,e.mapY]],{maxDist:c.holdThreatHorizon*speed,onUnit:()=>true}).distances;
			this.maps.set(e,d);
			if(local&&visible.has(local))costs.set(local,0);
			for(let y=0;y<graph.height;y++)for(let x=0;x<graph.width;x++)
			{
				const id=planner.areaAt(graph,x,y),cost=d[y]?.[x];
				if(id&&visible.has(id)&&cost>=0&&cost<=c.holdThreatHorizon*speed&&cost<(costs.get(id)??Infinity))costs.set(id,cost);
			}
			for(const [id,cost] of costs)
			{
				const eta=cost/speed,weight=2**(-eta/c.holdThreatHalfLife);
				if(!this.zones.has(id))this.zones.set(id,[]);
				this.zones.get(id).push({enemyId:e.id,wizard,strength,eta,weight,local:id===local});
			}
		}
	}
	// Approximate multi-turn attack ETA to a legal attack origin, not to the wizard's cell.
	attackETA(enemy,wizard)
	{
		const d=this.maps.get(enemy);if(!d)return Infinity;
		const system=this.ai.threatSystem;
		if(system?.canBroadReach?.(enemy,wizard.mapX,wizard.mapY)&&system.getEnemyCache&&system.getEnemyDangerAt)
		{
			const cache=system.getEnemyCache(enemy);
			if(cache&&system.getEnemyDangerAt(cache,enemy,wizard,wizard.mapX,wizard.mapY).total>AI_MATRIX_EPS)return 1;
		}
		const base=enemy.config?.features||{},speed=Math.max(1,base.move||1),abilities=Object.values(enemy.config?.abilities||{});
		const range=type=>(base.abilityPoints===0?0:abilities.find(a=>a?.type===type)?.config?.range||0),fire=range('fire'),gas=wizard.features?.gasImmunity?0:range('gas'),jump=range('jump');
		let best=Infinity;
		for(let y=0;y<d.length;y++)for(let x=0;x<d[y].length;x++)
		{
			const cost=d[y][x];if(cost<0)continue;
			const dx=Math.abs(x-wizard.mapX),dy=Math.abs(y-wizard.mapY),r2=dx*dx+dy*dy;
			if(!r2)continue;
			if((base.attackPoints??enemy.features?.attackPoints??1)>0&&dx<=1&&dy<=1)best=Math.min(best,Math.max(1,Math.ceil((cost+1)/speed)));
			const sight=(fire&&r2<=fire*fire||jump&&r2<=jump*jump)&&typeof checkLineOfSight==='function'&&
				checkLineOfSight(x,y,wizard.mapX,wizard.mapY,null,null,u=>u===enemy||u===wizard);
			if(sight||gas&&r2<=gas*gas)best=Math.min(best,Math.max(1,Math.ceil(cost/speed)));
		}
		return best;
	}
	get(id)
	{
		if(this.reports.has(id))return this.reports.get(id);
		const enemies=this.zones.get(id)||[],localThreat=enemies.filter(e=>e.local).reduce((n,e)=>n+e.strength,0),
			approachingThreat=enemies.filter(e=>!e.local).reduce((n,e)=>n+e.strength*e.weight,0);
		const report={enemies,localThreat,approachingThreat,total:localThreat+approachingThreat,nearestEnemyETA:enemies.length?Math.min(...enemies.map(e=>e.eta)):null};
		this.reports.set(id,report);return report;
	}
}

// S1.7: positional portfolios and independent, indivisible offensive task forces.
// Inherit common graph observations, combat requirements and wizard defense, NOT S1.6 allocation/assembly.
class Graph17StrategicPlanner extends GraphStrategicPlanner
{
	constructor(ai,config={})
	{
		super(ai,{...AI_GRAPH_S17_CONFIG,...config});
		// Switching strategies is a new plan; only versioned S1.7 state can restore operations.
		this.goals.clear();this.assignments.clear();this.activeKeys=[];
		this.positionBased=true;
	}

	exportState(){return {...super.exportState(),version:3,config:{...this.config},wizardAlert:this.wizardAlert||null};}
	restoreState(data)
	{
		if(data?.version!==3)return false;
		if(data.config)Object.assign(this.config,data.config);
		this.wizardAlert=data.wizardAlert||null;
		return super.restoreState({...data,version:2});
	}
	isOffensive(type){return ['ATTACK_WIZARD','CAPTURE_ZONE','CLEANUP_ZONE'].includes(type);}
	isCommitted(state){return !!state&&!state.finished&&['SCHEDULED','ASSAULT'].includes(state.phase);}
	zoneKey(id){return 'zone:'+id;}
	force(us){return us.reduce((n,u)=>n+this.strength(u),0);}
	known(){return units.filter(u=>u&&!u.died&&u.player!==this.ai.player&&this.ai.isUnitKnown(u));}
	inside(u,id,graph){return this.areaAt(graph,u.mapX,u.mapY)===id;}
	garrison(us,g,graph)
	{
		// Prefer already deployed defenders, then retain stronger troops. Never split a creature.
		const sorted=[...us].sort((a,b)=>Number(this.inside(b,g.zoneId,graph))-Number(this.inside(a,g.zoneId,graph))||this.strength(b)-this.strength(a)||a.id-b.id);
		const result=[];let strength=0;
		for(const u of sorted){if(strength>=g.required)break;result.push(u);strength+=this.strength(u);}
		return result;
	}

	// Default roster policy for graph17; newer planners can optimize the same eligible pool.
	minimumRoster(options,required,capacity=Infinity,eta=null)
	{
		const result=[];let strength=0;
		for(const u of options){if(strength>=required||result.length>=capacity)break;result.push(u);strength+=this.strength(u);}
		return result;
	}
	initialGarrison(old,g,ctx,pool){return this.garrison(old,g,ctx.graph);}
	holdRoster(options,required,capacity,g,ctx){return this.minimumRoster(options,required,capacity);}
	allowForceRoute(g,strength,union){return strength>=union.ordinary*this.config.captureStrengthFactor+union.wizards*this.config.captureWizardStrength;}

	// Home is a physical room; corridor catchments must not disable unrelated HOLDs.
	homeZone(graph)
	{
		const w=this.ai.player.wizard;return w&&!w.died&&graph?this.areaAt(graph,w.mapX,w.mapY):0;
	}

	// Reserve defense before any portfolio trial. Interceptors and GUARD are disjoint.
	wizardDefense(graph,enemies,threats,midTurn)
	{
		const ai=this.ai,w=ai.player.wizard,c=this.config,home=this.homeZone(graph),reserved=new Set();
		ai.computeEnemiesInfo();
		if(!w||w.died){ai.threats=[];this.wizardDefenseInfo=null;this.wizardAlert=null;this.homeGuards=new Set();this.homeInterceptors=new Set();return reserved;}
		if(typeof ai.getWebPlanMap==='function')w.webPlan=ai.getWebPlanMap(w);
		const troops=ai.player.units.filter(u=>u&&!u.died&&u!==w&&this.strength(u)>0),maps=this.unitDistances(troops);
		ai.threatSystem?.syncDynamicBlockers?.();
		const eta=(u,x,y)=>{const d=maps.get(u)?.distances?.[y]?.[x];return d>=0?d/Math.max(1,u.config?.features?.move||1):Infinity;};
		const ring=[],radius=AI_GUARD_CONFIG.maxRadius;
		for(let y=Math.max(0,w.mapY-radius);y<=Math.min(graph.height-1,w.mapY+radius);y++)for(let x=Math.max(0,w.mapX-radius);x<=Math.min(graph.width-1,w.mapX+radius);x++)
		{
			const d2=(x-w.mapX)**2+(y-w.mapY)**2;
			if(!d2||d2>radius*radius||!graph.free[y*graph.width+x]||home&&this.areaAt(graph,x,y)!==home)continue;
			if(typeof checkLineOfSight==='function'&&!checkLineOfSight(w.mapX,w.mapY,x,y,null,null,()=>true))continue;
			ring.push([x,y]);
		}
		const guardETAs=new Map(troops.map(u=>[u,ring.length?Math.min(...ring.map(([x,y])=>eta(u,x,y))):eta(u,w.mapX,w.mapY)]));
		const homeETA=u=>guardETAs.get(u)??Infinity;
		const report=threats.get(home);
		// These legacy reports include attacks on ordinary allies and have no timestamp.
		// They are diagnostic only here: do not pin a remote attacker indefinitely.
		ai.distantThreats=(ai.distantThreats||[]).filter(e=>enemies.includes(e));
		const incoming=enemies.map(e=>{
			const attackETA=threats.attackETA(e,w),d=threats.maps.get(e)?.[w.mapY]?.[w.mapX],speed=Math.max(1,e.config?.features?.move||1);
			const zoneETA=home?(report.enemies.find(a=>a.enemyId===e.id)?.eta??Infinity):(d>=0?d/speed:Infinity);
			return {enemy:e,attackETA,homeETA:zoneETA,strength:e===e.player?.wizard?c.captureWizardStrength:this.strength(e)};
		});
		const direct=incoming.filter(e=>e.attackETA<=c.wizardInterceptETA).sort((a,b)=>a.attackETA-b.attackETA||b.strength-a.strength||a.enemy.id-b.enemy.id);
		const prior=this.wizardAlert?.home===home&&this.wizardAlert.mode!=='NORMAL',alertLimit=c.wizardPrealertETA+(prior?c.wizardAlertSlack:0);
		const nearest=Math.min(Infinity,...incoming.map(e=>Math.min(e.homeETA,e.attackETA)));
		const mode=direct.length?'INTERCEPT':nearest<=alertLimit?'PREALERT':'NORMAL';
		if(this.wizardAlert?.mode!==mode||this.wizardAlert?.home!==home)ai.guardCoordinator?.invalidate?.();
		this.wizardAlert={home,mode};
		const homeThreat=home?report.total:incoming.reduce((n,e)=>n+(e.homeETA<=c.holdThreatHorizon?e.strength*2**(-e.homeETA/c.holdThreatHalfLife):0),0);
		const immediate=direct.reduce((n,e)=>n+e.strength,0),required=Math.max(c.minGuardStrength,homeThreat,immediate);
		ai.threats=direct.map(e=>({enemy:e.enemy,turns:e.attackETA,threatLevel:e.strength*(c.wizardInterceptETA+1-e.attackETA)}));
		const committed=u=>this.isCommitted(this.goals.get(this.assignments.get(u)));
		const active=u=>!midTurn||ai.canStillAct(u);
		const interceptors=new Set(),guards=new Set();
		for(const u of troops)if(AIOrder.is(ai.getOrder(u),'intercept')&&!direct.some(e=>e.enemy===AIOrder.target(ai.getOrder(u)))&&active(u))ai.setOrder(u,null);
		// Keep timely existing interceptors, then match nearest reinforcements to each threat.
		for(const e of direct)
		{
			const candidates=troops.filter(u=>!interceptors.has(u)&&eta(u,e.enemy.mapX,e.enemy.mapY)<=e.attackETA+2&&
				(active(u)||AIOrder.is(ai.getOrder(u),'intercept')&&AIOrder.target(ai.getOrder(u))===e.enemy));
			candidates.sort((a,b)=>Number(AIOrder.target(ai.getOrder(b))===e.enemy&&AIOrder.is(ai.getOrder(b),'intercept'))-Number(AIOrder.target(ai.getOrder(a))===e.enemy&&AIOrder.is(ai.getOrder(a),'intercept'))||
				Number(committed(a))-Number(committed(b))||eta(a,e.enemy.mapX,e.enemy.mapY)-eta(b,e.enemy.mapX,e.enemy.mapY)||a.id-b.id);
			let strength=0;
			for(const u of candidates){if(strength>=e.strength)break;interceptors.add(u);strength+=this.strength(u);if(active(u))ai.setEngageOrder(u,e.enemy,{reason:'intercept',threatTurns:e.attackETA});}
		}
		// Unselected or stale interceptors must not silently escape the allocator.
		for(const u of troops)if(!interceptors.has(u)&&AIOrder.is(ai.getOrder(u),'intercept')&&active(u))ai.setOrder(u,null);
		const timelyIntercept=this.force([...interceptors].filter(u=>homeETA(u)<=Math.max(1,nearest)&&
			eta(u,AIOrder.target(ai.getOrder(u))?.mapX,AIOrder.target(ai.getOrder(u))?.mapY)<=Math.max(1,nearest)+c.holdArrivalSlack));
		// Keep one local bodyguard when possible, even with full interception coverage.
		const need=Math.max(c.minGuardStrength,required-timelyIntercept);
		const homeOrder=u=>AIOrder.is(ai.getOrder(u),'guard')&&AIOrder.target(ai.getOrder(u))===w&&!AIOrder.state(ai.getOrder(u))?.graphGoalKey;
		const options=troops.filter(u=>!interceptors.has(u)&&Number.isFinite(homeETA(u))&&(!committed(u)||mode==='INTERCEPT')&&(active(u)||homeOrder(u)));
		options.sort((a,b)=>homeETA(a)-homeETA(b)||eta(a,w.mapX,w.mapY)-eta(b,w.mapX,w.mapY)||Number(homeOrder(b))-Number(homeOrder(a))||this.strength(b)-this.strength(a)||a.id-b.id);
		let strength=0;
		for(const u of this.minimumRoster(options,need,Infinity,homeETA)){guards.add(u);strength+=this.strength(u);if(active(u)&&!homeOrder(u))ai.setOrder(u,AIOrder.create('guard',w,[w.mapX,w.mapY]));}
		for(const u of [...interceptors,...guards])
		{
			reserved.add(u);
			// A non-frozen territorial assignment cannot also count as home defense.
			if(!committed(u)){this.assignments.delete(u);if(u.aiControl)u.aiControl.graphAssignment=null;}
		}
		this.defenseReserved=reserved;this.homeGuards=guards;this.homeInterceptors=interceptors;this.defenseMaps=maps;
		const presentIds=[...guards].filter(u=>homeETA(u)===0).map(u=>u.id),present=this.force([...guards].filter(u=>homeETA(u)===0)),incomingStrength=strength-present;
		// Only present, non-departing GUARD can credit an uncontested home room.
		const controlled=!!home&&ring.length>0&&!report.localThreat&&present>=required;
		let ready=0,total=0;for(const u of [...guards].sort((a,b)=>homeETA(a)-homeETA(b))){total+=this.strength(u);ready=Math.max(ready,homeETA(u));if(total>=required)break;}
		const futureControlled=!!home&&ring.length>0&&!report.localThreat&&strength>=required&&ready<=nearest+c.holdArrivalSlack;
		this.wizardDefenseInfo={mode,homeZone:home,requiredStrength:required,guardRequired:need,homeThreat,immediateThreat:immediate,nearestEnemyETA:Number.isFinite(nearest)?nearest:null,
			guardPresentStrength:present,guardIncomingStrength:incomingStrength,guardShortfall:Math.max(0,need-strength),guardPresentIds:presentIds,
			interceptStrength:this.force([...interceptors]),timelyInterceptStrength:timelyIntercept,
			guardIds:[...guards].map(u=>u.id),interceptIds:[...interceptors].map(u=>u.id),controlled,futureControlled,guardReadyETA:futureControlled?ready:null,
			enemies:incoming.map(e=>({enemyId:e.enemy.id,homeETA:Number.isFinite(e.homeETA)?e.homeETA:null,attackETA:Number.isFinite(e.attackETA)?e.attackETA:null,strength:e.strength}))};
		return reserved;
	}

	// A moving wizard takes over its room; it cannot simultaneously be a territorial goal.
	releaseHomeGoal(graph)
	{
		const home=this.homeZone(graph);if(!home)return;
		for(const [key,g] of [...this.goals])if(g.zoneId===home&&['HOLD_ZONE','CAPTURE_ZONE','CLEANUP_ZONE'].includes(g.type))
		{
			this.finishGoal(key,'RELEASED','home room assigned to wizard defense');this.goals.delete(key);this.activeKeys=this.activeKeys.filter(k=>k!==key);
			for(const [u,k] of [...this.assignments])if(k===key){this.assignments.delete(u);if(u.aiControl)u.aiControl.graphAssignment=null;if(!AIOrder.is(this.ai.getOrder(u),'intercept'))this.fallbackGuard(u);}
		}
	}

	holdThreats(graph,visible,observed,enemies=this.known())
	{
		return new AIZoneThreatEvaluator(this,graph,visible,enemies);
	}

	// Minimum ETA to the physical footprint, not its center or corridor catchment.
	zoneETA(u,id,graph,maps)
	{
		if(this.inside(u,id,graph))return 0;
		const data=maps.get(u),d=data?.distances||data;if(!d)return Infinity;
		let cost=Infinity;
		for(let y=0;y<graph.height;y++)for(let x=0;x<graph.width;x++)if(this.areaAt(graph,x,y)===id&&d[y]?.[x]>=0)cost=Math.min(cost,d[y][x]);
		return cost/Math.max(1,u.config?.features?.move||1);
	}

	holdGoal(z,graph,observed,threats)
	{
		const key=this.zoneKey(z.id),old=this.goals.get(key),enemies=observed.enemy.get(z.id)||[],threat=threats.get(z.id);
		const base=Math.max(this.config.minHoldStrength,Math.min(7,2+z.area/45));
		let contested=false;const contestedDefenderIds=[];
		if(enemies.length&&old?.type==='HOLD_ZONE')
		{
			const defenders=this.ai.player.units.filter(u=>u&&!u.died&&u!==this.ai.player.wizard&&this.assignments.get(u)===key&&!AIOrder.is(this.ai.getOrder(u),'intercept'));
			for(const u of defenders)if(this.inside(u,z.id,graph))contestedDefenderIds.push(u.id);
			if(old.contested)for(const u of defenders.filter(u=>!this.inside(u,z.id,graph)))
			{
				const d=this.ai.getMultiSourceDistanceMap(u,[[u.mapX,u.mapY]],{onUnit:()=>true,maxDist:this.config.contestedReturnETA*Math.max(1,u.config?.features?.move||1)});
				if(this.zoneETA(u,z.id,graph,new Map([[u,d]]))<=this.config.contestedReturnETA)contestedDefenderIds.push(u.id);
			}
			contested=contestedDefenderIds.length>0;
		}
		return {key,type:'HOLD_ZONE',zoneId:z.id,x:z.x,y:z.y,value:0,required:Math.max(base,threat.total),
			holdBase:base,threatStrength:threat.total,localThreat:threat.localThreat,approachingThreat:threat.approachingThreat,
			nearestEnemyETA:threat.nearestEnemyETA,enemyArrivals:threat.enemies,contested,contestedDefenderIds};
	}

	// Future control needs timely deployment. No battle forecast or forced retreat.
	garrisonTiming(g,us,ctx)
	{
		const cache=ctx.zoneETAs||(ctx.zoneETAs=new Map());
		const arrivals=us.map(u=>{
			const key=u.id+':'+g.zoneId;
			if(!cache.has(key))cache.set(key,this.zoneETA(u,g.zoneId,ctx.graph,ctx.maps));
			return {eta:cache.get(key),strength:this.strength(u)};
		});
		const present=arrivals.filter(a=>a.eta===0).reduce((n,a)=>n+a.strength,0);
		let strength=0,ready=Infinity;
		for(const a of arrivals.sort((a,b)=>a.eta-b.eta)){strength+=a.strength;if(strength>=g.required){ready=a.eta;break;}}
		let late=false;
		// Check each potential enemy arrival before readiness, counting only troops arriving by then.
		for(const e of g.enemyArrivals||[])if(e.eta+this.config.holdArrivalSlack<ready)
		{
			const hostile=g.enemyArrivals.filter(a=>a.eta<=e.eta).reduce((n,a)=>n+a.strength,0),
				friendly=arrivals.filter(a=>a.eta<=e.eta+this.config.holdArrivalSlack).reduce((n,a)=>n+a.strength,0);
			if(hostile>friendly){late=true;break;}
		}
		return {presentStrength:present,incomingStrength:this.force(us)-present,garrisonReadyETA:Number.isFinite(ready)?ready:null,lateGarrison:late};
	}

	combatValue(enemies)
	{
		const unique=[...new Map(enemies.map(e=>[e.id,e])).values()],wizards=unique.filter(e=>e===e.player?.wizard).length;
		const ordinary=this.force(unique.filter(e=>e!==e.player?.wizard)),c=this.config;
		return wizards*c.wizardKillValue+c.armyKillMaxValue*ordinary/(ordinary+c.armyKillStrengthScale);
	}

	// Evaluate absolute states with a per-turn cache; candidate ranking is not the final portfolio score.
	position(held,removed=[])
	{
		const hs=[...new Set(held)].sort((a,b)=>a-b),rs=[...new Set(removed)].sort((a,b)=>a-b),key=hs.join(',')+'|'+rs.join(',');
		if(!this.positionCache.has(key))this.positionCache.set(key,this.evaluator.evaluate({heldZones:hs,removedEnemyIds:rs}));
		return this.positionCache.get(key);
	}
	currentHeld(available,graph,holdGoals)
	{
		return holdGoals.filter(g=>this.goals.get(g.key)?.type==='HOLD_ZONE'&&!g.contested&&this.force(available.filter(u=>
			this.assignments.get(u)===g.key&&this.inside(u,g.zoneId,graph)&&AIOrder.is(this.ai.getOrder(u),'hold')))>=g.required).map(g=>g.zoneId);
	}

	makeCandidates(graph,visible,observed,threats,enemies,holds)
	{
		const c=this.config,all=[],base=this.baseline,held=base.heldZones;
		for(const h of holds)
		{
			if(h.zoneId===this.homeZone(graph))continue;
			const local=observed.enemy.get(h.zoneId)||[],old=this.goals.get(h.key);
			if(!local.length||h.contested){if(this.zone(h.zoneId,graph).area<=c.maxHoldArea||old?.type==='HOLD_ZONE')all.push(h);}
			else
			{
				const ordinary=this.force(local.filter(e=>e!==e.player?.wizard)),wizards=local.filter(e=>e===e.player?.wizard).length;
				const external=h.enemyArrivals.filter(e=>!e.local),required=this.captureRequired(ordinary+external.filter(e=>!e.wizard).reduce((n,e)=>n+e.strength*e.weight,0),wizards+external.filter(e=>e.wizard).reduce((n,e)=>n+e.weight,0));
				const holdRequired=Math.max(h.holdBase,h.approachingThreat);
				all.push({...h,type:'CAPTURE_ZONE',required:Math.max(required,holdRequired),combatRequired:required,holdRequired,enemies:local,contested:false});
				all.push({...h,key:'cleanup:'+h.zoneId,type:'CLEANUP_ZONE',required,combatRequired:required,enemies:local,contested:false});
			}
		}
		for(const w of enemies.filter(e=>e===e.player?.wizard))
		{
			const id=this.zoneAt(graph,w.mapX,w.mapY);if(!visible.has(id))continue;
			const g={key:this.keyOfWizard(w),type:'ATTACK_WIZARD',zoneId:id,x:w.mapX,y:w.mapY,target:w,targetId:w.id,enemies:[w]};
			g.required=this.requiredNow(g,graph);g.combatRequired=g.required;all.push(g);
		}
		for(const g of all)
		{
			const occupies=g.type==='HOLD_ZONE'||g.type==='CAPTURE_ZONE';
			const next=occupies?held.concat(g.zoneId):held;
			const removed=this.isOffensive(g.type)?(g.enemies||[]).map(e=>e.id):[];
			g.value=Math.max(0,this.position(next,removed).score-base.score)+this.combatValue(g.enemies||[]);
			if(g.type==='HOLD_ZONE'&&held.includes(g.zoneId))g.value=Math.max(g.value,base.score-this.position(held.filter(z=>z!==g.zoneId)).score);
		}
		// Preserve mandatory operations and existing HOLD candidates. Rank a HOLD also by its best pair,
		// so a mutually complementary cut is not pruned solely because its individual gain is small.
		const hs=all.filter(g=>g.type==='HOLD_ZONE');
		for(const g of hs)g.rank=Math.max(g.value,...hs.filter(h=>h!==g).map(h=>(this.position(held.concat(g.zoneId,h.zoneId)).score-base.score)/2));
		const mandatory=[],optional=[];
		for(const g of all)
		{
			const state=this.goals.get(g.key);
			if(this.mandatoryGoal(g,state))mandatory.push(g);
			else if((this.cooldowns.get(g.key)||0)<=this.turn)optional.push(g);
		}
		// A committed capture can outlive its enemies while the group is entering the room.
		for(const state of this.goals.values())if(this.isCommitted(state)&&!mandatory.some(g=>g.key===state.key))
		{
			const g=this.liveGoal(state,graph,enemies);if(g)mandatory.push(g);
		}
		// A zone key may be a committed CAPTURE even when generation offers HOLD instead.
		for(let i=mandatory.length-1;i>=0;i--)
		{
			const g=mandatory[i],s=this.goals.get(g.key);
			if(this.isCommitted(s))mandatory[i]=this.liveGoal(s,graph,enemies);
		}
		const chosen=optional.filter(g=>g.type==='HOLD_ZONE'&&this.goals.get(g.key)?.type==='HOLD_ZONE');
		for(const offensive of [true,false])
		{
			const limit=offensive?c.maxOffensiveCandidates:c.maxHoldCandidates;
			const sorted=optional.filter(g=>this.isOffensive(g.type)===offensive).sort((a,b)=>(b.rank??b.value)-(a.rank??a.value)||a.key.localeCompare(b.key));
			for(const g of sorted.slice(0,limit))if(!chosen.includes(g))chosen.push(g);
		}
		for(const g of [...chosen])if(['CAPTURE_ZONE','CLEANUP_ZONE'].includes(g.type))
		{
			const alt=optional.find(h=>h.zoneId===g.zoneId&&['CAPTURE_ZONE','CLEANUP_ZONE'].includes(h.type)&&h.type!==g.type);
			if(alt&&!chosen.includes(alt))chosen.push(alt);
		}
		return {mandatory:mandatory.filter(Boolean),optional:chosen.filter(g=>!mandatory.some(m=>m?.key===g.key))};
	}

	mandatoryGoal(g,state)
	{
		return this.isCommitted(state)||g.contested||g.type==='HOLD_ZONE'&&state?.type==='HOLD_ZONE'&&state.pinUntil>=this.turn;
	}

	// Allocation hooks preserve the previous planner's behavior.
	automaticHoldRequired(g){return g.required;}
	allowHoldReserve(g,u){return true;}
	canReleaseTie(best,previous,ctx){return true;}
	isSpecialOperation(g){return false;}
	portfolioReleaseReason(s,plan){return 'portfolio replacement';}

	liveGoal(state,graph,enemies)
	{
		const z=this.zone(state.zoneId,graph);if(!z)return null;
		const target=state.type==='ATTACK_WIZARD'?enemies.find(e=>e.id===state.targetId):null;
		if(state.type==='ATTACK_WIZARD'&&!target)return null;
		const local=state.type==='ATTACK_WIZARD'?[target]:enemies.filter(e=>this.inside(e,state.zoneId,graph));
		return {key:state.key,type:state.type,zoneId:target?this.zoneAt(graph,target.mapX,target.mapY):state.zoneId,
			x:target?target.mapX:z.x,y:target?target.mapY:z.y,target,targetId:target?.id,enemies:local,
			required:state.requiredStrength,holdRequired:state.holdRequired,value:state.goalValue??0};
	}

	// Build one indivisible offensive force per physical origin. Incoming HOLD troops
	// do not teleport to their intended room. Surplus of an existing HOLD stays local.
	buildForces(pool,graph)
	{
		const groups=new Map();
		for(const u of pool)
		{
			const area=this.areaAt(graph,u.mapX,u.mapY),origin=area?'zone:'+area:'corridor:'+this.zoneAt(graph,u.mapX,u.mapY);
			if(!groups.has(origin))groups.set(origin,{origin,zoneId:area,members:[]});
			groups.get(origin).members.push(u);
		}
		return [...groups.values()].sort((a,b)=>a.origin.localeCompare(b.origin));
	}

	// Trial threat calculations read the frozen known-enemy list, never the mutable visibility API.
	assessRoutes(paths,g,ctx,mean=false)
	{
		const counts=new Map(),W=ctx.graph.width;
		for(const path of paths.filter(Boolean))
		{
			const cells=new Set(path.cells.map(([x,y])=>y*W+x)),areas=new Set(path.cells.map(([x,y])=>this.areaAt(ctx.graph,x,y)).filter(Boolean));
			for(const e of ctx.enemies)
			{
				const area=this.areaAt(ctx.graph,e.mapX,e.mapY);
				if(e===g.target||e.id===g.targetId||area===g.zoneId)continue;
				if(cells.has(e.mapY*W+e.mapX)||area&&areas.has(area))counts.set(e.id,(counts.get(e.id)||0)+1);
			}
		}
		let ordinary=0,wizards=0;
		for(const e of ctx.enemies)if(counts.has(e.id))
		{
			const w=mean?counts.get(e.id)/Math.max(1,paths.length):1;
			if(e===e.player?.wizard)wizards+=w;else ordinary+=w*this.strength(e);
		}
		return {ordinary,wizards,enemyIds:[...counts.keys()],routeCount:paths.length};
	}
	required17(g,ctx,route)
	{
		const local=ctx.enemies.filter(e=>this.inside(e,g.zoneId,ctx.graph));
		const ordinary=this.force(local.filter(e=>e!==e.player?.wizard)),wizards=local.filter(e=>e===e.player?.wizard&&e!==g.target).length;
		const outside=(ctx.threats?.get(g.zoneId)?.enemies||g.enemyArrivals||[]).filter(e=>!e.local&&!(route.enemyIds||[]).includes(e.enemyId)&&e.enemyId!==g.targetId&&ctx.enemies.some(u=>u.id===e.enemyId));
		const zoneCombat=g.type==='CAPTURE_ZONE'||g.type==='CLEANUP_ZONE';
		const extraOrdinary=zoneCombat?outside.filter(e=>!e.wizard).reduce((n,e)=>n+e.strength*e.weight,0):0;
		const extraWizards=zoneCombat?outside.filter(e=>e.wizard).reduce((n,e)=>n+e.weight,0):0;
		const postHold=g.type==='CAPTURE_ZONE'&&ctx.threats?Math.max(this.config.minHoldStrength,Math.min(7,2+this.zone(g.zoneId,ctx.graph).area/45),ctx.threats.get(g.zoneId).approachingThreat):g.holdRequired||0;
		return Math.max(postHold,this.requiredNow(g,ctx.graph,{ordinary:ordinary+extraOrdinary,wizards:wizards+extraWizards},route));
	}

	// Per-unit routes reuse Dijkstra; ETA is to first expected combat contact, not a common rally.
	forceEdge(group,g,ctx)
	{
		const key=g.key+'|'+group.members.map(u=>u.id).join(',');if(ctx.edges.has(key))return ctx.edges.get(key);
		const paths=[],contacts=[];let arrival=0,contact=0;
		const objectiveArea=g.target?this.areaAt(ctx.graph,g.target.mapX,g.target.mapY):g.zoneId;
		const localEnemy=new Set(ctx.enemies.map(e=>e.mapY*ctx.graph.width+e.mapX));
		const hostile=new Set(ctx.enemies.map(e=>this.areaAt(ctx.graph,e.mapX,e.mapY)).filter(Boolean));
		for(const u of group.members)
		{
			const travel=this.travelTurns(u,g,ctx.maps),path=this.pathFromMap(u,g,ctx.maps);
			if(!path||!Number.isFinite(travel)){ctx.edges.set(key,null);return null;}
			paths.push(path);arrival=Math.max(arrival,Math.ceil(travel));
			const speed=Math.max(1,u.config?.features?.move||1),d=ctx.maps.get(u),dist=d?.distances||d;
			const first=path.cells.find(([x,y])=>{const z=this.areaAt(ctx.graph,x,y);return (objectiveArea>0&&z===objectiveArea)||hostile.has(z)||localEnemy.has(y*ctx.graph.width+x);});
			const inside=(objectiveArea>0&&this.inside(u,objectiveArea,ctx.graph))||hostile.has(this.areaAt(ctx.graph,u.mapX,u.mapY));
			const eta=inside?0:first?Math.ceil(Math.max(0,(dist[first[1]][first[0]]-1))/speed):Math.ceil(travel);
			contacts.push(eta);contact=Math.max(contact,eta);
		}
		const risk=this.assessRoutes(paths,g,ctx,true),union=this.assessRoutes(paths,g,ctx),strength=this.force(group.members);
		// Baseline checks each force independently; the newer offensive policy defers
		// this check until all participating routes and their start times are known.
		if(!this.allowForceRoute(g,strength,union))
		{ctx.edges.set(key,null);return null;}
		const result={group,paths,eta:contact,arrival,minContact:Math.min(...contacts),risk,strength};
		ctx.edges.set(key,result);return result;
	}

	// A chosen force is atomic. No recruitment into a scheduled or launched operation.
	operation(g,edges,ctx)
	{
		if(!edges.length)return null;
		const route={routeCount:edges.reduce((n,e)=>n+e.paths.length,0)};
		const ids=new Set(edges.flatMap(e=>e.risk.enemyIds));
		const routeEnemies=ctx.enemies.filter(e=>ids.has(e.id));
		route.enemyIds=[...ids];route.ordinary=this.force(routeEnemies.filter(e=>e!==e.player?.wizard));route.wizards=routeEnemies.filter(e=>e===e.player?.wizard).length;
		const required=this.required17(g,ctx,route);
		const strength=edges.reduce((n,e)=>n+e.strength,0),contact=Math.max(...edges.map(e=>e.eta));
		// Delay only groups that can wait safely. The deadline bounds remote dependencies.
		if(contact>this.config.maxOperationETA||edges.some(e=>contact-e.eta>this.config.maxSyncWait))return null;
		if(edges.some(e=>e.minContact===0&&contact>e.eta))return null;
		const eta=Math.max(...edges.map(e=>contact-e.eta+e.arrival));
		return {required,strength,eta,route,ready:strength>=required,forces:edges.map(e=>({origin:e.group.origin,zoneId:e.group.zoneId,
			memberIds:e.group.members.map(u=>u.id),eta:e.eta,arrivalETA:e.arrival,startTurn:this.turn+contact-e.eta,
			contactTurn:this.turn+contact,strength:e.strength,launched:false}))};
	}

	// Pure portfolio trial. Existing garrisons are reserved before forming offensive groups.
	trial(goals,ctx,accept)
	{
		const holds=goals.filter(g=>g.type==='HOLD_ZONE'),attacks=goals.filter(g=>this.isOffensive(g.type));
		const locked=attacks.filter(g=>this.isCommitted(this.goals.get(g.key))),fresh=attacks.filter(g=>!locked.includes(g));
		const base=new Map(),pool=new Set(ctx.available);
		for(const g of locked)
		{
			const s=this.goals.get(g.key),us=this.members(s.initialGroup).filter(u=>pool.has(u));
			for(const u of us){base.set(u,g.key);pool.delete(u);}
		}
		for(const g of holds)
		{
			const old=[...pool].filter(u=>this.assignments.get(u)===g.key&&this.goals.get(g.key)?.type==='HOLD_ZONE'&&(g.holdEligible.has(u)||g.contested&&this.inside(u,g.zoneId,ctx.graph)));
			const keep=g.contested?old:this.initialGarrison(old,g,ctx,pool);
			for(const u of keep){base.set(u,g.key);pool.delete(u);}
		}
		// New/deficient HOLD can reserve a minimum from uncommitted local GUARD troops
		// before grouping the remainder. Do not cut an existing HOLD surplus into two forces.
		const oldHoldOrigin=u=>[...this.goals.values()].some(s=>s.type==='HOLD_ZONE'&&this.inside(u,s.zoneId,ctx.graph));
		for(const g of [...holds].sort((a,b)=>Number(b.contested)-Number(a.contested)||b.value-a.value||a.key.localeCompare(b.key)))
		{
			const kept=[...base].filter(([,k])=>k===g.key).map(([u])=>u);let strength=this.force(kept),count=kept.length;
			const candidates=[...pool].filter(u=>g.holdEligible.has(u)&&(!oldHoldOrigin(u)||this.inside(u,g.zoneId,ctx.graph)))
				.sort((a,b)=>Number(this.inside(b,g.zoneId,ctx.graph))-Number(this.inside(a,g.zoneId,ctx.graph))||this.travelTurns(a,g,ctx.maps)-this.travelTurns(b,g,ctx.maps)||a.id-b.id);
			for(const u of this.holdRoster(candidates,this.automaticHoldRequired(g)-strength,g.capacity-count,g,ctx)){base.set(u,g.key);pool.delete(u);}
		}
		const groups=fresh.length?this.buildForces([...pool],ctx.graph):[],edges=groups.map(group=>fresh.map(g=>this.forceEdge(group,g,ctx)));
		const selected=fresh.map(()=>[]),chosen=new Map(base),limit=this.config.maxAssignmentTrials;
		let visited=0;
		const walk=i=>{
			if(visited>=limit){ctx.truncated=true;return;}
			if(i===groups.length)
			{
				visited++;ctx.trials++;this.finishTrial(goals,holds,locked,fresh,selected,chosen,ctx,accept);return;
			}
			const targets=fresh.map((g,j)=>({j,value:g.value/(1+(edges[i][j]?.eta??Infinity)/this.config.operationTimeTau)})).filter(a=>edges[i][a.j]).sort((a,b)=>b.value-a.value);
			for(const {j} of targets)
			{
				selected[j].push(edges[i][j]);for(const u of groups[i].members)chosen.set(u,fresh[j].key);
				walk(i+1);selected[j].pop();for(const u of groups[i].members)chosen.delete(u);
			}
			walk(i+1);
		};
		walk(0);
	}

	finishTrial(goals,holds,locked,fresh,selected,chosen,ctx,accept)
	{
		const assignments=new Map(chosen),ops=new Map(),details=[],removed=[],futureHeld=[],transitionHeld=[];
		let time=0,preparing=0,prepBonus=0,combat=[];
		if(ctx.homeDefense?.controlled)transitionHeld.push(ctx.homeDefense.homeZone);
		if(ctx.homeDefense?.futureControlled){futureHeld.push(ctx.homeDefense.homeZone);time=Math.max(time,Math.ceil(ctx.homeDefense.guardReadyETA||0));}
		for(const g of locked)
		{
			const state=this.goals.get(g.key),members=this.members(state.initialGroup).filter(u=>!ctx.reserved.has(u));
			const reachable=members.filter(u=>Number.isFinite(this.travelTurns(u,g,ctx.maps)));
			const strength=this.force(reachable),route=this.assessRoutes(reachable.map(u=>this.pathFromMap(u,g,ctx.maps)),g,ctx);
			const required=this.required17(g,ctx,route),ready=strength>=required;
			const eta=Math.max(0,...reachable.map(u=>Math.max(0,(state.taskForces?.find(f=>f.memberIds.includes(u.id)&&!f.launched)?.startTurn??this.turn)-this.turn)+Math.ceil(this.travelTurns(u,g,ctx.maps))));
			ops.set(g.key,{strength:this.force(members),required,ready,eta,forces:state.taskForces,route,locked:true});
		}
		for(let i=0;i<fresh.length;i++)
		{
			const g=fresh[i],op=this.operation(g,selected[i],ctx);if(!op)return;
			if(!op.ready)
			{
				if(++preparing>1||this.isCommitted(this.goals.get(g.key)))return;
				// Do not mobilize away from a retained/abandoned HOLD for an understrength operation.
				if(selected[i].some(e=>e.group.members.some(u=>this.goals.get(this.assignments.get(u))?.type==='HOLD_ZONE'&&
					!holds.some(h=>h.key===this.assignments.get(u)))))return;
				const ratio=Math.min(1,op.strength/op.required);
				prepBonus+=this.config.preparationValue*Math.min(g.value,20)*this.readinessValue(g,ratio)/(1+op.eta/this.config.operationTimeTau);
			}
			ops.set(g.key,op);
		}
		// Fill minimum HOLD garrisons using remaining units, prefer actual occupants and shortest ETA.
		const membersOf=g=>[...assignments].filter(([,k])=>k===g.key).map(([u])=>u);
		const free=()=>ctx.available.filter(u=>!assignments.has(u));
		const addHold=(g,u)=>{assignments.set(u,g.key);};
		for(const g of [...holds].sort((a,b)=>Number(b.contested)-Number(a.contested)||b.value-a.value||a.key.localeCompare(b.key)))
		{
			let strength=this.force(membersOf(g));
			const options=free().filter(u=>g.holdEligible.has(u)).sort((a,b)=>Number(this.inside(b,g.zoneId,ctx.graph))-Number(this.inside(a,g.zoneId,ctx.graph))||this.travelTurns(a,g,ctx.maps)-this.travelTurns(b,g,ctx.maps)||a.id-b.id);
			for(const u of this.holdRoster(options,this.automaticHoldRequired(g)-strength,g.capacity-membersOf(g).length,g,ctx)){addHold(g,u);strength+=this.strength(u);}
			if(strength<g.required&&!g.contested&&this.goals.get(g.key)?.type!=='HOLD_ZONE')return;
		}
		// Keep unneeded surplus in its existing HOLD, send released groups and eligible GUARD batches forward.
		for(const u of free())
		{
			const h=holds.find(g=>this.assignments.get(u)===g.key&&g.holdEligible.has(u));
			if(h&&membersOf(h).length<h.capacity)addHold(h,u);
		}
		const batch=this.force(free())>=this.config.guardReserveThreshold||fresh.length>0;
		for(const u of free())
		{
			if(!batch&&this.goals.get(this.assignments.get(u))?.type!=='HOLD_ZONE')continue;
			const options=holds.filter(g=>this.allowHoldReserve(g,u)&&g.holdEligible.has(u)&&membersOf(g).length<g.capacity).sort((a,b)=>
				(b.value+1)/(1+this.travelTurns(u,b,ctx.maps)/this.config.travelTau)/(1+this.force(membersOf(b)))-
				(a.value+1)/(1+this.travelTurns(u,a,ctx.maps)/this.config.travelTau)/(1+this.force(membersOf(a)))||a.key.localeCompare(b.key));
			if(options.length)addHold(options[0],u);
		}
		for(const g of holds)
		{
			const us=membersOf(g),strength=this.force(us),timing=this.garrisonTiming(g,us,ctx),inside=timing.presentStrength;
			if(inside>=g.required&&!g.contested&&this.baseline.heldZones.includes(g.zoneId))transitionHeld.push(g.zoneId);
			const established=this.baseline.heldZones.includes(g.zoneId);
			if(strength>=g.required&&timing.garrisonReadyETA!=null&&!g.contested&&(!timing.lateGarrison||established))
			{
				futureHeld.push(g.zoneId);time=Math.max(time,Math.ceil(timing.garrisonReadyETA??0));
			}
			details.push({...g,...timing,availableReserve:g.contested?0:Math.max(0,inside-this.force(this.garrison(us.filter(u=>this.inside(u,g.zoneId,ctx.graph)),g,ctx.graph))),strength,status:'EXECUTING',assigned:us.map(u=>this.assignmentItem(u,g,this.travelTurns(u,g,ctx.maps)))});
		}
		for(const g of locked.concat(fresh))
		{
			const op=ops.get(g.key),us=membersOf(g);
			if(op.ready&&!this.isSpecialOperation(g))
			{
				removed.push(...(g.enemies||[]).map(e=>e.id));combat.push(...(g.enemies||[]));time=Math.max(time,op.eta);
				if(g.type==='CAPTURE_ZONE')futureHeld.push(g.zoneId);
			}
			details.push({...g,required:op.required,strength:op.strength,status:op.locked?this.goals.get(g.key).phase:op.ready?'SCHEDULED':'PREPARING',op,
				assigned:us.map(u=>this.assignmentItem(u,g,this.travelTurns(u,g,ctx.maps)))});
		}
		this.evaluateTrial({details,assignments,transitionHeld,futureHeld,removed,time,preparing,prepBonus,combat,ctx},accept);
	}

	evaluateTrial({details,assignments,transitionHeld,futureHeld,removed,time,preparing,prepBonus,combat,ctx},accept)
	{
		const holds=details.filter(g=>g.type==='HOLD_ZONE');
		const now=this.position(transitionHeld),after=this.position(futureHeld,removed),loss=now.score-this.baseline.score,gain=after.score-now.score;
		if(preparing&&loss<-1e-8)return;
		const bonus=this.combatValue(combat),discount=1/(1+time/this.config.operationTimeTau);
		const score=loss+this.config.strategicRisk*discount*(gain+bonus)+prepBonus;
		const evaluation={current:this.baseline.score,transition:now.score,future:after.score,transitionDelta:loss,gain,combatBonus:bonus,eta:time,discount,prepBonus,score,
			transitionHeld:now.heldZones,futureHeld:after.heldZones,removedEnemyIds:[...new Set(removed)],components:{current:this.baseline.components,transition:now.components,future:after.components}};
		// For equal scores, prefer less obligatory garrison, then more participating offensive force and less unused force.
		const cost=holds.reduce((n,g)=>n+g.required,0)+details.filter(g=>g.type==='CAPTURE_ZONE').reduce((n,g)=>n+(g.holdRequired||0),0),offensive=details.filter(g=>this.isOffensive(g.type)&&g.op.ready).reduce((n,g)=>n+g.strength,0);
		const tie=[-cost,offensive,this.force([...assignments.keys()])];
		accept({goals:details,assignments,score,evaluation,tie});
	}

	compatible(goals,g)
	{
		return !goals.some(h=>h.key===g.key||h.zoneId===g.zoneId&&(h.type!=='HOLD_ZONE'||g.type!=='HOLD_ZONE'));
	}
	withinLimits(goals)
	{
		// CAPTURE reserves a future HOLD slot, even while the operation is running.
		return goals.filter(g=>this.isOffensive(g.type)).length<=this.config.maxOffensiveGoals&&
			goals.filter(g=>g.type==='HOLD_ZONE'||g.type==='CAPTURE_ZONE').length<=this.config.maxHoldGoals;
	}
	better(a,b)
	{
		if(!b)return true;if(Math.abs(a.score-b.score)>1e-8)return a.score>b.score;
		for(let i=0;i<a.tie.length;i++)if(a.tie[i]!==b.tie[i])return a.tie[i]>b.tie[i];return false;
	}
	selectPortfolio(candidates,ctx)
	{
		let best=null,previous=null,visited=0;const plans=[],old=new Set(this.activeKeys),started=Date.now();
		const same=p=>p.goals.length===old.size&&p.goals.every(g=>old.has(g.key)&&this.goals.get(g.key)?.type===g.type);
		const visit=(gs,start)=>{
			visited++;let local=null;this.trial(gs,ctx,p=>{if(this.better(p,local))local=p;});
			if(local){plans.push(local);if(this.better(local,best))best=local;if(same(local)&&this.better(local,previous))previous=local;}
			for(let i=start;i<candidates.optional.length;i++)
			{
				const g=candidates.optional[i],next=gs.concat(g);
				if(this.compatible(gs,g)&&this.withinLimits(next))visit(next,i+1);
			}
		};
		visit(candidates.mandatory,0);
		const redundantRelease=previous&&best&&Math.abs(best.score-previous.score)<1e-8&&best.tie[0]>previous.tie[0]&&this.canReleaseTie(best,previous,ctx);
		const chosen=previous&&best&&!redundantRelease&&best.score<previous.score+this.config.positionReplacementMargin?previous:best;
		ctx.portfolioSearch={visited,feasible:plans.length,mandatory:candidates.mandatory.length,optional:candidates.optional.length,elapsedMs:Date.now()-started};
		return {chosen,plans,best,previous};
	}

	// Stable orders: waiting groups hold where they already are; launched groups never rally elsewhere.
	writeOrder(u,state,graph,enemies)
	{
		const ai=this.ai,old=ai.getOrder(u),z=this.zone(state.zoneId,graph),tf=state.taskForces?.find(f=>f.memberIds.includes(u.id));
		let type='hold',target=null,pos=z?[z.x,z.y]:[u.mapX,u.mapY],options={state:{graphGoalKey:state.key,graphGoalType:state.type,graph17:true}};
		if(state.type==='HOLD_ZONE')Object.assign(options,{areaMode:'graphZone',state:{...options.state,areaMode:'graphZone',zoneId:state.zoneId}});
		else if(state.phase==='PREPARING'||tf&&!tf.launched)
		{
			const origin=tf?.zoneId||this.areaAt(graph,u.mapX,u.mapY),room=this.zone(origin,graph);
			if(this.homeZone(graph)&&this.inside(u,this.homeZone(graph),graph)){type='guard';target=ai.player.wizard;pos=[target.mapX,target.mapY];}
			else if(room&&this.inside(u,origin,graph)){pos=[room.x,room.y];Object.assign(options,{areaMode:'graphZone',state:{...options.state,areaMode:'graphZone',zoneId:origin}});}
			else {pos=state.waitPositions?.[u.id]||[u.mapX,u.mapY];options.radius=1;}
		}
		else
		{
			const g=this.liveGoal(state,graph,enemies);
			if(g)target=state.type==='ATTACK_WIZARD'?g.target:this.captureTarget(u,g,graph);
			if(target){type='engage';pos=[target.mapX,target.mapY];options.reason=state.type==='CLEANUP_ZONE'?'cleanup':'attack';}
			else if(state.type==='CAPTURE_ZONE'&&z){Object.assign(options,{areaMode:'graphZone',state:{...options.state,areaMode:'graphZone',zoneId:state.zoneId}});}
			else {pos=[u.mapX,u.mapY];options.radius=1;}
		}
		const os=old?.state,ns=options.state;
		if(AIOrder.type(old)===type&&AIOrder.target(old)===target&&os?.graph17&&os.graphGoalKey===state.key&&os.graphGoalType===state.type&&os.areaMode===ns.areaMode&&os.zoneId===ns.zoneId&&
			(type==='engage'||AIOrder.targetPos(old)?.join(',')===pos.join(',')))return;
		if(type==='engage')ai.setEngageOrder(u,target,options);else if(type==='guard')ai.setOrder(u,AIOrder.create('guard',target,pos,options));else ai.setHoldOrder(u,pos,options);
	}

	resumeOrder(unit)
	{
		if(this.homeGuards?.has(unit)||this.homeInterceptors?.has(unit)&&!AIOrder.target(this.ai.getOrder(unit))){this.fallbackGuard(unit);return true;}
		const s=this.goals.get(this.assignments.get(unit));
		if(!s||s.finished||!this.lastGraph)return false;
		this.writeOrder(unit,s,this.lastGraph,this.known());return true;
	}

	advance(graph,enemies,reserved,holdGoals,threats=null)
	{
		for(const s of [...this.goals.values()])if(this.isOffensive(s.type)&&!this.isSpecialOperation(s))
		{
			if(s.phase==='PREPARING')
			{
				const strength=this.force(this.members(s.initialGroup).filter(u=>!reserved.has(u)));
				if(this.turn-(s.lastProgressTurn??s.createdTurn??this.turn)>this.config.preparingTimeout&&strength<=(s.lastStrength??0)+this.config.minProgress)
				{this.endOperation(s,'ABORTED','preparation timeout',this.config.preparingCooldownTurns);this.goals.delete(s.key);}
				continue;
			}
			const members=this.members(s.initialGroup),live=members.filter(u=>!reserved.has(u)),g=this.liveGoal(s,graph,enemies);
			const target=s.type==='ATTACK_WIZARD'?units.find(u=>u.id===s.targetId):null;
			const local=enemies.filter(e=>this.inside(e,s.zoneId,graph));
			if(s.type==='ATTACK_WIZARD'&&(!target||target.died)||s.type==='CLEANUP_ZONE'&&!local.length)
			{this.endOperation(s,'COMPLETED',s.type==='CLEANUP_ZONE'?'zone cleared of known enemies':'objective eliminated');this.goals.delete(s.key);continue;}
			if(s.type==='CAPTURE_ZONE'&&!local.length&&live.some(u=>this.inside(u,s.zoneId,graph)))
			{
				const h=holdGoals.find(h=>h.zoneId===s.zoneId),inside=live.filter(u=>this.inside(u,s.zoneId,graph));
				if(h&&inside.length)
				{
					this.finishGoal(s.key,'COMPLETED','captured and secured');
					const hold={key:s.key,type:'HOLD_ZONE',zoneId:s.zoneId,phase:'EXECUTING',status:'EXECUTING',requiredStrength:h.required,goalValue:s.goalValue,pinUntil:this.turn};
					this.goals.set(s.key,hold);for(const u of members){this.assignments.set(u,s.key);if(!reserved.has(u))this.writeOrder(u,hold,graph,enemies);}continue;
				}
			}
			if(!g||!members.length||this.force(live)<s.plannedStrength*this.config.abortLossThreshold&&this.force(live)<(g?this.required17(g,{graph,enemies,threats},{ordinary:0,wizards:0,enemyIds:[]}):Infinity))
			{this.endOperation(s,'ABORTED',!g?'target no longer known':'critical losses');this.goals.delete(s.key);continue;}
			if(s.type==='ATTACK_WIZARD'){s.zoneId=g.zoneId;s.x=g.x;s.y=g.y;}
			// Once started a force stays launched. No repeated postponement of other groups.
			for(const f of s.taskForces||[])if(this.turn>=f.startTurn)f.launched=true;
			s.phase=s.status=s.taskForces.every(f=>f.launched)?'ASSAULT':'SCHEDULED';
		}
	}

	commit17(plan,ctx)
	{
		const old=this.goals,next=new Map(),assignments=new Map(plan.assignments);
		for(const g of plan.goals)
		{
			const prior=old.get(g.key),members=g.assigned.map(a=>a.unit),op=g.op;
			let s;
			if(op?.locked)s=prior;
			else if(g.type==='HOLD_ZONE')s={key:g.key,type:g.type,zoneId:g.zoneId,phase:'EXECUTING',status:'EXECUTING',pinUntil:prior?.pinUntil,contested:g.contested};
			else
			{
				s={key:g.key,type:g.type,zoneId:g.zoneId,x:g.x,y:g.y,targetId:g.target?.id,phase:g.status,status:g.status,
					holdRequired:g.holdRequired,taskForces:op.forces,initialGroup:members.map(u=>u.id),plannedStrength:op.strength,routeEstimate:op.route,
					waitPositions:Object.fromEntries(members.map(u=>[u.id,[u.mapX,u.mapY]])),createdTurn:prior?.phase==='PREPARING'?prior.createdTurn:this.turn,
					lastProgressTurn:prior?.phase==='PREPARING'&&op.strength<=(prior.lastStrength??0)+this.config.minProgress?prior.lastProgressTurn:this.turn,lastStrength:op.strength};
				if(op.ready){for(const f of s.taskForces)if(f.startTurn<=this.turn)f.launched=true;s.phase=s.status=s.taskForces.every(f=>f.launched)?'ASSAULT':'SCHEDULED';}
			}
			if(op?.locked)s.routeEstimate=op.route;
			s.requiredStrength=g.required;s.assignedStrength=g.strength;s.goalValue=g.value;s.readiness=Math.min(1,g.strength/g.required);next.set(g.key,s);
			g.status=g.phase=s.phase;g.readiness=s.readiness;g.taskForces=s.taskForces;g.plannedStrength=s.plannedStrength;g.routeEstimate=s.routeEstimate;
			if(g.type==='HOLD_ZONE')g.contested=s.contested;
		}
		for(const [key,s] of old)if(!next.has(key))this.finishGoal(key,'RELEASED',this.portfolioReleaseReason(s,plan));
		// Preserve a detached interceptor's membership in a frozen roster, not in a released goal.
		for(const u of ctx.reserved){const k=this.assignments.get(u),s=next.get(k);if(s&&this.isCommitted(s)&&s.initialGroup.includes(u.id))assignments.set(u,k);}
		this.goals=next;this.activeKeys=[...next.keys()];this.assignments=assignments;
		for(const u of this.ai.player.units)if(u&&!u.died&&u!==this.ai.player.wizard)
		{
			const s=next.get(assignments.get(u));if(u.aiControl)u.aiControl.graphAssignment=s?{key:s.key,type:s.type,phase:s.phase,status:s.status,readiness:s.readiness}:null;
			if(ctx.reserved.has(u))continue;
			if(s)this.writeOrder(u,s,ctx.graph,ctx.enemies);else this.fallbackGuard(u);
		}
	}

	plan(midTurn=false)
	{
		const ai=this.ai;if(!midTurn)this.turn++;
		const graph=ai.getTopologyGraph(),wizard=ai.player.wizard,enemies=this.known();
		const valid=graph?.free&&wizard&&!wizard.died&&graph.free[wizard.mapY*graph.width+wizard.mapX];
		if(this.lastGraph&&this.lastGraph!==graph){this.goals.clear();this.assignments.clear();this.activeKeys=[];this.cooldowns.clear();ai.holdCoordinator?.areas?.clear();ai.holdCoordinator?.groups?.clear();}
		const visible=valid?this.visibleZones(graph):new Set(),observed=valid?this.observed(graph,visible):null,threats=valid?this.holdThreats(graph,visible,observed,enemies):null;
		if(valid)this.releaseHomeGoal(graph);
		const reserved=valid?this.wizardDefense(graph,enemies,threats,midTurn):this.defendWizard(midTurn);
		if(midTurn&&this.lastGraph===graph&&valid)
		{
			for(const u of ai.player.units)if(u&&!u.died&&u!==ai.player.wizard&&!reserved.has(u)&&ai.canStillAct(u))
			{
				const control=ai.ensureUnitAIControl(u);control.target=null;control.plan=null;control.action=null;
				if(!this.resumeOrder(u))this.fallbackGuard(u);
			}
			if(this.lastDecision){this.lastDecision.reserved=[...reserved];this.lastDecision.wizardDefense=this.wizardDefenseInfo;}return;
		}
		this.lastGraph=graph;
		const available=ai.player.units.filter(u=>u&&!u.died&&u!==wizard&&!reserved.has(u)&&this.strength(u)>0);
		if(!valid)
		{
			this.wizardDefenseInfo=null;this.homeGuards=new Set();this.homeInterceptors=new Set();this.wizardAlert=null;
			this.goals.clear();this.assignments.clear();this.activeKeys=[];for(const u of available){if(u.aiControl)u.aiControl.graphAssignment=null;this.fallbackGuard(u);}
			this.lastDecision={turn:this.turn,goals:[],candidates:[],score:0,reason:'position unavailable',reserved:[...reserved]};return;
		}
		const holds=graph.zones.filter(z=>visible.has(z.id)&&z.id!==this.homeZone(graph)).map(z=>this.holdGoal(z,graph,observed,threats));
		this.advance(graph,enemies,reserved,holds,threats);
		const held=this.currentHeld(available,graph,holds);
		if(this.wizardDefenseInfo?.controlled)held.push(this.wizardDefenseInfo.homeZone);
		this.evaluator=new AIStrategicPosition(graph,{home:[wizard.mapX,wizard.mapY],heldZones:held,enemies:enemies.map(e=>({id:e.id,x:e.mapX,y:e.mapY,wizard:e===e.player?.wizard,strength:this.strength(e)}))});
		this.positionCache=new Map();this.baseline=this.position(held);
		const candidates=this.makeCandidates(graph,visible,observed,threats,enemies,holds),all=candidates.mandatory.concat(candidates.optional);
		const maps=new Map(available.map(u=>[u,this.defenseMaps.get(u)])),ctx={graph,enemies,available,reserved,maps,threats,homeDefense:this.wizardDefenseInfo,edges:new Map(),trials:0,truncated:false};
		this.assessHoldRoutes(all,available,maps,graph);
		// A nearby surviving contested defender may return to the fight even if a normal
		// new HOLD route would be rejected for passing a hostile cell.
		for(const g of all.filter(g=>g.type==='HOLD_ZONE'&&g.contested))for(const u of available)
			if(g.contestedDefenderIds?.includes(u.id)&&Number.isFinite(this.travelTurns(u,g,maps)))g.holdEligible.add(u);
		for(const g of all.filter(g=>g.type==='HOLD_ZONE'))
		{
			// Bound reinforcement by usable cells, not by the room rectangle.
			g.capacity=0;
			for(let i=0;i<graph.areaZone.length;i++)if(graph.areaZone[i]===g.zoneId&&graph.free[i])
			{
				const x=i%graph.width,y=(i/graph.width)|0,occupant=getUnitAtMap(x,y);
				if(occupant&&(occupant===wizard||reserved.has(occupant)))continue;
				if(available.some(u=>g.holdEligible.has(u)&&this.assemblyPlanner.passable(x,y,[u],0,graph)))g.capacity++;
			}
		}
		const {chosen,plans,best,previous}=this.selectPortfolio(candidates,ctx);
		if(!chosen)
		{
			// Mandatory defenders/operations must survive even if a damaged garrison cannot fill a trial.
			for(const u of available)if(!this.resumeOrder(u))this.fallbackGuard(u);
			this.lastDecision={turn:this.turn,goals:[],candidates:all,score:0,reason:'no feasible portfolio; preserve orders',portfolioSearch:ctx.portfolioSearch,wizardDefense:this.wizardDefenseInfo,reserved:[...reserved],available:available.length};return;
		}
		if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('strategy'))AITraceRecorder.portfolios(this,plans,chosen,previous,new Set(),ctx.offensiveFeasibility);
		this.commit17(chosen,ctx);
		this.lastDecision={turn:this.turn,goals:chosen.goals,candidates:all,score:chosen.score,allocationScore:chosen.score,
			positionPortfolio:{...chosen.evaluation,trials:ctx.trials,portfolioCount:plans.length,truncated:ctx.truncated,...(ctx.guardForecastRejected?{guardForecastRejected:ctx.guardForecastRejected}:{}),...(ctx.offensiveFeasibility?{offensiveFeasibility:ctx.offensiveFeasibility}:{})},
			available:available.length,reserved:[...reserved],portfolioSearch:ctx.portfolioSearch,wizardDefense:this.wizardDefenseInfo,reason:chosen===previous&&chosen!==best?'position persistence':'best positional portfolio'};
	}
}
AIStrategicPlannerRegistry.register('graph17',ai=>new Graph17StrategicPlanner(ai));
