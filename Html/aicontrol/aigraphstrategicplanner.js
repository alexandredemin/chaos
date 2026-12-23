// Graph S1: deterministic, present-state strategic goals and army allocation.
// This class ONLY assigns existing AIOrder objects; AIControl/AITurnPlanner still
// execute every action. No hidden-enemy knowledge, new combat model or summon AI.
class GraphStrategicPlanner
{
    constructor(ai,config=AI_GRAPH_S1_CONFIG)
    {
        this.ai=ai;this.config={...AI_GRAPH_S1_CONFIG,...config};
        this.goals=new Map();this.assignments=new Map();this.activeKeys=[];
        this.turn=0;this.lastGraph=null;this.lastDecision=null;this.cooldowns=new Map();
        this.goalEvents=[];
        this.assemblyPlanner=new AIAssemblyPlanner(ai,this.config);
        // Recover only the lightweight intent from persisted structured orders.
        // Map geometry and resource allocations are recalculated on the next turn.
        for(const u of ai.player?.units||[])
        {
            if(!u||u.died||u===ai.player.wizard)continue;
            const order=ai.getOrder(u),state=order&&AIOrder.state(order);
            const saved=u.aiControl?.graphAssignment,key=state?.graphGoalKey||saved?.key;
            if(!key)continue;
            this.assignments.set(u,key);
            if(!this.activeKeys.includes(key))this.activeKeys.push(key);
            if(!this.goals.has(key))this.goals.set(key,{key,type:state?.graphGoalType||saved?.type||'HOLD_ZONE',
                phase:saved?.phase||saved?.status||'PREPARING',status:saved?.status||'PREPARING',
                readiness:saved?.readiness??0,lastProgressTurn:0,lastStrength:0});
        }
    }

    // JSON-only state: stable unit IDs and plain assembly geometry, never
    // Phaser instances or unit/entity pointers. Restored after all units load.
    exportState()
    {
        return {version:2,turn:this.turn,activeKeys:[...this.activeKeys],
            goals:[...this.goals.values()].map(s=>JSON.parse(JSON.stringify(s))),
            assignments:[...this.assignments].map(([u,key])=>[u.id,key]),
            cooldowns:[...this.cooldowns]};
    }
    restoreState(data)
    {
        if(!data||data.version!==2)return false;
        this.turn=data.turn||0;this.goals=new Map();
        for(const state of data.goals||[])if(state?.key)this.goals.set(state.key,state);
        this.activeKeys=(data.activeKeys||[]).filter(key=>this.goals.has(key));
        this.cooldowns=new Map(data.cooldowns||[]);this.assignments=new Map();
        for(const [id,key] of data.assignments||[])
        {
            const unit=this.ai.player.units.find(u=>u.id===id&&!u.died);
            if(unit&&this.goals.has(key))this.assignments.set(unit,key);
        }
        this.lastGraph=null;this.lastDecision=null;
        return true;
    }

    strength(unit){return Math.max(0,AICombatValue.unitValue(unit));}
    keyOfZone(zone){return 'zone:'+zone.id;}
    keyOfWizard(enemy){return 'wizard:'+players.indexOf(enemy.player);}
    zoneAt(graph,x,y)
    {
        if(x<0||y<0||x>=graph.width||y>=graph.height)return 0;
        return graph.cellZone[y*graph.width+x]||0;
    }
    areaAt(graph,x,y)
    {
        if(x<0||y<0||x>=graph.width||y>=graph.height)return 0;
        return graph.areaZone[y*graph.width+x]||0;
    }
    zone(id,graph){return graph.zones.find(z=>z.id===id)||null;}
    visibleZones(graph)
    {
        // The current collision layer may contain sealed, unrevealed chambers.
        // Start at our ACTUAL visible positions; never make a strategic decision
        // in a component disconnected by unrevealed secret doors.
        const seen=new Set(),queue=[];
        for(const u of this.ai.player.units)
        {
            if(!u||u.died)continue;
            const id=this.zoneAt(graph,u.mapX,u.mapY);
            if(id&&!seen.has(id)){seen.add(id);queue.push(id);}
        }
        for(let i=0;i<queue.length;i++)
        {
            const id=queue[i];
            for(const edgeId of graph.adjacency[id]||[])
            {
                const edge=graph.connections[edgeId-1];if(!edge)continue;
                const next=edge.from===id?edge.to:edge.from;
                if(!seen.has(next)){seen.add(next);queue.push(next);}
            }
        }
        return seen;
    }

    // Independent wizard-defense pass. Reuse the existing interception matcher,
    // including its preference not to withdraw a better-placed attacker.
    defendWizard(midTurn=false)
    {
        const ai=this.ai,wizard=ai.player.wizard;
        ai.computeEnemiesInfo();
        if(!wizard||wizard.died){ai.threats=[];return new Set();}
        // The legacy planner prepares this web plan for the wizard each turn.
        // Keep its existing tactical support available when Graph is selected.
        if(typeof ai.getWebPlanMap==='function')wizard.webPlan=ai.getWebPlanMap(wizard);
        const threats=[],seen=new Set();
        for(const enemy of units)
        {
            if(!enemy||enemy.died||enemy.player===ai.player||!ai.isUnitKnown(enemy))continue;
            if(Math.max(Math.abs(enemy.mapX-wizard.mapX),Math.abs(enemy.mapY-wizard.mapY))>this.config.interceptCost)continue;
            const dmap=ai.getDistanceMap(enemy,enemy.mapX,enemy.mapY,null,()=>true),d=dmap[wizard.mapY]?.[wizard.mapX];
            if(d==null||d<0)continue;
            const turns=Math.max(1,Math.ceil(d/Math.max(1,enemy.config?.features?.move||1)));
            if(turns>this.config.reserveDefenseTurns)continue;
            threats.push({enemy,turns,threatLevel:this.strength(enemy)*(this.config.reserveDefenseTurns+1-turns)});
            seen.add(enemy);
        }
        ai.distantThreats=(ai.distantThreats||[]).filter(e=>e&&!e.died&&ai.isUnitKnown(e));
        for(const enemy of ai.distantThreats)if(enemy.player!==ai.player&&!seen.has(enemy))
            {threats.push({enemy,turns:2,threatLevel:this.strength(enemy)});seen.add(enemy);}
        threats.sort((a,b)=>b.threatLevel-a.threatLevel);
        ai.threats=threats;
        // An intercept from a previous turn must not permanently pin a soldier.
        for(const unit of ai.player.units)
        {
            if(!unit||unit.died||(midTurn&&!ai.canStillAct(unit)))continue;
            const order=ai.getOrder(unit);
            if(AIOrder.is(order,'intercept')&&!seen.has(AIOrder.target(order)))ai.setOrder(unit,null);
        }
        // Keep valid interceptors in place; avoid reissuing their identical
        // orders on every strategic turn. Re-run the legacy matcher if any
        // observed threat is insufficiently covered.
        const covered=threats.every(t=>ai.player.units.filter(u=>u&&!u.died&&
            AIOrder.is(ai.getOrder(u),'intercept')&&AIOrder.target(ai.getOrder(u))===t.enemy)
            .reduce((v,u)=>v+this.strength(u),0)>=this.strength(t.enemy));
        if(!covered)ai.assignTargets(threats,midTurn);
        const reserved=new Set();
        for(const unit of ai.player.units)
        {
            if(!unit||unit.died)continue;
            const order=ai.getOrder(unit);
            if(AIOrder.is(order,'intercept')&&seen.has(AIOrder.target(order)))reserved.add(unit);
        }
        return reserved;
    }

    // Observed defenders, not invisible enemies or information from map metadata.
    observed(graph,visible)
    {
        const own=new Map(),enemy=new Map();
        for(const u of units)
        {
            if(!u||u.died)continue;
            // Control and capture use ORIGINAL zone footprints, not corridor
            // catchments; merely walking past a room does not capture it.
            const id=this.areaAt(graph,u.mapX,u.mapY);
            if(!id||!visible.has(id))continue;
            if(u.player===this.ai.player){if(!own.has(id))own.set(id,[]);own.get(id).push(u);}
            else if(this.ai.isUnitKnown(u)){if(!enemy.has(id))enemy.set(id,[]);enemy.get(id).push(u);}
        }
        return {own,enemy};
    }

	// Strategic threat uses the same approach horizon as HOLD, but each enemy's own traversal policy.
	holdThreats(graph,visible,observed)
	{
		const threats=new Map(),add=(id,e)=>{
			if(!threats.has(id))threats.set(id,new Map());
			threats.get(id).set(e.id,e===e.player?.wizard?this.config.captureWizardStrength:this.strength(e));
		};
		for(const [id,enemies] of observed.enemy)for(const e of enemies)add(id,e);
		for(const e of units)
		{
			if(!e||e.died||e.player===this.ai.player||!this.ai.isUnitKnown(e)||!this.ai.getMultiSourceDistanceMap)continue;
			const maxDist=Math.min(AI_HOLD_CONFIG.approachMaxCost,AI_HOLD_CONFIG.approachTurns*Math.max(1,e.config?.features?.move||1));
			const d=this.ai.getMultiSourceDistanceMap(e,[[e.mapX,e.mapY]],{maxDist,onUnit:()=>true}).distances;
			for(let y=0;y<graph.height;y++)for(let x=0;x<graph.width;x++)
			{
				const id=this.areaAt(graph,x,y),cost=d[y]?.[x];
				if(id&&visible.has(id)&&cost>=0&&cost<=maxDist)add(id,e);
			}
		}
		return new Map([...threats].map(([id,es])=>[id,[...es.values()].reduce((a,b)=>a+b,0)]));
	}

	// Forward value: progress along a usable ordinary route, not distance through walls.
	forwardValues(candidates,graph,observed)
	{
		const result=new Map(),wizard=this.ai.player.wizard;
		const reference=this.ai.player.units.find(u=>u&&!u.died&&u!==wizard)||wizard;
		if(!wizard||wizard.died||!reference)return result;
		for(const g of candidates.filter(g=>this.isOffensive(g.type)))
		{
			const p=this.assemblyPlanner.path(reference,[g.x,g.y],[wizard.mapX,wizard.mapY]);
			if(!p||!p.cells.length)continue;
			const visited=new Set();
			for(const cell of p.cells)
			{
				const id=this.areaAt(graph,...cell);
				if(id===g.zoneId||(observed.enemy.get(id)||[]).length)break;
				if(!id||visited.has(id))continue;
				visited.add(id);
				const z=this.zone(id,graph),rest=this.assemblyPlanner.path(reference,[g.x,g.y],[z.x,z.y]);
				if(!rest)continue;
				const progress=Math.max(0,1-rest.cells.length/p.cells.length);
				result.set(id,Math.max(result.get(id)||0,this.config.holdForwardValue*progress));
			}
		}
		return result;
	}

	isContested(g){return g?.type==='HOLD_ZONE'&&g.contested===true;}

