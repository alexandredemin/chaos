// Graph S1: deterministic, present-state strategic goals and army allocation.
// This class ONLY assigns existing AIOrder objects; AIControl/AITurnPlanner still
// execute every action. No hidden-enemy knowledge, new combat model or summon AI.
class GraphStrategicPlanner
{
    constructor(ai,config=AI_GRAPH_S1_CONFIG)
    {
        this.ai=ai;this.config={...config};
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

    generateCandidates(graph,visible,observed)
    {
        const cfg=this.config,candidates=[];
        const ourWizard=this.ai.player.wizard;
        const home=ourWizard&&!ourWizard.died?this.zoneAt(graph,ourWizard.mapX,ourWizard.mapY):0;
        for(const pl of players)
        {
            const wizard=pl.wizard;
            if(pl===this.ai.player||!wizard||wizard.died||!this.ai.isUnitKnown(wizard))continue;
            const id=this.zoneAt(graph,wizard.mapX,wizard.mapY);
            if(!visible.has(id))continue;
            const nearby=observed.enemy.get(id)||[];
            const defenders=nearby.filter(u=>u!==wizard).reduce((v,u)=>v+this.strength(u),0);
            candidates.push({key:this.keyOfWizard(wizard),type:'ATTACK_WIZARD',target:wizard,zoneId:id,
                x:wizard.mapX,y:wizard.mapY,value:14+Math.min(8,defenders*.20),
                required:Math.max(cfg.minAttackStrength,4+defenders*cfg.attackStrengthFactor)});
        }
        for(const z of graph.zones)
        {
            if(!visible.has(z.id)||z.area<=0)continue;
            const enemies=observed.enemy.get(z.id)||[],friends=observed.own.get(z.id)||[];
            const knownEnemies=enemies.filter(u=>u!==u.player?.wizard);
            const enemyStrength=knownEnemies.reduce((v,u)=>v+this.strength(u),0);
            const degree=(graph.adjacency[z.id]||[]).length;
            const isArena=z.area>cfg.maxHoldArea;
            const oldCapture=this.goals.get(this.keyOfZone(z))?.type==='CAPTURE_ZONE';
            if(knownEnemies.length||oldCapture&&!friends.length)
            {
                // Only one zone objective per zone (CAPTURE replaces HOLD).
                candidates.push({key:this.keyOfZone(z),type:'CAPTURE_ZONE',zoneId:z.id,x:z.x,y:z.y,
                    enemies:knownEnemies,value:7+Math.min(6,enemyStrength*.3)+Math.min(2,degree*.35),
                    required:Math.max(cfg.minCaptureStrength,enemyStrength*cfg.captureStrengthFactor)});
            }
            else if(!isArena&&!enemies.some(u=>u===u.player?.wizard))
            {
                // A HOLD on a room/region is an offensive staging position too;
                // the large arena is transit, never a gratuitous garrison.
                const nearby=[...(graph.adjacency[z.id]||[])].some(id=>{
                    const e=graph.connections[id-1],other=e.from===z.id?e.to:e.from;
                    return (observed.enemy.get(other)||[]).length>0;
                });
                candidates.push({key:this.keyOfZone(z),type:'HOLD_ZONE',zoneId:z.id,x:z.x,y:z.y,
                    value:3.2+Math.min(2,degree*.4)+(nearby?1.9:0)+(friends.length?.35:0)+(z.id===home?.25:0),
                    required:Math.max(cfg.minHoldStrength,Math.min(7,2+z.area/45)+(nearby?1:0))});
            }
        }
        candidates.sort((a,b)=>b.value-a.value||a.key.localeCompare(b.key));
        const chosen=candidates.slice(0,Math.max(1,cfg.maxCandidates));
        // Keep existing goals in the candidate set so persistence is a real choice.
        for(const key of this.activeKeys)if(!chosen.some(g=>g.key===key))
        {
            const old=candidates.find(g=>g.key===key);
            if(old){if(chosen.length>=cfg.maxCandidates)chosen.pop();chosen.push(old);}
        }
        return chosen;
    }

    unitDistances(unitsToAllocate)
    {
        const maps=new Map();
        for(const u of unitsToAllocate)maps.set(u,this.ai.getDistanceMap(u,u.mapX,u.mapY,null,()=>true));
        return maps;
    }
    travelTurns(unit,g,maps)
    {
        const d=maps.get(unit)?.[g.y]?.[g.x];
        return d!=null&&d>=0?d/Math.max(1,unit.config?.features?.move||1):Infinity;
    }
    switchPenalty(unit,g)
    {
        const previous=this.assignments.get(unit);
        if(!previous||previous===g.key)return 0;
        const current=this.ai.getOrder(unit),type=AIOrder.type(current);
        return this.config.switchWeight*(type==='hold'?1.45:type==='engage'?1.7:1);
    }

    // The existing EXECUTING operation is a commitment, not a score bonus.
    // It remains in every trial portfolio until it has genuinely completed or
    // becomes invalid (dead target, topology change, etc.). PREPARING is mutable.
    committedGoals(candidates)
    {
        return candidates.filter(g=>g.type!=='HOLD_ZONE'&&this.activeKeys.includes(g.key)&&
            ['ASSEMBLING','WAIT_REINFORCEMENTS','ASSAULT'].includes(this.goals.get(g.key)?.phase));
    }

    // Pure trial allocation, including fixed members of continuing operations.
    // Interceptors are NOT in `available`; their strategic membership is kept
    // separately in this.assignments and is restored when interception ends.
    // Never change orders, assignments or lifecycle state during enumeration.
    evaluatePortfolio(goals,available,maps)
    {
        const assigned=new Map(goals.map(g=>[g.key,[]])),strengths=new Map(goals.map(g=>[g.key,0]));
        const unused=new Set(available),cfg=this.config;
        for(const u of available)
        {
            const key=this.assignments.get(u),g=goals.find(g=>g.key===key);
            if(!g)continue;
            const travel=this.travelTurns(u,g,maps);
            // Preserve an existing commitment even if the map currently has a
            // transient obstruction. The tactical layer handles actual movement.
            assigned.get(key).push({unit:u,travel:Number.isFinite(travel)?travel:0});
            strengths.set(key,strengths.get(key)+this.strength(u));unused.delete(u);
        }
        for(const g of goals)
        {
            const old=this.goals.get(g.key);
            if(!['ASSEMBLING','WAIT_REINFORCEMENTS','ASSAULT'].includes(old?.phase))continue;
            const frozen=new Set([...(old.initialGroup||[]),...(old.reinforcementMembers||[])]);
            const keep=assigned.get(g.key).filter(item=>frozen.has(item.unit.id));
            assigned.set(g.key,keep);
            strengths.set(g.key,keep.reduce((n,item)=>n+this.strength(item.unit),0));
            for(const u of available)if(!frozen.has(u.id)&&this.assignments.get(u)===g.key)unused.add(u);
        }
        while(unused.size)
        {
            let best=null;
            for(const u of unused)for(const g of goals)
            {
                const before=strengths.get(g.key),value=this.strength(u);
                if(['ASSEMBLING','WAIT_REINFORCEMENTS','ASSAULT'].includes(this.goals.get(g.key)?.phase))continue;
                if(before>=g.required||value<=0)continue;
                const travel=this.travelTurns(u,g,maps);if(!Number.isFinite(travel))continue;
                const gain=g.value*Math.min(value,g.required-before)/g.required;
                // Existing assaults are frozen; only PREPARING can recruit.
                const utility=gain-cfg.travelWeight*travel-this.switchPenalty(u,g)+
                    (this.assignments.get(u)===g.key?cfg.persistenceBonus*.5:0);
                if(!best||utility>best.utility||utility===best.utility&&g.key<best.goal.key)
                    best={unit:u,goal:g,utility,travel};
            }
            if(!best||best.utility<=0)break;
            unused.delete(best.unit);
            assigned.get(best.goal.key).push({unit:best.unit,travel:best.travel});
            strengths.set(best.goal.key,strengths.get(best.goal.key)+this.strength(best.unit));
        }
        let score=0,preparing=0;const details=[];
        for(const g of goals)
        {
            const group=assigned.get(g.key),strength=strengths.get(g.key);
            const old=this.goals.get(g.key);
            const continued=['ASSEMBLING','WAIT_REINFORCEMENTS','ASSAULT'].includes(old?.phase);
            const readiness=Math.min(1,strength/g.required),supplyRatio=strength/g.required;
            // LATCH: once the operation starts, losses NEVER return it to PREPARING.
            const status=continued||g.type==='HOLD_ZONE'||strength>=g.required?'EXECUTING':'PREPARING';
            if(!group.length&&!continued)continue;
            if(status==='PREPARING'&&g.type!=='HOLD_ZONE')preparing++;
            const travel=group.reduce((v,x)=>v+x.travel,0);
            const switches=group.reduce((v,x)=>v+this.switchPenalty(x.unit,g),0);
            score+=g.value*(cfg.readinessFloor+(1-cfg.readinessFloor)*readiness)
                -cfg.travelWeight*travel-switches;
            if(this.activeKeys.includes(g.key))score+=cfg.persistenceBonus;
            details.push({...g,assigned:group,strength,readiness:continued?1:readiness,
                supplyRatio,status,travel,switches});
        }
        if(preparing>1)return null;
        if(!details.length)return {goals:[],score:0,assignments:new Map()};
        const allocation=new Map();
        for(const g of details)for(const item of g.assigned)allocation.set(item.unit,g.key);
        return {goals:details,score,assignments:allocation};
    }

    allPortfolios(candidates,available,maps)
    {
        const locked=this.committedGoals(candidates),lockedKeys=new Set(locked.map(g=>g.key));
        // Lowering maxActiveGoals must not silently abort an existing attack.
        const max=Math.max(locked.length,Math.min(candidates.length,Math.max(1,this.config.maxActiveGoals)));
        const optional=candidates.filter(g=>!lockedKeys.has(g.key)),plans=[];
        const enumerate=(chosen,next)=>{
            const goals=locked.concat(chosen);
            if(goals.length)
            {
                const result=this.evaluatePortfolio(goals,available,maps);
                if(result)plans.push(result);
            }
            if(goals.length===max)return;
            for(let i=next;i<optional.length;i++)enumerate(chosen.concat(optional[i]),i+1);
        };
        enumerate([],0);
        if(!locked.length)plans.push({goals:[],score:0,assignments:new Map()});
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
        this.goalEvents.push({key,type:old.type,status,reason,turn:this.turn});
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
    idleMembers(state,reserved){return this.members(state.initialGroup).filter(u=>!reserved.has(u));}
    insideAssembly(unit,assembly){return assembly?.cells?.includes(unit.mapY*map.width+unit.mapX)===true;}
    clearAssignment(key)
    {
        for(const [unit,k] of [...this.assignments])if(k===key)this.assignments.delete(unit);
    }
    endOperation(state,status,reason)
    {
        if(state.finished)return;
        state.finished=true;state.status=status;state.phase=status;state.result=status;state.abortReason=reason;
        this.finishGoal(state.key,status,reason);
        if(status==='ABORTED')this.cooldowns.set(state.key,this.turn+this.config.abortCooldownTurns);
        this.clearAssignment(state.key);
        this.activeKeys=this.activeKeys.filter(key=>key!==state.key);
        for(const u of this.ai.player.units)
            if(u?.aiControl?.graphAssignment?.key===state.key)u.aiControl.graphAssignment=null;
    }
    actualEnemyStrength(state,graph)
    {
        const targetZone=state.type==='ATTACK_WIZARD'
            ?this.zoneAt(graph,players[state.targetPlayerIndex]?.wizard?.mapX,players[state.targetPlayerIndex]?.wizard?.mapY)
            :state.zoneId;
        const enemies=units.filter(e=>!e.died&&e.player!==this.ai.player&&this.ai.isUnitKnown(e)&&
            this.areaAt(graph,e.mapX,e.mapY)===targetZone&&e!==e.player?.wizard);
        return enemies.reduce((n,e)=>n+this.strength(e),0);
    }
    requiredNow(state,graph)
    {
        const enemy=this.actualEnemyStrength(state,graph);
        const expected=state.type==='ATTACK_WIZARD'
            ?Math.max(this.config.minAttackStrength,4+enemy*this.config.attackStrengthFactor)
            :Math.max(this.config.minCaptureStrength,enemy*this.config.captureStrengthFactor);
        return Math.max(state.requiredStrength||0,expected);
    }
    arrived(state,reserved)
    {
        const members=this.idleMembers(state,reserved);
        return state.assembly?members.filter(u=>this.insideAssembly(u,state.assembly)):members;
    }
    reserveCandidates(state,reserved,graph)
    {
        const busy=new Set([...this.assignments].filter(([,key])=>key!==state.key).map(([u])=>u));
        return this.ai.player.units.filter(u=>u&&!u.died&&u!==this.ai.player.wizard&&
            !reserved.has(u)&&!busy.has(u)&&!state.initialGroup.includes(u.id));
    }
    selectReinforcements(state,required,ready,reserved,graph)
    {
        if(!state.assembly)return null; // No assembly: conservative direct-attack fallback.
        const deficit=Math.max(0,required-ready),candidates=[];
        for(const u of this.reserveCandidates(state,reserved,graph))
        {
            const paths=state.assembly.cells.map(k=>this.assemblyPlanner.path(u,[k%map.width,Math.floor(k/map.width)]))
                .filter(Boolean);
            if(!paths.length)continue;
            const cost=Math.min(...paths.map(p=>p.cost));
            const eta=Math.ceil(cost/Math.max(1,u.config?.features?.move||1));
            if(eta>this.config.maxWaitReinforcementTurns)continue;
            candidates.push({unit:u,eta,strength:this.strength(u)});
        }
        candidates.sort((a,b)=>a.eta-b.eta||b.strength-a.strength);
        const chosen=[],total={strength:0,eta:0};
        for(const c of candidates)
        {
            chosen.push(c.unit);total.strength+=c.strength;total.eta=Math.max(total.eta,c.eta);
            if(total.strength>=deficit)break;
        }
        return total.strength>=deficit&&chosen.length?{members:chosen,eta:total.eta}:null;
    }
    readyCheck(state,graph,reserved,second=false)
    {
        const ready=this.arrived(state,reserved),strength=ready.reduce((n,u)=>n+this.strength(u),0);
        const required=this.requiredNow(state,graph);
        state.readyMembers=ready.map(u=>u.id);state.readyStrength=strength;
        state.enemyStrengthAtReady=this.actualEnemyStrength(state,graph);state.requiredAtReady=required;
        if(strength>=required*this.config.strengthThreshold&&ready.length)
        {
            state.initialGroup=state.readyMembers.slice(); // Freeze final fighting roster.
            state.assaultInitialStrength=strength;
            state.reinforcementMembers=[];state.assaultStartedTurn=this.turn;
            state.phase='ASSAULT';state.status='ASSAULT';return;
        }
        if(!second&&!state.reinforcementWaitUsed&&state.assembly&&
            strength>=required*this.config.smallDeficitThreshold)
        {
            const reinforcement=this.selectReinforcements(state,required*this.config.strengthThreshold,strength,reserved,graph);
            if(reinforcement)
            {
                state.reinforcementWaitUsed=true;
                state.reinforcementMembers=reinforcement.members.map(u=>u.id);
                state.waitDeadline=this.turn+Math.min(this.config.maxWaitReinforcementTurns,
                    reinforcement.eta+this.config.reinforcementEtaSlack);
                state.phase='WAIT_REINFORCEMENTS';state.status=state.phase;return;
            }
        }
        this.endOperation(state,'ABORTED',second?'second ready check: insufficient force':'ready check: insufficient force');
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
        if(state.type==='ATTACK_WIZARD')
        {
            const wizard=players[state.targetPlayerIndex]?.wizard;
            if(!wizard||wizard.died){this.endOperation(state,'COMPLETED','enemy wizard defeated');return;}
            const nextZone=this.zoneAt(graph,wizard.mapX,wizard.mapY);
            if(nextZone!==state.zoneId&&state.phase!=='ASSAULT')
            {
                // Relocation changes the approach. Keep the frozen group and
                // one-time reinforcement flag, but recompute the staging area.
                const members=this.members(state.initialGroup),goal={zoneId:nextZone,
                    x:wizard.mapX,y:wizard.mapY,type:state.type,key:state.key};
                state.zoneId=nextZone;
                const selected=this.assemblyPlanner.select(members,goal,graph,this.turn);
                if(selected.unreachable){this.endOperation(state,'ABORTED','target relocated out of reach');return;}
                state.assembly=selected.area===null?null:selected;
                state.assemblyStartTurn=this.turn;
                state.phase=state.assembly?'ASSEMBLING':'READY_CHECK';
                state.status=state.phase;
                if(!state.assembly)this.readyCheck(state,graph,reserved,state.reinforcementWaitUsed);
                return;
            }
            if(state.phase==='ASSAULT')state.zoneId=nextZone;
        }
        const remaining=this.members(state.initialGroup);
        if(!remaining.length){this.endOperation(state,'ABORTED','initial assault group eliminated');return;}
        if(state.phase==='ASSEMBLING')
        {
            const active=remaining.filter(u=>!reserved.has(u));
            if(active.length&&active.every(u=>this.insideAssembly(u,state.assembly))||
                this.turn-state.assemblyStartTurn>=this.config.maxAssemblyTurns)
                this.readyCheck(state,graph,reserved,state.reinforcementWaitUsed);
        }
        else if(state.phase==='WAIT_REINFORCEMENTS')
        {
            const reinforcements=this.members(state.reinforcementMembers);
            if(reinforcements.length&&reinforcements.every(u=>!reserved.has(u)&&this.insideAssembly(u,state.assembly))||
                this.turn>=state.waitDeadline)
            {
                // The second check includes the specific ready reinforcement wave,
                // not other newly summoned troops.
                const extras=reinforcements.filter(u=>!reserved.has(u)&&this.insideAssembly(u,state.assembly));
                const original=state.initialGroup;
                state.initialGroup=[...new Set([...original,...extras.map(u=>u.id)])];
                this.readyCheck(state,graph,reserved,true);
                if(state.phase!=='ASSAULT')state.initialGroup=original;
            }
        }
        else if(state.phase==='ASSAULT')
        {
            const active=remaining.filter(u=>!reserved.has(u));
            const strength=active.reduce((n,u)=>n+this.strength(u),0);
            if(strength<(state.assaultInitialStrength||state.requiredStrength)*this.config.abortLossThreshold&&
                this.actualEnemyStrength(state,graph)>strength)
                this.endOperation(state,'ABORTED','critical losses against stronger defenders');
        }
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
        state.targetId=g.target?.id??null;state.zoneId=g.zoneId;
        state.phase='ASSEMBLING';state.status=state.phase;
        const result=this.assemblyPlanner.select(members,g,graph,this.turn);
        if(result.unreachable){this.endOperation(state,'ABORTED','no path to objective');return;}
        state.assembly=result.area===null?null:result;
        if(!state.assembly){this.readyCheck(state,graph,reserved);return;}
        state.assemblyStartTurn=this.turn;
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
            if(AIOrder.is(current,'hold')&&cs?.assemblyKey===state.key)return;
            this.ai.setHoldOrder(unit,a.center,{areaMode:'assembly',radius:a.radius,
                state:{...options.state,areaMode:'assembly'}});
        }
        else
        {
            const order=this.ai.getOrder(unit),prev=order&&AIOrder.state(order);
            if(AIOrder.is(order,'move_to')&&prev?.assemblyKey===state.key&&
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

    commit(plan,graph,available,midTurn,reserved)
    {
        const next=new Map(),goals=[];
        // Never let an ongoing ASSEMBLING/ASSAULT re-recruit fresh summons.
        for(const g of plan.goals)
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
            if(this.isOffensive(g.type))
            {
                if(state.phase==='PREPARING')
                {
                    const strength=g.assigned.reduce((n,a)=>n+this.strength(a.unit),0);
                    if(strength>state.lastStrength+this.config.minProgress)state.lastProgressTurn=this.turn;
                    state.lastStrength=strength;
                    if(strength>=g.required)this.startOperation(state,g,graph,reserved);
                    else {state.requiredStrength=g.required;state.assignedStrength=strength;state.readiness=Math.min(1,strength/g.required);}
                }
                else this.advanceOperation(state,graph,reserved);
                if(state.finished)continue;
                const ids=state.phase==='PREPARING'?g.assigned.map(a=>a.unit.id):
                    [...new Set([...(state.initialGroup||[]),...(state.reinforcementMembers||[])])];
                for(const unit of this.members(ids))next.set(unit,g.key);
                this.applyOperationOrders(state,graph,reserved);
            }
            else
            {
                state.status='EXECUTING';state.phase='EXECUTING';state.requiredStrength=g.required;
                state.assignedStrength=g.strength;state.readiness=g.readiness;
                for(const {unit} of g.assigned)next.set(unit,g.key);
                for(const {unit} of g.assigned)if(!reserved.has(unit))this.applyOrder(unit,g,graph);
            }
            goals.push({...g,phase:state.phase,status:state.phase,assembly:state.assembly,
                readyStrength:state.readyStrength,requiredAtReady:state.requiredAtReady,
                members:(state.initialGroup||[]).slice(),reinforcementWaitUsed:state.reinforcementWaitUsed||false});
        }
        for(const [unit,key] of this.assignments)
            if(reserved.has(unit)&&!unit.died&&this.goals.has(key)&&!this.goals.get(key).finished)
                next.set(unit,key);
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
                    if(!AIOrder.is(order,'hold'))this.fallbackGuard(unit);
                }
                else this.applyOperationOrders(state,graph,reserved);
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
        const visible=this.visibleZones(graph),observed=this.observed(graph,visible);
        const candidates=this.generateCandidates(graph,visible,observed).filter(g=>{
            if((this.cooldowns.get(g.key)||0)>this.turn)return false;
            const old=this.goals.get(g.key);
            if(old&&old.status==='PREPARING'&&this.turn-old.lastProgressTurn>this.config.preparingTimeout)
            {this.cooldowns.set(g.key,this.turn+2);return false;}
            return true;
        });
        const available=ai.player.units.filter(u=>u&&!u.died&&u!==ai.player.wizard&&!reserved.has(u)&&
            (!midTurn||ai.canStillAct(u)));
        const maps=this.unitDistances(available);
        const plans=this.allPortfolios(candidates,available,maps);
        let chosen=plans[0];
        // Hysteresis compares the FULL trial portfolio, not independent goal values.
        const previous=plans.find(p=>p.goals.length===this.activeKeys.length&&
            p.goals.every(g=>this.activeKeys.includes(g.key)));
        if(previous&&previous!==chosen&&chosen.score<previous.score+this.config.replacementMargin)chosen=previous;
        // During mid-turn discovery, preserve committed goals until the next turn.
        if(midTurn&&previous)chosen=previous;
        const committed=this.commit(chosen,graph,available,midTurn,reserved);
        this.lastDecision={turn:this.turn,score:chosen.score,goals:committed,
            candidates,available:available.length,reserved:[...reserved],
            allocations:[...this.assignments].map(([u,key])=>({unit:u,key})),
            alternative:plans[0]?.score,reason:chosen===previous&&chosen!==plans[0]?'persistence':'best allocation',
            guardCount:available.filter(u=>!this.assignments.has(u)).length};
    }
}

AIStrategicPlannerRegistry.register('graph',ai=>new GraphStrategicPlanner(ai));
