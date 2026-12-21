// S1.2: real monitor, overlay, Graph state and ScenarioEventBus in a minimal DOM/Phaser harness.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..','Html');
class Element
{
	constructor(tag){this.tagName=tag.toUpperCase();this.style={};this.children=[];this.textContent='';this.value='';this.listeners={};this.attributes={};}
	appendChild(e){this.children.push(e);return e;}
	replaceChildren(){this.children=[];}
	setAttribute(k,v){this.attributes[k]=v;}
	addEventListener(k,v){this.listeners[k]=v;}
	click(){this.onclick?.();}
	contains(e){return this===e||this.children.some(c=>c.contains(e));}
	blur(){if(document.activeElement===this)document.activeElement=null;}
	remove(){}
}
const document={body:new Element('body'),listeners:{},activeElement:null,createElement:t=>new Element(t),addEventListener(k,v){(this.listeners[k]??=[]).push(v);}};
const key=(k,options={})=>{let prevented=false;for(const handler of document.listeners.keydown)handler({key:k,target:document.activeElement||document.body,preventDefault(){prevented=true;},...options});return prevented;};
let clock=0,download=null,saveCalls=0,shutdown=null,checkpoints=0;
class FakeBlob{constructor(parts){this.parts=parts;}}
const map={width:30,height:30,tileWidth:16,tileHeight:16,tileToWorldXY(x,y){return {x:x*16,y:y*16};}};
const scene={events:{once(type,fn){assert.equal(type,'shutdown');shutdown=fn;}},add:{}};
const drawn=[];
function graphic(text){const g={scene,active:true,text,destroy(){this.active=false;this.scene=null;},setDepth(){return this;},fillStyle(){},fillRect(){},lineStyle(){},strokeCircle(){},lineBetween(){}};drawn.push(g);return g;}
scene.add.graphics=()=>graphic();scene.add.text=(x,y,t)=>graphic(t);
const players=[],units=[],PlayerControl={human:'human',computer:'computer'};
const context=vm.createContext({console,document,players,units,map,PlayerControl,performance:{now:()=>clock},
	Blob:FakeBlob,URL:{createObjectURL(blob){download=JSON.parse(blob.parts.join(''));return 'blob:test';},revokeObjectURL(){}},
	TextEncoder,confirm:()=>true,buildGameSave(trace){assert.equal(trace,true);checkpoints++;return {testSave:true};},
	setTimeout:()=>{},localStorage:{getItem(){return '{"testSave":true}';}},saveGame(){saveCalls++;},
	AICombatValue:{unitValue:u=>u.strength},AIAssemblyPlanner:class {constructor(){} }});
