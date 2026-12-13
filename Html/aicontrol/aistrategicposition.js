// S1.7.1: static geometry for position evaluation, separate from strategic zone IDs.
// Keep every physical entrance/corridor connection, including parallel passages.
class AIPositionGeometry
{
	static cache=new WeakMap();
	static get(graph)
	{
		let result=this.cache.get(graph);
		if(!result){result=new this(graph);this.cache.set(graph,result);}
		return result;
	}

	constructor(graph)
	{
		const {width:w,height:h,free,areaZone}=graph,N=w*h;
		if(!free||!areaZone||free.length!==N||areaZone.length!==N)throw Error('Position evaluator requires physical topology');
		this.graph=graph;this.nodes=[];this.edges=[];this.zoneNodes=new Map();this.representatives=new Map();
		this.cellNode=new Int32Array(N);this.cellNode.fill(-1);
		this.pointNode=new Int32Array(N);this.pointNode.fill(-1);
		const neighbors=(i,fn)=>{
			const x=i%w,y=(i/w)|0;
			if(x)fn(i-1);if(x+1<w)fn(i+1);if(y)fn(i-w);if(y+1<h)fn(i+w);
		};
		const add=i=>{
			if(this.cellNode[i]>=0)return this.cellNode[i];
			const id=this.nodes.length,z=areaZone[i];
			this.nodes.push({cell:i,zone:z});this.edges.push([]);this.cellNode[i]=id;
			if(z){if(!this.zoneNodes.has(z))this.zoneNodes.set(z,[]);this.zoneNodes.get(z).push(id);}
			return id;
		};
		const link=(a,b,cost)=>{this.edges[a].push({to:b,cost});this.edges[b].push({to:a,cost});};
		// One representative per physical room component; all corridor cells are exact nodes.
		const visited=new Uint8Array(N),anchors=new Map(graph.zones.map(z=>[z.id,z.y*w+z.x]));
		for(let i=0;i<N;i++)if(free[i]&&!visited[i])
		{
			const z=areaZone[i];if(!z){this.pointNode[i]=add(i);visited[i]=1;continue;}
			const cells=[i],portals=[];visited[i]=1;
			for(let q=0;q<cells.length;q++)
			{
				const k=cells[q];let boundary=false;
				neighbors(k,j=>{
					if(!free[j])return;
					if(areaZone[j]!==z){boundary=true;return;}
					if(!visited[j]){visited[j]=1;cells.push(j);}
				});
				if(boundary)portals.push(k);
			}
			const anchor=cells.includes(anchors.get(z))?anchors.get(z):i,rep=add(anchor);
			if(!this.representatives.has(z))this.representatives.set(z,[]);
			this.representatives.get(z).push(rep);
			for(const k of cells)this.pointNode[k]=rep;
			for(const k of portals)add(k);
		}
		// Exact intra-room distances between entrances and representatives, no
		// forced detour via room center. Distinct physical components stay distinct.
		const dist=new Int32Array(N),queue=new Int32Array(N);dist.fill(-1);
		for(const ids of this.zoneNodes.values())for(let p=0;p<ids.length;p++)
		{
			const a=ids[p],start=this.nodes[a].cell,z=this.nodes[a].zone;
			let head=0,tail=1;queue[0]=start;dist[start]=0;
			while(head<tail)
			{
				const i=queue[head++];neighbors(i,j=>{
					if(free[j]&&areaZone[j]===z&&dist[j]<0){dist[j]=dist[i]+1;queue[tail++]=j;}
				});
			}
			for(let q=p+1;q<ids.length;q++)
			{
				const b=ids[q],d=dist[this.nodes[b].cell];if(d>=0)link(a,b,d);
			}
			for(let q=0;q<tail;q++)dist[queue[q]]=-1;
		}
		for(let a=0;a<this.nodes.length;a++)neighbors(this.nodes[a].cell,j=>{
			const b=this.cellNode[j],z=this.nodes[a].zone;
			if(b>a&&(!z||areaZone[j]!==z))link(a,b,1);
		});
	}

	nodeAt(x,y)
	{
		const {width:w,height:h}=this.graph;
		return Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<w&&y<h?this.pointNode[y*w+x]:-1;
	}