    generateCandidates(graph,visible,observed)
    {
        const cfg=this.config,candidates=[],threats=this.holdThreats(graph,visible,observed);
        const ourWizard=this.ai.player.wizard;
        const home=ourWizard&&!ourWizard.died?this.zoneAt(graph,ourWizard.mapX,ourWizard.mapY):0;
        for(const pl of players)
        {
            const wizard=pl.wizard;
            if(pl===this.ai.player||!wizard||wizard.died||!this.ai.isUnitKnown(wizard))continue;
            const id=this.zoneAt(graph,wizard.mapX,wizard.mapY);
            if(!visible.has(id))continue;
            const nearby=observed.enemy.get(id)||[];
            const defenders=nearby.filter(u=>u!==u.player?.wizard).reduce((v,u)=>v+this.strength(u),0);
            const otherWizards=nearby.filter(u=>u!==wizard&&u===u.player?.wizard).length;
            candidates.push({key:this.keyOfWizard(wizard),type:'ATTACK_WIZARD',target:wizard,zoneId:id,
                x:wizard.mapX,y:wizard.mapY,value:14+Math.min(8,defenders*.20),
                required:Math.max(cfg.minAttackStrength,4+defenders*cfg.attackStrengthFactor)+otherWizards*cfg.captureWizardStrength});
        }
        for(const z of graph.zones)
        {
            if(!visible.has(z.id)||z.area<=0)continue;
            const enemies=observed.enemy.get(z.id)||[],friends=observed.own.get(z.id)||[];
            const knownEnemies=enemies.filter(u=>u!==u.player?.wizard);
            const enemyStrength=knownEnemies.reduce((v,u)=>v+this.strength(u),0);
            const degree=(graph.adjacency[z.id]||[]).length;
            const isArena=z.area>cfg.maxHoldArea;
            const oldState=this.goals.get(this.keyOfZone(z)),oldCapture=oldState?.type==='CAPTURE_ZONE';
            const contested=enemies.length>0&&oldState?.type==='HOLD_ZONE'&&friends.some(u=>u!==ourWizard&&
                (this.assignments.get(u)===oldState.key||AIOrder.state(this.ai.getOrder(u))?.graphGoalKey===oldState.key));
            if(!contested&&(enemies.length||oldCapture&&(this.isCommitted(oldState)||!friends.length)))
            {
                // Only one zone objective per zone (CAPTURE replaces HOLD).
                candidates.push({key:this.keyOfZone(z),type:'CAPTURE_ZONE',zoneId:z.id,x:z.x,y:z.y,
                    enemies,value:7+Math.min(6,enemyStrength*.3)+Math.min(2,degree*.35),
                    required:this.captureRequired(enemyStrength,enemies.length-knownEnemies.length)});
            }
            else if(contested||!isArena&&!enemies.some(u=>u===u.player?.wizard))
            {
                // A HOLD on a room/region is an offensive staging position too;
                // the large arena is transit, never a gratuitous garrison.
                const nearby=[...(graph.adjacency[z.id]||[])].some(id=>{
                    const e=graph.connections[id-1],other=e.from===z.id?e.to:e.from;
                    return (observed.enemy.get(other)||[]).length>0;
                });
                candidates.push({key:this.keyOfZone(z),type:'HOLD_ZONE',zoneId:z.id,x:z.x,y:z.y,
                    contested,threatStrength:threats.get(z.id)||0,
                    value:3.2+Math.min(2,degree*.4)+(nearby?1.9:0)+(friends.length?.35:0)+(z.id===home?.25:0),
                    required:Math.max(cfg.minHoldStrength,Math.min(7,2+z.area/45)+(nearby?1:0),threats.get(z.id)||0)});
            }
        }
        const forward=this.forwardValues(candidates,graph,observed);
        for(const g of candidates)if(g.type==='HOLD_ZONE')
        {
            g.forwardValue=g.zoneId===home?0:forward.get(g.zoneId)||0;g.value+=g.forwardValue;
        }
        candidates.sort((a,b)=>b.value-a.value||a.key.localeCompare(b.key));
        // Keep all committed operations, even when outside the normal shortlist.
        // A known wizard may temporarily become invisible during an assault.
        for(const state of this.goals.values())if(this.isCommitted(state)&&!candidates.some(g=>g.key===state.key))
        {
            const z=this.zone(state.zoneId,graph),target=state.type==='ATTACK_WIZARD'?players[state.targetPlayerIndex]?.wizard:null;
            if(z)candidates.push({key:state.key,type:state.type,zoneId:z.id,target,
                x:z.x,y:z.y,value:state.goalValue??(state.type==='ATTACK_WIZARD'?14:7),required:this.requiredNow(state,graph)});
        }
        const retained=candidates.filter(g=>this.activeKeys.includes(g.key));
        const chosen=retained.slice();
        for(const offensive of [true,false])
        {
            const limit=offensive?cfg.maxOffensiveCandidates:cfg.maxHoldCandidates;
            const count=chosen.filter(g=>this.isOffensive(g.type)===offensive).length;
            chosen.push(...candidates.filter(g=>!retained.includes(g)&&this.isOffensive(g.type)===offensive).slice(0,Math.max(0,limit-count)));
        }
        return chosen;
    }

    unitDistances(unitsToAllocate)
    {
        const maps=new Map();
        for(const u of unitsToAllocate)
        {
            if(typeof this.ai.getMultiSourceDistanceMap==='function')
                maps.set(u,this.ai.getMultiSourceDistanceMap(u,[[u.mapX,u.mapY]],{onUnit:()=>true,trackParents:true}));
            else maps.set(u,this.ai.getDistanceMap(u,u.mapX,u.mapY,null,()=>true));
        }
        return maps;
    }
    travelTurns(unit,g,maps)
    {
        const row=maps.get(unit),d=(row?.distances||row)?.[g.y]?.[g.x];
        return d!=null&&d>=0?d/Math.max(1,unit.config?.features?.move||1):Infinity;
    }
	// Reconstruct one ordinary shortest route from the existing forward Dijkstra.
	pathFromMap(unit,goal,maps)
	{
		const data=maps.get(unit);
		if(!Number.isFinite(this.travelTurns(unit,goal,maps)))return null;
		if(!data?.parents)return this.assemblyPlanner.path(unit,[goal.x,goal.y]);
		const source=unit.mapY*map.width+unit.mapX,cells=[];
		let k=goal.y*map.width+goal.x;
		while(k!==source)
		{
			if(k<0||cells.length>=data.parents.length)return null;
			cells.push(this.assemblyPlanner.xy(k));k=data.parents[k];
		}
		return {cells:cells.reverse()};
	}
	objective(state,graph)
	{
		const zone=this.zone(state.zoneId,graph),target=state.type==='ATTACK_WIZARD'?state.target||players[state.targetPlayerIndex]?.wizard:null;
		const known=target&&!target.died&&this.ai.isUnitKnown(target);
		return {...state,target, x:known?target.mapX:state.x??zone?.x,y:known?target.mapY:state.y??zone?.y};
	}
	// Only known, living hostiles outside the objective footprint contribute to route strength.
	routeEnemies(goal,graph)
	{
		const byCell=new Map();
		for(const e of units)
		{
			if(!e||e.died||e.player===this.ai.player||!this.ai.isUnitKnown(e)||e===goal.target||e.id===goal.targetId||
				this.areaAt(graph,e.mapX,e.mapY)===goal.zoneId)continue;
			const k=this.assemblyPlanner.key(e.mapX,e.mapY);
			if(!byCell.has(k))byCell.set(k,[]);byCell.get(k).push(e);
		}
		return byCell;
	}
	routeAssessment(paths,goal,graph,mean=false)
	{
		const byCell=this.routeEnemies(goal,graph),counts=new Map(),enemies=new Map();
		const valid=paths.filter(Boolean);
		for(const path of valid)
		{
			const ids=new Set();
			for(const [x,y] of path.cells)for(const e of byCell.get(this.assemblyPlanner.key(x,y))||[])
				{ids.add(e.id);enemies.set(e.id,e);}
			for(const id of ids)counts.set(id,(counts.get(id)||0)+1);
		}
		let ordinary=0,wizards=0;
		for(const [id,e] of enemies)
		{
			const weight=mean?counts.get(id)/valid.length:1;
			if(e===e.player?.wizard)wizards+=weight;else ordinary+=weight*this.strength(e);
		}
		return {ordinary,wizards,enemyIds:[...enemies.keys()],routeCount:valid.length};
	}
	remainingAssessment(group,goal,graph,area=null,includeApproach=false)
	{
		const paths=group.map(u=>this.assemblyPlanner.remainingPath(u,goal,area,includeApproach));
		const safety=this.assemblyPlanner.safety(goal,graph,this.assemblyPlanner.wizardPositions(goal,graph,area?.safetyWizards||[]));
		const issues=paths.flatMap((p,i)=>{const issue=this.assemblyPlanner.unsafeRoute(p,safety,true,true);return issue?[{memberId:group[i].id,...issue}]:[];});
		return {...this.routeAssessment(paths,goal,graph),issues};
	}
	// Freeze requirements before trial portfolios; never change R inside marginal utility.
	assessCandidateRoutes(candidates,available,maps,graph)
	{
		const locked=new Map();
		for(const state of this.goals.values())if(this.isCommitted(state))
			for(const u of this.operationMembers(state))locked.set(u.id,state.key);
		for(const g of candidates)if(this.isOffensive(g.type))
		{
			const state=this.goals.get(g.key),goal=this.objective(g,graph);
			const eligible=available.filter(u=>this.strength(u)>0&&(!locked.has(u.id)||locked.get(u.id)===g.key));
			const paths=eligible.map(u=>this.pathFromMap(u,goal,maps));
			g.routeEstimate=this.routeAssessment(paths,goal,graph,true);
			// A previous refined estimate is revalidated against live routes and enemies.
			const refinement=state?.routeRefinement;
			if(state?.phase==='PREPARING'&&refinement&&refinement.zoneId===g.zoneId&&refinement.x===goal.x&&refinement.y===goal.y)
			{
				const members=eligible.filter(u=>refinement.memberIds.includes(u.id));
				const safety=this.assemblyPlanner.safety(goal,graph);
				if(members.length===refinement.memberIds.length&&(!refinement.area||this.assemblyPlanner.areaSafe(refinement.area,safety.wizards,safety)))
				{
					const current=this.remainingAssessment(members,goal,graph,refinement.area);
					if(!current.issues.some(Boolean)&&(!refinement.area||members.every(u=>!this.assemblyPlanner.areaRouteIssue(u,refinement.area,safety))))
						g.routeEstimate={...current,refined:true};
				}
			}
			if(this.isCommitted(state))g.required=state.requiredAtReady??state.requiredStrength??g.required;
			else g.required=this.requiredNow(goal,graph,this.enemyAssessment(goal,graph),g.routeEstimate);
		}
	}
    // Assignment quality is a preference, not an eligibility threshold.
    switchFactor(unit,g)
    {
        const previous=this.assignments.get(unit);
        if(!previous||previous===g.key)return 1;
        const state=this.goals.get(previous);
        if(state?.type==='HOLD_ZONE'||!state&&AIOrder.is(this.ai.getOrder(unit),'hold'))return this.isOffensive(g.type)?1:this.config.switchHoldFactor;
        return this.config.switchPreparingFactor;
    }
    assignmentItem(unit,g,travel)
    {
        const switchFactor=this.switchFactor(unit,g);
        const travelFactor=Number.isFinite(travel)?1/(1+travel/this.config.travelTau):0;
        return {unit,travel:Number.isFinite(travel)?travel:null,strength:this.strength(unit),
            travelFactor,switchFactor,quality:travelFactor*switchFactor};
    }
    readinessValue(g,r)
    {
        const beta=this.isOffensive(g.type)?this.config.offensiveReadinessBeta:0;
        return (1-beta)*r+beta*r*r;
    }
    // Order-independent weighted coverage. Sort by assignment quality, not by
    // insertion order. Nominal strength remains independent of these discounts.
    goalScore(g,group)
    {
        if(!(g.required>0))return 0;
        let strength=0,score=0;
        for(const a of [...group].sort((a,b)=>b.quality-a.quality))
        {
            const before=Math.min(1,strength/g.required);
            strength+=a.strength;
            const after=Math.min(1,strength/g.required);
            score+=a.quality*(this.readinessValue(g,after)-this.readinessValue(g,before));
            if(after>=1)break;
        }
        return g.value*score;
    }
    isCommitted(state){return !state?.finished&&['ASSEMBLING','WAIT_REINFORCEMENTS','ASSAULT'].includes(state?.phase);}
    committedGoals(candidates)
    {
        return candidates.filter(g=>this.isOffensive(g.type)&&this.isCommitted(this.goals.get(g.key)));
    }
    goalsConflict(a,b)
    {
        return a.zoneId===b.zoneId&&a.zoneId>0&&
            (a.type==='CAPTURE_ZONE'&&(b.type==='ATTACK_WIZARD'||b.type==='HOLD_ZONE')||b.type==='CAPTURE_ZONE'&&(a.type==='ATTACK_WIZARD'||a.type==='HOLD_ZONE'));
    }

