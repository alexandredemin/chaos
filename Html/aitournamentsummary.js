// Online aggregates by actual planner assignment, not by player slot.
class AITournamentSummary
{
	constructor(){this.planners=new Map();}

	entry(id)
	{
		if(!this.planners.has(id))this.planners.set(id,{samples:0,summoned:0,lost:0,rounds:new Map()});
		return this.planners.get(id);
	}

	add(row,points)
	{
		if(!['completed','draw'].includes(row.status)||!row.telemetry)return;
		const assignments=new Map(row.players.map(p=>[p.name,p.planner]));
		for(const p of row.telemetry.players)
		{
			if(!assignments.has(p.name)||!Number.isFinite(p.summonedStrength)||!Number.isFinite(p.lostStrength))continue;
			const e=this.entry(assignments.get(p.name));
			e.samples++;e.summoned+=p.summonedStrength;e.lost+=p.lostStrength;
		}
		for(const point of points||[])
		{
			if(point.partial)continue;
			const seen=new Set();
			for(const p of point.players)
			{
				if(!assignments.has(p.name)||!Number.isFinite(p.aliveStrength)||!Number.isFinite(p.lostStrength))continue;
				const id=assignments.get(p.name),e=this.entry(id);
				if(!e.rounds.has(point.round))e.rounds.set(point.round,{round:point.round,entries:0,games:0,army:0,losses:0});
				const r=e.rounds.get(point.round);
				r.entries++;r.army+=p.aliveStrength;r.losses+=p.lostStrength;
				if(!seen.has(id)){r.games++;seen.add(id);}
			}
		}
	}

	metrics(id)
	{
		const e=this.planners.get(id),n=e?.samples||0;
		return {telemetryEntries:n,averageSummonedStrength:n?e.summoned/n:null,averageLostStrength:n?e.lost/n:null};
	}

	dynamics()
	{
		return Object.fromEntries([...this.planners].map(([id,e])=>[id,[...e.rounds.values()].sort((a,b)=>a.round-b.round).map(r=>({
			round:r.round,entries:r.entries,games:r.games,averageArmyStrength:r.army/r.entries,averageCumulativeLosses:r.losses/r.entries
		}))]));
	}
}

// Render only once at the end; late rounds include only games that reached them.
class AITournamentSummaryView
{
	constructor(panel,summary,dynamics)
	{
		this.root=document.createElement('div');panel.appendChild(this.root);
		Object.assign(this.root.style,{marginTop:'12px',borderTop:'1px solid #596776',paddingTop:'10px'});
		this.label('Tournament summary','bold 16px monospace');
		const fmt=n=>n==null?'—':Number(n.toFixed(2)).toString();
		this.label('Average game length: '+fmt(summary.averageRounds)+' rounds');
		this.label('Win / loss / draw percentages (all valid entries)');
		const ids=Object.keys(summary.planners);
		this.series=ids.map((id,i)=>({id,name:AITournamentRunner.name(id),color:AITournamentTelemetryView.colors[i%AITournamentTelemetryView.colors.length],points:dynamics[id]||[]}));
		this.series.forEach(s=>{
			const p=summary.planners[s.id],pct=n=>n==null?'—':(100*n).toFixed(1)+'%';
			const line=this.label(s.name+': '+pct(p.winRate)+' / '+pct(p.lossRate)+' / '+pct(p.drawRate),'bold 13px monospace');
			line.style.color=s.color;
			this.label('Avg summoned strength: '+fmt(p.averageSummonedStrength)+' | Avg losses: '+fmt(p.averageLostStrength)+' (n='+p.telemetryEntries+')','12px monospace');
		});
		if(!this.series.some(s=>s.points.length)){this.label('No round telemetry for finished games.');return;}
		this.label('Only completed rounds; shorter games drop out of later averages.','12px monospace');
		this.chart('Average army strength','averageArmyStrength');
		this.chart('Average cumulative losses','averageCumulativeLosses');
	}

	label(value,font='13px monospace')
	{
		const el=document.createElement('div');el.textContent=value;
		Object.assign(el.style,{font,margin:'5px 0'});this.root.appendChild(el);return el;
	}

	chart(title,key)
	{
		this.label(title,'bold 14px monospace');
		const canvas=document.createElement('canvas');canvas.width=500;canvas.height=170;
		Object.assign(canvas.style,{width:'100%',display:'block',background:'#111820'});
		canvas.setAttribute?.('aria-label',title+' by round');this.root.appendChild(canvas);
		const caption=this.label('Hover over a round to see values and sample sizes.','12px monospace');
		const points=this.series.flatMap(s=>s.points),maxRound=Math.max(1,...points.map(p=>p.round)),maxValue=Math.max(1,...points.map(p=>p[key]));
		const g=canvas.getContext?.('2d');if(!g)return;
		const left=47,right=490,top=10,bottom=142;
		const x=r=>left+r/maxRound*(right-left),y=v=>bottom-v/maxValue*(bottom-top);
		const draw=round=>{
			g.clearRect(0,0,500,170);g.font='10px monospace';g.lineWidth=1;
			for(let i=0;i<=4;i++)
			{
				const v=maxValue*i/4,yy=y(v);g.strokeStyle='#344250';g.beginPath();g.moveTo(left,yy);g.lineTo(right,yy);g.stroke();
				g.fillStyle='#b9c5d0';g.fillText(Number(v.toFixed(1)).toString(),2,yy+3);
				const r=Math.round(maxRound*i/4);g.fillText(String(r),x(r)-5,bottom+13);
			}
			g.fillText('Round',left,bottom+24);
			for(const s of this.series)
			{
				g.strokeStyle=s.color;g.fillStyle=s.color;g.lineWidth=2;g.beginPath();
				s.points.forEach((p,i)=>{
					if(!i||p.round!==s.points[i-1].round+1)g.moveTo(x(p.round),y(p[key]));else g.lineTo(x(p.round),y(p[key]));
				});g.stroke();
				if(s.points.length===1){const p=s.points[0];g.fillRect(x(p.round)-2,y(p[key])-2,4,4);}
			}
			if(round!=null){g.strokeStyle='#b9c5d0';g.lineWidth=1;g.beginPath();g.moveTo(x(round),top);g.lineTo(x(round),bottom);g.stroke();}
		};
		draw(null);
		canvas.onpointermove=e=>{
			const bounds=canvas.getBoundingClientRect(),px=(e.clientX-bounds.left)*500/bounds.width;
			const r=Math.max(0,Math.min(maxRound,Math.round((px-left)/(right-left)*maxRound)));
			draw(r);
			caption.textContent='Round '+r+' | '+this.series.map(s=>{
				const p=s.points.find(a=>a.round===r);
				return s.name+': '+(p?Number(p[key].toFixed(2))+' ('+p.games+' games, '+p.entries+' entries)':'—');
			}).join(' | ');
		};
		canvas.onpointerleave=()=>{draw(null);caption.textContent='Hover over a round to see values and sample sizes.';};
	}
}
