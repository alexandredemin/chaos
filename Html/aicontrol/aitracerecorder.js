// Opt-in, bounded diagnostic history. Never keep live Phaser objects or re-run a planner.
const AITraceRecorder={
	limitBytes:32*1024*1024,checkpointEvery:5,scene:null,flags:{strategy:false,tactics:false,events:false},
	records:[],bytes:0,sequence:0,startedAt:null,stopReason:null,unsubscribe:null,previousGame:false,recordedChannels:[],recordedLimitBytes:null,pendingTactical:new Map(),
	enabled(kind){return this.scene!==null&&this.flags[kind]===true;},
	active(){return this.flags.strategy||this.flags.tactics||this.flags.events;},
	attach(scene)
	{
		this.detach();this.scene=scene;
		if(this.records.length){this.previousGame=true;this.stopReason??='previous game: export or clear history';}
		else this.reset();
	},
	detach(){this.stop('scene closed');this.scene=null;},
	reset()
	{
		this.stop();this.records=[];this.bytes=0;this.sequence=0;this.startedAt=null;this.stopReason=null;this.previousGame=false;this.recordedChannels=[];this.recordedLimitBytes=null;
	},
	stop(reason=null)
	{
		this.unsubscribe?.();this.unsubscribe=null;this.pendingTactical.clear();
		for(const kind of Object.keys(this.flags))this.flags[kind]=false;
		if(reason&&this.startedAt&&!this.stopReason)this.stopReason=reason;
	},
	set(kind,value)
	{
		if(!this.scene||!Object.hasOwn(this.flags,kind)||this.flags[kind]===!!value)return;
		if(value&&typeof DeveloperTools!=='undefined'&&!DeveloperTools.enabled)return;
		if(value&&(this.previousGame||this.stopReason==='size limit reached'))return;
		const wasActive=this.active();this.flags[kind]=!!value;
		if(value&&!this.recordedChannels.includes(kind))this.recordedChannels.push(kind);
		if(value)this.recordedLimitBytes=this.limitBytes;
		if(!wasActive&&value)
		{
			this.startedAt=this.startedAt||new Date().toISOString();this.stopReason=null;
			this.snapshot('recording started/resumed');
			if(!this.active())return;
			this.unsubscribe=ScenarioEvents.on('*',e=>this.onEvent(e));
		}
		if(wasActive||this.active())this.append('settings',()=>({flags:{...this.flags}}));
		if(kind==='tactics'&&!value)this.pendingTactical.clear();
		if(!this.active())this.stop('paused');
	},
	// Producers run only when the corresponding channel is enabled. Fail closed, not into gameplay.
	record(kind,type,producer){if(this.enabled(kind))return this.append(type,producer);return null;},
	append(type,producer)
	{
		try
		{
			const entry={seq:this.sequence+1,type,time:Date.now(),round:ScenarioEvents.roundIndex,
				activePlayer:ScenarioEvents.activeTurnPlayerInd,data:producer()};
			const json=JSON.stringify(entry),size=new TextEncoder().encode(json).length+2;
			if(this.bytes+size>this.limitBytes){this.stop('size limit reached');console.warn('AI trace size limit reached; export or clear history');return null;}
			this.records.push(json);this.bytes+=size;return ++this.sequence;
		}
		catch(error){console.warn('AI trace stopped:',error);this.stop('recording error: '+String(error));return null;}
	},
	player(p){return p?{index:players.indexOf(p),name:p.name}:null;},
	order(o)
	{
		const s=o?.state||{};
		return {type:AIOrder.type(o),reason:AIOrder.reason(o),targetId:AIOrder.target(o)?.id??null,
			targetPos:AIOrder.targetPos(o),profile:o?.profile,graphGoalKey:s.graphGoalKey,graphGoalType:s.graphGoalType,
			assemblyKey:s.assemblyKey,radius:s.radius,areaMode:s.areaMode,zoneId:s.zoneId,areaVersion:s.areaVersion,threatTurns:s.threatTurns};
	},
	unit(u)
	{
		return u?{id:u.id,name:u.config?.name,player:this.player(u.player),pos:[u.mapX,u.mapY],dead:!!u.died,
			health:u.features?.health,move:u.features?.move,baseMove:u.config?.features?.move,ap:u.features?.abilityPoints,
			attackPoints:u.features?.attackPoints,mana:u.features?.mana,strength:u.features?.strength,defense:u.features?.defense,
			value:AICombatValue.unitValue(u),order:this.order(u.aiControl?.order)}:null;
	},
	action(a)
	{
		return a?{type:a.type,label:a.label,to:a.to,targetId:a.target?.id??null,blockerId:a.blocker?.id??null,
			score:a.score,cost:a.cost,costMove:a.costMove,costAP:a.costAP,costAttack:a.costAttack,
			weightedCost:a.weightedCost,path:a.path,via:a.via,expected:a.expected}:null;
	},
	snapshot(reason)
	{
		if(!this.active())return;
		this.append('checkpoint',()=>({reason,flags:{...this.flags},gameSave:buildGameSave(true),
			orders:units.filter(Boolean).map(u=>({unitId:u.id,order:this.order(u.aiControl?.order)})),
			config:{graph:AI_GRAPH_S1_CONFIG,control:AI_CONTROL_CONFIG,profiles:AI_TACTICAL_PROFILES}}));
	},
	strategyStart(ai,planner,midTurn)
	{
		return this.record('strategy','strategy_start',()=>({player:this.player(ai.player),planner:ai.getStrategicPlannerName(),midTurn,
			strategicTurn:planner.turn??null,config:planner.config??null,units:ai.player.units.filter(Boolean).map(u=>this.unit(u)),
			knownEnemies:units.filter(u=>u&&!u.died&&u.player!==ai.player&&(!ai.isInvisibleUnit(u)||ai.detectedInvisibleUnits?.has(u))).map(u=>this.unit(u))}));
	},
	strategyEnd(ai,planner,midTurn,planningId)
	{
		this.record('strategy','strategy_decision',()=>({planningId,player:this.player(ai.player),planner:ai.getStrategicPlannerName(),midTurn,
			graph:planner instanceof GraphStrategicPlanner?AIStrategyView.graphDiagnostics(planner):null,
			reserved:planner.lastDecision?.reserved?.map(u=>u.id),
			threats:(ai.threats||[]).map(t=>({enemyId:t.enemy?.id,turns:t.turns,threatLevel:t.threatLevel})),
			distantThreats:(ai.distantThreats||[]).map(u=>u.id),units:ai.player.units.filter(Boolean).map(u=>this.unit(u))}));
	},
	portfolios(planner,plans,chosen,previous,expired,offensiveFeasibility=null)
	{
		this.record('strategy','strategy_portfolios',()=>{
			const compact=p=>p?{score:p.score,evaluation:p.evaluation,goals:p.goals.map(g=>({key:g.key,type:g.type,strength:g.strength,required:g.required,goalScore:g.goalScore,taskForces:g.op?.forces,routeContacts:g.op?.route?.contacts,presentStrength:g.presentStrength,incomingStrength:g.incomingStrength,garrisonReadyETA:g.garrisonReadyETA,lateGarrison:g.lateGarrison})),
				assignments:[...p.assignments].map(([u,key])=>[u.id,key])}:null;
			return {player:this.player(planner.ai.player),strategicTurn:planner.turn,expired:[...expired],chosen:compact(chosen),previous:compact(previous),
				alternatives:plans.map(compact),...(offensiveFeasibility?{offensiveFeasibility}:{})};
		});
	},
	// Only retain the best explored plan per first action; never serialize a beam or rerun it.
	observeTactical(planner,root)
	{
		if(!this.enabled('tactics'))return null;
		const recorder=this,byFirst=new Map(),weights=planner.getProfileWeights(),state=s=>({
			pos:[s.x,s.y],move:s.move,ap:s.ap,attackPoints:s.attackPoints,dead:s.terminal&&s.lastAction==='jump'
		});
		const key=s=>{
			const a=s.actions[0];return a?JSON.stringify([a.type,a.to,a.target?.id,a.via]):'STOP';
		};
		const describe=s=>{
			const progress=planner.goalProgressAt(s.x,s.y),danger=planner.positionDangerAt(s.x,s.y),
				goal=weights.goal*progress,offense=weights.offense*s.actionScore,dangerCost=weights.danger*danger,
				position=planner.endPositionScore(s);
			return{plan:s.actions.map(a=>recorder.action(a)),end:state(s),score:planner.finalScore(s),
				parts:{progress,danger,actionUtility:s.actionScore,goal,offense,dangerCost,
					terminalAdjustment:position-(goal-dangerCost),position}};
		};
		const safe=fn=>(...args)=>{
			if(!recorder.enabled('tactics'))return;
			try{return fn(...args);}
			catch(error){console.warn('AI tactical trace stopped:',error);recorder.stop('recording error: '+String(error));}
		};
		return{
			expect:safe((a,s)=>{a.expected=state(s);}),
			consider:safe((s,score,admissible)=>{
				if(!s.actions.length)return;
				const k=key(s),prev=byFirst.get(k);
				if(!prev||score>prev.score)byFirst.set(k,{s,score,admissible});
			}),
			finish:safe((best,bestProgress,forcedProgress)=>{
				const chosen=key(best),alternatives=[...byFirst.values()].filter(e=>key(e.s)!==chosen)
					.sort((a,b)=>b.score-a.score).slice(0,3).map(e=>({...describe(e.s),guardAdmissible:e.admissible}));
				return{specialAction:planner.specialAction,weights,root:describe(root),chosen:describe(best),alternatives,
					forcedProgress:{...forcedProgress,bestProgress:bestProgress?(bestProgress===best?{selected:true,score:planner.finalScore(bestProgress)}:describe(bestProgress)):null}};
			})
		};
	},
	tactical(ai,u,order,goal,profile,result,testOverride,reason=null)
	{
		return this.record('tactics','tactical_decision',()=>({unit:this.unit(u),planner:ai.getStrategicPlannerName(),passStage:ai.passStage,
			order:this.order(order),goal,profile,test:!!testOverride,reason,score:result?.score,moveCycleRejected:result?.moveCycleRejected,
			plan:(result?.actions||[]).map(a=>this.action(a)),selected:this.action(result?.actions?.[0]),
			end:result?.best?{pos:[result.best.x,result.best.y],move:result.best.move,ap:result.best.ap,actionScore:result.best.actionScore,attackPoints:result.best.attackPoints}:null,diagnostics:result?.diagnostics}));
	},
	dispatch(u,a,status,reason=null,decisionId=null,singleStep=false)
	{
		if(!this.enabled('tactics'))return;
		if(status==='attempt'&&decisionId!=null&&a?.expected)
		{
			if(this.pendingTactical.has(u.id))this.completeTacticalAction(u,'interrupted','superseded by next dispatch');
			this.pendingTactical.set(u.id,{decisionId,type:a.type,expected:a.expected,player:this.player(u.player),
				round:ScenarioEvents.roundIndex,activePlayer:ScenarioEvents.activeTurnPlayerInd});
		}
		this.record('tactics','action_dispatch',()=>({unitId:u.id,player:this.player(u.player),decisionId,singleStep,action:this.action(a),status,reason}));
		if(status==='rejected')this.completeTacticalAction(u,status,reason);
	},
	completeMacroMove(u,reason)
	{
		const pending=this.pendingTactical.get(u.id);
		if(pending?.type!=='move')return;
		const reached=pending.expected.pos[0]===u.mapX&&pending.expected.pos[1]===u.mapY;
		this.completeTacticalAction(u,reached?'resolved':'interrupted',reached?null:reason);
	},
	finishTacticalTurn(player)
	{
		const index=players.indexOf(player);
		for(const [id,pending] of this.pendingTactical)
		{
			if(pending.player?.index!==index)continue;
			const u=player.units.find(u=>u?.id===id);
			if(u&&pending.type==='move')this.completeMacroMove(u,'turn ended before destination');
			else if(u)this.completeTacticalAction(u,'interrupted','turn ended before callback');
			else
			{
				this.pendingTactical.delete(id);
				this.record('tactics','action_result',()=>({unitId:id,player:pending.player,decisionId:pending.decisionId,
					actionType:pending.type,status:'interrupted',reason:'unit removed before callback',expected:pending.expected,actual:null,matches:null}));
			}
		}
	},
	completeTacticalAction(u,status='resolved',reason=null)
	{
		if(!this.enabled('tactics'))return;
		const pending=this.pendingTactical.get(u.id);if(!pending)return;
		this.pendingTactical.delete(u.id);
		this.record('tactics','action_result',()=>{
			// Never compare resources refreshed in a later player turn with the old prediction.
			if(pending.round!==ScenarioEvents.roundIndex||pending.activePlayer!==ScenarioEvents.activeTurnPlayerInd)
				return{unitId:u.id,player:pending.player,decisionId:pending.decisionId,actionType:pending.type,
					status:'interrupted',reason:'turn changed before callback',expected:pending.expected,actual:null,matches:null};
			const actual={pos:[u.mapX,u.mapY],move:u.features.move,ap:u.features.abilityPoints,
				attackPoints:u.features.attackPoints,dead:!!u.died};
			const e=pending.expected,matches=e.pos.join(',')===actual.pos.join(',')&&e.move===actual.move&&
				e.ap===actual.ap&&e.attackPoints===actual.attackPoints&&e.dead===actual.dead;
			return{unitId:u.id,player:this.player(u.player),decisionId:pending.decisionId,actionType:pending.type,status,reason,
				expected:e,actual,matches:status==='interrupted'?null:matches,trapRemaining:!u.died&&!!AICellPolicy.assess(u,u.mapX,u.mapY).movementTrap,
				specialAction:u.aiControl?.tacticalSpecialAction||null};
		});
	},
	orderChange(u,before,after)
	{
		this.record('strategy','order_changed',()=>({unitId:u.id,player:this.player(u.player),pos:[u.mapX,u.mapY],before:this.order(before),after:this.order(after)}));
	},
	finish(player)
	{
		if(!this.active())return;
		this.append('game_finished',()=>({winner:this.player(player)}));this.snapshot('game finished');this.stop('game finished');
	},
	combat(source,target,method,damaged,killed)
	{
		this.record('events','combat_result',()=>({sourceId:source?.id,sourceName:source?.config?.name,targetId:target?.id,method,damaged:!!damaged,killed:!!killed,
			targetHealth:target?.features?.health,sourcePos:[source?.mapX,source?.mapY],targetPos:[target?.mapX,target?.mapY]}));
	},
	onEvent(e)
	{
		if(e.type==='combat_resolved'||e.type==='unit_summoned')return; // Explicit trace records already cover these facts.
		if(this.enabled('events'))this.append('game_event',()=>{
			const entity=e.entity||e.door||e.container||e.sourceEntity;
			return {event:e.type,eventSequence:e.sequence,eventTime:e.timestamp,player:this.player(e.player||e.unit?.player),
				unitId:e.unit?.id,unitName:e.unit?.config?.name,health:e.unit?.features?.health,from:e.from,to:e.to,
				pos:e.mapX==null?null:[e.mapX,e.mapY],source:e.source,room:e.room?.id,zone:e.zone?.id,
				entity:entity?{name:entity.config?.name,pos:[entity.mapX,entity.mapY],open:entity.features?.open,lock:entity.features?.lock}:null,
				item:e.item?{uid:e.item.uid,name:e.item.configName||e.item.config?.name}:null};
		});
		if(e.type==='round_ended'&&e.round%this.checkpointEvery===0)this.snapshot('periodic round checkpoint');
	},
	metadata()
	{
		return {channels:[...this.recordedChannels],stopReason:this.stopReason,recordCount:this.records.length,
			recordBytes:this.bytes,limitBytes:this.recordedLimitBytes??this.limitBytes,
			truncated:this.stopReason==='size limit reached'||!!this.stopReason?.startsWith('recording error:')};
	},
	buildBlob(tournament=null)
	{
		const header=JSON.stringify({format:'chaos-ai-trace-v1',startedAt:this.startedAt,exportedAt:new Date().toISOString(),
			flags:{...this.flags},...this.metadata(),...(tournament?{tournament}:{})});
		const parts=[header.slice(0,-1)+',"records":['];
		for(let i=0;i<this.records.length;i++){if(i)parts.push(',\n');parts.push(this.records[i]);}
		parts.push(']}');
		return new Blob(parts,{type:'application/json'});
	},
	export(tournament=null)
	{
		if(!this.records.length)return false;
		if(this.active())this.snapshot('export checkpoint');
		try
		{
			const blob=this.buildBlob(tournament);
			const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='chaos-ai-trace-'+Date.now()+'.json';
			document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);return true;
		}
		catch(error){console.error('AI trace export failed',error);return false;}
	}
};
