// S1.4 regressions: production A*, Dijkstra, safe roster and capture balance.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..','Html','aicontrol');
const W=44,H=20,wall=new Set(),enemies=[],all=[],index=(x,y)=>y*W+x;
const map={width:W,height:H,tileWidth:16,tileHeight:16};
const wallsLayer={getTileAt(x,y){return wall.has(index(x,y))?{properties:{collides:true}}:null;}};
function layout(){wall.clear();for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    if(!((x>=1&&x<=9&&y>=1&&y<=10)||(x>=20&&x<=28&&y>=1&&y<=10)||(x>=10&&x<=19&&y===5)))wall.add(index(x,y));
}}
layout();
const friend={name:'friend',units:[],wizard:null},enemy={name:'enemy',units:[],wizard:null};
const players=[friend,enemy];let nextId=1;
function unit(pl,x,y,wizard=false){const u={id:nextId++,mapX:x,mapY:y,player:pl,died:false,
    features:{move:4,health:4,abilityPoints:1},config:{name:wizard?'wizard':'chort',features:{move:4,health:4}},aiControl:{order:null}};
    pl.units.push(u);all.push(u);if(wizard)pl.wizard=u;return u;}
const ourWizard=unit(friend,3,3,true),theirWizard=unit(enemy,26,5,true);
const u1=unit(friend,3,5),u2=unit(friend,4,5);
const Entity={getEntitiesAtMap(){return[];}};
function getUnitAtMap(x,y){return all.find(u=>!u.died&&u.mapX===x&&u.mapY===y)||null;}
const areaZone=new Int32Array(W*H),cellZone=new Int32Array(W*H);
for(let y=1;y<=10;y++)for(let x=1;x<=9;x++)areaZone[index(x,y)]=1;
for(let y=1;y<=10;y++)for(let x=20;x<=28;x++)areaZone[index(x,y)]=2;
for(let y=0;y<H;y++)for(let x=0;x<W;x++)cellZone[index(x,y)]=areaZone[index(x,y)]|| (x<20?1:2);
const graph={width:W,height:H,mode:'generated',areaZone,cellZone,
    zones:[{id:1,x:5,y:5,area:90},{id:2,x:24,y:5,area:90}],
    connections:[{id:1,from:1,to:2,gateA:{x:9,y:5},gateB:{x:20,y:5},length:12,path:[]}],adjacency:[[],[1],[1]]};
const context=vm.createContext({console,map,wallsLayer,Entity,players,units:all,getUnitAtMap,
    checkLineOfSight(){return true;},AICombatValue:{unitValue(u){return u===u.player.wizard?100:(u.testStrength??4);}}});
function load(file){vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});}
for(const f of ['aiconfig.js','aiheap.js','aicellpolicy.js','aipathfinder.js','aiorder.js','aistrategicplanner.js',
    'aiassemblyplanner.js','aigraphstrategicplanner.js','ainavigator.js','aihold.js','aicontrol.js'])load(f);
const cls=x=>vm.runInContext(x,context);
const AIOrder=cls('AIOrder'),GraphStrategicPlanner=cls('GraphStrategicPlanner'),
    AIAssemblyPlanner=cls('AIAssemblyPlanner'),AIMoveToNavigator=cls('AIMoveToNavigator');
