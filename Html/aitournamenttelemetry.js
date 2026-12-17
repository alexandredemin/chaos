// Per-game observational metrics. No tactical planning and no dependency on detailed trace.
class AITournamentTelemetry
{
	constructor(number,participants,roster)
	{
		this.number=number;
		this.participants=participants.map(p=>({name:p.name,planner:p.planner}));
		this.counters=new Map(this.participants.map(p=>[p.name,{lostCount:0,lostStrength:0,summonedCount:0,summonedStrength:0,lastAttackRound:null,lastLossRound:null}]));
		this.points=[];
		this.lastAttackRound=null;
		this.lastLossRound=null;
		this.started=performance.now();
		this.lastSampleAt=this.started;
		this.deaths=new WeakSet();
		this.sample(roster,0);
		this.unsubscribe=[
			ScenarioEvents.on('unit_died',e=>this.onDeath(e)),
			ScenarioEvents.on('unit_summoned',e=>this.onSummon(e)),
			ScenarioEvents.on('combat_resolved',e=>this.onCombat(e))
		];
	}

	// AICombatValue uses summon cost where defined; fallback uses base features, not remaining HP.
	static strength(unit){return Math.max(0,AICombatValue.unitValue({config:unit.config,features:unit.config?.features})||0);}
	static wizard(unit){return unit?.config?.name==='wizard';}

	counter(player){return player&&!player.isIndependent?this.counters.get(player.name):null;}

	onDeath(event)
	{
		const unit=event.unit,c=this.counter(event.player||unit?.player);
		if(!unit||!c||this.deaths.has(unit))return;
		this.deaths.add(unit);
		c.lastLossRound=this.lastLossRound=ScenarioEvents.roundIndex;
		if(AITournamentTelemetry.wizard(unit))return;
		c.lostCount++;
		c.lostStrength+=AITournamentTelemetry.strength(unit);
	}

	onSummon(event)
	{
		const unit=event.unit,c=this.counter(event.player||unit?.player);
		if(!c||!unit||AITournamentTelemetry.wizard(unit))return;
		c.summonedCount++;
		c.summonedStrength+=AITournamentTelemetry.strength(unit);
	}

	onCombat(event)
	{
		const attacker=event.unit?.player,target=event.target?.player;
		if(!attacker||!target||attacker===target)return;
		const c=this.counter(attacker);
		if(c)c.lastAttackRound=ScenarioEvents.roundIndex;
		if(c||this.counter(target))this.lastAttackRound=ScenarioEvents.roundIndex;
	}

	// Round zero and every completed round (after world phase); an interrupted/final turn is partial.
	sample(roster,round,partial=false)
	{
		const last=this.points.at(-1);
		if(!partial&&last&&last.round>=round)return;
		const point={round,partial,players:this.participants.map(p=>{
			const player=roster.find(a=>!a.isIndependent&&a.name===p.name);
			let aliveCount=0,aliveStrength=0;
			for(const unit of player?.units||[])
			{
				if(unit.died||AITournamentTelemetry.wizard(unit))continue;
				aliveCount++;
				aliveStrength+=AITournamentTelemetry.strength(unit);
			}
			const wizard=player?.wizard;
			return {name:p.name,aliveCount,aliveStrength,...this.counters.get(p.name),wizardHP:wizard&&!wizard.died?Math.max(0,wizard.features.health):0};
		}),lastAttackRound:this.lastAttackRound,lastLossRound:this.lastLossRound};
		this.points.push(point);
		if(!partial)this.lastSampleAt=performance.now();
	}

	finish(roster,round,fullBoundary)
	{
		if(!fullBoundary)this.sample(roster,round,true);
		this.detach();
		return this.summary();
	}

	detach(){for(const off of this.unsubscribe||[])off();this.unsubscribe=[];}

	summary()
	{
		const initial=this.points[0],last=this.points.at(-1);
		return {strengthModel:'nominal_ai_combat_value',completedRound:this.points.at(-1)?.partial?this.points.at(-2)?.round??0:last.round,
			finalRound:last.round,partialRound:last.partial,lastAttackRound:last.lastAttackRound,lastLossRound:last.lastLossRound,
			players:last.players.map((p,i)=>({...p,initialCount:initial.players[i].aliveCount,initialStrength:initial.players[i].aliveStrength}))};
	}

	history(){return {game:this.number,strengthModel:'nominal_ai_combat_value',participants:this.participants,points:this.points};}
}

// Lightweight DOM/Canvas view, independent of Phaser scene rendering.
class AITournamentTelemetryView
{
	static colors=['#68b9ff','#ff997d','#8ad99c','#d9b2ff','#ffdb83'];

	constructor(panel)
	{
		this.lastDraw=-Infinity;
		this.root=document.createElement('div');
		Object.assign(this.root.style,{marginTop:'12px',borderTop:'1px solid #596776',paddingTop:'10px'});
		panel.appendChild(this.root);
		this.status=document.createElement('div');this.status.style.whiteSpace='pre-wrap';this.root.appendChild(this.status);
		this.legend=document.createElement('div');this.root.appendChild(this.legend);
		this.army=this.createChart('Army alive','alive');
		this.losses=this.createChart('Cumulative losses','lost');
	}

