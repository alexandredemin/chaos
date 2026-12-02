// Graph S1 assault integration tests with actual A*, MOVE_TO and HOLD geometry.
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
const graph={width:W,height:H,areaZone,cellZone,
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
const narrow=new Set();for(let x=9;x<=21;x++)narrow.add(index(x,5));
assert.equal(helper.area([15,5],3,[u1,u2],2,graph),null,'corridor has no 2x2 square');
const assembly=helper.area([7,5],3,[u1,u2],2,graph);
assert(assembly&&assembly.cells.length>=4,'room provides N plus spare cells');
assert(assembly.cells.length>=2+Math.max(2,Math.ceil(2*.5)));
assert(assembly.cells.every(k=>graph.areaZone[k]!==2));
const huge=Array.from({length:assembly.cells.length},(_,i)=>({id:100+i,config:{features:{move:4}},features:{}}));
assert.equal(helper.area([7,5],3,huge,2,graph),null,'overcrowded assembly rejected');
// Generic radius MOVE_TO local area and destination selection, including walls.
const order=AIOrder.create('move_to',null,[7,5],{state:{radius:3,allowedCells:assembly.cells}});
assert.equal(AIOrder.moveRadius(order),3);
assert(ai.navigator.areaCells(u1,order).length===assembly.cells.length);
const selected=ai.navigator.routeToArea(u1,order,'balanced');
assert(selected&&assembly.cells.includes(index(...selected.finish)));
const exact=AIOrder.create('move_to',null,[7,5],{state:{radius:0}});
assert.deepEqual(Array.from(ai.navigator.routeToArea(u1,exact,'balanced').finish),[7,5]);

// READY #1: small deficit, one actual existing reinforcement, not a future summon.
const reserve=unit(friend,5,8),third=unit(friend,6,8);
// Current defenders, not a stale initial strength target, determine READY CHECK.
const defenders=[unit(enemy,24,4),unit(enemy,25,4)];
const plannerState={key:'wizard:1',type:'ATTACK_WIZARD',phase:'ASSEMBLING',
    status:'ASSEMBLING',zoneId:2,targetPlayerIndex:1,requiredStrength:14,
    initialGroup:[u1.id,u2.id,third.id],reinforcementMembers:[],
    assembly:{center:[5,5],radius:3,cells:helper.area([5,5],3,[u1,u2,third],2,graph).cells},
    assemblyStartTurn:1};
planner.goals.set(plannerState.key,plannerState);planner.activeKeys=[plannerState.key];planner.turn=3;
const locations=plannerState.assembly.cells.filter(k=>k!==index(ourWizard.mapX,ourWizard.mapY));
for(const [i,u] of [u1,u2,third].entries())
    {u.mapX=locations[i]%W;u.mapY=Math.floor(locations[i]/W);}
assert(plannerState.initialGroup.every(id=>planner.insideAssembly(friend.units.find(u=>u.id===id),plannerState.assembly)));
planner.advanceOperation(plannerState,graph,new Set());
assert.equal(plannerState.phase,'WAIT_REINFORCEMENTS','small deficit may wait exactly once');
assert.equal(plannerState.reinforcementWaitUsed,true);
assert.deepEqual(Array.from(plannerState.reinforcementMembers),[reserve.id],'specific reserve named');
assert(plannerState.waitDeadline>planner.turn&&plannerState.waitDeadline<=planner.turn+planner.config.maxWaitReinforcementTurns);
assert(!plannerState.initialGroup.includes(reserve.id),'reserve not silently part of initial group');
// When the reserved reinforcement arrives, second READY immediately starts assault.
const free=locations.find(k=>![u1,u2,third].some(u=>u.mapX===k%W&&u.mapY===Math.floor(k/W)));
reserve.mapX=free%W;reserve.mapY=Math.floor(free/W);
planner.advanceOperation(plannerState,graph,new Set());
assert.equal(plannerState.phase,'ASSAULT');
assert(plannerState.initialGroup.includes(reserve.id),'ready reserve joined final frozen fighting roster');
assert.equal(plannerState.reinforcementMembers.length,0);
// Failure of the ONE reserved wave cannot lead to waiting a second time.
const fresh={...plannerState,phase:'WAIT_REINFORCEMENTS',status:'WAIT_REINFORCEMENTS',finished:false,
    initialGroup:[u1.id,u2.id,third.id],reinforcementWaitUsed:true,
    reinforcementMembers:[reserve.id],waitDeadline:planner.turn,requiredStrength:18};
reserve.died=true;defenders.push(unit(enemy,23,4));
planner.goals.set('wizard:1',fresh);
planner.advanceOperation(fresh,graph,new Set());
assert.equal(fresh.phase,'ABORTED','second insufficient check aborts');
assert(planner.cooldowns.get('wizard:1')>planner.turn);
assert(!planner.goalEvents.some(e=>e.status==='COMPLETED'));
// Capture succeeds from physical occupancy; large arena does not need HOLD.
for(const u of defenders)u.died=true;
const capture={key:'zone:2',type:'CAPTURE_ZONE',phase:'ASSAULT',zoneId:2,
    requiredStrength:4,initialGroup:[u1.id],reinforcementMembers:[],assaultInitialStrength:4};
planner.goals.set(capture.key,capture);u1.mapX=24;u1.mapY=5;
theirWizard.mapX=9;theirWizard.mapY=5;
assert(planner.success(capture,graph),'room occupied and no observed defenders');
planner.advanceOperation(capture,graph,new Set());assert.equal(capture.phase,'COMPLETED');
graph.zones[1].area=300;
const choices=planner.generateCandidates(graph,planner.visibleZones(graph),planner.observed(graph,planner.visibleZones(graph)));
assert(!choices.some(g=>g.key==='zone:2'&&g.type==='HOLD_ZONE'),'large arena captured without forced HOLD');
// A purely one-cell-wide SAFE approach must NEVER become an assembly queue.
// Remove the unrelated wizard so this exercises geometry, not S1.4 safety.
theirWizard.died=true;
for(let y=1;y<H-1;y++)if(y!==5)for(let x=1;x<W-1;x++)wall.add(index(x,y));
u1.mapX=3;u1.mapY=5;u2.mapX=4;u2.mapY=5;third.mapX=5;third.mapY=5;
const skinny=helper.select([u1,u2,third],{key:'zone:2',type:'CAPTURE_ZONE',zoneId:2,x:24,y:5},graph,planner.turn);
assert.equal(skinny.unreachable,false,'corridor remains reachable');assert(!skinny.unsafe);
assert.equal(skinny.area,null,'no valid 2x2 or spare capacity in 1-cell corridor');
wall.add(index(15,5));
const severed=helper.select([u1,u2,third],{key:'zone:2',type:'CAPTURE_ZONE',zoneId:2,x:24,y:5},graph,planner.turn);
assert.equal(severed.unreachable,true,'severed route ABORT instead of fallback assault');
// Locally connected radius cannot count cells behind a solid wall.
wall.clear();layout();for(let y=4;y<=8;y++)wall.add(index(8,y));
const natural=AIOrder.create('move_to',null,[7,6],{state:{radius:3}});
const reachable=ai.navigator.areaCells(u1,natural);
assert(!reachable.some(([x,y])=>x===9&&y===6),'geometric closeness through a wall does not count');
console.log('AI_ASSAULT_READY_PASS',{wait:plannerState.reinforcementWaitUsed,complete:capture.phase,aborted:fresh.phase});
