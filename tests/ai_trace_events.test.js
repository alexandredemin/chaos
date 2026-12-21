// Exercise the real world-effect hooks and save builder without Phaser rendering.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..'),players=[],units=[],entities=[];
let saveCalls=0,plannerGets=0,stepCalls=0,roll=0;
const gameSettings={selectedMap:'handmade',spellDistrib:'random',magicPoints:300,showEnemyMoves:false,fogOfWar:false,rules:'standard'};
const context=vm.createContext({console,TextEncoder,Blob,DeveloperTools:{enabled:true,canInspect:true,tournamentActive:false,tournamentBusy:false},players,units,entities,gameSettings,playerInd:0,
	PlayerControl:{computer:'computer',human:'human'},map:{width:2,height:2},groundLayer:{layer:{data:[[{index:2},{index:2}],[{index:2},{index:2}]]}},
	wallsLayer:{layer:{data:[[{index:1},null],[null,null]]}},objectLayer:{objects:[]},playerUsesFogOfWar:()=>false,
	localStorage:{setItem(key,value){assert.equal(key,'savedGame');saveCalls++;JSON.parse(value);}},
	BaseUnit:class {},getUnitAtMap:(x,y)=>units.find(u=>u.mapX===x&&u.mapY===y),Math:Object.assign(Object.create(Math),{random:()=>roll})});
function load(file){vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});}
for(const file of ['Html/scenarioevents.js','Html/aicontrol/aiconfig.js','Html/aicontrol/aiorder.js','Html/aicontrol/aithreat.js','Html/aicontrol/aitracerecorder.js','Html/unit.js','Html/abilities.js'])load(file);
const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),start=html.indexOf('    function buildGameSave('),end=html.indexOf('    function resize(',start);
assert(start>=0&&end>start);vm.runInContext(html.slice(start,end),context);
const get=s=>vm.runInContext(s,context),Trace=get('AITraceRecorder'),Unit=get('Unit'),Fire=get('FireAbility'),Conjure=get('ConjureAbility');
const p1={name:'one',control:'computer',units:[],aiControl:{getStrategicPlannerName:()=> 'graph',getStrategicPlanner(){plannerGets++;return {exportState:()=>({version:2})};},step(){stepCalls++;},onCastSpell(){}}};
const p2={name:'two',control:'computer',units:[],aiControl:{getStrategicPlannerName:()=> 'legacy'}};players.push(p1,p2);
function unit(p,id,x,y){const u={id,player:p,mapX:x,mapY:y,config:{name:'chort',features:{move:3},abilities:{fire:{config:{damage:3}}}},features:{health:4,move:3,attackPoints:1,attackCost:2,abilityPoints:2,mana:9},states:[],
	getCurrentFeatures:()=>({strength:3,defense:2}),serialize(){return {id:this.id,health:this.features.health};},die(){this.died=true;}};units.push(u);p.units.push(u);return u;}
