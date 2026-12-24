// Real Beam, macro dispatch, Web/Glue effects and unit callbacks; Phaser visuals are stubs.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..','Html'),floor=new Set(),units=[],entities=[];
const player={name:'own',control:'computer',units:[]},enemy={name:'enemy',control:'computer',units:[]};
let roll=.99,animated=false,callbacks=0;
const map={width:10,height:5,tileToWorldXY(x,y){return{x:x*16,y:y*16};}};
const context=vm.createContext({console,map,units,entities,players:[player,enemy],TextEncoder,
	PlayerControl:{human:'human',computer:'computer'},gameSettings:{showEnemyMoves:false},
	BaseUnit:class{},getUnitAtMap:(x,y,p)=>units.find(u=>!u.died&&u.mapX===x&&u.mapY===y&&(!p||p===u.player))||null,
	wallsLayer:{getTileAt(x,y){return floor.has(x+','+y)?null:{properties:{collides:true}};}},
	shouldShowActionAnimation:()=>animated,checkLineOfSight:()=>true,randomInt:(a,b)=>a,roll:()=>roll,
	cam:{startFollow(){},stopFollow(){}},hideArrows(){},deselectUnits(){},setInteractionScenario(){},
	userInteractionScenario:{movement:0},placeSelector:{hide(){}},rangeRenderer:{visible:false},pointerBlocked:false,
	GameFlowWatchdog:{touch(){},beginPhase(){}},AsyncGuard:{wrap(label,cb){cb.cancel=()=>{};return cb;}},
	ScenarioEvents:{roundIndex:1,activeTurnPlayerInd:0,emit(){},emitUnitPositionChange(){}},
	LossesAnimationManager:class{playAt(x,y,target,cb,method,config){if(config.killed)target.die();if(typeof cb==='function')cb();}},
	selectPlacesOnLineOfSight:()=>[],selectUnits:(x,y,ps,excluded,range)=>units.filter(t=>!t.died&&!excluded?.includes(t)&&(!ps||ps.includes(t.player))&&((t.mapX-x)**2+(t.mapY-y)**2)<=range**2)
});
const run=s=>vm.runInContext(s,context);
const entityConfigs=vm.runInNewContext(fs.readFileSync(path.join(root,'configs.js'),'utf8')+'\nentityConfigs');
for(const f of ['aiconfig','aiheap','aithreat','aicellpolicy','aipathfinder','aiorder','aicontrol','aiturnplanner','aitracerecorder'])run(fs.readFileSync(path.join(root,'aicontrol',f+'.js'),'utf8'));
for(const f of ['unit.js','entity.js','abilities.js'])run(fs.readFileSync(path.join(root,f),'utf8'));
run('Math.random=roll');
const AI=run('AIControl'),Planner=run('AITurnPlanner'),Order=run('AIOrder'),Unit=run('Unit'),Policy=run('AICellPolicy'),Trace=run('AITraceRecorder');
const ai=Object.create(AI.prototype);Object.assign(ai,{player,passStage:1,normalPassStages:3,maxPassStages:12,
	threatSystem:{syncDynamicBlockers(){},startTurn(){},invalidateAll(){},getDangerAt:()=>0},
	traffic:{canRequestYield:()=>false,beforeNormalStep(){},beforeStep:()=>false,startTurn(){}},
	holdCoordinator:{groups:new Map(),getArea:()=>null,startTurn(){},getTurnStamp:()=>1},
	guardCoordinator:{startTurn(){},getGameTurnStamp:()=>1,invalidate(){}},
	navigator:{reached:()=>false,startTurn(){}},
	isUnitKnown:()=>true,detectAdjacentInvisibleUnits:()=>false,detectAdjacentInvisibleUnitsForPlayer(){},updateInvisibleMemory(){},
	computeEnemyAttackMaps(){},planning(){},getStrategicPlannerName:()=> 'graph174b',pass(){},stepUnit(){callbacks++;}
});player.aiControl=ai;
const u=Object.create(Unit.prototype);
const feats={move:4,health:3,strength:2,defense:2,abilityPoints:1,attackPoints:1,attackCost:1};
Object.assign(u,{id:1,player,config:{name:'bat',sprite:'bat',features:{...feats},abilities:{}},features:{...feats},states:[],
	body:{reset(){}},anims:{play(){}},updateVisability(){},turnTo(){},
	setPositionFromMap(x,y){this.mapX=x;this.mapY=y;},
	moveTo(x,y){this.mapX=(x-8)/16;this.mapY=(y-8)/16;this.target={x,y};this.endStep();}
});
const foe={id:2,player:enemy,mapX:8,mapY:2,config:{name:'enemy',features:{...feats}},features:{...feats},getCurrentFeatures(){return this.features;}};
const setOrder=(goal,type='move_to')=>{u.aiControl.order=Order.create(type,type==='engage'?foe:null,goal);return u.aiControl.order;};
const reset=(x=2,move=4,abilities={})=>{
	floor.clear();for(let x=1;x<=8;x++)floor.add(x+',2');
	entities.length=0;units.splice(0,units.length,u);player.units=[u];enemy.units=[];foe.died=false;foe.features.health=3;
	u.mapX=x;u.mapY=2;u.died=false;u.features={...feats,move};u.config.abilities=abilities;u.aiControl={};u.processedAbility=null;
	ai.resetMoveHistory(u);setOrder([7,2]);ai.threatSystem.getDangerAt=()=>0;callbacks=0;roll=.99;animated=false;
	Trace.reset();Trace.scene={};Trace.flags.tactics=true;
};
function trap(name,x,y=2){
	const proto=run(name==='web'?'WebEntity':'GlueBlobEntity').prototype;
	const e=Object.assign(Object.create(proto),{mapX:x,mapY:y,config:entityConfigs[name],features:{...entityConfigs[name].features,strength:2},setDepthFromBottom(){},
		die(){entities.splice(entities.indexOf(this),1);}});entities.push(e);return e;
}
const plan=(goal=[7,2],options={})=>new Planner(ai,u,goal,{profile:'balanced',order:setOrder(goal,options.type),traceTactics:true,...options});
const result=()=>Trace.records.map(JSON.parse).filter(r=>r.type==='action_result').at(-1)?.data;
function execute(p)
{
	const a=p.actions[0];assert(a,'action required');
	const id=Trace.tactical(ai,u,u.aiControl.order,[7,2],'balanced',p,false);
	ai.executeTacticalAction(u,a,{traceDecisionId:id});
	assert.equal(result().decisionId,id);
	return result();
}
function check(name,fn){fn();console.log('PASS',name);}

