// S1.6: production strategic planner, A* and Dijkstra on a controlled dungeon.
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
otherWizard.died=true;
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
const config=cls('AI_GRAPH_S1_CONFIG');
assert.equal(config.maxOffensiveGoals,2);assert.equal(config.maxHoldGoals,2);assert.equal(config.guardReserveThreshold,10);
const makePlanner=()=>{const p=new Planner(ai);p.lastGraph=graph;p.turn=40;return p;};
const planner=makePlanner();
const hold=(id,value=6,required=4)=>({key:'zone:'+id,type:'HOLD_ZONE',zoneId:id,x:graph.zones[id-1].x,y:6,value,required});
const attack={key:'wizard:1',type:'ATTACK_WIZARD',target,zoneId:4,x:67,y:6,value:14,required:10};
const h1=hold(1,4,4),h2=hold(2,7,6);
function rememberHold(p,g,group){
	p.goals.set(g.key,{key:g.key,type:g.type,phase:'EXECUTING',zoneId:g.zoneId,goalValue:g.value,requiredStrength:g.required});
	if(!p.activeKeys.includes(g.key))p.activeKeys.push(g.key);
	for(const u of group){p.assignments.set(u,g.key);ai.setHoldOrder(u,[g.x,g.y],{areaMode:'graphZone',state:{zoneId:g.zoneId,graphGoalKey:g.key,graphGoalType:g.type}});}
}
const front=Array.from({length:7},(_,i)=>unit(friend,23+i%4,5+Math.floor(i/4),4,false,4));
const guards=Array.from({length:8},(_,i)=>unit(friend,2+i%4,4+Math.floor(i/4),4,false,5));
const late=unit(friend,2,9,4,false,1);
rememberHold(planner,h2,front);rememberHold(planner,h1,[guards[0]]);
for(const u of guards.slice(1).concat(late))ai.chooseGuardTarget(u);
const available=front.concat(guards,late),maps=planner.unitDistances(available);
planner.assessHoldRoutes([h1,h2],available,maps,graph);
const base=planner.evaluatePortfolio([h1,h2,attack],available,maps,true);
assert(base);assert.equal(base.goals.find(g=>g.key===h2.key).strength,8,'keep only minimal integral HOLD garrison');
assert.equal(base.goals.find(g=>g.key===attack.key).strength,12,'core remains saturated');
const expanded=planner.distributeReserves(base,available,maps,graph),a=expanded.goals.find(g=>g.key===attack.key);
assert.equal(base.goals.find(g=>g.key===attack.key).strength,12,'reserve pass must not mutate trial');
assert(a.strength>=40,'attack receives the entire feasible surplus, not just required force');
assert.equal(a.assemblyDraft.result.preferredHold,2,'already concentrated HOLD is preferred');
assert(!a.assigned.some(x=>x.unit===late),'slow late guard is rejected');
assert(expanded.assignments.has(late)&&expanded.assignments.get(late)!==attack.key,'late unit goes to HOLD');
assert.equal(expanded.assignments.size,available.length);assert.equal(expanded.reserveDiagnostics.guardStrength,0);
assert(expanded.reserveDiagnostics.rejected.some(r=>r.unitId===late.id&&r.reason==='assembly deadline'));
assert.equal(expanded.goals.find(g=>g.key===h2.key).assigned.filter(x=>front.includes(x.unit)).length,2);
const minDraftDeadline=a.assemblyDraft.deadline;
planner.commitAllocation=expanded.assignments;planner.commit(expanded,graph,available,false,new Set());planner.commitAllocation=null;
const op=planner.goals.get(attack.key);
assert(op&&op.phase==='ASSEMBLING');assert.equal(op.assemblyDeadline,minDraftDeadline,'extras do not extend draft deadline');
assert.equal(op.plannedStrength,a.strength);assert(op.readyStrength>=10&&op.pendingMembers.length>0);
assert.equal(op.optionalWaitDeadline,op.assemblyDeadline,'new roster waits for all timely members');
const restored=makePlanner();assert(restored.restoreState(JSON.parse(JSON.stringify(planner.exportState()))));
assert.equal(restored.goals.get(attack.key).plannedStrength,op.plannedStrength);
assert.equal(restored.goals.get(attack.key).assemblyDeadline,minDraftDeadline);
// Freeze at the actual deadline, not two turns after minimum force arrived.
const arrived=planner.arrived(op,new Set()),pending=planner.operationMembers(op).filter(u=>!arrived.includes(u));
assert(pending.length);
planner.turn=Math.min(op.assemblyDeadline-1,planner.turn+3);planner.advanceOperation(op,graph,new Set());
assert.equal(op.phase,'ASSEMBLING');assert.equal(op.assemblyStage,0);
planner.turn=op.assemblyDeadline;planner.advanceOperation(op,graph,new Set());
assert(op.phase==='ASSAULT'||op.assemblyStage>0);assert(pending.every(u=>!op.initialGroup.includes(u.id)));
delete h1.holdEligible;delete h2.holdEligible;
// Frozen operation cannot take another freshly summoned reserve. The latter is
// transferred to HOLD at the batch threshold, not appended to the initial roster.
const frozen=makePlanner();frozen.goals.set(attack.key,{...op,phase:'ASSAULT'});
frozen.activeKeys=[attack.key];const frozenMembers=frozen.members(op.initialGroup);
const recruits=[unit(friend,3,7,6),unit(friend,4,7,6)];
const homeGuard=unit(friend,3,8,4);rememberHold(frozen,h1,[homeGuard]);
const av2=frozenMembers.concat(homeGuard,recruits),m2=frozen.unitDistances(av2);
const frozenPlan=frozen.evaluatePortfolio([h1,attack],av2,m2);
const f2=frozen.distributeReserves(frozenPlan,av2,m2,graph);
assert(recruits.every(u=>f2.assignments.get(u)===h1.key));
assert.equal(f2.goals.find(g=>g.key===attack.key).assigned.length,frozenMembers.length);
// GUARD batching with no offensive objective: below threshold keep GUARD; once
// reached send the entire batch, including existing free guards.
const batch=makePlanner(),home=unit(friend,4,8,4),g1=unit(friend,5,8,4),g2=unit(friend,6,8,4),g3=unit(friend,7,8,4);
rememberHold(batch,h1,[home]);
const runBatch=us=>{const m=batch.unitDistances(us);return batch.distributeReserves(batch.evaluatePortfolio([h1],us,m),us,m,graph);};
assert.equal(runBatch([home,g1,g2]).assignments.size,1);
assert.equal(runBatch([home,g1,g2,g3]).assignments.size,4);
// A displaced HOLD releases its whole group immediately, even below threshold.
const displaced=makePlanner();rememberHold(displaced,h2,[front[0]]);rememberHold(displaced,h1,[home]);
const ma=displaced.unitDistances([front[0],home]),dp=displaced.distributeReserves(displaced.evaluatePortfolio([h1],[front[0],home],ma),[front[0],home],ma,graph);
assert.equal(dp.assignments.get(front[0]),h1.key);
// No active target can accept a reserve: exceeding the threshold is legal.
assert.equal(batch.distributeReserves({goals:[],assignments:new Map(),score:0},[g1,g2,g3],batch.unitDistances([g1,g2,g3]),graph).assignments.size,0);
// Two offensive and two HOLD objectives, independent shortlist/portfolio limits.
const limits=makePlanner();limits.goals.clear();limits.assignments.clear();
const extraGoals=[{...attack,key:'attack2',zoneId:3,x:47,y:6,required:4,value:12},
	{...attack,key:'attack3',zoneId:2,x:26,y:6,required:4,value:10},hold(3,5,4),hold(4,5,4)];
