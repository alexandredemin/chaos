// Runs the real game scenes; only experiment setup, boundaries and reporting live here.
class AITournamentRunner
{
	static active = false;
	static saving = false;
	static traceLimits = [32,64,128,256];
	static traceChannels = ['strategy','tactics','events'];
	static victoryCondition = 'last_surviving_wizard';
	static panel = null;
	static setupPanel = null;
	static rows = [];
	static current = null;
	static initial = null;
	static generation = 0;
	static transition = null;
	static stopReason = null;
	static lastTraceGame = null;
	static lastTick = 0;
	static latestTelemetry = null;
	static telemetryView = null;

	static copy(value){return JSON.parse(JSON.stringify(value));}
	static participants(settings){return settings.filter(p=>p.control!=null);}
	static eligible(settings)
	{
		const list=this.participants(settings);
		return list.length>=2&&list.every(p=>p.control===PlayerControl.computer&&AIStrategicPlannerRegistry.has(p.strategicPlanner));
	}

	static validate(options,settings,directory=null)
	{
		if(!this.eligible(settings))return 'Select at least two computer players; all active players must be computer.';
		if(!Number.isInteger(options.games)||options.games<1||options.games>500)return 'Games: enter an integer from 1 to 500.';
		if(!Number.isInteger(options.maxRounds)||options.maxRounds<1||options.maxRounds>3000)return 'Round limit: enter an integer from 1 to 3000.';
		if(options.paired&&(this.participants(settings).length!==2||options.games%2!==0))
			return 'Paired mode requires two players and an even number of games.';
		if(options.trace)
		{
			if(options.traceMode==='all'&&!directory)return 'Choose a destination folder for all game traces.';
			if(options.traceLimitMiB!=null&&!this.traceLimits.includes(options.traceLimitMiB))return 'Invalid trace size limit.';
			if(options.traceChannels!=null&&(!Array.isArray(options.traceChannels)||!options.traceChannels.length||options.traceChannels.some(k=>!this.traceChannels.includes(k))))
				return 'Select at least one trace channel.';
		}
		return null;
	}

