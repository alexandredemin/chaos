//---------------------------- Safe turn-boundary game control ----------------------------

class GameRunController
{
	static scene = null;
	static state = 'RUNNING';
	static phase = 'inactive'; // boundary, turn, world, finished
	static turnToken = 0;
	static endTimer = null;

	static attach(scene)
	{
		this.detach();
		this.scene = scene;
		this.phase = 'boundary';
		DeveloperTools.attachGame(scene);
		scene.events.once('shutdown',() => {if(this.scene===scene)this.detach();});
		DeveloperTools.refreshPause();
	}

	static detach()
	{
		DeveloperTools.restoreObserverVisibility();
		this.cancelEndTimer();
		this.turnToken++;
		this.state = 'RUNNING';
		this.phase = 'inactive';
		DeveloperTools.detachGame(this.scene);
		// Invalidate outstanding guarded callbacks before releasing the old scene.
		if(this.scene)
		{
			for(const guard of Array.from(AsyncGuard.active)) guard.cancel();
			GameFlowWatchdog.endPhase();
			GameFlowWatchdog.waits.clear();
		}
		if(GameFlowWatchdog.paused) GameFlowWatchdog.setPaused(false);
		this.scene = null;
	}

	static canToggle()
	{
		return DeveloperTools.canInspect&&this.scene!=null&&(this.state!=='RUNNING'||this.phase==='world'||
			(this.phase==='turn'&&players[playerInd]?.control===PlayerControl.computer));
	}

	static isPaused(){return this.state==='PAUSED';}

	static toggle()
	{
		if(!this.canToggle())return;
		if(this.state==='PAUSED')
		{
			DeveloperTools.restoreObserverVisibility();
			this.state = 'RUNNING';
			this.scene.origDragPointX = this.scene.origDragPointY = null;
			GameFlowWatchdog.setPaused(false);
			DeveloperTools.refreshPause();
			startTurn(); // consumes the held boundary exactly once
			return;
		}
		this.state = this.state==='RUNNING'?'PAUSE_REQUESTED':'RUNNING';
		DeveloperTools.refreshPause();
	}

	// Called before autosave, round events, recovery or planning.
	static beginTurn()
	{
		if(this.phase!=='boundary'||this.isPaused())return false;
		if(this.state==='PAUSE_REQUESTED')
		{
			this.state = 'PAUSED';
			pointerBlocked = true;
			pointerPressed = false;
			hideArrows();
			cam.stopFollow();
			this.scene.origDragPointX = this.scene.origDragPointY = null;
			DeveloperTools.showObserverVisibility();
			GameFlowWatchdog.setPaused(true);
			DeveloperTools.refreshPause();
			return false;
		}
		this.phase = 'turn';
		this.turnToken++;
		DeveloperTools.refreshPause();
		return true;
	}

	// A scheduled end belongs to one turn and one scene, never the next game.
	static scheduleEndTurn()
	{
		if(this.phase!=='turn'||this.endTimer!=null)return;
		const token=this.turnToken,scene=this.scene;
		this.endTimer = setTimeout(() => {
			if(this.scene!==scene||this.turnToken!==token||this.phase!=='turn')return;
			this.endTimer = null;
			endTurn();
		},1);
	}

	static cancelEndTimer()
	{
		if(this.endTimer!=null)clearTimeout(this.endTimer);
		this.endTimer = null;
	}

	static endPlayerTurn()
	{
		if(this.phase!=='turn'||this.isPaused())return false;
		this.cancelEndTimer();
		this.phase = 'boundary';
		return true;
	}

	static beginWorld()
	{
		this.phase = 'world';
		DeveloperTools.refreshPause();
	}

	static endWorld()
	{
		if(this.phase!=='world')return false;
		this.phase = 'boundary';
		return true;
	}

	static finish()
	{
		this.cancelEndTimer();
		this.state = 'RUNNING';
		this.phase = 'finished';
		DeveloperTools.refreshPause();
	}

}
