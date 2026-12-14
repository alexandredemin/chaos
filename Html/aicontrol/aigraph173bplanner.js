// S1.7.4a: defensive portfolios with coordinated routes and minimum garrisons.
// Keep the historical graph173b ID and save format for compatibility.
// Keep graph17 (S1.7.3a.1) selectable as a control strategy.
class Graph173bStrategicPlanner extends Graph17StrategicPlanner
{
	constructor(ai,config={})
	{
		super(ai,{...AI_GRAPH_S173B_CONFIG,...config});
		this.defenseThreats=new Map();
	}
	exportState(){return {...super.exportState(),version:4};}
	restoreState(data){return data?.version===4&&super.restoreState({...data,version:3});}
	isOffensive(type){return type==='REINFORCE_ZONE'||super.isOffensive(type);}
	isSpecialOperation(g){return g.type==='REINFORCE_ZONE';}
	reinforceKey(id){return 'reinforce:'+id;}
	controlMinimum(g,graph)
	{
		const z=this.zone(g.zoneId,graph);
		return Math.max(this.config.minHoldStrength,Math.min(7,2+(z?.area||0)/45));
	}
	currentHeld(available,graph,holdGoals)
	{
		return holdGoals.filter(g=>this.goals.get(g.key)?.type==='HOLD_ZONE'&&!g.contested&&!g.localThreat&&this.force(available.filter(u=>
			this.assignments.get(u)===g.key&&this.inside(u,g.zoneId,graph)&&AIOrder.is(this.ai.getOrder(u),'hold')))>=this.controlMinimum(g,graph)).map(g=>g.zoneId);
	}

	// A threatened HOLD keeps its old defenders; new forces must compete as operations.
	isDefending(g){return g.type==='HOLD_ZONE'&&(g.contested||this.defenseThreats.has(g.zoneId));}
	automaticHoldRequired(g){return this.isDefending(g)?0:super.automaticHoldRequired(g);}
	allowHoldReserve(g,u){return !this.isDefending(g)||this.assignments.get(u)===g.key;}
	mandatoryGoal(g,state)
	{
		return this.isCommitted(state)||g.type==='HOLD_ZONE'&&state?.type==='HOLD_ZONE'&&
			(state.pinUntil>=this.turn||this.isCommitted(this.goals.get(this.reinforceKey(g.zoneId))));
	}

	// Each enemy is assigned to at most one existing threatened room for the forecast.
	// Local attacks have precedence; a remote wizard is not assumed to join an assault.
	prepareDefenseForecast(holds,graph)
	{
		const choices=new Map(),horizon=this.config.defenseForecastHorizon;
		for(const h of holds)
		{
			if(this.goals.get(h.key)?.type!=='HOLD_ZONE')continue;
			const present=[...this.assignments].some(([u,k])=>k===h.key&&!u.died&&this.inside(u,h.zoneId,graph));
			if(!present&&!h.contested&&!this.baseline.heldZones.includes(h.zoneId))continue;
			for(const e of h.enemyArrivals||[])if(e.eta<=horizon&&(e.local||!e.wizard))
			{
				const old=choices.get(e.enemyId);
				if(!old||Number(e.local)>Number(old.enemy.local)||e.local===old.enemy.local&&
					(e.eta<old.enemy.eta||e.eta===old.enemy.eta&&h.zoneId<old.hold.zoneId))choices.set(e.enemyId,{hold:h,enemy:e});
			}
		}
		this.defenseThreats=new Map();
		for(const {hold,enemy} of choices.values())
		{
			if(!this.defenseThreats.has(hold.zoneId))this.defenseThreats.set(hold.zoneId,{hold,enemies:[]});
			this.defenseThreats.get(hold.zoneId).enemies.push(enemy);
		}
		for(const f of this.defenseThreats.values())f.enemies.sort((a,b)=>a.eta-b.eta||a.enemyId-b.enemyId);
	}

