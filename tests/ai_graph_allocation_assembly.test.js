// Graph S1 allocation and joint assembly-readiness regressions.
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
const a={key:'wizard:1',type:'ATTACK_WIZARD',zoneId:2,target:theirWizard,x:26,y:5,value:16.4,required:19};
const capture={key:'zone:2',type:'CAPTURE_ZONE',zoneId:2,x:24,y:5,value:9,required:8};
const hold={key:'zone:1',type:'HOLD_ZONE',zoneId:1,x:5,y:5,value:4,required:4};
const third=unit(friend,5,5),late=unit(friend,2,2);
u1.testStrength=6;u2.testStrength=8;third.testStrength=4;late.testStrength=1;late.config.features.move=1;
const defenders=[unit(enemy,24,3),unit(enemy,24,4),unit(enemy,25,4)];
const old={key:a.key,type:a.type,phase:'PREPARING',lastProgressTurn:1,lastStrength:18,requiredStrength:19,readiness:18/19};
planner.goals.set(a.key,old);planner.activeKeys=[a.key];planner.turn=8;
for(const u of [u1,u2,third])planner.assignments.set(u,a.key);
const available=[u1,u2,third,late],maps=planner.unitDistances(available);
const oldOrders=ai.orders;
const trial=planner.evaluatePortfolio([a],available,maps,true);
assert.equal(trial.goals[0].strength,19,'18/19 must accept even a distant one-strength recruit');
assert(trial.allocationDiagnostics.steps.some(s=>s.unitId===late.id&&s.utility>0));
assert.equal(trial.goals[0].status,'EXECUTING');
assert.equal(trial.score,trial.goals[0].goalScore,'portfolio and greedy share same goal score');
assert.equal(planner.evaluatePortfolio([a,capture],available,maps),null,'overlap rejected even for direct trial');
planner.config.maxActiveGoals=3;
for(const p of planner.allPortfolios([a,capture,hold],available,maps))
    assert(!(p.goals.some(g=>g.key===a.key)&&p.goals.some(g=>g.key===capture.key)));
assert.equal(ai.orders,oldOrders,'trial allocation does not alter orders');
// GoalScore invariants (including over-cap strength and insertion of high-quality members).
let seed=12345;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
for(const beta of [0,.5,1]){
    planner.config.offensiveReadinessBeta=beta;
    for(let i=0;i<150;i++){
        const group=Array.from({length:1+Math.floor(random()*6)},()=>({strength:1+Math.floor(random()*9),quality:.01+.99*random()}));
        const before=planner.goalScore(a,group),newMember={strength:1+Math.floor(random()*9),quality:.01+.99*random()};
        const after=planner.goalScore(a,[...group,newMember]);
        assert(after>=before-1e-10,'weighted coverage monotone');
        assert(after<=a.value+1e-10,'score bounded by goal value');
        assert(Math.abs(before-planner.goalScore(a,group.slice().reverse()))<1e-10,'score independent of order');
        if(group.reduce((n,x)=>n+x.strength,0)<a.required)assert(after>before,'underfilled goal gains positive value');
    }
}
planner.config.offensiveReadinessBeta=.5;planner.config.maxActiveGoals=1;
const beforePlanOrders=ai.orders;planner.plan(false);
assert.notEqual(planner.goals.get(a.key)?.phase,'PREPARING','expired preparing is rescued by incoming recruit before timeout');
assert(planner.goals.get(a.key)?.initialGroup.includes(late.id),'new recruit included in fixed roster');
assert(ai.orders>beforePlanOrders);
// A true non-progress timeout uses phase even if status is absent.
const stalled=new GraphStrategicPlanner(ai,planner.config);
late.died=true;stalled.turn=8;stalled.goals=new Map([[a.key,{key:a.key,type:a.type,phase:'PREPARING',lastProgressTurn:1,lastStrength:18,requiredStrength:19,readiness:18/19}]]);
stalled.activeKeys=[a.key];stalled.assignments=new Map([[u1,a.key],[u2,a.key],[third,a.key]]);
stalled.plan(false);
assert(stalled.goalEvents.some(e=>e.key===a.key&&e.reason.includes('preparing timeout')));
assert(stalled.cooldowns.get(a.key)>stalled.turn);
assert(!stalled.activeKeys.includes(a.key));
late.died=false;
// Joint readiness: actual defenders currently require 19, arrived strength 14,
// and the original laggard has strength 6. Old timeout would abort at 74%.
const stage=helper.area([6,5],3,[u1,u2,third],2,graph);
assert(stage);
const cells=stage.cells.filter(k=>k!==index(ourWizard.mapX,ourWizard.mapY));
function place(u,k){u.mapX=k%W;u.mapY=Math.floor(k/W);}
place(u1,cells[0]);place(u2,cells[1]);third.testStrength=6;
third.mapX=10;third.mapY=5;
assert(!planner.insideAssembly(third,stage));
assert(Number.isFinite(helper.eta(third,stage))&&helper.eta(third,stage)>0);
const assemblyState=()=>({key:a.key,type:a.type,phase:'ASSEMBLING',zoneId:2,targetPlayerIndex:1,
    requiredStrength:19,initialGroup:[u1.id,u2.id,third.id],reinforcementMembers:[],assembly:stage,
    assemblyStartTurn:1,assemblyDeadline:9,assemblyHardDeadline:16});
