// S1.7.2 production planner with physical Dijkstra on a controlled dungeon.
// Arrivals/deaths are controlled fixture mutations, not simulated Phaser battles.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..','Html','aicontrol');
const W=74,H=13,index=(x,y)=>y*W+x,map={width:W,height:H,tileWidth:16,tileHeight:16};
const areaZone=new Int32Array(W*H),cellZone=new Int32Array(W*H),wall=new Set(),all=[];
const rooms=[[1,10],[22,30],[44,50],[62,72]];
for(let y=0;y<H;y++)for(let x=0;x<W;x++){
	const id=rooms.findIndex(([a,b])=>x>=a&&x<=b&&y>=1&&y<=11)+1;
	if(!id&&!(x>=1&&x<=72&&y===6))wall.add(index(x,y));
	areaZone[index(x,y)]=id;cellZone[index(x,y)]=id||Math.max(1,rooms.filter(([a])=>a<=x).length);
}
const graph={width:W,height:H,free:Uint8Array.from({length:W*H},(_,i)=>Number(!wall.has(i))),mode:'generated',areaZone,cellZone,
	zones:rooms.map(([a,b],i)=>({id:i+1,x:Math.floor((a+b)/2),y:6,area:(b-a+1)*11})),
	connections:rooms.slice(0,-1).map(([,b],i)=>({id:i+1,from:i+1,to:i+2,gateA:{x:b,y:6},gateB:{x:rooms[i+1][0],y:6}})),
	adjacency:[[],[1],[1,2],[2,3],[3]]};
const wallsLayer={getTileAt(x,y){return wall.has(index(x,y))?{properties:{collides:true}}:null;}};
const players=['A','B','C'].map(name=>({name,units:[],wizard:null})),[friend,enemy,third]=players;
function unit(player,x,y,strength=4,wizard=false,move=4){
	const u={id:all.length+1,player,mapX:x,mapY:y,died:false,testStrength:strength,
		features:{move,health:4,abilityPoints:1,attackPoints:1,strength:2,defense:2,attackCost:2},
		config:{name:wizard?'wizard':'chort',features:{move,health:4,attackCost:2}},aiControl:{order:null}};
	all.push(u);player.units.push(u);if(wizard)player.wizard=u;return u;
}
const ourWizard=unit(friend,2,2,100,true),target=unit(enemy,67,6,100,true),otherWizard=unit(third,68,6,100,true);
otherWizard.died=true;
const Entity={getEntitiesAtMap(){return[];}};
const getUnitAtMap=(x,y,player)=> (player?player.units:all).find(u=>!u.died&&u.mapX===x&&u.mapY===y)||null;
const context=vm.createContext({console,map,wallsLayer,Entity,players,units:all,getUnitAtMap});
for(const f of ['aiconfig.js','aiheap.js','aithreat.js','aicellpolicy.js','aipathfinder.js','aiorder.js','aistrategicplanner.js',
	'aiassemblyplanner.js','aigraphstrategicplanner.js','aistrategicposition.js','aigraph17planner.js','ainavigator.js','aicontrol.js','aiturnplanner.js'])
	vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),context,{filename:f});
const cls=x=>vm.runInContext(x,context),AIOrder=cls('AIOrder'),AIControl=cls('AIControl'),Planner=cls('Graph17StrategicPlanner');
// Fixed fixture values, with the production hit chance and expected damage formula.
cls('AICombatValue').unitValue=u=>u===u.player.wizard?100:u.testStrength;
const ai=Object.create(AIControl.prototype);
Object.assign(ai,{player:friend,threats:[],distantThreats:[],getTopologyGraph:()=>graph,isUnitKnown:u=>!u.died&&!u.hidden,
	computeEnemiesInfo(){},assignTargets(){},getWebPlanMap(){return null;},getOrder:u=>u.aiControl.order,
	ensureUnitAIControl:u=>u.aiControl,canStillAct:()=>true,getAITestOverride:()=>null,
	guardCoordinator:{getGameTurnStamp:()=>1},holdCoordinator:{areas:new Map(),groups:new Map()},
	threatSystem:{syncDynamicBlockers(){},getDangerAt:()=>0},traffic:{canRequestYield:()=>false},
	setOrder(u,o){u.aiControl.order=o;return o;},chooseGuardTarget(u){return this.setOrder(u,AIOrder.create('guard',ourWizard,[ourWizard.mapX,ourWizard.mapY]));}});