    // Pure trial allocation. Frozen rosters are authoritative, including
    // temporarily detached interceptors (which are absent from available).
    evaluatePortfolio(goals,available,maps,diagnose=false)
    {
        if(goals.some((g,i)=>goals.slice(0,i).some(other=>this.goalsConflict(g,other))))return null;
        const assigned=new Map(goals.map(g=>[g.key,[]])),strengths=new Map(goals.map(g=>[g.key,0]));
        const unused=new Set(available),byKey=new Map(goals.map(g=>[g.key,g]));
        const locked=new Map();
        for(const [key,state] of this.goals)if(this.isCommitted(state))
            for(const id of [...(state.initialGroup||[]),...(state.reinforcementMembers||[])])locked.set(id,key);
        const contestedByUnit=new Map();
        for(const u of available)if(!locked.has(u.id))
        {
            const order=this.ai.getOrder(u),key=this.assignments.get(u),physicalKey=AIOrder.is(order,'hold')?order?.state?.graphGoalKey:null;
            const g=[byKey.get(physicalKey),byKey.get(key)].find(g=>this.isContested(g)&&
                (!this.lastGraph||this.areaAt(this.lastGraph,u.mapX,u.mapY)===g.zoneId));
            if(g)contestedByUnit.set(u,g.key);
        }
        const add=(u,g,item)=>{
            assigned.get(g.key).push(item);strengths.set(g.key,strengths.get(g.key)+item.strength);unused.delete(u);
        };
        for(const u of [...available].sort((a,b)=>{
            const ga=byKey.get(this.assignments.get(a)),gb=byKey.get(this.assignments.get(b));
            const inside=(u,g)=>g?.type==='HOLD_ZONE'&&this.lastGraph&&this.areaAt(this.lastGraph,u.mapX,u.mapY)===g.zoneId?1:0;
            return inside(b,gb)-inside(a,ga)||(ga&&gb?this.travelTurns(a,ga,maps)-this.travelTurns(b,gb,maps):0)||a.id-b.id;
        }))
        {
            const fixed=locked.get(u.id),key=fixed||contestedByUnit.get(u)||this.assignments.get(u),g=byKey.get(key);
            if(fixed)unused.delete(u); // Cannot be allocated elsewhere, even in an invalid trial.
            if(!g||!fixed&&this.isCommitted(this.goals.get(key)))continue;
            const defending=this.isContested(g)&&(!this.lastGraph||this.areaAt(this.lastGraph,u.mapX,u.mapY)===g.zoneId);
            if(!fixed&&!defending&&strengths.get(key)>=g.required)continue;
            const travel=this.travelTurns(u,g,maps);
            // Only committed members survive temporary route obstruction.
            if(fixed||defending||Number.isFinite(travel)&&(!g.holdEligible||g.holdEligible.has(u)))add(u,g,this.assignmentItem(u,g,travel));
        }
        const steps=[],scores=new Map(goals.map(g=>[g.key,this.goalScore(g,assigned.get(g.key))]));
        // Distances and assignment factors are constant within this trial.
        const items=new Map();
        for(const u of unused)
        {
            const row=new Map();items.set(u,row);
            for(const g of goals)row.set(g.key,this.assignmentItem(u,g,this.travelTurns(u,g,maps)));
        }
        const assess=(u,g)=>{
            const item=items.get(u)?.get(g.key)||this.assignmentItem(u,g,this.travelTurns(u,g,maps));
            const before=strengths.get(g.key),after=before+item.strength;
            const gain=g.value*(this.readinessValue(g,Math.min(1,after/g.required))-
                this.readinessValue(g,Math.min(1,before/g.required)));
            const reason=this.isCommitted(this.goals.get(g.key))?'frozen operation':
                before>=g.required?'goal full':item.strength<=0?'no strength':item.travel===null?'unreachable':
                g.holdEligible&&!g.holdEligible.has(u)?'unsafe HOLD route':null;
            const nextScore=reason?scores.get(g.key):this.goalScore(g,[...assigned.get(g.key),item]);
            const utility=reason?0:Math.max(0,nextScore-scores.get(g.key));
            return {item,gain,utility,nextScore,reason};
        };
        while(unused.size)
        {
            let best=null;
            for(const u of unused)for(const g of goals)
            {
                const a=assess(u,g);if(a.reason)continue;
                if(!best||a.utility>best.utility||a.utility===best.utility&&g.key<best.goal.key)
                    best={unit:u,goal:g,...a};
            }
            // Every reachable positive-strength addition to an underfilled goal
            // has positive mathematical gain. Do not impose an epsilon cutoff.
            if(!best)break;
            if(diagnose)steps.push({unitId:best.unit.id,key:best.goal.key,...this.allocationDiagnostic(best)});
            add(best.unit,best.goal,best.item);scores.set(best.goal.key,best.nextScore);
        }
        let score=0,preparing=0;const details=[];
        for(const g of goals)
        {
            const group=assigned.get(g.key),strength=strengths.get(g.key),continued=this.isCommitted(this.goals.get(g.key));
            const readiness=Math.min(1,strength/g.required),supplyRatio=strength/g.required;
            const status=continued||g.type==='HOLD_ZONE'||strength>=g.required?'EXECUTING':'PREPARING';
            if(!group.length&&!continued&&!this.isContested(g))continue;
            if(status==='PREPARING'&&g.type!=='HOLD_ZONE')preparing++;
            const goalScore=scores.get(g.key);score+=goalScore;
            details.push({...g,assigned:group,strength,readiness:continued?1:readiness,supplyRatio,status,goalScore,
                travel:group.reduce((v,x)=>v+(x.travel??0),0)});
        }
        if(preparing>1)return null;
        const allocation=new Map();
        for(const g of details)for(const item of g.assigned)allocation.set(item.unit,g.key);
        const result={goals:details,score,assignments:allocation};
        if(diagnose)result.allocationDiagnostics={steps,unassigned:[...unused].map(u=>({unitId:u.id,
            goals:goals.map(g=>({key:g.key,...this.allocationDiagnostic(assess(u,g))}))}))};
        return result;
    }
    allocationDiagnostic(a)
    {
        const {strength,travel,travelFactor,switchFactor,quality}=a.item;
        return {strength,travel,travelFactor,switchFactor,quality,gain:a.gain,utility:a.utility,reason:a.reason};
    }
    allPortfolios(candidates,available,maps)
    {
        const locked=candidates.filter(g=>this.isCommitted(this.goals.get(g.key))||this.isContested(g)),lockedKeys=new Set(locked.map(g=>g.key));
        const count=(goals,offensive)=>goals.filter(g=>this.isOffensive(g.type)===offensive).length;
        const offMax=Math.max(count(locked,true),this.config.maxOffensiveGoals),holdMax=Math.max(count(locked,false),this.config.maxHoldGoals);
        // Explicit legacy test/config override only; normal UI uses independent limits.
        const max=this.config.maxActiveGoals==null?offMax+holdMax:Math.max(locked.length,this.config.maxActiveGoals);
        const optional=candidates.filter(g=>!lockedKeys.has(g.key)),plans=[];
        const enumerate=(chosen,next)=>{
            const goals=locked.concat(chosen);
            if(goals.length)
            {
                const result=this.evaluatePortfolio(goals,available,maps);
                if(result){result.trialGoals=goals;plans.push(result);}
            }
            if(goals.length>=max)return;
            for(let i=next;i<optional.length;i++)if(!goals.some(g=>this.goalsConflict(g,optional[i]))&&
                (this.isOffensive(optional[i].type)?count(goals,true)<offMax:count(goals,false)<holdMax))
                enumerate(chosen.concat(optional[i]),i+1);
        };
        enumerate([],0);
        if(!locked.length)plans.push({goals:[],score:0,assignments:new Map(),trialGoals:[]});
        plans.sort((a,b)=>b.score-a.score||a.goals.map(g=>g.key).join('|').localeCompare(b.goals.map(g=>g.key).join('|')));
        return plans;
    }

    // Dynamic supply is for reinforcements and diagnostics, NEVER for undoing
    // EXECUTING. An interceptor is still a member of its strategic operation,
    // but its strength is temporarily unavailable to that operation.
    goalReport(goal)
    {
        const members=[],deployed=[];
        for(const [unit,key] of this.assignments)
        {
            if(key!==goal.key||unit.died)continue;
            members.push(unit);
            if(!AIOrder.is(this.ai.getOrder(unit),'intercept'))deployed.push(unit);
        }
        const total=members.reduce((v,u)=>v+this.strength(u),0);
        const effective=deployed.reduce((v,u)=>v+this.strength(u),0);
        return {members,deployed,total,effective,supplyRatio:effective/goal.required,
            detached:members.filter(u=>!deployed.includes(u))};
    }

    finishGoal(key,status,reason)
    {
        const old=this.goals.get(key);
        if(!old)return;
        this.goalEvents.push({key,type:old.type,status,reason,turn:this.turn,
            assignedStrength:old.assignedStrength,requiredStrength:old.requiredStrength,
            readyStrength:old.readyStrength,pendingStrength:old.pendingStrength,potentialStrength:old.potentialStrength,
            requiredAtReady:old.requiredAtReady,pendingMembers:old.pendingMembers,
            assemblyDecision:old.assemblyDecision,assemblySelection:old.assemblySelection,assemblyReserveRejected:old.assemblyReserveRejected,
            assemblyStage:old.assemblyStage,remainingDistance:old.remainingDistance,routeAtReady:old.routeAtReady});
        if(this.goalEvents.length>20)this.goalEvents.shift();
    }