	// Blocked targets are not entered; terminal nodes can be reached but not crossed.
	distances(sources,blockedZones=new Set(),blockedNodes=new Set(),terminalZones=new Set())
	{
		const d=new Float64Array(this.nodes.length);d.fill(Infinity);
		const heap=new AIDistanceMinHeap(),blocked=i=>blockedNodes.has(i)||blockedZones.has(this.nodes[i].zone);
		for(const i of sources)if(i>=0&&i<d.length&&!blocked(i)&&d[i]!==0){d[i]=0;heap.push({i,d:0});}
		while(heap.length)
		{
			const a=heap.pop();if(a.d!==d[a.i]||terminalZones.has(this.nodes[a.i].zone))continue;
			for(const e of this.edges[a.i])
			{
				const next=a.d+e.cost;if(blocked(e.to)||next>=d[e.to])continue;
				d[e.to]=next;heap.push({i:e.to,d:next});
			}
		}
		return d;
	}

	zoneDistance(d,z,boundary=false)
	{
		let best=Infinity;
		for(const i of (boundary?this.zoneNodes:this.representatives).get(z)||[])best=Math.min(best,d[i]);
		return best;
	}
}

// Pure snapshot evaluator. No unit references, orders, planner mutation or future combat simulation.
// Supply heldZones only after validating their actual/projected garrisons.
class AIStrategicPosition
{
	constructor(graph,{home,heldZones=[],enemies=[]},config=AI_STRATEGIC_POSITION_CONFIG)
	{
		this.geometry=AIPositionGeometry.get(graph);
		this.config={...AI_STRATEGIC_POSITION_CONFIG,...config,positionWeights:{...AI_STRATEGIC_POSITION_CONFIG.positionWeights,...config.positionWeights}};
		const c=this.config,weights=['safeTerritory','accessibleTerritory','offensivePosition','wizardSecurity'].map(k=>c.positionWeights[k]);
		if(weights.some(w=>!Number.isFinite(w)||w<0)||weights.reduce((a,b)=>a+b,0)<=0||
			![c.referenceMove,c.territoryDistanceTau,c.offensiveDistanceTau].every(v=>Number.isFinite(v)&&v>0)||
			![c.territoryBinaryWeight,c.territoryDistanceWeight,c.offensiveWizardWeight].every(v=>Number.isFinite(v)&&v>=0)||
			c.territoryBinaryWeight+c.territoryDistanceWeight<=0||c.offensiveWizardWeight>1)throw Error('Invalid position evaluation config');
		this.home=this.geometry.nodeAt(...(home||[]));
		if(this.home<0)throw Error('Position evaluator requires a living wizard on walkable terrain');
		const physical=this.geometry.distances([this.home]);
		// Fixed denominator across every hypothetical state; sealed islands do not add value.
		this.scope=graph.zones.map(z=>z.id).filter(z=>Number.isFinite(this.geometry.zoneDistance(physical,z)));
		this.scopeSet=new Set(this.scope);this.heldZones=[...new Set(heldZones)];
		const seen=new Set();this.enemies=[];
		for(const e of enemies)
		{
			const node=this.geometry.nodeAt(e.x,e.y);
			if(e.id==null||seen.has(e.id)||node<0||!Number.isFinite(physical[node]))continue;
			seen.add(e.id);this.enemies.push({id:e.id,node,zone:this.geometry.nodes[node].zone,wizard:e.wizard===true,
				strength:Number.isFinite(e.strength)?Math.max(0,e.strength):0});
		}
		const baseline=this.maps(this.heldZones,new Set());
		this.baselineProximity=this.enemies.map(e=>this.proximity(baseline.offensive[e.node],c.offensiveDistanceTau));
	}

	proximity(distance,tau){return Number.isFinite(distance)?1/(1+distance/this.config.referenceMove/tau):0;}
	mix(binary,continuous)
	{
		const c=this.config,b=c.territoryBinaryWeight,t=c.territoryDistanceWeight;
		return (b*binary+t*continuous)/(b+t);
	}

	maps(heldZones,removed,enemyNodes={})
	{
		const geo=this.geometry,active=this.enemies.filter(e=>!removed.has(e.id)).map(e=>{
			const node=enemyNodes[e.id];return Number.isInteger(node)&&geo.nodes[node]?{...e,node,zone:geo.nodes[node].zone}:e;
		});
		const hostile=new Set(active.filter(e=>e.zone).map(e=>e.zone));
		const corridor=new Set(active.filter(e=>!e.zone).map(e=>e.node));
		// An enemy already inside a room invalidates its barrier, even if HOLD was assigned.
		const held=new Set([...heldZones].filter(z=>this.scopeSet.has(z)&&!hostile.has(z)));
		const own=geo.distances([this.home],hostile,corridor);
		const enemy=geo.distances(active.map(e=>e.node),new Set(),new Set(),held);
		const bases=[this.home];
		for(const z of held)for(const i of geo.representatives.get(z)||[])if(Number.isFinite(own[i]))bases.push(i);
		// Physical distance for future offensive potential, not a promise of safe transit.
		return {held,hostile,own,enemy,offensive:geo.distances(bases)};
	}