function load(file){vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});}
for(const f of ['scenarioevents.js','aicontrol/aiconfig.js','aicontrol/aiheap.js','aicontrol/aitopologygraph.js','aicontrol/aistrategicposition.js','aicontrol/aiorder.js','aicontrol/aistrategicplanner.js','aicontrol/aigraphstrategicplanner.js','aicontrol/aigraph17planner.js','aicontrol/aigraph173bplanner.js','aicontrol/aigraph174bplanner.js','aicontrol/aitracerecorder.js','aicontrol/aistrategymonitor.js','aicontrol/aitest.js','aicontrol/aicontrol.js','aicontrol/aimessages.js','devgamecontrol.js','developertools.js'])load(f);
const get=s=>vm.runInContext(s,context),Monitor=get('AIStrategyMonitor'),AITest=get('AITest'),Order=get('AIOrder'),Events=get('ScenarioEvents'),Registry=get('AIStrategicPlannerRegistry'),Trace=get('AITraceRecorder'),AIControl=get('AIControl'),D=get('DeveloperTools');
context.GameRunController={state:'RUNNING',canToggle:()=>false};context.GameFlowWatchdog={setEnabled(){},events:[]};
D.init();
Registry.register('legacy',ai=>({ai,plan(){throw Error('monitor must never run plan');}}));
function makePlayer(name,control,planner='legacy',independent=false)
{
	const p={name,control,isIndependent:independent,units:[]};players.push(p);
	p.aiControl={player:p,strategicPlanner:null,id:planner,getStrategicPlannerName(){return this.id;},getOrder:u=>u.aiControl.order,
		getStrategicPlanner(){throw Error('monitor must not lazily instantiate a planner');},
		setStrategicPlanner(id){this.id=id;this.strategicPlanner=Registry.create(id,this);this.strategicPlanner.plan=()=>{throw Error('monitor must never run plan');};}};
	function unit(id,x,y,name,strength){const u={id,mapX:x,mapY:y,config:{name},strength,features:{health:2},player:p,scene,aiControl:{order:null}};p.units.push(u);units.push(u);return u;}
	p.wizard=unit(units.length+1,2,2,'wizard',100);p.fighter=unit(units.length+1,4,4,'troll',6);
	p.fighter.aiControl.order=Order.create('guard',p.wizard);p.aiControl.setStrategicPlanner(planner);return p;
}
const p1=makePlayer('Player 1','computer','graph'),p2=makePlayer('Player 2','computer'),human=makePlayer('Human','human'),ind=makePlayer('Independent','computer','legacy',true);
const graph=p1.aiControl.strategicPlanner,goal={key:'wizard:1',type:'ATTACK_WIZARD',phase:'ASSEMBLING',status:'ASSEMBLING',zoneId:4,requiredStrength:5,goalValue:14,assignedStrength:6,readiness:1,assembly:{center:[4,4],cells:[124,125,154,155],capacity:4,required:4},readyStrength:0,pendingStrength:6,potentialStrength:6,requiredAtReady:5,assemblyDeadline:9,assemblyHardDeadline:16};
graph.goals.set(goal.key,goal);graph.activeKeys=[goal.key];graph.assignments.set(p1.fighter,goal.key);graph.turn=1;
graph.lastDecision={turn:1,score:10,goals:[{...goal,x:2,y:2,required:5,value:14}],candidates:[],allocationDiagnostics:{steps:[],unassigned:[]}};
p1.fighter.aiControl.order=Order.create('hold',null,[4,4],{state:{assemblyKey:goal.key}});
const originalOrder=p1.fighter.aiControl.order;
D.setEnabled(true);D.attachGame(scene);Events.beginTurn(p1,0);key('F9');
assert.equal(Monitor.visible,true);assert.equal(Monitor.mode,'auto');assert.equal(Monitor.rows.size,2);assert.equal(Monitor.selected,p1);assert.equal(Monitor.renderer.player,p1);
assert.match(Monitor.summary.textContent,/Arrived now: 1\/1 \| Strength 6 \/ 5/);assert.match(Monitor.summary.textContent,/Last check: ready 0 pending 6/);
assert(Monitor.renderer.objects.some(o=>o.text?.startsWith('ASSEMBLY 6/5')));
// S1.7.1: live F9 position evaluation uses actual arrived HOLD and read-only knowledge.
{
	const saved=units.map(u=>({u,x:u.mapX,y:u.mapY,dead:u.died,invisible:u.features.invisible}));
	const savedGoals=graph.goals,savedKeys=graph.activeKeys,savedAssignments=graph.assignments,savedDecision=graph.lastDecision;
	const rooms=[{id:'home',x:2,y:2,w:1,h:1},{id:'hold',x:4,y:4,w:1,h:1},{id:'enemy',x:8,y:4,w:1,h:1}];
	const floor=new Set(['2,2','3,2','4,2','4,3','4,4','5,4','6,4','7,4','8,4']);
	graph.lastGraph=get('AITopologyGraph').build({width:30,height:30,isWall:(x,y)=>!floor.has(x+','+y),metadata:{rooms}});
	for(const u of units)if(u.player!==p1&&u!==p2.wizard&&u!==p2.fighter)u.died=true;
	p2.wizard.mapX=8;p2.wizard.mapY=4;p2.fighter.mapX=3;p2.fighter.mapY=2;p2.fighter.features.invisible=true;
	const hold={key:'zone:2',type:'HOLD_ZONE',zoneId:2,phase:'EXECUTING',requiredStrength:6};
	graph.goals=new Map([[hold.key,hold]]);graph.activeKeys=[hold.key];graph.assignments=new Map([[p1.fighter,hold.key]]);
	graph.lastDecision={...savedDecision,goals:[]};
	p1.fighter.aiControl.order=Order.create('hold',null,[4,4],{state:{graphGoalKey:hold.key,zoneId:2}});
	p1.aiControl.isUnitKnown=()=>{throw Error('position diagnostics must not call mutating knowledge API');};
	p1.aiControl.detectedInvisibleUnits=new Map();
	const View=get('AIStrategyView'),baseline=View.positionEvaluation(graph),order=p1.fighter.aiControl.order,state=JSON.stringify(graph.exportState());
	assert.equal(baseline.heldZones.join(','),'2');assert.equal(baseline.knownEnemyCount,1);assert.equal(baseline.wizardEnemyETA,null);
	assert.equal(View.positionEvaluation(graph),baseline,'unchanged live input is cached');
	Monitor.refresh(true);assert.match(Monitor.summary.textContent,/Position \(diagnostic\)/);assert.match(Monitor.summary.textContent,/Reliable HOLD: 2/);
	assert.match(View.positionDetails(graph),/Z2 \| yes/);assert.equal(View.graphDiagnostics(graph).positionEvaluation.score,baseline.score);
	p1.fighter.mapY=3;assert.equal(View.positionEvaluation(graph).heldZones.length,0,'incoming HOLD is not a barrier');p1.fighter.mapY=4;
	hold.requiredStrength=7;assert.equal(View.positionEvaluation(graph).heldZones.length,0,'insufficient actual strength');hold.requiredStrength=6;
	p1.aiControl.detectedInvisibleUnits.set(p2.fighter,2);const intruder=View.positionEvaluation(graph);
	assert.equal(intruder.knownEnemyCount,2);assert.notEqual(intruder.wizardEnemyETA,null);assert.equal(p1.aiControl.detectedInvisibleUnits.get(p2.fighter),2);
	p2.fighter.mapX=4;p2.fighter.mapY=4;assert.equal(View.positionEvaluation(graph).heldZones.length,0,'actual intrusion cancels topological barrier');
	assert.equal(JSON.stringify(graph.exportState()),state);assert.equal(p1.fighter.aiControl.order,order);
	for(const v of saved){v.u.mapX=v.x;v.u.mapY=v.y;v.u.died=v.dead;v.u.features.invisible=v.invisible;}
	delete p1.aiControl.isUnitKnown;delete p1.aiControl.detectedInvisibleUnits;
	graph.goals=savedGoals;graph.activeKeys=savedKeys;graph.assignments=savedAssignments;graph.lastDecision=savedDecision;graph.lastGraph=null;
	p1.fighter.aiControl.order=originalOrder;Monitor.refresh(true);
}
// Separate planner selection and diagnostic display must not run a strategy trial.
{
	const old=p2.aiControl.strategicPlanner;
	Monitor.changePlanner(p2,'graph17');const newPlanner=p2.aiControl.strategicPlanner;
	assert.equal(newPlanner.constructor.name,'Graph17StrategicPlanner');assert.equal(newPlanner.exportState().version,3);
	newPlanner.lastDecision={turn:2,goals:[],candidates:[],score:8,positionPortfolio:{current:40,transition:35,future:55,transitionDelta:-5,gain:20,combatBonus:0,eta:4,discount:2/3,prepBonus:0,trials:27,portfolioCount:4}};
	assert.match(get('AIStrategyView').summary(p2),/Portfolio: 40 → 35 → 55/);
	assert.match(AITest.formatGraphDecision(newPlanner),/trials 27 portfolios 4/);
	assert.equal(get('AIStrategyView').graphDiagnostics(newPlanner).positionPortfolio.transition,35);
	p2.aiControl.strategicPlanner=old;p2.aiControl.id='legacy';Monitor.refresh(true);
}
// S1.7.4a replaces S1.7.3b in the existing registry entry.
{
	const old=p2.aiControl.strategicPlanner;
	const registry=get('AIStrategicPlannerRegistry');assert(registry.has('graph')&&registry.has('graph17')&&registry.has('graph173b'));
	assert.equal(registry.list().length,5);assert(registry.has('graph174b'));
	const labels=Monitor.rows.get(p2).planner.children.map(e=>e.textContent);
	assert(labels.includes('Graph S1.7.4a')&&labels.includes('Graph S1.7.4b (Unlimited HOLD)')&&!labels.includes('Graph S1.7.3b'));
	Monitor.changePlanner(p2,'graph173b');const planner=p2.aiControl.strategicPlanner;
	assert.equal(planner.constructor.name,'Graph173bStrategicPlanner');assert.equal(planner.exportState().version,4);
	planner.lastDecision={turn:2,goals:[],candidates:[],score:8,positionPortfolio:{current:40,transition:35,base:25,future:55,eta:4,defenseForecast:[],baseLosses:[3],futureLosses:[],reinforcements:[{zoneId:3,saved:true,baseDeficit:10,futureDeficit:0,value:12,eta:2}],guardForecastRejected:2,offensiveFeasibility:{counts:{'unsupported route contact':3,'ready operation':1},examples:[]}}};
	assert.match(get('AIStrategyView').summary(p2),/35 → base 25 → 55/);
	assert.match(get('AIStrategyView').summary(p2),/REINFORCE Z3/);
	assert.match(get('AIStrategyView').summary(p2),/GUARD lookahead rejected 2/);
	assert.match(get('AIStrategyView').summary(p2),/Offensive trials: unsupported route contact 3/);
	Monitor.changePlanner(p2,'graph174b');const unlimited=p2.aiControl.strategicPlanner;
	assert.equal(unlimited.exportState().version,5);assert.equal(unlimited.config.maxHoldGoals,null);
	Monitor.select(p2);Monitor.refresh(true);assert.equal(Monitor.holdLimit.disabled,true);assert.equal(Monitor.holdLimit.value,'unlimited');
	Monitor.holdLimit.value='1';Monitor.holdLimit.onchange();assert.equal(unlimited.config.maxHoldGoals,null);
	unlimited.lastDecision={turn:2,goals:[],candidates:[],score:0,portfolioSearch:{visited:20,feasible:10,elapsedMs:12,mandatory:1,optional:4}};
	assert.match(get('AIStrategyView').summary(p2),/Portfolio search: 20 visited \/ 10 feasible/);
	assert.equal(get('AIStrategyView').graphDiagnostics(unlimited).portfolioSearch.visited,20);
	Monitor.changePlanner(p2,'graph173b');Monitor.refresh(true);assert.equal(Monitor.holdLimit.disabled,false);assert.equal(Monitor.holdLimit.value,'2');
	Monitor.changePlanner(p2,'graph17');assert.equal(p2.aiControl.strategicPlanner.constructor.name,'Graph17StrategicPlanner');
	assert.equal(p2.aiControl.strategicPlanner.exportState().version,3);
	p2.aiControl.strategicPlanner=old;p2.aiControl.id='legacy';Monitor.setMode('auto');Monitor.refresh(true);
}
const first=Monitor.renderer.objects.slice();Monitor.refresh();assert.equal(Monitor.renderer.objects[0],first[0]);
// Actual movement changes live readiness and redraws only this renderer.
p1.fighter.mapX=6;clock=250;Monitor.tick(scene);assert(first.every(o=>!o.active));assert.match(Monitor.summary.textContent,/Arrived now: 0\/1/);
Events.beginTurn(p2,1);assert.equal(Monitor.selected,p2);assert.equal(Monitor.renderer.player,p2);assert.match(Monitor.summary.textContent,/Legacy/);
Events.beginTurn(human,2);assert.equal(Monitor.renderer.objects.length,0);assert.equal(Monitor.selected,p2);
Monitor.rows.get(p1).name.click();assert.equal(Monitor.mode,'manual');assert.equal(Monitor.renderer.player,p1);Events.beginTurn(p2,1);assert.equal(Monitor.renderer.player,p1);
key(']');assert.equal(Monitor.selected,p2);Monitor.rows.get(p2).eye.click();assert.equal(Monitor.mode,'off');assert.equal(Monitor.renderer.objects.length,0);
Monitor.rows.get(p2).planner.value='graph';Monitor.rows.get(p2).planner.onchange();assert.equal(p2.aiControl.id,'graph');assert.equal(p1.aiControl.id,'graph');
assert.equal(Monitor.offensiveLimit.value,'2');assert.equal(Monitor.holdLimit.value,'2');
Monitor.offensiveLimit.value='3';Monitor.offensiveLimit.onchange();assert.equal(p2.aiControl.strategicPlanner.config.maxOffensiveGoals,3);assert.equal(graph.config.maxOffensiveGoals,2);
Monitor.holdLimit.value='1';Monitor.holdLimit.onchange();assert.equal(p2.aiControl.strategicPlanner.config.maxHoldGoals,1);assert.equal(graph.config.maxHoldGoals,2);
Monitor.setMode('auto');Events.beginTurn(p1,0);Monitor.details.open=true;Monitor.refresh();assert.match(Monitor.detail.textContent,/Candidates:/);
// F9 export works without changing F8 debugUnit or calculating a tactical plan.
AITest.debugUnit=human.fighter;AITest.buildPlan=()=>{throw Error('F9 must not run tactical plan');};
assert.equal(AITest.exportGameDiagnostics({player:p1,players:Monitor.eligible()}),true);assert.equal(saveCalls,1);assert.equal(download.selectedUnit,null);assert.equal(download.selectedPlayer,p1.name);assert.equal(download.strategyPlayers.length,2);assert.equal(download.graph.state.goals[0].key,goal.key);assert.equal(AITest.debugUnit,human.fighter);assert(!download.tactical);
// F8 overlay retains independent renderer; F9 takes ownership of strategic display only.
AITest.debugUnit=p1.fighter;AITest.setGuardOverlayMode('strategy:goals');assert.equal(Monitor.mode,'off');assert(AITest.strategyRenderer.objects.length>0);
Monitor.setMode('auto');assert.equal(AITest.guardOverlayMode,'none');assert.equal(AITest.strategyRenderer.objects.length,0);assert(Monitor.renderer.objects.length>0);
AITest.clearGuardOverlay();assert(Monitor.renderer.objects.length>0);
// Hidden manual shortcuts must switch between TWO living computer players.
Monitor.select(p1);document.activeElement=Monitor.modeSelect;key('F9');
assert(!Monitor.visible);assert.equal(document.activeElement,null);assert.equal(Monitor.renderer.player,p1);
assert(key(']'));assert.equal(Monitor.selected,p2);assert.equal(Monitor.renderer.player,p2);
assert(key('х',{code:'BracketLeft'}));assert.equal(Monitor.selected,p1);assert.equal(Monitor.renderer.player,p1);
assert(key('ъ',{code:'BracketRight'}));assert.equal(Monitor.selected,p2);assert.equal(Monitor.renderer.player,p2);
assert(!key('[',{target:new Element('input')}));assert.equal(Monitor.selected,p2);
assert(!key('[',{ctrlKey:true}));assert.equal(Monitor.selected,p2);
assert(!key('[',{repeat:true}));assert.equal(Monitor.selected,p2);
Monitor.setMode('off');assert(!key('['));assert(!key('ъ',{code:'BracketRight'}));
assert.equal(Monitor.mode,'off');assert.equal(Monitor.selected,p2);assert.equal(Monitor.renderer.objects.length,0);
key('F9');assert(Monitor.visible);assert(key('['));assert.equal(Monitor.mode,'manual');assert.equal(Monitor.selected,p1);
Monitor.setMode('auto');Events.beginTurn(p1,0);
// Restored state, no lastDecision; player death removes stale objects and selection.
graph.lastDecision=null;Monitor.refresh(true);assert.match(Monitor.summary.textContent,/restored\/current assignments/);
p1.wizard.died=true;Monitor.refresh(true);assert.equal(Monitor.rows.size,1);assert.equal(Monitor.renderer.objects.length,0);assert.equal(Monitor.selected,p2);
// F9 only hides the DOM. Auto follow, live redraw and manual hotkeys work while hidden.
Events.beginTurn(p2,1);const hiddenOverlay=Monitor.renderer.objects.slice();assert(hiddenOverlay.length);
key('F9');assert(!Monitor.visible);assert.equal(Monitor.renderer.objects[0],hiddenOverlay[0]);
p2.fighter.mapX++;clock+=250;Monitor.tick(scene);assert(hiddenOverlay.every(o=>!o.active));
Events.beginTurn(human,2);assert.equal(Monitor.renderer.objects.length,0);
Events.beginTurn(p2,1);assert.equal(Monitor.renderer.player,p2);
key(']');assert.equal(Monitor.mode,'manual');Events.beginTurn(human,2);assert.equal(Monitor.renderer.player,p2);
AITest.setGuardOverlayMode('strategy:goals');assert.equal(Monitor.mode,'off');assert.equal(Monitor.renderer.objects.length,0);
key('F9');assert(Monitor.visible);Monitor.setMode('auto');Events.beginTurn(p2,1);
// Recorder is off by default; no checkpoint, listener or data producer runs.
assert(!Trace.active());assert.equal(checkpoints,0);assert(!Events.listeners.has('*'));
Trace.record('strategy','never',()=>{throw Error('disabled producer must not run');});assert.equal(Trace.records.length,0);
// Real UI checkbox starts recording only its own channel.
Monitor.traceChecks.strategy.checked=true;Monitor.traceChecks.strategy.onchange();assert(Trace.enabled('strategy'));assert(!Trace.enabled('events'));assert.equal(checkpoints,1);
const beforeEvents=Trace.records.length;Events.emit('unit_died',{unit:human.fighter});assert.equal(Trace.records.length,beforeEvents);
const ai=p2.aiControl,pl=ai.strategicPlanner;ai.getStrategicPlanner=()=>pl;ai.isInvisibleUnit=u=>!!u.features.invisible;ai.detectedInvisibleUnits=new Map();
ai.isUnitKnown=()=>{throw Error('trace may not call mutating visibility method');};
pl.plan=mid=>{assert.equal(mid,false);pl.turn++;pl.lastDecision={turn:pl.turn,goals:[],candidates:[],score:0,reserved:[]};return 'planned';};
assert.equal(AIControl.prototype.planning.call(ai,false),'planned');
let entries=()=>Trace.records.map(JSON.parse);
let start=entries().find(e=>e.type==='strategy_start'),end=entries().find(e=>e.type==='strategy_decision');assert(start&&end);assert.equal(end.data.planningId,start.seq);assert.equal(end.data.graph.turn,pl.turn);
assert.equal(start.data.units[0].pos[0],p2.wizard.mapX);p2.wizard.mapX++;assert.equal(entries().find(e=>e.seq===start.seq).data.units[0].pos[0],start.data.units[0].pos[0]);
// Actual stepUnit / executeTacticalAction hooks, including rejected dispatch, no-plan hold and traffic.
Monitor.traceChecks.tactics.checked=true;Monitor.traceChecks.tactics.onchange();
const originalPlan={actions:[{type:'move',to:[8,8],label:'MOVE',cost:2}],score:1,best:{x:8,y:8,move:0,ap:1,actionScore:0}};
context.fakeResult=originalPlan;get('class TestTurnPlanner {plan(){return fakeResult;}};globalThis.AITurnPlanner=TestTurnPlanner');
Object.assign(ai,{ensureUnitAIControl:u=>u.aiControl,getAITestOverride:()=>null,getMainGoal:()=>[8,8],getTacticalProfile:()=> 'balanced',passStage:1,pass(){},
 executeTacticalAction:AIControl.prototype.executeTacticalAction,startMacroMove:()=>false});