    // Stable nearest currently known defender for each capturing soldier;
    // do not chase enemies that have already left the target zone.
    captureTarget(unit,g,graph)
    {
        let closest=null,best=Infinity;
        for(const enemy of g.enemies||[])
        {
            if(enemy.died||!this.ai.isUnitKnown(enemy)||this.areaAt(graph,enemy.mapX,enemy.mapY)!==g.zoneId)continue;
            const d=Math.max(Math.abs(unit.mapX-enemy.mapX),Math.abs(unit.mapY-enemy.mapY));
            if(d<best){best=d;closest=enemy;}
        }
        return closest;
    }
    isOffensive(type){return type==='ATTACK_WIZARD'||type==='CAPTURE_ZONE';}
    members(ids){return(ids||[]).map(id=>this.ai.player.units.find(u=>u.id===id)).filter(u=>u&&!u.died);}
    insideAssembly(unit,assembly){return assembly?.cells?.includes(unit.mapY*map.width+unit.mapX)===true&&AICellPolicy.slotAllowed(unit,unit.mapX,unit.mapY);}
    clearAssignment(key)
    {
        for(const [unit,k] of [...this.assignments])if(k===key)this.assignments.delete(unit);
    }
    endOperation(state,status,reason,cooldown=this.config.abortCooldownTurns)
    {
        if(state.finished)return;
        state.finished=true;state.status=status;state.phase=status;state.result=status;state.abortReason=reason;
        this.finishGoal(state.key,status,reason);
        if(status==='ABORTED')this.cooldowns.set(state.key,this.turn+cooldown);
        this.clearAssignment(state.key);
        this.activeKeys=this.activeKeys.filter(key=>key!==state.key);
        for(const u of this.ai.player.units)
            if(u?.aiControl?.graphAssignment?.key===state.key)u.aiControl.graphAssignment=null;
    }
	// A wizard's strategic kill value (100) is not its defensive combat strength.
	captureRequired(ordinary,wizards)
	{
		return Math.max(this.config.minCaptureStrength,ordinary*this.config.captureStrengthFactor)+wizards*this.config.captureWizardStrength;
	}
	enemyAssessment(state,graph)
	{
		const enemies=units.filter(e=>e&&!e.died&&e.player!==this.ai.player&&this.ai.isUnitKnown(e)&&
			this.areaAt(graph,e.mapX,e.mapY)===state.zoneId);
		const ordinary=enemies.filter(e=>e!==e.player?.wizard).reduce((n,e)=>n+this.strength(e),0);
		const target=state.type==='ATTACK_WIZARD'?state.target||players[state.targetPlayerIndex??Number(state.key?.split(':')[1])]?.wizard:null;
		const wizards=enemies.filter(e=>e===e.player?.wizard&&e!==target).length;
		return {ordinary,wizards,total:ordinary+wizards*this.config.captureWizardStrength};
	}
	actualEnemyStrength(state,graph){return this.enemyAssessment(state,graph).total;}
	requiredNow(state,graph,enemy=this.enemyAssessment(state,graph),route={ordinary:0,wizards:0})
	{
		return state.type==='ATTACK_WIZARD'
			?Math.max(this.config.minAttackStrength,4+(enemy.ordinary+route.ordinary)*this.config.attackStrengthFactor)+(enemy.wizards+route.wizards)*this.config.captureWizardStrength
			:this.captureRequired(enemy.ordinary+route.ordinary,enemy.wizards+route.wizards);
	}
    operationMembers(state)
    {
        return this.members([...new Set([...(state.initialGroup||[]),...(state.reinforcementMembers||[])])]);
    }
    arrived(state,reserved)
    {
        return this.operationMembers(state).filter(u=>!reserved.has(u)&&(!state.assembly||this.insideAssembly(u,state.assembly)));
    }
    // Fixed absolute horizon. Existing saves without deadlines are migrated
    // against their ORIGINAL start turn, never granted a fresh unlimited wait.
    initAssemblyDeadline(state,reserved,report=null)
    {
        state.assemblyStartTurn??=this.turn;
        state.assemblyHardDeadline??=state.assemblyStartTurn+this.config.maxAssemblyTurns;
        if(state.assemblyDeadline!=null)return;
        const etas=report?report.pending.map(p=>p.eta).filter(Number.isFinite):this.operationMembers(state)
            .filter(u=>!reserved.has(u)&&!this.insideAssembly(u,state.assembly))
            .map(u=>this.assemblyPlanner.eta(u,state.assembly)).filter(Number.isFinite);
        const eta=Math.max(0,...etas),elapsed=this.turn-state.assemblyStartTurn;
        state.assemblyDeadline=Math.min(state.assemblyHardDeadline,state.assemblyStartTurn+
            Math.max(this.config.minAssemblyTurns,elapsed+eta+this.config.assemblyEtaSlack));
    }
    // One snapshot used by all readiness decisions and exported diagnostics.
    assemblyReport(state,graph,reserved)
    {
        const goal=this.objective(state,graph),enemy=this.enemyAssessment(state,graph);
        const members=this.operationMembers(state).filter(u=>!reserved.has(u));
        const safety=this.assemblyPlanner.safety(goal,graph,this.assemblyPlanner.wizardPositions(goal,graph,state.assembly?.safetyWizards||[]));
        const routes=new Map(),issues=new Map();
        for(const u of members)
        {
            const path=this.assemblyPlanner.remainingPath(u,goal,state.assembly);
            routes.set(u,path);
            const issue=this.assemblyPlanner.unsafeRoute(path,safety,true,true);
            if(issue)issues.set(u,issue);
        }
        const ready=this.arrived(state,reserved).filter(u=>!issues.has(u)),readyIds=new Set(ready.map(u=>u.id)),pending=[];
        for(const u of this.operationMembers(state))if(!readyIds.has(u.id))
        {
            const detached=reserved.has(u),invalid=issues.has(u);
            const eta=detached||invalid||!state.assembly?Infinity:this.assemblyPlanner.eta(u,state.assembly);
            pending.push({unitId:u.id,strength:this.strength(u),eta:Number.isFinite(eta)?eta:null,
                reason:detached?'intercept':invalid?'unsafe continuation':Number.isFinite(eta)?'en route':'unreachable'});
        }
        pending.sort((a,b)=>(a.eta??Infinity)-(b.eta??Infinity)||a.unitId-b.unitId);
        const strength=ready.reduce((n,u)=>n+this.strength(u),0);
        let route=this.routeAssessment(ready.map(u=>routes.get(u)),goal,graph);
        let required=this.requiredNow(state,graph,enemy,route);
        // A sufficient arrived roster must not be held back by another route of a late member.
        if(strength<required*this.config.strengthThreshold)
        {
            route=this.routeAssessment(members.filter(u=>!issues.has(u)).map(u=>routes.get(u)),goal,graph);
            required=this.requiredNow(state,graph,enemy,route);
        }
        state.routeAtReady={...route,issues:[...issues].map(([u,issue])=>({memberId:u.id,...issue}))};
        state.readyMembers=ready.map(u=>u.id);state.readyStrength=strength;
        state.enemyStrengthAtReady=enemy.total;state.enemyWizardCountAtReady=enemy.wizards;state.requiredAtReady=required;
        state.pendingMembers=pending;
        return {ready,strength,pending,required,route,threshold:required*this.config.strengthThreshold};
    }
    pendingWithin(report,deadline)
    {
        return report.pending.filter(p=>p.eta!=null&&this.turn+p.eta<=deadline);
    }
    potential(report,deadline)
    {
        return report.strength+this.pendingWithin(report,deadline).reduce((n,p)=>n+p.strength,0);
    }
    // Earliest estimated turn at which this specific original roster can fight.
    sufficientEta(report,deadline)
    {
        let total=report.strength;
        if(total>=report.threshold)return 0;
        for(const p of this.pendingWithin(report,deadline))
        {
            total+=p.strength;if(total>=report.threshold)return p.eta;
        }
        return Infinity;
    }
    reserveCandidates(state,reserved,graph)
    {
        const busy=new Set([...this.assignments].filter(([,key])=>key!==state.key).map(([u])=>u));
        for(const [u,key] of this.commitAllocation||[])if(key!==state.key)busy.add(u);
        for(const other of this.goals.values())if(other!==state&&this.isCommitted(other))
            for(const u of this.operationMembers(other))busy.add(u);
        const roster=new Set([...(state.initialGroup||[]),...(state.reinforcementMembers||[])]);
        return this.ai.player.units.filter(u=>u&&!u.died&&u!==this.ai.player.wizard&&
            !reserved.has(u)&&!busy.has(u)&&!roster.has(u.id)&&!state.assemblyExcludedIds?.includes(u.id));
    }
    selectReinforcements(state,required,ready,reserved,graph)
    {
        if(!state.assembly)return null;
        const deficit=Math.max(0,required-ready),candidates=[];
        const goal=this.objective(state,graph);
        const safety=this.assemblyPlanner.safety(goal,graph,this.assemblyPlanner.wizardPositions(goal,graph,state.assembly.safetyWizards||[]));
        state.assemblyReserveRejected=[];
        for(const u of this.reserveCandidates(state,reserved,graph))
        {
            const eta=this.assemblyPlanner.eta(u,state.assembly);
            if(eta>this.config.maxWaitReinforcementTurns)continue;
            const issue=this.assemblyPlanner.areaRouteIssue(u,state.assembly,safety);
            if(issue){state.assemblyReserveRejected.push({memberId:u.id,...issue});continue;}
            candidates.push({unit:u,eta,strength:this.strength(u)});
        }
        candidates.sort((a,b)=>a.eta-b.eta||b.strength-a.strength||a.unit.id-b.unit.id);
        const chosen=[],total={strength:0,eta:0};
        const members=this.operationMembers(state),count=members.length;
        for(const c of candidates)
        {
            const n=count+chosen.length+1;
            const capacity=this.assemblyPlanner.slotCapacity(state.assembly,members.concat(chosen,c.unit));
            if(capacity<n+Math.max(this.config.assemblyFreeCells,Math.ceil(n*this.config.assemblyFreeRatio)))continue;
            chosen.push(c.unit);total.strength+=c.strength;total.eta=Math.max(total.eta,c.eta);
            if(total.strength>=deficit)break;
        }
        return total.strength>=deficit&&chosen.length?{members:chosen,eta:total.eta}:null;
    }
    recordAssemblyDecision(state,report,deadline,decision,reason)
    {
        state.pendingStrength=this.potential(report,deadline)-report.strength;
        state.potentialStrength=report.strength+state.pendingStrength;
        state.assemblyDecision={turn:this.turn,decision,reason,deadline};
    }
	// Freeze the arrived roster before the first combat leg and at each subsequent stage.
	freezeArrived(state,report)
	{
		const fighting=new Set(report.ready.map(u=>u.id));
		for(const u of this.operationMembers(state))if(!fighting.has(u.id))
		{
			this.assignments.delete(u);this.releaseAssemblyOrder(u,state.key);
		}
		state.initialGroup=[...fighting];state.activeMembers=state.initialGroup.slice();state.reinforcementMembers=[];
        if(state.plannedStrength!=null)state.plannedStrength=report.strength;
	}
	beginAssault(state,report)
	{
		this.freezeArrived(state,report);
		state.assaultInitialStrength=report.strength;state.assaultStartedTurn=this.turn;state.phase='ASSAULT';state.status='ASSAULT';
	}
	// Reuse ASSEMBLING for combat-capable regrouping; only the first stage can recruit.
	departAssembly(state,report,graph,reserved,deadline)
	{
		const goal=this.objective(state,graph),route=this.remainingAssessment(report.ready,goal,graph);
		const required=this.requiredNow(state,graph,this.enemyAssessment(state,graph),route);
		state.routeAtReady=route;state.requiredAtReady=required;
		if(route.issues.some(Boolean)||report.strength<required*this.config.strengthThreshold)
		{
			this.recordAssemblyDecision(state,report,deadline,'ABORTED','invalid or insufficient remaining assault route');
			this.endOperation(state,'ABORTED','invalid or insufficient remaining assault route',this.config.unsafeAssemblyCooldownTurns);return;
		}
		const stage=state.assemblyStage||0;
		if(state.assembly)
		{
			const origin=state.assembly.center,visited=state.assemblyVisited||[origin];
			let selectedRoute=null,selectedRequired=null;
			const next=this.assemblyPlanner.nextAssembly(report.ready,goal,graph,this.turn,origin,visited,
				this.assemblyPlanner.wizardPositions(goal,graph,state.assembly.safetyWizards||[]),area=>{
					// The actual leg through the next mask may expose additional enemies.
					const via=this.remainingAssessment(report.ready,goal,graph,area,true);
					const need=this.requiredNow(state,graph,this.enemyAssessment(state,graph),via);
					if(via.issues.some(Boolean)||report.strength<need*this.config.strengthThreshold)return false;
					selectedRoute=via;selectedRequired=need;return true;
				});
			state.remainingDistance=next.remainingDistance;
			state.maxRegroups??=Math.floor((next.remainingDistance||0)/this.config.regroupDistance);
			if(next.area&&stage<state.maxRegroups)
			{
				this.freezeArrived(state,report);
				state.routeAtReady=selectedRoute;state.requiredAtReady=selectedRequired;
				state.assemblyOrigin=origin;state.assemblyVisited=[...visited,next.area.center];state.assembly=next.area;
				state.assemblyStage=stage+1;state.phase='ASSEMBLING';state.status=state.phase;
				state.reinforcementWaitUsed=true;state.waitDeadline=null;state.optionalWaitDeadline=null;
				state.assemblyStartTurn=this.turn;state.assemblyDeadline=null;state.assemblyHardDeadline=null;state.assemblyExtensionUsed=false;
				this.initAssemblyDeadline(state,reserved);
				this.recordAssemblyDecision(state,report,deadline,'REGROUPING','next safe forward assembly');return;
			}
		}
		this.recordAssemblyDecision(state,report,deadline,'ASSAULT','arrived force meets current requirement');this.beginAssault(state,report);
	}
    readyCheck(state,graph,reserved,second=false)
    {
        const report=this.assemblyReport(state,graph,reserved),cfg=this.config;
        const waiting=state.phase==='WAIT_REINFORCEMENTS';
        if(state.assembly&&!waiting)this.initAssemblyDeadline(state,reserved,report);
        let deadline=state.assembly?(waiting?state.waitDeadline:state.assemblyDeadline):this.turn;
        deadline??=this.turn;
        const record=(decision,reason)=>this.recordAssemblyDecision(state,report,deadline,decision,reason);
        if(report.strength>=report.threshold&&report.ready.length)
        {
            // Optional wait has its own fixed short deadline, not renewed as
            // different lagging units approach. Never wait beyond phase deadline.
            state.optionalWaitDeadline??=state.plannedStrength!=null?deadline:Math.min(deadline,this.turn+cfg.optionalLagWaitTurns);
            if(state.assembly&&this.turn<state.optionalWaitDeadline&&
                this.pendingWithin(report,state.optionalWaitDeadline).length)
            {record(waiting?'WAIT_REINFORCEMENTS':'CONTINUE_ASSEMBLING','sufficient force; waiting for planned members');return;}
            this.departAssembly(state,report,graph,reserved,deadline);return;
        }
        // No optional timer carry-over if the opponent grows stronger again.
        state.optionalWaitDeadline=null;
        if(state.assembly&&this.turn<deadline&&this.pendingWithin(report,deadline).length)
        {record(waiting?'WAIT_REINFORCEMENTS':'CONTINUE_ASSEMBLING',
            this.potential(report,deadline)>=report.threshold?'pending members can cover deficit':'gathering reachable members');return;}
        // One targeted extension, only if original pending members can meet the
        // actual requirement within the original hard horizon. No rolling deadline.
        if(state.assembly&&!waiting&&!state.assemblyExtensionUsed)
        {
            const eta=this.sufficientEta(report,state.assemblyHardDeadline);
            if(Number.isFinite(eta)&&eta>0&&this.turn+eta>deadline)
            {
                state.assemblyExtensionUsed=true;
                deadline=state.assemblyDeadline=Math.min(state.assemblyHardDeadline,this.turn+eta+cfg.assemblyEtaSlack);
                record('CONTINUE_ASSEMBLING','one bounded extension for required laggards');return;
            }
        }
        if(!second&&!state.reinforcementWaitUsed&&state.assembly)
        {
            const limit=Math.min(this.turn+cfg.maxWaitReinforcementTurns,state.assemblyHardDeadline+cfg.maxWaitReinforcementTurns);
            const potential=this.potential(report,limit);
            // Original late members count toward the one specific reserve wave;
            // never request fresh troops to replace a sufficient reachable roster.
            if(potential>=report.threshold&&limit>this.turn)
            {
                const eta=this.sufficientEta(report,limit);
                state.reinforcementWaitUsed=true;state.reinforcementMembers=[];
                deadline=state.waitDeadline=Math.min(limit,this.turn+eta+cfg.reinforcementEtaSlack);
                state.phase='WAIT_REINFORCEMENTS';state.status=state.phase;
                record('WAIT_REINFORCEMENTS','one bounded wait for original members');return;
            }
            if(limit>this.turn&&potential>=report.required*cfg.smallDeficitThreshold&&potential<report.threshold)
            {
                const reinforcement=this.selectReinforcements(state,report.threshold,potential,reserved,graph);
                if(reinforcement&&this.turn+reinforcement.eta<=limit)
                {
                    state.reinforcementWaitUsed=true;state.reinforcementMembers=reinforcement.members.map(u=>u.id);
                    const originalEta=Math.max(0,...this.pendingWithin(report,limit).map(p=>p.eta));
                    deadline=state.waitDeadline=Math.min(limit,this.turn+Math.max(originalEta,reinforcement.eta)+cfg.reinforcementEtaSlack);
                    state.phase='WAIT_REINFORCEMENTS';state.status=state.phase;
                    const updated=this.assemblyReport(state,graph,reserved);
                    this.recordAssemblyDecision(state,updated,deadline,'WAIT_REINFORCEMENTS','specific reserve wave plus reachable original members');return;
                }
            }
        }
        const reason=second?'second ready check: insufficient force':'ready check: insufficient reachable force';
        record('ABORTED',reason);this.endOperation(state,'ABORTED',reason);
    }
    success(state,graph)
    {
        if(state.type==='ATTACK_WIZARD')
        {
            const player=players[state.targetPlayerIndex];
            return !!player&&(!player.wizard||player.wizard.died);
        }
        const enemy=units.some(u=>!u.died&&u.player!==this.ai.player&&this.ai.isUnitKnown(u)&&
            this.areaAt(graph,u.mapX,u.mapY)===state.zoneId);
        const friendly=this.members(state.initialGroup).some(u=>this.areaAt(graph,u.mapX,u.mapY)===state.zoneId);
        return !enemy&&friendly;
    }
    advanceOperation(state,graph,reserved)
    {
        if(state.finished)return;
        if(state.phase==='PREPARING')return;
        if(this.success(state,graph)){this.endOperation(state,'COMPLETED','objective achieved');return;}
        const remaining=this.members(state.initialGroup);
        if(!remaining.length&&!(state.phase==='WAIT_REINFORCEMENTS'&&this.members(state.reinforcementMembers).length)){this.endOperation(state,'ABORTED','initial assault group eliminated');return;}
		let nextZone=state.zoneId,target=null;
		if(state.type==='ATTACK_WIZARD')
		{
			target=players[state.targetPlayerIndex]?.wizard;
			if(!target||target.died){this.endOperation(state,'COMPLETED','enemy wizard defeated');return;}
			if(this.ai.isUnitKnown(target))nextZone=this.zoneAt(graph,target.mapX,target.mapY);
			if(state.phase==='ASSAULT')state.zoneId=nextZone;
		}
		if(['ASSEMBLING','WAIT_REINFORCEMENTS'].includes(state.phase))
		{
			const zone=this.zone(nextZone,graph),goal={zoneId:nextZone,type:state.type,key:state.key,target,
				targetId:state.targetId,x:target&&this.ai.isUnitKnown(target)?target.mapX:zone?.x,y:target&&this.ai.isUnitKnown(target)?target.mapY:zone?.y,
                required:this.requiredNow({...state,zoneId:nextZone},graph)};
			const wizards=this.assemblyPlanner.wizardPositions(goal,graph,state.assembly?.safetyWizards||[]);
			const relocated=nextZone!==state.zoneId;
			const safety=this.assemblyPlanner.safety(goal,graph,wizards);
            const unsafe=state.assembly?.cells.map(k=>this.assemblyPlanner.unsafeCell(...this.assemblyPlanner.xy(k),safety)).find(Boolean);
			if(relocated||unsafe)
			{
				// Preserve absolute deadlines and one-time WAIT; drop unsafe members only.
				const members=this.operationMembers(state);
				state.zoneId=nextZone;
				let selected;
                if(state.assemblyStage>0)
                {
                    const next=this.assemblyPlanner.nextAssembly(members,goal,graph,this.turn,state.assemblyOrigin,
                        (state.assemblyVisited||[]).slice(0,-1),wizards);
                    if(!next.area){this.endOperation(state,'ABORTED','no safe forward regrouping relocation',this.config.unsafeAssemblyCooldownTurns);return;}
                    selected={...next.area,memberIds:members.map(u=>u.id)};
                    state.assemblyVisited=[...(state.assemblyVisited||[]).slice(0,-1),next.area.center];
                }
                else selected=this.assemblyPlanner.select(members,goal,graph,this.turn,wizards,true);
				this.setAssemblySelection(state,selected,relocated?'target changed zone':unsafe.reason);
                if(this.rejectAssembly(state,selected,'assembly relocation out of reach'))return;
                this.restrictAssemblyMembers(state,selected,goal.required);
				state.optionalWaitDeadline=null;
				if(!state.assembly)state.phase='READY_CHECK';
				state.status=state.phase;
				this.readyCheck(state,graph,reserved,state.reinforcementWaitUsed);
				return;
			}
			if(state.assembly)state.assembly.safetyWizards=wizards;
		}
        if(state.phase==='ASSEMBLING'||state.phase==='WAIT_REINFORCEMENTS')
            this.readyCheck(state,graph,reserved,state.reinforcementWaitUsed);
        else if(state.phase==='ASSAULT')
        {
            const active=remaining.filter(u=>!reserved.has(u));
            const strength=active.reduce((n,u)=>n+this.strength(u),0);
            if(strength<(state.assaultInitialStrength||state.requiredStrength)*this.config.abortLossThreshold&&
                this.actualEnemyStrength(state,graph)>strength)
                this.endOperation(state,'ABORTED','critical losses against stronger defenders');
        }
    }
	setAssemblySelection(state,result,reason)
	{
		const {selection,memberIds,unsafe,unreachable,...area}=result;
		state.assemblySelection=selection?{...selection,reason}:null;
		state.assembly=result.area===null||result.unreachable?null:area;
	}
	// Do not let a released assembly HOLD survive as another PREPARING order.
	releaseAssemblyOrder(unit,key)
	{
		const order=this.ai.getOrder(unit),state=order&&AIOrder.state(order);
		if(order&&!AIOrder.is(order,'intercept')&&(state?.assemblyKey===key||state?.graphGoalKey===key))this.ai.setOrder(unit,null);
	}
	// Release rejected members before issuing orders; no second allocator pass.
	restrictAssemblyMembers(state,result,required)
	{
		if(!result.memberIds)return;
		const keep=new Set(result.memberIds),old=this.operationMembers(state);
		const excluded=old.filter(u=>!keep.has(u.id));
		if(!excluded.length)return;
		state.assemblyExcludedIds=[...new Set([...(state.assemblyExcludedIds||[]),...excluded.map(u=>u.id)])];
		for(const field of ['initialGroup','activeMembers','reinforcementMembers'])
			state[field]=(state[field]||[]).filter(id=>keep.has(id));
		for(const u of excluded)
		{
			if(this.assignments.get(u)===state.key)this.assignments.delete(u);
			this.releaseAssemblyOrder(u,state.key);
			if(u.aiControl?.graphAssignment?.key===state.key)u.aiControl.graphAssignment=null;
		}
		state.assignedStrength=this.operationMembers(state).reduce((n,u)=>n+this.strength(u),0);
		state.readiness=Math.min(1,state.assignedStrength/required);
		state.lastStrength=state.assignedStrength;
	}
	rejectAssembly(state,result,unreachableReason)
	{
		if(result.unsafe)
		{
			for(const u of this.operationMembers(state))this.releaseAssemblyOrder(u,state.key);
			this.endOperation(state,'ABORTED',result.selection.result,this.config.unsafeAssemblyCooldownTurns);return true;
		}
		if(result.unreachable){this.endOperation(state,'ABORTED',unreachableReason);return true;}
		return false;
	}
    startOperation(state,g,graph,reserved)
    {
        const members=g.assigned.map(a=>a.unit).filter(u=>u&&!u.died),strength=members.reduce((n,u)=>n+this.strength(u),0);
        state.lastStrength=strength;state.assignedStrength=strength;
        state.requiredStrength=g.required;state.readiness=Math.min(1,strength/g.required);
        if(strength<g.required)
        {
            state.phase='PREPARING';state.status=state.phase;return;
        }
        state.initialGroup=members.map(u=>u.id);state.activeMembers=[...state.initialGroup];
        state.reinforcementMembers=[];state.reinforcementWaitUsed=false;
        state.targetPlayerIndex=g.type==='ATTACK_WIZARD'?players.indexOf(g.target.player):null;
        state.targetId=g.target?.id??null;state.zoneId=g.zoneId;state.x=g.x;state.y=g.y;
        state.phase='ASSEMBLING';state.status=state.phase;state.assemblyStage=0;
        const result=g.assemblyDraft?.result||this.assemblyPlanner.select(members,g,graph,this.turn);
        this.setAssemblySelection(state,result,'initial assembly');
        if(this.rejectAssembly(state,result,'no path to objective'))return;
        this.restrictAssemblyMembers(state,result,g.required);
        const selected=this.operationMembers(state),goal=this.objective(g,graph);
        const route=this.remainingAssessment(selected,goal,graph,state.assembly);
        const required=this.requiredNow(goal,graph,this.enemyAssessment(goal,graph),route);
        state.routeAtReady=route;state.requiredStrength=required;state.requiredAtReady=required;
        if(route.issues.some(Boolean))
        {this.endOperation(state,'ABORTED','invalid remaining assault route',this.config.unsafeAssemblyCooldownTurns);return;}
        if(state.assignedStrength<required)
        {
            state.routeRefinement={turn:this.turn,zoneId:g.zoneId,x:goal.x,y:goal.y,area:state.assembly,memberIds:selected.map(u=>u.id)};
            state.phase='PREPARING';state.status=state.phase;state.assembly=null;
            state.initialGroup=[];state.activeMembers=[];state.reinforcementMembers=[];
            state.readiness=Math.min(1,state.assignedStrength/required);return;
        }
        state.routeRefinement=null;
        state.plannedStrength=state.assignedStrength;
        if(!state.assembly){this.readyCheck(state,graph,reserved);return;}
        state.assemblyStartTurn=this.turn;
        state.assemblyDeadline=g.assemblyDraft?.deadline??null;
        state.assemblyHardDeadline=this.turn+this.config.maxAssemblyTurns;
        state.optionalWaitDeadline=null;state.assemblyExtensionUsed=false;
        // All members may already be inside the chosen compact area.
        this.advanceOperation(state,graph,reserved);
    }
    assemblyOrder(unit,state)
    {
        const a=state.assembly;
        if(!a)return;
        const options={state:{graphGoalKey:state.key,graphGoalType:state.type,
            assemblyKey:state.key,allowedCells:a.cells,radius:a.radius,areaVersion:a.selectedTurn}};
        if(this.insideAssembly(unit,a))
        {
            const current=this.ai.getOrder(unit),cs=current&&AIOrder.state(current);
            if(AIOrder.is(current,'hold')&&cs?.assemblyKey===state.key&&cs?.areaVersion===a.selectedTurn)return;
            this.ai.setHoldOrder(unit,a.center,{areaMode:'assembly',radius:a.radius,
                state:{...options.state,areaMode:'assembly'}});
        }
        else
        {
            const order=this.ai.getOrder(unit),prev=order&&AIOrder.state(order);
            if(AIOrder.is(order,'move_to')&&prev?.assemblyKey===state.key&&prev?.areaVersion===a.selectedTurn&&
                String(AIOrder.targetPos(order))===String(a.center))return;
            this.ai.setMoveToOrder(unit,a.center,{radius:a.radius,state:options.state});
        }
    }
    onAssemblyArrival(unit,order)
    {
        const key=AIOrder.state(order)?.assemblyKey,state=this.goals.get(key);
        if(!state||!['ASSEMBLING','WAIT_REINFORCEMENTS'].includes(state.phase)||
            !this.insideAssembly(unit,state.assembly))return false;
        this.assemblyOrder(unit,state);return true;
    }
    applyOperationOrders(state,graph,reserved)
    {
        if(state.finished)return;
        const group=[...this.members(state.initialGroup),...this.members(state.reinforcementMembers)];
        for(const unit of group)
        {
            if(reserved.has(unit))continue;
            if(state.phase==='ASSEMBLING'||state.phase==='WAIT_REINFORCEMENTS')this.assemblyOrder(unit,state);
            else if(state.phase==='ASSAULT')
            {
                if(!state.initialGroup.includes(unit.id))continue;
                if(state.type==='ATTACK_WIZARD')
                {
                    const enemy=players[state.targetPlayerIndex]?.wizard;
                    if(!enemy||enemy.died)continue;
                    const old=this.ai.getOrder(unit);
                    if(AIOrder.is(old,'engage')&&AIOrder.target(old)===enemy&&AIOrder.reason(old)==='attack')continue;
                    this.ai.setEngageOrder(unit,enemy,{reason:'attack'});
                }
                else
                {
                    const g={key:state.key,zoneId:state.zoneId,enemies:units.filter(u=>!u.died&&
                        u.player!==this.ai.player&&this.ai.isUnitKnown(u)&&
                        this.areaAt(graph,u.mapX,u.mapY)===state.zoneId)};
                    const target=this.captureTarget(unit,g,graph);
                    if(target)
                    {
                        const old=this.ai.getOrder(unit);
                        if(AIOrder.is(old,'engage')&&AIOrder.target(old)===target)continue;
                        this.ai.setEngageOrder(unit,target,{reason:'attack'});
                    }
                    else
                    {
                        const zone=this.zone(state.zoneId,graph);
                        const old=this.ai.getOrder(unit),ost=old&&AIOrder.state(old);
                        if(zone&&!(AIOrder.is(old,'move_to')&&ost?.graphGoalKey===state.key))
                            this.ai.setMoveToOrder(unit,[zone.x,zone.y]);
                    }
                }
            }
            const order=this.ai.getOrder(unit);
            if(order){const ost=AIOrder.state(order);ost.graphGoalKey=state.key;ost.graphGoalType=state.type;}
        }
    }

