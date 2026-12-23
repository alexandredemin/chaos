// Spatial preparation for Graph S1 assaults. No tactical combat, no personal
// formation slots. Both MOVE_TO(radius) and HOLD use the SAME fixed cell mask.
class AIAssemblyPlanner
{
    constructor(ai,config=AI_GRAPH_S1_CONFIG){this.ai=ai;this.config=config;}
    key(x,y){return y*map.width+x;}
    xy(k){return[k%map.width,Math.floor(k/map.width)];}
    inside(x,y){return x>=0&&y>=0&&x<map.width&&y<map.height;}
	// Strategic safety uses known enemies only, not the defender's AI policy.
	wizardPositions(goal,graph,previous=[])
	{
		const positions=[];
		for(const player of players)
		{
			const wizard=player.wizard;
			if(player===this.ai.player||!wizard||wizard.died)continue;
			const known=this.ai.isUnitKnown(wizard),last=previous.find(p=>p.unitId===wizard.id);
			if(!known&&!last)continue;
			const x=known?wizard.mapX:last.x,y=known?wizard.mapY:last.y;
			const k=this.key(x,y),zoneId=graph.cellZone?.[k]||graph.areaZone?.[k];
			positions.push({unitId:wizard.id,x,y,zoneId});
		}
		return positions;
	}
	// Bounded, unweighted 8-neighbor distance through physical floor. Doors
	// count as potential passages; no unit speed, tactical cost or intercept model.
	nearEnemies(enemies)
	{
		const limit=this.config.assemblyMinEnemyDistance,near=new Map(),queue=[];
		if(limit<=0)return near;
		for(const e of enemies)if(this.inside(e.x,e.y))
		{
			const k=this.key(e.x,e.y);if(near.has(k))continue;
			const item={unitId:e.unitId,distance:0};near.set(k,item);queue.push([e.x,e.y,item]);
		}
		for(let i=0;i<queue.length;i++)
		{
			const [x,y,item]=queue[i];if(item.distance+1>=limit)continue;
			for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)
			{
				if(!dx&&!dy)continue;
				const nx=x+dx,ny=y+dy,k=this.key(nx,ny);
				if(!this.inside(nx,ny)||near.has(k)||wallsLayer.getTileAt(nx,ny)?.properties?.collides===true)continue;
				const next={unitId:item.unitId,distance:item.distance+1};near.set(k,next);queue.push([nx,ny,next]);
			}
		}
		return near;
	}
	safety(goal,graph,wizards=this.wizardPositions(goal,graph))
	{
		const enemies=units.filter(u=>u&&!u.died&&u.player!==this.ai.player&&u!==u.player?.wizard&&this.ai.isUnitKnown(u))
			.map(u=>({unitId:u.id,x:u.mapX,y:u.mapY,zoneId:graph.areaZone?.[this.key(u.mapX,u.mapY)]||0}));
		const all=[...enemies,...wizards.map(w=>({...w,zoneId:graph.areaZone?.[this.key(w.x,w.y)]||0}))];
		const hostile=new Map(),occupied=new Map();
		for(const e of all)
		{
			occupied.set(this.key(e.x,e.y),e.unitId);
			if(e.zoneId&&!hostile.has(e.zoneId))hostile.set(e.zoneId,e.unitId);
		}
		const generated=graph.mode!=='watershed';
		return {graph,goal,wizards,hostile,occupied,generated,near:this.nearEnemies(enemies),
			routeNear:generated?new Map():this.nearEnemies(all.filter(e=>e.zoneId!==goal.zoneId))};
	}
	unsafeCell(x,y,safety)
	{
		const {graph,wizards,hostile,generated,near}=safety,k=this.key(x,y),zoneId=graph.areaZone?.[k];
		const w=wizards.find(w=>Math.max(Math.abs(x-w.x),Math.abs(y-w.y))<this.config.assemblyMinWizardDistance);
		if(w)return {reason:'wizard too close',unitId:w.unitId,zoneId:w.zoneId,cell:[x,y]};
		if(generated&&hostile.has(zoneId))return {reason:'hostile room',unitId:hostile.get(zoneId),zoneId,cell:[x,y]};
		if(near.has(k))return {reason:'enemy too close',...near.get(k),zoneId,cell:[x,y]};
		return null;
	}
	safe(x,y,wizards,safety=null)
	{
		return safety?!this.unsafeCell(x,y,safety):wizards.every(w=>Math.max(Math.abs(x-w.x),Math.abs(y-w.y))>=this.config.assemblyMinWizardDistance);
	}
	areaSafe(area,wizards,safety=null){return area.cells.every(k=>this.safe(...this.xy(k),wizards,safety));}
	// Inspect the ordinary shortest path, never search for a safer detour.
	// The objective room may be entered only on the final attack segment.
	unsafeRoute(path,safety,allowTarget=false,combat=false,leaveTarget=false)
	{
		if(!path)return {reason:'unreachable route'};
		const {graph,goal,hostile,occupied,generated,routeNear}=safety;
		let inTarget=false,leaving=leaveTarget&&path.cells.length>0&&graph.areaZone?.[this.key(...path.cells[0])]===goal.zoneId;
		for(const [x,y] of path.cells)
		{
			const k=this.key(x,y),zoneId=graph.areaZone?.[k]||0;
			if(allowTarget&&(zoneId===goal.zoneId||x===goal.x&&y===goal.y)){inTarget=true;continue;}
			if(inTarget)return {reason:'route leaves objective room',zoneId,cell:[x,y]};
			if(leaving&&zoneId!==goal.zoneId)leaving=false;
			if(generated&&hostile.has(zoneId)&&!leaving)return {reason:'hostile room',unitId:hostile.get(zoneId),zoneId,cell:[x,y]};
			if(!combat&&occupied.has(k))return {reason:'enemy on route',unitId:occupied.get(k),zoneId,cell:[x,y]};
			if(!combat&&routeNear.has(k))return {reason:'enemy near route',...routeNear.get(k),zoneId,cell:[x,y]};
		}
		return null;
	}
    passable(x,y,group=[],targetZone=0,graph=null,allowTrap=false)
    {
        if(!this.inside(x,y)||graph&&graph.areaZone?.[this.key(x,y)]===targetZone)return false;
        if(wallsLayer.getTileAt(x,y)?.properties?.collides===true)return false;
        if(group.some(u=>{const p=AICellPolicy.assess(u,x,y);return p.blocked||!allowTrap&&!p.slotAllowed;}))return false;
        for(const e of Entity.getEntitiesAtMap(x,y)||[])
            if(e.config?.name==='fire'||e.features?.entryDamage)return false;
        const occupant=getUnitAtMap(x,y);
        return !occupant||occupant.died||occupant.player===this.ai.player||!this.ai.isUnitKnown(occupant);
    }
    // A frozen assembly mask may acquire traps later. Count only usable slots,
    // without changing the saved geometry or blocking the routes through it.
    slotCapacity(area,group)
    {
        return (area?.cells||[]).filter(k=>{const [x,y]=this.xy(k);return group.every(u=>AICellPolicy.slotAllowed(u,x,y));}).length;
    }
    area(center,radius,group,targetZone,graph,wizards=[],diagnostic=null,safety=null,zoneLimit=0)
    {
        const [cx,cy]=center;
        const reject=reason=>{if(diagnostic)diagnostic.reason=reason;return null;};
        if(zoneLimit&&graph.areaZone?.[this.key(cx,cy)]!==zoneLimit)return reject('outside preferred zone');
        if(!this.safe(cx,cy,wizards,safety)){if(diagnostic&&safety)diagnostic.unsafe=this.unsafeCell(cx,cy,safety);return reject('unsafe center');}
        if(!this.passable(cx,cy,group,targetZone,graph))return reject('blocked center');
        const queue=[[cx,cy,0]],seen=new Set([this.key(cx,cy)]),cells=[];
        for(let i=0;i<queue.length;i++)
        {
            const [x,y,d]=queue[i];cells.push(this.key(x,y));
            if(d>=radius)continue;
            for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])
            {
                const nx=x+dx,ny=y+dy,k=this.key(nx,ny);
                if(seen.has(k)||zoneLimit&&graph.areaZone?.[k]!==zoneLimit||!this.safe(nx,ny,wizards,safety)||!this.passable(nx,ny,group,targetZone,graph))continue;
                seen.add(k);queue.push([nx,ny,d+1]);
            }
        }
        const occupied=new Set(cells),side=this.config.minAssemblyOpenSquare;
        let spacious=false;
        for(const k of cells)
        {
            const [x,y]=this.xy(k);
            for(let oy=0;oy<side&&!spacious;oy++)for(let ox=0;ox<side&&!spacious;ox++)
            {
                const sx=x-ox,sy=y-oy;let ok=true;
                for(let yy=sy;yy<sy+side&&ok;yy++)for(let xx=sx;xx<sx+side;xx++)
                    if(!occupied.has(this.key(xx,yy))){ok=false;break;}
                if(ok)spacious=true;
            }
            if(spacious)break;
        }
        const required=group.length+Math.max(this.config.assemblyFreeCells,
            Math.ceil(group.length*this.config.assemblyFreeRatio));
        if(diagnostic)Object.assign(diagnostic,{capacity:cells.length,required,spacious});
        if(cells.length<required)return reject('insufficient capacity');
        if(!spacious)return reject('no open square');
        return {center:[cx,cy],radius,cells,capacity:cells.length,required};
    }
    // Physical strategic route ignoring temporary friendly-unit occupancy. All
    // steps nevertheless use the SAME movement policy and A* as normal MOVE_TO.
    path(unit,to,start=[unit.mapX,unit.mapY])
    {
        return AIPathfinder.findPath(unit,start,to,{
            canEnter:(x,y)=>wallsLayer.getTileAt(x,y)?.properties?.collides!==true,
            occupantAt:()=>null
        });
    }
    approach(group,goal,graph,diagnostics=null)
    {
        const edges=graph.connections.filter(e=>e.from===goal.zoneId||e.to===goal.zoneId);
        const approaches=[];
        for(const edge of edges)
        {
            const fromTarget=edge.from===goal.zoneId;
            const entrance=fromTarget?edge.gateA:edge.gateB;
            const outside=fromTarget?edge.gateB:edge.gateA;
            const point=p=>Array.isArray(p)?p:p&&[p.x,p.y];
            const entrancePos=point(entrance),outsidePos=point(outside);
            if(!entrancePos||!outsidePos)continue;
            // The approach gate must itself be reachable. Reaching the outer
            // tile alone is not sufficient when a locked wall blocks the entry.
            const info={entrance:entrancePos,outside:outsidePos,previousZone:fromTarget?edge.to:edge.from};
            if(diagnostics)diagnostics.push(info);
            const entrancePaths=group.map(u=>this.path(u,entrancePos));
            if(entrancePaths.some(p=>!p)){info.reason='entrance unreachable';continue;}
            const paths=group.map(u=>this.path(u,outsidePos));
            if(paths.some(p=>!p)){info.reason='outside unreachable';continue;}
            info.cost=paths.reduce((a,p)=>a+p.cost,0);
            info.paths=paths.map((p,i)=>({unitId:group[i].id,cost:p.cost,cells:p.cells.length}));
            approaches.push({entrance:entrancePos,outside:outsidePos,previousZone:fromTarget?edge.to:edge.from,
                paths,entrancePaths,cost:info.cost,info});
        }
        approaches.sort((a,b)=>a.cost-b.cost);
        approaches.forEach((a,i)=>{a.info.rank=i+1;});
        return approaches;
    }
    // Weighted ETA to ANY usable cell of the assembly mask. A single reverse
    // multi-source Dijkstra per unit avoids one A* search per staging cell.
    eta(unit,area)
    {
        const sources=(area?.cells||[]).map(k=>this.xy(k)).filter(([x,y])=>AICellPolicy.slotAllowed(unit,x,y));
        if(!sources.length)return Infinity;
        let cost=Infinity;
        if(typeof this.ai.getMultiSourceDistanceMap==='function')
        {
            const d=this.ai.getMultiSourceDistanceMap(unit,sources,{reverse:true,onUnit:()=>true}).distances;
            const value=d[unit.mapY]?.[unit.mapX];if(value>=0)cost=value;
        }
        else for(const target of sources)
        {
            const p=this.path(unit,target);if(p)cost=Math.min(cost,p.cost);
        }
        return Math.ceil(cost/Math.max(1,unit.config?.features?.move||1));
    }
    reachable(group,area){return group.every(u=>Number.isFinite(this.eta(u,area)));}
	// The same nearest-source distance map as ETA selects one ordinary route
	// to the mask. Only this route is checked; no safety-biased A* is run.
	pathToArea(unit,area)
	{
		const sources=area.cells.map(k=>this.xy(k)).filter(([x,y])=>AICellPolicy.slotAllowed(unit,x,y));
		if(!sources.length)return null;
		if(typeof this.ai.getMultiSourceDistanceMap==='function')
		{
			const d=this.ai.getMultiSourceDistanceMap(unit,sources,{reverse:true,onUnit:()=>true});
			const target=sources[d.nearestSource?.[unit.mapY]?.[unit.mapX]];
			return target?this.path(unit,target):null;
		}
		let best=null;
		for(const target of sources){const p=this.path(unit,target);if(p&&(!best||p.cost<best.cost))best=p;}
		return best;
	}
	// Initial recruits must reach the mask without contact; a formed group may fight.
	areaRouteIssue(unit,area,safety,combat=false,path=undefined)
	{
		const p=path===undefined?this.pathToArea(unit,area):path;
		const approach=p&&{...p,cells:[[unit.mapX,unit.mapY],...p.cells]};
		const issue=this.unsafeRoute(approach,safety,false,combat,!combat);
		if(issue)return issue;
		const start=p.cells.at(-1)||[unit.mapX,unit.mapY];
		const goal=safety.goal,entrance=area.approachEntrance;
		if(entrance)
		{
			const problem=this.unsafeRoute(this.path(unit,entrance,start),safety,true,true);
			if(problem)return problem;
		}
		if(Number.isInteger(goal.x)&&Number.isInteger(goal.y))
			return this.unsafeRoute(this.path(unit,[goal.x,goal.y],start),safety,true,true);
		return null;
	}
	// Project from the actual arrival cell (or the current cell if already arrived).
	remainingPath(unit,goal,area=null,includeApproach=false)
	{
		let start=[unit.mapX,unit.mapY],approach=[];
		if(area&&!area.cells.includes(this.key(...start)))
		{
			const p=this.pathToArea(unit,area);if(!p)return null;
			start=p.cells.at(-1)||start;approach=p.cells;
		}
		const rest=this.path(unit,[goal.x,goal.y],start);
		return rest&&includeApproach?{cells:[...approach,...rest.cells]}:rest;
	}
	// Expand only when the default diamond cannot physically fit the roster.
	groupRadius(group)
	{
		let radius=this.config.assemblyRadius;
		const required=group.length+Math.max(this.config.assemblyFreeCells,Math.ceil(group.length*this.config.assemblyFreeRatio));
		while(1+2*radius*(radius+1)<required)radius++;
		return radius;
	}
	// A new stage advances along an ordinary reference route, not a safety-biased detour.
	// All members must reach its mask and still have a legal continuation.
	nextAssembly(group,goal,graph,turn,origin,visited=[],wizards=this.wizardPositions(goal,graph),accept=null)
	{
		const step=this.config.regroupDistance,safety=this.safety(goal,graph,wizards);
		const routes=group.map(u=>({unit:u,path:this.path(u,[goal.x,goal.y],origin)}));
		if(!routes.length||routes.some(r=>!r.path))return {area:null,remainingDistance:null};
		const ref=routes.reduce((a,b)=>a.path.cells.length>=b.path.cells.length?a:b);
		const remainingDistance=ref.path.cells.length;
		if(remainingDistance<=step)return {area:null,remainingDistance};
		for(let i=step-1;i<remainingDistance-1;i++)
		{
			const center=ref.path.cells[i];
			if(visited.some(p=>p[0]===center[0]&&p[1]===center[1]))continue;
			const rest=this.path(ref.unit,[goal.x,goal.y],center);
			if(!rest||remainingDistance-rest.cells.length<step)continue;
			const area=this.area(center,this.groupRadius(group),group,goal.zoneId,graph,wizards,null,safety);
			if(!area||group.some(u=>this.areaRouteIssue(u,area,safety,true))||accept&&!accept(area))continue;
			return {area:{...area,route:ref.path.cells,selectedTurn:turn,safetyWizards:wizards},remainingDistance};
		}
		return {area:null,remainingDistance};
	}
	strength(group){return group.reduce((n,u)=>n+Math.max(0,AICombatValue.unitValue(u)),0);}
	// Reuse a formed HOLD group when its current room is a valid assembly area.
	preferredAssembly(group,goal,graph,turn,zoneId)
	{
		const zone=graph.zones.find(z=>z.id===zoneId);if(!zone||zoneId===goal.zoneId)return null;
		const safety=this.safety(goal,graph),centers=[[zone.x,zone.y],...group.filter(u=>graph.areaZone?.[this.key(u.mapX,u.mapY)]===zoneId).map(u=>[u.mapX,u.mapY])];
		let best=null,bestStrength=-1;
		for(const center of centers)
		{
			const area=this.area(center,Math.max(this.config.assemblyRadius,Math.ceil(Math.sqrt(zone.area))),group,goal.zoneId,graph,safety.wizards,null,safety,zoneId);
			if(!area)continue;
			const draft={...area,selectedTurn:turn,safetyWizards:safety.wizards,preferredHold:zoneId};
			if(group.some(u=>this.areaRouteIssue(u,draft,safety)))continue;
			const arrived=this.strength(group.filter(u=>area.cells.includes(this.key(u.mapX,u.mapY))));
			if(arrived>bestStrength){bestStrength=arrived;best=draft;}
		}
		if(!best)return null;
		return {...best,memberIds:group.map(u=>u.id),selection:{turn,result:'preferred HOLD assembly',memberIds:group.map(u=>u.id),safeStrength:this.strength(group),
            minWizardDistance:this.config.assemblyMinWizardDistance,minEnemyDistance:this.config.assemblyMinEnemyDistance,
            wizards:safety.wizards,hostileZones:[...safety.hostile.keys()],requiredStrength:goal.required,approaches:[],candidates:[],excluded:[]}};
	}

    select(group,goal,graph,turn,wizards=this.wizardPositions(goal,graph),allowUnderstrength=false)
    {
		const safety=this.safety(goal,graph,wizards),required=goal.required??this.strength(group);
        const selection={turn,minWizardDistance:this.config.assemblyMinWizardDistance,
			minEnemyDistance:this.config.assemblyMinEnemyDistance,wizards,hostileZones:[...safety.hostile.keys()],
            approaches:[],candidates:[],excluded:[],requiredStrength:required,result:null};
        const approaches=group.length?this.approach(group,goal,graph,selection.approaches):[];
		const fail=(reason,unsafe=true)=>{selection.result=reason;return {unreachable:!unsafe,unsafe,area:null,selection};};
		const prune=(members,issue,stage)=>members.filter(u=>{
			const problem=issue(u);if(!problem)return true;
			selection.excluded.push({memberId:u.id,strength:this.strength([u]),stage,...problem});return false;
		});
		const enough=members=>{
			selection.safeStrength=this.strength(members);selection.memberIds=members.map(u=>u.id);
			return members.length>0&&(selection.safeStrength>=required||allowUnderstrength&&members.length===group.length);
		};
		const direct=members=>{
			const target=[goal.x,goal.y],paths=members.map(u=>this.path(u,target));
			if(paths.some(p=>!p))return fail('objective unreachable',false);
			members=prune(members,u=>this.unsafeRoute(paths[members.indexOf(u)],safety,true,group.every(v=>graph.areaZone?.[this.key(v.mapX,v.mapY)]===goal.zoneId)),'direct route');
			if(!enough(members))return fail('insufficient safe force on direct route');
			selection.result='no suitable assembly; direct ready check';
			return {unreachable:false,area:null,memberIds:selection.memberIds,selection};
		};
        if(group.length&&group.every(u=>graph.areaZone?.[this.key(u.mapX,u.mapY)]===goal.zoneId))return direct(group);
        if(!approaches.length)
        {
			if(group.length&&(graph.zones.length===1||group.every(u=>graph.areaZone?.[this.key(u.mapX,u.mapY)]===goal.zoneId)))return direct(group);
			return fail('objective approach unreachable',false);
        }
        let rejected=null,geometryFallback=null;
        const remember=(reason)=>{
            const rejectedStrength=selection.safeStrength??0;
            if(!rejected||rejectedStrength>rejected.strength)rejected={reason,strength:rejectedStrength,excluded:selection.excluded.slice(),memberIds:selection.memberIds?.slice()};
        };
        for(const entry of approaches)
        {
            entry.info.considered=true;
			selection.excluded=[];
			let members=prune(group,u=>{
				const i=group.indexOf(u);
				const start=[u.mapX,u.mapY],path=entry.paths[i];
                // A member already inside the objective may leave it to rally; other hostile rooms remain forbidden.
                return this.unsafeRoute({...path,cells:[start,...path.cells]},safety,false,true,true)||
                    this.unsafeRoute(entry.entrancePaths[i],safety,true,true);
			},'approach');
			if(!enough(members)){remember('insufficient safe force on approach');continue;}
			const reference=members.reduce((a,u)=>entry.paths[group.indexOf(u)].cells.length>entry.paths[group.indexOf(a)].cells.length?u:a);
			const route=entry.paths[group.indexOf(reference)].cells;
			selection.referenceUnitId=reference.id;
			const isSafeCenter=([x,y])=>this.safe(x,y,wizards,safety)&&this.passable(x,y,members,goal.zoneId,graph);
			const hasSafeCell=route.some(isSafeCenter)||members.some(u=>isSafeCenter([u.mapX,u.mapY]));
			let safetyBlocked=false,routeBlocked=false,candidateIssues=null,bestRejected=null;
			const test=(center,mode)=>{
				const diagnostic={center,entrance:entry.entrance,mode};selection.candidates.push(diagnostic);
				const area=this.area(center,this.groupRadius(members),members,goal.zoneId,graph,wizards,diagnostic,safety);
				if(!area)
				{
					// Distinguish a safety rejection from a purely narrow corridor.
					if(!safetyBlocked&&this.area(center,this.groupRadius(members),members,goal.zoneId,graph))
					{diagnostic.safetyLimited=true;safetyBlocked=true;}
					return null;
				}
				const paths=members.map(u=>this.pathToArea(u,area));
				const etas=members.map((u,i)=>({unitId:u.id,eta:paths[i]?Math.ceil(paths[i].cost/Math.max(1,u.config?.features?.move||1)):null}));
				diagnostic.etas=etas;
				if(etas.some(e=>e.eta===null)){diagnostic.reason='unreachable assembly';return null;}
				const candidate={...area,approachEntrance:entry.entrance,route,selectedTurn:turn,safetyWizards:wizards};
                const issues=members.map((u,i)=>this.areaRouteIssue(u,candidate,safety,false,paths[i]));
                const accepted=members.filter((u,i)=>!issues[i]);
                if(!accepted.length||this.strength(accepted)<required&&!(allowUnderstrength&&accepted.length===group.length))
                {
                    diagnostic.reason='insufficient safe force to assembly';
                    diagnostic.excluded=members.flatMap((u,i)=>issues[i]?[{memberId:u.id,strength:this.strength([u]),stage:'assembly route',...issues[i]}]:[]);
                    diagnostic.safeStrength=this.strength(accepted);diagnostic.memberIds=accepted.map(u=>u.id);routeBlocked=true;
                    if(!bestRejected||diagnostic.safeStrength>bestRejected.safeStrength)bestRejected=diagnostic;
                    return null;
                }
                candidateIssues=new Map(members.map((u,i)=>[u,issues[i]]));
                diagnostic.reason='selected';return candidate;
			};
            const previousZone=entry.previousZone,candidates=[];
            for(let y=Math.max(0,entry.outside[1]-this.config.maxZoneAssemblyDistance);
                y<=Math.min(map.height-1,entry.outside[1]+this.config.maxZoneAssemblyDistance);y++)
                for(let x=Math.max(0,entry.outside[0]-this.config.maxZoneAssemblyDistance);
                    x<=Math.min(map.width-1,entry.outside[0]+this.config.maxZoneAssemblyDistance);x++)
                {
                    if(graph.areaZone?.[this.key(x,y)]!==previousZone||!previousZone)continue;
                    const d=Math.max(Math.abs(x-entry.outside[0]),Math.abs(y-entry.outside[1]));
                    if(d<=this.config.maxZoneAssemblyDistance)candidates.push({x,y,d});
                }
            candidates.sort((a,b)=>a.d-b.d);
			let area=null;
            for(const {x,y} of candidates){area=test([x,y],'adjacent zone');if(area)break;}
			if(!area)for(const center of [...route].reverse()){area=test(center,'route');if(area)break;}
			if(area)
			{
				members=prune(members,u=>candidateIssues.get(u),'assembly route');
				if(!enough(members))return fail('insufficient safe force to assembly');
				area.required=members.length+Math.max(this.config.assemblyFreeCells,Math.ceil(members.length*this.config.assemblyFreeRatio));
				// Keep the original search route in diagnostics; the exported route belongs to a retained member.
				area.route=members.map(u=>entry.paths[group.indexOf(u)].cells).reduce((a,p)=>p.length>a.length?p:a,[]);
				selection.result='selected';return {...area,memberIds:selection.memberIds,selection};
			}
			if(routeBlocked)
			{
				selection.excluded.push(...bestRejected.excluded);selection.safeStrength=bestRejected.safeStrength;selection.memberIds=bestRejected.memberIds;
				remember('insufficient safe force to assembly');continue;
			}
			if(safetyBlocked||!hasSafeCell){remember('no safe assembly');continue;}
			geometryFallback={members,excluded:selection.excluded.slice()};
        }
        // Do not turn a safety rejection into an unsafe direct fallback.
        if(rejected){Object.assign(selection,{excluded:rejected.excluded,safeStrength:rejected.strength,memberIds:rejected.memberIds});return fail(rejected.reason);}
        if(geometryFallback){selection.excluded=geometryFallback.excluded;return direct(geometryFallback.members);}
		return fail('no safe assembly');
    }
}
