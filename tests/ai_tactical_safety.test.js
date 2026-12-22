// Regression: production planner, dispatcher and gameplay callbacks. Visual effects stubbed only.
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const root=require('node:path').join(__dirname,'..','Html')+'/';
const map={width:9,height:5},floor=new Set(),units=[],player={units:[],control:'computer'},enemy={units:[],control:'computer'};
for(let x=1;x<8;x++)floor.add(x+',2');
const context=vm.createContext({console,map,units,players:[player,enemy],randomInt:(a,b)=>a,PlayerControl:{human:'human',computer:'computer'},BaseUnit:class{},gameSettings:{showEnemyMoves:false},wallsLayer:{getTileAt(x,y){return floor.has(x+','+y)?null:{properties:{collides:true}};}},Entity:{getEntitiesAtMap(){return[]},getEntityAtMap(){return null}},checkLineOfSight:()=>true,getUnitAtMap:(x,y,p)=>units.find(u=>!u.died&&u.mapX===x&&u.mapY===y&&(!p||p===u.player))||null});
for(const f of ['aiconfig.js','aiheap.js','aithreat.js','aicellpolicy.js','aipathfinder.js','aiorder.js','aicontrol.js','aiturnplanner.js','aitraffic.js']){
 let src=fs.readFileSync(root+'aicontrol/'+f,'utf8');
 vm.runInContext(src,context);
}
const get=s=>vm.runInContext(s,context),AI=get('AIControl'),Planner=get('AITurnPlanner'),Order=get('AIOrder');
const ai=Object.create(AI.prototype);Object.assign(ai,{player,threatSystem:{syncDynamicBlockers(){},getDangerAt:()=>0},traffic:{canRequestYield:()=>false},holdCoordinator:{groups:new Map(),getArea:()=>null},isUnitKnown:()=>true,step(){}});player.aiControl=ai;
function make(p,x,y,name,abilities={},health=3){let u={mapX:x,mapY:y,player:p,config:{name,features:{move:2,health,attackCost:1},abilities},features:{move:1,health,strength:1,defense:2,abilityPoints:1,attackPoints:1,attackCost:1},aiControl:{},states:[],getCurrentFeatures(){return this.features}};units.push(u);p.units.push(u);return u;}
let u=make(player,4,2,'muddy',{gas:{type:'gas',config:{range:2,damage:3}}});let ally=make(player,5,2,'demon');let wiz=make(player,6,2,'wizard',{},2);player.wizard=wiz;
function history(){u.aiControl.moveHistory=new Set(['2,2','3,2','4,2']);}
function plan(goal=[2,2],profile='aggressive'){return new Planner(ai,u,goal,{profile,order:Order.create('move_to',null,goal)}).plan();}
function show(name,p){console.log(name,p.actions.map(a=>a.label+' '+(a.score??'')).join(' -> ')||'STOP',p.score.toFixed(3));}
function check(name,fn){fn();console.log('PASS',name);}
history();let p=plan();show('friendly-only gas with blocked reverse',p);assert(!p.actions.length);
check('negative GAS blocked',()=>assert(p.actions.length===0));
ally.died=wiz.died=true;check('zero GAS blocked',()=>assert.equal(plan().actions.length,0));
let e=make(enemy,6,2,'enemy');check('positive GAS permits return',()=>{let p=plan();show('positive gas',p);assert.equal(p.actions[0].type,'gas');assert.equal(p.actions[1]?.type,'move');});
u.config.abilities={fire:{type:'fire',config:{range:2,damage:3}}};check('positive FIRE permits return',()=>{let p=plan();show('fire',p);assert.equal(p.actions[0].type,'fire');assert.equal(p.actions[1]?.type,'move');});
u.config.abilities={};e.mapX=5;check('melee opens history',()=>{let q=new Planner(ai,u,[2,2],{order:Order.create('move_to',null,[2,2])});let s=q.expand(q.rootState()).find(n=>n.lastAction==='attack');assert(s&&s.visited.size===1);});
e.died=true;u.config.abilities={web:{type:'web',config:{strength:2}}};ai.computeWebMatrix=(u,places)=>{for(const p of places)p.webWeight=p.cell.join(',')==='4,2'?.25:0};check('useful WEB still permits return',()=>{let p=plan();show('web',p);assert.equal(p.actions[0]?.type,'web');assert(p.actions.some(a=>a.type==='move'));});
u.config.abilities={jump:{type:'jump',config:{range:3,damage:5}}};check('empty JUMP cannot return to visited cell',()=>{let p=plan();show('jump',p);assert(!p.actions.some(a=>a.type==='jump'&&u.aiControl.moveHistory.has(a.to.join(','))));});
check('unvisited JUMP retains history',()=>{let q=new Planner(ai,u,[7,2],{order:Order.create('move_to',null,[7,2])});let s=q.expand(q.rootState()).find(n=>n.lastAction==='jump');assert(s&&s.visited.has('2,2')&&s.visited.has(s.x+','+s.y));});
u.config.abilities={};check('forced risky movement still allowed',()=>{ai.threatSystem.getDangerAt=(u,x)=>x>4?100:0;let p=plan([7,2]);show('forced risky move',p);assert.equal(p.actions[0]?.type,'move');assert(p.score<0);});
check('generic negative ability rejected',()=>{let q=new Planner(ai,u,[2,2],{order:Order.create('move_to',null,[2,2])});q.providers.push({getActions:()=>[{type:'fake',score:-1,costAP:1}],getMoveCandidates:()=>[]});assert(!q.expand(q.rootState()).some(n=>n.lastAction==='fake'));});
// Exercise actual Unit/Ability methods with synchronous visual stubs, rather than only branch history.
Object.assign(context,{cam:{stopFollow(){}},deselectUnits(){},setInteractionScenario(){},userInteractionScenario:{movement:0},rangeRenderer:{visible:false},placeSelector:{hide(){}},selectUnits:(x,y,ps,excluded,range)=>units.filter(t=>!t.died&&!excluded?.includes(t)&&(!ps||ps.includes(t.player))&&((t.mapX-x)**2+(t.mapY-y)**2)<=range**2)});
let usrc=fs.readFileSync(root+'unit.js','utf8');
vm.runInContext(usrc,context);let asrc=fs.readFileSync(root+'abilities.js','utf8').replace(/\r\n/g,'\n');
vm.runInContext(asrc,context);Object.setPrototypeOf(u,get('Unit').prototype);u.setPositionFromMap=(x,y)=>{u.mapX=x;u.mapY=y};u.updateVisability=()=>{};u.beforeEntityStepIn=()=>{};u.entityStepIn=()=>{};u.onCallback=()=>{};ai.step=()=>{};vm.runInContext('Math.random=()=>.99',context);
function has(k){return ai.moveHistory(u).has(k)}
function setup(){u.aiControl.tacticalSpecialAction=null;u.mapX=4;u.mapY=2;u.features.abilityPoints=1;u.features.move=1;u.features.attackPoints=1;history();u._aiAbilityStartAP=1;}
check('actual Unit.endAbility AP spent alone cannot reset',()=>{setup();u.features.abilityPoints=0;u.endAbility();assert(has('3,2'));assert.equal(u.aiControl.tacticalSpecialAction,null);});
check('actual FIRE miss resets through combat execution',()=>{setup();e.died=false;e.mapX=6;u.config.abilities={fire:{type:'fire',config:{range:2,damage:3}}};let f=new (get('FireAbility'))();f.unit=u;f.target=e;f.next=()=>{};let hp=e.features.health;f.atack();assert.equal(e.features.health,hp);assert(!has('3,2'));assert.equal(u.aiControl.tacticalSpecialAction,'fire');u.endAbility();});
check('actual GAS miss resets after useful enemy action',()=>{setup();u.config.abilities={gas:{type:'gas',config:{range:2,damage:3}}};let g=new (get('GasAbility'))();g.start(u);g.stop=()=>u.endAbility();let hp=e.features.health;g.next();assert.equal(e.features.health,hp);assert(!has('3,2'));assert.equal(u.aiControl.tacticalSpecialAction,'gas');});
check('actual GAS friend-only even if directly invoked cannot reset',()=>{setup();e.died=true;ally.died=false;let g=new (get('GasAbility'))();g.start(u);g.stop=()=>u.endAbility();g.next();assert(has('3,2'));assert.equal(u.features.abilityPoints,1);assert.equal(u.aiControl.tacticalSpecialAction,null);});
check('actual failed JUMP with spent AP cannot reset',()=>{setup();let j=new (get('JumpAbility'))();j.start(u);j.stop=()=>u.endAbility();j.canJump({},false);assert.equal(u.features.abilityPoints,0);assert(has('3,2'));assert.equal(u.aiControl.tacticalSpecialAction,null);});
check('actual JUMP callback rejects stale visited landing',()=>{setup();u.config.abilities={jump:{type:'jump',config:{range:3,damage:5}}};let j=new (get('JumpAbility'))();j.start(u);j.placeX=3;j.placeY=2;j.stop=()=>u.endAbility();j.next=()=>assert.fail('stale jump must not launch');j.canJump({},true);assert.equal(u.features.abilityPoints,1);assert(has('3,2'));});
check('actual successful JUMP adds landing and retains previous cells',()=>{setup();let j=new (get('JumpAbility'))();j.start(u);j.placeX=7;j.placeY=2;j.jump();u.endAbility();assert(has('3,2')&&has('7,2'));assert.equal(u.aiControl.tacticalSpecialAction,null);});
// Successful WEB retains the explicitly agreed reset semantics.
Object.assign(context,{entities:[],WebEntity:class{setPositionFromMap(x,y){this.mapX=x;this.mapY=y;}start(){}}});
check('actual WEB placement resets history',()=>{setup();let web=new (get('WebAbility'))();web.start(u);web.stop=()=>u.endAbility();web.next();assert(!has('3,2'));assert.equal(context.entities.length,1);assert.equal(u.aiControl.tacticalSpecialAction,'web');});
// Actual dispatcher, with a just-in-time GAS legality check and a jump history gate.
let calls=[];u.startAbility=type=>{calls.push(type);return true};ai.pass=()=>calls.push('stop');
check('dispatcher rejects stale GAS after enemy leaves',()=>{setup();u.config.abilities={gas:{type:'gas',config:{range:2,damage:3}}};e.died=true;ally.died=false;calls=[];ai.executeTacticalAction(u,{type:'gas',score:50});assert.deepEqual(calls,['stop']);assert.equal(u.features.abilityPoints,1);assert(has('3,2'));});
check('dispatcher allows actually useful GAS',()=>{e.died=false;ally.died=true;calls=[];ai.executeTacticalAction(u,{type:'gas',score:1});assert.deepEqual(calls,['gas']);});
check('dispatcher rejects stale empty JUMP to visited cell',()=>{u.config.abilities={jump:{type:'jump',config:{range:3,damage:5}}};calls=[];ai.executeTacticalAction(u,{type:'jump',to:[3,2],score:0});assert.deepEqual(calls,['stop']);});
// Check the central veto over multiple profiles and order types, not only ENGAGE.
e.died=true;ally.died=false;wiz.died=false;setup();u.config.abilities={gas:{type:'gas',config:{range:2,damage:3}}};let count=0;
for(const profile of ['cautious','balanced','aggressive','critical'])for(const orderType of ['move_to','engage','guard','hold'])for(const depth of [1,3,5]){
 let q=new Planner(ai,u,[2,2],{profile,maxDepth:depth,order:Order.create(orderType,orderType==='engage'?e:orderType==='guard'?wiz:null,[2,2])});let p=q.plan();assert(!p.actions.some(a=>a.type==='gas'));count++;
}console.log('PASS profile/order/depth combinations',count);