	static openSetup(scene)
	{
		if(this.active||this.saving||this.setupPanel)return;
		const settings=scene.playersMenu.getPlayerSettings();
		if(!DeveloperTools.canRunTournament(settings))return;
		scene.hideAllMenu();
		const panel=this.makePanel(true);
		this.setupPanel=panel;
		this.heading(panel,'AI Tournament');
		const info=document.createElement('div');
		info.textContent=this.participants(settings).map(p=>p.name+': '+this.name(p.strategicPlanner)).join('  |  ');
		panel.appendChild(info);
		const games=this.field(panel,'Games','number',100,1,500);
		const rounds=this.field(panel,'Max rounds per game','number',300,1,3000);
		const duel=this.participants(settings).length===2;
		const paired=this.field(panel,'Paired games (swap AI, same initial state)','checkbox',duel);
		paired.disabled=!duel;
		const sameStartingSpells=this.field(panel,'Identical starting spells (all AI players)','checkbox',false);
		const fast=this.field(panel,'Fast mode (no action animations)','checkbox',true);
		const trace=this.field(panel,'Detailed trace','checkbox',false);
		const all=this.field(panel,'Save every game trace to folder','checkbox',false);
		const limit=this.selectField(panel,'Trace limit per game (MiB)',this.traceLimits);
		const channels={};
		for(const kind of this.traceChannels)channels[kind]=this.field(panel,'Trace: '+kind,'checkbox',true);
		let directory=null,picking=false;
		const folder=document.createElement('div');folder.style.overflowWrap='anywhere';panel.appendChild(folder);
		const folderStatus=document.createElement('div');folderStatus.style.color='#ffad9e';panel.appendChild(folderStatus);
		const browse=this.button(panel,'Choose folder…',async()=>{
			if(picking)return;
			try
			{
				if(!window.isSecureContext||typeof window.showDirectoryPicker!=='function')
					throw new Error('Folder picker unavailable. Open the game in a normal Chrome/Edge tab on http://localhost or HTTPS.');
				// Request the native picker directly in the trusted click, before disabling controls.
				const selection=window.showDirectoryPicker({mode:'readwrite'});
				picking=true;folderStatus.textContent='Waiting for the browser folder dialog…';syncTrace();
				const selected=await selection;
				if(this.setupPanel!==panel)return;
				if(!selected||typeof selected.getDirectoryHandle!=='function')throw new Error('No writable directory handle returned.');
				directory=selected;trace.checked=true;all.checked=true;folderStatus.textContent='';
			}
			catch(e)
			{
				if(this.setupPanel===panel)folderStatus.textContent=e.name==='AbortError'
					?'Folder selection cancelled or blocked. Try another folder (e.g. Documents/Chaos traces).'
					:'Folder selection failed: '+(e.message||String(e));
			}
			finally{picking=false;syncTrace();}
		});
		const syncTrace=()=>{
			all.disabled=!trace.checked||picking;limit.disabled=!trace.checked||picking;
			trace.disabled=picking;
			for(const c of Object.values(channels))c.disabled=!trace.checked||picking;
			browse.disabled=picking;
			folder.textContent=directory?'Folder: '+directory.name:'Choose a writable folder to enable saving every trace.';
			start.disabled=picking;
		};
		trace.onchange=all.onchange=syncTrace;
		const telemetry=this.field(panel,'Live tournament telemetry','checkbox',true);
		const history=this.field(panel,'Include latest game round history in JSON','checkbox',false);
		telemetry.onchange=()=>{history.disabled=!telemetry.checked;if(!telemetry.checked)history.checked=false;};
		const note=document.createElement('div');
		note.textContent='Victory: last surviving player wizard. Identical starting spells shares one randomly generated deck per new game (or pair); summon choices remain independent. Paired mode is for two players only. An engine error stops the series.';
		note.style.color='#b9c5d0';panel.appendChild(note);
		const error=document.createElement('div');error.style.color='#ffad9e';panel.appendChild(error);
		const start=this.button(panel,'Start tournament',()=>{
			if(picking)return;
			const opts={games:Number(games.value),maxRounds:Number(rounds.value),paired:paired.checked,sameStartingSpells:sameStartingSpells.checked,fast:fast.checked,trace:trace.checked,traceMode:trace.checked&&all.checked?'all':'latest',traceLimitMiB:Number(limit.value),traceChannels:Object.keys(channels).filter(k=>channels[k].checked),telemetry:telemetry.checked,telemetryHistory:telemetry.checked&&history.checked};
			error.textContent=this.validate(opts,settings,directory)||'';
			if(error.textContent)return;
			this.closeSetup();
			scene.startGame(opts,opts.traceMode==='all'?directory:null);
		});
		syncTrace();
		this.button(panel,'Return',()=>{this.closeSetup();scene.showPlayerSettings();});
		scene.events.once('shutdown',()=>{if(this.setupPanel===panel)this.closeSetup();});
	}

	static closeSetup(){this.setupPanel?.remove();this.setupPanel=null;}

	static start(options,directory=null)
	{
		if(!DeveloperTools.enabled)throw new Error('Enable Developer Tools (F2) before starting a tournament.');
		if(this.active||this.saving)throw new Error('Tournament already running or saving.');
		const error=this.validate(options,playersSettings,directory);
		if(error)throw new Error(error);
		this.closePanel();
		this.options=this.copy(options);
		this.options.sameStartingSpells=options.sameStartingSpells===true;
		this.options.traceMode=options.trace&&options.traceMode==='all'?'all':'latest';
		this.options.traceLimitMiB=options.traceLimitMiB??32;
		this.options.traceChannels=options.traceChannels??[...this.traceChannels];
		this.archive=this.options.traceMode==='all'?new AITournamentArchive(directory):null;
		this.archiveError=null;this.saving=false;
		this.aggregate=new AITournamentSummary();
		this.previousTraceLimit=AITraceRecorder.limitBytes;
		this.options.telemetry=options.telemetry!==false;
		this.options.telemetryHistory=this.options.telemetry&&options.telemetryHistory===true;
		this.latestTelemetry=null;
		this.lastTick=0;
		this.settings=this.copy(gameSettings);
		this.playerSettings=this.copy(playersSettings);
		this.rows=[];this.current=null;this.initial=null;this.stopReason=null;this.lastTraceGame=null;this.cleanupFailed=false;
		this.startedAt=new Date().toISOString();
		this.watchdogEnabled=GameFlowWatchdog.enabled;
		this.active=true;
		this.generation++;
		AITraceRecorder.reset();
		window.addEventListener('error',this.onError);
		window.addEventListener('unhandledrejection',this.onRejection);
		this.showProgress();
		const data=this.prepareGame();
		return data;
	}

