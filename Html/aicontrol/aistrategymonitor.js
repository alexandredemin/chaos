// Player-level diagnostics. Reading the monitor never runs a strategic or tactical plan.
class AIStrategyView
{
	static planner(player){return player?.aiControl?.strategicPlanner||null;}
	static graph(player)
	{
		const planner=this.planner(player);
		return planner instanceof GraphStrategicPlanner?planner:null;
	}
	static fighters(player){return (player?.units||[]).filter(u=>u&&!u.died&&u!==player.wizard);}
	static order(unit){return unit.aiControl?.order||null;}
	static orderLabel(unit)
	{
		const order=this.order(unit),type=AIOrder.type(order),reason=AIOrder.reason(order);
		return reason==='intercept'?'INTERCEPT':type==='engage'?'ENGAGE'+(reason?' '+reason:''):(type||'idle').toUpperCase();
	}
	static name(unit){return (unit.config?.name||'unit')+' #'+unit.id;}
	static report(planner,goal)
	{
		const members=this.fighters(planner.ai.player).filter(u=>planner.assignments.get(u)===goal.key);
		const detached=members.filter(u=>AIOrder.is(this.order(u),'intercept'));
		const deployed=members.filter(u=>!detached.includes(u));
		const total=members.reduce((n,u)=>n+planner.strength(u),0),effective=deployed.reduce((n,u)=>n+planner.strength(u),0);
		return {members,detached,deployed,total,effective,supplyRatio:goal.required>0?effective/goal.required:0};
	}
	// Use the latest decision, supplemented by restored operation state before the next plan.
	static goals(planner)
	{
		if(!planner)return [];
		return (planner.activeKeys||[]).map(key=>{
			const state=planner.goals.get(key),decision=planner.lastDecision?.goals?.find(g=>g.key===key);
			if(!state||state.finished)return null;
			const target=state.type==='ATTACK_WIZARD'&&!decision?players[Number(key.split(':')[1])]?.wizard:null;
			const zone=planner.lastGraph?.zones?.find(z=>z.id===state.zoneId);
			return {...decision,...state,required:state.requiredAtReady??state.requiredStrength??decision?.required,
				value:state.goalValue??decision?.value,phase:state.phase||state.status,status:state.phase||state.status,
				x:target&&!target.died?target.mapX:decision?.x??zone?.x,
				y:target&&!target.died?target.mapY:decision?.y??zone?.y};
		}).filter(Boolean);
	}
	// Read-only live snapshot: do not call isUnitKnown (it clears visibility memory),
	// recalculate threats or change assignments just to display a diagnostic.
	static positionCache=new WeakMap();
	static positionEvaluation(planner)
	{
		if(typeof AIStrategicPosition==='undefined'||!planner?.lastGraph?.free)return null;
		const graph=planner.lastGraph,player=planner.ai.player,wizard=player.wizard;
		if(!wizard||wizard.died)return null;
		if(typeof AITopologyRuntime!=='undefined'&&AITopologyRuntime.snapshot?.graph!==graph)return null;
		const {width:w,height:h}=graph,x=wizard.mapX,y=wizard.mapY;
		if(x<0||y<0||x>=w||y>=h||!graph.free[y*w+x])return null;
		const garrisons=new Map();
		for(const u of this.fighters(player))
		{
			const key=planner.assignments.get(u),g=planner.goals.get(key),order=this.order(u);
			if(!planner.activeKeys.includes(key)||g?.finished||g?.type!=='HOLD_ZONE'||!AIOrder.is(order,'hold')||
				order?.state?.graphGoalKey!==key||u.mapX<0||u.mapY<0||u.mapX>=w||u.mapY>=h||graph.areaZone[u.mapY*w+u.mapX]!==g.zoneId)continue;
			garrisons.set(g.zoneId,(garrisons.get(g.zoneId)||0)+planner.strength(u));
		}
		const heldZones=planner.activeKeys.map(key=>planner.goals.get(key)).filter(g=>g?.type==='HOLD_ZONE'&&!g.finished&&
			Number.isFinite(g.requiredStrength)&&g.requiredStrength>0&&(garrisons.get(g.zoneId)||0)>=(planner.controlMinimum?.(g,graph)??g.requiredStrength)).map(g=>g.zoneId);
		const enemies=units.filter(u=>u&&!u.died&&u.player!==player&&
			(!(planner.ai.isInvisibleUnit?.(u)??u.features?.invisible)||planner.ai.detectedInvisibleUnits?.has(u)))
			.map(u=>({id:u.id,x:u.mapX,y:u.mapY,wizard:u===u.player?.wizard,strength:u===u.player?.wizard?0:planner.strength(u)}));
		const defense=planner.wizardDefenseInfo;
		if(planner.positionBased&&defense?.homeZone&&graph.areaZone[y*w+x]===defense.homeZone)
		{
			const id=defense.homeZone,ids=new Set(defense.guardIds||[]);
			const strength=this.fighters(player).filter(u=>ids.has(u.id)&&AIOrder.is(this.order(u),'guard')&&AIOrder.target(this.order(u))===wizard&&
				!this.order(u)?.state?.graphGoalKey&&graph.areaZone[u.mapY*w+u.mapX]===id&&
				(u.mapX-x)**2+(u.mapY-y)**2<=AI_GUARD_CONFIG.maxRadius**2&&
				(typeof checkLineOfSight!=='function'||checkLineOfSight(x,y,u.mapX,u.mapY,null,null,()=>true))).reduce((n,u)=>n+planner.strength(u),0);
			if(strength>=defense.requiredStrength&&!enemies.some(e=>graph.areaZone[e.y*w+e.x]===id)&&!heldZones.includes(id))heldZones.push(id);
		}
		const snapshot={home:[x,y],heldZones,enemies},stamp=JSON.stringify(snapshot),cached=this.positionCache.get(planner);
		if(cached?.graph===graph&&cached.stamp===stamp)return cached.result;
		const result=new AIStrategicPosition(graph,snapshot).evaluate();
		this.positionCache.set(planner,{graph,stamp,result});return result;
	}
	static positionDetails(planner)
	{
		const p=this.positionEvaluation(planner);if(!p)return '';
		const n=this.number.bind(this),lines=['',planner.positionBased?'Position evaluation — actual position':'Position evaluation — diagnostic only','Zone | HOLD | Hostile | Own ETA | Enemy ETA | Access | Security'];
		for(const z of p.zones)lines.push(['Z'+z.zoneId,z.held?'yes':'-',z.hostile?'yes':'-',z.ownETA==null?'inf':n(z.ownETA),
			z.enemyETA==null?'inf':n(z.enemyETA),n(100*z.accessibility)+'%',n(100*z.security)+'%'].join(' | '));
		return lines.join('\n');
	}
	static graphDiagnostics(graph)
	{
		return {positionEvaluation:this.positionEvaluation(graph),positionPortfolio:graph.lastDecision?.positionPortfolio,portfolioSearch:graph.lastDecision?.portfolioSearch,wizardDefense:graph.wizardDefenseInfo,turn:graph.turn,activeKeys:[...(graph.activeKeys||[])],
			assignments:[...(graph.assignments||new Map())].map(([u,key])=>[u?.id,key]),
			goals:(graph.lastDecision?.goals||[]).map(g=>({key:g.key,type:g.type,
				status:g.status,required:g.required,value:g.value,zoneId:g.zoneId,taskForces:g.taskForces,
				x:g.x,y:g.y,readiness:g.readiness,goalScore:g.goalScore,
                contested:g.contested,threatStrength:g.threatStrength,forwardValue:g.forwardValue,plannedStrength:g.plannedStrength,
                localThreat:g.localThreat,approachingThreat:g.approachingThreat,nearestEnemyETA:g.nearestEnemyETA,enemyArrivals:g.enemyArrivals,
                presentStrength:g.presentStrength,incomingStrength:g.incomingStrength,garrisonReadyETA:g.garrisonReadyETA,lateGarrison:g.lateGarrison,availableReserve:g.availableReserve,
				assigned:g.assigned?.map(a=>({unitId:a.unit.id,strength:a.strength,travel:a.travel,
					travelFactor:a.travelFactor,switchFactor:a.switchFactor,quality:a.quality})),
				readyStrength:g.readyStrength,pendingStrength:g.pendingStrength,potentialStrength:g.potentialStrength,
				requiredAtReady:g.requiredAtReady,pendingMembers:g.pendingMembers,
                assemblyStage:g.assemblyStage,remainingDistance:g.remainingDistance,routeEstimate:g.routeEstimate,routeAtReady:g.routeAtReady,
				assemblyDeadline:g.assemblyDeadline,assemblyHardDeadline:g.assemblyHardDeadline,
				waitDeadline:g.waitDeadline,assemblyDecision:g.assemblyDecision,assembly:g.assembly,assemblySelection:g.assemblySelection,assemblyReserveRejected:g.assemblyReserveRejected})),
			score:graph.lastDecision?.score,allocationScore:graph.lastDecision?.allocationScore,reason:graph.lastDecision?.reason,
			candidates:graph.lastDecision?.candidates?.map(g=>({key:g.key,type:g.type,zoneId:g.zoneId,value:g.value,required:g.required,routeEstimate:g.routeEstimate,contested:g.contested,threatStrength:g.threatStrength,forwardValue:g.forwardValue,localThreat:g.localThreat,approachingThreat:g.approachingThreat,nearestEnemyETA:g.nearestEnemyETA,enemyArrivals:g.enemyArrivals})),
			allocationDiagnostics:graph.lastDecision?.allocationDiagnostics,reserveDiagnostics:graph.lastDecision?.reserveDiagnostics,
			state:graph.exportState(),events:graph.goalEvents.slice()};
	}

