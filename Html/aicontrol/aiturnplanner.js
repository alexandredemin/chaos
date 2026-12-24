//---------------------------- Deterministic short-turn tactical planner ----------------------------



class AIPlannerMatrixAdapter
{
	constructor(planner)
	{
		this.planner = planner;
		this.ai = planner.ai;
		this.unit = planner.unit;
	}

	withState(state,fn)
	{
		const u=this.unit,old={x:u.mapX,y:u.mapY,move:u.features.move,ap:u.features.abilityPoints,atk:u.features.attackPoints};
		u.mapX=state.x;u.mapY=state.y;u.features.move=state.move;u.features.abilityPoints=state.ap;u.features.attackPoints=state.attackPoints;
		try{return fn(u);}
		finally{u.mapX=old.x;u.mapY=old.y;u.features.move=old.move;u.features.abilityPoints=old.ap;u.features.attackPoints=old.atk;}
	}

	build(state)
	{
		return this.withState(state,unit => {
			const data=this.ai.getMultiSourceDistanceMap(unit,[[state.x,state.y]],{trackParents:true,tacticalMove:true,maxDist:Math.max(0,state.move),onCell:cell=>{
				if(state.visited?.has(cell.join(','))){if(cell[0]!==state.x||cell[1]!==state.y)this.planner.moveCycleRejected++;return false;}
				return true; // Physical transition checks all occupants.
			}}),dmap=data.distances;
			let places=this.ai.getAvailableCells(dmap,unit,null,true).filter(p=>p.dist>=0&&p.dist<=state.move);
			if(!places.some(p=>p.cell[0]===state.x&&p.cell[1]===state.y)) places.unshift({cell:[state.x,state.y],dist:0});
			const gDMap=this.planner.goalMap;
			this.ai.computeDistMatrix(unit,places,this.planner.goal,gDMap);
			if(this.hasAbility('web')&&state.ap>0)this.ai.computeWebMatrix(unit,places);

			for(const p of places)
			{
				if(p.webWeight==null)p.webWeight=0;
				// One-turn Dijkstra now measures physical steps, not route weights.
				p.path=this.planner.movementPath(state,p.cell,data.parents)||[];
				p.remainingMove=p.path.length&&AICellPolicy.assess(unit,...p.cell).movementTrap?0:Math.max(0,state.move-p.path.length);
				const remainingMove=p.remainingMove;
				p.attackScore=this.attackSetupWeight(p.cell,{...state,move:remainingMove});
				p.fireWeight=state.ap>0?this.fireSetupWeight(p.cell):0;
				p.gasWeight=state.ap>0?this.gasSetupWeight(p.cell):0;
				p.dangerPenalty=this.ai.threatSystem.getDangerAt(unit,p.cell[0],p.cell[1]);
				p.offense=Math.max(0,p.attackScore)+Math.max(0,p.fireWeight)+Math.max(0,p.gasWeight)+Math.max(0,p.webWeight);
				p.goalScore=p.distWeight||0;
				p.defenseScore=-p.dangerPenalty;
				for(const name of Object.keys(AI_TACTICAL_PROFILES))
				{
					const profile=this.planner.getProfileWeights(name);
					p[name+'Score']=profile.goal*p.goalScore+profile.offense*p.offense-profile.danger*p.dangerPenalty;
				}
			}
			return{dmap,gDMap,places,parents:data.parents};
		});
	}

	hasAbility(type)
	{
		return this.getAbility(type)!=null;
	}

	getAbility(type)
	{
		if(this.unit.config.abilities==null)return null;
		return Object.values(this.unit.config.abilities).find(a=>a&&a.type===type)||null;
	}

	knownEnemies()
	{
		return units.filter(u=>u.player!==this.unit.player&&!u.died&&this.ai.isUnitKnown(u));
	}

	attackSetupWeight(cell,state)
	{
		if(state.attackPoints<=0||state.move<=0||AICellPolicy.assess(this.unit,...cell).movementTrap)return 0;
		let best=0;
		for(const e of this.knownEnemies())
			if(Math.abs(e.mapX-cell[0])<=1&&Math.abs(e.mapY-cell[1])<=1)
				best=Math.max(best,this.planner.focusScore(e,AICombatValue.expectedDamageValue(e,this.unit.features.strength||1)));
		return best;
	}

	fireSetupWeight(cell)
	{
		const a=this.getAbility('fire');if(a==null)return 0;
		let best=0;
		for(const e of this.knownEnemies())
		{
			const dx=e.mapX-cell[0],dy=e.mapY-cell[1];
			if(dx*dx+dy*dy>a.config.range*a.config.range)continue;
			if(!checkLineOfSight(cell[0],cell[1],e.mapX,e.mapY,null,null,u=>u===this.unit?true:false))continue;
			best=Math.max(best,this.planner.focusScore(e,AICombatValue.expectedDamageValue(e,a.config.damage)));
		}
		return best;
	}

