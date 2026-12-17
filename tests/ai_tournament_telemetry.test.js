// Production event bus, combat value, telemetry and canvas renderer; no Phaser simulation.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
let now=0,drawCalls=0;
const g={clearRect(){drawCalls++;},beginPath(){},moveTo(x,y){assert(Number.isFinite(x)&&Number.isFinite(y));},
	lineTo(x,y){assert(Number.isFinite(x)&&Number.isFinite(y));},stroke(){},fillText(){},arc(x,y){assert(Number.isFinite(x)&&Number.isFinite(y));},fill(){}};
class Element
{
	constructor(){this.style={};this.children=[];this.value='';}
	appendChild(el){this.children.push(el);}
	set textContent(s){this.text=s;this.children=[];}
	get textContent(){return this.text;}
	getContext(){return g;}
}
const context=vm.createContext({console,performance:{now:()=>now},document:{createElement:()=>new Element()},
	AITournamentRunner:{name:id=>id},spellConfigs:{rat:{type:'summon',cost:3}}});
const run=s=>vm.runInContext(s,context);
for(const f of ['Html/scenarioevents.js','Html/aicontrol/aithreat.js','Html/aitournamenttelemetry.js'])run(read(f));
const T=run('AITournamentTelemetry'),V=run('AITournamentTelemetryView'),S=run('ScenarioEvents');
const makePlayer=(name,isIndependent=false)=>({name,isIndependent,units:[]});
const a=makePlayer('a'),b=makePlayer('b'),neutral=makePlayer('neutral',true);
function add(p,name,baseHP=2)
{
	const u={player:p,config:{name,features:{health:baseHP,strength:2,defense:2}},features:{health:baseHP},died:false};
	p.units.push(u);if(name==='wizard')p.wizard=u;return u;
}
const aWizard=add(a,'wizard',5),bWizard=add(b,'wizard',5),old=add(a,'rat'),wild=add(neutral,'rat');
const telemetry=new T(1,[{name:'a',planner:'same'},{name:'b',planner:'same'}],[a,b,neutral]);
assert.equal(telemetry.points.length,1);assert.equal(telemetry.points[0].players[0].aliveStrength,3);
assert.equal(telemetry.points[0].players[0].wizardHP,5);assert.equal(telemetry.points[0].players.length,2);
assert.equal(T.strength({config:{name:'other',features:{strength:4,defense:2,health:3}},features:{health:0}}),9);
S.beginRound();
const late=add(b,'rat');
S.emit('unit_summoned',{unit:late,player:b});S.emit('unit_summoned',{unit:wild,player:neutral});
old.features.health=1;
S.emit('combat_resolved',{unit:old,target:late,damaged:false}); // misses count as combat
assert.equal(telemetry.lastAttackRound,1);
S.emit('combat_resolved',{unit:late,target:late,damaged:true}); // no hostile combat
old.died=true;old.features.health=0;
S.emit('unit_died',{unit:old,player:a});S.emit('unit_died',{unit:old,player:a});
S.emit('unit_died',{unit:wild,player:neutral});
S.endRound(); // world phase follows
assert.equal(telemetry.points.length,1);
now=100;telemetry.sample([a,b,neutral],1);telemetry.sample([a,b,neutral],1);
assert.equal(telemetry.points.length,2);
const [pa,pb]=telemetry.points[1].players;
assert.equal(pa.lostCount,1);assert.equal(pa.lostStrength,3);assert.equal(pa.aliveCount,0);
assert.equal(pb.summonedCount,1);assert.equal(pb.summonedStrength,3);assert.equal(pb.aliveCount,1);
assert.equal(telemetry.lastSampleAt,100);
S.beginRound();S.emit('combat_resolved',{unit:wild,target:bWizard,damaged:true});
aWizard.died=true;aWizard.features.health=0;S.emit('unit_died',{unit:aWizard,player:a});a.wizard=null;
const result=telemetry.finish([a,b,neutral],2,false);
assert.equal(result.completedRound,1);assert.equal(result.finalRound,2);assert.equal(result.partialRound,true);
assert.equal(result.players[0].lostCount,1);assert.equal(result.players[0].wizardHP,0);
assert.equal(result.lastAttackRound,2);assert.equal(result.lastLossRound,2);
assert.equal(result.players[0].initialCount,1);assert.equal(result.players[0].initialStrength,3);
assert.equal(S.listeners.size,0);
S.beginRound();S.emit('unit_died',{unit:late,player:b});
assert.equal(telemetry.counters.get('b').lostCount,0);
assert.equal(telemetry.history().game,1);assert.equal(telemetry.history().points.length,3);

// Two independent canvas metric selectors, redraw no faster than 250ms on normal updates.
const view=new V(new Element());
view.render(telemetry,false);assert.equal(drawCalls,2);
view.render(telemetry,false);assert.equal(drawCalls,2);
now+=249;view.render(telemetry,false);assert.equal(drawCalls,2);
now++;view.render(telemetry,false);assert.equal(drawCalls,2,'unchanged samples do not redraw');
view.army.select.value='Count';view.army.select.onchange();assert.equal(drawCalls,3);
view.losses.select.value='Count';view.losses.select.onchange();assert.equal(drawCalls,4);
assert.match(view.status.textContent,/Final partial round 2/);
assert.match(view.legend.children[0].textContent,/HP 0 \| Alive 0 \(0\) \| Lost 1 \(3\)/);
console.log('TOURNAMENT_TELEMETRY_PASS: nominal strength, summons, misses, neutral isolation, loss deduplication, full/partial round, cleanup, canvas and throttle');