	createChart(title,key)
	{
		const row=document.createElement('div');Object.assign(row.style,{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:'9px'});
		const label=document.createElement('span');label.textContent=title;row.appendChild(label);
		const select=document.createElement('select');
		for(const value of ['Strength','Count'])
		{
			const option=document.createElement('option');option.value=value;option.textContent=value;select.appendChild(option);
		}
		select.value='Strength';row.appendChild(select);this.root.appendChild(row);
		const canvas=document.createElement('canvas');canvas.width=420;canvas.height=132;
		Object.assign(canvas.style,{width:'100%',display:'block',background:'#111820',borderRadius:'3px'});
		canvas.setAttribute?.('aria-label',title+' by round');this.root.appendChild(canvas);
		const chart={canvas,select,key};
		select.onchange=()=>{try{if(this.model)this.draw(chart,this.model);}catch(error){console.warn('Tournament chart failed:',error);}};
		return chart;
	}

	render(model,running,force=false)
	{
		const now=performance.now();
		if(!force&&now-this.lastDraw<250)return;
		this.lastDraw=now;this.model=model;
		if(!model)
		{
			this.status.textContent='Waiting for first game…';
			return;
		}
		const point=model.points.at(-1),summary=model.summary();
		const lastRound=summary.completedRound;
		const seconds=Math.max(.001,(now-model.started)/1000);
		const activity='Last attack: '+(model.lastAttackRound??'—')+' | Last death: '+(model.lastLossRound??'—');
		this.status.textContent='Game '+model.number+' | '+(point.partial?'Final partial round '+point.round:'Completed round '+lastRound)+'\n'+activity+
			(running?'\n'+(lastRound/seconds).toFixed(1)+' rounds/s | '+((now-model.lastSampleAt)/1000).toFixed(1)+'s since last full round':'');
		this.legend.textContent='';
		point.players.forEach((p,i)=>{
			const line=document.createElement('div');
			line.style.color=AITournamentTelemetryView.colors[i%AITournamentTelemetryView.colors.length];
			line.textContent=p.name+' / '+AITournamentRunner.name(model.participants[i].planner)+': HP '+p.wizardHP+
				' | Alive '+p.aliveCount+' ('+this.number(p.aliveStrength)+') | Lost '+p.lostCount+' ('+this.number(p.lostStrength)+') | Summoned '+p.summonedCount;
			Object.assign(line.style,{marginTop:'5px',fontSize:'12px'});this.legend.appendChild(line);
		});
		this.draw(this.army,model);this.draw(this.losses,model);
	}

	number(n){return Number(n.toFixed(2)).toString();}

	draw(chart,model)
	{
		const {canvas,select,key}=chart,g=canvas.getContext?.('2d');
		if(!g)return;
		const metric=key+select.value,points=model.points,lastPoint=points.at(-1);
		if(chart.model===model&&chart.point===lastPoint&&chart.metric===metric)return;
		Object.assign(chart,{model,point:lastPoint,metric});
		const left=35,right=canvas.width-10,top=10,bottom=canvas.height-22;
		const lastRound=Math.max(1,points.at(-1).round);
		let max=1;
		for(const point of points)for(const p of point.players)max=Math.max(max,p[metric]);
		// Round upper bound to readable integer tick marks.
		const step=Math.max(1,Math.ceil(max/3)),ceiling=step*3;
		const x=round=>left+(right-left)*round/lastRound,y=value=>bottom-(bottom-top)*value/ceiling;
		g.clearRect(0,0,canvas.width,canvas.height);g.font='11px monospace';g.fillStyle='#b8c5d2';
		g.lineWidth=1;g.strokeStyle='#344252';
		for(let i=0;i<=3;i++)
		{
			const value=step*i,py=y(value);
			g.beginPath();g.moveTo(left,py);g.lineTo(right,py);g.stroke();g.fillText(String(value),3,py+4);
		}
		for(const round of new Set([0,Math.floor(lastRound/2),lastRound]))
		{
			const label=String(round);
			g.fillText(label,Math.max(left-3,Math.min(right-label.length*7+4,x(round)-label.length*3)),bottom+15);
		}
		for(let i=0;i<model.participants.length;i++)
		{
			const color=AITournamentTelemetryView.colors[i%AITournamentTelemetryView.colors.length];
			g.strokeStyle=color;g.fillStyle=color;g.lineWidth=1.7;g.beginPath();
			points.forEach((p,j)=>{
				const px=x(p.round),py=y(p.players[i][metric]);
				if(j===0)g.moveTo(px,py);else g.lineTo(px,py);
			});
			g.stroke();
			const last=points.at(-1);g.beginPath();g.arc(x(last.round),y(last.players[i][metric]),2.8,0,Math.PI*2);g.fill();
		}
	}
}