const sim=new GraphStrategicPlanner(ai,planner.config);sim.turn=9;
let s=assemblyState();sim.advanceOperation(s,graph,new Set());
assert.equal(s.phase,'ASSEMBLING','required laggard extends original deadline despite <80% ready');
assert.equal(s.readyStrength,14);assert.equal(s.pendingStrength,6);assert.equal(s.potentialStrength,20);
assert(s.assemblyExtensionUsed&&s.assemblyDeadline<=s.assemblyHardDeadline);
const fixedDeadline=s.assemblyDeadline;
sim.turn++;sim.advanceOperation(s,graph,new Set());assert.equal(s.assemblyDeadline,fixedDeadline,'deadline not rolled forward');
place(third,cells[2]);sim.advanceOperation(s,graph,new Set());assert.equal(s.phase,'ASSAULT');
assert.equal(s.assaultInitialStrength,20);
// If defenders are gone, old requirement 19 is no longer binding.
for(const e of defenders)e.died=true;
third.mapX=20;third.mapY=5;third.config.features.move=1;
s=assemblyState();sim.turn=3;sim.advanceOperation(s,graph,new Set());
assert.equal(s.requiredAtReady,10,'READY CHECK may decrease required strength');
assert.equal(s.phase,'ASSAULT','enough arrived strength; distant optional laggard released');
assert(!s.initialGroup.includes(third.id));
// Nearby optional laggard gets a bounded short wait, then no rolling extension.
third.mapX=10;third.mapY=5;third.config.features.move=4;
s=assemblyState();sim.turn=3;sim.advanceOperation(s,graph,new Set());
assert.equal(s.phase,'ASSEMBLING');assert(s.optionalWaitDeadline<=5);
sim.turn=s.optionalWaitDeadline;sim.advanceOperation(s,graph,new Set());assert.equal(s.phase,'ASSAULT');
// Initial dynamic deadline uses the most distant member but is bounded.
s=assemblyState();delete s.assemblyDeadline;delete s.assemblyHardDeadline;
sim.turn=1;third.mapX=26;third.mapY=5;third.config.features.move=1;
sim.initAssemblyDeadline(s,new Set());assert.equal(s.assemblyDeadline,16);assert.equal(s.assemblyHardDeadline,16);
// Unreachable or intercepted forces do not inflate potential; no reserve-wave loop.
for(const e of defenders)e.died=false;
s=assemblyState();s.assemblyExtensionUsed=true;s.reinforcementWaitUsed=true;sim.turn=16;
sim.advanceOperation(s,graph,new Set([third]));assert.equal(s.phase,'ABORTED');
assert.equal(s.pendingStrength,0);assert(s.pendingMembers.some(p=>p.unitId===third.id&&p.reason==='intercept'));
// One bounded WAIT beyond the assembly horizon may wait for an original
// laggard without asking for new troops, even below the small-deficit threshold.
third.mapX=10;third.mapY=5;third.config.features.move=4;
s=assemblyState();s.assemblyExtensionUsed=true;sim.turn=16;
sim.advanceOperation(s,graph,new Set());assert.equal(s.phase,'WAIT_REINFORCEMENTS');
assert.equal(s.reinforcementWaitUsed,true);assert.equal(s.reinforcementMembers.length,0);
assert(s.waitDeadline<=21);const hardWait=s.waitDeadline;
sim.turn=hardWait;sim.advanceOperation(s,graph,new Set());assert.equal(s.phase,'ABORTED');
// A locked attack excludes optional capture in its zone and its members cannot
// be assigned to another goal even if the old assignment map is incomplete.
const locked=new GraphStrategicPlanner(ai,planner.config);
locked.goals=new Map([[a.key,{...assemblyState(),phase:'ASSAULT'}]]);locked.activeKeys=[a.key];locked.assignments.clear();
locked.config.maxActiveGoals=3;
for(const trial of locked.allPortfolios([a,capture,hold],available,maps)){
    assert(trial.goals.some(g=>g.key===a.key));assert(!trial.goals.some(g=>g.key===capture.key));
    for(const u of [u1,u2,third])assert.equal(trial.assignments.get(u),a.key);
}
// Old save with two already locked overlapping operations: keep wizard
// assault, cancel capture explicitly rather than yielding an empty portfolio.
locked.goals=new Map([[a.key,{...assemblyState(),phase:'ASSAULT',initialGroup:[u1.id,u2.id],assaultInitialStrength:14}],
    [capture.key,{key:capture.key,type:capture.type,phase:'ASSAULT',zoneId:2,initialGroup:[third.id],
        requiredStrength:16,assaultInitialStrength:6,reinforcementMembers:[]}]]);
