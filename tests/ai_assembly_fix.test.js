// Assembly Fix regressions: actual A*, connected masks, fixed wizard standoff.
// No Phaser dependency; assertions exercise the shipped JavaScript classes.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..','Html','aicontrol');
const W=30,H=12,wall=new Set(),enemies=[],all=[],index=(x,y)=>y*W+x;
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
    checkLineOfSight(){return true;},AICombatValue:{unitValue(u){return u===u.player.wizard?100:4;}}});
function load(file){vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});}
for(const f of ['aiconfig.js','aiheap.js','aicellpolicy.js','aipathfinder.js','aiorder.js','aistrategicplanner.js',
    'aiassemblyplanner.js','aigraphstrategicplanner.js','ainavigator.js','aihold.js'])load(f);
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
const helper=new AIAssemblyPlanner(ai,planner.config);
load('aicontrol.js');
ai.getMultiSourceDistanceMap=cls('AIControl').prototype.getMultiSourceDistanceMap;
// Wide approach room: gate is close to wizard, safe boundary crosses the room.
for(let y=1;y<=10;y++)for(let x=1;x<=28;x++){
    wall.delete(index(x,y));areaZone[index(x,y)]=x<24?1:2;cellZone[index(x,y)]=x<24?1:2;
}
graph.connections[0].gateA={x:23,y:5};graph.connections[0].gateB={x:24,y:5};
graph.zones[1].x=26;theirWizard.mapX=27;theirWizard.mapY=5;
const config=planner.config;
assert.equal(config.assemblyMinWizardDistance,12);assert.equal(config.assemblyDistance,undefined);
const attack={key:'wizard:1',type:'ATTACK_WIZARD',zoneId:2,target:theirWizard,x:27,y:5};
const capture={key:'zone:2',type:'CAPTURE_ZONE',zoneId:2,x:26,y:5};
const group=[u1,u2],distance=(k,w=theirWizard)=>Math.max(Math.abs(k%W-w.mapX),Math.abs(Math.floor(k/W)-w.mapY));
function checkMask(area){
    assert(area.cells&&area.cells.length>=4);
    assert(area.cells.every(k=>distance(k)>=12),'entire mask, not just center, is safe');
    assert.equal(Math.min(...area.cells.map(k=>distance(k))),12,'exactly twelve is allowed');
    const allowed=new Set(area.cells),visited=new Set([index(...area.center)]),queue=[...visited];
    for(let i=0;i<queue.length;i++)for(const d of [1,-1,W,-W]){
        const k=queue[i]+d;if(allowed.has(k)&&!visited.has(k)){visited.add(k);queue.push(k);}
    }
    assert.equal(visited.size,allowed.size,'safe mask remains four-connected');
}
let result=helper.select(group,attack,graph,1);checkMask(result);
assert.equal(result.center[0],15,'neighbor search starts as close as safely possible');
assert(result.selection.candidates.some(c=>c.reason==='unsafe center'));
assert.equal(result.selection.candidates.at(-1).mode,'adjacent zone');
assert(result.selection.candidates.at(-1).etas.every(e=>e.eta!==null));
assert.equal(result.selection.approaches[0].rank,1);
const capWithWizard=helper.select(group,capture,graph,1);checkMask(capWithWizard);
assert.equal(capWithWizard.center[0],15);
// Own wizard or unknown enemy must not introduce omniscient standoff.
theirWizard.mapX=2;theirWizard.mapY=2;
let cap=helper.select(group,capture,graph,2);
assert.equal(cap.unsafe,true,'ordinary capture cannot stage through a different wizard room');
ai.isUnitKnown=u=>u!==theirWizard&&!u.died;
cap=helper.select(group,capture,graph,2);
assert.equal(cap.center[0],23,'ordinary capture with no known nearby enemy stages by entrance');assert.equal(cap.safetyWizards.length,0);
theirWizard.mapX=27;theirWizard.mapY=5;
ai.isUnitKnown=u=>u!==theirWizard&&!u.died;
cap=helper.select(group,capture,graph,2);assert.equal(cap.center[0],23);assert.equal(cap.safetyWizards.length,0);
ai.isUnitKnown=u=>!u.died;
// Fallback: no previous-zone footprint candidates; use actual individual A* route.
for(let y=1;y<=10;y++)for(let x=1;x<24;x++)areaZone[index(x,y)]=0;
result=helper.select(group,attack,graph,3);checkMask(result);
assert.equal(result.center[0],15);assert.equal(result.selection.candidates.at(-1).mode,'route');
assert.equal(result.selection.candidates[0].center[0],23,'no fixed 12-step retreat from gate');
theirWizard.mapX=2;theirWizard.mapY=2;
ai.isUnitKnown=u=>u!==theirWizard&&!u.died;
cap=helper.select(group,capture,graph,3);assert.equal(cap.center[0],23);
ai.isUnitKnown=u=>!u.died;
assert.equal(cap.selection.candidates.at(-1).mode,'route');
// Safety failure must never bypass the assembly check.
theirWizard.mapX=24;theirWizard.mapY=5;
const impossible=new AIAssemblyPlanner(ai,{...config,assemblyMinWizardDistance:99});
const none=impossible.select(group,attack,graph,4);assert.equal(none.area,null);assert.equal(none.unreachable,false);
assert.equal(none.unsafe,true);assert.equal(none.selection.result,'no safe assembly');
const noEdges={...graph,zones:[graph.zones[1]],connections:[]};
const direct=helper.select(group,attack,noEdges,4);
assert.equal(direct.area,null,'one-zone fallback has explicit null area');assert.equal(direct.unreachable,false);assert(!direct.unsafe);
// Same-zone relocation: recompute unsafe mask without changing roster/deadlines.
for(let y=1;y<=10;y++)for(let x=1;x<24;x++)areaZone[index(x,y)]=1;
theirWizard.mapX=28;theirWizard.mapY=5;
const initial=helper.select(group,attack,graph,5);
assert.equal(initial.center[0],16);
const u3=unit(friend,6,6),roster=[u1.id,u2.id,u3.id];
const state={key:attack.key,type:attack.type,phase:'ASSEMBLING',zoneId:2,targetPlayerIndex:1,targetId:theirWizard.id,
    initialGroup:roster.slice(),reinforcementMembers:[],requiredStrength:10,assembly:initial,
    assemblyStartTurn:5,assemblyDeadline:13,assemblyHardDeadline:20,assemblyExtensionUsed:true};