for(const terrain of ['web','glue_blob']){
	check(terrain+' stops the tactical path at entry; long route stays reachable',()=>{
		reset(2,16);trap(terrain,4);let q=plan(),r=q.rootState(),ctx=q.buildContext(r);
		const cell=ctx.matrices.places.find(p=>p.cell.join(',')==='4,2');
		assert(cell);assert.equal(cell.remainingMove,0);assert.equal(cell.attackScore,0);
		assert(!ctx.matrices.places.some(p=>p.cell[0]>4));
		assert(ai.getMultiSourceDistanceMap(u,[[2,2]]).distances[2][7]>0);
		assert.equal(ai.findMacroMovePath(u,[7,2]),null);
		const move=q.expand(r).find(n=>n.x===4&&n.lastAction==='move');
		assert(move);assert.equal(move.move,0);assert.equal(move.ap,1);assert.equal(move.attackPoints,1);
		assert(!q.expand(move).some(n=>['move','attack'].includes(n.lastAction)));
		assert.equal(u.features.move,16,'no actual mutation');
		const p=q.plan();assert.equal(p.actions[0].to.join(','),'4,2');
		const actual=execute(p);assert(actual.matches);assert.equal(actual.actual.pos.join(','),'4,2');assert.equal(actual.actual.move,0);
		assert.equal(actual.trapRemaining,true);assert.equal(callbacks,1);
	});
	for(const success of [false,true])check(terrain+' escape '+(success?'success':'failure')+' does not displace or spend AP/attack',()=>{
		reset(4);trap(terrain,4);roll=success?0:.99;const q=plan(),p=q.plan();
		assert.equal(p.actions[0].type,'escape');assert.equal(p.actions[0].via,'move');
		assert.equal(p.best.x,4);assert.equal(p.best.move,0);assert(p.diagnostics.forcedProgress.applied);
		assert.equal(ai.findMacroMovePath(u,[5,2]),null);
		const actual=execute(p);assert(actual.matches);assert.equal(actual.actual.pos.join(','),'4,2');
		assert.equal(actual.actual.move,0);assert.equal(actual.actual.ap,1);assert.equal(actual.actual.attackPoints,1);
		assert.equal(actual.trapRemaining,!success);assert.equal(u.aiControl.tacticalSpecialAction,undefined);
		assert.deepEqual([...ai.moveHistory(u)],['4,2']);
	});
}
check('blocked corridor: escape by melee attempt is not an attack',()=>{
	reset(4);trap('web',4);floor.delete('3,2');foe.mapX=5;units.push(foe);roll=0;
	const p=plan().plan();assert.equal(p.actions[0].via,'attack');
	const actual=execute(p);assert(actual.matches);assert.equal(actual.actual.attackPoints,1);
	assert.equal(foe.features.health,3);assert.equal(u.aiControl.tacticalSpecialAction,undefined);
});
check('Web escape also uses the animated callback path',()=>{
	reset(4);trap('web',4);animated=true;roll=0;
	const actual=execute(plan().plan());assert(actual.matches);assert.equal(actual.trapRemaining,false);assert.equal(callbacks,1);
});
check('immune spider crosses Web but not Glue; alternate legal path around trap',()=>{
	reset(2,5);trap('web',4);u.features.webImmunity=true;assert(!Policy.assess(u,4,2).movementTrap);
	let q=plan(),p=q.plan();assert.equal(p.best.x,7);assert.equal(p.best.move,0);assert(execute(p).matches);
	reset(2,5);u.features.webImmunity=true;trap('glue_blob',4);
	assert(Policy.assess(u,4,2).movementTrap);assert.equal(ai.findMacroMovePath(u,[7,2]),null);
	for(let x=2;x<=7;x++)floor.add(x+',1');
	q=plan();p=q.plan();assert.equal(p.best.x,7);assert(!p.actions[0].path.some(c=>c.join(',')==='4,2'));assert(execute(p).matches);
});
check('ranged action from trapped cell still allowed; melee is not',()=>{
	reset(4,4,{fire:{type:'fire',config:{range:4,damage:3}}});trap('web',4);foe.mapX=5;units.push(foe);
	const q=plan(),children=q.expand(q.rootState());
	assert(children.some(n=>n.lastAction==='fire'));assert(!children.some(n=>n.lastAction==='attack'));
	assert(children.some(n=>n.lastAction==='escape'));
});
const jump={jump:{type:'jump',config:{range:3,damage:5}}};
check('JUMP landing in Web/Glue consumes MOVE but not extra AP',()=>{
	for(const terrain of ['web','glue_blob']){
		reset(2,4,jump);trap(terrain,4);
		const q=plan(),root=q.rootState(),ctx=q.buildContext(root),provider=q.providers.find(p=>p.constructor.name==='AIJumpActionProvider');
		const metrics=provider.metrics(root,ctx,{x:4,y:2,occupant:null});assert.equal(metrics.attackScoreOnly,0);
		// Force testing the exact landing branch, not candidate ranking.
		const get=provider.getActions;provider.getActions=()=>[{type:'jump',to:[4,2],costAP:1,score:0,terminal:false}];
		const branch=q.expand(root).find(n=>n.lastAction==='jump');provider.getActions=get;
		assert(branch);assert.equal(branch.move,0);assert.equal(branch.ap,0);
		const j=new (run('JumpAbility'))();j.start(u);j.placeX=4;j.placeY=2;j.next=()=>{};j.jump();
		assert.equal(u.features.move,branch.move);assert.equal(u.features.abilityPoints,branch.ap);
		assert.equal(u.mapX,branch.x);assert.equal(u.aiControl.tacticalSpecialAction,undefined);
	}
});
check('escape via jump when MOVE is exhausted spends AP without displacement',()=>{
	reset(4,0,jump);trap('web',4);roll=0;context.abilities={jump:{ability:new (run('JumpAbility'))()}};
	const q=plan(),p=q.plan();assert.equal(p.actions[0]?.type,'escape');assert.equal(p.actions[0].via,'jump');
	const actual=execute(p);assert(actual.matches);assert.equal(actual.actual.ap,0);assert.equal(actual.trapRemaining,false);
	assert.equal(actual.actual.pos.join(','),'4,2');assert.equal(u.aiControl.tacticalSpecialAction,undefined);
});
check('before combat forced progress, after any real special action honest score (including GUARD retreat)',()=>{
	for(const action of ['attack','fire','gas','web']){
		reset(4,3);ai.threatSystem.getDangerAt=(u,x)=>x>4?100:0;
		const before=plan().plan();assert(before.diagnostics.forcedProgress.applied);assert(before.actions.length);
		ai.resetMoveHistory(u,action);
		const after=plan().plan();assert.equal(after.actions.length,0);assert(!after.diagnostics.forcedProgress.allowed);
		assert.equal(after.diagnostics.specialAction,action);assert.equal(after.diagnostics.root.score,after.score);
		assert(after.diagnostics.alternatives.length>0);
		ai.resetMoveHistory(u);assert.equal(u.aiControl.tacticalSpecialAction,action);
		ai.threatSystem.getDangerAt=(u,x)=>x>=4?100:0;
		const retreat=plan([7,2],{type:'guard'}).plan();assert.equal(retreat.actions[0]?.type,'move');assert(retreat.best.x<4);
		ai.startTurn();assert.equal(u.aiControl.tacticalSpecialAction,null);
	}
	reset(4,3,jump);ai.threatSystem.getDangerAt=(u,x)=>x>4?100:0;ai.resetMoveHistory(u,'jump');
	assert(plan().plan().diagnostics.forcedProgress.allowed);
});
check('after previous action a new beneficial attack remains possible',()=>{
	reset(4,3);foe.mapX=5;units.push(foe);ai.resetMoveHistory(u,'attack');
	const p=plan([5,2],{type:'engage'}).plan();assert.equal(p.actions[0]?.type,'attack');assert(!p.diagnostics.forcedProgress.allowed);
});
check('actual attack, safe retreat and next replan: flag survives until new turn',()=>{
	reset(4,4);foe.mapX=5;units.push(foe);roll=.99;
	const q=plan([5,2],{type:'engage'}),attack=q.expand(q.rootState()).find(n=>n.lastAction==='attack');
	assert(attack);ai.executeTacticalAction(u,attack.actions[0]);assert.equal(u.aiControl.tacticalSpecialAction,'attack');
	assert.equal(u.features.attackPoints,0);assert.equal(foe.features.health,3);
	ai.threatSystem.getDangerAt=(u,x)=>x>=4?100:0;
	const retreat=plan([5,2],{type:'engage'}).plan();
	assert.equal(retreat.best.x,3);assert.equal(retreat.actions[0].type,'move');assert(execute(retreat).matches);
	assert.equal(u.aiControl.tacticalSpecialAction,'attack');assert(u.features.move>0);
	// A second lane allows a new approach that does not repeat the movement history.
	for(let x=3;x<=5;x++)floor.add(x+',1');
	const stop=plan([5,2],{type:'engage'}).plan();
	assert.equal(stop.actions.length,0);assert(!stop.diagnostics.forcedProgress.allowed);assert(stop.diagnostics.alternatives.length>0);
});
check('enemy one-turn danger uses the same Web/Glue entry/exit semantics, including cache invalidation',()=>{
	reset(2,4);const Threat=run('AIThreatSystem'),threat=new Threat(ai);
	for(const terrain of ['web','glue_blob']){
		entities.length=0;foe.mapX=6;foe.mapY=2;foe.config.abilities={};foe.config.features.move=5;
		foe.features.webImmunity=false;units.push(foe);
		const e=trap(terrain,4);e.features.blocksLOS=false;
		const states=threat.buildMobilityEnvelope(foe);
		assert(states.some(s=>s.x===4&&s.move===0&&s.trapped));
		assert(!states.some(s=>s.x<4));
		threat.syncDynamicBlockers();const before=threat.getEnemyCache(foe);
		assert.equal(threat.getEnemyDangerAt(before,foe,u,3,2).melee,0);
		e.die();threat.syncDynamicBlockers();const after=threat.getEnemyCache(foe);
		assert.notEqual(after,before);assert(threat.getEnemyDangerAt(after,foe,u,3,2).melee>0);
		trap(terrain,6);foe.config.abilities={...jump,fire:{type:'fire',config:{range:4,damage:3}}};
		threat.syncDynamicBlockers();const stuck=threat.getEnemyCache(foe),danger=threat.getEnemyDangerAt(stuck,foe,u,5,2);
		assert.equal(stuck.states.length,1);assert.equal(danger.melee,0);assert.equal(danger.jump,0);assert(danger.fire>0);
		units.pop();
	}
	entities.length=0;trap('web',6);foe.features.webImmunity=true;assert(threat.buildMobilityEnvelope(foe).some(s=>s.x<6));
});
check('trace compares score components, alternatives and actual actions; disabled trace does not change policy',()=>{
	reset(2,4);ai.threatSystem.getDangerAt=(u,x)=>x*1.25;
	const p=plan([7,2]).plan(),d=p.diagnostics;
	assert(d.root.parts.danger>0);assert(d.alternatives.length<=3);
	for(const v of [d.root,d.chosen,...d.alternatives])assert(Math.abs(v.score-(v.parts.goal+v.parts.offense-v.parts.dangerCost+v.parts.terminalAdjustment))<1e-8);
	const p2=plan([7,2],{traceTactics:false}).plan();
	assert.equal(p2.diagnostics,undefined);assert.equal(p2.score,p.score);assert.equal(p2.actions.map(a=>a.label).join(','),p.actions.map(a=>a.label).join(','));
	assert(!p2.actions.some(a=>a.expected));const actual=execute(p);assert(actual.matches);assert.equal(Trace.pendingTactical.size,0);
	// A stale dispatch must be recorded as rejected, not a successful callback.
	reset(4);trap('web',4);const escape=plan().plan();entities.length=0;
	const id=Trace.tactical(ai,u,u.aiControl.order,[7,2],'balanced',escape,false);
	ai.executeTacticalAction(u,escape.actions[0],{traceDecisionId:id});
	assert.equal(result().status,'rejected');assert.equal(Trace.pendingTactical.size,0);
});
for(const f of ['aislots','aitraffic','aiguard','aihold','ainavigator','aiassemblyplanner'])
	run(fs.readFileSync(path.join(root,'aicontrol',f+'.js'),'utf8'));