ai.navigator=new (cls('AIMoveToNavigator'))(ai);

const plain=x=>JSON.parse(JSON.stringify(x));
function rememberHold(p,id,group,required=4){
	const key='zone:'+id,z=graph.zones[id-1];
	p.goals.set(key,{key,type:'HOLD_ZONE',phase:'EXECUTING',status:'EXECUTING',zoneId:id,requiredStrength:required,goalValue:5});p.activeKeys.push(key);
	for(const u of group){p.assignments.set(u,key);p.writeOrder(u,p.goals.get(key),graph,[]);}
}
function makePlanner(config={}){const p=new Planner(ai,config);p.lastGraph=graph;p.turn=40;return p;}
const front=Array.from({length:4},(_,i)=>unit(friend,45+i,5,4,false,4));
const back=Array.from({length:5},(_,i)=>unit(friend,23+i,5,4,false,4));
const home=unit(friend,3,3,4,false,2);
const defender=unit(enemy,69,6,6,false,3);
const p=makePlanner({positionReplacementMargin:0});
rememberHold(p,3,front);rememberHold(p,2,back);
const graphBefore=JSON.stringify(plain(p.exportState()));
const available=front.concat(back,home),maps=p.unitDistances(available),enemies=p.known(),visible=p.visibleZones(graph),obs=p.observed(graph,visible),threats=p.holdThreats(graph,visible,obs);
const holds=graph.zones.map(z=>p.holdGoal(z,graph,obs,threats));
const h2=holds[1],h3=holds[2];
h2.required=4;h3.required=4;
p.evaluator=new (cls('AIStrategicPosition'))(graph,{home:[2,2],heldZones:[2,3],enemies:enemies.map(e=>({id:e.id,x:e.mapX,y:e.mapY,wizard:e===e.player.wizard,strength:p.strength(e)}))});
p.positionCache=new Map();p.baseline=p.position([2,3]);
const ctx={graph,enemies,available,maps,reserved:new Set(),edges:new Map(),trials:0,truncated:false};
const attack={key:'wizard:1',type:'ATTACK_WIZARD',target,targetId:target.id,enemies:[target],zoneId:4,x:67,y:6,value:100,required:12};
p.assessHoldRoutes([h2,h3],available,maps,graph);h2.capacity=h3.capacity=30;
const trials=[];p.trial([h2,h3,attack],ctx,r=>trials.push(r));
assert(trials.length,'real allocator trials');
assert.equal(JSON.stringify(plain(p.exportState())),graphBefore,'trial is pure');
const combined=trials.filter(r=>r.goals.find(g=>g.key===attack.key)?.op.ready&&r.goals.find(g=>g.key===attack.key).op.forces.length===2&&r.goals.find(g=>g.key===attack.key).op.forces.every(f=>f.zoneId===2||f.zoneId===3));
assert(combined.length,'two independent origins can cooperate');
const plan=combined[0],op=plan.goals.find(g=>g.key===attack.key).op;
assert.equal(op.strength,28);assert.equal(op.forces.length,2);
assert.equal(plan.goals.find(g=>g.key===h2.key).strength>=4,true);
assert.equal(plan.goals.find(g=>g.key===h3.key).strength>=4,true);
assert.equal(op.forces[0].contactTurn,op.forces[1].contactTurn);
assert(op.forces.find(f=>f.zoneId===3).startTurn>op.forces.find(f=>f.zoneId===2).startTurn,'nearer group waits on its own position');
assert.equal(plan.evaluation.transitionDelta,0,'adequate real garrisons survive mobilization');
assert(plan.evaluation.combatBonus>=100);
assert.equal(new Set([...plan.assignments.keys()]).size,plan.assignments.size);
assert(!p.withinLimits([h2,h3,{...attack,type:'CAPTURE_ZONE'}]),'capture reserves future hold capacity');
p.commit17(plan,ctx);const state=p.goals.get(attack.key);
const near=state.taskForces.find(f=>f.zoneId===3),far=state.taskForces.find(f=>f.zoneId===2);
assert.equal(state.phase,'SCHEDULED');assert.equal(near.launched,false);assert.equal(far.launched,true);
assert(p.members(near.memberIds).every(u=>AIOrder.is(ai.getOrder(u),'hold')&&ai.getOrder(u).state.zoneId===3));
assert(p.members(far.memberIds).every(u=>AIOrder.is(ai.getOrder(u),'engage')));
assert.equal(state.initialGroup.length,7);assert(!state.initialGroup.includes(home.id));
const restored=makePlanner();assert(restored.restoreState(plain(p.exportState())));assert.deepEqual(plain(restored.goals.get(attack.key).taskForces),plain(state.taskForces));
p.turn=near.startTurn;p.advance(graph,enemies,new Set(),holds);assert.equal(state.phase,'ASSAULT');
assert(state.taskForces.every(f=>f.launched));
for(const u of p.members(near.memberIds))p.resumeOrder(u);
assert(p.members(near.memberIds).every(u=>AIOrder.target(ai.getOrder(u))===target));
// A real planning call, including locked roster: a fresh summon cannot join.
const recruit=unit(friend,3,4,8,false,4);p.plan();
assert(p.goals.has(attack.key));assert(!p.goals.get(attack.key).initialGroup.includes(recruit.id));
assert.equal(p.lastDecision.positionPortfolio.trials>0,true);
console.log('S17 two-origin operation',plain(p.lastDecision.positionPortfolio));
// Transition losses remain undiscounted even if the future attack has a high value.
{
	const q=makePlanner({strategicRisk:.25,positionReplacementMargin:0});
	rememberHold(q,3,front);rememberHold(q,2,back);
	q.evaluator=new (cls('AIStrategicPosition'))(graph,{home:[2,2],heldZones:[2,3],enemies:enemies.map(e=>({id:e.id,x:e.mapX,y:e.mapY,wizard:e===e.player.wizard,strength:q.strength(e)}))});
	q.positionCache=new Map();q.baseline=q.position([2,3]);
	const all=[];q.trial([attack],{...ctx,edges:new Map()},r=>all.push(r));
	const release=all.find(r=>r.evaluation.transitionDelta<0&&r.goals[0].op.ready);
	assert(release,'releasing the cut costs real position');
	const e=release.evaluation;
	assert(Math.abs(e.score-(e.transitionDelta+.25*e.discount*(e.gain+e.combatBonus)))<1e-8);
	const weak=[home],wctx={...ctx,available:weak,maps:q.unitDistances(weak),edges:new Map()};
	q.goals.clear();q.assignments.clear();q.evaluator=new (cls('AIStrategicPosition'))(graph,{home:[2,2],enemies:enemies.map(e=>({id:e.id,x:e.mapX,y:e.mapY,wizard:e===e.player.wizard,strength:q.strength(e)}))});q.positionCache.clear();q.baseline=q.position([]);
	const incomplete=[];q.trial([attack],wctx,r=>incomplete.push(r));
	// The slow home unit may be outside the ETA bound, use a near unit instead.
	const nearWeak=[front[0]];q.trial([attack],{...wctx,available:nearWeak,maps:q.unitDistances(nearWeak),edges:new Map()},r=>incomplete.push(r));
	assert(incomplete.length);assert(incomplete.every(r=>r.evaluation.combatBonus===0&&r.evaluation.removedEnemyIds.length===0&&r.goals[0].status==='PREPARING'));
}
// Invasion of a real HOLD remains mandatory and does not create CAPTURE/CLEANUP there.
{
	const q=makePlanner({positionReplacementMargin:0});
	rememberHold(q,3,front);const intruder=unit(enemy,48,7,3,false,3);
	q.plan();const hold=q.goals.get('zone:3');
	assert(hold?.type==='HOLD_ZONE'&&hold.contested);assert(front.every(u=>q.assignments.get(u)==='zone:3'&&AIOrder.is(ai.getOrder(u),'hold')));
	assert(!q.lastDecision.candidates.some(g=>g.zoneId===3&&q.isOffensive(g.type)));
	intruder.died=true;
}
// CAPTURE completion establishes a HOLD even if the battle left an understrength garrison;
// CLEANUP has no such reservation. These are controlled state changes, not simulated battles.
{
	const q=makePlanner({positionReplacementMargin:0});target.mapX=5;target.mapY=6;defender.died=true;
	const roster=front.slice(0,2);for(let i=0;i<roster.length;i++){roster[i].mapX=64+i;roster[i].mapY=5;}
	const state={key:'zone:4',type:'CAPTURE_ZONE',zoneId:4,phase:'ASSAULT',status:'ASSAULT',requiredStrength:12,plannedStrength:8,
		initialGroup:roster.map(u=>u.id),taskForces:[{origin:'zone:3',zoneId:3,memberIds:roster.map(u=>u.id),launched:true,startTurn:30,contactTurn:33}],goalValue:12};
	q.goals.set(state.key,state);q.activeKeys=[state.key];for(const u of roster)q.assignments.set(u,state.key);
	q.plan();assert.equal(q.goals.get('zone:4')?.type,'HOLD_ZONE');assert(q.goalEvents.some(e=>e.reason==='captured and secured'));
	assert(roster.some(u=>q.assignments.get(u)==='zone:4'&&AIOrder.is(ai.getOrder(u),'hold')));
	assert(q.activeKeys.length<=4);
	const cleanup={...state,key:'cleanup:4',type:'CLEANUP_ZONE',phase:'ASSAULT',finished:false};
	q.goals.set(cleanup.key,cleanup);q.activeKeys.push(cleanup.key);for(const u of roster)q.assignments.set(u,cleanup.key);
	q.advance(graph,q.known(),new Set(),holds);assert(!q.goals.has(cleanup.key));assert(roster.every(u=>q.assignments.get(u)!==cleanup.key));
}
// No new strategic logic is used when the registry selects the old graph planner.
assert.equal(cls('AIStrategicPlannerRegistry').create('graph',ai).constructor.name,'GraphStrategicPlanner');
assert.equal(cls('AIStrategicPlannerRegistry').create('graph17',ai).constructor.name,'Graph17StrategicPlanner');
console.log('AI_GRAPH17_PASS: pure trials, joint transition score, two origins, launch schedule, freeze/save, contested, capture pin, cleanup and partial feasibility');
// CAPTURE/CLEANUP are evaluated as alternative outcomes of the same room, not independent bonuses.
{
	const q=makePlanner({positionReplacementMargin:0});
	target.mapX=67;target.mapY=6;defender.died=false;defender.mapX=27;defender.mapY=6;defender.testStrength=3;
	const soldier=unit(friend,9,6,8,false,4),avail=[soldier],known=q.known(),vis=q.visibleZones(graph),ob=q.observed(graph,vis),th=q.holdThreats(graph,vis,ob);
	q.evaluator=new (cls('AIStrategicPosition'))(graph,{home:[2,2],enemies:known.map(e=>({id:e.id,x:e.mapX,y:e.mapY,wizard:e===e.player.wizard,strength:q.strength(e)}))});
	q.positionCache=new Map();q.baseline=q.position([]);
	const hs=graph.zones.map(z=>q.holdGoal(z,graph,ob,th)),cs=q.makeCandidates(graph,vis,ob,th,known,hs).optional;
	const capture=cs.find(g=>g.zoneId===2&&g.type==='CAPTURE_ZONE'),cleanup=cs.find(g=>g.zoneId===2&&g.type==='CLEANUP_ZONE');
	assert(capture&&cleanup);assert(!q.compatible([capture],cleanup));
	const c={graph,enemies:known,available:avail,maps:q.unitDistances(avail),reserved:new Set(),edges:new Map(),trials:0,truncated:false};
	const results=[];q.trial([capture],c,r=>results.push(r));q.trial([cleanup],c,r=>results.push(r));
	assert.equal(results.length,2);const [cap,clean]=results;
	assert(cap.goals[0].op.ready&&clean.goals[0].op.ready);assert.equal(cap.evaluation.combatBonus,clean.evaluation.combatBonus);
	assert(cap.evaluation.futureHeld.includes(2));assert(!clean.evaluation.futureHeld.includes(2));assert(cap.score>clean.score,'the key room is worth retaining');
	// Same nominal army but no remaining hostile army: holding the cleared room adds nothing.
	target.died=true;const local=[defender];q.evaluator=new (cls('AIStrategicPosition'))(graph,{home:[2,2],enemies:local.map(e=>({id:e.id,x:e.mapX,y:e.mapY,wizard:false,strength:q.strength(e)}))});q.positionCache.clear();q.baseline=q.position([]);
	const equal=[];q.trial([capture],{...c,enemies:local,edges:new Map()},r=>equal.push(r));q.trial([cleanup],{...c,enemies:local,edges:new Map()},r=>equal.push(r));
	assert.equal(equal.length,2);assert(Math.abs(equal[0].score-equal[1].score)<1e-8);assert(q.better(equal[1],equal[0]),'do not reserve a useless permanent garrison');
}
console.log('AI_GRAPH17_CAPTURE_VS_CLEANUP_PASS');