const a=unit(p1,1,0,0),b=unit(p2,2,1,0);p1.wizard=a;p2.wizard=b;
// Pure trace snapshots include actual geometry for handmade maps and never instantiate planner/write save.
Trace.attach({});Trace.set('events',true);assert.equal(saveCalls,0);assert.equal(plannerGets,0);
const records=()=>Trace.records.map(JSON.parse);
let checkpoint=records().find(e=>e.type==='checkpoint');assert.equal(checkpoint.data.gameSave.savedMap.width,2);assert.equal(checkpoint.data.gameSave.players[0].graphS1,null);
assert.equal(get('buildGameSave()').savedMap,null);assert.equal(plannerGets,1);get('saveGame()');assert.equal(saveCalls,1);
// S1.7 has a separate save slot; trace still does not lazily instantiate a planner.
{
	const ai=p1.aiControl,oldName=ai.getStrategicPlannerName,oldGet=ai.getStrategicPlanner;
	ai.getStrategicPlannerName=()=> 'graph17';ai.strategicPlanner={exportState:()=>({version:3,goals:[{key:'wizard:1',taskForces:[{memberIds:[7],startTurn:12}]}]})};
	ai.getStrategicPlanner=()=>ai.strategicPlanner;
	const saved=get('buildGameSave()').players[0];assert.equal(saved.graphS1,null);assert.equal(saved.graphS17.version,3);assert.equal(saved.graphS17.goals[0].taskForces[0].startTurn,12);
	assert.equal(get('buildGameSave(true)').players[0].graphS17.version,3);
	ai.getStrategicPlannerName=()=> 'graph173b';ai.strategicPlanner={exportState:()=>({version:4,goals:[{key:'reinforce:3',reinforceDeadline:12}]})};
	const defensive=get('buildGameSave()').players[0];assert.equal(defensive.graphS17,null);assert.equal(defensive.graphS1,null);assert.equal(defensive.graphS173b.version,4);
	assert.equal(get('buildGameSave(true)').players[0].graphS173b.goals[0].reinforceDeadline,12);
	ai.getStrategicPlannerName=()=> 'graph174b';ai.strategicPlanner={exportState:()=>({version:5,config:{maxHoldGoals:null},goals:[{key:'zone:3'}]})};
	const unlimited=get('buildGameSave()').players[0];assert.equal(unlimited.graphS173b,null);assert.equal(unlimited.graphS17,null);assert.equal(unlimited.graphS174b.version,5);
	assert.equal(get('buildGameSave(true)').players[0].graphS174b.config.maxHoldGoals,null);
	ai.getStrategicPlannerName=oldName;ai.getStrategicPlanner=oldGet;delete ai.strategicPlanner;
}
// Real loadFromSave dispatch selects the matching versioned state after units are loaded.
{
	const js=fs.readFileSync(path.join(root,'Html','gamescene.js'),'utf8'),start=js.indexOf('    loadFromSave: function(savedGame)'),end=js.indexOf('    loadMapFromSave:',start);
	assert(start>=0&&end>start);const calls=[];
	const mock=vm.createContext({playerInd:0,players:[],entities:[],units:[],Player:class {constructor(name){this.name=name;}},PlayerControl:{computer:'computer'},
		getIndependentFactionIdFromName:()=>null,playerUsesFogOfWar:()=>false,initPlayerFogData(){},
		setupPlayerAI(p){p.aiControl={setStrategicPlanner(id,restoring){calls.push([p.name,id,restoring]);},getStrategicPlanner(){return {restoreState(data){calls.push([p.name,data.version]);}};}};},
		Unit:{deserialize(){}},Entity:{deserialize(){}}});
	const saved={playerInd:0,units:[],entities:[],players:[{name:'a',strategicPlanner:'graph173b',graphS173b:{version:4}},{name:'b',strategicPlanner:'graph174b',graphS174b:{version:5}},{name:'c',strategicPlanner:'graph17',graphS17:{version:3}}]};
	const scene=vm.runInContext('({'+js.slice(start,end)+'})',mock);scene.loadFromSave(saved);
	assert.deepEqual(calls,[['a','graph173b',true],['a',4],['b','graph174b',true],['b',5],['c','graph17',true],['c',3]]);
}
// Real melee and fire paths: damage/miss is recorded before subsequent callbacks.
Unit.prototype.atackTo.call(a,1,0,true);assert.equal(b.features.health,3);assert.equal(stepCalls,1);
let combat=records().filter(e=>e.type==='combat_result');assert.equal(combat[0].data.targetHealth,3);assert.equal(combat[0].data.damaged,true);
const fire=new Fire();fire.unit=a;fire.target=b;fire.next=()=>{};roll=.99;fire.atack();assert.equal(b.features.health,3);
combat=records().filter(e=>e.type==='combat_result');assert.equal(combat[1].data.method,'fire');assert.equal(combat[1].data.damaged,false);
roll=0;fire.atack();assert.equal(b.features.health,2);assert.equal(records().filter(e=>e.type==='combat_result').at(-1).data.targetHealth,2);
// Spell callback reflects actual result and paid resources, not just planned summon.
const conjure=new Conjure();conjure.unit=a;conjure.spell={id:'chort',cost:4};conjure.next=()=>{};a.abilities={conjure:{config:{spells:{chort:2}}}};
conjure.onSpellCallback(true);assert.equal(a.features.mana,5);assert.equal(records().find(e=>e.type==='spell_result').data.mana,5);
Unit.prototype.addState.call(a,{name:'test'});assert(records().some(e=>e.type==='state_added'));
Trace.finish(p1);assert(!Trace.active());assert.equal(Trace.stopReason,'game finished');assert(records().some(e=>e.type==='game_finished'&&e.data.winner.name==='one'));
const n=Trace.records.length;Unit.prototype.atackTo.call(a,1,0,true);assert.equal(Trace.records.length,n);assert.equal(b.features.health,1);
console.log('AI_TRACE_EVENTS_PASS: actual save builder, melee, fire, spell outcome, state and disabled hooks');

async function checkTraceBlob()
{
	Trace.detach();Trace.attach({});Trace.reset();Trace.limitBytes=1024*1024;Trace.set('events',true);
	Trace.limitBytes=Trace.bytes+1;Trace.append('too large',()=>({value:'overflow'}));assert(!Trace.active());
	assert.equal(Trace.metadata().truncated,true);assert.equal(Trace.metadata().channels[0],'events');
	const body=JSON.parse(await Trace.buildBlob({number:9}).text());
	assert.equal(body.format,'chaos-ai-trace-v1');assert.equal(body.stopReason,'size limit reached');
	assert.equal(body.tournament.number,9);assert.equal(body.recordCount,body.records.length);
	assert(body.records.some(r=>r.type==='checkpoint'));assert.equal(body.channels[0],'events');
	Trace.detach();Trace.attach({});assert.equal(Trace.metadata().truncated,true);
	console.log('AI_TRACE_BLOB_PASS: real JSON blob, recorded channels, limit reason preserved across attach');
}
checkTraceBlob().catch(error=>{console.error(error);process.exitCode=1;});
