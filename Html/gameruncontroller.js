//---------------------------- Safe turn-boundary game control ----------------------------

class GameRunController
{
	static scene = null;
	static state = 'RUNNING';
	static phase = 'inactive'; // boundary, turn, world, finished
	static turnToken = 0;
	static endTimer = null;
	static button = null;
	static visibility = [];

	static attach(scene)
	{
		this.detach();
		this.scene = scene;
		this.phase = 'boundary';
		this.button = document.createElement('button');
		this.button.type = 'button';
		Object.assign(this.button.style,{
			position:'fixed',top:'8px',left:'50%',transform:'translateX(-50%)',
			zIndex:'3000003',padding:'6px 12px',background:'#18202a',color:'#fff',
			border:'1px solid #8794a2',borderRadius:'4px',font:'13px monospace',cursor:'pointer'
		});
		this.button.onclick = () => {this.button?.blur();this.toggle();};
		document.body.appendChild(this.button);
		document.addEventListener('keydown',this.onKey);
		scene.events.once('shutdown',() => {if(this.scene===scene)this.detach();});
		this.refresh();
	}

	static detach()
	{
		this.restoreVisibility();
		this.cancelEndTimer();
		this.turnToken++;
		this.state = 'RUNNING';
		this.phase = 'inactive';
		document.removeEventListener('keydown',this.onKey);
		this.button?.remove();
		this.button = null;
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

	static onKey = e =>
	{
		if(e.key!=='F10'||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||
			['INPUT','SELECT','TEXTAREA'].includes(e.target?.tagName)||e.target?.isContentEditable||
			!GameRunController.canToggle())return;
		e.preventDefault();
		if(!e.repeat)GameRunController.toggle();
	};

	static canToggle()
	{
		return !(typeof AITournamentRunner!=='undefined'&&AITournamentRunner.active)&&this.scene!=null&&(this.state!=='RUNNING'||this.phase==='world'||
			(this.phase==='turn'&&players[playerInd]?.control===PlayerControl.computer));
	}

	static isPaused(){return this.state==='PAUSED';}

	static toggle()
	{
		if(!this.canToggle())return;
		if(this.state==='PAUSED')
		{
			this.restoreVisibility();
			this.state = 'RUNNING';
			this.scene.origDragPointX = this.scene.origDragPointY = null;
			GameFlowWatchdog.setPaused(false);
			this.refresh();
			startTurn(); // consumes the held boundary exactly once
			return;
		}
		this.state = this.state==='RUNNING'?'PAUSE_REQUESTED':'RUNNING';
		this.refresh();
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
			this.showObserverVisibility();
			GameFlowWatchdog.setPaused(true);
			this.refresh();
			return false;
		}
		this.phase = 'turn';
		this.turnToken++;
		this.refresh();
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
		this.refresh();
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
		this.refresh();
	}

	static refresh()
	{
		if(!this.button)return;
		this.button.style.display = this.state!=='RUNNING'&&this.canToggle()?'':'none';
		this.button.textContent = this.state==='PAUSED'?'PAUSE - resume (F10)':
			this.state==='PAUSE_REQUESTED'?'PAUSE REQUESTED - cancel (F10)':'';
		this.button.style.background = this.state==='RUNNING'?'#18202a':'#704819';
		this.button.title = this.state==='PAUSE_REQUESTED'?'Wait for the current turn and world phase to finish':'Pause or resume at a safe turn boundary';
	}

	// In an all-computer, no-fog fast game, inspect ordinary sprites only.
	// Keep hidden/invisible objects hidden and do not touch gameplay visibility flags.
	static showObserverVisibility()
	{
		if(gameSettings.showEnemyMoves||gameSettings.fogOfWar||players.some(p=>p.control===PlayerControl.human))return;
		for(const obj of [...units,...entities])
		{
			if(!obj.active||obj.died||obj.visible||isUnitInvisible(obj)||HiddenSystem.isHidden(obj))continue;
			this.visibility.push(obj);
			obj.visible = true;
		}
	}

	static restoreVisibility()
	{
		for(const obj of this.visibility)if(obj.active)obj.visible = false;
		this.visibility = [];
	}
}