AIControl.prototype.stepUnit.call(ai,p2.fighter);let decision=entries().find(e=>e.type==='tactical_decision');assert(decision);assert.equal(decision.data.selected.type,'move');
const dispatch=entries().filter(e=>e.type==='action_dispatch');assert.equal(dispatch.length,2);assert(dispatch.every(e=>e.data.decisionId===decision.seq));assert.equal(dispatch[1].data.status,'rejected');
context.fakeResult={actions:[],score:0,best:{x:4,y:4}};AIControl.prototype.stepUnit.call(ai,p2.fighter);assert(entries().some(e=>e.type==='tactical_decision'&&e.data.reason==='no progressing tactical action'));
get('AIMessageBus').send(p2.fighter,p2.wizard,'yield_request',{priority:10});assert(entries().some(e=>e.type==='traffic_message'));
// Event recording continues with F9 hidden, across human and computer turns.
Monitor.traceChecks.events.checked=true;Monitor.traceChecks.events.onchange();key('F9');assert(!Monitor.visible);
Events.beginTurn(human,2);Events.emitUnitPositionChange(human.fighter,4,4,5,4);Trace.combat(p2.fighter,human.fighter,'attack',true,false);
assert(entries().some(e=>e.type==='game_event'&&e.data.event==='unit_enter_cell'&&e.data.unitId===human.fighter.id));assert(entries().some(e=>e.type==='combat_result'));
Events.roundIndex=5;Events.endRound();assert.equal(checkpoints,2);
key('F9');Monitor.refresh();assert.match(Monitor.traceStatus.textContent,/Recording/);
for(const kind of Object.keys(Trace.flags))Trace.set(kind,false);assert(!Trace.active());assert(!Events.listeners.has('*'));
const paused=Trace.records.length;Trace.record('tactics','never',()=>{throw Error('off');});Events.endRound();assert.equal(Trace.records.length,paused);assert.equal(checkpoints,2);
assert(Trace.export());assert.equal(download.format,'chaos-ai-trace-v1');assert.equal(download.records.length,paused);assert.equal(checkpoints,2,'paused export never captures new snapshot');
assert(download.records.every((e,i)=>e.seq===i+1));
// Resume has a fresh checkpoint, cap stops all recording and preserves previous records.
Trace.set('events',true);assert.equal(checkpoints,3);const count=Trace.records.length;Trace.limitBytes=Trace.bytes+10;
Events.emit('unit_died',{unit:human.fighter});assert.equal(Trace.stopReason,'size limit reached');assert.equal(Trace.records.length,count);assert(!Trace.active());assert(!Events.listeners.has('*'));
Trace.set('events',true);assert(!Trace.active());Trace.limitBytes=32*1024*1024;
// Keep old game until explicitly cleared, do not mix histories.
Trace.attach({});assert(Trace.previousGame);assert.equal(Trace.records.length,count);Trace.set('strategy',true);assert(!Trace.active());Trace.reset();assert.equal(Trace.records.length,0);Trace.set('events',true);assert(Trace.enabled('events'));

shutdown();D.detachGame(scene);assert.equal(Monitor.scene,null);assert(!Monitor.visible);assert.equal(Monitor.rows.size,0);assert.equal(Events.listeners.has('turn_started'),false);assert(!Trace.active());assert(!Events.listeners.has('*'));
assert.equal(p1.fighter.aiControl.order,originalOrder);
console.log('AI_STRATEGY_MONITOR_AND_TRACE_PASS: hidden overlay, opt-in, real planning/dispatch hooks, events, pause/export, cap and shutdown');