// S1.7.3a: smooth external threat and physical entrance ETAs; no route double counting.
{
	const q=makePlanner(),visible=q.visibleZones(graph),zone=graph.zones[2];
	const local=unit(enemy,47,6,6,false,4),external=unit(enemy,58,6,12,false,2),wizard=unit(third,55,6,100,true,3);
	const Threat=cls('AIZoneThreatEvaluator'),report=()=>new Threat(q,graph,visible,[local,external,wizard]).get(3);
	const a=report(),ext=a.enemies.find(e=>e.enemyId===external.id),wiz=a.enemies.find(e=>e.enemyId===wizard.id);
	assert.equal(a.localThreat,6);assert.equal(ext.eta,4);assert.equal(ext.weight,.5);assert.equal(wiz.strength,4);
	assert(Math.abs(a.total-(6+6+4*2**(-wiz.eta/4)))<1e-8);
	external.mapX=59;const b=report();assert(b.total<a.total&&a.total-b.total<1,'no four-turn cliff');
	const h=q.holdGoal(zone,graph,{enemy:new Map([[3,[local]]]),own:new Map()},new Threat(q,graph,visible,[local,external,wizard]));
	assert.equal(h.required,b.total);assert(h.approachingThreat>0);
	const goal={...h,type:'CAPTURE_ZONE',holdRequired:h.holdBase},ctx={graph,enemies:[local,external,wizard],threats:new Threat(q,graph,visible,[local,external,wizard])};
	const without=q.required17(goal,ctx,{ordinary:0,wizards:0,enemyIds:[]}),withRoute=q.required17(goal,ctx,{ordinary:12,wizards:0,enemyIds:[external.id]});
	assert(Math.abs(withRoute-without-1.35*12*(1-b.enemies.find(e=>e.enemyId===external.id).weight))<1e-8,'external enemy counted once, at full strength on route');
	const nearby=unit(friend,43,6,4,false,4),slow=unit(friend,5,6,12,false,2),arrived=unit(friend,46,6,12,false,4);
	const timingCtx={graph,maps:q.unitDistances([nearby,slow,arrived])};
	const hold={...h,required:12};
	const late=q.garrisonTiming(hold,[nearby,slow],timingCtx);assert(late.lateGarrison&&late.presentStrength===0&&late.incomingStrength===16&&late.garrisonReadyETA>4);
	const timely=q.garrisonTiming(hold,[arrived],timingCtx);assert(!timely.lateGarrison&&timely.garrisonReadyETA===0);
	// The actual portfolio does not credit control if the assigned garrison is late.
	const outsideOnly=new Threat(q,graph,visible,[external]);
	const newHold=q.holdGoal(zone,graph,{enemy:new Map(),own:new Map()},outsideOnly);
	newHold.required=12;newHold.capacity=20;newHold.value=5;newHold.holdEligible=new Set([nearby,slow,arrived]);
	q.evaluator=new (cls('AIStrategicPosition'))(graph,{home:[2,2],enemies:[{id:external.id,x:external.mapX,y:external.mapY,strength:12}]});
	q.positionCache=new Map();q.baseline=q.position([]);
	const trial=(available)=>{const results=[];q.trial([newHold],{graph,enemies:[external],available,maps:q.unitDistances(available),reserved:new Set(),edges:new Map(),trials:0,truncated:false},r=>results.push(r));return results[0];};
	const slowTrial=trial([nearby,slow]),fastTrial=trial([arrived]);
	assert(slowTrial.goals[0].lateGarrison&&!slowTrial.evaluation.futureHeld.includes(3));
	assert(!fastTrial.goals[0].lateGarrison&&fastTrial.evaluation.futureHeld.includes(3));
	// Dead/unknown opponents are excluded by the actual planner snapshot.
	external.hidden=true;assert(!q.holdThreats(graph,visible,q.observed(graph,visible)).get(3).enemies.some(e=>e.enemyId===external.id));external.hidden=false;
	local.died=true;external.died=true;wizard.died=true;nearby.died=true;slow.died=true;arrived.died=true;
}
// CONTESTED survives a temporary retreat to an adjacent corridor, including a save/load.
{
	const q=makePlanner(),def=unit(friend,45,6,8,false,4),intruder=unit(enemy,48,6,5,false,3),zone=graph.zones[2];
	rememberHold(q,3,[def]);q.plan();assert(q.goals.get('zone:3')?.contested);
	def.mapX=43;def.mapY=6;
	const restored=makePlanner();assert(restored.restoreState(plain(q.exportState())));restored.plan();
	assert(restored.goals.get('zone:3')?.contested);assert.equal(restored.assignments.get(def),'zone:3');
	assert(AIOrder.is(ai.getOrder(def),'hold'));assert.equal(ai.getTacticalProfile(def),'balanced');
	for(const [u,key] of restored.assignments)if(key==='zone:3'){u.mapX=5;u.mapY=6;}
	const vis=restored.visibleZones(graph),ob=restored.observed(graph,vis);
	assert(!restored.holdGoal(zone,graph,ob,restored.holdThreats(graph,vis,ob)).contested,'distant retreat no longer pins the zone');
	def.died=true;intruder.died=true;
}
console.log('AI_GRAPH17_THREAT_CORRECTIONS_PASS: smooth ETA threat, local/wizard weighting, route dedup, garrison timing, contested roundtrip');


