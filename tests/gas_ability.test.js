// Regression for lethal GAS with the real Unit/Player/Ability lifecycle; graphics are stubbed.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');

function runCase(showEnemyMoves,targets)
{
	const units=[],events=[],rolls=[],destroyed=[];
	let completions=0,animations=0,resetCount=0;
	const context=vm.createContext({
		units,players:[],selectedUnit:null,PlayerControl:{human:'human',computer:'computer'},
		BaseUnit:class{},Entity:{getEntityAtMap(){return null;}},
		gameSettings:{showEnemyMoves},pointerBlocked:false,hideArrows(){},
		cam:{startFollow(){},stopFollow(){}},setInteractionScenario(){},userInteractionScenario:{movement:0},
		ScenarioEvents:{emit(type,data){if(type==='unit_died')events.push(['death',data.unit.id]);if(type==='combat_resolved')events.push(['combat',data.method,data.target.id,data.damaged,data.killed]);}},
		AITraceRecorder:{enabled:()=>true,combat(a,t,method,damaged,killed){events.push([method,t.id,damaged,killed]);},
			record(channel,type){events.push([type]);}},
		gasAnimation:{playAt(unit,cb){cb.onCallback();}},
		LossesAnimationManager:class{
			playAt(x,y,target,cb,method,config)
			{
				animations++;if(config.killed)target.die();cb.onCallback();
			}
		},
		roll(){assert(rolls.length,'unexpected damage roll');return rolls.shift();}
	});
	const run=s=>vm.runInContext(s,context);
	for(const f of ['Html/player.js','Html/unit.js','Html/abilities.js','Html/aicontrol/aiconfig.js','Html/aicontrol/aithreat.js','Html/aicontrol/aiturnplanner.js'])run(read(f));
	const html=read('index.html');
	run(html.slice(html.indexOf('    function selectUnits('),html.indexOf('    function checkLineOfSight(')));
	run('Math.random=roll');
	const Player=run('Player'),Unit=run('Unit'),gas=new (run('GasAbility'))();
	context.abilities={gas:{ability:gas}};
	const own=new Player('player 3'),enemy=new Player('player 1');
	own.control='computer';enemy.control='human';
	own.aiControl={isUnitKnown:()=>true,resetMoveHistory(){resetCount++;},step(unit){
		assert.equal(unit.processedAbility,null);assert.equal(gas.unit,null);assert.equal(gas.targets,null);
		completions++;
	}};
	context.players=[own,enemy];
	function make(id,p,x,y,hp,opts={})
	{
		const unit=Object.create(Unit.prototype);
		const feats={health:hp,defense:opts.defense??1,strength:1,abilityPoints:1,gasImmunity:!!opts.immune};
		Object.assign(unit,{id,mapX:x,mapY:y,x,y,config:{name:opts.name||'imp',features:{...feats},abilities:opts.name==='muddy'?{gas:{type:'gas',config:{range:2,damage:3}}}:{}},
			features:{...feats},states:[],player:null,died:false,filtered:false,scene:{},processedAbility:null,
			destroy(){destroyed.push(id);}});
		p.addUnit(unit);units.push(unit);return unit;
	}
	const muddy=make(15,own,15,2,2,{name:'muddy',immune:true,defense:5});
	context.selectedUnit=muddy;
	const victims=targets.map(t=>({...t,unit:make(t.id,t.friend?own:enemy,t.x,t.y,t.hp,t)}));
	// GAS pops eligible targets in reverse selection order.
	for(const t of victims.slice().reverse())if(!t.immune&&Math.hypot(t.x-15,t.y-2)<=2)rolls.push(t.roll);
	assert.equal(muddy.startAbility('gas'),true);
	assert.equal(muddy.features.abilityPoints,0,'one AP spent');
	assert.equal(completions,1,'AI continuation called once');
	assert.equal(resetCount,1,'useful gas retains existing move-history behavior');
	assert.equal(rolls.length,0);
	for(const t of victims)
	{
		const damaged=!t.immune&&Math.hypot(t.x-15,t.y-2)<=2&&t.roll<=3/(3+(t.defense??1));
		const killed=damaged&&t.hp===1;
		assert.equal(t.unit.features.health,t.hp-(damaged?1:0));
		assert.equal(t.unit.died,killed);
		assert.equal(units.includes(t.unit),!killed,'global roster');
		assert.equal(t.unit.player.units.includes(t.unit),!killed,'player roster');
		assert.equal(destroyed.filter(id=>id===t.id).length,killed?1:0);
		assert.equal(events.filter(e=>e[0]==='death'&&e[1]===t.id).length,killed?1:0);
	}
	const attempts=events.filter(e=>e[0]==='gas');
	assert.deepEqual(events.filter(e=>e[0]==='combat').map(e=>e.slice(1)),attempts,'generic combat facts match committed attack attempts');
	assert.equal(animations,showEnemyMoves?attempts.length:0);
	assert.equal(events.filter(e=>e[0]==='ability_started').length,1);
	assert.equal(events.filter(e=>e[0]==='ability_ended').length,1);
	return {attempts,dead:destroyed,completions};
}

// Snapshot-derived minimal case: Muddy#15 at (15,2) kills enemy Imp#13 at (13,2).
const single=[{id:13,x:13,y:2,hp:1,roll:0}];
assert.deepEqual(runCase(false,single),{attempts:[['gas',13,true,true]],dead:[13],completions:1});

// Multiple targets: kill two enemies (including one in the middle), hit a survivor,
// miss another, preserve immunity/out-of-range, apply ordinary collateral to an ally.
const multi=[
	{id:1,x:14,y:2,hp:1,roll:0},
	{id:2,x:15,y:3,hp:2,roll:0},
	{id:3,x:16,y:2,hp:1,roll:.99},
	{id:4,x:15,y:1,hp:1,roll:0},
	{id:5,x:15,y:4,hp:1,immune:true},
	{id:6,x:18,y:2,hp:1},
	{id:7,x:14,y:3,hp:2,roll:0,friend:true}
];
const fast=runCase(false,multi),animated=runCase(true,multi);
assert.deepEqual(fast,animated,'identical damage/deaths/completion with same rolls');
assert.deepEqual(fast.dead,[4,1]);
assert.equal(fast.attempts.length,5);
console.log('GAS_ABILITY_PASS: snapshot lethal fast branch, multi-target death/miss/collateral/immunity, real roster cleanup, exactly one continuation, animated stub parity');
