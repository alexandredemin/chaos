// Production tournament, turn hooks, map generation and save/load, with stub Phaser graphics.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const plain=v=>JSON.parse(JSON.stringify(v));
let now=1000,nextTimer=0,randomState=177;
const timers=new Map(),storage=new Map([['savedGame','ordinary-save']]),listeners=new Map(),calls=[];
class TestDate extends Date {static now(){return now;}}
class Sprite
{
	constructor(scene,x,y,key){Object.assign(this,{scene,x,y,width:16,height:16,scale:1,originX:.5,originY:.5,active:true,visible:true,texture:{key}});}
	get displayHeight(){return this.height*this.scale;}
	setScale(s){this.scale=s;return this;}setDisplayOrigin(){return this;}setOrigin(x,y){this.originX=x;this.originY=y;return this;}
	setPosition(x,y){this.x=x;this.y=y;return this;}setDepth(){return this;}setFrame(){return this;}setAlpha(){return this;}
	setTexture(key){this.texture={key};return this;}destroy(){this.active=false;}
}
class Element
{
	constructor(){this.style={};this.children=[];this.textContent='';}
	appendChild(el){this.children.push(el);}remove(){this.removed=true;}addEventListener(){}blur(){}
}
class TileLayer
{
	constructor(w,h,scene){this.layer={data:Array.from({length:h},()=>Array.from({length:w},()=>({index:-1,properties:{}})))};this.scene=scene;this.x=this.y=0;}
	setDepth(){return this;}
	putTileAt(index,x,y){const t={index,properties:{}};this.layer.data[y][x]=t;return t;}
	getTileAt(x,y){const t=this.layer.data[y]?.[x];return t&&t.index!==-1?t:null;}
	removeTileAt(x,y){if(this.layer.data[y])this.layer.data[y][x]=null;}
}
class TileMap
{
	constructor({width,height},scene){this.width=width;this.height=height;this.widthInPixels=width*16;this.heightInPixels=height*16;this.scene=scene;}
	addTilesetImage(){return {};}
	createBlankLayer(){return new TileLayer(this.width,this.height,this.scene);}
	worldToTileXY(x,y){return {x:Math.floor(x/16),y:Math.floor(y/16)};}
	tileToWorldXY(x,y){return {x:x*16,y:y*16};}
}
const context=vm.createContext({
	console:{log(){},info(){},warn(){},error(...a){calls.push(['error',...a]);}},
	Blob,crypto:{randomUUID:()=> 'fixture-'+nextTimer},Date:TestDate,performance:{now:()=>now},setInterval:()=>1,clearInterval(){},
	setTimeout(fn){const id=++nextTimer;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),
	document:{hidden:false,body:new Element(),createElement:()=>new Element(),createTextNode:t=>t,addEventListener(){},removeEventListener(){}},
	window:{addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:(k,f)=>{if(listeners.get(k)===f)listeners.delete(k);}},
	localStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)},
	Phaser:{Class:function(o){return o;},GameObjects:{Sprite},Scenes:{START:2,SHUTDOWN:8}},
	PlayerControl:{human:'human',computer:'computer'},SpellDistribution:{random:'random',unlimited:'unlimited'},
	userInteractionScenario:{movement:'movement'},setInteractionScenario(){},hideArrows(){},pointerBlocked:false,pointerPressed:false,
	gameSettings:{selectedMap:'random',spellDistrib:'random',magicPoints:50,showEnemyMoves:true,fogOfWar:false,rules:'standard',randomMapConfig:{width:40,height:30}},
	playersSettings:[{name:'player 1',control:'computer',strategicPlanner:'graph174b'},{name:'player 2',control:null},{name:'player 3',control:'computer',strategicPlanner:'legacy'}],
	players:[],entities:[],units:[],playerInd:0,arrows:[],wallOverlays:[],uiElements:[],selectedUnit:null,
	PlaceSelector:{scene:null,places:[],icons:[]},AITest:{clearGuardOverlay(){this.guardOverlayObjects=[];}},AITopologyRuntime:{invalidate(){this.snapshot=null;}},
	AIMessageBus:{nextId:1},AITraceRecorder:{records:[],limitBytes:33554432,reset(){this.records=[];this.flags=false;this.channels=[];},set(kind){this.flags=true;this.channels.push(kind);this.records.push('trace');},active(){return !!this.flags;},enabled:()=>false,stop(){this.flags=false;},finish(){this.flags=false;},
		metadata(){return {channels:this.channels,recordCount:this.records.length,limitBytes:this.limitBytes,truncated:false};},buildBlob(tournament){return new Blob([JSON.stringify({tournament,records:this.records})]);}},
	AIStrategicPlannerRegistry:{has:id=>['graph174b','legacy','graph173b'].includes(id)},
	AIControl:class{constructor(p){this.player=p;this.id='legacy';}getStrategicPlannerName(){return this.id;}setStrategicPlanner(id){this.id=id;}getStrategicPlanner(){return {exportState:()=>({version:5}),restoreState(){}};}},
	IndependentAIControl:class{getStrategicPlannerName(){return 'legacy';}},
	randomInt:(a,b)=>{randomState=(Math.imul(randomState,1664525)+1013904223)>>>0;return a+randomState%(b-a+1);},ScrollMsg:class{show(){calls.push('victory popup');}}
});
const run=s=>vm.runInContext(s,context);
const html=read('index.html');
run(html.slice(html.indexOf('    function clone('),html.indexOf('    function shouldShowActionAnimation(')));
run(html.slice(html.indexOf('    function buildGameSave('),html.indexOf('    function resize()')));
run(html.slice(html.indexOf('    function startTurn()'),html.indexOf('    function resetInteractionScenario()')));
for(const f of ['configs','autotilerules','scenarioevents','mapvisualsystem','entityfeatures','baseunit','unit','player','entity','item','flowwatchdog','gameruncontroller','devgamecontrol','developertools','gamescene','aicontrol/aithreat','aitournamenttelemetry','aitournamentarchive','aitournamentsummary','aitournamentrunner',
	'mapgeneration/mapgenerationconfig','maptemplates/skirmish_arena','mapgeneration/zonegraph','mapgeneration/dungeongenerator','mapgeneration/mapautotiler','mapgeneration/mapcontentgenerator','mapgenerator'])run(read('Html/'+f+'.js'));