const Traffic=run('AITrafficController'),Guard=run('AIGuardCoordinator'),Hold=run('AIHoldCoordinator'),Navigator=run('AIMoveToNavigator');
const openRoom=()=>{for(let y=1;y<=3;y++)for(let x=1;x<=8;x++)floor.add(x+','+y);};
const allyAt=(x,y,id=99)=>{const a={id,player,mapX:x,mapY:y,config:{name:'ally',features:{...feats},abilities:{}},features:{...feats},aiControl:{},getCurrentFeatures(){return this.features;}};units.push(a);player.units.push(a);return a;};
check('TC2: capability-driven trap, immunity and signature; no name-based detection',()=>{
	reset(4);const e={mapX:5,mapY:2,config:{name:'future_snare',features:{movementTrap:true,movementTrapImmunity:'snare'}},features:{blocksLOS:false},evaluateStep:()=>2};
	entities.push(e);assert(Policy.assess(u,5,2).movementTrap);assert(!Policy.slotAllowed(u,5,2));assert(!Policy.assess(u,5,2).blocked);
	assert(Policy.transitionCost(u,4,2,5,2)>0);assert.equal(Policy.tacticalTransitionCost(u,5,2,6,2),null);
	const threat=new (run('AIThreatSystem'))(ai);threat.syncDynamicBlockers();const rev=threat.revision;
	e.config.features.movementTrap=false;threat.syncDynamicBlockers();assert(threat.revision>rev);assert(Policy.slotAllowed(u,5,2));
	e.config.features.movementTrap=true;u.features.snareImmunity=true;assert(Policy.slotAllowed(u,5,2));
	delete u.features.snareImmunity;entities.length=0;entities.push({mapX:5,mapY:2,config:{name:'web'},features:{}});
	assert(!Policy.assess(u,5,2).movementTrap,'name alone is not a capability');
});
check('TC2: forced yield picks safe visited cell before open trap; trap allowed as last resort',()=>{
	for(const name of ['web','glue_blob']){
		reset(4);const traffic=new Traffic(ai);trap(name,5);ai.moveHistory(u).add('3,2');
		assert.equal(traffic.findYieldCell(u).join(','),'3,2');floor.delete('3,2');
		assert.equal(traffic.findYieldCell(u).join(','),'5,2');
		floor.add('3,2');u.features.webImmunity=true;assert.equal(traffic.findYieldCell(u).join(','),name==='web'?'5,2':'3,2');
	}
});
check('TC2: traffic chain and voluntary request prefer a legal non-trap destination',()=>{
	reset(4);openRoom();const traffic=new Traffic(ai),a=allyAt(5,2),b=allyAt(5,3,100);trap('web',5);
	const priority=100,request={priority};assert.equal(traffic.findFriendlyCandidates(u,request)[0],b);
	const provider=new (run('AITrafficRequestActionProvider'))({ai:{traffic,getTrafficPriority:()=>priority},unit:u,rootGoalDistance:5,goalProgressAt:(x,y)=>y===2?3:1});
	const state={x:4,y:2,move:4,actions:[],visited:new Set()};
	assert.equal(provider.getActions(state)[0].blocker,b);
	b.died=true;assert.equal(traffic.findFriendlyCandidates(u,request)[0],a);assert.equal(provider.getActions(state)[0].blocker,a);
	u.features.webImmunity=true;b.died=false;assert.equal(provider.getActions(state)[0].blocker,a);
});
check('TC2: GUARD reassigns newly trapped slot; no valid slot is cached without unsafe fallback',()=>{
	reset(4);openRoom();const guard=new Guard(ai),wizard=allyAt(4,1);
	u.aiControl.order=Order.create('guard',wizard,[4,1]);const order=u.aiControl.order;
	const first=guard.ensureAssignment(u,order);assert(first);
	trap('web',first.x,first.y);const second=guard.ensureAssignment(u,order);
	assert(second&&Policy.slotAllowed(u,second.x,second.y));assert.notEqual(first.x+','+first.y,second.x+','+second.y);
	for(const key of floor){const [x,y]=key.split(',').map(Number);if(x!==wizard.mapX||y!==wizard.mapY)trap('web',x,y);}
	assert.equal(guard.ensureAssignment(u,order),null);const group=guard.groups.get(wizard);
	assert.equal(guard.ensureAssignment(u,order),null);assert.equal(guard.groups.get(wizard),group);
	entities.length=0;assert(guard.ensureAssignment(u,order));
	u.features.webImmunity=true;for(const key of floor){const [x,y]=key.split(',').map(Number);trap('web',x,y);}
	assert(guard.ensureAssignment(u,order));assert(Policy.slotAllowed(u,second.x,second.y));
});
check('TC2: HOLD / assembly slots reject traps individually, revalidate cache and allow immune units',()=>{
	reset(4);openRoom();const hold=new Hold(ai),order=Order.create('hold',null,[4,2],{state:{radius:2}});
	u.aiControl.order=order;const first=hold.ensureAssignment(u,order);assert(first);
	trap('glue_blob',first.x,first.y);const second=hold.ensureAssignment(u,order);
	assert(second&&Policy.slotAllowed(u,second.x,second.y));assert.notEqual(first.x+','+first.y,second.x+','+second.y);
	const area=hold.getArea(order);for(const c of area.cells)trap('web',c.x,c.y);
	assert.equal(hold.ensureAssignment(u,order),null);const group=hold.getGroup(u,order);
	assert.equal(hold.ensureAssignment(u,order),null);assert.equal(hold.getGroup(u,order),group);
	entities.length=0;assert(hold.ensureAssignment(u,order));
	const mask=[23,24,25],assembly=Order.create('hold',null,[4,2],{state:{areaMode:'assembly',assemblyKey:'test',radius:1,allowedCells:mask}});
	u.aiControl.order=assembly;trap('web',3);trap('web',4);trap('glue_blob',5);
	assert.equal(hold.ensureAssignment(u,assembly),null);
	u.features.webImmunity=true;hold.startTurn();const immune=hold.ensureAssignment(u,assembly);
	assert(immune&&immune.x!==5);
	const navigator=new Navigator(ai),move=Order.create('move_to',null,[4,2],{state:{assemblyKey:'test',radius:1,allowedCells:mask}});
	u.features.webImmunity=false;
	assert.equal(navigator.areaCells(u,move).length,0);assert(!navigator.reached(u,move));assert.equal(navigator.goalFor(u,move,'balanced').join(','),'4,2');
	u.features.webImmunity=true;assert(navigator.reached(u,move));assert.equal(navigator.areaCells(u,move).length,2);
	const helper=new (run('AIAssemblyPlanner'))(ai);assert(helper.passable(4,2,[u]));assert(!helper.passable(5,2,[u]));
	u.features.webImmunity=false;assert.equal(helper.eta(u,{cells:mask}),Infinity);
	assert(helper.pathToArea(u,{cells:mask})===null);assert.equal(helper.slotCapacity({cells:mask},[u]),0);
	u.features.webImmunity=true;assert.equal(helper.slotCapacity({cells:mask},[u]),2);
});
check('TC2: stationary defender cannot reposition onto trap; ENGAGE and transit remain possible',()=>{
	reset(4);trap('web',5);ai.threatSystem.getDangerAt=(unit,x)=>x===5?0:100;
	for(const type of ['guard','hold']){
		const q=plan([4,2],{type});assert(!q.expand(q.rootState()).some(n=>n.x===5&&n.lastAction==='move'));
		const moving=plan([7,2],{type});assert(moving.expand(moving.rootState()).some(n=>n.x===5&&n.lastAction==='move'));
	}
	const attack=plan([7,2],{type:'engage'});assert(attack.expand(attack.rootState()).some(n=>n.x===5&&n.lastAction==='move'));
	u.features.webImmunity=true;const immune=plan([4,2],{type:'hold'});assert(immune.expand(immune.rootState()).some(n=>n.x===5&&n.lastAction==='move'));
});
check('TC2: trapped HOLD attempts escape before special action; post-action STOP remains legal',()=>{
	reset(4);trap('web',4);const q=plan([7,2],{type:'hold'}).plan();
	assert.equal(q.actions[0]?.type,'escape');assert(q.diagnostics.forcedProgress.applied);
	ai.resetMoveHistory(u,'fire');const after=plan([7,2],{type:'hold'}).plan();
	assert.equal(after.actions.length,0);assert(!after.diagnostics.forcedProgress.allowed);
});
check('TC2: successful traffic-interrupted macro recorded immediately; incomplete macro closed before next round',()=>{
	reset(4);const traffic=new Traffic(ai),a={type:'move',to:[5,2],expected:{pos:[5,2],move:0,ap:1,attackPoints:1,dead:false}};
	Trace.dispatch(u,a,'attempt',null,101);u.aiControl.macroMove={target:[5,2]};
	traffic.getState(u).pendingStep={fromX:4,fromY:2,toX:5,toY:2};u.mapX=5;u.features.move=0;
	assert(traffic.finishPendingStep(u));assert.equal(result().decisionId,101);assert.equal(result().status,'resolved');assert(result().matches);
	assert.equal(Trace.pendingTactical.size,0);assert(u.aiControl.macroMove,'trace must not modify scheduler state');
	reset(4);const b={...a,to:[7,2],expected:{...a.expected,pos:[7,2],move:1}};
	Trace.dispatch(u,b,'attempt',null,102);u.aiControl.macroMove={target:[7,2]};
	traffic.getState(u).pendingStep={fromX:4,fromY:2,toX:5,toY:2};u.mapX=5;u.features.move=3;
	traffic.finishPendingStep(u);assert.equal(Trace.pendingTactical.size,1,'non-final step stays pending');
	let ended=0;context.GameRunController={scheduleEndTurn(){ended++;}};
	ai.availableUnits=[];ai.passStage=ai.maxPassStages;AI.prototype.pass.call(ai,true);
	assert.equal(ended,1);ai.passStage=1;assert.equal(result().status,'interrupted');assert.equal(result().matches,null);
	assert.equal(result().actual.move,3);assert.equal(Trace.pendingTactical.size,0);
	Trace.dispatch(u,b,'attempt',null,103);context.ScenarioEvents.roundIndex++;
	u.features.move=4;Trace.completeMacroMove(u,'stale');assert.equal(result().actual,null);assert.equal(result().matches,null);
	context.ScenarioEvents.roundIndex--;
});