    sameGoalOrder(unit,g)
    {
        const order=this.ai.getOrder(unit),state=order?AIOrder.state(order):null;
        if(state?.graphGoalKey!==g.key)return false;
        if(g.status==='PREPARING'&&g.type!=='HOLD_ZONE')return AIOrder.is(order,'guard');
        if(g.type==='HOLD_ZONE')return AIOrder.is(order,'hold')&&state.areaMode==='graphZone'&&state.zoneId===g.zoneId;
        if(g.type==='ATTACK_WIZARD')return AIOrder.is(order,'engage')&&AIOrder.target(order)===g.target;
        if(g.type==='CAPTURE_ZONE')return AIOrder.is(order,'engage')&&
            this.areaAt(this.lastGraph,AIOrder.target(order)?.mapX,AIOrder.target(order)?.mapY)===g.zoneId&&
            !AIOrder.target(order)?.died&&this.ai.isUnitKnown(AIOrder.target(order));
        return false;
    }
    applyOrder(unit,g,graph)
    {
        if(this.sameGoalOrder(unit,g))return;
        const ai=this.ai;
        if(g.status==='PREPARING'&&g.type!=='HOLD_ZONE')
        {
            if(ai.player.wizard&&!ai.player.wizard.died)ai.chooseGuardTarget(unit);
            else ai.setHoldOrder(unit,[unit.mapX,unit.mapY],{radius:2});
        }
        else if(g.type==='HOLD_ZONE')ai.setHoldOrder(unit,[g.x,g.y],{areaMode:'graphZone',
            state:{areaMode:'graphZone',zoneId:g.zoneId,radius:AI_HOLD_CONFIG.defaultRadius,graphGoalKey:g.key}});
        else if(g.type==='ATTACK_WIZARD')ai.setEngageOrder(unit,g.target,{reason:'attack'});
        else if(g.type==='CAPTURE_ZONE')
        {
            const target=this.captureTarget(unit,g,graph);
            if(target)ai.setEngageOrder(unit,target,{reason:'attack'});
            else ai.setHoldOrder(unit,[g.x,g.y],{areaMode:'graphZone',state:{zoneId:g.zoneId,graphGoalKey:g.key}});
        }
        const order=ai.getOrder(unit);
        if(order)
        {
            const state=AIOrder.state(order);
            state.graphGoalKey=g.key;
            state.graphGoalType=g.type;
        }
    }

