const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'..');
const read = f => fs.readFileSync(path.join(root,f),'utf8');

const events=[], timers=new Map(), listeners=new Map(), removed=[], world=[];
let nextTimer=0, now=0;
class MockDate extends Date {static now(){return now;}}
const context = vm.createContext({
	console:{log(){},info(){},warn(){},error(...a){events.push(['error',...a]);}},
	Date:MockDate, setInterval(){return 1;},clearInterval(){},
	setTimeout(fn){const id=++nextTimer;timers.set(id,fn);return id;},
	clearTimeout(id){timers.delete(id);},
	document:{hidden:false,body:{appendChild(){}},
		createElement(){return {style:{},remove(){removed.push(this);},blur(){}};},
		addEventListener(type,fn){listeners.set(type,fn);},removeEventListener(type,fn){if(listeners.get(type)===fn)listeners.delete(type);}},
	localStorage:{setItem(key){events.push(['storage',key]);}},
	PlayerControl:{human:'human',computer:'computer'},players:[],playerInd:0,entities:[],units:[],
	gameSettings:{showEnemyMoves:true,fogOfWar:false},pointerBlocked:false,pointerPressed:false,
	cam:{stopFollow(){events.push('stopFollow');}},hideArrows(){events.push('hideArrows');},
	saveGame(){events.push('save');},ScenarioEvents:{
		beginRound(){events.push('roundStart');},endRound(){events.push('roundEnd');},
		beginTurn(p){events.push('start '+p.name);},endTurn(p){events.push('end '+p.name);}
	},
	ScrollMsg:class {constructor(scene,msg,callback){this.callback=callback;this.msg=msg;}show(){events.push(this.msg);}},
	uiScene:{showTurnTransition(){},hideTurnTransition(){}},selectedUnit:null,
	userInteractionScenario:{movement:'movement'},setInteractionScenario(){},
	isUnitInvisible:o=>o.features?.invisible===true,HiddenSystem:{isHidden:o=>o.hidden===true},
	AITraceRecorder:{active:()=>false}
});
const run = s=>vm.runInContext(s,context);
run(read('Html/flowwatchdog.js'));
run(read('Html/gameruncontroller.js'));
run(read('Html/devgamecontrol.js'));
run(read('Html/developertools.js'));
const html=read('index.html');
run(html.slice(html.indexOf('    function startTurn()'),html.indexOf('    function resetInteractionScenario()')));
const C=run('GameRunController'),W=run('GameFlowWatchdog'),D=run('DeveloperTools'),V=run('DevGameControl');
D.init();assert(!D.enabled&&!W.enabled);D.setEnabled(true);
function scene(){return {events:{once(_,fn){this.shutdown=fn;}},origDragPointX:9,origDragPointY:4};}
function player(name,control='computer'){return {name,control,units:[{}],startTurn(){events.push('recover '+name);}};}
const a=player('a'),b=player('b');
context.players=[a,b];
const scene1=scene();
C.attach(scene1);assert.equal(V.button.style.display,'none');
run('startTurn()');assert.equal(V.button.style.display,'none');assert.equal(C.phase,'turn');assert.deepEqual(events.slice(0,4),['save','roundStart','start a','hideArrows']);
assert(events.includes('recover a'));
const key=(props={})=>{let prevented=false;listeners.get('keydown')({key:'F10',preventDefault(){prevented=true;},...props});return prevented;};
assert(!key({target:{tagName:'INPUT'}}));assert(!key({ctrlKey:true}));assert(key({repeat:true}));assert.equal(C.state,'RUNNING');
assert(key());assert.equal(C.state,'PAUSE_REQUESTED');assert(!W.paused);assert.equal(V.button.style.display,'');assert.match(V.button.textContent,/PAUSE REQUESTED/);
key();assert.equal(C.state,'RUNNING');key();
C.scheduleEndTurn();const callback=timers.get(C.endTimer);C.scheduleEndTurn();assert.equal(timers.size,1);
callback();assert.equal(C.state,'PAUSED');assert.equal(context.playerInd,1);assert(W.paused);assert(context.pointerBlocked);
assert.equal(V.button.style.display,'');assert.match(V.button.textContent,/PAUSE - resume/);
assert.equal(scene1.origDragPointX,null);assert(!events.includes('start b'));assert.equal(events.filter(x=>x==='save').length,1);
const len=events.length;callback();run('startTurn();endTurn();moveEntites()');assert.equal(events.length,len,'no progression while paused');
W.beginPhase('test');now+=9000;W.check();assert(!W.stallReported);
W.endPhase();V.button.onclick();assert.equal(V.button.style.display,'none');assert.equal(C.phase,'turn');assert(!W.paused);assert.equal(events.filter(x=>x==='start b').length,1);assert.equal(events.filter(x=>x==='save').length,2);
callback();assert.equal(context.playerInd,1,'stale previous-turn timer ignored');

