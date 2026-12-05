// S1.5.1: actual Graph, A*, Dijkstra and tactical planner on a long dungeon.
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
const graph={width:W,height:H,mode:'generated',areaZone,cellZone,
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
const group=[unit(friend,3,6,8,false,3),unit(friend,4,6,8,false,4),unit(friend,5,6,8,false,5)];
const blocker=unit(third,14,6,4),blocker2=unit(enemy,38,6,3),defender=unit(enemy,69,6,4);
const Entity={getEntitiesAtMap(){return[];}};
const getUnitAtMap=(x,y,player)=> (player?player.units:all).find(u=>!u.died&&u.mapX===x&&u.mapY===y)||null;
const context=vm.createContext({console,map,wallsLayer,Entity,players,units:all,getUnitAtMap});
for(const f of ['aiconfig.js','aiheap.js','aithreat.js','aicellpolicy.js','aipathfinder.js','aiorder.js','aistrategicplanner.js',
	'aiassemblyplanner.js','aigraphstrategicplanner.js','ainavigator.js','aicontrol.js','aiturnplanner.js'])
	vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),context,{filename:f});
const cls=x=>vm.runInContext(x,context),AIOrder=cls('AIOrder'),AIControl=cls('AIControl'),Planner=cls('GraphStrategicPlanner');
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
const planner=new Planner(ai,{...cls('AI_GRAPH_S1_CONFIG'),maxActiveGoals:1});
const helper=planner.assemblyPlanner;
const visible=planner.visibleZones(graph),candidates=planner.generateCandidates(graph,visible,planner.observed(graph,visible));
const attack=candidates.find(g=>g.key==='wizard:1'),capture=candidates.find(g=>g.key==='zone:4');
assert.equal(attack.value,14.8,'other wizard must not add 100 to strategic defender strength');
assert.equal(attack.required,14);assert.equal(capture.required,13.4);
const maps=planner.unitDistances(group);
for(const u of group){
	const data=maps.get(u);assert.deepEqual(data.distances,ai.getDistanceMap(u,u.mapX,u.mapY,null,()=>true));
	const p=planner.pathFromMap(u,attack,maps);assert.deepEqual(Array.from(p.cells.at(-1)),[target.mapX,target.mapY]);
	assert(p.cells.some(([x,y])=>x===blocker.mapX&&y===blocker.mapY));
}
planner.assessCandidateRoutes(candidates,group,maps,graph);
assert.equal(attack.routeEstimate.ordinary,7);assert.equal(attack.required,21.75);
assert.equal(capture.routeEstimate.ordinary,7);assert.equal(capture.required,22.85);
assert.equal(attack.value,14.8);
// Overlapping paths and distinct branches: mean vs exact union, third player included.
const p1={cells:[[14,6],[38,6],[14,6],[69,6],[68,6]]},p2={cells:[[14,6]]},p3={cells:[]};
assert.equal(planner.routeAssessment([p1,p2,p3,null],attack,graph,true).ordinary,11/3);
assert.equal(planner.routeAssessment([p1,p2,p3],attack,graph).ordinary,7);
assert.equal(planner.routeAssessment([p1],attack,graph).wizards,0,'target-room wizard not double counted');
blocker.hidden=true;assert.equal(planner.routeAssessment([p1,p2],attack,graph).ordinary,3);blocker.hidden=false;
// A different wizard on a route counts 4, not 100; target-room term disappears.
otherWizard.mapX=38;otherWizard.mapY=6;
let route=planner.routeAssessment([p1,p2],attack,graph,true);
assert.equal(route.wizards,.5);assert.equal(planner.requiredNow(attack,graph,planner.enemyAssessment(attack,graph),route),4+1.25*(4+5.5)+2);
otherWizard.mapX=68;
// Locked troops of another operation do not bias the preliminary mean.
planner.goals.set('locked',{key:'locked',type:'CAPTURE_ZONE',phase:'ASSEMBLING',initialGroup:[group[0].id]});
planner.assessCandidateRoutes([attack],group,maps,graph);assert.equal(attack.routeEstimate.routeCount,2);planner.goals.clear();
// A blocker in a room is not equivalent to a blocker in a corridor.
blocker.mapX=24;blocker.mapY=6;
assert(helper.select(group,attack,graph,1).unsafe);blocker.mapX=14;
// Real initial selection must backtrack from the unsafe approach to the home room.
const selected=helper.select(group,attack,graph,1);
assert.equal(selected.selection.result,'selected');assert(selected.center[0]<=9,JSON.stringify(selected.center));
assert(selected.selection.candidates.some(c=>c.reason==='insufficient safe force to assembly'));
assert(selected.cells.every(k=>k%W<blocker.mapX));
// Manual maps retain strict local safety before assembly but allow combat after it.
const manual={...graph,mode:'watershed'};
const manualSafety=helper.safety(attack,manual),across=helper.path(group[0],[25,6]);
assert(helper.unsafeRoute(across,manualSafety));assert.equal(helper.unsafeRoute(across,manualSafety,false,true),null);
// Underestimated mean: the refined union is retained and recalculated next turn.
const refining=new Planner(ai,planner.config),preparing={key:attack.key,type:attack.type,phase:'PREPARING',lastStrength:0};
refining.goals.set(attack.key,preparing);refining.turn=1;
group[2].testStrength=4;
const under={...attack,required:18,assigned:group.map(u=>({unit:u}))};
refining.startOperation(preparing,under,graph,new Set());
assert.equal(preparing.phase,'PREPARING');assert.equal(preparing.requiredStrength,21.75);assert(preparing.routeRefinement);
assert.equal(preparing.initialGroup.length,0);
const far=unit(friend,55,6,1),trialGoal={...attack};
refining.assessCandidateRoutes([trialGoal],[...group,far],refining.unitDistances([...group,far]),graph);
assert(trialGoal.routeEstimate.refined);assert.equal(trialGoal.required,21.75);
blocker.died=true;
refining.assessCandidateRoutes([trialGoal],[...group,far],refining.unitDistances([...group,far]),graph);
assert(trialGoal.routeEstimate.refined);assert.equal(trialGoal.required,16.75);
blocker.died=false;far.died=true;group[2].testStrength=8;
// Run actual strategic planning and phase transitions; simulate arrivals and kills.
planner.plan();let state=planner.goals.get(attack.key);
assert(state&&state.phase==='ASSEMBLING',JSON.stringify(planner.lastDecision?.goals.map(g=>[g.key,g.phase])));
assert.equal(state.assemblyStage,0);assert(state.assembly.center[0]<=9);assert.equal(state.requiredStrength,21.75);
const arrive=(units,area)=>{const cells=area.cells.filter(k=>!getUnitAtMap(k%W,Math.floor(k/W))||units.includes(getUnitAtMap(k%W,Math.floor(k/W))));
	for(const [i,u] of units.entries()){const k=cells[i];u.mapX=k%W;u.mapY=Math.floor(k/W);}};