    // Every unassigned living soldier gets a REAL defensive order. GUARD is
    // the fallback job, not a missing strategic assignment (and not free IDLE).
    fallbackGuard(unit)
    {
        const ai=this.ai,order=ai.getOrder(unit),wizard=ai.player.wizard;
        if(wizard&&!wizard.died)
        {
            const state=order?AIOrder.state(order):null;
            if(AIOrder.is(order,'guard')&&AIOrder.target(order)===wizard&&!state?.graphGoalKey)return;
            ai.setOrder(unit,null);
            ai.chooseGuardTarget(unit);
        }
        else if(!AIOrder.is(order,'hold')||AIOrder.state(order)?.graphGoalKey)
        {
            ai.setOrder(unit,null);
            ai.setHoldOrder(unit,[unit.mapX,unit.mapY],{radius:2});
        }
    }

	// A fresh HOLD assignment must not use a route through another hostile room.
	assessHoldRoutes(candidates,available,maps,graph)
	{
		for(const g of candidates)if(g.type==='HOLD_ZONE')
		{
			const safety=this.assemblyPlanner.safety(g,graph);
			g.holdEligible=new Set(available.filter(u=>this.areaAt(graph,u.mapX,u.mapY)===g.zoneId||
				!this.assemblyPlanner.unsafeRoute(this.pathFromMap(u,g,maps),safety,true)));
		}
	}

	// Capacity is a conservative physical bound, not a second tactical slot allocator.
	// Incoming units count; never intentionally overbook the same room.
	holdReserveEdge(u,g,maps,graph,assignments,cache=null)
	{
		const planner=this.assemblyPlanner,travel=this.travelTurns(u,g,maps);
		if(!Number.isFinite(travel)||!this.zone(g.zoneId,graph))return null;
		if(g.holdEligible?!g.holdEligible.has(u):planner.unsafeRoute(this.pathFromMap(u,g,maps),planner.safety(g,graph),true))return null;
		const cacheKey=u.id+':'+g.key;
		let capacity=cache?.get(cacheKey);
		if(capacity==null)
		{
			capacity=0;
			for(let y=0;y<graph.height;y++)for(let x=0;x<graph.width;x++)if(this.areaAt(graph,x,y)===g.zoneId&&planner.passable(x,y,[u],0,graph))capacity++;
			cache?.set(cacheKey,capacity);
		}
		const outsiders=this.ai.player.units.filter(v=>!v.died&&v!==u&&!g.assigned.some(a=>a.unit===v)&&this.areaAt(graph,v.mapX,v.mapY)===g.zoneId&&assignments.get(v)!==g.key).length;
		if(g.assigned.length+outsiders>=capacity)return null;
		return {eta:travel,quality:1/(1+travel/this.config.travelTau)};
	}

	// Prepare a draft with the MINIMUM roster before allocating extras. Its clock
	// cannot be extended by a late reinforcement. The actual operation is committed later.
	assemblyDraft(g,graph,pool)
	{
		const members=g.assigned.map(a=>a.unit),planner=this.assemblyPlanner;
		const holds=new Map();
		for(const u of [...members,...pool])
		{
			const key=this.assignments.get(u),state=this.goals.get(key),zone=this.areaAt(graph,u.mapX,u.mapY);
			if(state?.type!=='HOLD_ZONE'||state.zoneId!==zone||!zone)continue;
			holds.set(zone,(holds.get(zone)||0)+this.strength(u));
		}
		let result=null;
		for(const [zone,strength] of [...holds].sort((a,b)=>b[1]-a[1]||a[0]-b[0]))
		{
			if(strength<g.required)continue;
			result=planner.preferredAssembly(members,g,graph,this.turn,zone);
			if(result&&members.every(u=>planner.eta(u,result)<=this.config.maxAssemblyTurns))break;
			result=null;
		}
		result??=planner.select(members,g,graph,this.turn,undefined,g.strength<g.required);
		if(result.unsafe||result.unreachable)return null;
		const selected=members.filter(u=>result.memberIds?.includes(u.id));
		if(!selected.length)return null;
		const area=result.cells?result:null;
		// Direct READY is not an implicit rally for extra scattered soldiers.
		if(!area)return selected.every(u=>this.areaAt(graph,u.mapX,u.mapY)===g.zoneId)?
			{result,deadline:this.turn,memberIds:new Set(selected.map(u=>u.id)),direct:true}:null;
		const etas=selected.map(u=>planner.eta(u,area));
		if(etas.some(e=>!Number.isFinite(e)))return null;
		const deadline=this.turn+Math.min(this.config.maxAssemblyTurns,Math.max(this.config.minAssemblyTurns,Math.max(0,...etas)+this.config.assemblyEtaSlack));
		return {result,deadline,memberIds:new Set(selected.map(u=>u.id)),added:0};
	}

