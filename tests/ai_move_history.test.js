// Real tactical planner and macro route, with a stubbed Unit callback environment.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..','Html'),map={width:9,height:5},floor=new Set(),units=[];
for(let x=1;x<8;x++)floor.add(x+',2');
const player={control:'computer',units:[]},enemy={control:'computer',units:[]};
const context=vm.createContext({console,map,units,randomInt:(a,b)=>a,players:[player,enemy],PlayerControl:{human:'human'},gameSettings:{showEnemyMoves:false},BaseUnit:class{},
	wallsLayer:{getTileAt(x,y){return floor.has(x+','+y)?null:{properties:{collides:true}};}},
	Entity:{getEntitiesAtMap(){return[];},getEntityAtMap(){return null;}},getUnitAtMap:(x,y,p)=>units.find(u=>!u.died&&u.mapX===x&&u.mapY===y&&(!p||p===u.player))||null});
for(const f of ['aiconfig.js','aiheap.js','aithreat.js','aicellpolicy.js','aipathfinder.js','aiorder.js','aicontrol.js','aiturnplanner.js','aitraffic.js'])vm.runInContext(fs.readFileSync(path.join(root,'aicontrol',f),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(root,'unit.js'),'utf8'),context);
const get=s=>vm.runInContext(s,context),AI=get('AIControl'),Planner=get('AITurnPlanner'),Order=get('AIOrder'),Unit=get('Unit');
const ai=Object.create(AI.prototype);Object.assign(ai,{player,threatSystem:{syncDynamicBlockers(){},getDangerAt:()=>0},traffic:{canRequestYield:()=>false},holdCoordinator:{groups:new Map(),getArea:()=>null},isUnitKnown:()=>true,step(){}});player.aiControl=ai;
const u=Object.create(Unit.prototype);Object.assign(u,{mapX:2,mapY:2,player,config:{name:'chort',features:{move:4,health:3,attackCost:1},abilities:{}},features:{move:4,health:3,strength:1,defense:1,abilityPoints:1,attackPoints:1,attackCost:1},aiControl:{},states:[],getCurrentFeatures(){return this.features;}});units.push(u);player.units.push(u);
const order=Order.create('move_to',null,[1,2]),plan=goal=>new Planner(ai,u,goal,{profile:'balanced',order}).plan();
// Actual callback records completed steps, including macro intermediate tiles and traffic yields.
function step(x,y){const fromX=u.mapX,fromY=u.mapY;u.mapX=x;u.mapY=y;Object.assign(u,{target:{x,y},body:{reset(){}},anims:{play(){}},updateVisability(){},entityStepIn(){},_scenarioStep:{fromX,fromY,toX:x,toY:y}});u.endStep();}
ai.resetMoveHistory(u);step(3,2);step(4,2);assert.deepEqual([...ai.moveHistory(u)],['2,2','3,2','4,2']);
assert.equal(ai.findMacroMovePath(u,[2,2]),null,'no reverse macro');
assert.equal(ai.findMacroMovePath(u,[1,2]),null,'unvisited destination cannot be reached through visited intermediate');
for(let x=1;x<=4;x++)floor.add(x+',1');
const detour=ai.findMacroMovePath(u,[1,2]);assert(detour&&detour.every(c=>!ai.moveHistory(u).has(c.join(','))));
for(let x=1;x<=4;x++)floor.delete(x+',1');
assert(!plan([2,2]).actions.some(a=>a.type==='move'&&a.to[0]<4));
assert(plan([2,2]).moveCycleRejected>0);
// Replanning and pass stage changes must not clear the history.
ai.passStage=2;assert.equal(ai.findMacroMovePath(u,[3,2]),null);assert(!plan([3,2]).actions.some(a=>a.type==='move'&&a.to[0]===3));
// A rejected attack doesn't consume a combat action; an actual miss does.
u.onCallback=()=>{};u.atackTo(5,2,false);assert.equal(u.aiControl.tacticalSpecialAction,undefined);assert.equal(ai.findMacroMovePath(u,[3,2]),null);
const foe={mapX:5,mapY:2,player:enemy,config:{name:'enemy',features:{move:2,health:3}},features:{health:3,strength:1,defense:1},getCurrentFeatures(){return this.features;}};units.push(foe);
vm.runInContext('Math.random=()=>.99',context);u.atackTo(5,2,true);assert.equal(u.aiControl.tacticalSpecialAction,'attack');assert.equal(foe.features.health,3);assert.deepEqual([...ai.moveHistory(u)],['4,2']);
assert(ai.findMacroMovePath(u,[2,2]));assert(plan([2,2]).actions.some(a=>a.type==='move'&&a.to[0]===2));
// Ability canceled vs spent AP, and new turn reset.
step(3,2);u._aiAbilityStartAP=1;u.features.abilityPoints=1;u.endAbility();assert.equal(ai.findMacroMovePath(u,[4,2]),null);
u._aiAbilityStartAP=1;u.features.abilityPoints=0;u.endAbility();assert.equal(ai.findMacroMovePath(u,[4,2]),null);
step(4,2);ai.resetMoveHistory(u);assert(ai.findMacroMovePath(u,[3,2]));
// Profile applies only to actual Graph17 HOLD; waiting offensive TF and old planners unchanged.
const hold=type=>Order.create('hold',null,[4,2],{state:{graph17:true,graphGoalType:type,graphGoalKey:'zone:1',areaMode:'graphZone',zoneId:1,radius:5}});
ai.setOrder(u,hold('HOLD_ZONE'));assert.equal(ai.getTacticalProfile(u),'balanced');
ai.setOrder(u,hold('CAPTURE_ZONE'));assert.equal(ai.getTacticalProfile(u),'cautious','same geometric HOLD but different strategic role');
ai.setOrder(u,hold('HOLD_ZONE'));assert.equal(ai.getTacticalProfile(u),'balanced');
assert.equal(ai.getTacticalProfile(u,{order:Order.create('hold',null,[4,2])}),'cautious');
assert.equal(ai.getTacticalProfile(u,{order:Order.create('guard',null,[4,2])}),'cautious');
// Branch history is part of the pruning/cache identity and includes all intermediate cells.
const p=new Planner(ai,u,[2,2],{order}),r=p.rootState(),ctx=p.buildContext(r);
const branch=p.expand(r).find(n=>n.lastAction==='move'&&n.x===2);assert(branch);assert(branch.visited.has('3,2')&&branch.visited.has('2,2'));
assert.notEqual(p.stateKey(branch),p.stateKey({...branch,visited:new Set(['2,2'])}));
// Traffic root requests cannot cause a reverse move; an incoming yield may if unavoidable.
const traffic=new (get('AITrafficController'))(ai);u.canStepTo=()=>true;u.stepTo=()=>{};
ai.recordPhysicalMove(u,3,2,4,2);foe.died=true;
assert.equal(traffic.startTrafficStep(u,[3,2]),false);
assert.equal(traffic.findYieldCell(u).join(','),'5,2');
traffic.getState(u).incoming={sender:foe,id:1};assert(traffic.startTrafficStep(u,[3,2],{clearIncoming:true}));
console.log('AI_MOVE_HISTORY_PASS: physical callbacks, cross-replan/pass cycles, macro intermediate cells, attack miss/failed ability, role profile, branch cache');