arrive(group,state.assembly);planner.plan();state=planner.goals.get(attack.key);
assert.equal(state.assemblyStage,1);assert.equal(state.phase,'ASSEMBLING');assert(state.assembly.center[0]>=24);
assert(state.maxRegroups>=2);assert(state.reinforcementWaitUsed);assert.equal(state.assemblyStartTurn,planner.turn);
assert.equal(state.initialGroup.length,3);assert(group.every(u=>AIOrder.is(ai.getOrder(u),'move_to')));
const firstRegroup=state.assembly.center.slice(),deadline=state.assemblyHardDeadline;
const regroupSave=JSON.parse(JSON.stringify(planner.exportState()));
const relocated=new Planner(ai,planner.config);assert(relocated.restoreState(regroupSave));relocated.turn=planner.turn+1;
blocker2.mapX=31;
const relocationState=relocated.goals.get(attack.key);
const relocationSafety=helper.safety(attack,graph);
assert(!helper.areaSafe(relocationState.assembly,relocationSafety.wizards,relocationSafety));
relocated.advanceOperation(relocationState,graph,new Set());
assert.equal(relocationState.phase,'ASSEMBLING');assert.equal(relocationState.assemblyStage,1);
assert.equal(relocationState.assemblyHardDeadline,deadline);assert(relocationState.reinforcementWaitUsed);
assert(helper.areaSafe(relocationState.assembly,relocationSafety.wizards,relocationSafety));
blocker2.mapX=38;