	// Additional allocation is separate from the pure, saturated coverage score.
	// Proportional quotas are soft; every feasible soldier gets a useful job.
	distributeReserves(plan,available,maps,graph)
	{
		const goals=plan.goals.map(g=>({...g,assigned:g.assigned.slice()})),assignments=new Map(plan.assignments);
		const pool=new Set(available.filter(u=>!assignments.has(u)&&this.strength(u)>0));
		const offensive=goals.filter(g=>this.isOffensive(g.type)&&!this.isCommitted(this.goals.get(g.key)));
		const holds=goals.filter(g=>g.type==='HOLD_ZONE'),byKey=new Map(goals.map(g=>[g.key,g]));
		const diagnostics={assignments:[],rejected:[],drafts:[]};
		const remove=(g,u)=>{g.assigned=g.assigned.filter(a=>a.unit!==u);assignments.delete(u);pool.add(u);g.strength=g.assigned.reduce((n,a)=>n+a.strength,0);};
		const add=(g,u,travel,kind)=>{
			const item=this.assignmentItem(u,g,this.travelTurns(u,g,maps));
			g.assigned.push(item);g.strength+=item.strength;assignments.set(u,g.key);pool.delete(u);
			diagnostics.assignments.push({unitId:u.id,key:g.key,strength:item.strength,eta:travel,travel:item.travel,kind});
		};
		const planner=this.assemblyPlanner,drafts=new Map(),edges=new Map();
		for(const g of offensive)
		{
			const draft=this.assemblyDraft(g,graph,pool);
			if(!draft)continue;
			for(const {unit} of [...g.assigned])if(!draft.memberIds.has(unit.id))remove(g,unit);
			drafts.set(g.key,draft);
			diagnostics.drafts.push({key:g.key,center:draft.result.center,deadline:draft.deadline,preferredHold:draft.result.preferredHold??null});
		}
		// A reserve may not make an otherwise feasible operation unsafe, too crowded,
		// or understrength through newly discovered enemies on its own continuation.
		const eligible=(u,g)=>{
			const draft=drafts.get(g.key);if(!draft)return null;
			let row=edges.get(u);if(!row){row=new Map();edges.set(u,row);}
			if(row.has(g.key))return row.get(g.key);
			const area=draft.result,goal=this.objective(g,graph),safety=planner.safety(goal,graph,area.safetyWizards);
			if(draft.direct)
			{
				const continuation=planner.remainingPath(u,goal),ok=this.areaAt(graph,u.mapX,u.mapY)===g.zoneId&&!planner.unsafeRoute(continuation,safety,true,true);
				const travel=this.travelTurns(u,g,maps),edge=ok&&Number.isFinite(travel)?{eta:0,continuation,quality:1/(1+travel/this.config.travelTau)}:null;row.set(g.key,edge);return edge;
			}
			const eta=planner.eta(u,area),path=planner.pathToArea(u,area);
			const travel=this.travelTurns(u,g,maps);
			let reason=!Number.isFinite(eta)||this.turn+eta>draft.deadline?'assembly deadline':!Number.isFinite(travel)?'unreachable objective':null;
			if(!reason)reason=planner.areaRouteIssue(u,area,safety,false,path)?.reason;
			if(!reason&&area.cells.some(k=>!planner.passable(...planner.xy(k),[u],goal.zoneId,graph,true)))reason='incompatible assembly mask';
			const continuation=!reason?planner.remainingPath(u,goal,area):null;
			if(!reason&&!continuation)reason='unreachable continuation';
			if(reason){diagnostics.rejected.push({unitId:u.id,key:g.key,reason,eta:Number.isFinite(eta)?eta:null});row.set(g.key,null);return null;}
			const edge={eta,continuation,quality:1/(1+travel/this.config.travelTau)};row.set(g.key,edge);return edge;
		};
		const capacity=(g,u,draft)=>{
			if(draft.direct)return true;
			const area=draft.result,n=g.assigned.length+1;
			const outsiders=this.ai.player.units.filter(v=>!v.died&&v!==u&&!g.assigned.some(a=>a.unit===v)&&area.cells.includes(planner.key(v.mapX,v.mapY))).length;
			const overlap=new Set(area.cells),incoming=new Set();
			for(const other of goals)if(other!==g)
			{
				const otherArea=drafts.get(other.key)?.result||this.goals.get(other.key)?.assembly;
				if(!otherArea?.cells?.some(k=>overlap.has(k)))continue;
				for(const a of other.assigned)if(!overlap.has(planner.key(a.unit.mapX,a.unit.mapY)))incoming.add(a.unit.id);
			}
			return n+outsiders+incoming.size+Math.max(this.config.assemblyFreeCells,Math.ceil(n*this.config.assemblyFreeRatio))<=planner.slotCapacity(area,g.assigned.map(a=>a.unit).concat(u));
		};
		const distribute=(targets,source,kind,assessment)=>{
			const assignedExtra=new Map(targets.map(g=>[g.key,0]));
			const totalValue=targets.reduce((n,g)=>n+Math.max(0,g.value),0),total=source.reduce((n,u)=>n+this.strength(u),0);
			if(!totalValue||!total)return;
			const remaining=new Set(source);
			while(remaining.size)
			{
				let best=null;
				for(const u of remaining)for(const g of targets)
				{
					const edge=assessment(u,g);if(!edge)continue;
					const quota=total*g.value/totalValue,fill=(assignedExtra.get(g.key)||0)/Math.max(.001,quota);
					// Prefer underfilled shares, then ETA. Overflow goes to any feasible goal.
					const score=edge.quality/(1+fill);
					const under=fill<1;
					if(!best||under&&!best.under||under===best.under&&(score>best.score||score===best.score&&(g.key<best.g.key||g.key===best.g.key&&u.id<best.u.id)))best={u,g,edge,score,under};
				}
				if(!best)break;
				const {u,g,edge}=best;
				add(g,u,edge.eta,kind);remaining.delete(u);assignedExtra.set(g.key,assignedExtra.get(g.key)+this.strength(u));
				if(kind==='offensive reserve')drafts.get(g.key).paths.push(edge.continuation);
			}
		};
		// Precompute the current route union once, extend only with a candidate's own path.
		for(const g of offensive)
		{
			const d=drafts.get(g.key);if(d)d.paths=g.assigned.map(a=>planner.remainingPath(a.unit,this.objective(g,graph),d.direct?null:d.result));
		}
		const deferred=new Map();
		distribute(offensive,[...pool],'offensive reserve',(u,g)=>{
			const d=drafts.get(g.key),edge=eligible(u,g);if(!d||!edge)return null;
			if(!capacity(g,u,d)){deferred.set(u.id+':'+g.key,{unitId:u.id,key:g.key,reason:'assembly capacity',eta:edge.eta});return null;}
			const goal=this.objective(g,graph),enemy=this.enemyAssessment(goal,graph);
			const current=this.requiredNow(goal,graph,enemy,this.routeAssessment(d.paths,goal,graph));
			const proposed=this.requiredNow(goal,graph,enemy,this.routeAssessment([...d.paths,edge.continuation],goal,graph));
			if(g.strength>=current&&g.strength+this.strength(u)<proposed){deferred.set(u.id+':'+g.key,{unitId:u.id,key:g.key,reason:'additional route strength',eta:edge.eta});return null;}
			return edge;
		});
		diagnostics.rejected.push(...[...deferred.values()].filter(r=>!assignments.has(available.find(u=>u.id===r.unitId))));
		for(const g of offensive)
		{
			const d=drafts.get(g.key);if(!d)continue;
			const ids=g.assigned.map(a=>a.unit.id),n=ids.length;
			d.result.memberIds=ids;
			if(!d.direct)d.result.required=n+Math.max(this.config.assemblyFreeCells,Math.ceil(n*this.config.assemblyFreeRatio));
			Object.assign(d.result.selection,{memberIds:ids,safeStrength:g.strength});
			g.assemblyDraft={result:d.result,deadline:d.deadline};
		}
		// Surplus already in a retained HOLD should stay there if no attack needs it.
		const holdCapacities=new Map(),holdEdge=(u,g)=>this.holdReserveEdge(u,g,maps,graph,assignments,holdCapacities);
		for(const u of [...pool])
		{
			const order=this.ai.getOrder(u),g=byKey.get(this.assignments.get(u))||byKey.get(AIOrder.is(order,'hold')?order?.state?.graphGoalKey:null);
			if(g?.type==='HOLD_ZONE'&&(this.areaAt(graph,u.mapX,u.mapY)===g.zoneId||holdEdge(u,g)))
				add(g,u,this.travelTurns(u,g,maps),'retained HOLD reserve');
		}
		const oldHold=u=>this.goals.get(this.assignments.get(u))?.type==='HOLD_ZONE';
		const guardStrength=[...pool].filter(u=>!oldHold(u)).reduce((n,u)=>n+this.strength(u),0);
		const send=[...pool].filter(u=>offensive.length||oldHold(u)||guardStrength>=this.config.guardReserveThreshold);
		distribute(holds,send,'HOLD reserve',holdEdge);
		for(const g of goals)
		{
			g.readiness=Math.min(1,g.strength/g.required);g.supplyRatio=g.strength/g.required;
			if(!this.isCommitted(this.goals.get(g.key)))g.status=g.type==='HOLD_ZONE'||g.strength>=g.required?'EXECUTING':'PREPARING';
		}
		diagnostics.assignments=diagnostics.assignments.filter(a=>[...assignments].some(([u,key])=>u.id===a.unitId&&key===a.key));
		diagnostics.unassigned=[...pool].map(u=>u.id);diagnostics.guardStrength=[...pool].reduce((n,u)=>n+this.strength(u),0);
		return {...plan,goals,assignments,reserveDiagnostics:diagnostics};
	}