	makeCandidates(graph,visible,observed,threats,enemies,holds)
	{
		this.prepareDefenseForecast(holds,graph);
		const result=super.makeCandidates(graph,visible,observed,threats,enemies,holds);
		const candidates=result.mandatory.concat(result.optional);
		for(const h of candidates.filter(g=>g.type==='HOLD_ZONE'&&this.isDefending(g)))
		{
			const key=this.reinforceKey(h.zoneId),state=this.goals.get(key);
			if(this.isCommitted(state))continue; // super already includes the live operation
			if((this.cooldowns.get(key)||0)>this.turn)continue;
			const forecast=this.defenseThreats.get(h.zoneId);if(!forecast)continue;
			const members=[...this.assignments].filter(([u,k])=>k===h.key&&!u.died).map(([u])=>u);
			const assigned=this.force(members),hostile=forecast.enemies.reduce((n,e)=>n+e.strength,0);
			const timing=this.forecast(forecast,members,[],{graph,maps:this.defenseMaps||this.unitDistances(members)});
			const required=Math.max(0,hostile-assigned,h.required-assigned,timing.deficit);
			// Even a nominally full roster can be late; the trial decides timely adequacy.
			const value=this.defenseValue(h.zoneId,forecast.enemies);
			result.optional.push({...h,key,type:'REINFORCE_ZONE',parentKey:h.key,required:Math.max(AI_MATRIX_EPS,required),value,contested:false,enemies:[]});
		}
		return result;
	}

	liveGoal(state,graph,enemies)
	{
		if(!this.isSpecialOperation(state))return super.liveGoal(state,graph,enemies);
		const z=this.zone(state.zoneId,graph);if(!z)return null;
		return {key:state.key,type:state.type,zoneId:state.zoneId,parentKey:this.zoneKey(state.zoneId),x:z.x,y:z.y,enemies:[],
			required:state.requiredStrength,value:state.goalValue??0};
	}
	compatible(goals,g)
	{
		return super.compatible(goals.filter(h=>h.zoneId!==g.zoneId||
			!((h.type==='HOLD_ZONE'&&this.isSpecialOperation(g))||(g.type==='HOLD_ZONE'&&this.isSpecialOperation(h)))),g);
	}
	trial(goals,ctx,accept)
	{
		if(goals.some(g=>this.isSpecialOperation(g)&&!goals.some(h=>h.type==='HOLD_ZONE'&&h.zoneId===g.zoneId)))return;
		return super.trial(goals,ctx,accept);
	}