	static playerDiagnostics(player)
	{
		const graph=this.graph(player);
		return {player:player.name,playerIndex:players.indexOf(player),planner:player.aiControl.getStrategicPlannerName(),
			wizardId:player.wizard?.id??null,graph:graph?this.graphDiagnostics(graph):null,
			orders:this.fighters(player).map(u=>{const o=this.order(u);return {unitId:u.id,name:u.config?.name,
				type:AIOrder.type(o),reason:AIOrder.reason(o),targetId:AIOrder.target(o)?.id??null,targetPos:AIOrder.targetPos(o)};})};
	}
	static number(n){return Number.isFinite(n)?Number(n.toFixed(2)).toString():'—';}
	static summary(player)
	{
		const graph=this.graph(player),fighters=this.fighters(player),lines=[];
		const intercept=fighters.filter(u=>AIOrder.is(this.order(u),'intercept')).length;
		const guard=fighters.filter(u=>AIOrder.is(this.order(u),'guard')).length;
		lines.push('Fighters: '+fighters.length+' | GUARD: '+guard+' | INTERCEPT: '+intercept);
		if(graph)
		{
			const d=graph.lastDecision;
			lines.push('Strategic turn '+graph.turn+' | Score '+this.number(d?.score)+(d?.reason?' | '+d.reason:''));
            if(d?.reserveDiagnostics)lines.push('Reserve: '+d.reserveDiagnostics.assignments.length+' assignments | Unassigned strength '+this.number(d.reserveDiagnostics.guardStrength));
			const p=this.positionEvaluation(graph),n=this.number.bind(this);
			if(graph.wizardDefenseInfo){const w=graph.wizardDefenseInfo;lines.push('Wizard defense: '+w.mode+' | home Z'+w.homeZone+' | required '+n(w.requiredStrength)+' | GUARD '+n(w.guardPresentStrength)+' + '+n(w.guardIncomingStrength)+' incoming | INTERCEPT '+n(w.interceptStrength));}
			if(d?.positionPortfolio)lines.push('Portfolio: '+n(d.positionPortfolio.current)+' → '+n(d.positionPortfolio.transition)+(d.positionPortfolio.base!=null?' → base '+n(d.positionPortfolio.base):'')+' → '+n(d.positionPortfolio.future)+' | ETA '+n(d.positionPortfolio.eta));
			if(d?.portfolioSearch){const s=d.portfolioSearch;lines.push('Portfolio search: '+s.visited+' visited / '+s.feasible+' feasible | '+s.elapsedMs+' ms'+(d.positionPortfolio?.truncated?' (bounded assignments)':''));}
			if(d?.positionPortfolio?.offensiveFeasibility)lines.push('Offensive trials: '+Object.entries(d.positionPortfolio.offensiveFeasibility.counts).map(([k,v])=>k+' '+v).join(' | '));
			if(d?.positionPortfolio?.defenseForecast)
			{
				const f=d.positionPortfolio;lines.push('Projected losses without operations: '+(f.baseLosses.join(', ')||'none')+' | with operations: '+(f.futureLosses.join(', ')||'none'));
				for(const r of f.reinforcements)lines.push('  REINFORCE Z'+r.zoneId+' | '+(r.saved?'saved':'not fully saved')+' | deficit '+n(r.baseDeficit)+' → '+n(r.futureDeficit)+' | value '+n(r.value)+' | ETA '+n(r.eta));
				if(f.guardForecastRejected)lines.push('  GUARD lookahead rejected '+f.guardForecastRejected+' trials');
			}
			if(p)lines.push((graph.positionBased?'Position (actual) ':'Position (diagnostic) ')+n(p.score)+' / 100 | '+(graph.positionBased?'Reliable control: ':'Reliable HOLD: ')+(p.heldZones.join(', ')||'none'),
				'  Security '+n(100*p.components.safeTerritory)+'% ('+p.territory.safeCount+'/'+p.zoneCount+' protected) | Access '+n(100*p.components.accessibleTerritory)+'% ('+p.territory.accessibleCount+'/'+p.zoneCount+' reachable)',
				'  Offense '+n(100*p.components.offensivePosition)+'% | Wizard security '+n(100*p.components.wizardSecurity)+'% | Known enemies '+p.knownEnemyCount);
			else lines.push('Position (diagnostic): waiting for topology / living wizard.');
			if(!d)lines.push('No new decision yet; showing restored/current assignments.');
			for(const g of this.goals(graph))
			{
				const live=this.report(graph,g),n=this.number.bind(this);
				lines.push('',g.type+'  '+g.key+'  ['+g.status+(g.contested?' / CONTESTED':'')+']',
					'  Assigned '+n(live.total)+' / '+n(g.required)+' ('+Math.round(Math.min(1,g.required>0?live.total/g.required:0)*100)+'%) | Available '+n(live.effective)+' | Value '+n(g.value));
                if(g.type==='HOLD_ZONE')
                {
                    if(g.localThreat!=null)lines.push('  Threat inside '+n(g.localThreat)+' + approaching '+n(g.approachingThreat)+' | Nearest enemy ETA '+n(g.nearestEnemyETA),
                        '  Present '+n(g.presentStrength)+' | Incoming '+n(g.incomingStrength)+' | Ready ETA '+n(g.garrisonReadyETA)+(g.lateGarrison?' / LATE':'' )+' | Reserve '+n(g.availableReserve));
                    else lines.push('  Threat '+n(g.threatStrength)+' | Forward value '+n(g.forwardValue));
                }
                if(g.plannedStrength!=null)lines.push('  Planned strength '+n(g.plannedStrength));
				if(g.assembly&&['ASSEMBLING','WAIT_REINFORCEMENTS'].includes(g.status))
				{
					const cells=new Set(g.assembly.cells),arrived=live.deployed.filter(u=>cells.has(u.mapY*map.width+u.mapX));
					const ready=arrived.reduce((v,u)=>v+graph.strength(u),0);
					lines.push('  Assembly '+((g.assemblyStage||0)+1)+' at '+g.assembly.center.join(',')+' | cells '+g.assembly.capacity+'/'+g.assembly.required,
						'  Arrived now: '+arrived.length+'/'+live.members.length+' | Strength '+n(ready)+' / '+n(g.requiredAtReady??g.required),
						'  Last check: ready '+n(g.readyStrength)+' pending '+n(g.pendingStrength)+' potential '+n(g.potentialStrength),
						'  Deadline '+(g.waitDeadline??g.assemblyDeadline??'—')+' | Hard '+(g.assemblyHardDeadline??'—'));
					if(g.assemblyDecision)lines.push('  '+g.assemblyDecision.decision+': '+g.assemblyDecision.reason);
					if(g.remainingDistance!=null)lines.push('  Remaining route (last departure): '+g.remainingDistance+' cells');
				}
				const risk=g.routeAtReady||g.routeEstimate;
				if(risk)lines.push('  Route strength '+n(risk.ordinary)+' | Other wizards '+n(risk.wizards)+' | '+risk.routeCount+' paths');
				lines.push('  '+(live.members.map(u=>this.name(u)+(live.detached.includes(u)?' (INT)':'')).join(', ')||'No members'));
			}
			if(!graph.activeKeys.length)lines.push('No active strategic goals.');
		}
		else lines.push(player.aiControl.getStrategicPlannerName()==='graph'?'Graph S1: waiting for first planning call.':'Legacy / current orders (no Graph lifecycle).');
		lines.push('','Current orders:');
		for(const u of fighters)
		{
			const order=this.order(u),target=AIOrder.target(order),pos=AIOrder.goal(order);
			lines.push(this.name(u)+' @ '+u.mapX+','+u.mapY+'  '+this.orderLabel(u)+
				(target&&!target.died?' → '+this.name(target):pos?' → '+pos.join(','):'')+
				(graph?.assignments.has(u)?' ['+graph.assignments.get(u)+']':''));
		}
		return lines.join('\n');
	}
}