	gasSetupWeight(cell)
	{
		const a=this.getAbility('gas');if(a==null)return 0;
		let score=0;
		for(const t of units)
		{
			if(t===this.unit||t.died||t.features.gasImmunity)continue;
			if(t.player!==this.unit.player&&!this.ai.isUnitKnown(t))continue;
			const dx=t.mapX-cell[0],dy=t.mapY-cell[1];
			if(dx*dx+dy*dy>a.config.range*a.config.range)continue;
			const v=AICombatValue.expectedDamageValue(t,a.config.damage);
			score+=t.player===this.unit.player?-v:v;
		}
		return score;
	}

	placeAt(matrices,x,y)
	{
		return matrices.places.find(p=>p.cell[0]===x&&p.cell[1]===y)||null;
	}
}

// Action utility is independent of movement progress and danger. WEB remains a useful action.
class AIActionSafety
{
	static admissible(a)
	{
		return ['move','escape','traffic_request'].includes(a.type)||Number.isFinite(a.score)&&(a.type==='jump'&&!a.terminal?a.score>=0:a.score>AI_MATRIX_EPS);
	}

	static jumpAllowed(ai,unit,to)
	{
		if(!to||!Number.isInteger(to[0])||!Number.isInteger(to[1]))return false;
		const [x,y]=to,ability=new AIPlannerMatrixAdapter({ai,unit}).getAbility('jump');
		if(!ability||x<0||y<0||x>=map.width||y>=map.height||unit.features.abilityPoints<=0||
			(x-unit.mapX)**2+(y-unit.mapY)**2>ability.config.range**2||AICellPolicy.assess(unit,x,y).blocked||
			!checkLineOfSight(unit.mapX,unit.mapY,x,y,null,null,u=>u===unit))return false;
		const wall=wallsLayer.getTileAt(x,y);if(wall?.properties?.collides===true)return false;
		const target=getUnitAtMap(x,y);
		return target?target.player!==unit.player&&ai.isUnitKnown(target)&&AICombatValue.expectedDamageValue(target,ability.config.damage)>AICombatValue.unitValue(unit)+AI_MATRIX_EPS:
			!ai.moveHistory(unit).has(to.join(','));
	}
}

class AITurnActionProvider
{
	constructor(planner){this.planner=planner;}
	getActions(){return[];}
	getMoveCandidates(){return[];}
}

class AIMoveActionProvider extends AITurnActionProvider
{
	getActions(state,ctx)
	{
		if(state.lastAction==='move'||state.move<=0)return[];
		return ctx.moveCandidates
			.map(c=>({type:'move',to:[c.x,c.y],path:c.path,cost:c.path.length,weightedCost:c.dist,remainingMove:c.remainingMove,sources:c.sources,label:'MOVE('+c.x+','+c.y+')'}))
			.filter(a=>a.cost>0&&a.cost<=state.move);
	}
}

// A trapped unit may try to break Web/Glue. The engine consumes MOVE
// but never displaces it, regardless of the random escape result.
class AIEscapeActionProvider extends AITurnActionProvider
{
	getActions(state,ctx)
	{
		const unit=this.planner.unit,mark='escape@'+state.x+':'+state.y;
		if(state.used.has(mark)||!AICellPolicy.assess(unit,state.x,state.y).movementTrap)return[];
		const action={type:'escape',cost:state.move,mark,label:'ESCAPE'};
		// Use a real legal step/attack attempt, so no extra player action is invented.
		if(state.move>0)
		{
			for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)
			{
				if(!dx&&!dy)continue;
				const x=state.x+dx,y=state.y+dy;
				if(AICellPolicy.assess(unit,x,y).blocked)continue;
				const occupant=getUnitAtMap(x,y);
				if(!occupant||occupant===unit||occupant.died)return[{...action,via:'move',to:[x,y]}];
			}
			const target=ctx.knownEnemies.find(e=>state.attackPoints>0&&Math.max(Math.abs(e.mapX-state.x),Math.abs(e.mapY-state.y))===1);
			if(target)return[{...action,via:'attack',target,to:[target.mapX,target.mapY]}];
		}
		// Jumping out also attempts to break the trap and spends AP on failure.
		// It is not a displacement or a combat action in that case.
		const landing=new AIJumpActionProvider(this.planner).landingCells(state,ctx,true).find(c=>!c.occupant);
		return landing?[{...action,via:'jump',to:[landing.x,landing.y],costAP:1}]:[];
	}
}