	required17(g,ctx,route){return this.isSpecialOperation(g)?Math.max(AI_MATRIX_EPS,g.required):super.required17(g,ctx,route);}
	// Earliest adequate arrival cohort, then exact minimum sufficient indivisible strength.
	// Keep all present defenders if they cannot cover the requirement alone and fit the capacity.
	minimumRoster(options,required,capacity=Infinity,eta=()=>0)
	{
		if(required<=AI_MATRIX_EPS||capacity<=0)return [];
		const entries=options.map((u,i)=>({u,i,eta:eta(u),s:this.strength(u)})).filter(e=>e.s>0&&Number.isFinite(e.eta));
		entries.sort((a,b)=>a.eta-b.eta||a.i-b.i||a.u.id-b.u.id);
		const cap=Math.min(entries.length,Number.isFinite(capacity)?Math.max(0,Math.floor(capacity)):entries.length);
		if(!cap)return [];
		const strongest=(es,n)=>[...es].sort((a,b)=>b.s-a.s||a.eta-b.eta||a.i-b.i).slice(0,n);
		const total=es=>es.reduce((n,e)=>n+e.s,0);
		if(total(strongest(entries,cap))<required-AI_MATRIX_EPS)return strongest(entries,cap).map(e=>e.u);
		let eligible=[];
		for(const e of entries)
		{
			eligible.push(e);
			if(total(strongest(eligible,cap))>=required-AI_MATRIX_EPS)
			{eligible=entries.filter(a=>a.eta<=e.eta);break;}
		}
		let fixed=eligible.filter(e=>e.eta===0);
		if(total(fixed)>=required-AI_MATRIX_EPS||fixed.length>cap||total(fixed)+total(strongest(eligible.filter(e=>e.eta!==0),cap-fixed.length))<required-AI_MATRIX_EPS)fixed=[];
		const pool=eligible.filter(e=>!fixed.includes(e)),need=required-total(fixed),slots=cap-fixed.length;
		// Positive strengths: only keep states below the target, plus the best sufficient sum.
		// Current combat values are integers or half-integers; equal sums need only the shortest roster.
		const sums=new Map([[0,[]]]);let best=null,bestSum=Infinity;
		for(const e of pool)for(const [sum,roster] of [...sums])
		{
			if(roster.length>=slots)continue;
			const next=sum+e.s,chosen=roster.concat(e);
			if(next>=need-AI_MATRIX_EPS)
			{
				if(next<bestSum-AI_MATRIX_EPS||Math.abs(next-bestSum)<=AI_MATRIX_EPS&&chosen.length<best.length){best=chosen;bestSum=next;}
			}
			else if(!sums.has(next)||chosen.length<sums.get(next).length)sums.set(next,chosen);
		}
		return fixed.concat(best||strongest(pool,slots)).map(e=>e.u);
	}
	garrisonETA(u,g,ctx)
	{
		const cache=ctx.zoneETAs||(ctx.zoneETAs=new Map()),key=u.id+':'+g.zoneId;
		if(!cache.has(key))cache.set(key,this.zoneETA(u,g.zoneId,ctx.graph,ctx.maps));
		return cache.get(key);
	}
	garrison(us,g,graph,ctx=null)
	{
		return this.minimumRoster(us,g.required,Infinity,u=>ctx?this.garrisonETA(u,g,ctx):this.inside(u,g.zoneId,graph)?0:1);
	}
	initialGarrison(old,g,ctx,pool)
	{
		if(this.goals.get(g.key)?.type!=='HOLD_ZONE')return [];
		// A local eligible replacement may be better than retaining an incoming old assignee.
		const local=this.isDefending(g)?[]:[...pool].filter(u=>!old.includes(u)&&g.holdEligible.has(u)&&this.inside(u,g.zoneId,ctx.graph));
		return this.minimumRoster(old.concat(local),g.required,Math.max(g.capacity??0,old.length),u=>this.garrisonETA(u,g,ctx));
	}
	holdRoster(options,required,capacity,g,ctx)
	{
		return this.minimumRoster(options,required,capacity,u=>this.garrisonETA(u,g,ctx));
	}
	allowForceRoute(g,strength,union)
	{
		// Aid still moves independently; offensive feasibility is tested after grouping.
		return !this.isSpecialOperation(g)||super.allowForceRoute(g,strength,union);
	}
	// Each hostile physical room is one battle site; in corridors use the exact enemy cell.
	// A force only contributes the members whose paths actually traverse that site.
	routeContacts(edge,g,ctx)
	{
		const graph=ctx.graph,W=graph.width,objective=g.target?this.areaAt(graph,g.target.mapX,g.target.mapY):g.zoneId;
		const site=(x,y)=>{const a=this.areaAt(graph,x,y);return a?'zone:'+a:'cell:'+ (y*W+x);};
		const hostile=new Map();
		for(const e of ctx.enemies)
		{
			if(e===g.target||e.id===g.targetId||objective>0&&this.areaAt(graph,e.mapX,e.mapY)===objective)continue;
			const k=site(e.mapX,e.mapY);if(!hostile.has(k))hostile.set(k,[]);hostile.get(k).push(e);
		}
		const visits=new Map();
		for(let i=0;i<edge.group.members.length;i++)
		{
			const u=edge.group.members[i],data=ctx.maps.get(u),d=data?.distances||data,speed=Math.max(1,u.config?.features?.move||1),seen=new Set();
			for(const [x,y] of [[u.mapX,u.mapY],...edge.paths[i].cells])
			{
				const k=site(x,y);if(!hostile.has(k)||seen.has(k))continue;seen.add(k);
				const eta=Math.ceil(Math.max(0,((d?.[y]?.[x]??0)-1))/speed);
				if(!visits.has(k))visits.set(k,{site:k,enemyIds:hostile.get(k).map(e=>e.id),first:eta,ready:eta,strength:0});
				const v=visits.get(k);v.first=Math.min(v.first,eta);v.ready=Math.max(v.ready,eta);v.strength+=this.strength(u);
			}
		}
		return [...visits.values()];
	}
	// Check each site at its first contact. The first TF is treated as atomic; other
	// TFs contribute only if their participating members reach it within the slack.
	// Once a site is cleared it is not charged twice; no permanent union after paths diverge.
	checkRouteContacts(edges,delays,ctx)
	{
		const sites=new Map(),checks=[],slack=this.config.routeSupportSlack;
		for(let i=0;i<edges.length;i++)for(const v of edges[i].contacts||[])
		{
			if(!sites.has(v.site))sites.set(v.site,{enemyIds:v.enemyIds,forces:[]});
			sites.get(v.site).forces.push({origin:edges[i].group.origin,first:v.first+delays[i],ready:v.ready+delays[i],strength:v.strength});
		}
		for(const [site,v] of sites)
		{
			v.forces.sort((a,b)=>a.first-b.first||a.ready-b.ready||a.origin.localeCompare(b.origin));
			const first=v.forces[0].first,participants=v.forces.filter((f,i)=>i===0||f.ready<=first+slack);
			const enemies=ctx.enemies.filter(e=>v.enemyIds.includes(e.id)),ordinary=this.force(enemies.filter(e=>e!==e.player?.wizard)),wizards=enemies.filter(e=>e===e.player?.wizard).length;
			const strength=participants.reduce((n,f)=>n+f.strength,0),required=ordinary*this.config.captureStrengthFactor+wizards*this.config.captureWizardStrength;
			checks.push({site,enemyIds:v.enemyIds,first,strength,required,forces:v.forces,participants:participants.map(f=>f.origin),safe:strength>=required-AI_MATRIX_EPS});
		}
		return checks.sort((a,b)=>a.first-b.first||a.site.localeCompare(b.site));
	}
	offenseDiagnostic(ctx,g,reason,detail=null)
	{
		const d=ctx.offensiveFeasibility||(ctx.offensiveFeasibility={counts:{},examples:[]});
		d.counts[reason]=(d.counts[reason]||0)+1;
		if(detail&&d.examples.length<16&&!d.examples.some(e=>e.goal===g.key&&e.reason===reason))d.examples.push({goal:g.key,reason,...detail});
	}
	forceEdge(group,g,ctx)
	{
		if(this.isSpecialOperation(g)&&group.members.every(u=>this.assignments.get(u)===this.zoneKey(g.zoneId)&&this.inside(u,g.zoneId,ctx.graph)))return null;
		const edge=super.forceEdge(group,g,ctx);
		if(!this.isSpecialOperation(g))
		{
			if(!edge){this.offenseDiagnostic(ctx,g,'unreachable route');return null;}
			if(!edge.contacts)edge.contacts=this.routeContacts(edge,g,ctx);
			return edge;
		}
		if(!edge)return null;
		const arrival=Math.max(...group.members.map(u=>this.zoneETA(u,g.zoneId,ctx.graph,ctx.maps)));
		if(!Number.isFinite(arrival)||arrival>this.config.holdReinforcementMaxETA)return null;
		return {...edge,eta:arrival,arrival};
	}
	operation(g,edges,ctx)
	{
		if(!this.isSpecialOperation(g))return this.coordinatedOperation(g,edges,ctx);
		if(!edges.length)return null;
		const strength=edges.reduce((n,e)=>n+e.strength,0),eta=Math.max(...edges.map(e=>e.arrival)),ids=new Set(edges.flatMap(e=>e.risk.enemyIds)),routeEnemies=ctx.enemies.filter(e=>ids.has(e.id));
		return {required:g.required,strength,eta,route:{enemyIds:[...ids],ordinary:this.force(routeEnemies.filter(e=>e!==e.player?.wizard)),wizards:routeEnemies.filter(e=>e===e.player?.wizard).length,routeCount:edges.reduce((n,e)=>n+e.paths.length,0)},
			// ready here means dispatchable; outcome is decided separately by arrival forecast.
			ready:true,forces:edges.map(e=>({origin:e.group.origin,zoneId:e.group.zoneId,memberIds:e.group.members.map(u=>u.id),
				eta:e.eta,arrivalETA:e.arrival,startTurn:this.turn,contactTurn:this.turn+Math.ceil(e.arrival),strength:e.strength,launched:true}))};
	}