planner.turn=6;theirWizard.mapX=24;theirWizard.mapY=5;
planner.advanceOperation(state,graph,new Set());
assert.equal(state.phase,'ASSEMBLING');checkMask(state.assembly);assert.equal(state.assembly.center[0],12);
assert.equal(state.assemblySelection.reason,'wizard too close');assert.deepEqual(Array.from(state.initialGroup),roster);
assert.equal(state.assemblyDeadline,13);assert.equal(state.assemblyHardDeadline,20);assert.equal(state.assemblyExtensionUsed,true);
// A wizard entering a capture objective activates the same safety rule.
theirWizard.mapX=2;theirWizard.mapY=2;ai.isUnitKnown=u=>u!==theirWizard&&!u.died;
const ordinary=helper.select([u1,u2,u3],capture,graph,7);assert.equal(ordinary.center[0],23);
ai.isUnitKnown=u=>!u.died;
const captureState={...state,key:capture.key,type:capture.type,assembly:ordinary,phase:'ASSEMBLING',targetId:null,
    assemblyStartTurn:7,assemblyDeadline:15,assemblyHardDeadline:22,reinforcementWaitUsed:false};
theirWizard.mapX=24;theirWizard.mapY=5;planner.turn=8;
planner.advanceOperation(captureState,graph,new Set());
assert.equal(captureState.phase,'ASSEMBLING');checkMask(captureState.assembly);
assert.equal(captureState.assemblyDeadline,15);assert.equal(captureState.assemblyHardDeadline,22);
// WAIT relocation preserves its absolute deadline and single reinforcement flag.
theirWizard.mapX=28;theirWizard.mapY=5;
const waitingArea=helper.select([u1,u2,u3],attack,graph,8);
const waiting={...state,assembly:waitingArea,phase:'WAIT_REINFORCEMENTS',waitDeadline:18,reinforcementWaitUsed:true};
planner.turn=9;theirWizard.mapX=24;planner.advanceOperation(waiting,graph,new Set());
assert.equal(waiting.phase,'WAIT_REINFORCEMENTS');assert.equal(waiting.waitDeadline,18);assert.equal(waiting.reinforcementWaitUsed,true);checkMask(waiting.assembly);
// Same-center mask changes cannot leave stale HOLD state/cache.
const control=Object.create(cls('AIControl').prototype);control.player=friend;
control.ensureUnitAIControl=u=>u.aiControl;control.guardCoordinator={invalidate(){}};
control.holdCoordinator=new (cls('AIHoldCoordinator'))(control);control.getAITestOverride=()=>null;
const old=control.setHoldOrder(u1,[6,5],{areaMode:'assembly',radius:3,state:{assemblyKey:'test',areaVersion:1,allowedCells:[index(6,5)]}});
const oldKey=control.holdCoordinator.areaKey(old);
const fresh=control.setHoldOrder(u1,[6,5],{areaMode:'assembly',radius:3,state:{assemblyKey:'test',areaVersion:2,allowedCells:[index(6,5),index(7,5)]}});
assert.equal(AIOrder.state(fresh).areaVersion,2);assert.equal(AIOrder.state(fresh).allowedCells.length,2);
assert.notEqual(control.holdCoordinator.areaKey(fresh),oldKey);
console.log('AI_ASSEMBLY_FIX_PASS',{minDistance:12,neighbor:true,route:true,capture:true,relocation:true,wait:true,holdCache:true});