	static name(id){return ({legacy:'Legacy',graph:'S1.6',graph17:'S1.7.3a.1',graph173b:'S1.7.4a',graph174b:'S1.7.4b',independent:'Independent'})[id]||id;}
	static onError=e=>{if(AITournamentRunner.active)AITournamentRunner.fail(e.error||e.message||'window error');};
	static onRejection=e=>{if(AITournamentRunner.active)AITournamentRunner.fail(e.reason||'unhandled rejection');};

	// Start a fresh scene for each game, including the second leg of a pair.
	static prepareGame()
	{
		const number=this.rows.length+1,paired=this.options.paired,leg=paired?(number%2?1:2):null;
		if(leg!==2)this.initial=null;
		Object.assign(gameSettings,this.copy(this.settings));
		gameSettings.showEnemyMoves=this.options.fast?false:this.settings.showEnemyMoves;
		playersSettings=this.copy(this.playerSettings);
		const roster=this.participants(playersSettings);
		if(leg===2)
		{
			if(!this.initial)throw new Error('Missing initial state for second leg');
			[roster[0].strategicPlanner,roster[1].strategicPlanner]=[roster[1].strategicPlanner,roster[0].strategicPlanner];
		}
		this.current={number,pairId:paired?Math.ceil(number/2):null,leg,started:performance.now(),
			players:roster.map(p=>({name:p.name,planner:p.strategicPlanner})),seed:null,initialStateId:null,verifiedInitial:null,ready:false,finished:false};
		GameFlowWatchdog.setEnabled(true);
		GameFlowWatchdog.events=[];
		GameFlowWatchdog.beginPhase('tournament_startup',{number});
		this.refresh();
		let savedState=null;
		if(leg===2)
		{
			savedState=this.copy(this.initial.save);
			// Static maps use their original Tiled loader (collision properties).
			if(this.settings.selectedMap!=='random')savedState.savedMap=null;
			for(const p of savedState.players)
			{
				if(p.isIndependent)continue;
				p.strategicPlanner=roster.find(r=>r.name===p.name).strategicPlanner;
				for(const key of ['graphS1','graphS17','graphS173b','graphS174b'])p[key]=null;
			}
		}
		return {tournamentGeneration:this.generation,tournamentGame:number,...(savedState?{loadSavedGame:true,savedState}:{})};
	}

	// Compare actual reconstructed initial state, not just the input save.
	static canonical(save)
	{
		const state=this.copy(save);
		// Phaser blank tiles can be null or index -1; both mean the same empty cell.
		if(state.savedMap)state.savedMap.walls=state.savedMap.walls.map(row=>row.map(index=>index===-1?null:index));
		for(const p of state.players)
			for(const key of ['strategicPlanner','graphS1','graphS17','graphS173b','graphS174b'])delete p[key];
		return state;
	}

	static firstDifference(a,b,path='initial')
	{
		if(a===b)return null;
		if(a===null||b===null||typeof a!=='object'||typeof b!=='object')return path;
		const keys=new Set([...Object.keys(a),...Object.keys(b)]);
		for(const key of keys)
		{
			if(!Object.hasOwn(a,key)||!Object.hasOwn(b,key))return path+'.'+key;
			const difference=this.firstDifference(a[key],b[key],path+'.'+key);
			if(difference)return difference;
		}
		return null;
	}

	static accepts(data)
	{
		if(data?.tournamentGeneration==null)return !this.active;
		return this.active&&this.current&&!this.current.finished&&data.tournamentGeneration===this.generation&&data.tournamentGame===this.current.number;
	}