const R=run('AITournamentRunner'),W=run('GameFlowWatchdog'),C=run('GameRunController'),S=run('ScenarioEvents'),G=run('GameScene'),D=run('DeveloperTools');
const initialPlayers=plain(context.playersSettings),initialSettings=plain(context.gameSettings);
const scene={sys:{settings:{status:8}},events:{once(_,fn){this.shutdown=fn;}},add:{existing(){},image(x,y,key){return new Sprite(scene,x,y,key);},sprite(x,y,key){return new Sprite(scene,x,y,key);}},
	children:{bringToTop(){}},physics:{add:{existing(){}},world:{setBounds(){}}},anims:{create(){},generateFrameNumbers(){return[];}},textures:{exists:()=>true},
	make:{tilemap:cfg=>new TileMap(cfg,scene)}};
Object.assign(scene,G);
const ui={sys:{settings:{status:8}}};
let data=null;
context.game={scene:{getScene:k=>k==='GameScene'?scene:ui,stop(k){calls.push('stop '+k);if(k==='GameScene'){scene.events.shutdown?.();scene.sys.settings.status=8;}else ui.sys.settings.status=8;},
	start(k,d){calls.push('start '+k);data=d;}}};
function launch(input,seed,beforeReady=null)
{
	run('resetMatchState()');
	scene.sys.settings.status=ui.sys.settings.status=5;
	if(context.gameSettings.selectedMap==='random')
	{
		if(input.savedState)scene.loadMapFromSave(input.savedState.savedMap);
		else scene.generateMap({width:40,height:30,seed});
	}
	else
	{
		// Static Tiled data reload, with the original tile IDs and collision properties.
		const tiled=JSON.parse(read('maps/'+context.gameSettings.selectedMap+'.json'));
		const layer=name=>tiled.layers.find(l=>l.name===name);
		const rows=name=>{
			const bytes=Buffer.from(layer(name).data,'base64');
			return Array.from({length:tiled.height},(_,y)=>Array.from({length:tiled.width},(_,x)=>bytes.readUInt32LE((y*tiled.width+x)*4)||null));
		};
		scene.initMap({width:tiled.width,height:tiled.height,ground:rows('Ground'),walls:rows('Walls'),objects:layer('Objects').objects});
		const props=new Map(tiled.tilesets[0].tiles.map(t=>[t.id+tiled.tilesets[0].firstgid,t.properties]));
		for(let y=0;y<tiled.height;y++)for(let x=0;x<tiled.width;x++)
		{
			const t=context.wallsLayer.getTileAt(x,y);
			if(t)t.properties=Object.fromEntries((props.get(t.index)||[]).map(p=>[p.name,p.value]));
		}
	}
	if(input.savedState)scene.loadFromSave(input.savedState);
	else scene.initNewGame();
	C.attach(scene);
	beforeReady?.();
	return R.sceneReady(input);
}
function tickTransition()
{
	const callback=timers.get(R.transition);assert(callback);timers.delete(R.transition);now+=1;callback();
}
// Real Player/Unit lifecycle: killing a wizard clears the wizard reference but not the army.
const Unit=run('Unit'),ratConfig=run("unitConfigs['rat']");
function addFighter(player)
{
	const unit=new Unit(ratConfig,scene,0,0);
	unit.setPositionFromMap(player.wizard.mapX,player.wizard.mapY);
	player.addUnit(unit);context.units.push(unit);
	return unit;
}
function killWizard(player)
{
	player.wizard.features.health=0;
	player.wizard.die();
	assert.equal(player.wizard,null);
}
const opts={games:4,maxRounds:2,paired:true,fast:true,trace:false,telemetry:true,telemetryHistory:true};
assert(R.validate({...opts,games:3},initialPlayers));assert(R.validate({...opts,maxRounds:0},initialPlayers));
assert(R.validate(opts,[{...initialPlayers[0],control:'human'},initialPlayers[2]]));
assert.equal(R.validate(opts,initialPlayers),null);
// Setup is developer-only and Return goes back to the planner/settings page.
const navigation=[];
const menuScene={developerMode:false,playersMenu:{getPlayerSettings:()=>initialPlayers},
	hideAllMenu(){navigation.push('hide');},showPlayerSettings(){navigation.push('settings');},events:{once(){}}};