// Completing the last player's turn also completes world entities before pausing.
context.entities=[{moved:false,makeMove(){world.push('dispatched');}}];
C.scheduleEndTurn();timers.get(C.endTimer)();assert.equal(C.phase,'world');
assert(key());assert.equal(C.state,'PAUSE_REQUESTED');assert(!W.paused);assert.equal(V.button.style.display,'');assert.match(V.button.textContent,/PAUSE REQUESTED/);
context.entities[0].moved=true;run('moveEntites()');assert.equal(C.state,'PAUSED');assert.equal(context.playerInd,0);assert.equal(context.entities[0].moved,false);
assert.equal(events.filter(x=>x==='roundStart').length,1);
key();assert.equal(events.filter(x=>x==='roundStart').length,2);assert.equal(events.filter(x=>x==='start a').length,2);
assert.deepEqual(world,['dispatched']);

// Actual watchdog still reports a stall during pending, and resumes with a fresh budget.
key();W.beginPhase('test');now+=9000;W.check();assert(W.stallReported);W.endPhase();key();
C.scheduleEndTurn();const stale=timers.get(C.endTimer);scene1.events.shutdown();
assert.equal(C.phase,'inactive');assert(listeners.has('keydown'));assert.equal(V.button,null);
const scene2=scene();context.playerInd=0;C.attach(scene2);run('startTurn()');stale();assert.equal(context.playerInd,0);
assert(C.canToggle());C.detach();

// Empty players still advance once; victory and human turns cannot request pause.
context.playerInd=0;context.players=[{...a,units:[]},b];context.entities=[];
C.attach(scene());run('startTurn()');assert(C.endTimer!=null);timers.get(C.endTimer)();
assert.equal(C.phase,'finished');assert(!C.canToggle());assert.equal(V.button.style.display,'none');C.detach();
context.playerInd=0;context.players=[player('human','human'),b];
C.attach(scene());run('startTurn()');assert(!C.canToggle());assert(!key());C.detach();
context.players=[a,b];

// Fast observer display must not expose hidden/invisible objects or change their features.
const ordinary={active:true,visible:false,features:{}},invisible={active:true,visible:false,features:{invisible:true}},
	hidden={active:true,visible:false,hidden:true,features:{visible:false}},door={active:true,visible:true,features:{visible:false}};
context.gameSettings.showEnemyMoves=false;context.units=[ordinary,invisible];context.entities=[hidden,door];
V.showObserverVisibility();assert(ordinary.visible);assert(!invisible.visible);assert(!hidden.visible);assert(door.visible);assert(!door.features.visible);
V.restoreVisibility();assert(!ordinary.visible);assert(door.visible);
context.gameSettings.fogOfWar=true;V.showObserverVisibility();assert(!ordinary.visible);
context.gameSettings.fogOfWar=false;context.players=[a,player('human','human')];V.showObserverVisibility();assert(!ordinary.visible);