	// Developer-only startup adjustment: use an ordinary generated deck, never
	// change the global config or share a mutable spell inventory between wizards.
	static equalizeStartingSpells(current)
	{
		const roster=players.filter(p=>!p.isIndependent);
		if(roster.length!==current.players.length||roster.some((p,i)=>p.name!==current.players[i].name))
			throw new Error('Cannot equalize spells: actual player roster differs from tournament settings');
		const configs=roster.map(p=>p.wizard?.abilities?.conjure?.config);
		if(configs.some(c=>!c?.spells||typeof c.spells!=='object'||Array.isArray(c.spells)||!Object.keys(c.spells).length))
			throw new Error('Cannot equalize spells: missing wizard spell inventory');
		const deck=this.copy(configs[0].spells);
		for(const config of configs)config.spells=this.copy(deck);
	}

	static sceneReady(data)
	{
		if(!this.accepts(data))return false;
		if(!this.active)return true;
		const c=this.current;
		if(c.ready)return false; // Never initialize or refill a match twice.
		try
		{
			// A second paired leg restores the already-equalized snapshot unchanged.
			// Verify it rather than silently repairing an incorrect save/load.
			if(this.options.sameStartingSpells&&c.leg!==2)this.equalizeStartingSpells(c);
			const save=this.copy(buildGameSave(true));
			const actual=save.players.filter(p=>!p.isIndependent);
			if(actual.length!==c.players.length||actual.some((p,i)=>p.name!==c.players[i].name||p.strategicPlanner!==c.players[i].planner))
				throw new Error('Actual player/planner assignments differ from tournament settings');
			c.seed=save.savedMap?.metadata?.seed??null;
			c.initialStateId=c.pairId!=null?'pair-'+c.pairId:'game-'+c.number;
			c.players=c.players.map(p=>{
				const wizard=save.units.find(u=>u.playerName===p.name&&u.configName==='wizard');
				return {...p,start:wizard?[wizard.mapX,wizard.mapY]:null,spells:wizard?.abilities?.conjure?.config?.spells??null};
			});
			if(this.options.sameStartingSpells&&c.players.some(p=>!p.spells||this.firstDifference(c.players[0].spells,p.spells)))
				throw new Error('Identical starting spell inventory mismatch');
			if(c.leg===1)this.initial={save,collision:this.collision()};
			if(c.leg===2)
			{
				const difference=this.firstDifference(this.canonical(this.initial.save),this.canonical(save))||
					this.firstDifference(this.initial.collision,this.collision(),'collision');
				if(difference)throw new Error('Paired initial state mismatch: '+difference);
				c.verifiedInitial=true;
				const first=this.rows[this.rows.length-1];
				if(first?.pairId===c.pairId)first.verifiedInitial=true;
			}
			if(this.options.trace)
			{
				const previous=this.rows.find(r=>r.number===this.lastTraceGame);
				if(previous?.trace?.exportStatus==='latest-only')previous.trace.exportStatus='replaced';
				AITraceRecorder.reset();
				AITraceRecorder.limitBytes=this.options.traceLimitMiB*1024*1024;
				for(const kind of this.options.traceChannels)
				{
					AITraceRecorder.set(kind,true);
					if(!AITraceRecorder.active())break;
				}
				this.lastTraceGame=c.number;
			}
			c.ready=true;
			if(this.options.telemetry)this.collectTelemetry(()=>this.latestTelemetry=c.telemetry=new AITournamentTelemetry(c.number,c.players,players));
			GameFlowWatchdog.endPhase('tournament_startup');
			this.refresh();
			return true;
		}
		catch(error){this.fail(error);return false;}
	}

	static collision()
	{
		return Array.from({length:map.height},(_,y)=>Array.from({length:map.width},(_,x)=>wallsLayer.getTileAt(x,y)?.properties?.collides===true));
	}

	// Called on the same safe boundary as ordinary victory, before next-round mutations.
	static onBoundary()
	{
		if(!this.active)return false;
		if(!this.current?.ready||this.current.finished)return true;
		// playerInd is zero only at initial state or after the full world phase.
		const fullBoundary=playerInd===0;
		if(fullBoundary&&this.current.telemetry)this.collectTelemetry(c=>c.telemetry.sample(players,ScenarioEvents.roundIndex));
		// Tournament measures wizard survival, not cleanup of remaining armies or neutral factions.
		const remaining=players.filter(p=>!p.isIndependent&&p.wizard&&!p.wizard.died);
		if(remaining.length===1){this.complete('completed','last surviving wizard',remaining[0],null,null,fullBoundary);return true;}
		if(remaining.length===0){this.complete('draw','no surviving wizards',null,null,null,fullBoundary);return true;}
		if(playerInd===0&&ScenarioEvents.roundIndex>=this.options.maxRounds)
		{
			this.complete('draw','round limit',null,null,null,true);return true;
		}
		return false;
	}