R.openSetup(menuScene);assert.equal(R.setupPanel,null);
D.setEnabled(true);R.openSetup(menuScene);assert(R.setupPanel);
R.setupPanel.children.find(el=>el.textContent==='Return').onclick();
assert.equal(R.setupPanel,null);assert.deepEqual(navigation,['hide','settings']);
// Checkbox is an opt-in setup field and is passed as a tournament option.
let setupOptions=null;menuScene.startGame=options=>setupOptions=options;
R.openSetup(menuScene);
const deckCheckbox=R.setupPanel.children.find(el=>el.children.includes('Identical starting spells (all AI players)')).children.at(-1);
assert.equal(deckCheckbox.checked,false);deckCheckbox.checked=true;
R.setupPanel.children.find(el=>el.textContent==='Start tournament').onclick();
assert.equal(R.setupPanel,null);assert.equal(setupOptions.sameStartingSpells,true);
data=R.start(opts);
assert.equal(context.gameSettings.showEnemyMoves,false);assert.equal(context.gameSettings.rules,'standard');
assert.equal(W.activePhase.name,'tournament_startup');assert.equal(R.accepts(data),true);
assert(launch(data,12345));assert.equal(S.roundIndex,0);
assert.equal(R.current.telemetry.points.length,1);assert.equal(R.current.telemetry.points[0].round,0);
assert(R.current.telemetry.points[0].players.every(p=>p.aliveCount===0&&p.wizardHP>0));
const first=plain(R.initial.save);assert(first.entities.length>0&&first.savedMap.metadata.seed===12345);
assert(first.units.some(u=>u.configName==='wizard'));assert.equal(R.initial.save.playerInd,0);
assert.deepEqual(plain(R.current.players.map(p=>p.planner)),['graph174b','legacy']);
assert(R.current.players.every(p=>p.spells&&p.start));
assert.notDeepEqual(plain(R.current.players[0].spells),plain(R.current.players[1].spells),'ordinary random decks, no equalizer');
assert.equal(R.options.sameStartingSpells,false);
assert(!C.canToggle(),'no manual intervention in tournament');
run('saveGame()');assert.equal(storage.get('savedGame'),'ordinary-save');
context.players[0].startTurn=()=>calls.push('player turn');
context.players[1].startTurn=()=>calls.push('player turn');
context.cam={stopFollow(){}};
run('startTurn()');assert.equal(S.roundIndex,1);assert(calls.includes('player turn'));
// Actual round boundary occurs after the entity/world phase. A death within that phase
// must be counted in the same round even when trace is off.
const fighter1=addFighter(context.players[0]),fighter2=addFighter(context.players[1]);
S.emit('unit_summoned',{unit:fighter1,player:context.players[0]});
S.emit('combat_resolved',{unit:fighter1,target:fighter2,method:'attack',damaged:false,killed:false});
const telemetry1=R.current.telemetry;
const cost=run("AICombatValue.unitValue({config:unitConfigs.rat,features:unitConfigs.rat.features})");
assert.equal(telemetry1.lastAttackRound,1);
context.entities=[{moved:false,setVisability(){},makeMove(){fighter2.features.health=0;fighter2.die();this.moved=true;run('moveEntites()');}}];
C.phase='turn';context.playerInd=context.players.length-1;
run('endTurn()');
assert.equal(S.roundIndex,2);assert.equal(telemetry1.points.length,2);
assert.equal(telemetry1.points[1].players[1].lostCount,1);
assert.equal(telemetry1.points[1].players[1].lostStrength,cost);
assert.equal(telemetry1.points[1].players[0].aliveStrength,cost);
assert.equal(telemetry1.points[1].players[0].summonedCount,1);
assert.equal(telemetry1.points[1].lastLossRound,1);
C.phase='boundary';context.playerInd=0;S.roundIndex=2;
run('startTurn()');assert.equal(R.rows[0].status,'draw');assert.equal(R.rows[0].rounds,2);assert.equal(S.roundIndex,2,'no extra round');
const prev=data;assert.equal(R.complete('completed','duplicate'),false);
tickTransition();assert(!R.accepts(prev));
assert.deepEqual(plain(data.savedState.players.filter(p=>!p.isIndependent).map(p=>p.strategicPlanner)),['legacy','graph174b']);
assert.equal(R.firstDifference(R.canonical(first),R.canonical(data.savedState)),null);
assert(launch(data,999),'actual generated-map load/deserialize reproduces initial snapshot');
assert.equal(R.current.verifiedInitial,true);assert.equal(R.rows[0].verifiedInitial,true);
assert.equal(S.roundIndex,0);assert.equal(W.waits.size,0);
assert.notEqual(R.current.telemetry,telemetry1);assert.equal(telemetry1.unsubscribe.length,0);assert.equal(R.current.telemetry.points.length,1);
const expectedWinner=context.players[1],loser=context.players[0],remainingFighter=addFighter(loser);
killWizard(loser);
assert(loser.units.includes(remainingFighter),'enemy army survives wizard death');
S.roundIndex=2;context.playerInd=0;run('startTurn()');
assert.equal(R.rows[1].status,'completed');assert.equal(R.rows[1].winnerPlanner,'graph174b','wizard win precedes round limit');
assert.equal(R.rows[1].winner,expectedWinner.name);assert.equal(R.rows[1].reason,'last surviving wizard');
assert.equal(R.rows[1].victoryCondition,'last_surviving_wizard');
assert.equal(R.rows[1].telemetry.players[0].wizardHP,0);
assert.equal(R.rows[1].telemetry.players[0].lostCount,0,'wizard excluded from creature losses');
assert.equal(R.rows[1].telemetry.players[0].aliveCount,1);
tickTransition();assert.equal(data.savedState,undefined);assert(launch(data,67890));assert.equal(R.current.seed,67890);
R.stop();assert.equal(R.rows[2].status,'stopped');assert.equal(R.rows[2].winner,null);tickTransition();
assert(!R.active);assert.equal(R.summary().pairedCompleted,1);assert.equal(R.summary().valid,2);assert.equal(R.summary().stopped,1);
assert.equal(R.summary().planners.graph174b.wins,1);assert.equal(R.summary().planners.legacy.losses,1);
assert.equal(storage.get('savedGame'),'ordinary-save');assert.deepEqual(plain(context.gameSettings),initialSettings);
assert.deepEqual(plain(context.playersSettings),initialPlayers);assert.equal(context.players.length,0);assert(!listeners.has('error'));
assert.equal(R.csv().split('\r\n').length,4);assert(R.csv().includes('telemetry'));assert.equal(R.report().latestTelemetry.game,3);assert.equal(R.report().format,'chaos-ai-tournament-v1');
assert.equal(R.report().victoryCondition,'last_surviving_wizard');assert(R.csv().includes('victoryCondition'));assert(R.csv().includes('last_surviving_wizard'));