// Actual camera update: paused input pans, running AI or world does not, human input unchanged.
const gameCode=read('Html/gamescene.js'),upStart=gameCode.indexOf('    update: function()'),upEnd=gameCode.indexOf('    generateMap:',upStart);
context.units=[];context.players=[a,b];context.playerInd=0;
const update=run('({'+gameCode.slice(upStart,upEnd)+'}).update');
const pointer={isDown:true,x:0,y:10,updateWorldPoint(){}},camera={scrollX:0,scrollY:0};
const gameScene={input:{activePointer:pointer},cameras:{main:camera}};
context.pointerBlocked=true;C.state='PAUSED';update.call(gameScene);pointer.x=20;pointer.y=30;update.call(gameScene);
assert.equal(camera.scrollX,-20);assert.equal(camera.scrollY,-20);
C.state='RUNNING';context.pointerBlocked=false;pointer.x=50;update.call(gameScene);assert.equal(camera.scrollX,-20);
context.players=[player('human','human'),b];update.call(gameScene);pointer.x=60;update.call(gameScene);assert.equal(camera.scrollX,-30);

// Real menu classes with small BitmapText mock. Includes independent option visibility and stored values.
class BitmapText {
	constructor(scene,x,y,font,text){Object.assign(this,{scene,x,y,text,scale:1,visible:true});}
	get width(){return this.text.length*10;}get height(){return 30;}
	setTint(){return this;}setFontSize(){return this;}setInteractive(){return this;}on(){return this;}
	setActive(active){this.active=active;return this;}setVisible(visible){this.visible=visible;return this;}
	setPosition(x,y){this.x=x;this.y=y;return this;}destroy(){this.destroyed=true;}
}
context.Phaser={GameObjects:{BitmapText}};context.window={innerWidth:1000,innerHeight:650};
context.AIStrategicPlannerRegistry={list:()=>['legacy','graph','graph17','graph173b','graph174b']};
const ui=read('Html/ui.js');
run(ui.slice(ui.indexOf('class MenuItem extends'),ui.indexOf('//---------------------------- Scroll class')));
const PlayersMenu=run('PlayersMenu'),PlayerSettingsMenu=run('PlayerSettingsMenu');
const menuActions=[],menuScene={add:{existing(){}},developerMode:false,showPlayerSettings(){menuActions.push('settings');},startGame(){menuActions.push('start');},selectPlayers(){menuActions.push('players');}};
D.setEnabled(false);
const menu=new PlayersMenu(menuScene,4);menuScene.playersMenu=menu;
context.AITournamentRunner={active:false,eligible:settings=>settings.filter(p=>p.control).length>=2&&settings.filter(p=>p.control).every(p=>p.control==='computer'),
	openSetup(){menuActions.push('tournament');}};