	// Telemetry is optional; a collection failure must not change the result of a match.
	static collectTelemetry(fn)
	{
		const c=this.current;
		try{return fn(c);}
		catch(error)
		{
			c.telemetry?.detach();
			c.telemetry=null;
			this.latestTelemetry=null;
			c.telemetryError=String(error);
			console.warn('Tournament telemetry failed:',error);
			return null;
		}
	}

	static tick()
	{
		const now=performance.now();
		if(this.active&&now-this.lastTick>=250){this.lastTick=now;this.refresh();}
	}

	static fail(error,snapshot=null)
	{
		if(!this.active||!this.current||this.current.finished)return;
		const message=error instanceof Error?error.message:String(error);
		if(!snapshot){try{snapshot=GameFlowWatchdog.buildSnapshot('tournament_error');}catch(_){}}
		this.complete('error',message,null,snapshot,error?.stack??null);
	}

	static stop()
	{
		if(this.active&&!this.current?.finished)this.complete('stopped','stopped by user');
		else if(this.active){this.stopReason='stopped by user';this.refresh();}
	}

	// Snapshot once, invalidate the old turn immediately, and transition outside its callback stack.
	static complete(status,reason,winner=null,diagnostic=null,stack=null,fullBoundary=false)
	{
		const c=this.current;
		if(!this.active||!c||c.finished)return false;
		c.finished=true;
		const telemetry=c.telemetry?this.collectTelemetry(()=>c.telemetry.finish(players,ScenarioEvents.roundIndex,fullBoundary)):null;
		if(status==='error'||status==='stopped')this.stopReason=reason;
		GameRunController.finish();
		for(const guard of Array.from(AsyncGuard.active))guard.cancel();
		GameFlowWatchdog.endPhase();GameFlowWatchdog.waits.clear();
		if(this.options.trace&&AITraceRecorder.active())
		{
			if(winner)AITraceRecorder.finish(winner);
			else {AITraceRecorder.snapshot?.('tournament '+status);AITraceRecorder.stop(reason);}
		}
		const result={number:c.number,pairId:c.pairId,leg:c.leg,initialStateId:c.initialStateId,verifiedInitial:c.verifiedInitial,
			map:this.settings.selectedMap,seed:c.seed,players:c.players,status,reason,victoryCondition:this.victoryCondition,sameStartingSpells:this.options.sameStartingSpells,
			winner:winner?.name??null,winnerPlanner:winner?(winner.isIndependent?'independent':winner.aiControl.getStrategicPlannerName()):null,
			rounds:c.ready?ScenarioEvents.roundIndex:0,durationMs:Math.round(performance.now()-c.started),
			telemetry,...(c.telemetryError?{telemetryError:c.telemetryError}:{}),...(diagnostic?{diagnostic}:{}),...(stack?{stack}:{})};
		if(this.options.trace)
		{
			const ownsTrace=this.lastTraceGame===c.number;
			result.trace={...(ownsTrace?AITraceRecorder.metadata():{}),configuredChannels:[...this.options.traceChannels],
				partial:!['completed','draw'].includes(status),exportStatus:ownsTrace&&AITraceRecorder.records.length?(this.archive?'pending':'latest-only'):'missing',file:null};
		}
		this.aggregate.add(result,c.telemetry?.points);
		this.rows.push(result);
		this.refresh();
		const generation=this.generation;
		this.transition=setTimeout(()=>{
			this.transition=null;
			if(this.active&&this.generation===generation){if(this.archive)void this.saveAndAdvance(result,generation);else this.advance();}
		},0);
		return true;
	}

	// Both archived and manually exported tournament traces identify the setup.
	static traceMetadata(row)
	{
		if(!row)return null;
		return {number:row.number,pairId:row.pairId,leg:row.leg,players:row.players,seed:row.seed,status:row.status??'running',
			victoryCondition:row.victoryCondition??this.victoryCondition,sameStartingSpells:this.options.sameStartingSpells};
	}