	// Synchronize arrival at the objective, not at an arbitrary first hostile room.
	coordinatedOperation(g,edges,ctx)
	{
		if(!edges.length)return null;
		const arrival=Math.max(...edges.map(e=>e.arrival)),delays=edges.map(e=>arrival-e.arrival);
		const reject=(reason,detail)=>{this.offenseDiagnostic(ctx,g,reason,detail);return null;};
		if(delays.some(d=>d>this.config.maxSyncWait)||edges.some((e,i)=>e.eta+delays[i]>this.config.maxOperationETA))return reject('synchronization deadline',{arrival,delays});
		if(edges.some((e,i)=>e.minContact===0&&delays[i]>0))return reject('unsafe origin wait',{arrival,delays});
		const contacts=this.checkRouteContacts(edges,delays,ctx),blocked=contacts.find(c=>!c.safe);
		if(blocked)return reject('unsupported route contact',blocked);
		// Keep the existing whole-operation strength requirement, with unique enemy IDs.
		// Enemies already included in the target room requirement must not be added again.
		const ids=new Set(edges.flatMap(e=>e.risk.enemyIds).concat(contacts.flatMap(c=>c.enemyIds))),routeEnemies=ctx.enemies.filter(e=>ids.has(e.id)&&e.id!==g.targetId&&this.areaAt(ctx.graph,e.mapX,e.mapY)!==g.zoneId);
		const route={enemyIds:routeEnemies.map(e=>e.id),ordinary:this.force(routeEnemies.filter(e=>e!==e.player?.wizard)),wizards:routeEnemies.filter(e=>e===e.player?.wizard).length,routeCount:edges.reduce((n,e)=>n+e.paths.length,0),contacts};
		const required=this.required17(g,ctx,route),strength=edges.reduce((n,e)=>n+e.strength,0),ready=strength>=required;
		this.offenseDiagnostic(ctx,g,ready?'ready operation':'insufficient operation strength',{strength,required,arrival});
		return {required,strength,eta:arrival,route,ready,forces:edges.map((e,i)=>({origin:e.group.origin,zoneId:e.group.zoneId,memberIds:e.group.members.map(u=>u.id),
			eta:e.eta,arrivalETA:e.arrival,startTurn:this.turn+delays[i],contactTurn:this.turn+delays[i]+e.eta,arrivalTurn:this.turn+arrival,strength:e.strength,launched:false}))};
	}