locked.activeKeys=[a.key,capture.key];locked.assignments=new Map([[u1,a.key],[u2,a.key],[third,capture.key]]);
locked.plan(false);
assert(locked.activeKeys.includes(a.key)&&!locked.activeKeys.includes(capture.key));
assert(locked.goalEvents.some(e=>e.key===capture.key&&e.reason.includes('overlap')));
// Save/load retains absolute deadline, one-time extension and optional wait.
s=assemblyState();s.assemblyExtensionUsed=true;s.optionalWaitDeadline=7;
sim.goals=new Map([[a.key,s]]);sim.activeKeys=[a.key];
const restored=new GraphStrategicPlanner(ai,planner.config);assert(restored.restoreState(JSON.parse(JSON.stringify(sim.exportState()))));
assert.equal(restored.goals.get(a.key).assemblyDeadline,9);assert.equal(restored.goals.get(a.key).assemblyExtensionUsed,true);
console.log('AI_GRAPH_ALLOCATION_ASSEMBLY_PASS',{score:trial.score,regression:'18/19 and lagging members',coverageChecks:450});

// S1.3: run an actual Graph planning pass with opt-in recording enabled.
Object.assign(context,{TextEncoder,document:{addEventListener(){}},buildGameSave:()=>({test:true})});
load('../scenarioevents.js');load('aitracerecorder.js');load('aistrategymonitor.js');
const trace=cls('AITraceRecorder');trace.attach({});trace.set('strategy',true);
ai.getStrategicPlanner=()=>locked;ai.getStrategicPlannerName=()=> 'graph';ai.isInvisibleUnit=()=>false;
cls('AIControl').prototype.planning.call(ai,false);
const history=trace.records.map(JSON.parse),portfolio=history.find(e=>e.type==='strategy_portfolios'),decision=history.find(e=>e.type==='strategy_decision');
assert(portfolio&&decision,'actual Graph plan records evaluated portfolio and committed decision');
assert(portfolio.data.alternatives.length>0&&Number.isFinite(portfolio.data.chosen.score));
assert.equal(decision.data.graph.state.turn,locked.turn);assert(!trace.stopReason);trace.detach();
console.log('AI_GRAPH_TRACE_PASS: actual graph decision, portfolios and state serialized');