menu.resize();menu.show();assert(menu.width*menu.scale<=600);assert.equal(menu.size,.75);
assert(!menu.items.some(i=>i.text==='AI Tournament'));assert(!menu.items.some(i=>i.text.startsWith('AI:')));
menu.items.find(i=>i.text==='player settings').onClick();assert.equal(menuActions.pop(),'settings');
menu.items.find(i=>i.text==='start game').onClick();assert.equal(menuActions.pop(),'start');
menu.items[3].onClick();menu.items[3].onClick(); // off
menu.hide();
let pm=new PlayerSettingsMenu(menuScene,menu);pm.show();
assert(!pm.tournamentItem.visible);assert(pm.items.some(i=>i.text==='player 1 human'));assert(!pm.items.some(i=>i.text.startsWith('player 4')));
D.setEnabled(true);pm.refreshTournament();assert(!pm.tournamentItem.visible);
pm.items.find(i=>i.text==='player 2 Legacy').onClick();assert.equal(menu.getPlayerSettings()[1].strategicPlanner,'graph');
pm.items.find(i=>i.text==='return').onClick();assert.equal(menuActions.pop(),'players');pm.delete();
menu.show();menu.items[0].onClick();menu.items[0].onClick(); // human -> off -> computer
menu.hide();pm=new PlayerSettingsMenu(menuScene,menu);pm.show();assert(pm.tournamentItem.visible);
assert.equal(pm.items.find(i=>i.text.startsWith('player 2')).text,'player 2 S1.6');
for(let i=0;i<4;i++)pm.items.find(item=>item.text.startsWith('player 1 ')).onClick();
assert.equal(menu.getPlayerSettings()[0].strategicPlanner,'graph174b');
pm.tournamentItem.onClick();assert.equal(menuActions.pop(),'tournament');pm.items.find(i=>i.text==='start game').onClick();assert.equal(menuActions.pop(),'start');
D.setEnabled(false);pm.refreshTournament();assert(!pm.tournamentItem.visible);
pm.hide();assert(pm.items.every(i=>!i.visible));pm.delete();assert(pm.items.every(i=>i.destroyed));
menu.show();menu.items[0].onClick();assert.equal(menu.getPlayerSettings()[0].strategicPlanner,null);
menu.items[0].onClick();menu.items[0].onClick();assert.equal(menu.getPlayerSettings()[0].strategicPlanner,'graph174b');
menu.delete();assert(menu.items.every(i=>i.destroyed));
// Actual StartScene page lifecycle: back restores the original menu and player slots.
context.Phaser.Class=function(o){return o;};context.Phaser.Scene=function(){};
run(read('Html/startscene.js'));const startScene=run('StartScene');
context.game={scale:{resize(){}}};
const startMenuScene=Object.assign({},startScene,{add:{existing(){}}});
startMenuScene.playersMenu=new PlayersMenu(startMenuScene,2);startMenuScene.playersMenu.show();
startMenuScene.showPlayerSettings();const previousSettings=startMenuScene.playerSettingsMenu;
assert(previousSettings.visible&&!startMenuScene.playersMenu.visible);
previousSettings.items.find(i=>i.text==='player 2 Legacy').onClick();
startMenuScene.selectPlayers();assert(startMenuScene.playersMenu.visible&&!previousSettings.visible);
startMenuScene.showPlayerSettings();assert(previousSettings.items.every(i=>i.destroyed));
assert(startMenuScene.playerSettingsMenu.items.some(i=>i.text==='player 2 S1.6'));
startMenuScene.setPalyersSetting();assert.equal(context.playersSettings[1].strategicPlanner,'graph');
startMenuScene.deletePlayersMenu();assert.equal(startMenuScene.playersMenu,null);assert.equal(startMenuScene.playerSettingsMenu,null);

// Real new-game setup applies the menu IDs before spell initialization (and before UIScene starts).
const initStart=gameCode.indexOf('    initNewGame: function()'),initEnd=gameCode.indexOf('    _pickSpreadPositions:',initStart);
const init=run('({'+gameCode.slice(initStart,initEnd)+'}).initNewGame');
const setupCalls=[];
context.playersSettings=[{name:'a',control:'computer',strategicPlanner:'graph174b'},{name:'off',control:null},{name:'b',control:'computer',strategicPlanner:'graph173b'},{name:'h',control:'human',strategicPlanner:'graph'}];
context.players=[];context.units=[];context.objectLayer={objects:[{type:'start',x:1,y:1},{type:'start',x:2,y:2},{type:'start',x:3,y:3}]};
context.map={width:10,height:10,worldToTileXY:(x,y)=>({x,y})};
context.randomInt=()=>0;context.Player=class{constructor(name){this.name=name;this.units=[];}addWizard(w){w.player=this;this.wizard=w;this.units.push(w);}};
context.Unit=class{setPositionFromMap(){}};context.unitConfigs={wizard:{}};
context.setupPlayerAI=p=>{p.aiControl={setStrategicPlanner(id){p.planner=id;setupCalls.push([p.name,id]);}};};
context.initPlayerFogData=()=>{};context.AIStrategicPlannerRegistry.has=id=>context.AIStrategicPlannerRegistry.list().includes(id);
init.call({_pickSpreadPositions:pos=>pos,initSpells(w){setupCalls.push([w.player.name,w.player.planner||'legacy','spells']);}});
assert.deepEqual(setupCalls,[['a','graph174b'],['a','graph174b','spells'],['b','graph173b'],['b','graph173b','spells'],['h','legacy','spells']]);

console.log('GAME_RUN_CONTROL_PASS: real boundary hooks, pending/cancel/resume/world, stale timers, watchdog, visibility, camera, compact menu and independent settings');
