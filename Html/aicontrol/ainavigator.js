//---------------------------- Global MOVE_TO navigation ----------------------------



class AIMoveToNavigator
{
	constructor(ai,config=AI_NAVIGATION_CONFIG)
	{
		this.ai=ai;
		this.config=config;
		this.turnNumber=0;
	}

	startTurn(){this.turnNumber++;}

	key(x,y){return y*map.width+x;}
	fullMove(unit){return Math.max(1,unit.config.features.move||1);}
	turnStamp()
	{
		return this.turnNumber+':'+(this.ai.guardCoordinator?.getGameTurnStamp?.()??'unknown');
	}

	// Shared A*: only this global MOVE_TO navigation supplies a risk penalty.
	// Physical waypoint distances and same-turn macro-MOVE remain risk-free.
	findPath(unit,from,to,riskWeight=0)
	{
		if(riskWeight>0)this.ai.threatSystem.syncDynamicBlockers();
		const danger=new Map(),width=map.width;
		return AIPathfinder.findPath(unit,from,to,{
			canEnter:(x,y)=>
				(x===to[0]&&y===to[1])||this.ai.canMacroMoveThroughCell(unit,x,y),
			occupantAt:(x,y)=>getUnitAtMap(x,y),
			occupantCost:(occupant,x,y)=>
				(x===to[0]&&y===to[1])?0:this.fullMove(unit),
			riskPenalty:riskWeight>0?(x,y)=>
			{
				const k=y*width+x;
				if(!danger.has(k))danger.set(k,Math.max(0,this.ai.threatSystem.getDangerAt(unit,x,y)));
				return riskWeight*danger.get(k);
			}:null
		});
	}

	physicalDistance(unit,from,to)
	{
		// Geometric multi-turn distance, not weighted route length or ETA.
		const route=AIPathfinder.findPath(unit,from,to,{
			canEnter:(x,y)=>(x===to[0]&&y===to[1])||this.ai.canMacroMoveThroughCell(unit,x,y),
			occupantAt:(x,y)=>getUnitAtMap(x,y),occupantCost:()=>0,onEntity:()=>true
		});
		return route?route.cost:Infinity;
	}

	riskWeight(profile)
	{
		const p=AI_TACTICAL_PROFILES[profile]||AI_TACTICAL_PROFILES.balanced;
		return this.config.riskScale*p.danger/Math.max(.01,p.goal);
	}