// Traffic is a fallback AFTER tactical planning chooses HOLD, not a beam candidate.
// It does not consume movement or add synthetic utility.
class AITrafficRequestActionProvider extends AITurnActionProvider
{
	getActions(state)
	{
		const planner=this.planner,unit=planner.unit;
		if(state.actions.length||state.move<=0||AICellPolicy.assess(unit,state.x,state.y).movementTrap)return[];
		if(state.x!==unit.mapX||state.y!==unit.mapY)return[];
		if(planner.rootGoalDistance<0)return[];
		const options=[];
		for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)
		{
			if(dx===0&&dy===0)continue;
			const x=state.x+dx,y=state.y+dy;
			if(state.visited?.has(x+','+y))continue;
			if(x<0||y<0||x>=map.width||y>=map.height)continue;
			if(wallsLayer.getTileAt(x,y)?.properties?.collides===true)continue;
			const policy=AICellPolicy.assess(unit,x,y);
			if(policy.blocked)continue;
			const blocker=getUnitAtMap(x,y);
			if(!blocker||blocker===unit||blocker.died||blocker.player!==unit.player)continue;
			if(!planner.ai.traffic.canRequestYield(blocker,planner.ai.getTrafficPriority(unit)))continue;
			const progress=planner.goalProgressAt(x,y);
			if(progress<=AI_MATRIX_EPS)continue;
			options.push({type:'traffic_request',to:[x,y],blocker,progress,movementTrap:policy.movementTrap,label:'TRAFFIC_REQUEST('+x+','+y+')'});
		}
		return options.sort((a,b)=>Number(a.movementTrap)-Number(b.movementTrap)||b.progress-a.progress).slice(0,1);
	}
}

class AIAttackActionProvider extends AITurnActionProvider
{
	getActions(state,ctx)
	{
		if(state.attackPoints<=0||state.move<=0||AICellPolicy.assess(this.planner.unit,state.x,state.y).movementTrap)return[];
		const out=[],u=this.planner.unit;
		for(const e of ctx.knownEnemies)
		{
			if(Math.abs(e.mapX-state.x)>1||Math.abs(e.mapY-state.y)>1)continue;
			out.push({type:'attack',target:e,score:this.planner.focusScore(e,AICombatValue.expectedDamageValue(e,u.features.strength||1)),costMove:u.features.attackCost??u.config.features.attackCost??u.features.move,costAttack:1,label:'ATTACK('+e.config.name+')'});
		}
		return out.sort((a,b)=>b.score-a.score);
	}
}

class AIFireActionProvider extends AITurnActionProvider
{
	getActions(state,ctx)
	{
		const a=ctx.adapter.getAbility('fire');if(a==null||state.ap<=0)return[];
		const out=[];
		for(const e of ctx.knownEnemies)
		{
			const dx=e.mapX-state.x,dy=e.mapY-state.y;
			if(dx*dx+dy*dy>a.config.range*a.config.range)continue;
			if(!checkLineOfSight(state.x,state.y,e.mapX,e.mapY,null,null,u=>u===this.planner.unit?true:false))continue;
			out.push({type:'fire',target:e,score:this.planner.focusScore(e,AICombatValue.expectedDamageValue(e,a.config.damage)),costAP:1,label:'FIRE('+e.config.name+')'});
		}
		return out.sort((a,b)=>b.score-a.score).slice(0,4);
	}

	getMoveCandidates(state,ctx)
	{
		if(state.ap<=0||state.move<=0||ctx.adapter.getAbility('fire')==null)return[];
		const firing=ctx.matrices.places.filter(p=>p.dist>0&&p.dist<=state.move&&p.fireWeight>AI_MATRIX_EPS);
		if(!firing.length)return[];
		const picks=[],add=p=>{if(p&&!picks.includes(p))picks.push(p);};
		add(firing.slice().sort((a,b)=>b.fireWeight-a.fireWeight||b.balancedScore-a.balancedScore||a.dist-b.dist)[0]);
		add(firing.slice().sort((a,b)=>a.dist-b.dist||b.goalScore-a.goalScore||b.fireWeight-a.fireWeight||a.dangerPenalty-b.dangerPenalty)[0]);
		add(firing.slice().sort((a,b)=>a.dangerPenalty-b.dangerPenalty||b.fireWeight-a.fireWeight||a.dist-b.dist)[0]);
		return picks.map(p=>({x:p.cell[0],y:p.cell[1],score:p.fireWeight,source:'FIRE'}));
	}
}

class AIGasActionProvider extends AITurnActionProvider
{
	getActions(state,ctx)
	{
		if(ctx.adapter.getAbility('gas')==null||state.ap<=0)return[];
		const score=ctx.adapter.gasSetupWeight([state.x,state.y]);
		return score>AI_MATRIX_EPS?[{type:'gas',score,costAP:1,label:'GAS'}]:[];
	}

	getMoveCandidates(state,ctx)
	{
		if(ctx.adapter.getAbility('gas')==null||state.ap<=0||state.move<=0)return[];
		const scored=[];
		for(const p of ctx.matrices.places)if(p.dist>0&&p.dist<=state.move&&p.gasWeight>AI_MATRIX_EPS)scored.push({x:p.cell[0],y:p.cell[1],score:p.gasWeight,source:'GAS'});
		return scored.sort((a,b)=>b.score-a.score).slice(0,2);
	}
}

