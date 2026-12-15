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
	'aiassemblyplanner.js','aigraphstrategicplanner.js','aistrategicposition.js','aigraph17planner.js','aigraph173bplanner.js','aigraph174bplanner.js','ainavigator.js','aicontrol.js','aiturnplanner.js'])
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

// S1.7.4a: the previous graph17 remains a control; graph173b now uses joint contact checks.
{
	reset(true);const a=unit(friend,29,6,10),b=unit(friend,38,6,10),foe=unit(enemy,47,6,10),q=makePlanner();
	const {ctx,all}=snapshot(q),attack=all.find(g=>g.type==='ATTACK_WIZARD');
	const groups=q.buildForces([a,b],graph),old=new (cls('Graph17StrategicPlanner'))(ai);
	assert.equal(groups.length,2);assert(groups.every(g=>old.forceEdge(g,attack,{...ctx,edges:new Map()})===null),'baseline rejects each group alone');
	const edges=groups.map(g=>q.forceEdge(g,attack,ctx));assert(edges.every(Boolean));
	assert(edges.every(e=>q.operation(attack,[e],ctx)===null),'unsupported solo assaults still rejected');
	const op=q.operation(attack,edges,ctx);assert(op?.ready,'joint crossing of the hostile room is now feasible');
	assert.equal(op.strength,20);assert.equal(op.route.ordinary,10);assert.equal(op.route.enemyIds.length,1);
	const contact=op.route.contacts.find(c=>c.site==='zone:3');assert(contact.safe&&contact.strength===20&&contact.participants.length===2);
	assert.equal(op.forces[0].arrivalTurn,op.forces[1].arrivalTurn);
	assert.equal(op.forces[0].startTurn+op.forces[0].arrivalETA,op.forces[1].startTurn+op.forces[1].arrivalETA);
	const full=trials(q,[attack],ctx).find(p=>p.goals[0].op.ready&&p.goals[0].op.forces.length===2);
	assert(full,'allocator actually considers the combined operation');assert.equal(full.assignments.get(a),attack.key);assert.equal(full.assignments.get(b),attack.key);
	q.commit17(full,ctx);const restored=makePlanner();assert(restored.restoreState(plain(q.exportState())));
	assert.deepEqual(plain(restored.goals.get(attack.key).taskForces),plain(q.goals.get(attack.key).taskForces));
	console.log('COORDINATED_ROUTE',plain(op.route.contacts), 'arrival',op.eta);
}
// Unique corridor enemy only charges the passing group, not another force downstream.
{
	reset(true);const a=unit(friend,29,6,10),b=unit(friend,38,6,20),foe=unit(enemy,47,6,10),blocker=unit(enemy,32,6,8),q=makePlanner();
	const {ctx,all}=snapshot(q),attack=all.find(g=>g.type==='ATTACK_WIZARD'),groups=q.buildForces([a,b],graph);
	const edges=groups.map(g=>q.forceEdge(g,attack,ctx));assert(edges.every(Boolean));
	assert.equal(q.operation(attack,edges,ctx),null,'support cannot be borrowed from another corridor');
	const bad=ctx.offensiveFeasibility.examples.find(e=>e.reason==='unsupported route contact');assert(bad&&bad.site==='cell:'+(6*W+32)&&bad.strength===10);
	blocker.testStrength=6;ctx.edges.clear();const safe=q.operation(attack,groups.map(g=>q.forceEdge(g,attack,ctx)),ctx);
	assert(safe?.ready);assert.equal(safe.route.contacts.find(c=>c.site==='cell:'+(6*W+32)).strength,10);
	assert.equal(safe.route.contacts.find(c=>c.site==='zone:3').strength,30);
}
// Separate arrival windows and route divergence do not create imaginary support.
{
	reset(false);const foe=unit(enemy,47,6,12),other=unit(enemy,32,6,12),q=makePlanner(),ctx={enemies:[foe,other]};
	const a={group:{origin:'A'},contacts:[{site:'zone:3',enemyIds:[foe.id],first:2,ready:2,strength:10},{site:'cell:1',enemyIds:[other.id],first:5,ready:5,strength:10}]};
	const b={group:{origin:'B'},contacts:[{site:'zone:3',enemyIds:[foe.id],first:2,ready:2,strength:10}]};
	let checks=q.checkRouteContacts([a,b],[0,0],ctx);assert(checks[0].safe&&!checks[1].safe);
	checks=q.checkRouteContacts([a,b],[0,3],ctx);assert(!checks[0].safe&&checks[0].strength===10);
	// If the first force can clear the room on its own, a late second force is not charged the same enemy again.
	a.contacts[0].strength=20;checks=q.checkRouteContacts([a,b],[0,5],ctx);assert(checks[0].safe&&checks[0].participants.length===1);
}
// Minimal sufficient subsets, actual arrivals, capacity, fractional strengths, deterministic ties.
{
	reset(false);const q=makePlanner(),a=unit(friend,45,5,8),b=unit(friend,46,5,8),c=unit(friend,47,5,5),d=unit(friend,48,5,4),e=unit(friend,49,5,2);
	const us=[a,b,c,d,e],h={zoneId:3,required:10.66};
	assert.equal(q.force(q.garrison(us,h,graph)),11,'exact subset 5+4+2 instead of 8+8');
	assert.equal(q.force(q.minimumRoster(us,10.66,2)),12,'respect slot capacity');
	assert.deepEqual([...q.minimumRoster(us,3,Infinity,u=>u===a?0:1)],[a],'do not replace present defender with distant weaker ones');
	assert.deepEqual([...q.minimumRoster(us,10,Infinity,u=>u===a?0:u===b?1:2)],[a,b],'earliest adequate cohort');
	assert.equal(q.force(q.minimumRoster(us,30)),27,'insufficient pool stays available to defense');
	assert.equal(q.minimumRoster(us,0).length,0);
	const frac=unit(friend,50,5,2.5);assert.equal(q.force(q.minimumRoster([e,frac,d],4.1)),4.5);
	assert.deepEqual([...q.minimumRoster([a,b],7)],[a]);
	// Compare exact DP to exhaustive enumeration for typical integral strengths.
	let seed=123;const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
	for(let i=0;i<100;i++){
		const pool=Array.from({length:8},(_,j)=>({id:j,testStrength:1+rand(9),player:friend})),req=1+rand(25)+.2,cap=1+rand(8);
		let min=Infinity,max=0;
		for(let mask=0;mask<256;mask++){
			const selected=pool.filter((u,j)=>mask&(1<<j));if(selected.length>cap)continue;
			const sum=q.force(selected);max=Math.max(max,sum);if(sum>=req)min=Math.min(min,sum);
		}
		assert.equal(q.force(q.minimumRoster(pool,req,cap)),Number.isFinite(min)?min:max);
	}
}
// Full wizard defense keeps a physically present adequate smaller roster, not the nearest heavy unit.
{
	reset(false);const heavy=unit(friend,3,2,8),light=unit(friend,2,3,4),q=makePlanner();q.plan();
	assert(q.defenseReserved.has(light));assert(!q.defenseReserved.has(heavy));assert.equal(q.wizardDefenseInfo.guardPresentStrength,4);
	assert.equal(q.config.maxHoldGoals,2);assert.equal(q.config.routeSupportSlack,2);
}
console.log('AI_GRAPH174A_PASS: actual joint routes, isolated corridor, late support, split routes, exact roster/100 exhaustive comparisons, GUARD, allocator and compatible save');
// A real retained HOLD leaves the optimal minimum and contributes the complete surplus to offense.
{
	reset(true);const q=makePlanner(),us=[8,8,5,4,2].map((s,i)=>unit(friend,24+i,6,s));rememberHold(q,2,us);
	const {ctx,all}=snapshot(q),h=all.find(g=>g.key==='zone:2'),attack=all.find(g=>g.type==='ATTACK_WIZARD');h.required=10.66;
	const plan=trials(q,[h,attack],ctx).find(p=>p.goals.find(g=>g.key===attack.key)?.op.ready);
	assert(plan);assert.equal(plan.goals.find(g=>g.key===h.key).strength,11);assert.equal(plan.goals.find(g=>g.key===attack.key).strength,16);
	assert.equal(new Set([...plan.assignments.keys()]).size,5);
	const oldState=plain(q.exportState());delete oldState.config.routeSupportSlack;
	const restored=makePlanner();assert(restored.restoreState(oldState));assert.equal(restored.config.routeSupportSlack,2);
}
console.log('AI_GRAPH174A_RETAINED_GARRISON_PASS: reserve 16 from strength 27, historical version4 state compatible');

