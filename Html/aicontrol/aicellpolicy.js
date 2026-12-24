//---------------------------- Unit-aware AI cell traversal and defensive-slot policy ----------------------------
// One place to extend AI hazard and immunity rules. This is not a game movement
// restriction: human players can deliberately enter dangerous cells.
class AICellPolicy
{
    static damageType(entity)
    {
        // Fire is the only built-in on-entry damage entity today. Future entities
        // can declare features.entryDamage and features.entryDamageType without
        // changing any planner, navigation or defensive-slot code.
        if(entity?.config?.name==='fire')return 'fire';
        const damage=entity?.features?.entryDamage??entity?.config?.features?.entryDamage;
        if(!(damage===true||(Number.isFinite(damage)&&damage>0)))return null;
        return entity?.features?.entryDamageType??entity?.config?.features?.entryDamageType??'generic';
    }

    static immune(unit,type)
    {
        return unit?.features?.[type+'Immunity']===true;
    }

	// Runtime entities declare the capability; planners do not depend on entity names.
	static trapImmunity(entity)
	{
		return entity?.features?.movementTrapImmunity??entity?.config?.features?.movementTrapImmunity;
	}

	static isMovementTrap(entity,unit=null)
	{
		if((entity?.features?.movementTrap??entity?.config?.features?.movementTrap)!==true)return false;
		const immunity=this.trapImmunity(entity);
		return !immunity||!this.immune(unit,immunity);
	}

	static movementTrapSignature()
	{
		return entities.filter(e=>this.isMovementTrap(e)).map(e=>[e.mapX,e.mapY,this.trapImmunity(e)||''].join(':')).sort().join('|');
	}

	static slotAllowed(unit,x,y){return this.assess(unit,x,y).slotAllowed;}

    // Geometry/passability signature for cached mobility envelopes. Ordinary
    // passable items do not change movement; lock, hazard and trap changes do.
    static terrainSignature()
    {
        const revision=typeof MapVisualSystem!=='undefined'?MapVisualSystem.geometryRevision:0;
        const cells=[];
        for(const e of entities)
        {
            const f=e.features||{},lock=f.lock;
            const trap=this.isMovementTrap(e),damage=this.damageType(e);
            if(!trap&&!damage&&f.passable!==false&&f.containerType!=='tall'&&!lock?.locked)continue;
            cells.push([e.mapX,e.mapY,trap?this.trapImmunity(e)||'trap':'',damage||'',
                f.passable===false,f.containerType==='tall',lock?.locked?lock.type:'',lock?.locked?lock.keyId:'',lock?.locked?!!f.open:false].join(':'));
        }
        return revision+'#'+cells.sort().join('|');
    }

    // Only future-turn envelopes use recovered MOVE. Speed expires in onRecover.
    static nextTurnMove(unit)
    {
        const base=Math.max(0,unit.config?.features?.move??unit.features?.move??0);
        const speed=unit.states?.find(s=>s.name==='speed'&&s.data?.timeleft>1);
        return speed?base*Math.max(1,speed.data.multiplier||2):base;
    }