class AIWebActionProvider extends AITurnActionProvider
{
	getActions(state,ctx)
	{
		if(ctx.adapter.getAbility('web')==null||state.ap<=0||state.used.has('web@'+state.x+':'+state.y))return[];
		const p=ctx.adapter.placeAt(ctx.matrices,state.x,state.y),score=p?p.webWeight||0:0;
		return score>0?[{type:'web',score,costAP:1,mark:'web@'+state.x+':'+state.y,label:'WEB'}]:[];
	}

	getMoveCandidates(state,ctx)
	{
		if(ctx.adapter.getAbility('web')==null||state.ap<=0)return[];
		const best=ctx.matrices.places.filter(p=>p.webWeight>0).sort((a,b)=>b.webWeight-a.webWeight)[0];
		return best?[{x:best.cell[0],y:best.cell[1],score:best.webWeight,source:'WEB'}]:[];
	}
}

class AIJumpActionProvider extends AITurnActionProvider
{
	landingCells(state,ctx,escapeAttempt=false)
	{
		const a=ctx.adapter.getAbility('jump');if(a==null||state.ap<=0||(!escapeAttempt&&AICellPolicy.assess(this.planner.unit,state.x,state.y).movementTrap))return[];
		const r=a.config.range,r2=r*r,out=[];
		const minX=Math.max(0,state.x-r),maxX=Math.min(map.width-1,state.x+r),minY=Math.max(0,state.y-r),maxY=Math.min(map.height-1,state.y+r);
		for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++)
		{
			const dx=x-state.x,dy=y-state.y;if((dx===0&&dy===0)||dx*dx+dy*dy>r2)continue;
			const wall=wallsLayer.getTileAt(x,y);if(wall!=null&&wall.properties['collides']===true)continue;
			if(AICellPolicy.assess(this.planner.unit,x,y).blocked)continue;
			if(!checkLineOfSight(state.x,state.y,x,y,null,null,u=>u===this.planner.unit?true:false))continue;
			let occupant=getUnitAtMap(x,y);if(occupant===this.planner.unit)occupant=null;if(occupant&&occupant.player===this.planner.unit.player)continue;
			if(!occupant&&state.visited?.has(x+','+y))continue;
			out.push({x,y,occupant});
		}
		return out;
	}

	metrics(state,ctx,cell)
	{
		const a=ctx.adapter.getAbility('jump');if(a==null)return null;
		const terminal=!!(cell.occupant&&cell.occupant.player!==this.planner.unit.player),post={...state,x:cell.x,y:cell.y,ap:Math.max(0,state.ap-1)};
		if(AICellPolicy.assess(this.planner.unit,cell.x,cell.y).movementTrap)post.move=0;
		const actionUtility=terminal?AICombatValue.expectedDamageValue(cell.occupant,a.config.damage)-AICombatValue.unitValue(this.planner.unit):0;
		const attack=terminal?AICombatValue.expectedDamageValue(cell.occupant,a.config.damage):ctx.adapter.attackSetupWeight([cell.x,cell.y],post);
		const fire=!terminal&&post.ap>0?ctx.adapter.fireSetupWeight([cell.x,cell.y]):0;
		const gas=!terminal&&post.ap>0?ctx.adapter.gasSetupWeight([cell.x,cell.y]):0;
		const goal=this.planner.goalProgressAt(cell.x,cell.y),danger=this.planner.positionDangerAt(cell.x,cell.y),offense=Math.max(0,attack)+Math.max(0,fire)+Math.max(0,gas);
		const m={...cell,terminal,actionUtility,goal,attackScoreOnly:attack,fireWeight:fire,gasWeight:gas,offense,dangerPenalty:danger};
		m.goalScore=goal;m.defenseScore=-danger;
		for(const name of Object.keys(AI_TACTICAL_PROFILES))
		{
			const p=this.planner.getProfileWeights(name);
			m[name+'Score']=p.goal*goal+p.offense*offense-p.danger*danger;
		}
		m.endUtility=terminal?this.planner.terminalPositionScore():this.planner.positionScoreAt(cell.x,cell.y,ctx.profile);
		m.totalUtility=this.planner.actionAndPositionScore(actionUtility,m.endUtility,ctx.profile);
		return m;
	}

	informativeBest(metrics,key)
	{
		if(!metrics.length)return null;let min=Infinity,max=-Infinity;
		for(const m of metrics){const v=m[key];if(!Number.isFinite(v))continue;min=Math.min(min,v);max=Math.max(max,v);}
		if(!Number.isFinite(min)||max-min<=AI_MATRIX_EPS)return null;
		return metrics.slice().sort((a,b)=>(b[key]??-Infinity)-(a[key]??-Infinity)||b.totalUtility-a.totalUtility)[0]||null;
	}

	jumpCandidates(state,ctx)
	{
		const metrics=this.landingCells(state,ctx).map(c=>this.metrics(state,ctx,c)).filter(m=>m&&(!m.terminal||m.actionUtility>AI_MATRIX_EPS)),raw=[];
		const add=(m,source)=>{if(m)raw.push({...m,source});};
		for(const [key,label] of [['goalScore','GOAL'],['attackScoreOnly','ATTACK'],['defenseScore','DEFENSE'],['balancedScore','BALANCED'],['aggressiveScore','AGGRESSIVE'],['cautiousScore','CAUTIOUS'],['criticalScore','CRITICAL'],['fireWeight','FIRE'],['gasWeight','GAS']])add(this.informativeBest(metrics,key),label);
		const by=new Map();
		for(const c of raw){const k=c.x+':'+c.y;if(!by.has(k))by.set(k,{...c,sources:[]});const v=by.get(k);if(!v.sources.includes(c.source))v.sources.push(c.source);}
		const arr=[...by.values()];arr.sort((a,b)=>(b[ctx.profile+'Score']??-Infinity)-(a[ctx.profile+'Score']??-Infinity)||b.totalUtility-a.totalUtility);
		return arr.slice(0,this.planner.maxJumpCandidates);
	}

	getActions(state,ctx)
	{
		return this.jumpCandidates(state,ctx).map(c=>({type:'jump',to:[c.x,c.y],target:c.occupant||null,score:c.actionUtility,costAP:1,terminal:c.terminal,sources:c.sources,label:'JUMP('+c.x+','+c.y+')'}));
	}

	getMoveCandidates(state,ctx)
	{
		if(ctx.adapter.getAbility('jump')==null||state.ap<=0||state.move<=0)return[];
		const result=[];
		for(const p of ctx.matrices.places)
		{
			if(p.dist<=0||p.dist>state.move)continue;
			const test={...state,x:p.cell[0],y:p.cell[1],move:p.remainingMove};
			const candidates=this.jumpCandidates(test,{...ctx,profile:ctx.profile});
			const best=candidates.slice().sort((a,b)=>b.totalUtility-a.totalUtility)[0];
			if(best)result.push({x:p.cell[0],y:p.cell[1],score:best.totalUtility,source:'JUMP'});
		}
		if(!result.length)return[];
		const min=Math.min(...result.map(x=>x.score)),max=Math.max(...result.map(x=>x.score));if(max-min<=AI_MATRIX_EPS)return[];
		return result.sort((a,b)=>b.score-a.score).slice(0,2);
	}
}