const candidates=[attack,h1,h2,...extraGoals],portfolios=limits.allPortfolios(candidates,available,maps);
assert(portfolios.some(p=>p.goals.filter(g=>limits.isOffensive(g.type)).length===2&&p.goals.filter(g=>g.type==='HOLD_ZONE').length===2));
assert(portfolios.every(p=>p.goals.filter(g=>limits.isOffensive(g.type)).length<=2&&p.goals.filter(g=>g.type==='HOLD_ZONE').length<=2));
// Actual invasion: preserve a held zone with its live defenders, even if a high
// value attack would otherwise evict it. Include a known approaching enemy only.
for(const u of friend.units)if(u!==ourWizard)u.died=true;
const spider=unit(friend,25,6,5),rat=unit(friend,25,7,2),invader=unit(enemy,28,6,4),approach=unit(third,20,6,3),hidden=unit(third,27,6,100);hidden.hidden=true;
const defender=makePlanner();rememberHold(defender,h2,[spider,rat]);
const vis=defender.visibleZones(graph),obs=defender.observed(graph,vis);
let cs=defender.generateCandidates(graph,vis,obs),contested=cs.find(g=>g.key===h2.key);
assert(contested&&contested.type==='HOLD_ZONE'&&contested.contested);assert.equal(contested.threatStrength,7);assert.equal(contested.required,7);
// All real defenders pinned; a separate offensive candidate with high value
// cannot take the contested goal out of the selected portfolio.
const md=defender.unitDistances([spider,rat]);
const best=defender.allPortfolios([contested,{...attack,value:1000,required:1}],[spider,rat],md)[0];
assert(best.goals.some(g=>g.key===h2.key));assert.equal(best.assignments.get(spider),h2.key);assert.equal(best.assignments.get(rat),h2.key);
defender.plan(false);
assert.equal(defender.goals.get(h2.key).contested,true);assert(AIOrder.is(ai.getOrder(spider),'hold'));assert(AIOrder.is(ai.getOrder(rat),'hold'));
const save=JSON.parse(JSON.stringify(defender.exportState())),loaded=makePlanner();assert(loaded.restoreState(save));assert(loaded.goals.get(h2.key).contested);
invader.died=true;approach.died=true;defender.plan(false);assert(!defender.goals.get(h2.key)?.contested);
// Assigned but not arrived is not a real garrison; enemy wins the race -> CAPTURE.
spider.mapX=4;spider.mapY=6;rat.mapX=5;rat.mapY=6;invader.died=false;
const notArrived=makePlanner();rememberHold(notArrived,h2,[spider,rat]);
cs=notArrived.generateCandidates(graph,notArrived.visibleZones(graph),notArrived.observed(graph,notArrived.visibleZones(graph)));
assert.equal(cs.find(g=>g.key===h2.key).type,'CAPTURE_ZONE');
// Two real offensive destinations in opposite directions, with enough capacity
// on each side: quotas are proportional to goal value, not to minimum R.
for(const u of all)if(u!==ourWizard&&u!==target&&u!==otherWizard)u.died=true;
ourWizard.mapX=26;ourWizard.mapY=2;otherWizard.died=false;otherWizard.mapX=4;otherWizard.mapY=6;
const left=Array.from({length:9},(_,i)=>unit(friend,23+i%4,5+Math.floor(i/4),2,false,5));
const right=Array.from({length:9},(_,i)=>unit(friend,44+i%4,5+Math.floor(i/4),2,false,5));
const both=makePlanner();both.goals.clear();both.assignments.clear();both.activeKeys=[];
const leftAttack={key:'wizard:2',type:'ATTACK_WIZARD',target:otherWizard,zoneId:1,x:4,y:6,value:7,required:10};
const rightAttack={...attack,value:14};
rememberHold(both,h2,left);rememberHold(both,hold(3),right);
const twoArmy=left.concat(right),twoMaps=both.unitDistances(twoArmy);
const twoBase=both.evaluatePortfolio([leftAttack,rightAttack],twoArmy,twoMaps);
assert.equal(twoBase.assignments.size,10);
const two=both.distributeReserves(twoBase,twoArmy,twoMaps,graph);
assert.equal(two.assignments.size,twoArmy.length,'all feasible surplus goes to the two offensive groups');
const leftExtra=two.goals.find(g=>g.key===leftAttack.key).strength-10,rightExtra=two.goals.find(g=>g.key===rightAttack.key).strength-10;
assert(Math.abs(rightExtra-2*leftExtra)<=4,'2:1 soft quota, within one indivisible unit per share');
assert(two.goals.find(g=>g.key===leftAttack.key).assigned.filter(a=>left.includes(a.unit)).length>=5);
assert(two.goals.find(g=>g.key===rightAttack.key).assigned.filter(a=>right.includes(a.unit)).length>=5);
// Forward value rewards a real staging room on a route toward an objective.
otherWizard.died=true;
const fw=both.generateCandidates(graph,both.visibleZones(graph),both.observed(graph,both.visibleZones(graph)));
assert(fw.find(g=>g.key==='zone:3').forwardValue>0);
console.log('AI_FORWARD_RESERVES_PASS',{initial:a.strength,minimum:10,deadline:minDraftDeadline,late:late.id,guardBatch:true,contested:true,limits:'2+2',frozen:true,quota:[leftExtra,rightExtra]});