	// Keep the game frozen until the current trace is committed to disk.
	static async saveAndAdvance(row,generation)
	{
		this.saving=true;this.refresh();
		try
		{
			if(row.trace?.exportStatus==='pending')
			{
				const blob=AITraceRecorder.buildBlob(this.traceMetadata(row));
				row.trace.file=await this.archive.saveTrace(row,blob);
				row.trace.exportStatus='saved';
				AITraceRecorder.reset();this.lastTraceGame=null;
			}
			else if(row.trace?.exportStatus==='missing')
			{
				// A game that failed before startup has no trace of its own.
				if(['completed','draw'].includes(row.status))throw new Error('No trace records for finished game '+row.number);
			}
		}
		catch(error)
		{
			if(row.trace?.exportStatus==='pending')row.trace.exportStatus='failed';
			this.archiveError='Trace export failed: '+String(error);
			this.stopReason=this.stopReason||this.archiveError;
		}
		if(this.active&&this.generation===generation)
		{
			// Checkpoint the manifest between games; finalization writes final status.
			if(!this.stopReason&&this.rows.length<this.options.games)
			{
				try{await this.archive.saveReport(this.report(),this.csv());}
				catch(error){this.archiveError='Report export failed: '+String(error);this.stopReason=this.archiveError;}
			}
			this.saving=false;this.advance();
		}
	}

	static async finalizeArchive()
	{
		try{await this.archive.saveReport(this.report(),this.csv());}
		catch(error){this.archiveError='Final report export failed: '+String(error);}
		finally{this.saving=false;this.refresh(true);}
	}

	static advance()
	{
		// The engine's stop invokes shutdown hooks and destroys scene-owned timers/tweens.
		try
		{
			for(const key of ['UIScene','GameScene'])
			{
				const scene=game.scene.getScene(key),status=scene?.sys.settings.status;
				if(status>=Phaser.Scenes.START&&status<Phaser.Scenes.SHUTDOWN)game.scene.stop(key);
				// Phaser retains settings.data if a later start omits it.
				if(scene)scene.sys.settings.data={};
			}
			resetMatchState();
		}
		catch(error)
		{
			this.cleanupFailed=true;
			this.stopReason='Scene cleanup failed — export results and reload: '+String(error);
		}
		if(this.stopReason||this.rows.length>=this.options.games)
		{
			this.active=false;
			this.generation++;
			window.removeEventListener('error',this.onError);
			window.removeEventListener('unhandledrejection',this.onRejection);
			Object.assign(gameSettings,this.copy(this.settings));
			playersSettings=this.copy(this.playerSettings);
			this.initial=null;this.current=null;
			GameFlowWatchdog.setEnabled(this.watchdogEnabled);
			AITraceRecorder.limitBytes=this.previousTraceLimit;
			this.saving=!!this.archive;
			this.refresh(true);
			if(this.archive)void this.finalizeArchive();
			return;
		}
		try{game.scene.start('GameScene',this.prepareGame());}
		catch(error){this.fail(error);}
	}

	static summary()
	{
		const planners={};
		for(const p of this.participants(this.playerSettings||[]))planners[p.strategicPlanner]??={entries:0,wins:0,losses:0,draws:0};
		const totals={completed:0,draw:0,error:0,stopped:0,independentWins:0};
		let rounds=0,duration=0,valid=0;
		for(const row of this.rows)
		{
			totals[row.status]++;
			if(!['completed','draw'].includes(row.status))continue;
			valid++;rounds+=row.rounds;duration+=row.durationMs;
			for(const p of row.players)
			{
				const entry=planners[p.planner];entry.entries++;
				if(row.status==='draw')entry.draws++;
				else if(row.winner===p.name)entry.wins++;
				else entry.losses++;
			}
			if(row.winnerPlanner==='independent')totals.independentWins++;
		}
		for(const [id,p] of Object.entries(planners))
		{
			p.winRateDecisive=(p.wins+p.losses?p.wins/(p.wins+p.losses):null);
			p.winRate=p.entries?p.wins/p.entries:null;p.lossRate=p.entries?p.losses/p.entries:null;p.drawRate=p.entries?p.draws/p.entries:null;
			Object.assign(p,this.aggregate.metrics(id));
		}
		const pairedCompleted=new Set(this.rows.filter(r=>r.leg===2&&r.verifiedInitial&&['completed','draw'].includes(r.status)).filter(r=>
			this.rows.some(a=>a.pairId===r.pairId&&a.leg===1&&['completed','draw'].includes(a.status))).map(r=>r.pairId)).size;
		return {...totals,valid,pairedCompleted,planners,averageRounds:valid?rounds/valid:null,averageDurationMs:valid?duration/valid:null};
	}