class AITurnPlanner
{
	constructor(ai,unit,goal,opts={})
	{
		this.ai=ai;this.unit=unit;this.goal=goal;
		this.ai.threatSystem.syncDynamicBlockers();
		this.maxDepth=opts.maxDepth??5;
		this.beamWidth=opts.beamWidth??16;
		this.maxMoveCandidates=opts.maxMoveCandidates??10;
		this.maxJumpCandidates=opts.maxJumpCandidates??10;
		this.profile=opts.profile||'balanced';
		this.order=opts.order??(unit.aiControl?unit.aiControl.order:null);
		this.orderType=AIOrder.type(this.order);
		this.holdArea=this.orderType==='hold'?this.ai.holdCoordinator.getArea(this.order):null;
		this.focusTarget=this.orderType==='hold'?AIOrder.state(this.order).focusTarget:null;
		// A settled defender must not choose a trap as an idle reposition.
		// Transit toward a different slot and attack/intercept remain legal.
		this.stationaryDefense=['guard','hold'].includes(this.orderType)&&!this.focusTarget&&
			goal[0]===unit.mapX&&goal[1]===unit.mapY;
		const assignment=this.orderType==='guard'?AIOrder.state(this.order)?.assignment:null;
		this.guardPressure=assignment&&assignment.components?Math.max(0,Math.min(1,assignment.components.pressure||0)):0;
		this.adapter=new AIPlannerMatrixAdapter(this);
		this.specialAction=this.unit.aiControl?.tacticalSpecialAction||null;
		this.traceTactics=opts.traceTactics===true;
		this.providers=[new AIMoveActionProvider(this),new AIEscapeActionProvider(this),new AIAttackActionProvider(this),new AIFireActionProvider(this),new AIGasActionProvider(this),new AIWebActionProvider(this),new AIJumpActionProvider(this)];
		this.trafficFallback=new AITrafficRequestActionProvider(this);
		this.matrixCache=new Map();this._terminalPositionScore=null;this.moveCycleRejected=0;
		// Goal progress is a GEOMETRIC heuristic, not a real movement order.
		// A moving formation or enemies guarding a narrow corridor must not make
		// an otherwise accessible ENGAGE goal appear permanently unreachable.
		// Actual MOVE candidates retain live occupancy / traffic restrictions.
		this.goalMap=this.ai.getMultiSourceDistanceMap(unit,[goal],{
			reverse:true,onUnit:()=>true
		}).distances;
		this.rootGoalDistance=this.goalMap&&this.goalMap[unit.mapY]&&this.goalMap[unit.mapY][unit.mapX]!=null?this.goalMap[unit.mapY][unit.mapX]:-1;
	}