// A renderer instance owns only its own Phaser objects (F8 and F9 are independent).
class AIStrategyOverlay
{
	objects=[];
	stamp=null;
	player=null;
	scene=null;
	planner=null;
	clear()
	{
		for(const obj of this.objects)if(obj?.active!==false&&obj?.scene)obj.destroy();
		this.objects=[];this.stamp=null;this.player=null;this.scene=null;this.planner=null;
	}
	refresh(player,scene,force=false)
	{
		if(!player?.wizard||player.wizard.died||!scene?.add||!map){this.clear();return;}
		const ai=player.aiControl;if(!ai?.getStrategicPlannerName){this.clear();return;}
		const graph=AIStrategyView.graph(player),goals=AIStrategyView.goals(graph);
		const fighters=AIStrategyView.fighters(player),W=map.tileWidth||16,H=map.tileHeight||16;
		const stamp=JSON.stringify([ai.getStrategicPlannerName(),graph?.turn,player.wizard.mapX,player.wizard.mapY,
			goals.map(g=>[g.key,g.status,g.x,g.y,g.required,g.requiredAtReady,g.assembly?.cells]),fighters.map(u=>{
				const order=AIStrategyView.order(u);return [u.id,u.mapX,u.mapY,u.features?.health,graph?.assignments.get(u),
					AIStrategyView.orderLabel(u),AIOrder.target(order)?.id,AIOrder.goal(order)];})]);
		if(!force&&this.player===player&&this.scene===scene&&this.planner===ai.strategicPlanner&&this.stamp===stamp)return;
		this.clear();this.player=player;this.scene=scene;this.planner=ai.strategicPlanner;this.stamp=stamp;
		const gfx=scene.add.graphics();gfx.setDepth(20003);this.objects.push(gfx);
		const anchor=(x,y)=>{const p=map.tileToWorldXY(x,y);return {x:p.x+W/2,y:p.y+H/2};};
		const label=(x,y,text,color='#ffffff',depth=20005)=>{
			const p=map.tileToWorldXY(x,y),obj=scene.add.text(p.x,p.y-7,text,
				{font:'6px monospace',color,backgroundColor:'#161616',resolution:5});
			obj.setDepth(depth);this.objects.push(obj);
		};
		for(const g of goals)
		{
			const live=AIStrategyView.report(graph,g),assembling=g.assembly&&['ASSEMBLING','WAIT_REINFORCEMENTS'].includes(g.status);
			const color=g.type==='HOLD_ZONE'?0x64d89c:g.type==='CAPTURE_ZONE'?0xffc04a:g.type==='REINFORCE_ZONE'?0x74b9ff:0xff7070;
			if(assembling)
			{
				gfx.fillStyle(0x39b9ad,.20);
				for(const k of g.assembly.cells){const p=map.tileToWorldXY(k%map.width,Math.floor(k/map.width));gfx.fillRect(p.x,p.y,W,H);}
				const cells=new Set(g.assembly.cells),ready=live.deployed.filter(u=>cells.has(u.mapY*map.width+u.mapX)).reduce((n,u)=>n+graph.strength(u),0);
				label(...g.assembly.center,'ASSEMBLY '+AIStrategyView.number(ready)+'/'+AIStrategyView.number(g.requiredAtReady??g.required),'#8fffe9',20004);
			}
			if(!Number.isFinite(g.x)||!Number.isFinite(g.y))continue;
			const a=anchor(g.x,g.y);gfx.lineStyle(2,color,.95);gfx.strokeCircle(a.x,a.y,Math.max(5,W*.38));
			const executing=['ASSAULT','EXECUTING'].includes(g.status),ratio=executing?live.supplyRatio:Math.min(1,live.supplyRatio);
			const phase={PREPARING:'PREP',ASSEMBLING:'ASM',WAIT_REINFORCEMENTS:'WAIT',ASSAULT:'ATK',EXECUTING:'SUP'}[g.status]||g.status;
			const name=(g.type==='HOLD_ZONE'?'H':g.type==='CAPTURE_ZONE'?'C':g.type==='CLEANUP_ZONE'?'X':g.type==='REINFORCE_ZONE'?'R':'A')+' Z'+(g.zoneId??'?')+' '+phase+' '+Math.round(ratio*100)+'%';
			label(g.x,g.y,name,'#ffffff',20004);
			for(const u of live.members){const b=anchor(u.mapX,u.mapY);gfx.lineStyle(1,color,live.detached.includes(u)?.25:.65);gfx.lineBetween(b.x,b.y,a.x,a.y);}
		}
		for(const u of fighters)
		{
			const order=AIStrategyView.order(u),key=graph?.assignments.get(u),intercept=AIOrder.is(order,'intercept');
			let name=AIStrategyView.orderLabel(u);
			if(intercept)name+=' → '+(AIOrder.target(order)?.config?.name||'?');
			else if(key)name+=' '+key.replace('wizard:','W').replace('zone:','Z');
			const pos=AIOrder.goal(order);
			if(pos&&(!graph||intercept||!goals.some(g=>g.key===key&&Number.isFinite(g.x)&&Number.isFinite(g.y))))
			{
				const a=anchor(u.mapX,u.mapY),b=anchor(...pos);
				gfx.lineStyle(1,intercept?0xff7070:0xa8c7ff,.65);gfx.lineBetween(a.x,a.y,b.x,b.y);
			}
			label(u.mapX,u.mapY,name,intercept?'#ff7777':'#ffffff');
		}
	}
}

