// Developer pause UI and temporary observer rendering. No turn scheduling here.
class DevGameControl
{
	static button=null;
	static visibility=[];

	static attach()
	{
		if(this.button)return;
		this.button = document.createElement('button');
		this.button.type = 'button';
		Object.assign(this.button.style,{
			position:'fixed',top:'8px',left:'50%',transform:'translateX(-50%)',
			zIndex:'3000003',padding:'6px 12px',background:'#18202a',color:'#fff',
			border:'1px solid #8794a2',borderRadius:'4px',font:'13px monospace',cursor:'pointer'
		});
		this.button.onclick = () => {this.button?.blur();GameRunController.toggle();};
		document.body.appendChild(this.button);
		this.refresh();
	}

	static detach()
	{
		this.restoreVisibility();this.button?.remove();this.button=null;
	}

	static refresh()
	{
		if(!this.button)return;
		this.button.style.display = GameRunController.state!=='RUNNING'&&GameRunController.canToggle()?'':'none';
		this.button.textContent = GameRunController.state==='PAUSED'?'PAUSE - resume (F10)':
			GameRunController.state==='PAUSE_REQUESTED'?'PAUSE REQUESTED - cancel (F10)':'';
		this.button.style.background = GameRunController.state==='RUNNING'?'#18202a':'#704819';
		this.button.title = GameRunController.state==='PAUSE_REQUESTED'?'Wait for the current turn and world phase to finish':'Pause or resume at a safe turn boundary';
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