// A watchdog stall is an error, never a draw; cancel guards, halt the series, preserve save.
data=R.start({...opts,paired:false,games:2});
assert(launch(data,555));W.beginPhase('ai_turn');now+=9000;W.check();
assert.equal(R.rows[0].status,'error');assert.equal(R.rows[0].diagnostic.reason,'phase_no_progress');
tickTransition();assert(!R.active);assert.equal(R.summary().draw,0);assert.equal(R.summary().valid,0);
assert.equal(storage.get('savedGame'),'ordinary-save');

// Guard timeout must not be reclassified as a win by its recovery callback.
data=R.start({...opts,paired:false,games:1});assert(launch(data,456));
let recovered=false;run('globalThis.guard=AsyncGuard.wrap("test",()=>{globalThis.didRecover=true;},{timeoutMs:100})');
const pending=[...timers.values()][0];now+=101;pending();
assert.equal(R.rows[0].status,'error');assert.equal(R.rows[0].reason,'async timeout: test');assert(!context.didRecover);
tickTransition();assert(!R.active);

// Detect an actually changed reconstructed pair before a single turn is played.
data=R.start({...opts,games:2});assert(launch(data,4321));R.complete('draw','fixture');tickTransition();
data.savedState.units[0].features.health--;
assert(!launch(data,1));assert.equal(R.rows[1].status,'error');assert.match(R.rows[1].reason,/initial state mismatch/);
assert.equal(S.roundIndex,0);tickTransition();assert(!R.active);