class FakeAI
{
    constructor(){this.player=friend;this.threats=[];this.distantThreats=[];this.threatSystem={syncDynamicBlockers(){},getDangerAt(){return 0;}};
        this.guardCoordinator={getGameTurnStamp(){return 1;}};this.holdCoordinator={areas:new Map(),groups:new Map()};this.orders=0;this.navigator=new AIMoveToNavigator(this);}
    getTopologyGraph(){return graph;}
    getOrder(u){return u.aiControl.order;}
    ensureUnitAIControl(u){return u.aiControl;}
    canStillAct(u){return u.features.move>0||u.features.abilityPoints>0;}
    isUnitKnown(u){return !u.died;}
    computeEnemiesInfo(){}
    getDistanceMap(unit,x,y){const dist=Array.from({length:H},()=>Array(W).fill(-1)),q=[[x,y]];dist[y][x]=0;
        for(let i=0;i<q.length;i++)for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
            if(!dx&&!dy)continue;const xx=q[i][0]+dx,yy=q[i][1]+dy;
            if(xx<0||yy<0||xx>=W||yy>=H||wall.has(index(xx,yy))||dist[yy][xx]>=0)continue;
            dist[yy][xx]=dist[q[i][1]][q[i][0]]+1;q.push([xx,yy]);}return dist;}
    assignTargets(){}
    setOrder(u,o){this.orders++;u.aiControl.order=o;return o;}
    setMoveToOrder(u,pos,opts={}){return this.setOrder(u,AIOrder.create('move_to',null,pos,{state:{...(opts.state||{}),radius:opts.radius??0}}));}
    setHoldOrder(u,pos,opts={}){return this.setOrder(u,AIOrder.create('hold',null,pos,{state:{...(opts.state||{}),areaMode:opts.areaMode||'radius',radius:opts.radius||5}}));}
    setEngageOrder(u,target,opts={}){return this.setOrder(u,AIOrder.create('engage',target,[target.mapX,target.mapY],{reason:opts.reason||'attack'}));}
    chooseGuardTarget(u){return this.setOrder(u,AIOrder.create('guard',ourWizard,[ourWizard.mapX,ourWizard.mapY]));}
    getAITestOverride(){return null;}
    canMacroMoveThroughCell(u,x,y){return !wall.has(index(x,y))&&!getUnitAtMap(x,y);}
    getTacticalProfile(){return 'balanced';}
}
const ai=new FakeAI();friend.aiControl=ai;
const planner=new GraphStrategicPlanner(ai,{...cls('AI_GRAPH_S1_CONFIG'),maxActiveGoals:1});
// Actual production reverse Dijkstra for ETA (no test-only A* distance model).
ai.getMultiSourceDistanceMap=cls('AIControl').prototype.getMultiSourceDistanceMap;
ai.getDistanceMap=cls('AIControl').prototype.getDistanceMap;
const helper=new AIAssemblyPlanner(ai,planner.config);