// TC3: exact physical MOVE vs weighted strategic distance.
for(const f of ['configs.js','entityfeatures.js','item.js'])run(fs.readFileSync(path.join(root,f),'utf8'));
context.clone=v=>JSON.parse(JSON.stringify(v));
const Pathfinder=run('AIPathfinder'),ThreatTC3=run('AIThreatSystem'),AreaTC3=run('AIHoldArea');
const kindsTC3={door:'DoorEntity',monster_generator:'MonsterGeneratorEntity',item:'ItemEntity',chest:'ContainerEntity',pentagram:'PentagramEntity',frog:'FrogEntity',mushroom:'MushroomEntity',fire:'FireEntity'};
function terrainTC3(name,x,y=2,features={}){
	const e=Object.assign(Object.create(run(kindsTC3[name]||'Entity').prototype),{
		mapX:x,mapY:y,config:entityConfigs[name],features:{...entityConfigs[name].features,...features},
		setDepthFromBottom(){},die(){entities.splice(entities.indexOf(this),1);}
	});
	entities.push(e);return e;
}
const edgesTC3=(x,y,nx,ny)=>[Policy.tacticalTransitionCost(u,x,y,nx,ny),Policy.transitionCost(u,x,y,nx,ny)];
check('TC3: all ordinary real entity types debit exactly one MOVE per step',()=>{
	for(const [name,features] of [
		['door',{open:true}],['door',{open:false}],['item',{}],['chest',{containerType:'low'}],
		['pentagram',{}],['frog',{}],['mushroom',{}],['monster_generator',{passable:true,stepCost:10}]
	]){
		reset(3,2);const e=terrainTC3(name,4,2,features);
		if(name==='door'&&!e.features.open)e.openForUnit=(unit,cb)=>{e.features.open=true;cb(true);};
		assert.deepEqual(edgesTC3(3,2,4,2),[1,1],name+' entry');
		assert.deepEqual(edgesTC3(4,2,5,2),[1,1],name+' exit');
		assert.equal(ai.getMultiSourceDistanceMap(u,[[3,2]],{tacticalMove:true,maxDist:2}).distances[2][5],2,name);
		const path=ai.findMacroMovePath(u,[5,2]);assert.equal(path.length,2,name);
		assert(ai.validMacroMovePath(u,[5,2],path),name);
		u.stepTo(4,2);assert.equal(u.features.move,1,name+' actual entry');assert.equal(u.mapX,4);
		u.stepTo(5,2);assert.equal(u.features.move,0,name+' actual exit');assert.equal(u.mapX,5);
	}
	for(const move of [1,2,3,6]){
		reset(4,move);terrainTC3('door',4,2,{open:true});
		const p=plan([7,2]).plan();assert.equal(p.actions[0].type,'move');
		assert(execute(p).matches);assert(u.mapX>4);
	}
	reset(4,1);terrainTC3('door',4,2,{open:true});terrainTC3('item',4);terrainTC3('pentagram',4);
	assert.deepEqual(edgesTC3(4,2,5,2),[1,1]);u.stepTo(5,2);assert.equal(u.mapX,5);assert.equal(u.features.move,0);
});
check('TC3: impassable endpoints, locked doors and immune fire',()=>{
	for(const [name,features] of [['door',{open:false,lock:{locked:true,type:'scenario'}}],['door',{open:false,lock:{locked:true,type:'key',keyId:'red'}}],['monster_generator',{passable:false}],['chest',{containerType:'tall'}]]){
		reset(3,5);const e=terrainTC3(name,4,2,features);
		assert.deepEqual(edgesTC3(3,2,4,2),[null,null],name);
		assert.equal(ai.getMultiSourceDistanceMap(u,[[3,2]]).distances[2][4],-1,name);
		assert.equal(Pathfinder.findPath(u,[3,2],[5,2]),null,name);
		assert(!ai.findMacroMovePath(u,[4,2]),name);
		if(name==='door'&&features.lock.type==='key'){
			u.features.items=[{uid:'key_wrong',configName:'key',params:{keyId:'blue'}}];
			assert(Policy.assess(u,4,2).blocked);
			u.features.items=[{uid:'key_right',configName:'key',params:{keyId:'red'}}];
			assert.deepEqual(edgesTC3(3,2,4,2),[1,1]);
		}
		if(name==='door'){e.features.open=true;assert.deepEqual(edgesTC3(3,2,4,2),[1,1]);}
	}
	reset(3,3);terrainTC3('fire',4);assert.deepEqual(edgesTC3(3,2,4,2),[null,null]);
	u.features.fireImmunity=true;assert.deepEqual(edgesTC3(3,2,4,2),[1,1]);u.stepTo(4,2);assert.equal(u.features.health,3);assert.equal(u.features.move,2);
	u.features.fireImmunity=false;assert.deepEqual(edgesTC3(4,2,5,2),[1,1]);
});
check('TC3: equal positive progress still provides a legal tactical candidate',()=>{
	reset(4,1);terrainTC3('door',4,2,{open:true});
	floor.delete('3,2');floor.add('5,1');
	const q=plan([7,2]),root=q.rootState();
	const p=q.informativeBest([{dist:1,goalScore:1,cell:[5,1]},{dist:1,goalScore:1,cell:[5,2]}],'goalScore',root,true);
	assert(p&&p.goalScore===1);
	assert(q.plan().actions.length>0);
});
check('TC3: stacked traps cannot be bypassed by harmless exit hooks; animated Glue waits',()=>{
	for(const name of ['web','glue_blob'])for(const anim of [false,true]){
		reset(4,3);const e=trap(name,4);terrainTC3('item',4);animated=anim;roll=0;
		assert.equal(Policy.tacticalTransitionCost(u,4,2,5,2),null);u.stepTo(5,2);
		assert.equal(u.mapX,4);assert.equal(u.features.move,0);assert(!entities.includes(e));assert.equal(callbacks,1);
	}
	reset(4,3);trap('web',4);trap('glue_blob',4);u.features.webImmunity=true;
	assert(Policy.assess(u,4,2).movementTrap);assert.equal(Policy.tacticalTransitionCost(u,4,2,5,2),null);
});
check('TC3: weighted trap exit and reverse Dijkstra, geometric navigator distance, zero MOVE',()=>{
	reset(2,3);trap('web',4);const start=[2,2],end=[6,2];
	const d=ai.getMultiSourceDistanceMap(u,[start]).distances;
	const r=ai.getMultiSourceDistanceMap(u,[end],{reverse:true}).distances;
	assert.equal(d[2][4],2);assert.equal(d[2][6],4+2*u.config.features.move);
	assert.equal(r[2][2],d[2][6]);assert.equal(Pathfinder.findPath(u,start,end).cost,d[2][6]);
	const nav=new Navigator(ai);assert.equal(nav.physicalDistance(u,start,end),4);
	assert.equal(ai.getMultiSourceDistanceMap(u,[start],{tacticalMove:true,maxDist:0}).distances[2][3],-1);
	u.features.move=0;assert.equal(ai.getMultiSourceDistanceMap(u,[start],{tacticalMove:true}).distances[2][3],-1);
	assert.equal(ai.getMultiSourceDistanceMap(u,[start],{maxDist:0}).distances[2][3],1);
	reset(2,3);trap('web',3);for(let x=2;x<=6;x++)floor.add(x+',1');
	assert.equal(nav.physicalDistance(u,[2,2],[6,2]),4);
	const path=Pathfinder.findPath(u,[2,2],[6,2],{riskPenalty:x=>x===3?3:0,maxSteps:4});
	assert.equal(path.cells.length,4);assert.equal(path.cost,7);
});
check('TC3: next-turn speed, JUMP landing passability and dynamic threat invalidation',()=>{
	reset(2,3,jump);u.config.features.move=2;u.states=[{name:'speed',data:{timeleft:2,multiplier:2}}];
	assert.equal(Policy.nextTurnMove(u),4);u.states[0].data.timeleft=1;assert.equal(Policy.nextTurnMove(u),2);u.states=[];
	const t=new ThreatTC3({...ai,player:enemy}),door=terrainTC3('door',4,2,{open:false,lock:{locked:true,type:'scenario'}});
	assert(!t.buildMobilityEnvelope(u).some(s=>s.x===4&&s.y===2));
	t.syncDynamicBlockers();const before=t.getEnemyCache(u);
	door.features.lock.locked=false;t.syncDynamicBlockers();
	assert.notEqual(t.getEnemyCache(u),before);assert(t.buildMobilityEnvelope(u).some(s=>s.x===4&&s.y===2));
	u.config.features.move=feats.move;
});
// Independent unweighted BFS: only the explicit terrain codes define its rules.
// Never calls AICellPolicy, AIPathfinder or the production Dijkstra.
check('TC3: independent BFS oracle on 45 deterministic maps (Dijkstra, A*, macro, threat, HOLD)',()=>{
	let seed=8245271;const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
	for(let i=0;i<45;i++){
		const move=i%7;reset(2,move);floor.clear();
		u.config.features.move=move;u.features.webImmunity=i%4===0;u.features.fireImmunity=i%5===0;
		const grid=Array.from({length:map.height},()=>Array.from({length:map.width},()=>Math.floor(rnd()*12)));
		grid[2][2]=i%2===0?1:0;
		for(let y=0;y<map.height;y++)for(let x=0;x<map.width;x++){
			const g=grid[y][x];if(g===2)continue;floor.add(x+','+y);
			if(g===1)terrainTC3('door',x,y,{open:true});
			if(g===3)terrainTC3('door',x,y,{open:false,lock:{locked:true,type:'scenario'}});
			if(g===4)terrainTC3('monster_generator',x,y,{passable:false});
			if(g===5)terrainTC3('item',x,y);
			if(g===6)trap('web',x,y);
			if(g===7)trap('glue_blob',x,y);
			if(g===8)terrainTC3('fire',x,y);
			if(g===9)terrainTC3('chest',x,y,{containerType:'tall'});
			if(g===10)allyAt(x,y,100+y*map.width+x);
		}
		const inside=(x,y)=>x>=0&&y>=0&&x<map.width&&y<map.height;
		const isTrap=g=>g===7||(g===6&&!u.features.webImmunity);
		const blocked=g=>[2,3,4,9].includes(g)||(g===8&&!u.features.fireImmunity);
		function bfs(ignoreUnits,restrict=()=>true){
			const d=grid.map(row=>row.map(()=>-1)),q=[[2,2]];d[2][2]=0;
			for(let j=0;j<q.length;j++){
				const [x,y]=q[j],cur=d[y][x];
				if(cur===move||isTrap(grid[y][x]))continue;
				for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
					if(!dx&&!dy)continue;const nx=x+dx,ny=y+dy;
					if(!inside(nx,ny)||!restrict(nx,ny)||d[ny][nx]>=0)continue;
					const g=grid[ny][nx];if(blocked(g)||(!ignoreUnits&&g===10))continue;
					d[ny][nx]=cur+1;q.push([nx,ny]);
				}
			}
			return d;
		}
		// Independent Bellman-Ford relaxation for weighted directed edges.
		// Trap strength = unit strength in this fixture, so expected escape
		// delay is exactly two base-MOVE budgets; risk is paid on entry.
		const risk=(x,y)=>(x+2*y)%3;
		function weighted(from,reverse=false){
			const d=grid.map(row=>row.map(()=>Infinity));d[from[1]][from[0]]=0;
			for(let iter=0;iter<map.width*map.height;iter++){
				let changed=false;
				for(let y=0;y<map.height;y++)for(let x=0;x<map.width;x++){
					if(blocked(grid[y][x]))continue;
					for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
						if(!dx&&!dy)continue;const nx=x+dx,ny=y+dy;
						if(!inside(nx,ny)||blocked(grid[ny][nx]))continue;
						const [fx,fy,tx,ty]=reverse?[nx,ny,x,y]:[x,y,nx,ny];
						const cost=1+(isTrap(grid[fy][fx])?2*Math.max(1,move):0)+risk(tx,ty);
						if(d[y][x]+cost<d[ny][nx]){d[ny][nx]=d[y][x]+cost;changed=true;}
					}
				}
				if(!changed)break;
			}
			return d;
		}
		if(i%3===0){
			const opts={onUnit:()=>true,riskPenalty:risk},from=[2,2];
			for(const reverse of [false,true]){
				const w=weighted(from,reverse),dm=ai.getMultiSourceDistanceMap(u,[from],{...opts,reverse}).distances;
				for(let y=0;y<map.height;y++)for(let x=0;x<map.width;x++){
					const exp=Number.isFinite(w[y][x])?w[y][x]:-1;
					assert.equal(dm[y][x],exp,'weighted '+i+' '+reverse+' '+x+','+y);
					const path=Pathfinder.findPath(u,reverse?[x,y]:from,reverse?from:[x,y],opts);
					assert.equal(path?.cost??-1,exp,'weighted A* '+i+' '+reverse+' '+x+','+y);
				}
			}
		}
		const expected=bfs(false),actual=ai.getMultiSourceDistanceMap(u,[[2,2]],{tacticalMove:true,maxDist:move}).distances;
		const threat=new ThreatTC3(ai),envelope=new Set(threat.buildMobilityEnvelope(u).map(s=>s.x+','+s.y)),hyp=bfs(true);
		const area=new AreaTC3(ai,[2,2],'radius',20),restricted=bfs(true,(x,y)=>area.contains(x,y));
		const hold=new Set(area.positionsFrom(2,2,move,u).map(s=>s.join(',')));
		for(let y=0;y<map.height;y++)for(let x=0;x<map.width;x++){
			const exp=expected[y][x],label='map '+i+' cell '+x+','+y;
			assert.equal(actual[y][x],exp,label+' Dijkstra');
			const p=Pathfinder.findPath(u,[2,2],[x,y],{maxSteps:move,maxCost:move,transitionCost:(fx,fy,tx,ty,opts)=>Policy.tacticalTransitionCost(u,fx,fy,tx,ty,opts)});
			assert.equal(p?.cost??-1,exp,label+' A*');
			if(exp>0){const macro=ai.findMacroMovePath(u,[x,y]);assert.equal(macro?.length,exp,label+' macro');assert(ai.validMacroMovePath(u,[x,y],macro));}
			assert.equal(envelope.has(x+','+y),hyp[y][x]>=0,label+' threat');
			assert.equal(hold.has(x+','+y),restricted[y][x]>=0,label+' HOLD');
		}
	}
	u.config.features.move=feats.move;
});

console.log('AI_TACTICAL_CORRECTNESS_PASS');