	// The same evaluator and enemy denominator are used in all four states.
	position(held,removed=[],enemyNodes={})
	{
		const hs=[...new Set(held)].sort((a,b)=>a-b),rs=[...new Set(removed)].sort((a,b)=>a-b),ns=Object.entries(enemyNodes).sort((a,b)=>Number(a[0])-Number(b[0]));
		const key=hs.join(',')+'|'+rs.join(',')+'|'+JSON.stringify(ns);
		if(!this.positionCache.has(key))this.positionCache.set(key,this.evaluator.evaluate({heldZones:hs,removedEnemyIds:rs,enemyNodes}));
		return this.positionCache.get(key);
	}
	// Repelled enemies remain alive at the closest physical exit; no kill bonus.
	projectDefense(held,forecasts,removed=[])
	{
		const geo=this.evaluator.geometry,nodes={},blocked=new Set(held),dead=new Set(removed);
		for(const f of forecasts)if(!f.saved)blocked.delete(f.zoneId);
		for(const f of forecasts)if(f.saved)blocked.add(f.zoneId);
		for(const f of forecasts)
		{
			const z=f.zoneId;
			for(const e of f.enemies)
			{
				if(dead.has(e.enemyId))continue;
				const original=this.evaluator.enemies.find(a=>a.id===e.enemyId);if(!original)continue;
				if(!f.saved&&!e.local){const n=geo.representatives.get(z)?.[0];if(n!=null)nodes[e.enemyId]=n;}
				else if(f.saved&&e.local)
				{
					let exit=-1,best=Infinity;
					const cache=this.defenseExitDistances||(this.defenseExitDistances=new Map()),barriers=new Set([...blocked].filter(id=>id!==z));
					const key=original.node+'|'+[...barriers].sort((a,b)=>a-b).join(',');
					if(!cache.has(key))cache.set(key,geo.distances([original.node],barriers));
					const d=cache.get(key);
					for(let i=0;i<geo.nodes.length;i++)if(geo.nodes[i].zone!==z&&!blocked.has(geo.nodes[i].zone)&&d[i]<best){exit=i;best=d[i];}
					if(exit>=0)nodes[e.enemyId]=exit;else blocked.delete(z);
				}
			}
		}
		return {held:[...blocked],nodes};
	}
	defenseValue(zoneId,enemies)
	{
		const held=this.baseline.heldZones.filter(id=>id!==zoneId),lost=this.projectDefense(held,[{zoneId,enemies,saved:false}]),saved=this.projectDefense(held,[{zoneId,enemies,saved:true}]);
		return Math.max(0,this.position(saved.held,[],saved.nodes).score-this.position(lost.held,[],lost.nodes).score);
	}

	// Compare arrival curves at every enemy arrival, not just total assigned strength.
	forecast(f,defenders,reinforcements,ctx)
	{
		const arrivals=defenders.concat(reinforcements).map(u=>{
			const key=u.id+':'+f.hold.zoneId,cache=ctx.zoneETAs||(ctx.zoneETAs=new Map());
			if(!cache.has(key))cache.set(key,this.zoneETA(u,f.hold.zoneId,ctx.graph,ctx.maps));
			return {unitId:u.id,strength:this.strength(u),eta:cache.get(key)};
		});
		let deficit=0,deadline=null,hostile=0,atDeadline=0,firstDeficit=0;
		const slack=this.config.holdArrivalSlack;
		for(const e of f.enemies)
		{
			const enemy=f.enemies.filter(a=>a.eta<=e.eta).reduce((n,a)=>n+a.strength,0);
			const friendly=arrivals.filter(a=>a.eta<=Math.min(this.config.defenseForecastHorizon,e.eta+slack)).reduce((n,a)=>n+a.strength,0);
			if(enemy>friendly+AI_MATRIX_EPS&&deadline===null){deadline=e.eta;atDeadline=friendly;firstDeficit=enemy-friendly;}
			deficit=Math.max(deficit,enemy-friendly);hostile=Math.max(hostile,enemy);
		}
		return {zoneId:f.hold.zoneId,enemies:f.enemies,saved:deadline===null,deficit:Math.max(0,deficit),deadline,hostile,atDeadline,firstDeficit,
			presentStrength:arrivals.filter(a=>a.eta===0).reduce((n,a)=>n+a.strength,0),arrivals:arrivals.map(a=>({...a,eta:Number.isFinite(a.eta)?a.eta:null}))};
	}