    static assess(unit,x,y)
    {
        const blocked=reason=>({blocked:true,reason,movePenalty:0,slotPenalty:0,movementTrap:false,slotAllowed:false});
        if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=map.width||y>=map.height)return blocked('bounds');
        const wall=wallsLayer.getTileAt(x,y);
        if(wall?.properties?.collides===true)return blocked('wall');
        let movePenalty=0,slotPenalty=0,movementTrap=false,reason=null;
        for(const entity of Entity.getEntitiesAtMap(x,y)||[])
        {
            // Collect all capabilities even if a different entity blocks entry.
            const trap=this.isMovementTrap(entity,unit);
            if(trap)movementTrap=true;
            const damageType=this.damageType(entity);
            if(damageType!=null&&!this.immune(unit,damageType))reason=reason||'entryDamage:'+damageType;
            if(typeof entity.canStepOn==='function'&&entity.canStepOn(unit)!==true)reason=reason||'entity';
            if(typeof entity.evaluateStep==='function')
            {
                const extra=entity.evaluateStep(unit);
                if(extra===false)reason=reason||'entity';
                else if(Number.isFinite(extra)||extra===Infinity)
                {
                    movePenalty+=Math.max(0,extra); // Route heuristic only.
                    if(trap)slotPenalty+=Math.max(0,extra)*.5;
                }
            }
            const explicit=entity.features?.aiSlotPenalty??entity.config?.features?.aiSlotPenalty;
            if(Number.isFinite(explicit))slotPenalty+=Math.max(0,explicit);
        }
        return{blocked:reason!=null,reason,movePenalty,slotPenalty,movementTrap,slotAllowed:reason==null&&!movementTrap};
    }

    // Both searches use the same directed legality; entry danger must not
    // prevent an actual occupant from escaping a hazardous/now-locked cell.
    static edgeInfo(unit,fx,fy,tx,ty,options)
    {
        if(Math.max(Math.abs(tx-fx),Math.abs(ty-fy))!==1)return null;
        const policyAt=options.policyAt||((x,y)=>this.assess(unit,x,y));
        const from=policyAt(fx,fy),to=policyAt(tx,ty);
        const actualDeparture=fx===unit.mapX&&fy===unit.mapY&&from.reason!=='wall'&&from.reason!=='bounds';
        if(to.blocked||from.blocked&&!actualDeparture)return null;
        if(options.canEnter&&options.canEnter(tx,ty)===false)return null;
        if(options.onEntity)
        {
            const list=options.entitiesAt?options.entitiesAt(tx,ty):Entity.getEntitiesAtMap(tx,ty)||[];
            if(list.some(e=>options.onEntity(e)===false))return null;
        }
        return{from,to};
    }

    // Real one-turn MOVE cost. No route/risk/occupancy penalty spends MOVE.
    // Occupied cells are forbidden unless a hypothetical caller explicitly
    // ignores occupants (threat/coverage); traffic is a separate action.
    static tacticalTransitionCost(unit,fx,fy,tx,ty,options={})
    {
        const edge=this.edgeInfo(unit,fx,fy,tx,ty,options);
        if(!edge||edge.from.movementTrap)return null;
        const occupant=options.occupantAt?options.occupantAt(tx,ty):getUnitAtMap(tx,ty);
        if(occupant&&occupant!==unit&&!occupant.died&&(!options.onUnit||options.onUnit(occupant)===false))return null;
        return 1;
    }

    // Weighted multi-turn route estimate: ordinary steps + departure delay
    // (e.g. escaping Web/Glue) + optional occupancy and destination risk.
    // A numeric evaluateStep is a heuristic, never a physical MOVE debit.
    static transitionCost(unit,fx,fy,tx,ty,options={})
    {
        const edge=this.edgeInfo(unit,fx,fy,tx,ty,options);
        if(!edge)return null;
        const move=Math.max(1,unit.config?.features?.move||1);
        let cost=1;
        if(!options.onEntity)cost+=Math.floor(edge.from.movePenalty+.5)*move;
        const occupant=options.occupantAt?options.occupantAt(tx,ty):getUnitAtMap(tx,ty,unit.player);
        if(occupant&&occupant!==unit&&!occupant.died)
        {
            if(options.occupantCost)
            {
                const extra=options.occupantCost(occupant,tx,ty);
                if(!Number.isFinite(extra)||extra<0)return null;
                cost+=extra;
            }
            else if(options.onUnit)
            {
                if(options.onUnit(occupant)===false)return null;
            }
            else cost+=(occupant.player===unit.player?move:(occupant.config?.features?.health||1)*move);
        }
        const penalty=Number(options.penaltyMap?.[ty]?.[tx]||0);
        const risk=options.riskPenalty?Number(options.riskPenalty(tx,ty,fx,fy)||0):0;
        if(!Number.isFinite(penalty)||!Number.isFinite(risk)||penalty<0||risk<0)return null;
        return Number.isFinite(cost+penalty+risk)?cost+penalty+risk:null;
    }
}
