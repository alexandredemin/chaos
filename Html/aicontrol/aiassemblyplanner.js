// Spatial preparation for Graph S1 assaults. No tactical combat, no personal
// formation slots. Both MOVE_TO(radius) and HOLD use the SAME fixed cell mask.
class AIAssemblyPlanner
{
    constructor(ai,config=AI_GRAPH_S1_CONFIG){this.ai=ai;this.config=config;}
    key(x,y){return y*map.width+x;}
    xy(k){return[k%map.width,Math.floor(k/map.width)];}
    inside(x,y){return x>=0&&y>=0&&x<map.width&&y<map.height;}
	// Fixed strategic standoff, independent of the defender's planner and speed.
	wizardPositions(goal,graph,previous=[])
	{
		const positions=[];
		for(const player of players)
		{
			const wizard=player.wizard;
			if(player===this.ai.player||!wizard||wizard.died)continue;
			const target=goal.type==='ATTACK_WIZARD'&&wizard.id===(goal.target?.id??goal.targetId);
			const known=this.ai.isUnitKnown(wizard);
			const last=previous.find(p=>p.unitId===wizard.id);
			// An unseen wizard cannot reveal a new position through the assembly planner.
			if(!known&&!last)continue;
			const x=known?wizard.mapX:last.x,y=known?wizard.mapY:last.y;
			const zoneId=graph.cellZone?.[this.key(x,y)]||graph.areaZone?.[this.key(x,y)];
			if(target||zoneId===goal.zoneId)positions.push({unitId:wizard.id,x,y,zoneId});
		}
		return positions;
	}
	safe(x,y,wizards)
	{
		return wizards.every(w=>Math.max(Math.abs(x-w.x),Math.abs(y-w.y))>=this.config.assemblyMinWizardDistance);
	}
	areaSafe(area,wizards){return area.cells.every(k=>this.safe(...this.xy(k),wizards));}
    passable(x,y,group=[],targetZone=0,graph=null)
    {
        if(!this.inside(x,y)||graph&&graph.areaZone?.[this.key(x,y)]===targetZone)return false;
        if(wallsLayer.getTileAt(x,y)?.properties?.collides===true)return false;
        if(group.some(u=>AICellPolicy.assess(u,x,y).blocked))return false;
        for(const e of Entity.getEntitiesAtMap(x,y)||[])
            if(e.config?.name==='fire'||e.features?.entryDamage)return false;
        const occupant=getUnitAtMap(x,y);
        return !occupant||occupant.died||occupant.player===this.ai.player;
    }
    area(center,radius,group,targetZone,graph,wizards=[],diagnostic=null)
    {
        const [cx,cy]=center;
        const reject=reason=>{if(diagnostic)diagnostic.reason=reason;return null;};
        if(!this.safe(cx,cy,wizards))return reject('unsafe center');
        if(!this.passable(cx,cy,group,targetZone,graph))return reject('blocked center');
        const queue=[[cx,cy,0]],seen=new Set([this.key(cx,cy)]),cells=[];
        for(let i=0;i<queue.length;i++)
        {
            const [x,y,d]=queue[i];cells.push(this.key(x,y));
            if(d>=radius)continue;
            for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])
            {
                const nx=x+dx,ny=y+dy,k=this.key(nx,ny);
                if(seen.has(k)||!this.safe(nx,ny,wizards)||!this.passable(nx,ny,group,targetZone,graph))continue;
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
    path(unit,to)
    {
        return AIPathfinder.findPath(unit,[unit.mapX,unit.mapY],to,{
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
            if(group.some(u=>!this.path(u,entrancePos))){info.reason='entrance unreachable';continue;}
            const paths=group.map(u=>this.path(u,outsidePos));
            if(paths.some(p=>!p)){info.reason='outside unreachable';continue;}
            info.cost=paths.reduce((a,p)=>a+p.cost,0);
            info.paths=paths.map((p,i)=>({unitId:group[i].id,cost:p.cost,cells:p.cells.length}));
            approaches.push({entrance:entrancePos,outside:outsidePos,previousZone:fromTarget?edge.to:edge.from,
                paths,cost:info.cost,info});
        }
        approaches.sort((a,b)=>a.cost-b.cost);
        approaches.forEach((a,i)=>{a.info.rank=i+1;});
        return approaches;
    }
    // Weighted ETA to ANY usable cell of the assembly mask. A single reverse
    // multi-source Dijkstra per unit avoids one A* search per staging cell.
    eta(unit,area)
    {
        const sources=(area?.cells||[]).map(k=>this.xy(k)).filter(([x,y])=>!AICellPolicy.assess(unit,x,y).blocked);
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
    select(group,goal,graph,turn,wizards=this.wizardPositions(goal,graph))
    {
        const selection={turn,minWizardDistance:this.config.assemblyMinWizardDistance,wizards,
            approaches:[],candidates:[],result:null};
        const approaches=this.approach(group,goal,graph,selection.approaches);
        const test=(center,entry,mode,route)=>{
            const diagnostic={center,entrance:entry.entrance,mode};selection.candidates.push(diagnostic);
            const area=this.area(center,this.config.assemblyRadius,group,goal.zoneId,graph,wizards,diagnostic);
            if(!area)return null;
            const etas=group.map(u=>({unitId:u.id,eta:this.eta(u,area)}));
            diagnostic.etas=etas.map(e=>({...e,eta:Number.isFinite(e.eta)?e.eta:null}));
            if(etas.some(e=>!Number.isFinite(e.eta))){diagnostic.reason='unreachable assembly';return null;}
            diagnostic.reason='selected';selection.result='selected';
            return {...area,approachEntrance:entry.entrance,route,selectedTurn:turn,safetyWizards:wizards,selection};
        };
        if(!approaches.length)
        {
            // A one-zone map (or an army already inside the objective room)
            // needs no entrance: attack directly if a geometric path exists.
            const target=[goal.x,goal.y];
            const unreachable=!group.length||!group.every(u=>this.path(u,target));
            selection.result=unreachable?'objective unreachable':'no approach; direct ready check';
            return {unreachable,area:null,selection};
        }
        for(const entry of approaches)
        {
            entry.info.considered=true;
            // Prefer the previous (adjacent) topology zone, close to the gate.
            const previousZone=entry.previousZone;
            const candidates=[];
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
            for(const {x,y} of candidates)
            {
                const area=test([x,y],entry,'adjacent zone',entry.paths[0]?.cells||[]);
                if(area)return area;
            }
            // Search backward from the attack entrance along the available
            // actual routes. No fixed stop distance, narrow corridors rejected.
            const route=entry.paths.reduce((a,p)=>p.cells.length>a.length?p.cells:a,[]);
            const stops=[...route].reverse();
            for(let i=0;i<stops.length;i++)
            {
                const center=stops[i];
                const area=test(center,entry,'route',route);
                if(area)return area;
            }
        }
        selection.result='no suitable assembly; direct ready check';
        return {unreachable:false,area:null,selection};
    }
}