// Physical room overlap, not an exact cell intersection, suffices for timely support.
{
	reset(true);const q=makePlanner(),a=unit(friend,43,6,8),b=unit(friend,51,6,8),foe=unit(enemy,47,6,10),ctx={graph,enemies:[foe,target],maps:q.unitDistances([a,b])};
	const attack={target,targetId:target.id,zoneId:4};
	const edges=[{group:{origin:'left',members:[a]},paths:[{cells:[[44,6],[45,5]]}]},{group:{origin:'right',members:[b]},paths:[{cells:[[50,6],[49,7]]}]}];
	for(const e of edges)e.contacts=q.routeContacts(e,attack,ctx);
	const checks=q.checkRouteContacts(edges,[0,0],ctx);
	assert.equal(checks.length,1);assert.equal(checks[0].site,'zone:3');assert.equal(checks[0].strength,16);assert(checks[0].safe);
}
console.log('AI_GRAPH174A_ROOM_ENTRANCES_PASS: disjoint cells in one hostile room');

// S1.7.4b differs only in the territorial cap; its common portfolios keep the same utility.
const Unlimited=cls('Graph174bStrategicPlanner');
{
	reset(false);const home=unit(friend,3,3,4),a=unit(friend,25,6,8),b=unit(friend,46,6,8),c=unit(friend,65,6,8);
	const q=new Unlimited(ai);q.lastGraph=graph;q.turn=40;const limited=makePlanner();
	for(const planner of [q,limited]){rememberHold(planner,2,[a]);rememberHold(planner,3,[b]);}
	const plansFor=p=>{const {ctx,all}=snapshot(p),hs=all.filter(g=>g.type==='HOLD_ZONE');assert.equal(hs.length,3);return {ctx,result:p.selectPortfolio({mandatory:[],optional:hs},ctx)};};
	const old=plansFor(limited),expanded=plansFor(q),key=p=>p.goals.map(g=>g.key).sort().join(',');
	assert.equal(old.ctx.portfolioSearch.visited,7);assert.equal(expanded.ctx.portfolioSearch.visited,8);
	assert(expanded.result.plans.some(p=>p.goals.length===3&&p.goals.every(g=>g.strength>=g.required)),'third HOLD with two retained rooms is feasible');
	assert(old.result.plans.every(p=>p.goals.length<=2));
	for(const p of old.result.plans){const same=expanded.result.plans.find(x=>key(x)===key(p));assert(same&&Math.abs(same.score-p.score)<1e-8,'same score for common portfolios');}
	const three=expanded.result.plans.find(p=>p.goals.length===3);q.commit17(three,expanded.ctx);
	assert.equal(q.activeKeys.length,3);assert.equal(new Set([...q.assignments.keys()]).size,q.assignments.size);
	const state=plain(q.exportState()),restored=new Unlimited(ai);
	assert.equal(state.config.maxHoldGoals,null);assert.equal(state.version,5);assert(restored.restoreState(state));
	assert.equal(restored.activeKeys.length,3);assert.equal(restored.assignments.size,q.assignments.size);
	assert(!limited.restoreState(state));assert(!restored.restoreState(limited.exportState()));
	// Force unlimited policy even if a stale setting is supplied.
	assert(restored.restoreState({...state,config:{...state.config,maxHoldGoals:2}}));assert.equal(restored.config.maxHoldGoals,null);
	assert(restored.withinLimits(three.goals));assert(!limited.withinLimits(three.goals));
	assert.equal(q.config.maxOffensiveGoals,2);assert.equal(q.config.maxHoldCandidates,4);assert.equal(q.config.maxAssignmentTrials,2048);
	const ops=['CAPTURE_ZONE','ATTACK_WIZARD','REINFORCE_ZONE'].map(type=>({type}));
	assert(q.withinLimits(three.goals.concat(ops.slice(0,2))));assert(!q.withinLimits(three.goals.concat(ops)));
	assert(q.withinLimits(Array.from({length:20},()=>({type:'HOLD_ZONE'}))));
	// Full planning, including GUARD and the previous 3-HOLD portfolio, must work after reload.
	restored.plan();assert(restored.defenseReserved.has(home));assert(restored.lastDecision.portfolioSearch.visited>=8);
	assert(restored.lastDecision.positionPortfolio);assert(!restored.lastDecision.positionPortfolio.truncated);
	console.log('UNLIMITED_HOLD',old.ctx.portfolioSearch,expanded.ctx.portfolioSearch,'restored',restored.lastDecision.portfolioSearch);
}
// CAPTURE can be initiated while two HOLD are kept, then converted to a third HOLD.
{
	reset(true);const a=unit(friend,25,6,8),b=unit(friend,46,6,8),strike=unit(friend,60,6,40,false,4),q=new Unlimited(ai);
	q.lastGraph=graph;q.turn=40;rememberHold(q,2,[a]);rememberHold(q,3,[b]);
	const {ctx,all}=snapshot(q),h2=all.find(g=>g.key==='zone:2'),h3=all.find(g=>g.key==='zone:3'),cap=all.find(g=>g.type==='CAPTURE_ZONE'&&g.zoneId===4);
	assert(h2&&h3&&cap);const limited=makePlanner();assert(!limited.withinLimits([h2,h3,cap]));
	const result=q.selectPortfolio({mandatory:[],optional:[h2,h3,cap]},ctx);
	const combined=result.plans.find(p=>p.goals.length===3&&p.goals.find(g=>g.key===cap.key)?.op.ready);
	assert(combined,'ready capture plus two held rooms is considered');q.commit17(combined,ctx);
	const s=q.goals.get(cap.key);assert(q.isCommitted(s));assert.equal(q.activeKeys.length,3);
	const restored=new Unlimited(ai);assert(restored.restoreState(plain(q.exportState())));restored.lastGraph=graph;
	for(const u of restored.members(s.initialGroup)){u.mapX=64;u.mapY=6;}
	target.died=true;restored.turn++;const {holds,ctx:after}=snapshot(restored);restored.advance(graph,[],new Set(),holds,after.threats);
	assert.equal(restored.goals.get(cap.key).type,'HOLD_ZONE');assert.equal(restored.activeKeys.length,3);
	assert(restored.assignments.get(strike)===cap.key);assert(AIOrder.is(ai.getOrder(strike),'hold'));
	assert.equal(restored.goals.get(cap.key).pinUntil,restored.turn);
	console.log('UNLIMITED_CAPTURE_PASS: two retained HOLD + ready CAPTURE -> three HOLD');
}
// Actual controller switching is clean; no old assignments are recovered across planner IDs.
{
	reset(false);const a=unit(friend,45,6,8),old=ai.setStrategicPlanner('graph173b');rememberHold(old,3,[a]);
	const q=ai.setStrategicPlanner('graph174b');assert(q instanceof Unlimited);assert.equal(q.activeKeys.length,0);assert.equal(ai.getOrder(a),null);
	rememberHold(q,3,[a]);q.lastGraph=graph;ai.setOrder(a,null);
	const getGoal=ai.getCurrentMainGoal;ai.getCurrentMainGoal=()=>AIOrder.targetPos(ai.getOrder(a));
	assert(ai.chooseNewMainGoal(a));assert.equal(ai.getOrder(a).state.graphGoalKey,'zone:3');ai.getCurrentMainGoal=getGoal;
	const back=ai.setStrategicPlanner('graph173b');assert.equal(back.config.maxHoldGoals,2);assert.equal(back.activeKeys.length,0);assert.equal(ai.getOrder(a),null);
}
console.log('AI_GRAPH174B_PASS: unlimited HOLD, unchanged common scores, CAPTURE lifecycle, two operations, save/load, switch');