    commit(plan,graph,available,midTurn,reserved)
    {
        const next=new Map(),goals=[];
        // Never let an ongoing ASSEMBLING/ASSAULT re-recruit fresh summons.
        for(let g of plan.goals)
        {
            const old=this.goals.get(g.key),same=old?.type===g.type;
            if(old&&!same)
            {
                if(old.type==='CAPTURE_ZONE'&&g.type==='HOLD_ZONE')
                    this.endOperation(old,'COMPLETED','zone captured; HOLD begins');
                else if(this.isOffensive(old.type))this.endOperation(old,'ABORTED','objective changed');
            }
            const state=same?old:{key:g.key,type:g.type,phase:g.type==='HOLD_ZONE'?'EXECUTING':'PREPARING',
                started:this.turn,lastProgressTurn:this.turn,lastStrength:0};
            if(state.finished)continue;
            this.goals.set(g.key,state);
            state.goalValue=g.value;state.zoneId=g.zoneId;state.x=g.x;state.y=g.y;state.routeEstimate=g.routeEstimate;
            if(this.isOffensive(g.type))
            {
                if(state.phase==='PREPARING')
                {
                    const strength=g.assigned.reduce((n,a)=>n+this.strength(a.unit),0);
                    if(strength>state.lastStrength+this.config.minProgress)state.lastProgressTurn=this.turn;
                    state.lastStrength=strength;
                    if(strength>=g.required)this.startOperation(state,g,graph,reserved);
                    else {state.requiredStrength=g.required;state.assignedStrength=strength;state.readiness=Math.min(1,strength/g.required);
                        state.requiredAtReady=null;state.routeAtReady=null;}
                }
                if(state.finished)continue;
                if(state.phase==='PREPARING'&&state.routeRefinement?.turn===this.turn)
                    g={...g,assigned:g.assigned.filter(a=>state.routeRefinement.memberIds.includes(a.unit.id)),required:state.requiredStrength};
                const ids=state.phase==='PREPARING'?g.assigned.map(a=>a.unit.id):
                    [...new Set([...(state.initialGroup||[]),...(state.reinforcementMembers||[])])];
                for(const unit of this.members(ids))next.set(unit,g.key);
                this.applyOperationOrders(state,graph,reserved);
            }
            else
            {
                state.status='EXECUTING';state.phase='EXECUTING';state.requiredStrength=g.required;
                state.contested=!!g.contested;state.threatStrength=g.threatStrength;state.forwardValue=g.forwardValue;
                state.assignedStrength=g.strength;state.readiness=g.readiness;
                for(const {unit} of g.assigned)next.set(unit,g.key);
                for(const {unit} of g.assigned)if(!reserved.has(unit))this.applyOrder(unit,g,graph);
            }
            const committed=this.isCommitted(state),roster=new Set([...(state.initialGroup||[]),...(state.reinforcementMembers||[])]);
            const assigned=committed?g.assigned.filter(a=>roster.has(a.unit.id)):g.assigned;
            const strength=assigned.reduce((n,a)=>n+this.strength(a.unit),0);
            const required=state.phase==='PREPARING'?state.requiredStrength??g.required:state.requiredAtReady??state.requiredStrength??g.required;
            goals.push({...g,assigned,strength,required,goalScore:this.goalScore({...g,required},assigned),
                phase:state.phase,status:state.phase,assembly:state.assembly,assemblySelection:state.assemblySelection,
                plannedStrength:state.plannedStrength,contested:state.contested,threatStrength:state.threatStrength,forwardValue:state.forwardValue,
                readyStrength:state.readyStrength,requiredAtReady:state.requiredAtReady,
                assemblyStage:state.assemblyStage,remainingDistance:state.remainingDistance,routeAtReady:state.routeAtReady,
                pendingStrength:state.pendingStrength,potentialStrength:state.potentialStrength,pendingMembers:state.pendingMembers,
                assemblyDeadline:state.assemblyDeadline,assemblyHardDeadline:state.assemblyHardDeadline,
                waitDeadline:state.waitDeadline,assemblyDecision:state.assemblyDecision,
                assemblyReserveRejected:state.assemblyReserveRejected, members:(state.initialGroup||[]).slice(),reinforcementWaitUsed:state.reinforcementWaitUsed||false});
        }
        for(const [unit,key] of this.assignments)
            if(reserved.has(unit)&&!unit.died&&this.goals.has(key)&&!this.goals.get(key).finished)
            {
                const state=this.goals.get(key);
                if(!this.isCommitted(state)||[...(state.initialGroup||[]),...(state.reinforcementMembers||[])].includes(unit.id))next.set(unit,key);
            }
        // A failed/restricted assault releases its proposed soldiers to existing
        // HOLDs immediately, not to another global trial or a trip back to the wizard.
        if(plan.reserveDiagnostics)
        {
            const released=available.filter(u=>plan.assignments.has(u)&&!next.has(u));
            const holds=goals.filter(g=>g.type==='HOLD_ZONE'),maps=this.unitDistances(released);
            for(const u of released)
            {
                const target=holds.map(g=>({g,edge:this.holdReserveEdge(u,g,maps,graph,next)})).filter(a=>a.edge)
                    .sort((a,b)=>b.edge.quality*b.g.value-a.edge.quality*a.g.value||a.g.key.localeCompare(b.g.key))[0];
                if(!target)continue;
                const {g,edge}=target,state=this.goals.get(g.key),item=this.assignmentItem(u,g,edge.eta);
                g.assigned.push(item);g.strength+=item.strength;g.readiness=Math.min(1,g.strength/g.required);g.supplyRatio=g.strength/g.required;
                g.goalScore=this.goalScore(g,g.assigned);state.assignedStrength=g.strength;state.readiness=g.readiness;
                next.set(u,g.key);this.applyOrder(u,g,graph);
                plan.reserveDiagnostics.assignments.push({unitId:u.id,key:g.key,strength:item.strength,eta:edge.eta,kind:'released assault reserve'});
            }
        }
        for(const unit of this.ai.player.units)
        {
            if(!unit||unit.died||unit===this.ai.player.wizard||reserved.has(unit))continue;
            if(midTurn&&!this.ai.canStillAct(unit))continue;
            const key=next.get(unit),state=key&&this.goals.get(key);
            if(!state||state.finished){this.fallbackGuard(unit);continue;}
            if(this.isOffensive(state.type))
            {
                if(state.phase==='PREPARING')
                {
                    // HOLD troops are reserved but continue their OLD physical
                    // HOLD duty until assembly actually begins.
                    const order=this.ai.getOrder(unit);
                    if(!AIOrder.is(order,'hold')||order?.state?.areaMode!=='graphZone'||
                        this.areaAt(graph,unit.mapX,unit.mapY)!==order.state.zoneId)this.fallbackGuard(unit);
                }
            }
        }
        // Remove goals excluded from the chosen portfolio.
        const active=new Set(goals.map(g=>g.key));
        for(const [key,state] of [...this.goals])if(!active.has(key))
        {
            if(!state.finished)this.endOperation(state,'ABORTED','goal no longer selected');
            this.goals.delete(key);
        }
        this.assignments=new Map([...next].filter(([unit,key])=>!unit.died&&this.goals.has(key)&&!this.goals.get(key).finished));
        this.activeKeys=goals.map(g=>g.key);
        if(plan.reserveDiagnostics)
        {
            const d=plan.reserveDiagnostics;
            d.assignments=d.assignments.filter(a=>[...this.assignments].some(([u,key])=>u.id===a.unitId&&key===a.key));
            d.unassigned=available.filter(u=>!this.assignments.has(u)).map(u=>u.id);
            d.guardStrength=available.filter(u=>!this.assignments.has(u)).reduce((n,u)=>n+this.strength(u),0);
        }
        for(const unit of this.ai.player.units)
        {
            if(!unit||unit.died||unit===this.ai.player.wizard)continue;
            const key=this.assignments.get(unit),state=key&&this.goals.get(key);
            if(unit.aiControl)unit.aiControl.graphAssignment=state?{
                key,type:state.type,phase:state.phase,status:state.phase,readiness:state.readiness}:null;
        }
        return goals;
    }

    plan(midTurn=false)
    {
        const ai=this.ai;
        if(!midTurn)this.turn++;
        // Clear only tactics, never an order that is still valuable.
        for(const unit of ai.player.units)if(unit&&!unit.died&&(!midTurn||ai.canStillAct(unit)))
        {
            const control=ai.ensureUnitAIControl(unit);
            if(midTurn){control.target=null;control.plan=null;control.action=null;}
        }
        const reserved=this.defendWizard(midTurn);
        // A mid-turn contact may interrupt an order for wizard defense, but must
        // NOT erase goals/assignments belonging to already-moved combat units.
        // Major portfolio changes happen on the next normal strategic turn.
        if(midTurn&&this.lastDecision)
        {
            // Newly summoned troops are not part of a committed portfolio yet;
            // give them GUARD immediately instead of leaving them without a job.
            for(const unit of ai.player.units)
                if(unit&&!unit.died&&unit!==ai.player.wizard&&!reserved.has(unit)&&
                    !this.assignments.has(unit)&&ai.canStillAct(unit))this.fallbackGuard(unit);
            this.lastDecision={...this.lastDecision,reserved:[...reserved],reason:'mid-turn defense'};
            return;
        }
        const graph=ai.getTopologyGraph();
        if(this.lastGraph&&this.lastGraph!==graph)
        {
            // A revealed secret gate may relabel zones. Do not carry old zone
            // IDs or HOLD geometry across a changed physical topology snapshot.
            for(const [key,state] of this.goals)if(this.isOffensive(state.type))
                this.endOperation(state,'ABORTED','topology changed');
            this.goals.clear();this.assignments.clear();this.activeKeys=[];
            for(const key of [...this.cooldowns.keys()])if(key.startsWith('zone:'))this.cooldowns.delete(key);
            for(const u of ai.player.units)if(u?.aiControl)u.aiControl.graphAssignment=null;
            ai.holdCoordinator?.areas?.clear();ai.holdCoordinator?.groups?.clear();
        }
        this.lastGraph=graph;
        if(!graph||!graph.zones.length)
        {
            for(const [key,state] of this.goals)if(this.isOffensive(state.type))
                this.endOperation(state,'ABORTED','topology unavailable');
            this.goals.clear();this.assignments.clear();this.activeKeys=[];
            for(const key of [...this.cooldowns.keys()])if(key.startsWith('zone:'))this.cooldowns.delete(key);
            for(const u of ai.player.units)if(u?.aiControl)u.aiControl.graphAssignment=null;
            for(const unit of ai.player.units)
            {
                if(!unit||unit.died||unit===ai.player.wizard||reserved.has(unit)||midTurn&&!ai.canStillAct(unit))continue;
                this.fallbackGuard(unit);
            }
            this.lastDecision={turn:this.turn,reason:'no topology',score:0,goals:[],reserved:[...reserved],candidates:[]};
            return;
        }
        for(const [key,state] of [...this.goals])if(this.isOffensive(state.type)&&state.phase!=='PREPARING')
        {
            this.advanceOperation(state,graph,reserved);
            if(state.finished)
            {
                this.goals.delete(key);this.activeKeys=this.activeKeys.filter(k=>k!==key);
                for(const u of ai.player.units)if(u?.aiControl?.graphAssignment?.key===key)u.aiControl.graphAssignment=null;
            }
        }
        // Older saves (or a relocated wizard) can contain overlapping locked
        // operations. Keep the attack and explicitly release the redundant capture.
        const lockedAttacks=[...this.goals.values()].filter(s=>this.isCommitted(s)&&s.type==='ATTACK_WIZARD');
        for(const [key,state] of this.goals)if(this.isCommitted(state)&&state.type==='CAPTURE_ZONE'&&
            lockedAttacks.some(a=>this.goalsConflict(a,state)))
        {
            this.endOperation(state,'ABORTED','overlap with committed wizard attack');this.goals.delete(key);
        }
        const visible=this.visibleZones(graph),observed=this.observed(graph,visible);
        let candidates=this.generateCandidates(graph,visible,observed).filter(g=>{
            if(!this.isContested(g)&&!this.isCommitted(this.goals.get(g.key))&&(this.cooldowns.get(g.key)||0)>this.turn)return false;
            return true;
        });
        const available=ai.player.units.filter(u=>u&&!u.died&&u!==ai.player.wizard&&!reserved.has(u)&&
            (!midTurn||ai.canStillAct(u)));
        const maps=this.unitDistances(available);
        this.assessCandidateRoutes(candidates,available,maps,graph);
        this.assessHoldRoutes(candidates,available,maps,graph);
        let plans,chosen,previous;
        const choose=()=>{
            plans=this.allPortfolios(candidates,available,maps);chosen=plans[0];
            previous=plans.find(p=>p.goals.length===this.activeKeys.length&&p.goals.every(g=>this.activeKeys.includes(g.key)));
            if(previous&&previous!==chosen&&chosen.score<previous.score+this.config.replacementMargin)chosen=previous;
            if(midTurn&&previous)chosen=previous;
        };
        choose();
        // Timeout is based on phase, not the obsolete status field. Give fresh
        // recruits a chance to complete the goal BEFORE cancelling preparation.
        const expired=new Set();
        for(const g of chosen.goals)
        {
            const state=this.goals.get(g.key);
            if(state?.phase==='PREPARING'&&this.turn-(state.lastProgressTurn??this.turn)>this.config.preparingTimeout&&
                g.strength<g.required&&g.strength<=(state.lastStrength??0)+this.config.minProgress)
            {
                this.endOperation(state,'ABORTED','preparing timeout: no strength progress');
                this.cooldowns.set(g.key,this.turn+this.config.preparingCooldownTurns);
                expired.add(g.key);
            }
        }
        if(expired.size){candidates=candidates.filter(g=>!expired.has(g.key));choose();}
        if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('strategy'))AITraceRecorder.portfolios(this,plans,chosen,previous,expired);
        const trial=this.evaluatePortfolio(chosen.trialGoals,available,maps,true);
        const reason=chosen===previous&&chosen!==plans[0]?'persistence':'best allocation';
        let committed;
        chosen=this.distributeReserves(chosen,available,maps,graph);
        this.commitAllocation=chosen.assignments;
        try{committed=this.commit(chosen,graph,available,midTurn,reserved);}
        finally{this.commitAllocation=null;}
        this.lastDecision={turn:this.turn,score:committed.reduce((n,g)=>n+g.goalScore,0),allocationScore:chosen.score,goals:committed,
            candidates,available:available.length,reserved:[...reserved],
            allocations:[...this.assignments].map(([u,key])=>({unit:u,key})),
            allocationDiagnostics:trial?.allocationDiagnostics,reserveDiagnostics:chosen.reserveDiagnostics,alternative:plans[0]?.score,reason,
            guardCount:available.filter(u=>!this.assignments.has(u)).length};
    }
}

AIStrategicPlannerRegistry.register('graph',ai=>new GraphStrategicPlanner(ai));