	static report()
	{
		return {format:'chaos-ai-tournament-v1',startedAt:this.startedAt,exportedAt:new Date().toISOString(),
			active:this.active,stopReason:this.stopReason,victoryCondition:this.victoryCondition,options:this.options,settings:this.settings,playerSettings:this.playerSettings,
			rng:'ordinary unseeded gameplay; paired initial state only',summary:this.summary(),games:this.rows,
			averageDynamics:this.aggregate.dynamics(),archiveFolder:this.archive?.name??null,archiveError:this.archiveError,
			...(this.options.telemetryHistory&&this.latestTelemetry?{latestTelemetry:this.latestTelemetry.history()}:{})};
	}

	static csv()
	{
		const fields=['number','pairId','leg','initialStateId','verifiedInitial','map','seed','status','reason','victoryCondition','sameStartingSpells','winner','winnerPlanner','rounds','durationMs','players','telemetry','telemetryError','traceFile','traceExportStatus','trace'];
		const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
		return [fields.join(','),...this.rows.map(row=>fields.map(k=>quote(k==='traceFile'?row.trace?.file:k==='traceExportStatus'?row.trace?.exportStatus:['players','telemetry','trace'].includes(k)?JSON.stringify(row[k]):row[k])).join(','))].join('\r\n');
	}

	static download(ext)
	{
		const blob=new Blob([ext==='json'?JSON.stringify(this.report(),null,2):this.csv()],{type:ext==='json'?'application/json':'text/csv;charset=utf-8'});
		const url=URL.createObjectURL(blob),a=document.createElement('a');
		a.href=url;a.download='chaos-ai-tournament-'+Date.now()+'.'+ext;
		document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
	}