    // A radius MOVE_TO is a connected reachability region, not a geometric
    // shortcut through a wall. The assembly order may supply a frozen subset.
    areaCells(unit,order)
    {
        const goal=AIOrder.targetPos(order),state=AIOrder.state(order),radius=AIOrder.moveRadius(order);
        if(!goal)return[];
        const assembly=state.assemblyKey!=null;
        const eligible=([x,y])=>assembly?AICellPolicy.slotAllowed(unit,x,y):!AICellPolicy.assess(unit,x,y).blocked;
        if(!radius)return !assembly||eligible(goal)?[goal]:[];
        if(Array.isArray(state.allowedCells)&&state.allowedCells.length)
            return state.allowedCells.map(k=>Array.isArray(k)?k:[k%map.width,Math.floor(k/map.width)]).filter(eligible);
        const [cx,cy]=goal,seen=new Set([this.key(cx,cy)]),queue=[[cx,cy,0]],cells=[];
        for(let i=0;i<queue.length;i++)
        {
            const [x,y,d]=queue[i];
            if(x<0||y<0||x>=map.width||y>=map.height||AICellPolicy.assess(unit,x,y).blocked)continue;
            if(eligible([x,y]))cells.push([x,y]);if(d>=radius)continue;
            for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])
            {
                const nx=x+dx,ny=y+dy;
                if(nx<0||ny<0||nx>=map.width||ny>=map.height)continue;
                const k=this.key(nx,ny);if(seen.has(k))continue;
                seen.add(k);queue.push([nx,ny,d+1]);
            }
        }
        return cells;
    }
    reached(unit,order)
    {
        return this.areaCells(unit,order).some(([x,y])=>unit.mapX===x&&unit.mapY===y);
    }
    routeToArea(unit,order,profile)
    {
        const start=[unit.mapX,unit.mapY],radius=AIOrder.moveRadius(order),goal=AIOrder.targetPos(order);
        if(!radius)
        {
            if(!this.areaCells(unit,order).length)return null;
            const path=this.findPath(unit,start,goal,this.riskWeight(profile));
            return path?{route:path,finish:goal}:null;
        }
        const cells=this.areaCells(unit,order),risk=this.riskWeight(profile);
        let best=null;
        // Prefer the least costly legal entry, not the occupied or inaccessible center.
        for(const finish of cells)
        {
            const occupant=getUnitAtMap(finish[0],finish[1]);
            if(occupant&&occupant!==unit&&!occupant.died)continue;
            const route=this.findPath(unit,start,finish,risk);
            if(!route)continue;
            if(!best||route.cost<best.route.cost||route.cost===best.route.cost&&route.cells.length<best.route.cells.length)
                best={route,finish};
        }
        return best;
    }

	build(unit,order,profile)
	{
		const goal=AIOrder.targetPos(order),start=[unit.mapX,unit.mapY];
		if(!goal)return null;
		const selection=this.routeToArea(unit,order,profile);
        if(!selection)return null;
        const {route,finish}=selection;
		const stride=Math.max(1,Math.round(this.fullMove(unit)*this.config.waypointTurns));
		const waypoints=[];
		for(let i=stride-1;i<route.cells.length-1;i+=stride)
		{
			const [x,y]=route.cells[i];
			// Do not create an intermediate waypoint already within one ordinary turn.
			if(!waypoints.length&&this.physicalDistance(unit,start,[x,y])<this.fullMove(unit))continue;
			waypoints.push({x,y});
		}
		waypoints.push({x:finish[0],y:finish[1]});
		let from=start;
		for(const wp of waypoints)
		{
			wp.baseDistance=this.physicalDistance(unit,from,[wp.x,wp.y]);
			from=[wp.x,wp.y];
		}
		return{
			goal:[...goal],finish:[...finish],radius:AIOrder.moveRadius(order),areaVersion:AIOrder.state(order)?.areaVersion,profile,waypoints,index:0,turnStamp:this.turnStamp(),
			version:1,origin:start
		};
	}

	validSegments(unit,nav)
	{
		const points=nav.waypoints,begin=nav.index;
		for(let i=begin;i<points.length;i++)
		{
			const a=i===begin?[unit.mapX,unit.mapY]:[points[i-1].x,points[i-1].y];
			const b=[points[i].x,points[i].y],distance=this.physicalDistance(unit,a,b);
			if(!Number.isFinite(distance))return false;
			const baseline=points[i].baseDistance;
			// The unit can already be closer than the original segment start.
			if(!Number.isFinite(baseline)||distance>baseline*(1+this.config.detourTolerance)+1e-9)return false;
		}
		return true;
	}

	// Advance without standing on a waypoint. Rebuild the global route at intermediate waypoint changes.
	ensure(unit,order,profile)
	{
		if(!AIOrder.is(order,'move_to'))return null;
        if(this.reached(unit,order))return {waypoints:[{x:unit.mapX,y:unit.mapY}],index:0};
		const state=AIOrder.state(order),goal=AIOrder.targetPos(order);
		if(!goal||!Number.isInteger(goal[0])||!Number.isInteger(goal[1]))return null;
		let nav=state.navigation;
		const changed=!nav||!Array.isArray(nav.waypoints)||!nav.waypoints.length||
			nav.goal?.[0]!==goal[0]||nav.goal?.[1]!==goal[1]||nav.radius!==AIOrder.moveRadius(order)||nav.areaVersion!==state.areaVersion||nav.profile!==profile||
			(state.assemblyKey!=null&&!this.areaCells(unit,order).some(c=>c[0]===nav.finish?.[0]&&c[1]===nav.finish?.[1]));
		if(changed)
		{
			nav=this.build(unit,order,profile);state.navigation=nav;
		}
		if(!nav)return null;

		const last=nav.waypoints.length-1,stamp=this.turnStamp();
		if(nav.index<last)
		{
			const wp=nav.waypoints[nav.index],near=Math.max(Math.abs(unit.mapX-wp.x),Math.abs(unit.mapY-wp.y))<this.fullMove(unit);
			if(near&&this.physicalDistance(unit,[unit.mapX,unit.mapY],[wp.x,wp.y])<this.fullMove(unit))
			{
				// Rebuild from the actual position, retaining only the fixed strategic goal.
				const updated=this.build(unit,order,profile);
				if(!updated){state.navigation=null;return null;}
				state.navigation=updated;nav=updated;
			}
		}
		if(nav.turnStamp!==stamp)
		{
			if(!this.validSegments(unit,nav))
			{
				const updated=this.build(unit,order,profile);
				if(!updated){state.navigation=null;return null;}
				state.navigation=updated;nav=updated;
			}
			nav.turnStamp=stamp;
		}
		return nav;
	}

	goalFor(unit,order,profile)
	{
		const nav=this.ensure(unit,order,profile),wp=nav?.waypoints?.[nav.index];
		if(wp)return[wp.x,wp.y];
		const goal=AIOrder.targetPos(order);
		if(AIOrder.state(order)?.assemblyKey==null)return goal;
		// Preserve the tactical attack-on-blocker fallback when a legal area exists.
		const cells=this.areaCells(unit,order);
		if(cells.some(c=>c[0]===goal[0]&&c[1]===goal[1]))return goal;
		return cells.sort((a,b)=>Math.max(Math.abs(a[0]-goal[0]),Math.abs(a[1]-goal[1]))-
			Math.max(Math.abs(b[0]-goal[0]),Math.abs(b[1]-goal[1])))[0]||[unit.mapX,unit.mapY];
	}
}