// S1.7.3a.1: home defense is a protected pool, not a territorial portfolio goal.
{
	for(const u of all)u.died=true;
	ourWizard.died=false;ourWizard.mapX=2;ourWizard.mapY=2;
	const a=unit(friend,3,3,5),b=unit(friend,4,3,4),c=unit(friend,5,3,4),reserve=unit(friend,25,5,12);
	const foe=unit(enemy,29,6,24,false,4),q=makePlanner({positionReplacementMargin:0});
	rememberHold(q,1,[a,b,c],3);q.plan();
	let d=q.wizardDefenseInfo;
	assert.equal(d.mode,'PREALERT');assert(d.requiredStrength>10&&d.requiredStrength<13);
	assert.equal(d.guardPresentStrength,13);assert.equal(d.guardIncomingStrength,0);assert(d.controlled);
	assert(!q.goals.has('zone:1'));assert(!q.lastDecision.candidates.some(g=>g.zoneId===1&&g.type==='HOLD_ZONE'));
	assert(q.baseline.heldZones.includes(1));assert(q.lastDecision.positionPortfolio.transitionHeld.includes(1));
	assert([a,b,c].every(u=>AIOrder.is(ai.getOrder(u),'guard')&&!q.assignments.has(u)&&q.defenseReserved.has(u)));
	assert(!q.defenseReserved.has(reserve),'only the mandatory guard pool is unavailable');
	assert.equal(ai.threats.length,0);
	// The one-turn hysteresis applies to PREALERT release, including a save/load.
	foe.mapX=33;q.plan();assert.equal(q.wizardDefenseInfo.mode,'PREALERT');
	const restored=makePlanner();assert(restored.restoreState(plain(q.exportState())));restored.plan();assert.equal(restored.wizardDefenseInfo.mode,'PREALERT');
	foe.mapX=37;ai.distantThreats=[foe];restored.plan();assert.equal(restored.wizardDefenseInfo.mode,'NORMAL');assert.equal(ai.threats.length,0,'old ranged attack report does not pin a remote enemy');
	// Enemy enters the home room. INTERCEPT and GUARD use disjoint units.
	foe.mapX=9;foe.mapY=6;foe.testStrength=8;restored.plan();d=restored.wizardDefenseInfo;
	assert.equal(d.mode,'INTERCEPT');assert(d.interceptStrength>=8);assert(d.guardPresentStrength+d.guardIncomingStrength>=3);
	assert(!d.guardIds.some(id=>d.interceptIds.includes(id)));assert(!d.controlled);assert(!restored.baseline.heldZones.includes(1));
	assert(restored.lastDecision.candidates.every(g=>g.zoneId!==1||g.type==='ATTACK_WIZARD'));
	// FIRE can threaten without walking all the way to the wizard.
	foe.mapX=20;foe.mapY=6;foe.config.abilities={fire:{type:'fire',config:{range:20,damage:3}}};foe.config.features.abilityPoints=1;
	context.checkLineOfSight=()=>true;
	const th=restored.holdThreats(graph,restored.visibleZones(graph),restored.observed(graph,restored.visibleZones(graph)),[foe]);
	assert.equal(th.attackETA(foe,ourWizard),1);restored.plan();assert.equal(restored.wizardDefenseInfo.mode,'INTERCEPT');
	// The wizard moves into a different held room: the old room is no longer special.
	foe.died=true;ourWizard.mapX=25;ourWizard.mapY=6;rememberHold(restored,2,[reserve]);restored.plan();
	assert.equal(restored.wizardDefenseInfo.homeZone,2);assert(!restored.goals.has('zone:2'));assert(AIOrder.is(ai.getOrder(reserve),'guard'));
	const waiting={key:'wizard:1',type:'ATTACK_WIZARD',phase:'SCHEDULED',zoneId:4,taskForces:[{memberIds:[reserve.id],zoneId:2,launched:false}]};
	restored.writeOrder(reserve,waiting,graph,[]);assert(AIOrder.is(ai.getOrder(reserve),'guard'));assert.equal(ai.getOrder(reserve).state.graphGoalKey,waiting.key);
	// Corridor: no fictitious control of the nearest room and no home HOLD ban.
	ourWizard.mapX=16;ourWizard.mapY=6;restored.plan();assert.equal(restored.wizardDefenseInfo.homeZone,0);assert(!restored.wizardDefenseInfo.controlled);
	delete context.checkLineOfSight;
}
// Incoming but late home defenders cannot manufacture a reliable future barrier.
{
	for(const u of all)u.died=true;
	ourWizard.died=false;ourWizard.mapX=2;ourWizard.mapY=2;
	const remote=unit(friend,45,5,16,false,1),foe=unit(enemy,29,6,24,false,4),q=makePlanner();
	q.plan();const d=q.wizardDefenseInfo;
	assert.equal(d.mode,'PREALERT');assert.equal(d.guardPresentStrength,0);assert.equal(d.guardIncomingStrength,16);
	assert(!d.controlled&&!d.futureControlled);assert(!q.baseline.heldZones.includes(1));assert(q.defenseReserved.has(remote));
	assert(!q.lastDecision.positionPortfolio.futureHeld.includes(1));
	ourWizard.died=true;q.plan();assert.equal(q.wizardDefenseInfo,null);
}
console.log('AI_GRAPH17_WIZARD_DEFENSE_PASS: home conversion, reserved pool, alert/hysteresis/save, intercept, FIRE range, waiting GUARD, corridor and late arrival');
