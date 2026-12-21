// One developer-mode switch for the whole session; set available=false for a release.
// The game loop and AsyncGuard remain operational with developer tools disabled.
class DeveloperTools
{
	static available=true;
	static _enabled=false;
	static menuScene=null;
	static gameScene=null;
	static consoleView=null;
	static initialized=false;

	static get enabled(){return this.available&&this._enabled;}
	static get tournamentActive(){return typeof AITournamentRunner!=='undefined'&&AITournamentRunner.active;}
	static get tournamentBusy(){return this.tournamentActive||(typeof AITournamentRunner!=='undefined'&&(AITournamentRunner.saving||!!AITournamentRunner.setupPanel));}
	static get canInspect(){return this.enabled&&!this.tournamentBusy;}
	static get fastMode(){return this.tournamentActive&&AITournamentRunner.options.fast;}

	static init()
	{
		if(this.initialized||!this.available)return;
		this.initialized=true;
		document.addEventListener('keydown',this.onKey,true);
	}

	static onKey=e=>{
		const d=DeveloperTools;
		if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;
		// F9 must also close a focused monitor select; other shortcuts respect editing.
		if(e.key==='F9'&&d.canInspect&&d.gameScene&&typeof AIStrategyMonitor!=='undefined'&&AIStrategyMonitor.visible)
		{
			AIStrategyMonitor.onKey(e);return;
		}
		if(e.target?.isContentEditable||['INPUT','SELECT','TEXTAREA'].includes(e.target?.tagName?.toUpperCase()))return;
		if(e.key==='F2'&&d.available&&(d.menuScene||d.gameScene))
		{
			e.preventDefault();
			if(!e.repeat&&!d.tournamentBusy)d.setEnabled(!d.enabled);
			return;
		}
		if(!d.canInspect||!d.gameScene)return;
		if(e.key==='F10')
		{
			if(!GameRunController.canToggle())return;
			e.preventDefault();if(!e.repeat)GameRunController.toggle();
			return;
		}
		if(typeof AITest!=='undefined'&&!e.repeat)AITest.onKey?.(e);
		if(typeof AIStrategyMonitor!=='undefined')AIStrategyMonitor.onKey?.(e);
	};

	static setEnabled(value)
	{
		value=this.available&&!!value;
		if(value===this._enabled)return true;
		// Never strand a held boundary or interrupt a manual action or tournament.
		if(this.tournamentBusy||(!value&&this.gameScene&&(GameRunController.state!=='RUNNING'||
			players.some(p=>p.aiControl?.aiTestSingleStepUnit))))return false;
		this._enabled=value;
		if(value)
		{
			GameFlowWatchdog.setEnabled(true);
			if(typeof DevConsole!=='undefined')this.consoleView=DevConsole.attach();
			if(this.gameScene)this.attachInspection(this.gameScene);
		}
		else
		{
			this.detachInspection();
			this.resetTest();
			this.clearDebugFlags();
			this.consoleView?.dispose();this.consoleView=null;
			GameFlowWatchdog.setEnabled(false);GameFlowWatchdog.events=[];
		}
		this.menuScene?.playerSettingsMenu?.refreshTournament();
		console.info('Developer Tools: '+(value?'ON':'OFF'));
		return true;
	}

	static attachMenu(scene){this.menuScene=scene;}
	static detachMenu(scene){if(this.menuScene===scene)this.menuScene=null;}

	static attachGame(scene)
	{
		this.gameScene=scene;
		if(this.enabled)this.attachInspection(scene);
	}

	static detachGame(scene)
	{
		if(!scene||this.gameScene!==scene)return;
		this.detachInspection();
		this.gameScene=null;
	}

	static attachInspection(scene)
	{
		if(typeof AITraceRecorder!=='undefined')AITraceRecorder.attach?.(scene);
		if(!this.canInspect)return; // tournament has traces, not interactive tools
		if(typeof AIStrategyMonitor!=='undefined')AIStrategyMonitor.attach(scene);
		DevGameControl.attach();
	}

	static detachInspection()
	{
		if(typeof AIStrategyMonitor!=='undefined'&&AIStrategyMonitor.scene)AIStrategyMonitor.detach();
		if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.scene)AITraceRecorder.detach();
		DevGameControl.detach();
	}

	static clearDebugFlags()
	{
		if(typeof setHiddenDebugOverlay==='function')setHiddenDebugOverlay(false);
		if(typeof ScenarioEvents!=='undefined')ScenarioEvents.setDebug?.(false);
	}

	static resetTest()
	{
		if(typeof AITest==='undefined')return;
		AITest.clearGuardOverlay();
		Object.assign(AITest,{debugUnit:null,pickMode:null,draft:null,lastPlan:null,consumePointer:false,liveRefresh:false,
			guardOverlayMode:'none',guardOverlaySignature:null,pathGoal:null,geometryCache:null});
		if(AITest.menu)AITest.menu.style.display='none';
		if(AITest.status)AITest.status.style.display='none';
		if(typeof units!=='undefined')for(const u of units)
		{
			const ai=u?.aiControl;
			if(ai?.aiTestOverride){delete ai.aiTestOverride;ai.macroMove=null;}
		}
	}

	static resetMatch(){if(this.enabled)this.resetTest();}
	static refreshPause(){if(this.canInspect)DevGameControl.refresh();}
	static showObserverVisibility(){if(this.canInspect)DevGameControl.showObserverVisibility();}
	static restoreObserverVisibility(){DevGameControl.restoreVisibility();}
	static tickGame(scene)
	{
		if(!this.canInspect)return;
		if(typeof AITest!=='undefined'&&AITest.liveRefresh)AITest.tick();
		if(typeof AIStrategyMonitor!=='undefined')AIStrategyMonitor.tick(scene);
	}
	static handlePointer(scene,pointer)
	{
		return this.canInspect&&typeof AITest!=='undefined'&&(AITest.pickMode!=null||AITest.consumePointer)&&AITest.handlePointer(scene,pointer);
	}
	static finishGame(winner){if(this.enabled&&typeof AITraceRecorder!=='undefined'&&AITraceRecorder.active())AITraceRecorder.finish(winner);}

	static canRunTournament(settings){return this.enabled&&!this.tournamentActive&&typeof AITournamentRunner!=='undefined'&&AITournamentRunner.eligible(settings);}
	static openTournament(scene){if(this.canRunTournament(scene.playersMenu?.getPlayerSettings()||[]))AITournamentRunner.openSetup(scene);}
	static startTournament(options,directory)
	{
		if(!this.enabled)throw new Error('Developer Tools disabled');
		this.consoleView?.hide();this.resetTest();this.clearDebugFlags();
		return AITournamentRunner.start(options,directory);
	}
	static acceptsScene(data){return typeof AITournamentRunner==='undefined'||AITournamentRunner.accepts(data);}
	static sceneReady(data){return !this.tournamentActive||AITournamentRunner.sceneReady(data);}
	static onBoundary(){return this.tournamentActive&&AITournamentRunner.onBoundary();}
	static tickUI(){if(this.tournamentActive)AITournamentRunner.tick();return this.fastMode;}
	static onStall(snapshot){this.failTournament('watchdog: '+snapshot.reason,snapshot);}
	static failTournament(reason,snapshot){if(this.tournamentActive)AITournamentRunner.fail(reason,snapshot);}
}
