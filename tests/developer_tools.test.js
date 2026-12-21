// One session gate; disabled game and AsyncGuard work without developer subscriptions or UI.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const load=f=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../Html',f),'utf8'),ctx);
const handlers=new Map(),timers=new Map(),counts={attach:0,detach:0,tick:0,test:0,monitor:0,console:0,dispose:0,refresh:0};
let token=0,recovered=0;
const element=()=>({style:{},remove(){this.removed=true;},blur(){}});
const ctx=vm.createContext({
	console:{log(){},info(){},warn(){},error(){}},document:{hidden:false,body:{appendChild(){}},createElement:element,
		addEventListener(k,f){handlers.set(k,f);},removeEventListener(k){handlers.delete(k);}},
	setTimeout(fn){const id=++token;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),
	setInterval(){return ++token;},clearInterval(){},
	players:[],units:[],entities:[],playerInd:0,PlayerControl:{computer:'computer',human:'human'},
	gameSettings:{showEnemyMoves:true,fogOfWar:false},ScenarioEvents:{setDebug(v){this.debug=v;}},
	AITraceRecorder:{scene:null,active:()=>false,attach(s){this.scene=s;counts.attach++;},detach(){this.scene=null;counts.detach++;}},
	AIStrategyMonitor:{scene:null,visible:false,attach(s){this.scene=s;},detach(){this.scene=null;this.visible=false;},onKey(){counts.monitor++;},tick(){counts.tick++;}},
	AITest:{clearGuardOverlay(){},onKey(){counts.test++;},liveRefresh:true,tick(){counts.tick++;}},
	DevConsole:{attach(){counts.console++;return {dispose(){counts.dispose++;},hide(){}};}},
	AITournamentRunner:{active:false,saving:false,setupPanel:null,eligible:()=>true,accepts:()=>true,options:{fast:true}},
	setHiddenDebugOverlay(v){ctx.hidden=v;}
});
for(const f of ['flowwatchdog.js','gameruncontroller.js','devgamecontrol.js','developertools.js'])load(f);
const get=s=>vm.runInContext(s,ctx),D=get('DeveloperTools'),C=get('GameRunController'),W=get('GameFlowWatchdog'),V=get('DevGameControl'),A=get('AsyncGuard');
const key=(key,extra={})=>{let prevented=false;handlers.get('keydown')?.({key,preventDefault(){prevented=true;},...extra});return prevented;};
const scene={events:{once(k,f){this.shutdown=f;}}},menu={playerSettingsMenu:{refreshTournament(){counts.refresh++;}}};
D.init();D.init();assert.equal(handlers.size,2);assert(!D.enabled&&!W.enabled);
D.attachMenu(menu);assert(!D.canRunTournament([]));assert(!key('F2',{target:{tagName:'INPUT'}}));
assert(key('F2'));assert(D.enabled&&W.enabled&&D.canRunTournament([]));assert.equal(counts.console,1);
D.detachMenu(menu);C.attach(scene);assert(V.button);assert.equal(counts.attach,1);
assert(key('F10')===false);D.tickGame(scene);assert(counts.tick>0);
key('F8');assert.equal(counts.test,1);
ctx.units=[{aiControl:{aiTestOverride:{enabled:true},macroMove:{}}}];
C.state='PAUSE_REQUESTED';key('F2');assert(D.enabled);C.state='RUNNING';
ctx.AITournamentRunner.active=true;assert(!D.canInspect);assert(!D.setEnabled(false));assert(D.fastMode);
key('F8');assert.equal(counts.test,1);ctx.AITournamentRunner.active=false;
key('F2');assert(!D.enabled&&!W.enabled);assert.equal(V.button,null);assert.equal(counts.dispose,1);assert.equal(counts.detach,1);
assert.equal(ctx.units[0].aiControl.aiTestOverride,undefined);assert.equal(ctx.units[0].aiControl.macroMove,null);
assert.equal(ctx.hidden,false);assert.equal(ctx.ScenarioEvents.debug,false);
const before=counts.tick;D.tickGame(scene);key('F8');assert.equal(counts.tick,before);assert.equal(counts.test,1);
// Runtime turn progression and AsyncGuard timeout callback are still present.
assert(C.beginTurn());C.scheduleEndTurn();assert(C.endTimer!=null);C.cancelEndTimer();
const guard=A.wrap('runtime',()=>{recovered++;},{timeoutMs:25});const timer=[...timers.values()].at(-1);timer();
assert.equal(recovered,1);guard();assert.equal(recovered,1);
scene.events.shutdown();assert.equal(C.phase,'inactive');assert.equal(D.gameScene,null);
D.setEnabled(true);ctx.AITournamentRunner.active=true;C.attach(scene);
assert(ctx.AITraceRecorder.scene===scene);assert.equal(ctx.AIStrategyMonitor.scene,null);assert.equal(V.button,null);
C.detach();ctx.AITournamentRunner.active=false;D.setEnabled(false);
D.available=false;D.attachMenu(menu);assert(!key('F2'));assert(!D.enabled&&!W.enabled);
console.log('DEVELOPER_TOOLS_PASS: single gate, hidden/off, toggles, pause/tournament lock, transient override cleanup, runtime guard recovery');

// Real optional console DOM/hooks: nothing survives dispose (including save popup).
{
	const ids=new Map(),nodes=new Set(),docHandlers=new Map(),winHandlers=new Map();
	function node()
	{
		const n={style:{},textContent:'',value:'',remove(){nodes.delete(n);}};
		Object.defineProperty(n,'innerHTML',{set(html){for(const m of html.matchAll(/id="([^"]+)"/g))ids.set(m[1],node());}});
		return n;
	}
	const original=()=>{},con={log:original,info:original,warn:original,error:original};
	const c=vm.createContext({console:con,DeveloperTools:{tournamentBusy:false,tournamentActive:false},
		document:{createElement:node,body:{appendChild(n){nodes.add(n);}},getElementById:id=>ids.get(id),
			addEventListener(k,f){docHandlers.set(k,f);},removeEventListener(k){docHandlers.delete(k);}},
		window:{addEventListener(k,f){winHandlers.set(k,f);},removeEventListener(k){winHandlers.delete(k);}},
		localStorage:{getItem:()=>'</textarea>fixture'}});
	vm.runInContext(fs.readFileSync(path.join(__dirname,'../Html/devconsole.js'),'utf8'),c);
	const view=vm.runInContext('DevConsole.attach()',c);
	assert.equal(nodes.size,2);assert.notEqual(con.log,original);assert.equal(docHandlers.size,2);assert.equal(winHandlers.size,2);
	ids.get('openSaveEditor').onclick();assert.equal(nodes.size,3);assert.equal(ids.get('saveEditBox').value,'</textarea>fixture');
	view.hide();assert.equal(nodes.size,2);
	view.dispose();assert.equal(nodes.size,0);assert.equal(con.log,original);assert.equal(winHandlers.size,0);assert.equal(docHandlers.size,0);
}