	// Short lookahead of the already active wizard defense: don't send a timely
	// reserve on a new long HOLD if the next turn is likely to require it at home.
	guardForecastAllows(details,assignments,ctx)
	{
		const d=ctx.homeDefense;if(!d||d.mode==='NORMAL')return true;
		const newHolds=details.filter(g=>g.type==='HOLD_ZONE'&&this.goals.get(g.key)?.type!=='HOLD_ZONE'&&(g.garrisonReadyETA??Infinity)>1);
		if(!newHolds.length)return true;
		const c=this.config,soon=1,deadline=Math.max(0,(d.nearestEnemyETA??Infinity)-soon)+c.holdArrivalSlack;
		const projected=Math.max(d.requiredStrength,(d.enemies||[]).filter(e=>e.homeETA!=null&&e.homeETA<=c.holdThreatHorizon).reduce((n,e)=>n+e.strength*2**(-Math.max(0,e.homeETA-soon)/c.holdThreatHalfLife),0),
			(d.enemies||[]).filter(e=>e.attackETA!=null&&e.attackETA<=c.wizardInterceptETA+soon).reduce((n,e)=>n+e.strength,0));
		const reserved=d.guardPresentStrength+d.timelyInterceptStrength+(d.guardReadyETA!=null&&d.guardReadyETA<=deadline?d.guardIncomingStrength:0);
		const eta=u=>d.homeZone?this.zoneETA(u,d.homeZone,ctx.graph,ctx.maps):Infinity;
		const free=this.force(ctx.available.filter(u=>!assignments.has(u)&&eta(u)<=deadline));
		const departing=newHolds.some(g=>g.assigned.some(a=>eta(a.unit)<=deadline));
		return !departing||reserved+free>=projected-AI_MATRIX_EPS;
	}

