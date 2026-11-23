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
ai.setHoldOrder(u1,[5,5],{areaMode:'graphZone',state:{zoneId:1,graphGoalKey:'zone:1'}});
planner.plan(false);
let state=planner.goals.get('wizard:1');
assert(state&&state.phase==='PREPARING','two creatures are insufficient; PREPARING');
assert.equal(planner.assignments.size,2);
assert(AIOrder.is(ai.getOrder(u1),'hold'),'PREPARING recruits from HOLD without removing its physical HOLD duty');
const u3=unit(friend,4,6);planner.plan(false);state=planner.goals.get('wizard:1');
assert(state,'attack remains');
assert(state.phase==='ASSEMBLING'||state.phase==='ASSAULT',state.phase);
assert.equal(state.initialGroup.length,3,'group frozen as soon as sufficient');
assert(state.assembly,'assembly area should be available');
assert(state.assembly.capacity>=3+Math.max(2,Math.ceil(3*.5)));
assert(state.assembly.cells.every(k=>graph.areaZone[k]!==2),'staging outside target');
const order3=ai.getOrder(u3);assert(AIOrder.is(order3,'move_to')||AIOrder.is(order3,'hold'));
const newGuy=unit(friend,2,6);planner.plan(false);
assert(!state.initialGroup.includes(newGuy.id),'later summon not auto-recruited');
assert(!planner.assignments.has(newGuy),'later summon stays outside committed group');
assert(AIOrder.is(ai.getOrder(newGuy),'guard'),'unassigned summon guards wizard');
const occupied=[];for(const u of [u1,u2,u3]){
    let pos=state.assembly.cells.find(k=>!occupied.includes(k));occupied.push(pos);
    u.mapX=pos%W;u.mapY=Math.floor(pos/W);
}
planner.plan(false);state=planner.goals.get('wizard:1');
assert.equal(state.phase,'ASSAULT','assembled army enters ASSAULT');
for(const u of [u1,u2,u3])assert(AIOrder.is(ai.getOrder(u),'engage'));
const newRecruit=unit(friend,3,8);planner.plan(false);
assert(!planner.assignments.has(newRecruit),'new recruit not added during ASSAULT');
const now=planner.turn;for(let i=0;i<50;i++)planner.plan(false);
assert.equal(planner.goals.get('wizard:1').phase,'ASSAULT','ASSAULT has NO time limit');
assert(planner.turn>=now+50);
const saved=planner.exportState();assert.equal(saved.version,2);
const clone=new GraphStrategicPlanner(ai,planner.config);assert(clone.restoreState(JSON.parse(JSON.stringify(saved))));
assert.equal(clone.goals.get('wizard:1').phase,'ASSAULT');
assert.equal(clone.goals.get('wizard:1').initialGroup.length,3);
u1.died=true;u2.died=true;u3.died=true;
planner.plan(false);
assert(!planner.goals.has('wizard:1'),'destroyed group ends operation');
assert(planner.cooldowns.get('wizard:1')>planner.turn,'abort cooldown prevents immediate retry');
// Regression: shared AIControl order setter must see radius and assembly version.
load('aicontrol.js');
const AIControl=cls('AIControl'),control=Object.create(AIControl.prototype);
control.player=friend;control.navigator=ai.navigator;control.ensureUnitAIControl=u=>u.aiControl;
control.guardCoordinator={invalidate(){}};control.holdCoordinator={groups:new Map()};
control.setMainTarget=(u)=>{u.aiControl.order=null;};
control.getStrategicPlannerName=()=> 'graph';control.getStrategicPlanner=()=>planner;
const original=control.setMoveToOrder(newGuy,[7,5]);assert.equal(AIOrder.moveRadius(original),0);
AIOrder.state(original).sentinel=1;
const withRadius=control.setMoveToOrder(newGuy,[7,5],{radius:3});
assert.equal(AIOrder.moveRadius(withRadius),3);assert(!('sentinel' in AIOrder.state(withRadius)),'radius invalidates old order state');
const withAssembly=control.setMoveToOrder(newGuy,[7,5],{radius:3,
    state:{radius:3,assemblyKey:'synthetic',allowedCells:assembly.cells,areaVersion:12}});
assert.equal(AIOrder.state(withAssembly).areaVersion,12);
const nextVersion=control.setMoveToOrder(newGuy,[7,5],{radius:3,
    state:{radius:3,assemblyKey:'synthetic',allowedCells:assembly.cells,areaVersion:13}});
assert.equal(AIOrder.state(nextVersion).areaVersion,13,'area change invalidates cached navigator state');
planner.goals.set('synthetic',{key:'synthetic',type:'ATTACK_WIZARD',phase:'ASSEMBLING',assembly:{...assembly,selectedTurn:13},initialGroup:[newGuy.id]});
const location=assembly.cells[0];newGuy.mapX=location%W;newGuy.mapY=Math.floor(location/W);
assert.equal(control.completeMoveToOrder(newGuy,nextVersion),true,'arrival callback completes MOVE_TO');
assert(AIOrder.is(ai.getOrder(newGuy),'hold'),'MOVE_TO automatically switches directly to assembly HOLD');
assert.equal(AIOrder.state(ai.getOrder(newGuy)).assemblyKey,'synthetic');
console.log('AI_ASSAULT_LIFECYCLE_PASS',{staging:assembly.cells.length,phase:'ASSAULT',cooldown:planner.cooldowns.get('wizard:1')});