// Actual navigator may have no route because an enemy physically blocks it.
// Existing goalFor fallback still lets the real tactical planner attack the blocker.
const front=group[0];front.mapX=13;front.mapY=6;
const order=ai.getOrder(front),goal=ai.navigator.goalFor(front,order,'balanced');
assert.deepEqual(Array.from(goal),Array.from(state.assembly.center));
const tactical=new (cls('AITurnPlanner'))(ai,front,goal,{profile:'balanced',order}).plan();
assert.equal(tactical.actions[0]?.type,'attack');assert.equal(tactical.actions[0].target,blocker);
// No new units may join this roster, even if a laggard remains on the road.
const newcomer=unit(friend,3,5,20);blocker.died=true;
arrive(group.slice(0,2),state.assembly);planner.plan();state=planner.goals.get(attack.key);
assert.equal(state.assemblyStage,1);assert.equal(state.assemblyHardDeadline,deadline);
assert(AIOrder.is(ai.getOrder(group[0]),'hold'));assert(!state.initialGroup.includes(newcomer.id));
arrive(group,state.assembly);planner.plan();state=planner.goals.get(attack.key);
assert.equal(state.assemblyStage,2);assert(state.assembly.center[0]-firstRegroup[0]>=15);
assert.equal(state.requiredAtReady,16.75);assert.equal(state.routeAtReady.ordinary,3);
assert(!state.initialGroup.includes(newcomer.id));assert.equal(state.assemblyStartTurn,planner.turn);
assert.equal(state.assemblyHardDeadline,planner.turn+planner.config.maxAssemblyTurns);
const exported=JSON.parse(JSON.stringify(planner.exportState())),restored=new Planner(ai,planner.config);
assert(restored.restoreState(exported));assert.equal(restored.goals.get(attack.key).assemblyStage,2);
assert.equal(restored.goals.get(attack.key).assemblyHardDeadline,state.assemblyHardDeadline);
assert.deepEqual(restored.goals.get(attack.key).assemblyVisited,exported.goals.find(g=>g.key===attack.key).assemblyVisited);
// Insufficient force after regrouping must not request another wave.
const lossState=JSON.parse(JSON.stringify(state));lossState.initialGroup=[group[0].id];lossState.reinforcementMembers=[];
lossState.assemblyDeadline=planner.turn;lossState.assemblyHardDeadline=planner.turn;lossState.assemblyExtensionUsed=true;
const lossPlanner=new Planner(ai,planner.config);lossPlanner.turn=planner.turn;lossPlanner.goals.set(lossState.key,lossState);
arrive([group[0]],lossState.assembly);lossPlanner.readyCheck(lossState,graph,new Set(),true);
assert.equal(lossState.phase,'ABORTED');assert.equal(lossState.reinforcementMembers.length,0);
// Now finish the real operation: no next safe area >=15 cells closer, start ASSAULT.
blocker2.died=true;arrive(group,state.assembly);planner.plan();state=planner.goals.get(attack.key);
assert.equal(state.phase,'ASSAULT');assert.equal(state.requiredAtReady,14);assert.equal(state.routeAtReady.ordinary,0);
assert(group.every(u=>AIOrder.is(ai.getOrder(u),'engage')));assert(!state.initialGroup.includes(newcomer.id));
// Even if the target moves away, the fixed initial regroup budget cannot be renewed.
const capped=new Planner(ai,planner.config);assert(capped.restoreState(regroupSave));capped.turn=planner.turn+1;
const cappedState=capped.goals.get(attack.key);cappedState.maxRegroups=1;
arrive(group,cappedState.assembly);capped.readyCheck(cappedState,graph,new Set(),true);
assert.equal(cappedState.phase,'ASSAULT');assert.equal(cappedState.assemblyStage,1);
console.log('AI_STAGED_ASSAULT_PASS',{mean:true,union:true,multiplayer:true,initial:selected.center,regroups:state.assemblyStage,finalRequired:state.requiredAtReady,tacticalBlocker:true});
