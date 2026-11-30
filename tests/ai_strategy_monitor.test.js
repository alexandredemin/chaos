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
	remove(){}
}
const document={body:new Element('body'),listeners:{},activeElement:null,createElement:t=>new Element(t),addEventListener(k,v){(this.listeners[k]??=[]).push(v);}};
const key=k=>{for(const handler of document.listeners.keydown)handler({key:k,target:document.body,preventDefault(){}});};
let clock=0,download=null,saveCalls=0,shutdown=null;
class FakeBlob{constructor(parts){this.parts=parts;}}
const map={width:30,height:30,tileWidth:16,tileHeight:16,tileToWorldXY(x,y){return {x:x*16,y:y*16};}};
const scene={events:{once(type,fn){assert.equal(type,'shutdown');shutdown=fn;}},add:{}};
const drawn=[];
function graphic(text){const g={scene,active:true,text,destroy(){this.active=false;this.scene=null;},setDepth(){return this;},fillStyle(){},fillRect(){},lineStyle(){},strokeCircle(){},lineBetween(){}};drawn.push(g);return g;}
scene.add.graphics=()=>graphic();scene.add.text=(x,y,t)=>graphic(t);
const players=[],units=[],PlayerControl={human:'human',computer:'computer'};
const context=vm.createContext({console,document,players,units,map,PlayerControl,performance:{now:()=>clock},
	Blob:FakeBlob,URL:{createObjectURL(blob){download=JSON.parse(blob.parts[0]);return 'blob:test';},revokeObjectURL(){}},
	setTimeout:()=>{},localStorage:{getItem(){return '{"testSave":true}';}},saveGame(){saveCalls++;},
	AICombatValue:{unitValue:u=>u.strength},AIAssemblyPlanner:class {constructor(){} }});
function load(file){vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});}
for(const f of ['scenarioevents.js','aicontrol/aiconfig.js','aicontrol/aiorder.js','aicontrol/aistrategicplanner.js','aicontrol/aigraphstrategicplanner.js','aicontrol/aistrategymonitor.js','aicontrol/aitest.js'])load(f);
const get=s=>vm.runInContext(s,context),Monitor=get('AIStrategyMonitor'),AITest=get('AITest'),Order=get('AIOrder'),Events=get('ScenarioEvents'),Registry=get('AIStrategicPlannerRegistry');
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
Monitor.attach(scene);Events.beginTurn(p1,0);key('F9');
assert.equal(Monitor.visible,true);assert.equal(Monitor.mode,'auto');assert.equal(Monitor.rows.size,2);assert.equal(Monitor.selected,p1);assert.equal(Monitor.renderer.player,p1);
assert.match(Monitor.summary.textContent,/Arrived now: 1\/1 \| Strength 6 \/ 5/);assert.match(Monitor.summary.textContent,/Last check: ready 0 pending 6/);
assert(Monitor.renderer.objects.some(o=>o.text?.startsWith('ASSEMBLY 6/5')));
const first=Monitor.renderer.objects.slice();Monitor.refresh();assert.equal(Monitor.renderer.objects[0],first[0]);
// Actual movement changes live readiness and redraws only this renderer.
p1.fighter.mapX=6;clock=250;Monitor.tick(scene);assert(first.every(o=>!o.active));assert.match(Monitor.summary.textContent,/Arrived now: 0\/1/);
Events.beginTurn(p2,1);assert.equal(Monitor.selected,p2);assert.equal(Monitor.renderer.player,p2);assert.match(Monitor.summary.textContent,/Legacy/);
Events.beginTurn(human,2);assert.equal(Monitor.renderer.objects.length,0);assert.equal(Monitor.selected,p2);
Monitor.rows.get(p1).name.click();assert.equal(Monitor.mode,'manual');assert.equal(Monitor.renderer.player,p1);Events.beginTurn(p2,1);assert.equal(Monitor.renderer.player,p1);
key(']');assert.equal(Monitor.selected,p2);Monitor.rows.get(p2).eye.click();assert.equal(Monitor.mode,'off');assert.equal(Monitor.renderer.objects.length,0);
Monitor.rows.get(p2).planner.value='graph';Monitor.rows.get(p2).planner.onchange();assert.equal(p2.aiControl.id,'graph');assert.equal(p1.aiControl.id,'graph');
Monitor.limit.value='3';Monitor.limit.onchange();assert.equal(p2.aiControl.strategicPlanner.config.maxActiveGoals,3);assert.notEqual(graph.config.maxActiveGoals,3);
Monitor.setMode('auto');Events.beginTurn(p1,0);Monitor.details.open=true;Monitor.refresh();assert.match(Monitor.detail.textContent,/Candidates:/);
// F9 export works without changing F8 debugUnit or calculating a tactical plan.
AITest.debugUnit=human.fighter;AITest.buildPlan=()=>{throw Error('F9 must not run tactical plan');};
assert.equal(AITest.exportGameDiagnostics({player:p1,players:Monitor.eligible()}),true);assert.equal(saveCalls,1);assert.equal(download.selectedUnit,null);assert.equal(download.selectedPlayer,p1.name);assert.equal(download.strategyPlayers.length,2);assert.equal(download.graph.state.goals[0].key,goal.key);assert.equal(AITest.debugUnit,human.fighter);assert(!download.tactical);
// F8 overlay retains independent renderer; F9 takes ownership of strategic display only.
AITest.debugUnit=p1.fighter;AITest.setGuardOverlayMode('strategy:goals');assert.equal(Monitor.mode,'off');assert(AITest.strategyRenderer.objects.length>0);
Monitor.setMode('auto');assert.equal(AITest.guardOverlayMode,'none');assert.equal(AITest.strategyRenderer.objects.length,0);assert(Monitor.renderer.objects.length>0);
AITest.clearGuardOverlay();assert(Monitor.renderer.objects.length>0);
// Restored state, no lastDecision; player death removes stale objects and selection.
graph.lastDecision=null;Monitor.refresh(true);assert.match(Monitor.summary.textContent,/restored\/current assignments/);
p1.wizard.died=true;Monitor.refresh(true);assert.equal(Monitor.rows.size,1);assert.equal(Monitor.renderer.objects.length,0);assert.equal(Monitor.selected,p2);
key('F9');assert(!Monitor.visible);assert.equal(Monitor.renderer.objects.length,0);key('F9');assert(Monitor.visible);
shutdown();assert.equal(Monitor.scene,null);assert(!Monitor.visible);assert.equal(Monitor.rows.size,0);assert.equal(Events.listeners.has('turn_started'),false);
assert.equal(p1.fighter.aiControl.order,originalOrder);
console.log('AI_STRATEGY_MONITOR_PASS: player selection, modes, planner switch, live assembly, F8 isolation, snapshot and shutdown');
