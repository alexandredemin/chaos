// S1.7.3b defensive operations on a controlled dungeon (production planner).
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
	'aiassemblyplanner.js','aigraphstrategicplanner.js','aistrategicposition.js','aigraph17planner.js','aigraph173bplanner.js','ainavigator.js','aicontrol.js','aiturnplanner.js'])
	vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),context,{filename:f});
const cls=x=>vm.runInContext(x,context),AIOrder=cls('AIOrder'),AIControl=cls('AIControl'),Planner=cls('Graph173bStrategicPlanner');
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
function reset(wizard=true){for(const u of all)u.died=true;ourWizard.died=false;ourWizard.mapX=2;ourWizard.mapY=2;target.died=!wizard;target.mapX=67;target.mapY=6;ai.threats=[];ai.distantThreats=[];}
function snapshot(q){
	const available=friend.units.filter(u=>!u.died&&u!==ourWizard),enemies=q.known(),visible=q.visibleZones(graph),obs=q.observed(graph,visible),threats=q.holdThreats(graph,visible,obs,enemies),maps=q.unitDistances(available);
	const holds=graph.zones.filter(z=>z.id!==q.homeZone(graph)).map(z=>q.holdGoal(z,graph,obs,threats));
	const held=q.currentHeld(available,graph,holds);
	q.evaluator=new (cls('AIStrategicPosition'))(graph,{home:[ourWizard.mapX,ourWizard.mapY],heldZones:held,enemies:enemies.map(e=>({id:e.id,x:e.mapX,y:e.mapY,wizard:e===e.player.wizard,strength:q.strength(e)}))});
	q.positionCache=new Map();q.defenseExitDistances=new Map();q.baseline=q.position(held);q.defenseMaps=maps;
	const candidates=q.makeCandidates(graph,visible,obs,threats,enemies,holds);
	const all=candidates.mandatory.concat(candidates.optional);q.assessHoldRoutes(all,available,maps,graph);
	for(const h of all.filter(g=>g.type==='HOLD_ZONE')){h.capacity=50;for(const u of available)if(q.assignments.get(u)===h.key&&q.inside(u,h.zoneId,graph))h.holdEligible.add(u);}
	const ctx={graph,enemies,available,maps,reserved:new Set(),edges:new Map(),trials:0,truncated:false,threats};
	return {ctx,holds,candidates,all};
}
function trials(q,gs,ctx){const results=[];q.trial(gs,ctx,p=>results.push(p));return results;}
function best(q,plans){return plans.reduce((b,p)=>q.better(p,b)?p:b,null);}
// Small deficit must not erase the actual barrier or the cost of releasing it.
{
	reset(false);const def=unit(friend,45,6,8),foe=unit(enemy,53,6,11,false,4),q=makePlanner();rememberHold(q,3,[def]);
	const {ctx,all}=snapshot(q),h=all.find(g=>g.key==='zone:3');
	assert(h.required>8&&h.required<11);assert(q.baseline.heldZones.includes(3));
	const stay=best(q,trials(q,[h],ctx)),leave=best(q,trials(q,[],ctx));
	assert(stay.evaluation.transitionHeld.includes(3));assert(leave.evaluation.transitionDelta<0);assert(stay.evaluation.baseLosses.includes(3));
	assert(!stay.evaluation.futureHeld.includes(3));assert(!q.canReleaseTie(leave,stay,ctx));
	assert.equal(stay.evaluation.score,stay.evaluation.transitionDelta+q.config.strategicRisk*(stay.evaluation.enemyDelta+stay.evaluation.discount*(stay.evaluation.gain+stay.evaluation.combatBonus)+stay.evaluation.partialBonus)+stay.evaluation.prepBonus);
	console.log('SMALL_DEFICIT',h.required,stay.evaluation.transitionDelta,leave.evaluation.transitionDelta,stay.evaluation.baseLosses);
}
// Rescue a contested room with two timely, indivisible forces; no magical kills.
{
	reset(false);const def=unit(friend,45,6,4),enemy1=unit(enemy,49,6,14),a=unit(friend,43,6,5,false,4),b=unit(friend,51,6,6,false,4),q=makePlanner({positionReplacementMargin:0});
	rememberHold(q,3,[def]);const {ctx,all}=snapshot(q),h=all.find(g=>g.key==='zone:3'),r=all.find(g=>g.key==='reinforce:3');
	assert(h.contested&&r);assert(q.compatible([h],r)&&q.compatible([r],h));assert(!trials(q,[r],ctx).length);
	const base=best(q,trials(q,[h],ctx)),results=trials(q,[h,r],ctx),rescued=results.find(p=>p.evaluation.reinforcements[0].saved);
	assert(base.evaluation.futureLosses.includes(3));assert.equal(base.goals[0].strength,4,'no automatic recruitment into contested HOLD');
	assert(rescued,'timely combined reinforcement saves HOLD');assert(rescued.evaluation.futureHeld.includes(3));assert(!rescued.evaluation.futureLosses.includes(3));
	assert.equal(rescued.evaluation.combatBonus,0);assert.equal(rescued.evaluation.removedEnemyIds.length,0);assert(rescued.evaluation.projectedEnemyNodes[enemy1.id]!=null);
	assert(rescued.score>base.score);h.capacity=1;assert(!trials(q,[h,r],ctx).length,'target capacity bounds new aid');h.capacity=50;
	const rg=rescued.goals.find(g=>g.key===r.key);assert.equal(rg.op.forces.length,2);assert(rg.op.forces.every(f=>f.launched&&f.startTurn===q.turn));
	assert(rescued.assignments.get(def)===h.key&&rescued.assignments.get(a)===r.key&&rescued.assignments.get(b)===r.key);
	const partial=results.find(p=>p.evaluation.reinforcements[0]&&!p.evaluation.reinforcements[0].saved);assert(partial&&partial.evaluation.partialBonus>0&&partial.evaluation.futureLosses.includes(3));
	assert(partial.evaluation.partialBonus<rescued.evaluation.reinforcements[0].value);
	const before=JSON.stringify(plain(q.exportState()));trials(q,[h,r],ctx);assert.equal(JSON.stringify(plain(q.exportState())),before);
	q.commit17(rescued,ctx);assert(q.isCommitted(q.goals.get(r.key)));assert.equal(ai.getTacticalProfile(a),'balanced');
	const saved=plain(q.exportState());assert.equal(saved.version,4);const restored=makePlanner();assert(restored.restoreState(saved));assert(!restored.restoreState({...saved,version:3}));
	assert(!new (cls('Graph17StrategicPlanner'))(ai).restoreState(saved));
	a.mapX=44;b.mapX=50;restored.advance(graph,[enemy1],new Set(),[h],ctx.threats);
	assert(!restored.goals.has(r.key));assert(restored.assignments.get(a)===h.key&&restored.assignments.get(b)===h.key);assert(AIOrder.is(ai.getOrder(a),'hold'));
	console.log('RESCUE',base.score,rescued.score,'partial',partial.score,'operations',rg.op.forces.length);
}
// A force that arrives after the battle cannot earn even partial rescue credit.
{
	reset(false);const def=unit(friend,45,6,4),foe=unit(enemy,49,6,14),late=unit(friend,38,6,12,false,2),q=makePlanner();rememberHold(q,3,[def]);
	const {ctx,all}=snapshot(q),h=all.find(g=>g.key==='zone:3'),r=all.find(g=>g.key==='reinforce:3');
	assert(r);assert(!trials(q,[h,r],ctx).length);assert(q.forecast(q.defenseThreats.get(3),[def],[late],ctx).deficit===10);
}
// One approaching enemy must not be forecast simultaneously in two rooms.
{
	reset(false);const a=unit(friend,29,6,8),b=unit(friend,45,6,8),foe=unit(enemy,37,6,12,false,4),q=makePlanner();rememberHold(q,2,[a]);rememberHold(q,3,[b]);snapshot(q);
	assert.equal([...q.defenseThreats.values()].flatMap(f=>f.enemies).filter(e=>e.enemyId===foe.id).length,1);
}
// Full planner path, existing home GUARD protected and spare TFs may compete.
{
	reset(false);const home=unit(friend,3,3,4),def=unit(friend,45,6,4),a=unit(friend,43,6,5),b=unit(friend,51,6,6),foe=unit(enemy,49,6,14),q=makePlanner({positionReplacementMargin:0});rememberHold(q,3,[def]);q.plan();
	assert(q.defenseReserved.has(home));assert(!q.assignments.has(home));assert(q.lastDecision.positionPortfolio);
	assert(q.lastDecision.candidates.some(g=>g.type==='REINFORCE_ZONE'));
	assert(q.goals.has('reinforce:3'),'full pipeline chooses meaningful timely rescue');
	assert(q.goals.has('zone:3'));assert(q.lastDecision.positionPortfolio.futureHeld.includes(3));
	assert(!q.lastDecision.positionPortfolio.futureLosses.includes(3));
	ourWizard.mapX=45;ourWizard.mapY=5;q.plan();assert(!q.goals.has('zone:3')&&!q.goals.has('reinforce:3'),'moving home cancels territorial operation');
}
assert.equal(cls('AIStrategicPlannerRegistry').create('graph173b',ai).constructor.name,'Graph173bStrategicPlanner');
console.log('AI_GRAPH173B_PASS: actual control, enemy forecast, timely/partial/late aid, atomic forces, no kill bonus, exclusive threat, save/merge, full planner and wizard reserve');
// Real alternatives: saving a low-value room and attacking an exposed wizard compete
// for the very same force. The battle forecast does not delete the attacker's army.
{
	reset(true);const def=unit(friend,45,6,4),foe=unit(enemy,49,6,12),reserve=unit(friend,51,6,20,false,4),q=makePlanner({positionReplacementMargin:0});rememberHold(q,3,[def]);
	const {ctx,all}=snapshot(q),h=all.find(g=>g.key==='zone:3'),r=all.find(g=>g.key==='reinforce:3'),attack=all.find(g=>g.type==='ATTACK_WIZARD');
	const help=best(q,trials(q,[h,r],ctx)),strike=best(q,trials(q,[h,attack],ctx));
	assert(help&&strike&&help.evaluation.reinforcements[0].saved);assert(strike.evaluation.combatBonus>=100);
	assert(strike.evaluation.futureLosses.includes(3));assert(!strike.evaluation.removedEnemyIds.includes(foe.id));assert(strike.score>help.score);
	const {chosen}=q.selectPortfolio({mandatory:[],optional:[h,r,attack]},ctx);
	assert(chosen.goals.some(g=>g.type==='ATTACK_WIZARD'));assert(chosen.evaluation.futureLosses.includes(3));
	assert(chosen.assignments.get(reserve)===attack.key);console.log('COUNTERATTACK',help.score,strike.score,chosen.score);
}
// With a second independent force, both operations can be executed in one trial.
{
	reset(true);const def=unit(friend,45,6,4),foe=unit(enemy,49,6,12),aid=unit(friend,43,6,10),strike=unit(friend,63,6,20),q=makePlanner();rememberHold(q,3,[def]);
	const {ctx,all}=snapshot(q),h=all.find(g=>g.key==='zone:3'),r=all.find(g=>g.key==='reinforce:3'),attack=all.find(g=>g.type==='ATTACK_WIZARD');
	const both=trials(q,[h,r,attack],ctx).find(p=>p.evaluation.reinforcements.some(a=>a.saved)&&p.evaluation.combatBonus>=100);
	assert(both,'two operational slots admit defense and offense');assert(both.assignments.get(aid)===r.key&&both.assignments.get(strike)===attack.key);
	assert(!both.evaluation.futureLosses.includes(3));assert(!both.evaluation.removedEnemyIds.includes(foe.id));
}
// No full or partial credit when the first failing battle cannot be reached in time,
// even if a late reinforcement would reduce the deficit against a second wave.
{
	reset(false);const def=unit(friend,45,6,4),foe=unit(enemy,49,6,10),later=unit(enemy,56,6,20,false,4),aid=unit(friend,39,6,20,false,2),q=makePlanner();rememberHold(q,3,[def]);
	const {ctx,all}=snapshot(q),h=all.find(g=>g.key==='zone:3'),r=all.find(g=>g.key==='reinforce:3');assert(r);assert(!trials(q,[h,r],ctx).length);
}
// Forecast for the next turn keeps a local free reserve rather than issuing a new far HOLD.
{
	reset(false);const reserve=unit(friend,3,3,5),q=makePlanner(),ctx={graph,maps:q.unitDistances([reserve]),available:[reserve],homeDefense:{mode:'PREALERT',homeZone:1,requiredStrength:5,nearestEnemyETA:4,guardPresentStrength:5,guardIncomingStrength:0,timelyInterceptStrength:0,enemies:[{homeETA:4,attackETA:4,strength:10}]}};
	const h={type:'HOLD_ZONE',key:'zone:2',zoneId:2,garrisonReadyETA:5,assigned:[{unit:reserve}]};
	assert(!q.guardForecastAllows([h],new Map([[reserve,h.key]]),ctx));assert(q.guardForecastAllows([],new Map(),ctx));
	ctx.homeDefense.guardPresentStrength=15;assert(q.guardForecastAllows([h],new Map([[reserve,h.key]]),ctx));
}
console.log('AI_GRAPH173B_ALTERNATIVES_PASS: counterattack vs rescue, simultaneous operations, first-deadline partial credit, home lookahead');
// A donor HOLD keeps its indivisible minimum; surplus does not automatically
// get absorbed by the contested target, and ties keep the attacked room.
{
	reset(false);const def=unit(friend,45,6,4),donor=unit(friend,29,6,8,false,20),surplus=unit(friend,28,6,10,false,20),foe=unit(enemy,49,6,12),q=makePlanner();rememberHold(q,3,[def]);rememberHold(q,2,[donor,surplus]);
	const {ctx,all}=snapshot(q),h=all.find(g=>g.key==='zone:3'),source=all.find(g=>g.key==='zone:2'),r=all.find(g=>g.key==='reinforce:3');
	const plans=trials(q,[source,h,r],ctx);
	assert(plans.some(p=>p.evaluation.reinforcements[0].saved),'timely surplus from donor HOLD');
	for(const p of plans){assert(p.goals.find(g=>g.key===source.key).strength>=source.required);assert([donor,surplus].some(u=>p.assignments.get(u)===source.key));}
	const stay=best(q,trials(q,[h,source],ctx)),leave=best(q,trials(q,[source],ctx));
	assert(stay&&leave);assert(q.better({...stay,score:0},{...leave,score:0}),'equal score retains an attacked HOLD');
}
// Expiration of a stalled reinforcement frees the operational slot without moving the defender.
{
	reset(false);const def=unit(friend,45,6,4),foe=unit(enemy,49,6,12),aid=unit(friend,43,6,10),q=makePlanner();rememberHold(q,3,[def]);const {ctx,all}=snapshot(q),h=all.find(g=>g.key==='zone:3'),r=all.find(g=>g.key==='reinforce:3');
	const saved=trials(q,[h,r],ctx).find(p=>p.evaluation.reinforcements[0].saved);assert(saved);q.commit17(saved,ctx);const deadline=q.goals.get(r.key).reinforceDeadline;
	q.turn=deadline+1;q.advance(graph,[foe],new Set(),[h],ctx.threats);assert(!q.goals.has(r.key));assert(q.goals.has(h.key));assert(q.assignments.get(def)===h.key);assert(q.goalEvents.some(e=>e.reason==='reinforcement deadline expired'));
}
console.log('AI_GRAPH173B_LIFECYCLE_PASS: tie stability, donor minimum, reinforcement expiry');
// Real controller switch resets incompatible strategic orders; the old registry entry remains usable.
{
	reset(false);const def=unit(friend,45,6,8);const old=ai.setStrategicPlanner('graph17');rememberHold(old,3,[def]);
	assert(AIOrder.is(ai.getOrder(def),'hold'));const next=ai.setStrategicPlanner('graph173b');assert.equal(next.constructor.name,'Graph173bStrategicPlanner');
	assert.equal(ai.getOrder(def),null);assert.equal(next.activeKeys.length,0);rememberHold(next,3,[def]);
	const back=ai.setStrategicPlanner('graph17');assert.equal(back.constructor.name,'Graph17StrategicPlanner');assert.equal(ai.getOrder(def),null);assert.equal(back.activeKeys.length,0);
}
console.log('AI_GRAPH173B_SWITCH_PASS: actual controller resets incompatible rosters in both directions');