	static makePanel(center=false)
	{
		const panel=document.createElement('div');
		Object.assign(panel.style,{position:'fixed',zIndex:'3000004',top:center?'50%':'8px',left:center?'50%':'8px',
			transform:center?'translate(-50%,-50%)':'none',background:'rgba(16,23,31,.96)',color:'#eee',padding:'14px',
			border:'1px solid #8794a2',borderRadius:'4px',font:'14px monospace',width:center?'470px':'365px',
			maxWidth:'calc(100vw - 20px)',maxHeight:'calc(100vh - 20px)',boxSizing:'border-box',overflow:'auto'});
		for(const type of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','wheel','click'])panel.addEventListener(type,e=>e.stopPropagation());
		document.body.appendChild(panel);
		return panel;
	}

	static heading(panel,label)
	{
		const h=document.createElement('div');h.textContent=label;h.style.font='bold 18px monospace';h.style.marginBottom='12px';panel.appendChild(h);
	}

	static field(panel,label,type,value,min=null,max=null)
	{
		const l=document.createElement('label');
		Object.assign(l.style,{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'8px',margin:'12px 0'});
		l.appendChild(document.createTextNode(label));
		const input=document.createElement('input');input.type=type;
		if(type==='checkbox')input.checked=value;
		else {input.value=value;input.min=min;input.max=max;input.style.width='82px';}
		l.appendChild(input);panel.appendChild(l);return input;
	}

	static selectField(panel,label,values)
	{
		const l=document.createElement('label');
		Object.assign(l.style,{display:'flex',justifyContent:'space-between',margin:'12px 0'});
		l.appendChild(document.createTextNode(label));
		const select=document.createElement('select');
		for(const value of values){const o=document.createElement('option');o.value=String(value);o.textContent=String(value);select.appendChild(o);}
		select.value=String(values[0]);l.appendChild(select);panel.appendChild(l);return select;
	}

	static button(panel,label,fn)
	{
		const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;
		Object.assign(b.style,{margin:'6px 6px 0 0',padding:'6px 9px',color:'#eee',background:'#293542',border:'1px solid #778899',cursor:'pointer'});
		panel.appendChild(b);return b;
	}

	static showProgress()
	{
		this.panel=this.makePanel();
		if(this.options.telemetry)this.panel.style.width='455px';
		this.heading(this.panel,'AI Tournament');
		this.progress=document.createElement('div');this.progress.style.whiteSpace='pre-wrap';this.panel.appendChild(this.progress);
		this.stopButton=this.button(this.panel,'Stop',()=>this.stop());
		this.button(this.panel,'Export JSON',()=>this.download('json'));
		this.button(this.panel,'Export CSV',()=>this.download('csv'));
		this.traceButton=this.button(this.panel,'Export latest trace',()=>{
			const row=this.rows.find(r=>r.number===this.lastTraceGame)||(this.current?.number===this.lastTraceGame?this.current:null);
			AITraceRecorder.export(this.traceMetadata(row));
		});
		this.returnButton=this.button(this.panel,'Main menu',()=>{
			if(this.active||this.saving||this.cleanupFailed)return;
			this.closePanel();game.scene.start('StartScene',{});
		});
		if(this.options.telemetry)this.telemetryView=new AITournamentTelemetryView(this.panel);
		this.refresh();
	}

	static refresh(forceTelemetry=false)
	{
		if(!this.panel)return;
		const s=this.summary(),c=this.current;
		const lines=[(this.saving?'Saving files…':this.active?'Running':'Finished')+' — '+this.rows.length+' / '+this.options.games+' games recorded',
			...(this.active&&c&&!c.finished?['Game '+c.number+(c.pairId?' | pair '+c.pairId+' leg '+c.leg:'')+' | round '+(c.ready?ScenarioEvents.roundIndex:0)+' / '+this.options.maxRounds]:[]),
			'Wins / losses / draws (per player entry)'];
		for(const [id,p] of Object.entries(s.planners))
			lines.push(this.name(id)+': '+p.wins+' / '+p.losses+' / '+p.draws+(p.winRateDecisive==null?'':' ('+(100*p.winRateDecisive).toFixed(1)+'% decisive)'));
		lines.push('Draw games: '+s.draw+' | Errors: '+s.error+' | Stopped: '+s.stopped);
		if(s.independentWins)lines.push('Independent wins: '+s.independentWins);
		if(this.options.sameStartingSpells)lines.push('Starting spells: identical');
		if(this.options.paired)lines.push('Verified finished pairs: '+s.pairedCompleted);
		if(this.active&&c?.ready&&!c.finished)lines.push('Phase: '+(GameRunController.phase==='world'?'world':players[playerInd]?.name||GameRunController.phase));
		if(c?.telemetryError)lines.push('Telemetry unavailable: '+c.telemetryError);
		if(this.archive?.name)lines.push('Output: '+this.archive.name);
		if(this.archiveError&&this.archiveError!==this.stopReason)lines.push(this.archiveError);
		if(this.stopReason)lines.push(this.stopReason);
		this.progress.textContent=lines.join('\n');
		this.stopButton.disabled=!this.active||!!this.stopReason||this.rows.length>=this.options.games;
		this.returnButton.disabled=this.active||this.saving||this.cleanupFailed;
		this.traceButton.style.display=this.options.trace?'':'none';
		this.traceButton.disabled=!this.lastTraceGame||!AITraceRecorder.records.length;
		this.traceButton.textContent=this.lastTraceGame?'Export trace (game '+this.lastTraceGame+')':'Export latest trace';
		if(!this.active)
		{
			this.telemetryView?.root.remove();this.telemetryView=null;
			if(!this.summaryView)
			{
				this.panel.style.width='565px';
				try{this.summaryView=new AITournamentSummaryView(this.panel,s,this.aggregate.dynamics());}
				catch(error){console.warn('Tournament summary view failed:',error);}
			}
			return;
		}
		try{this.telemetryView?.render(this.latestTelemetry,this.active&&!!c?.ready&&!c.finished&&c.telemetry===this.latestTelemetry,forceTelemetry);}
		catch(error)
		{
			console.warn('Tournament telemetry view failed:',error);
			this.telemetryView.root.remove();this.telemetryView=null;
		}
	}

	static closePanel(){this.panel?.remove();this.panel=null;this.telemetryView=null;this.summaryView=null;}
}