const AIStrategyMonitor={
	visible:false,overlayEnabled:false,mode:'auto',scene:null,selected:null,turnPlayer:null,lastTick:0,
	renderer:new AIStrategyOverlay(),panel:null,rows:new Map(),unsubscribe:null,
	init()
	{
		document.addEventListener('keydown',e=>{
			if(typeof AITournamentRunner!=='undefined'&&AITournamentRunner.active)return;
			if(e.key==='F9'){e.preventDefault();if(!e.repeat)this.visible?this.close():this.open();return;}
			if(!this.scene||e.repeat||e.ctrlKey||e.altKey||e.metaKey||['INPUT','SELECT','TEXTAREA'].includes(e.target?.tagName)||e.target?.isContentEditable)return;
			// Hidden monitor: do not activate an explicitly disabled overlay.
			if(!this.visible&&(!this.overlayEnabled||this.mode==='off'))return;
			// Physical bracket keys also work in non-Latin keyboard layouts.
			const delta=e.code==='BracketLeft'||e.key==='['?-1:e.code==='BracketRight'||e.key===']'?1:0;
			if(delta&&this.eligible().length){e.preventDefault();this.cycle(delta);}
		},true);
	},
	attach(scene)
	{
		this.detach();this.scene=scene;this.turnPlayer=null;
		if(typeof AITraceRecorder!=='undefined')AITraceRecorder.attach(scene);
		this.selected=null;this.lastTick=-Infinity;
		this.unsubscribe=ScenarioEvents.on('turn_started',e=>{this.turnPlayer=e.player;this.refresh(true);});
		scene.events.once('shutdown',()=>{if(this.scene===scene)this.detach();});
	},
	detach()
	{
		this.unsubscribe?.();this.unsubscribe=null;this.close();this.overlayEnabled=false;this.renderer.clear();
		if(typeof AITraceRecorder!=='undefined')AITraceRecorder.detach();
		this.scene=null;this.selected=null;this.turnPlayer=null;this.rows.clear();
		if(this.roster)this.roster.replaceChildren();
		if(this.notice)this.notice.textContent='';
	},
	eligible(){return this.scene?players.filter(p=>p.control===PlayerControl.computer&&!p.isIndependent&&p.wizard&&!p.wizard.died&&p.aiControl):[];},
	open()
	{
		if(!this.scene)return;
		this.ensureUI();this.visible=true;this.overlayEnabled=true;this.panel.style.display='block';this.takeOverlay();this.refresh(true);
	},
	close()
	{
		this.visible=false;
		if(!this.panel)return;
		// Release focus from hidden form controls so global shortcuts work.
		if(this.panel.contains(document.activeElement))document.activeElement?.blur();
		this.panel.style.display='none';
	},
	takeOverlay()
	{
		if(this.overlayEnabled&&this.mode!=='off'&&typeof AITest!=='undefined'&&AITest.guardOverlayMode==='strategy:goals')AITest.setGuardOverlayMode('none');
	},
	setMode(mode)
	{
		if(!['auto','manual','off'].includes(mode))return;
		this.mode=mode;this.overlayEnabled=true;this.takeOverlay();this.refresh(true);
	},
	select(player){if(!this.eligible().includes(player))return;this.selected=player;this.setMode('manual');},
	cycle(delta)
	{
		const list=this.eligible();if(!list.length)return;
		const i=list.indexOf(this.selected);this.select(list[(i<0?(delta>0?0:list.length-1):(i+delta+list.length)%list.length)]);
	},
	changePlanner(player,id)
	{
		if(!this.eligible().includes(player)||!AIStrategicPlannerRegistry.has(id))return;
		if(player.aiControl.getStrategicPlannerName()!==id)player.aiControl.setStrategicPlanner(id);
		this.notice.textContent=player.name+': '+id+' — next strategic planning call';this.refresh(true);
	},
	ensureUI()
	{
		if(this.panel)return;
		const el=(tag,text,parent)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(parent)parent.appendChild(e);return e;};
		this.panel=el('section','',document.body);this.panel.id='aiStrategyMonitor';
		this.panel.style.cssText='position:fixed;right:8px;top:8px;width:365px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;box-sizing:border-box;padding:12px;background:rgba(15,18,22,.95);color:#eee;border:1px solid #77808c;border-radius:4px;z-index:3000002;font:12px monospace;display:none';
		this.panel.setAttribute('aria-label','AI Strategy Monitor');
		for(const type of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','wheel','click'])this.panel.addEventListener(type,e=>e.stopPropagation());
		const row=parent=>{const r=el('div','',parent);r.style.cssText='display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:7px';return r;};
		this.button=(text,handler,parent)=>{const b=el('button',text,parent);b.type='button';b.style.cssText='background:#29313b;color:#eee;border:1px solid #687481;padding:4px 7px;cursor:pointer;font:12px monospace';b.onclick=handler;return b;};
		this.selectBox=(values,handler,parent)=>{const s=el('select','',parent);s.style.cssText='background:#222a32;color:#eee;border:1px solid #687481;padding:4px;font:12px monospace';for(const [v,t] of values){const o=el('option',t,s);o.value=v;}s.onchange=()=>handler(s.value);return s;};
		const header=row(this.panel);const title=el('strong','AI Strategy Monitor · F9',header);title.style.flex='1';this.button('×',()=>this.close(),header).title='Close monitor';
		const modes=row(this.panel);el('span','Overlay:',modes);this.modeSelect=this.selectBox([['auto','Auto follow'],['manual','Manual'],['off','Off']],v=>this.setMode(v),modes);
		this.roster=el('div','',this.panel);
		const nav=row(this.panel);this.button('‹ [',()=>this.cycle(-1),nav);this.heading=el('strong','',nav);this.heading.style.flex='1';this.button('] ›',()=>this.cycle(1),nav);
		this.limitRow=row(this.panel);
		const limit=(label,key)=>{
			el('span',label,this.limitRow);
			return this.selectBox([['1','1'],['2','2'],['3','3']],v=>{
				const graph=AIStrategyView.graph(this.selected);if(!graph||(key==='maxHoldGoals'&&graph.config.maxHoldGoals===null)||!['1','2','3'].includes(v))return;
				graph.config[key]=Number(v);delete graph.config.maxActiveGoals;
				this.notice.textContent='Goal limits apply at next planning';
				if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('strategy'))AITraceRecorder.record('strategy','planner_config_changed',()=>({player:AITraceRecorder.player(this.selected),[key]:Number(v)}));
			},this.limitRow);
		};
		this.offensiveLimit=limit('Max attack:','maxOffensiveGoals');
		this.holdLimit=limit('Max HOLD:','maxHoldGoals');
		const unlimited=el('option','Unlimited',this.holdLimit);unlimited.value='unlimited';unlimited.disabled=true;
		this.summary=el('pre','',this.panel);this.summary.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0;padding:8px;border:1px solid #515b65;line-height:1.45';
		const details=el('details','',this.panel);this.details=details;el('summary','Candidates / allocation / operation details',details);this.detail=el('pre','',details);this.detail.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;font:11px monospace;max-height:260px;overflow:auto';details.ontoggle=()=>{if(details.open)this.refresh();};
		const footer=row(this.panel);this.button('Export snapshot (.json)',()=>{
			const ok=AITest.exportGameDiagnostics({player:this.selected,players:this.eligible()});this.notice.textContent=ok?'Snapshot exported (all active computer players)':'Export failed — see console';
		},footer);
		if(typeof AITraceRecorder!=='undefined')
		{
			const trace=row(this.panel);el('strong','AI Trace (opt-in)',trace);this.traceChecks={};
			for(const [kind,label] of [['strategy','Strategy'],['tactics','Tactics'],['events','Events']])
			{
				const l=el('label','',trace),c=el('input','',l);c.type='checkbox';c.onchange=()=>{AITraceRecorder.set(kind,c.checked);this.refreshTrace();};
				this.traceChecks[kind]=c;el('span',label,l);
			}
			this.traceStatus=el('div','',this.panel);this.traceStatus.style.color='#aab8c5';
			const controls=row(this.panel);this.button('Stop all',()=>{for(const kind of Object.keys(AITraceRecorder.flags))AITraceRecorder.set(kind,false);this.refreshTrace();},controls);this.traceExport=this.button('Export AI history',()=>{this.notice.textContent=AITraceRecorder.export()?'AI history exported':'No history or export failed';},controls);
			this.button('Clear history',()=>{if(!AITraceRecorder.records.length||confirm('Stop recording and discard AI history?')){AITraceRecorder.reset();this.refreshTrace();}},controls);
		}
		this.notice=el('div','',this.panel);this.notice.style.cssText='color:#aab8c5;margin-top:6px';
		el('div','[ / ] = select player · F9 = hide panel · Hidden Off ignores [ / ]',this.panel).style.color='#9da9b5';
	},
	refreshTrace()
	{
		if(!this.traceChecks)return;
		const t=AITraceRecorder;for(const [kind,c] of Object.entries(this.traceChecks)){c.checked=t.flags[kind];c.disabled=t.previousGame||t.stopReason==='size limit reached';}
		this.traceStatus.textContent=(t.active()?'Recording':t.stopReason||'OFF')+' | '+t.records.length+' records | '+(t.bytes/1048576).toFixed(2)+' / '+(t.limitBytes/1048576)+' MiB';
		this.traceExport.disabled=!t.records.length;
	},
	updateRows(list)
	{
		if(list.length!==this.rows.size||list.some(p=>!this.rows.has(p)))
		{
			this.roster.replaceChildren();this.rows.clear();
			for(const p of list)
			{
				const r=document.createElement('div');r.style.cssText='display:flex;align-items:center;gap:6px;margin:5px 0';this.roster.appendChild(r);
				const name=this.button(p.name,()=>this.select(p),r);name.style.flex='1';
				const planner=this.selectBox(AIStrategicPlannerRegistry.list().map(id=>[id,id==='graph'?'Graph S1.6':id==='graph17'?'Graph S1.7.3a.1':id==='graph173b'?'Graph S1.7.4a':id==='graph174b'?'Graph S1.7.4b (Unlimited HOLD)':id==='legacy'?'Legacy':id]),id=>this.changePlanner(p,id),r);
				const eye=this.button('Show',()=>this.renderer.player===p?this.setMode('off'):this.select(p),r);this.rows.set(p,{name,planner,eye});
			}
		}
		for(const [p,r] of this.rows)
		{
			r.name.textContent=(p===this.turnPlayer?'▶ ':'')+p.name;r.name.style.borderColor=p===this.selected?'#8ad6ab':'#687481';
			if(document.activeElement!==r.planner)r.planner.value=p.aiControl.getStrategicPlannerName();
			const showing=this.mode!=='off'&&(this.mode==='auto'?p===this.turnPlayer:p===this.selected);
			r.eye.textContent=showing?'Showing':'Show';r.eye.setAttribute('aria-pressed',String(showing));
		}
	},
	tick(scene)
	{
		if(scene!==this.scene||(!this.visible&&(!this.overlayEnabled||this.mode==='off')))return;
		const now=performance.now();if(now-this.lastTick<200)return;this.lastTick=now;this.refresh();
	},
	refresh(force=false)
	{
		if(!this.scene||(!this.visible&&!this.overlayEnabled))return;
		const list=this.eligible();
		if(this.mode==='auto'&&list.includes(this.turnPlayer))this.selected=this.turnPlayer;
		if(!list.includes(this.selected))this.selected=list[0]||null;
		const overlay=this.overlayEnabled?(this.mode==='auto'?(list.includes(this.turnPlayer)?this.turnPlayer:null):this.mode==='manual'?this.selected:null):null;
		if(overlay)this.renderer.refresh(overlay,this.scene,force);else this.renderer.clear();
		if(!this.visible||!this.panel)return;
		this.refreshTrace();this.modeSelect.value=this.mode;this.updateRows(list);
		const p=this.selected,graph=AIStrategyView.graph(p);
		this.heading.textContent=p?p.name+(p===this.turnPlayer?' · active turn':''):'No computer wizards';
		this.limitRow.style.display=graph?'flex':'none';
		if(graph&&document.activeElement!==this.offensiveLimit)this.offensiveLimit.value=String(graph.config.maxOffensiveGoals);
		this.holdLimit.disabled=graph?.config.maxHoldGoals===null;
		if(graph&&(this.holdLimit.disabled||document.activeElement!==this.holdLimit))this.holdLimit.value=this.holdLimit.disabled?'unlimited':String(graph.config.maxHoldGoals);
		const summary=p?AIStrategyView.summary(p):'No living computer-controlled wizard.';
		if(this.summary.textContent!==summary)this.summary.textContent=summary;
		if(this.details.open)
		{
			const detail=graph?AITest.formatGraphDecision(graph)+AIStrategyView.positionDetails(graph):p?.aiControl.getStrategicPlannerName()==='graph'?'Waiting for the first Graph S1 planning call.':'Graph-specific details are unavailable for Legacy.';
			if(this.detail.textContent!==detail)this.detail.textContent=detail;
		}
	}
};
AIStrategyMonitor.init();