	// Removed enemies are relative to the original snapshot, not to the previous call.
	evaluate({heldZones=this.heldZones,removedEnemyIds=[],enemyNodes={}}={})
	{
		const removed=new Set(removedEnemyIds),m=this.maps(heldZones,removed,enemyNodes),geo=this.geometry,c=this.config;
		let sb=0,sd=0,ab=0,ad=0;
		const eta=d=>Number.isFinite(d)?d/c.referenceMove:null;
		const zones=this.scope.map(zoneId=>{
			const own=geo.zoneDistance(m.own,zoneId),enemy=geo.zoneDistance(m.enemy,zoneId,true);
			const accessible=Number.isFinite(own),secure=!Number.isFinite(enemy);
			const access=this.proximity(own,c.territoryDistanceTau),security=1-this.proximity(enemy,c.territoryDistanceTau);
			sb+=Number(secure);sd+=security;ab+=Number(accessible);ad+=access;
			return {zoneId,held:m.held.has(zoneId),hostile:m.hostile.has(zoneId),ownETA:eta(own),enemyETA:eta(enemy),accessible,secure,
				accessibility:this.mix(Number(accessible),access),security:this.mix(Number(secure),security)};
		});
		const n=Math.max(1,zones.length),safeTerritory=this.mix(sb/n,sd/n),accessibleTerritory=this.mix(ab/n,ad/n);
		let wizard=0,wizardCount=0,army=0,armyStrength=0;
		for(let i=0;i<this.enemies.length;i++)
		{
			const e=this.enemies[i],node=enemyNodes[e.id],p=removed.has(e.id)?this.baselineProximity[i]:this.proximity(m.offensive[Number.isInteger(node)&&geo.nodes[node]?node:e.node],c.offensiveDistanceTau);
			if(e.wizard){wizard+=p;wizardCount++;}else{army+=p*e.strength;armyStrength+=e.strength;}
		}
		const offensiveWizard=wizardCount?wizard/wizardCount:0,offensiveArmy=armyStrength?army/armyStrength:0;
		const offensivePosition=wizardCount&&armyStrength?c.offensiveWizardWeight*offensiveWizard+(1-c.offensiveWizardWeight)*offensiveArmy:
			wizardCount?offensiveWizard:offensiveArmy;
		const homeZone=geo.nodes[this.home].zone,homeThreat=homeZone?geo.zoneDistance(m.enemy,homeZone,true):m.enemy[this.home];
		const wizardSecurity=this.mix(Number(!Number.isFinite(homeThreat)),1-this.proximity(homeThreat,c.territoryDistanceTau));
		const components={safeTerritory,accessibleTerritory,offensivePosition,wizardSecurity},w=c.positionWeights;
		const keys=Object.keys(components),sum=keys.reduce((s,k)=>s+w[k],0);
		const score=100*keys.reduce((s,k)=>s+w[k]*components[k],0)/sum;
		return {score,components,config:{...c,positionWeights:{...w}},zoneCount:zones.length,heldZones:[...m.held].sort((a,b)=>a-b),zones,
			territory:{safeBinary:sb/n,safeDistance:sd/n,accessibleBinary:ab/n,accessibleDistance:ad/n,safeCount:sb,accessibleCount:ab},
			offensive:{wizard:offensiveWizard,army:offensiveArmy},wizardEnemyETA:eta(homeThreat),
			knownEnemyCount:this.enemies.length,remainingEnemyCount:this.enemies.filter(e=>!removed.has(e.id)).length};
	}

	// State comparison for the next allocator. No risk/ETA/combat value is applied here.
	compare(transition={},future={})
	{
		const current=this.evaluate(),now=this.evaluate(transition),after=this.evaluate(future);
		return {current,transition:now,future:after,transitionDelta:now.score-current.score,
			futureDelta:after.score-current.score,gain:after.score-now.score};
	}
}