// Static map reuses the Tiled source, rather than converting it to generated-map collision rules.
context.gameSettings.selectedMap='arena';
data=R.start({...opts,games:2});assert(launch(data,0));R.complete('draw','fixture');tickTransition();
assert.equal(data.savedState.savedMap,null);assert(launch(data,1));
assert.equal(R.current.verifiedInitial,true);
const neutral={name:'neutral',isIndependent:true,units:[{}],wizard:{died:false}};
context.players.forEach(p=>{if(!p.isIndependent){addFighter(p);killWizard(p);}});context.players.push(neutral);
run('startTurn()');assert.equal(R.rows[1].status,'draw');assert.equal(R.rows[1].winner,null);
assert.equal(R.rows[1].reason,'no surviving wizards');assert.equal(R.rows[1].winnerPlanner,null);
tickTransition();assert.equal(R.summary().independentWins,0);assert.equal(R.summary().draw,2);

// A third competitor must not be eliminated from the match merely because the first wizard dies.
context.playersSettings=initialPlayers.map(p=>p.control===null?{...p,control:'computer',strategicPlanner:'graph173b'}:p);
data=R.start({...opts,paired:false,games:1});assert(launch(data,0));
const [a,b,c]=context.players.filter(p=>!p.isIndependent);
addFighter(b);killWizard(b);
a.startTurn=()=>calls.push('three player turn');context.cam={stopFollow(){}};
run('startTurn()');assert.equal(R.rows.length,0);assert(calls.includes('three player turn'));
addFighter(c);killWizard(c);context.players.push(neutral);
C.phase='boundary';context.playerInd=1;run('startTurn()');
assert.equal(R.rows[0].winner,a.name);assert.equal(R.rows[0].status,'completed');
assert.equal(R.rows[0].reason,'last surviving wizard');assert.equal(R.rows[0].telemetry.partialRound,true);assert.equal(R.rows[0].telemetry.finalRound,1);assert.equal(R.rows[0].telemetry.completedRound,0);tickTransition();

context.playersSettings=plain(initialPlayers);
context.gameSettings.selectedMap='random';
data=R.start({...opts,paired:false,games:1});assert(launch(data,999));
for(const p of context.players)if(!p.isIndependent)killWizard(p);
run('startTurn()');assert.equal(R.rows[0].status,'draw');assert.equal(R.rows[0].reason,'no surviving wizards');tickTransition();

// Telemetry can be disabled completely for performance comparisons.
data=R.start({...opts,paired:false,games:1,telemetry:false});assert(launch(data,111));
assert.equal(R.current.telemetry,undefined);assert.equal(R.latestTelemetry,null);
assert(!S.listeners.has('unit_died'));assert(!S.listeners.has('combat_resolved'));assert(!S.listeners.has('unit_summoned'));
R.stop();tickTransition();assert.equal(R.rows[0].telemetry,null);assert(!('latestTelemetry' in R.report()));