	evaluateTrial({details,assignments,transitionHeld,futureHeld,removed,time,preparing,prepBonus,combat,ctx},accept)
	{
		const holds=details.filter(g=>g.type==='HOLD_ZONE'),reinforces=details.filter(g=>this.isSpecialOperation(g));
		if(holds.some(h=>h.strength<=0))return;
		if(!this.guardForecastAllows(details,assignments,ctx)){ctx.guardForecastRejected=(ctx.guardForecastRejected||0)+1;return;}
		if(reinforces.some(r=>!r.op.locked&&holds.some(h=>h.zoneId===r.zoneId&&h.assigned.length+r.assigned.length>h.capacity)))return;
		// Restore actual but slightly understrength control for retained territories.
		for(const h of holds)if(this.baseline.heldZones.includes(h.zoneId)&&h.presentStrength>=this.controlMinimum(h,ctx.graph)&&!h.contested&&!h.localThreat)
		{
			transitionHeld.push(h.zoneId);futureHeld.push(h.zoneId);
		}
		const baseForecast=[],futureForecast=[],reinforcements=[];let partialBonus=0;
		for(const f of this.defenseThreats.values())
		{
			const h=holds.find(g=>g.zoneId===f.hold.zoneId),r=reinforces.find(g=>g.zoneId===f.hold.zoneId);
			const defenders=h?.assigned.map(a=>a.unit)||[],aid=r?.assigned.map(a=>a.unit)||[];
			const base=this.forecast(f,defenders,[],ctx),future=this.forecast(f,defenders,aid,ctx);
			// A released room is not saved by unrelated operations passing through it.
			if(!h){base.saved=false;future.saved=false;}
			baseForecast.push(base);futureForecast.push(future);
			if(r)
			{
				const value=this.defenseValue(f.hold.zoneId,f.enemies),saved=!base.saved&&future.saved;
				// Partial aid must improve the first failing arrival, not a later battle after the room is lost.
				const deadline=base.deadline==null?-1:Math.min(this.config.defenseForecastHorizon,base.deadline+this.config.holdArrivalSlack);
				const timely=future.arrivals.filter(a=>a.eta!=null&&a.eta<=deadline).reduce((n,a)=>n+a.strength,0);
				const improvement=Math.max(0,Math.min(base.firstDeficit,timely-base.atDeadline));
				const useful=saved||!base.saved&&improvement>AI_MATRIX_EPS;
				if(!useful&&!r.op.locked)return;
				if(r.op.locked)r.op.eta=Math.max(0,...aid.map(u=>this.zoneETA(u,r.zoneId,ctx.graph,ctx.maps)).filter(Number.isFinite));
				if(!saved&&useful)partialBonus+=this.config.preparationValue*value*improvement/Math.max(AI_MATRIX_EPS,base.firstDeficit)/(1+r.op.eta/this.config.operationTimeTau);
				if(useful)time=Math.max(time,r.op.eta);
				reinforcements.push({zoneId:r.zoneId,saved,baseDeficit:base.deficit,futureDeficit:future.deficit,value,eta:r.op.eta,timelyImprovement:improvement,memberIds:aid.map(u=>u.id)});
			}
		}
		// A fresh REINFORCE must refer to an actual forecast; a locked one may be on its final turn.
		if(reinforces.some(r=>!r.op.locked&&!reinforcements.some(a=>a.zoneId===r.zoneId)))return;
		const now=this.position(transitionHeld),baseState=this.projectDefense(transitionHeld,baseForecast),futureState=this.projectDefense(futureHeld,futureForecast,removed);
		const base=this.position(baseState.held,[],baseState.nodes),after=this.position(futureState.held,removed,futureState.nodes);
		const loss=now.score-this.baseline.score,enemyDelta=base.score-now.score,gain=after.score-base.score;
		if(preparing&&loss<-1e-8)return;
		const bonus=this.combatValue(combat),discount=1/(1+time/this.config.operationTimeTau),score=loss+this.config.strategicRisk*(enemyDelta+discount*(gain+bonus)+partialBonus)+prepBonus;
		const evaluation={current:this.baseline.score,transition:now.score,base:base.score,future:after.score,transitionDelta:loss,enemyDelta,gain,combatBonus:bonus,eta:time,discount,prepBonus,partialBonus,score,
			transitionHeld:now.heldZones,baseHeld:base.heldZones,futureHeld:after.heldZones,removedEnemyIds:[...new Set(removed)],baseLosses:baseForecast.filter(f=>!f.saved).map(f=>f.zoneId),futureLosses:futureForecast.filter(f=>!f.saved).map(f=>f.zoneId),
			defenseForecast:futureForecast,baseForecast,reinforcements,projectedEnemyNodes:futureState.nodes,
			components:{current:this.baseline.components,transition:now.components,base:base.components,future:after.components}};
		const cost=holds.reduce((n,g)=>n+g.required,0)+details.filter(g=>g.type==='CAPTURE_ZONE').reduce((n,g)=>n+(g.holdRequired||0),0),offensive=details.filter(g=>this.isOffensive(g.type)&&g.op.ready&&!this.isSpecialOperation(g)).reduce((n,g)=>n+g.strength,0);
		accept({goals:details,assignments,score,evaluation,tie:[-cost,offensive,this.force([...assignments.keys()])]});
	}

	// Exact ties must not discard a threatened/understrength occupied HOLD even if
	// the previous complete portfolio is infeasible (e.g. another operation ended).
	better(a,b)
	{
		if(b&&Math.abs(a.score-b.score)<=1e-8)
		{
			const protectedCount=p=>p.goals.filter(g=>g.type==='HOLD_ZONE'&&this.goals.get(g.key)?.type==='HOLD_ZONE'&&
				(g.contested||this.defenseThreats.has(g.zoneId)||g.presentStrength>0&&!this.baseline.heldZones.includes(g.zoneId))).length;
			const delta=protectedCount(a)-protectedCount(b);if(delta)return delta>0;
		}
		return super.better(a,b);
	}

	canReleaseTie(best,previous,ctx)
	{
		const dropped=previous.goals.filter(g=>g.type==='HOLD_ZONE'&&!best.goals.some(h=>h.key===g.key));
		if(!dropped.length||dropped.some(g=>g.contested||this.defenseThreats.has(g.zoneId)||!this.baseline.heldZones.includes(g.zoneId)))return false;
		const held=this.baseline.heldZones.filter(z=>!dropped.some(g=>g.zoneId===z));
		return Math.abs(this.position(held).score-this.baseline.score)<1e-8;
	}