// Wide safe home room, hostile side room, and a distinct objective room.
wall.clear();areaZone.fill(0);cellZone.fill(0);
for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const k=index(x,y);if(x===0||y===0||x===W-1||y===H-1){wall.add(k);continue;}
    const id=y>=10?(x<30?1:2):x>=18&&x<=22&&y<=8?3:0;
    areaZone[k]=id;cellZone[k]=id||1;
}
graph.zones=[{id:1,x:12,y:14,area:261},{id:2,x:33,y:14,area:117},{id:3,x:20,y:4,area:40}];
graph.connections=[{id:1,from:1,to:2,gateA:{x:29,y:14},gateB:{x:30,y:14}}];
graph.adjacency=[[],[1],[1],[]];
ourWizard.mapX=2;ourWizard.mapY=14;theirWizard.mapX=33;theirWizard.mapY=14;
u1.mapX=4;u1.mapY=14;u2.mapX=7;u2.mapY=14;u1.testStrength=8;u2.testStrength=6;
const minor=unit(friend,19,2);minor.testStrength=1;
const blocker=unit(enemy,20,3);blocker.testStrength=3;
const attack={key:'wizard:1',type:'ATTACK_WIZARD',zoneId:2,x:33,y:14,target:theirWizard,value:14,required:10};
const capture={key:'zone:2',type:'CAPTURE_ZONE',zoneId:2,x:33,y:14,value:7.35,required:8};
const group=[u1,u2,minor];
let result=helper.select(group,attack,graph,8);
assert.equal(result.selection.result,'selected');assert.deepEqual(Array.from(result.memberIds),[u1.id,u2.id]);
assert.equal(result.selection.safeStrength,14);assert.equal(result.required,4);
assert(result.selection.excluded.some(e=>e.memberId===minor.id&&e.zoneId===3&&e.stage==='approach'));
assert(result.cells.every(k=>areaZone[k]!==3&&Math.max(Math.abs(k%W-33),Math.abs(Math.floor(k/W)-14))>=12));
assert.deepEqual(Array.from(result.route, p=>Array.from(p)),Array.from(helper.path(u1,[29,14]).cells,p=>Array.from(p)),'reference route excludes rejected longest/unsafe member');
// A second independent rejection at the final assembly-route check also
// shrinks the roster and capacity without running another allocation or search.
const realRouteIssue=helper.areaRouteIssue.bind(helper);
helper.areaRouteIssue=(u,area,safety)=>u===u2?{reason:'hostile room',unitId:blocker.id,zoneId:3,cell:[20,3]}:realRouteIssue(u,area,safety);
const finalPrune=helper.select(group,{...attack,required:8},graph,8);
assert.equal(finalPrune.selection.result,'selected');assert.deepEqual(Array.from(finalPrune.memberIds),[u1.id]);
assert.equal(finalPrune.required,3);assert(finalPrune.selection.excluded.some(e=>e.memberId===u2.id&&e.stage==='assembly route'));
const finalAbort=helper.select(group,attack,graph,8);assert(finalAbort.unsafe);assert.equal(finalAbort.selection.result,'insufficient safe force to assembly');
helper.areaRouteIssue=realRouteIssue;
// S1.6 tries all existing approaches; never turns a safety rejection into direct assault.
const otherGate={id:2,from:1,to:2,gateA:{x:29,y:18},gateB:{x:30,y:18}};
graph.connections.push(otherGate);
let failed=helper.select(group,{...attack,required:15},graph,8);
assert(failed.unsafe);assert.equal(failed.area,null);assert.equal(failed.selection.result,'insufficient safe force on approach');
assert.equal(failed.selection.approaches.filter(a=>a.considered).length,2);
graph.connections.pop();
// Actual committed orders, state and diagnostics use only the retained roster.
planner.turn=8;planner.lastGraph=graph;
const assigned=group.map(u=>({unit:u,strength:u.testStrength,travel:5,travelFactor:1,switchFactor:1,quality:1}));
const plan={goals:[{...attack,assigned,strength:15,readiness:1,goalScore:14}],assignments:new Map(group.map(u=>[u,attack.key]))};
for(const u of group)planner.assignments.set(u,attack.key);
const committed=planner.commit(plan,graph,group,false,new Set());
const state=planner.goals.get(attack.key);
assert.equal(state.phase,'ASSEMBLING');assert.deepEqual(Array.from(state.initialGroup),[u1.id,u2.id]);
assert.equal(state.assignedStrength,14);assert(!planner.assignments.has(minor));assert(AIOrder.is(ai.getOrder(minor),'guard'));
assert.deepEqual(Array.from(committed[0].assigned,a=>a.unit.id),[u1.id,u2.id]);
assert.equal(committed[0].strength,14);assert(state.assemblyExcludedIds.includes(minor.id));
const restored=new GraphStrategicPlanner(ai,planner.config);assert(restored.restoreState(JSON.parse(JSON.stringify(planner.exportState()))));
assert.deepEqual(Array.from(restored.goals.get(attack.key).assemblyExcludedIds),[minor.id]);
// A dropped old assembly HOLD cannot be silently retained for another goal.
const oldAssembly={key:'old',initialGroup:[minor.id,u1.id],activeMembers:[minor.id,u1.id],reinforcementMembers:[]};
ai.setHoldOrder(minor,[19,2],{areaMode:'assembly',state:{assemblyKey:'old',graphGoalKey:'old'}});
planner.restrictAssemblyMembers(oldAssembly,{memberIds:[u1.id]},8);
assert.equal(ai.getOrder(minor),null);
ai.setEngageOrder(minor,blocker,{reason:'intercept'});const intercept=ai.getOrder(minor);
AIOrder.state(intercept).graphGoalKey='old';planner.releaseAssemblyOrder(minor,'old');
assert.equal(ai.getOrder(minor),intercept,'independent wizard defense survives release');
ai.setOrder(minor,null);
// Unsafe abort cooldown is separate from ordinary losses.
const doomed=new GraphStrategicPlanner(ai,planner.config);doomed.turn=8;doomed.goals.clear();doomed.assignments.clear();doomed.activeKeys=[];
const canceled=doomed.commit({goals:[{...plan.goals[0],required:15}]},graph,group,false,new Set());
assert.equal(canceled.length,0);assert.equal(doomed.cooldowns.get(attack.key),11);
assert.equal(doomed.assignments.size,0);assert(doomed.goalEvents.some(e=>e.reason==='insufficient safe force on approach'));
const normal={key:'ordinary',type:'CAPTURE_ZONE'};doomed.goals.set(normal.key,normal);doomed.endOperation(normal,'ABORTED','critical losses');
assert.equal(doomed.cooldowns.get(normal.key),14);
// CAPTURE can target a wizard alone; cost uses 4 rather than kill value 100.
const visible=new Set([1,2,3]);let observed=planner.observed(graph,visible),candidates=planner.generateCandidates(graph,visible,observed);
let c=candidates.find(g=>g.key==='zone:2');assert(c&&c.type==='CAPTURE_ZONE');assert.equal(c.required,8);assert.equal(c.value,7.35);
assert.equal(planner.requiredNow(c,graph),8);assert.equal(planner.actualEnemyStrength(c,graph),4);
const defender=unit(enemy,32,14);defender.testStrength=4;
c=planner.generateCandidates(graph,visible,planner.observed(graph,visible)).find(g=>g.key==='zone:2');
assert.equal(c.required,9.4);assert.equal(planner.requiredNow(c,graph),9.4);assert.equal(planner.actualEnemyStrength(c,graph),8);
assert.equal(planner.requiredNow(attack,graph),10);
// Reassessment when the wizard leaves is the ordinary READY CHECK, not a goal conversion.
theirWizard.mapX=33;theirWizard.mapY=4;areaZone[index(33,4)]=0;
assert.equal(planner.requiredNow(c,graph),5.4);assert.equal(c.type,'CAPTURE_ZONE');
// Manual maps: a large hostile basin is not forbidden in its entirety.
graph.mode='watershed';areaZone[index(blocker.mapX,blocker.mapY)]=1;
let safety=helper.safety(capture,graph);
assert.equal(helper.unsafeCell(20,7,safety).reason,'enemy too close');
assert.equal(helper.unsafeCell(20,8,safety),null,'exactly five physical steps allowed');
assert.equal(helper.unsafeCell(4,14,safety),null,'distant safe part of hostile basin remains usable');
assert(helper.unsafeRoute({cells:[[20,6]]},safety));
// A solid wall prevents the local proximity flood from leaking across it.
for(let y=0;y<H;y++)wall.add(index(21,y));
safety=helper.safety(capture,graph);assert(!safety.near.has(index(22,3)));for(let y=1;y<H-1;y++)wall.delete(index(21,y));
// Hidden enemies cannot forbid a room or seed local danger.
ai.isUnitKnown=u=>u!==blocker&&u!==theirWizard&&!u.died;
safety=helper.safety(capture,graph);assert(!safety.near.has(index(20,3)));assert.equal(safety.wizards.length,0);
ai.isUnitKnown=u=>!u.died;
// A known unrelated wizard contributes to assembly safety on all goals.
theirWizard.mapX=20;theirWizard.mapY=3;areaZone[index(20,3)]=3;
safety=helper.safety(capture,graph);assert.equal(helper.unsafeCell(20,13,safety).reason,'wizard too close');
// WAIT candidates: an unsafe route is rejected, even when its ETA is short.
graph.mode='generated';areaZone[index(blocker.mapX,blocker.mapY)]=3;
const safeReserve=unit(friend,9,14);safeReserve.testStrength=5;
const riskyReserve=unit(friend,19,2);riskyReserve.testStrength=8;riskyReserve.config.features.move=8;
theirWizard.mapX=33;theirWizard.mapY=14;
const stage=helper.select([u1,u2],attack,graph,9);assert.equal(stage.selection.result,'selected');
const reserveState={...state,assembly:stage,initialGroup:[u1.id,u2.id],reinforcementMembers:[],assemblyExcludedIds:[]};
planner.assignments.clear();planner.goals.clear();
const reserves=planner.selectReinforcements(reserveState,4,0,new Set(),graph);
assert(reserves&&reserves.members.includes(safeReserve));assert(!reserves.members.includes(riskyReserve));
assert(reserveState.assemblyReserveRejected.some(e=>e.memberId===riskyReserve.id));
console.log('AI_SAFE_ASSEMBLY_PASS',{pruned:minor.id,safeStrength:14,unsafeCooldown:3,captureWizard:8,manual:true,reserves:true});