	rootState(){const u=this.unit;return{x:u.mapX,y:u.mapY,move:u.features.move,ap:u.features.abilityPoints,attackPoints:u.features.attackPoints,actionScore:0,actions:[],lastAction:null,used:new Set(),visited:new Set(this.ai.moveHistory?this.ai.moveHistory(u):[u.mapX+','+u.mapY]),terminal:false};}
	cacheKey(s){return s.x+','+s.y+'|'+s.move+'|'+s.ap+'|'+s.attackPoints+'|'+[...(s.visited||[])].sort().join(';');}
	matricesFor(s){const k=this.cacheKey(s);if(!this.matrixCache.has(k))this.matrixCache.set(k,this.adapter.build(s));return this.matrixCache.get(k);}
	knownEnemies(){return this.adapter.knownEnemies();}
	focusScore(target,score){return this.focusTarget===target?score*1.1:score;}
	positionDangerAt(x,y){return this.ai.threatSystem.getDangerAt(this.unit,x,y);}
	goalProgressAt(x,y)
	{
		const gd=this.goalMap[y]?this.goalMap[y][x]:-1;
		// Do not turn an inaccessible/stale goal into a -1000 hard freeze.
		// Such a case is diagnostic information, not a valid tactical utility.
		if(this.rootGoalDistance<0)return 0;
		if(gd<0)return -Math.min(10,this.rootGoalDistance);
		return this.rootGoalDistance-gd;
	}
	getProfileWeights(profile=this.profile)
	{
		const base=AI_TACTICAL_PROFILES[profile]||AI_TACTICAL_PROFILES.balanced;
		if(this.orderType!=='guard'||this.guardPressure<=0)return base;
		const q=this.guardPressure;
		return{
			goal:base.goal+(Math.max(base.goal,1.5)-base.goal)*q,
			offense:base.offense,
			danger:base.danger+(Math.min(base.danger,.1)-base.danger)*q
		};
	}
	positionScoreAt(x,y,profile=this.profile){const p=this.getProfileWeights(profile);return p.goal*this.goalProgressAt(x,y)-p.danger*this.positionDangerAt(x,y);}
	actionAndPositionScore(actionUtility,endUtility,profile=this.profile){const p=this.getProfileWeights(profile);return p.offense*actionUtility+endUtility;}
	terminalPositionScore(){if(this._terminalPositionScore!=null)return this._terminalPositionScore;const root=this.rootState(),m=this.matricesFor(root);let worst=Infinity;for(const p of m.places)if(p.dist>=0&&p.dist<=root.move)worst=Math.min(worst,this.positionScoreAt(p.cell[0],p.cell[1]));this._terminalPositionScore=Number.isFinite(worst)?worst:0;return this._terminalPositionScore;}
	endPositionScore(s){return s.actions?.[0]?.type==='traffic_request'?this.positionScoreAt(s.x,s.y):s.terminal?this.terminalPositionScore():this.positionScoreAt(s.x,s.y);}
	finalScore(s){return this.actionAndPositionScore(s.actionScore,this.endPositionScore(s));}

	buildContext(state)
	{
		const ctx={adapter:this.adapter,matrices:this.matricesFor(state),knownEnemies:this.knownEnemies(),profile:this.profile,moveCandidates:[]};
		ctx.moveCandidates=this.generateMoveCandidates(state,ctx);return ctx;
	}

	informativeBest(places,key,state,allowFlatPositive=false)
	{
		const eligible=places.filter(p=>p.dist>0&&p.dist<=state.move&&Number.isFinite(p[key]));if(!eligible.length)return null;
		let min=Infinity,max=-Infinity;for(const p of eligible){min=Math.min(min,p[key]);max=Math.max(max,p[key]);}
		// One legal cell is informative even though min === max.
		if(eligible.length>1&&max-min<=AI_MATRIX_EPS&&!(allowFlatPositive&&max>AI_MATRIX_EPS))return null;
		return eligible.slice().sort((a,b)=>b[key]-a[key]||a.dist-b.dist)[0]||null;
	}