// Equal decks use a genuine generated spell inventory, before first turn, and
// leave RNG, global config and the independent spell counters untouched.
const liveDecks=()=>context.players.filter(p=>!p.isIndependent).map(p=>p.wizard.abilities.conjure.config.spells);
const wizardDecks=save=>plain(save.units.filter(u=>u.configName==='wizard').map(u=>u.abilities.conjure.config.spells));
const originalConfig=plain(run("unitConfigs.wizard.abilities.conjure.config.spells"));
const equalOpts={...opts,games:4,sameStartingSpells:true};
let preDeck,preRng,initialCounts;
data=R.start(equalOpts);
assert(launch(data,12345,()=>{
	preDeck=plain(liveDecks()[0]);preRng=randomState;
	assert.notDeepEqual(preDeck,plain(liveDecks()[1]));
}));
assert.equal(S.roundIndex,0);assert.equal(randomState,preRng,'equalization uses no RNG draws');
assert.deepEqual(plain(liveDecks()),[preDeck,preDeck]);
assert.notEqual(liveDecks()[0],liveDecks()[1]);
assert.deepEqual(wizardDecks(R.initial.save),[preDeck,preDeck]);
assert.deepEqual(plain(R.current.players.map(p=>p.spells)),[preDeck,preDeck]);
initialCounts=plain(R.initial.save);
const spent=Object.keys(preDeck).find(k=>preDeck[k]>0);assert(spent);
liveDecks()[0][spent]--;
assert.equal(R.sceneReady(data),false,'duplicate startup cannot refill spent spells');
assert.equal(liveDecks()[0][spent],preDeck[spent]-1);
assert.equal(liveDecks()[1][spent],preDeck[spent],'casting must not consume rival spell');
assert.equal(R.current.players[0].spells[spent],preDeck[spent],'initial report remains immutable');
assert.deepEqual(plain(R.initial.save),initialCounts);
assert.deepEqual(plain(run("unitConfigs.wizard.abilities.conjure.config.spells")),originalConfig);
R.complete('draw','fixture');assert.equal(R.rows[0].sameStartingSpells,true);tickTransition();
assert.deepEqual(wizardDecks(data.savedState),[preDeck,preDeck]);
assert(launch(data,54321));assert(R.current.verifiedInitial);
assert.deepEqual(plain(R.current.players.map(p=>p.planner)),['legacy','graph174b']);
assert.deepEqual(plain(liveDecks()),[preDeck,preDeck]);
assert.notEqual(liveDecks()[0],liveDecks()[1]);
R.complete('draw','fixture');tickTransition();
let nextDeck;
assert(launch(data,23456,()=>{nextDeck=plain(liveDecks()[0]);}));
assert.notDeepEqual(nextDeck,preDeck,'each fresh pair draws its own deck');
assert.deepEqual(plain(liveDecks()),[nextDeck,nextDeck]);
R.complete('draw','fixture');tickTransition();
// An incorrect saved second leg is NOT corrected by copying over its deck.
const changedWizard=data.savedState.units.filter(u=>u.configName==='wizard')[1];
changedWizard.abilities.conjure.config.spells[spent]++;
assert(!launch(data,1));assert.equal(R.rows[3].status,'error');assert.match(R.rows[3].reason,/spell inventory mismatch/);
assert.equal(S.roundIndex,0);tickTransition();assert(!R.active);

// All non-independent participants receive the same full list, including
// the normal unlimited sentinel -1. Independent armies do not participate.
context.playersSettings=initialPlayers.map(p=>p.control===null?{...p,control:'computer',strategicPlanner:'graph173b'}:p);
context.gameSettings.spellDistrib='unlimited';
data=R.start({...equalOpts,games:1,paired:false});assert(launch(data,77));
const threeDecks=liveDecks();assert.equal(threeDecks.length,3);
assert(threeDecks.every(d=>Object.values(d).every(v=>v===-1)));
assert.equal(new Set(threeDecks).size,3);
assert.deepEqual(plain(threeDecks[0]),plain(threeDecks[2]));
R.stop();tickTransition();
context.gameSettings.spellDistrib=initialSettings.spellDistrib;context.playersSettings=plain(initialPlayers);