	portfolioReleaseReason(s,plan)
	{
		if(s.type==='HOLD_ZONE'&&plan.evaluation.futureLosses.includes(s.zoneId))return 'portfolio accepts projected territorial loss';
		if(s.type==='HOLD_ZONE'&&this.baseline.heldZones.includes(s.zoneId))return 'portfolio releases occupied territory';
		return super.portfolioReleaseReason(s,plan);
	}

	commit17(plan,ctx)
	{
		super.commit17(plan,ctx);
		for(const s of this.goals.values())if(this.isSpecialOperation(s)&&s.reinforceDeadline==null)
			s.reinforceDeadline=this.turn+Math.ceil(Math.max(0,...(s.taskForces||[]).map(f=>f.arrivalETA||0)))+this.config.holdArrivalSlack;
	}

	// Reinforcements use the same HOLD coordinator while moving; the strategic roster merges on the next planning boundary.
	writeOrder(u,state,graph,enemies)
	{
		if(!this.isSpecialOperation(state))return super.writeOrder(u,state,graph,enemies);
		const z=this.zone(state.zoneId,graph);if(!z)return this.fallbackGuard(u);
		const ai=this.ai,old=ai.getOrder(u);
		if(AIOrder.is(old,'hold')&&old.state?.graphGoalKey===state.key&&old.state?.zoneId===state.zoneId)return;
		ai.setHoldOrder(u,[z.x,z.y],{profile:'balanced',areaMode:'graphZone',state:{graph17:true,graphGoalKey:state.key,graphGoalType:state.type,areaMode:'graphZone',zoneId:state.zoneId}});
	}
	releaseHomeGoal(graph)
	{
		const key=this.reinforceKey(this.homeZone(graph)),s=this.goals.get(key);
		if(s){this.endOperation(s,'ABORTED','home room assigned to wizard defense');this.goals.delete(key);}
		return super.releaseHomeGoal(graph);
	}
	advance(graph,enemies,reserved,holdGoals,threats=null)
	{
		for(const s of [...this.goals.values()])if(this.isSpecialOperation(s))
		{
			const key=this.zoneKey(s.zoneId),hold=this.goals.get(key),h=holdGoals.find(g=>g.key===key),members=this.members(s.initialGroup).filter(u=>!reserved.has(u));
			const arrived=members.filter(u=>this.inside(u,s.zoneId,graph));
			if(hold?.type==='HOLD_ZONE'&&h&&arrived.length)
			{
				for(const u of arrived){this.assignments.set(u,key);this.writeOrder(u,hold,graph,enemies);}
				if(h.localThreat){h.contested=true;hold.contested=true;h.contestedDefenderIds=[...new Set((h.contestedDefenderIds||[]).concat(arrived.map(u=>u.id)))];}
			}
			const remaining=members.filter(u=>!arrived.includes(u));
			const hasDefenders=[...this.assignments].some(([u,k])=>k===key&&!u.died&&!reserved.has(u));
			const lost=!h||hold?.type!=='HOLD_ZONE'||!hasDefenders||h.localThreat&&!h.contested;
			const ended=!h?.localThreat&&(h?.nearestEnemyETA==null||h.nearestEnemyETA>this.config.defenseForecastHorizon);
			const late=this.turn>(s.reinforceDeadline??(s.createdTurn+this.config.holdReinforcementMaxETA+this.config.holdArrivalSlack));
			if(lost||ended||!remaining.length||late)
			{
				this.endOperation(s,lost||late&&!ended&&remaining.length?'ABORTED':'COMPLETED',lost?'defended zone lost':ended?'immediate threat ended':late&&remaining.length?'reinforcement deadline expired':'reinforcement arrived');this.goals.delete(s.key);continue;
			}
			const ids=new Set(remaining.map(u=>u.id));s.initialGroup=[...ids];
			s.taskForces=(s.taskForces||[]).map(f=>{const memberIds=f.memberIds.filter(id=>ids.has(id));return {...f,memberIds,strength:this.force(this.members(memberIds))};}).filter(f=>f.memberIds.length);
			s.plannedStrength=this.force(remaining);
		}
		return super.advance(graph,enemies,reserved,holdGoals,threats);
	}
	plan(midTurn=false)
	{
		if(!midTurn){this.defenseThreats=new Map();this.defenseExitDistances=new Map();}
		return super.plan(midTurn);
	}
}
AIStrategicPlannerRegistry.register('graph173b',ai=>new Graph173bStrategicPlanner(ai));