	generateMoveCandidates(state,ctx)
	{
		if(state.move<=0)return[];
		const raw=[],add=(p,score,source)=>{if(p&&p.dist>0&&p.dist<=state.move)raw.push({x:p.cell[0],y:p.cell[1],dist:p.dist,score,source});};
		const best=this.informativeBest(ctx.matrices.places,'goalScore',state,true);if(best)add(best,best.goalScore,'GOAL');
		for(const [key,label] of [['attackScore','ATTACK'],['defenseScore','DEFENSE'],['balancedScore','BALANCED'],['aggressiveScore','AGGRESSIVE'],['cautiousScore','CAUTIOUS'],['criticalScore','CRITICAL']])
		{const bestProfile=this.informativeBest(ctx.matrices.places,key,state);if(bestProfile)add(bestProfile,bestProfile[key],label);}
		for(const provider of this.providers)for(const c of provider.getMoveCandidates(state,ctx)||[]){const p=this.adapter.placeAt(ctx.matrices,c.x,c.y);if(p)add(p,c.score,c.source);}
		const by=new Map();for(const c of raw){const k=c.x+':'+c.y;if(!by.has(k))by.set(k,{x:c.x,y:c.y,dist:c.dist,sources:[]});const v=by.get(k);if(!v.sources.includes(c.source))v.sources.push(c.source);}
		for(const c of by.values()){const p=this.adapter.placeAt(ctx.matrices,c.x,c.y);c.path=p.path;c.remainingMove=p.remainingMove;}
		const arr=[...by.values()];arr.sort((a,b)=>{const pa=this.adapter.placeAt(ctx.matrices,a.x,a.y),pb=this.adapter.placeAt(ctx.matrices,b.x,b.y);return(pb?.[this.profile+'Score']??-Infinity)-(pa?.[this.profile+'Score']??-Infinity)||a.dist-b.dist;});
		return arr.slice(0,this.maxMoveCandidates);
	}

	stateKey(s){return s.x+','+s.y+'|'+[...s.used].sort().join(';')+'|'+(s.terminal?1:0)+'|'+[...(s.visited||[])].sort().join(';');}
	pruneDominated(states)
	{
		const groups=new Map(),kept=[];for(const s of states){const k=this.stateKey(s);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(s);}
		for(const arr of groups.values())for(let i=0;i<arr.length;i++)
		{
			let dominated=false;for(let j=0;j<arr.length&&!dominated;j++){if(i===j)continue;const a=arr[j],b=arr[i];if(a.move>=b.move&&a.ap>=b.ap&&a.attackPoints>=b.attackPoints&&a.actionScore>=b.actionScore&&(a.move>b.move||a.ap>b.ap||a.attackPoints>b.attackPoints||a.actionScore>b.actionScore))dominated=true;}
			if(!dominated)kept.push(arr[i]);
		}
		return kept;
	}

	expand(state)
	{
		if(state.terminal)return[];
		const ctx=this.buildContext(state),actions=[];
        const assembly=this.orderType==='hold'&&AIOrder.state(this.order)?.areaMode==='assembly';
        for(const provider of this.providers)for(const a of provider.getActions(state,ctx)||[])
        {
            // ASSEMBLING HOLD is a bounded staging area. In-place ranged
            // attacks are allowed, but MOVE and JUMP cannot leave the area.
            if(assembly&&(a.type==='move'||a.type==='jump')&&a.to&&
                !this.holdArea?.contains(a.to[0],a.to[1]))continue;
			if(this.stationaryDefense&&a.to&&(a.type==='move'||a.type==='jump'&&!a.target)&&
				AICellPolicy.assess(this.unit,...a.to).movementTrap)continue;
            actions.push(a);
        }
		const out=[];
		for(const a of actions)
		{
			if(!AIActionSafety.admissible(a))continue;
			const n={...state,used:new Set(state.used),visited:new Set(state.visited||[state.x+','+state.y]),actions:state.actions.concat([a]),lastAction:a.type};
			if(a.type==='move')
			{
				// Check every intermediate cell of the simulated macro, not only its endpoint.
				const path=a.path?.map(c=>c.join(','));
				if(!path?.length||path.some(k=>n.visited.has(k))){this.moveCycleRejected++;continue;}
				for(const k of path)n.visited.add(k);
				n.x=a.to[0];n.y=a.to[1];n.move=a.remainingMove;
			}
			else if(a.type==='escape'){n.move=0;n.ap-=a.costAP||0;n.used.add(a.mark);}
			else if(a.type==='attack'){if(n.move<=0||n.attackPoints<=0)continue;n.move=Math.max(0,n.move-a.costMove);n.attackPoints=Math.max(0,n.attackPoints-a.costAttack);n.actionScore+=a.score||0;}
			else if(a.type==='traffic_request')n.terminal=true;
			else{if((a.costAP||0)>n.ap)continue;n.ap-=a.costAP||0;n.actionScore+=a.score||0;if(a.to){n.x=a.to[0];n.y=a.to[1];if(a.type==='jump'&&AICellPolicy.assess(this.unit,n.x,n.y).movementTrap)n.move=0;}if(a.mark)n.used.add(a.mark);if(a.terminal)n.terminal=true;}
			// Combat actions reset history; a traffic request is not a combat action.
			if(a.type==='jump'&&!a.terminal)
			{
				const key=n.x+','+n.y;if(n.visited.has(key)){this.moveCycleRejected++;continue;}n.visited.add(key);
			}
			else if(['attack','fire','gas','web','jump'].includes(a.type))n.visited=new Set([n.x+','+n.y]);
			if(this.traceObserver&&state.actions.length===0)this.traceObserver.expect(a,n);
			out.push(n);
		}
		return out;
	}