// Ordinary or later opt-out games must not inherit the previous experiment.
data=R.start({...opts,games:1,paired:false,sameStartingSpells:false});assert(launch(data,73));
assert.notDeepEqual(plain(liveDecks()[0]),plain(liveDecks()[1]));
assert.equal(R.report().options.sameStartingSpells,false);
R.stop();tickTransition();
assert.equal(R.rows[0].sameStartingSpells,false);
assert.deepEqual(plain(run("unitConfigs.wizard.abilities.conjure.config.spells")),originalConfig);
console.log('AI_TOURNAMENT_EQUAL_SPELLS_PASS: checkbox, generated deck, pair restore/verification, fresh decks, independent counts, unlimited, opt-out and no RNG draws');

// Ordinary game still needs all enemy units gone, not just its wizard. Its save is restored too.
run('resetMatchState()');scene.generateMap({width:40,height:30,seed:123});scene.initNewGame();
const ordinary=context.players[0],opponent=context.players[1];
assert.notDeepEqual(plain(liveDecks()[0]),plain(liveDecks()[1]),'ordinary game is not equalized');
const fighter=addFighter(opponent);killWizard(opponent);
ordinary.startTurn=()=>calls.push('ordinary game continues');
context.cam={stopFollow(){}};C.attach(scene);
const popupCount=calls.filter(x=>x==='victory popup').length;
run('startTurn()');assert(calls.includes('ordinary game continues'));assert(fighter.player===opponent);
assert.equal(calls.filter(x=>x==='victory popup').length,popupCount);
for(const p of context.players)if(p!==ordinary)for(const unit of [...p.units])unit.die();
C.phase='boundary';context.playerInd=0;run('startTurn()');
assert.equal(calls.filter(x=>x==='victory popup').length,popupCount+1);
assert.equal(C.phase,'finished');assert.notEqual(storage.get('savedGame'),'ordinary-save');
console.log('AI_TOURNAMENT_PASS: generated-map save/load parity, paired swaps, wizard-only victory, surviving armies, neutral exclusion, three-player and ordinary victory, no autosave, stop/error/timeout, scene generations, result statistics');