	movementPath(state,to,parents)
	{
		if(!parents)return null;
		const W=map.width,start=state.y*W+state.x,path=[];let k=to[1]*W+to[0];
		while(k!==start)
		{
			if(k<0||path.length>=parents.length)return null;
			path.push([k%W,(k/W)|0]);k=parents[k];
		}
		return path.reverse();
	}

	isCommittedOrder()
	{
		return this.orderType==='engage'||this.orderType==='guard'||this.orderType==='move_to'||
			(this.orderType==='hold'&&(AICellPolicy.assess(this.unit,this.unit.mapX,this.unit.mapY).movementTrap||
				this.focusTarget!=null&&!this.focusTarget.died&&this.holdArea?.contains(this.focusTarget.mapX,this.focusTarget.mapY)));
	}

	isGuardAdmissibleState(state)
	{
		if(this.specialAction||this.orderType!=='guard'||state==null||!state.actions||state.actions.length===0)return true;
		if(state.actionScore>AI_MATRIX_EPS)return true;
		// Pure GUARD movement must make real path progress toward the assigned slot.
		// Before a real special action, sideways/retreat requires useful combat.
		return this.goalProgressAt(state.x,state.y)>AI_MATRIX_EPS;
	}

	isProgressState(state)
	{
		if(state==null||!state.actions||state.actions.length===0)return false;
		// Last-resort request must be executable even if its endpoint does not
		// itself make progress: it asks an ally to free the next cell.
		if(!state.actions.every(a=>AIActionSafety.admissible(a)))return false;
		if(state.actions[0].type==='traffic_request'||state.actions[0].type==='escape')return true;
		if(state.actionScore>AI_MATRIX_EPS)return true;
		return this.goalProgressAt(state.x,state.y)>AI_MATRIX_EPS;
	}

	plan()
	{
		this.matrixCache.clear();this._terminalPositionScore=null;this.moveCycleRejected=0;
		const root=this.rootState();let best=root,bestProgress=null,bestGuard=root,beam=[root];
		this.traceObserver=this.traceTactics&&typeof AITraceRecorder!=='undefined'?AITraceRecorder.observeTactical(this,root):null;
		const consider=s=>
		{
			const score=this.finalScore(s),admissible=this.isGuardAdmissibleState(s);
			if(score>this.finalScore(best))best=s;
			if(this.isProgressState(s)&&(bestProgress==null||score>this.finalScore(bestProgress)))bestProgress=s;
			if(admissible&&score>this.finalScore(bestGuard))bestGuard=s;
			this.traceObserver?.consider(s,score,admissible);
		};

		for(let depth=0;depth<this.maxDepth;depth++)
		{
			let children=[];
			for(const s of beam){consider(s);children=children.concat(this.expand(s));}
			if(!children.length)break;
			for(const s of children)consider(s);
			const unique=this.pruneDominated(children);unique.sort((a,b)=>this.finalScore(b)-this.finalScore(a)||b.actionScore-a.actionScore);
			beam=this.beamWidth>0?unique.slice(0,this.beamWidth):unique;
		}
		for(const s of beam)consider(s);

		if(this.orderType==='guard')best=bestGuard;

		// ROOT means "hold position". A committed order must not deadlock forever merely
		// because every advancing option is risky. Once a special action has actually
		// been performed, ROOT competes normally regardless of the order.
		const forcedAllowed=!this.specialAction&&this.isCommittedOrder();
		const forcedApplied=best.actions.length===0&&forcedAllowed&&bestProgress!=null;
		if(forcedApplied)best=bestProgress;
		// Voluntary traffic fallback must not override an honest post-action STOP.
		// Incoming mandatory yield is handled by the traffic controller separately.
		if(best.actions.length===0&&!this.specialAction)
		{
			const request=this.trafficFallback.getActions(root)[0];
			if(request)best={...root,actions:[request],lastAction:request.type,terminal:true};
		}
		const diagnostics=this.traceObserver?.finish(best,bestProgress,{allowed:forcedAllowed,applied:forcedApplied,
			reason:this.specialAction?'special action already performed':!this.isCommittedOrder()?'uncommitted order':forcedApplied?'committed order; ROOT had better or equal score':'not needed or no progress'});
		this.traceObserver=null;
		return{best,score:this.finalScore(best),actions:best.actions,moveCycleRejected:this.moveCycleRejected,diagnostics};
	}
}