// Simulated File System Access API with a gated close and explicit disk errors.
async function archiveTests()
	{
		// Native selection must be invoked once even before either checkbox is checked.
		const dir={name:'Chaos traces',getDirectoryHandle(){}};
		context.window.isSecureContext=true;
		let picks=0,resolvePick;
		context.window.showDirectoryPicker=opts=>{picks++;assert.equal(opts.mode,'readwrite');return new Promise(r=>resolvePick=r);};
		R.openSetup(menuScene);
		const pick=R.setupPanel.children.find(el=>el.textContent==='Choose folder…');
		assert(pick&&!pick.disabled);
		const pending=pick.onclick();assert.equal(picks,1);assert(pick.disabled);
		resolvePick(dir);await pending;assert(!pick.disabled);
		assert(R.setupPanel.children.some(el=>el.textContent==='Folder: Chaos traces'));
		const labels=R.setupPanel.children.filter(el=>el.children.some(x=>x==='Detailed trace'||x==='Save every game trace to folder'));
		assert.equal(labels.length,2);assert(labels.every(l=>l.children.at(-1).checked));
		context.window.showDirectoryPicker=()=>Promise.reject(Object.assign(new Error('cancelled'),{name:'AbortError'}));
		await pick.onclick();
		assert(R.setupPanel.children.some(el=>typeof el.textContent==='string'&&el.textContent.includes('selection cancelled or blocked')));
		context.window.showDirectoryPicker=()=>Promise.reject(Object.assign(new Error('denied'),{name:'SecurityError'}));
		await pick.onclick();assert(R.setupPanel.children.some(el=>el.textContent==='Folder selection failed: denied'));
		context.window.isSecureContext=false;await pick.onclick();
		assert(R.setupPanel.children.some(el=>typeof el.textContent==='string'&&el.textContent.includes('Folder picker unavailable')));
		R.closeSetup();context.window.isSecureContext=true;

	const files=new Map();let rejectWrites=false,releaseTrace=null,gateTrace=true;
	const directory=(prefix='')=>({name:'fixture-folder',async getDirectoryHandle(name){return directory(prefix+name+'/');},
		async getFileHandle(name){return {async createWritable(){let data;return {
			async write(blob){if(rejectWrites)throw new Error('disk denied');data=await blob.text();},
			async close(){if(gateTrace&&name.startsWith('game_'))await new Promise(r=>releaseTrace=r);files.set(prefix+name,data);},
			async abort(){}
		};}};}});
	const drain=async()=>{for(let i=0;i<100;i++)await new Promise(r=>setImmediate(r));};
	const traceOpts={...opts,games:2,paired:false,sameStartingSpells:true,trace:true,traceMode:'all',traceChannels:['strategy','events'],traceLimitMiB:64};
	assert(R.validate(traceOpts,initialPlayers));
	assert(R.validate({...traceOpts,traceChannels:[]},initialPlayers,directory()));
	context.playersSettings=plain(initialPlayers);
	// The recorder's real set() snapshots the game at its first enabled channel.
	// Capture that boundary in this fixture to verify that normalization precedes it.
	let traceStart=null,manualExport=null;
	const originalSet=context.AITraceRecorder.set;
	context.AITraceRecorder.set=function(kind){if(!this.active())traceStart=run('buildGameSave(true)');originalSet.call(this,kind);};
	context.AITraceRecorder.export=meta=>{manualExport=plain(meta);return true;};
	data=R.start(traceOpts,directory());assert(launch(data,111));
	assert.deepEqual(wizardDecks(traceStart),plain(liveDecks()));
	assert.deepEqual(plain(R.current.players[0].spells),plain(R.current.players[1].spells));
	R.traceButton.onclick();assert.equal(manualExport.sameStartingSpells,true);assert.equal(manualExport.number,1);
	assert.equal(manualExport.status,'running');
	assert.deepEqual(manualExport.players[0].spells,manualExport.players[1].spells);
	assert.equal(context.AITraceRecorder.limitBytes,64*1024*1024);
	R.complete('draw','fixture');tickTransition();await drain();
	assert(R.saving);assert.equal(R.current.number,1);assert.equal(R.rows[0].trace.exportStatus,'pending');
	assert(releaseTrace);gateTrace=false;releaseTrace();await drain();
	assert(!R.saving);assert.equal(R.current.number,2);assert.equal(R.rows[0].trace.exportStatus,'saved');
	assert.equal(context.AITraceRecorder.records.length,0);
	assert(launch(data,222));R.stop();tickTransition();await drain();
	assert(!R.active&&!R.saving);assert.equal(context.AITraceRecorder.limitBytes,33554432);
	const paths=[...files.keys()],manifest=JSON.parse(files.get(paths.find(p=>p.endsWith('summary.json'))));
	assert.equal(manifest.active,false);assert.equal(manifest.games[1].trace.partial,true);
	assert.equal(manifest.options.sameStartingSpells,true);assert(R.csv().split('\r\n')[0].includes('sameStartingSpells'));
	assert.equal(manifest.summary.valid,1);assert.equal(manifest.summary.planners.legacy.drawRate,1);
	assert.equal(manifest.averageDynamics.legacy[0].games,1);
	for(const row of manifest.games)
	{
		const file=paths.find(p=>p.endsWith(row.trace.file));
		assert(file);const meta=JSON.parse(files.get(file)).tournament;
		assert.equal(meta.number,row.number);assert.equal(meta.sameStartingSpells,true);assert.equal(row.sameStartingSpells,true);
		assert.deepEqual(meta.players[0].spells,meta.players[1].spells);
		assert.deepEqual(row.trace.configuredChannels,['strategy','events']);
	}
	assert(paths.some(p=>p.endsWith('summary.csv')));
	// Failed trace write: stop with valid outcome, keep trace in RAM for manual rescue.
	rejectWrites=true;data=R.start(traceOpts,directory());assert(launch(data,333));
	R.complete('draw','fixture');tickTransition();await drain();
	assert(!R.active&&!R.saving);assert.equal(R.rows.length,1);assert.equal(R.rows[0].status,'draw');
	assert.equal(R.rows[0].trace.exportStatus,'failed');assert(context.AITraceRecorder.records.length);
	assert.match(R.archiveError,/failed/);assert.match(R.stopReason,/Trace export failed/);
	// A startup failure cannot mislabel the previous game's trace.
	rejectWrites=false;data=R.start({...traceOpts,traceMode:'latest'});assert(launch(data,444));
	R.complete('draw','fixture');tickTransition();R.fail('startup failed');tickTransition();
	assert.equal(R.rows[1].trace.exportStatus,'missing');assert.equal(R.lastTraceGame,1);
	console.log('AI_TOURNAMENT_ARCHIVE_PASS: gated disk close, manifests, stop, failure rescue, trace ownership, cap restore');
}
archiveTests().catch(error=>{console.error(error);process.exitCode=1;});
