//---------------------------- AIControl class ----------------------------


class AIControl
{
    player = null;
    strategicPlanner = null;
    strategicPlannerId = null;
	availableUnits = null;
	passStage = 1;
	normalPassStages = AI_CONTROL_CONFIG.normalPassStages;
	maxPassStages = AI_CONTROL_CONFIG.maxPassStages;
	currentUnit = null;
	traffic = null;
	threats = null;
	distantThreats = null;
	detectedInvisibleUnits = null;
	invisibleMemoryTurns = AI_CONTROL_CONFIG.invisibleMemoryTurns;
	threatSystem = null;
	guardCoordinator = null;
	holdCoordinator = null;
	navigator = null;
	aiTestSingleStepUnit = null;
	tacticalPlannerOptions = {...AI_CONTROL_CONFIG.tacticalPlannerOptions};

    constructor(player)
    {
        this.player = player;
        this.traffic = new AITrafficController(this);
        this.detectedInvisibleUnits = new Map();
        this.threatSystem = new AIThreatSystem(this);
        this.guardCoordinator = new AIGuardCoordinator(this);
        this.holdCoordinator = new AIHoldCoordinator(this);
        this.navigator = new AIMoveToNavigator(this);
    }

	// Invisible units are known only after adjacent detection and remain remembered for a few future turns.
	isInvisibleUnit(unit)
	{
		if(typeof isUnitInvisible === 'function') return isUnitInvisible(unit);
		return unit != null && unit.features != null && unit.features.invisible === true;
	}

	isUnitKnown(unit)
	{
		if(unit == null || unit.died) return false;
		if(unit.player === this.player) return true;
		if(!this.isInvisibleUnit(unit))
		{
			this.detectedInvisibleUnits.delete(unit);
			return true;
		}
		return this.detectedInvisibleUnits.has(unit);
	}

	canStillAct(unit)
	{
		return unit != null && !unit.died && unit.features != null &&
			(unit.features.move > 0 || unit.features.abilityPoints > 0);
	}

	rememberInvisibleUnit(unit)
	{
		if(unit == null || unit.died || unit.player === this.player || !this.isInvisibleUnit(unit)) return false;
		const isNew = !this.detectedInvisibleUnits.has(unit);
		this.detectedInvisibleUnits.set(unit,this.invisibleMemoryTurns);
		if(isNew) console.log('AI detected invisible unit: ' + (unit.config ? unit.config.name : unit.id));
		return isNew;
	}

	updateInvisibleMemory()
	{
		for(const [unit,turns] of this.detectedInvisibleUnits)
		{
			if(unit == null || unit.died || !this.isInvisibleUnit(unit))
			{
				this.detectedInvisibleUnits.delete(unit);
				continue;
			}
			const nextTurns = turns - 1;
			if(nextTurns < 0) this.detectedInvisibleUnits.delete(unit);
			else this.detectedInvisibleUnits.set(unit,nextTurns);
		}
	}

	detectAdjacentInvisibleUnits(observer)
	{
		if(observer == null || observer.died) return false;
		let discovered = false;
		for(const target of units)
		{
			if(target == null || target.died || target.player === this.player || !this.isInvisibleUnit(target)) continue;
			const adjacent = typeof canSeeInvisibleUnit === 'function'
				? canSeeInvisibleUnit(observer,target)
				: Math.abs(observer.mapX-target.mapX) <= 1 && Math.abs(observer.mapY-target.mapY) <= 1;
			if(adjacent && this.rememberInvisibleUnit(target)) discovered = true;
		}
		return discovered;
	}

	detectAdjacentInvisibleUnitsForPlayer()
	{
		let discovered = false;
		for(const unit of this.player.units)
			if(this.detectAdjacentInvisibleUnits(unit)) discovered = true;
		return discovered;
	}

	// A new contact invalidates tactical choices. Strategic replanning preserves valid attack orders.
	replanAfterInvisibleDetection()
	{
		this.threatSystem.invalidateAll();
		this.computeEnemyAttackMaps();
		this.planning(true);
	}

	startTurn()
	{
        GameFlowWatchdog.beginPhase('ai_turn',{
            player:this.player ? this.player.name : null,
            independent:this.player ? this.player.isIndependent === true : false
        });

        if(this.player.units.length === 0)
		{
			GameRunController.scheduleEndTurn();
			return;
		}
		this.traffic.startTurn();
		this.navigator.startTurn();
		for(const unit of this.player.units) if(unit&&unit.aiControl)
		{
			unit.aiControl.macroMove=null;
			unit.aiControl.tacticalSpecialAction=null;
			this.resetMoveHistory(unit);
		}
		this.threatSystem.startTurn();
		this.guardCoordinator.startTurn(this.guardCoordinator.getGameTurnStamp());
		this.holdCoordinator.startTurn(this.holdCoordinator.getTurnStamp());
		this.updateInvisibleMemory();
		this.detectAdjacentInvisibleUnitsForPlayer();
		this.availableUnits = [];
		for(let i=this.player.units.length-1;i>=0;i--) this.availableUnits.push(this.player.units[i]);
		this.computeEnemyAttackMaps();
		this.planning(false);
		this.passStage = 1;
		this.currentUnit = null;
		this.pass(true);
	}

    finishAITestSingleStep(unit=null)
	{
		const testUnit=unit||this.aiTestSingleStepUnit;
		if(testUnit==null)return false;
		this.aiTestSingleStepUnit=null;
		if(testUnit.aiControl)
		{
			testUnit.aiControl.aiTestStopAfterAction=false;
			testUnit.aiControl.aiTestAbilityControl=false;
		}
		if(typeof AITest!=='undefined')AITest.onActionComplete(testUnit);
		return true;
	}

    pass(force=false)
	{
		if(this.aiTestSingleStepUnit!=null)
		{
			this.finishAITestSingleStep();
			return;
		}

        GameFlowWatchdog.touch('ai_pass',{
            player:this.player ? this.player.name : null,
            stage:this.passStage,
            available:this.availableUnits ? this.availableUnits.length : 0
        });

        if(!force && this.currentUnit != null && this.traffic.beforePass(this.currentUnit)) return;
		this.currentUnit = null;
		if(this.availableUnits.length > 0)
		{
			let unit = this.availableUnits.pop();
			if(!unit || unit.died)
			{
				this.pass(true);
				return;
			}
			this.currentUnit = unit;
			selectUnit(unit);
			this.step(unit);
			return;
		}
		if(this.passStage < this.maxPassStages)
		{
			this.passStage++;
			for(let i=this.player.units.length-1;i>=0;i--)
			{
				let unit = this.player.units[i];
				if(!unit || unit.died) continue;
				if(this.passStage <= this.normalPassStages)
				{
					if(unit.features.move > 0 || unit.features.abilityPoints > 0) this.availableUnits.push(unit);
				}
				else if(this.traffic.needsActivation(unit)) this.availableUnits.push(unit);
			}
			this.pass(true);
			return;
		}
		if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('tactics'))AITraceRecorder.finishTacticalTurn(this.player);
		GameRunController.scheduleEndTurn();
	}

    step(unit)
	{
        GameFlowWatchdog.touch('ai_step',{
            player:this.player ? this.player.name : null,
            unitId:unit ? unit.id : null,
            unit:unit && unit.config ? unit.config.name : null,
            stage:this.passStage,
            x:unit ? unit.mapX : null,
            y:unit ? unit.mapY : null
        });

		if(!unit.aiControl?.macroMove&&typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('tactics'))
			AITraceRecorder.completeTacticalAction(unit);
		if(unit.died)
		{
            this.clearMacroMove(unit);
            if(this.aiTestSingleStepUnit===unit) this.finishAITestSingleStep(unit);
            else this.pass(true);
			return;
		}

        // A newly detected invisible enemy is a real world-state change: abort the
        // current macro MOVE and let tactical planning react immediately.
		if(this.passStage <= this.normalPassStages && this.detectAdjacentInvisibleUnits(unit))
        {
            this.clearMacroMove(unit);
			this.replanAfterInvisibleDetection();
        }

		if(this.passStage > this.normalPassStages)
		{
			const handled = this.traffic.stepOnly(unit);
			if(handled !== true)
			{
				console.error('AI traffic step was not handled',{
					unitId:unit.id,
					unit:unit.config ? unit.config.name : null,
					stage:this.passStage,
					traffic:unit.aiTraffic
				});

				GameFlowWatchdog.touch('traffic_step_unhandled',{
					unitId:unit.id,
					unit:unit.config ? unit.config.name : null,
					stage:this.passStage
				});

				this.pass(true);
			}
			return;
		}

        if(this.traffic.beforeStep(unit)) return;

        // Finish an assembly MOVE_TO immediately after the actual physical step.
        // This hands the unit to HOLD before any further tactical planning.
        const currentOrder=this.getOrder(unit);
        if(AIOrder.is(currentOrder,'move_to')&&this.navigator.reached(unit,currentOrder))
        {
            if(this.completeMoveToOrder(unit,currentOrder))
                this.clearMacroMove(unit);
        }

        // Unit.onCallback() fires after every physical tile step. Keep following the
        // chosen A* route until the tactical MOVE macro-action reaches its endpoint.
        if(unit.aiControl && unit.aiControl.macroMove != null)
        {
            if(this.continueMacroMove(unit)) return;
        }

        // F7 means one tactical action, not one physical tile. For MOVE the action is
        // complete only after the macro destination was reached or the macro aborted.
        if(this.aiTestSingleStepUnit===unit || (unit.aiControl && unit.aiControl.aiTestStopAfterAction===true))
        {
			this.finishAITestSingleStep(unit);
            return;
        }

		if(unit.config.name === "wizard")
		{
			this.stepWizard(unit);
			return;
		}
		this.stepUnit(unit);
	}

    isGoalAchieved(unit)
    {
        const order=unit&&unit.aiControl?unit.aiControl.order:null,target=AIOrder.target(order);
        return AIOrder.is(order,'engage')&&target!=null&&target.died;
    }

    stepByPlan(unit)
    {
        //if(!unit.aiControl) unit.aiControl = {plan: null};
        //if(unit.aiControl && unit.aiControl.order && unit.aiControl.order == "intercept" && unit.aiControl.mainTarget != null && !unit.aiControl.mainTarget.died)
        if(this.isGoalAchieved(unit)){
            // Goal achieved, need to choose new goal
            console.log("goal achieved");
            unit.aiControl.plan = null;
            unit.aiControl.action = null;
            this.setMainTarget(unit,null,null,null,null);
        }
        if(!unit.aiControl.plan){
            unit.aiControl.action = null;
            let state = GameState.createFrom(units, entities, wallsLayer); 
            const target=AIOrder.target(unit.aiControl.order);
            if(target==null){this.pass();return;}
            const order = {type:"intercept",targetId:target.id};
            //const { sequence, score } = planBestTurn(state, unit.id, order);
            const startTime = performance.now();
            const { sequence, score } = planBestTurnMCTS(state, unit.id, order, 1000);
            const endTime = performance.now();
            unit.aiControl.plan = sequence;
            //+log
            console.log(unit.config.name + " " + order.type + " plan: " + sequence.map(a => a.getName()) + " time: " + (endTime - startTime).toFixed(2) + "ms");
            //-
        }
        if(unit.aiControl.action || (unit.aiControl.plan && unit.aiControl.plan.length > 0))
        {
            if(unit.aiControl.action == null) unit.aiControl.action = unit.aiControl.plan.shift();
            if(unit.aiControl.action)
            {
                const action = unit.aiControl.action;
                switch(action.typeName){
                    case "stop":
                    {
                        unit.aiControl.plan = null;
                        unit.aiControl.action = null;
                        this.pass();
                        break;
                    }
                    case "move":
                    {
                        let pos = null;
                        while(action.params.path.length > 0){
                            pos = action.params.path.shift();
                            if(pos.x !== unit.mapX || pos.y !== unit.mapY) break;
                        }
                        if(action.params.path.length === 0) unit.aiControl.action = null;
                        if(pos && !AICellPolicy.assess(unit,pos.x,pos.y).blocked && unit.canStepTo(pos.x-unit.mapX,pos.y-unit.mapY)){
                            unit.stepTo(pos.x,pos.y);
                        }
                        else{
                            unit.aiControl.plan = null;
                            unit.aiControl.action = null;
                            console.log("step failed");
                            this.step(unit);
                        }
                        break;
                    }
                    case "attack":
                    {
                        if(unit.canAtackTo(action.params.position.x-unit.mapX,action.params.position.y-unit.mapY)){
                            unit.atackTo(action.params.position.x,action.params.position.y);
                        }
                        else{
                            unit.aiControl.plan = null;
                            unit.aiControl.action = null;
                            console.log("attack failed");
                            this.step(unit);
                        }
                        unit.aiControl.action = null;
                        break;
                    }
                    case "fire": case "gas": case "jump":
                    {
                        unit.startAbility();
                        unit.aiControl.action = null;
                        break;
                    }
                }
            }
        }
        else{
            unit.aiControl.plan = null;
            unit.aiControl.action = null;
            this.pass();
        }
    }

	clearMacroMove(unit)
	{
		if(unit && unit.aiControl)
		{
			if(unit.aiControl.macroMove&&typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('tactics'))
				AITraceRecorder.completeMacroMove(unit,'macro ended before destination');
			unit.aiControl.macroMove = null;
		}
	}

	// Real movement history survives replanning and traffic passes until a committed action.
	moveHistory(unit)
	{
		const history=unit.aiControl?.moveHistory,key=unit.mapX+','+unit.mapY;
		return history?.has(key)?history:new Set([...(history||[]),key]);
	}

	resetMoveHistory(unit,action=null)
	{
		const ai=this.ensureUnitAIControl(unit);
		ai.moveHistory=new Set([unit.mapX+','+unit.mapY]);
		// Record real actions only, never hypothetical plans or spent AP alone.
		if(action&&action!=='jump')ai.tacticalSpecialAction=action;
	}

	recordPhysicalMove(unit,fromX,fromY,toX,toY)
	{
		const history=this.moveHistory(unit);
		history.add(fromX+','+fromY);history.add(toX+','+toY);
		this.ensureUnitAIControl(unit).moveHistory=history;
	}


	canMacroMoveThroughCell(unit,x,y)
	{
		// HOLD area defines strategic responsibility, not a physical movement boundary.
		if(AICellPolicy.assess(unit,x,y).blocked)return false;
		const occupant=getUnitAtMap(x,y);
		if(occupant==null||occupant===unit||occupant.died)return true;
		if(occupant.player!==unit.player)return false;
		return this.traffic.canRequestYield(occupant,this.getTrafficPriority(unit));
	}

	// Physical same-turn edge; movement traps can be entered but not left.
	macroMoveCellCost(unit,x,y,fromX=unit.mapX,fromY=unit.mapY)
	{
		return AICellPolicy.tacticalTransitionCost(unit,fromX,fromY,x,y);
	}

	findMacroMovePath(unit,target)
	{
		if(target==null)return null;
		const occupant=getUnitAtMap(target[0],target[1]);
		if(occupant&&occupant!==unit)return null;
		// A current-turn route cannot pass through a movement trap.
		const history=this.moveHistory(unit);
		const result=AIPathfinder.findPath(unit,[unit.mapX,unit.mapY],target,{
			maxSteps:Math.max(0,unit.features.move),maxCost:Math.max(0,unit.features.move),
			canEnter:(x,y)=>!history.has(x+','+y),
			occupantAt:(x,y)=>getUnitAtMap(x,y),
			transitionCost:(fx,fy,tx,ty,opts)=>AICellPolicy.tacticalTransitionCost(unit,fx,fy,tx,ty,opts)
		});
		return result?result.cells:null;
	}

	// Validate the full simulated route before dispatch, including all intermediate cells.
	validMacroMovePath(unit,target,path)
	{
		if(!path?.length||path.length>unit.features.move||path.at(-1).join(',')!==target?.join(','))return false;
		let x=unit.mapX,y=unit.mapY,cost=0;const visited=new Set(this.moveHistory(unit));
		for(const [nx,ny] of path)
		{
			const key=nx+','+ny;
			if(visited.has(key)||Math.max(Math.abs(nx-x),Math.abs(ny-y))!==1||AICellPolicy.assess(unit,x,y).movementTrap)return false;
			const edge=this.macroMoveCellCost(unit,nx,ny,x,y);
			if(edge==null||(cost+=edge)>unit.features.move)return false;
			visited.add(key);x=nx;y=ny;
		}
		const occupant=getUnitAtMap(x,y);
		return !occupant||occupant===unit||occupant.died;
	}

	startMacroMove(unit,target,plannedPath=null)
	{
		const ai=this.ensureUnitAIControl(unit);
		// Execute the same route as the simulated first action; recompute only if stale.
		const path=this.validMacroMovePath(unit,target,plannedPath)?plannedPath:this.findMacroMovePath(unit,target);
		if(path==null||path.length===0||path.length>unit.features.move)return false;
		ai.macroMove={target:[target[0],target[1]],path,pathIndex:0};
		return this.continueMacroMove(unit);
	}

	continueMacroMove(unit)
	{
		const ai=unit&&unit.aiControl,move=ai?ai.macroMove:null;
		if(move==null)return false;
		if(unit.died||unit.features.move<=0||AICellPolicy.assess(unit,unit.mapX,unit.mapY).movementTrap||(unit.mapX===move.target[0]&&unit.mapY===move.target[1]))
		{
			this.clearMacroMove(unit);
			return false;
		}

		let next=move.path[move.pathIndex]||null;
		const adjacent=next!=null&&Math.abs(next[0]-unit.mapX)<=1&&Math.abs(next[1]-unit.mapY)<=1;
		if(!adjacent||this.moveHistory(unit).has(next[0]+','+next[1]))
		{
			move.path=this.findMacroMovePath(unit,move.target);move.pathIndex=0;
            if(move.path!=null&&move.path.length>unit.features.move)move.path=null;
            next=move.path&&move.path[0];
		}
		if(next==null)
		{
			this.clearMacroMove(unit);
			return false;
		}

		const dx=next[0]-unit.mapX,dy=next[1]-unit.mapY;
		if(!AICellPolicy.assess(unit,next[0],next[1]).blocked&&unit.canStepTo(dx,dy))
		{
			move.pathIndex++;
			this.traffic.beforeNormalStep(unit,next);
			unit.stepTo(next[0],next[1]);
			return true;
		}

		const blocker=getUnitAtMap(next[0],next[1]);
		if(blocker!=null&&blocker.player===unit.player&&this.traffic.canRequestYield(blocker,this.getTrafficPriority(unit)))
		{
			this.traffic.onFriendlyBlock(unit,next,blocker);
			return true;
		}

		move.path=this.findMacroMovePath(unit,move.target);move.pathIndex=0;
        if(move.path!=null&&move.path.length>unit.features.move)move.path=null;
        next=move.path&&move.path[0];
		if(next!=null&&!AICellPolicy.assess(unit,next[0],next[1]).blocked&&unit.canStepTo(next[0]-unit.mapX,next[1]-unit.mapY))
		{
			move.pathIndex=1;
			this.traffic.beforeNormalStep(unit,next);
			unit.stepTo(next[0],next[1]);
			return true;
		}

		this.clearMacroMove(unit);
		return false;
	}

	stepToTarget(unit,target,dmap)
	{
		if(!dmap) dmap = this.getDistanceMap(unit,unit.mapX,unit.mapY);
		let cell = this.getOptimalStep(dmap,target,[unit.mapX,unit.mapY]);
		if(cell == null) return false;
		let dx = cell[0] - unit.mapX;
		let dy = cell[1] - unit.mapY;
		if(!AICellPolicy.assess(unit,cell[0],cell[1]).blocked&&unit.canStepTo(dx,dy))
		{
			this.traffic.beforeNormalStep(unit,cell);
			unit.stepTo(cell[0],cell[1]);
			return true;
		}
		if(unit.canAtackTo(dx,dy))
		{
			unit.atackTo(cell[0],cell[1]);
			return true;
		}
		const blocker = getUnitAtMap(cell[0],cell[1]);
		if(blocker != null && blocker.player === unit.player)
		{
			this.traffic.onFriendlyBlock(unit,cell,blocker);
			return true;
		}
		return false;
	}

    stepCommonUnit(unit,dmap)
    {
        if(!dmap) dmap = this.getDistanceMap(unit,unit.mapX,unit.mapY);
        let target = this.getNearestEnemyWizard(dmap,unit);
        if(target == null || dmap[target.mapY][target.mapX] > unit.features.move) {
            let trgUnits = this.getAvailableEnemies(dmap,unit,unit.features.move);
            if(trgUnits.length > 0) target = trgUnits[randomInt(0,trgUnits.length-1)];
        }
        if(target != null)
        {
            if (!this.stepToTarget(unit, [target.mapX, target.mapY], dmap)) return false;
        }
        else return false;
        return true;
    }

	usesStructuredOrders()
	{
		return true;
	}

	ensureUnitAIControl(unit)
	{
		if(!unit.aiControl)unit.aiControl={target:null,order:null};
		const ai=unit.aiControl;
		if(this.usesStructuredOrders()&&ai.order!=null&&typeof ai.order==='string')
		{
			ai.order=AIOrder.create(ai.order,ai.mainTarget||null,ai.mainTargetPos||null,{
				state:{threatTurns:ai.threatTurns??null,aggression:ai.agression??null}
			});
			delete ai.mainTarget;delete ai.mainTargetPos;delete ai.threatTurns;delete ai.agression;
		}
		return ai;
	}

	getOrder(unitOrAI)
	{
		const ai=unitOrAI&&unitOrAI.aiControl?this.ensureUnitAIControl(unitOrAI):unitOrAI;
		return ai?ai.order||null:null;
	}

	getOrderType(unitOrAI){return AIOrder.type(this.getOrder(unitOrAI));}
	getOrderTarget(unitOrAI){return AIOrder.target(this.getOrder(unitOrAI));}
	getOrderTargetPos(unitOrAI){return AIOrder.targetPos(this.getOrder(unitOrAI));}

	getAITestOverride(unit)
	{
		const ai=this.ensureUnitAIControl(unit),o=ai.aiTestOverride;
		return o&&o.enabled===true&&(typeof DeveloperTools==='undefined'||DeveloperTools.canInspect)?o:null;
	}

	getHoldTacticalGoal(unit,order)
	{
		const assignment=this.holdCoordinator.ensureAssignment(unit,order);
		const focus=AIOrder.state(order).areaMode==='assembly'?null:AIOrder.state(order).focusTarget;
		const area=this.holdCoordinator.getArea(order);
		if(focus&&!focus.died&&this.isUnitKnown(focus)&&area?.contains(focus.mapX,focus.mapY))
			return[focus.mapX,focus.mapY];
		return assignment?[assignment.x,assignment.y]:[unit.mapX,unit.mapY];
	}

	getTacticalGoalFromState(unit,state)
	{
		const order=state?state.order:null;
		if(AIOrder.is(order,'guard'))
		{
			const target=AIOrder.target(order);
			if(target!=null&&!target.died)
			{
				const assignment=this.guardCoordinator.ensureAssignment(unit,order);
				return assignment?[assignment.x,assignment.y]:[unit.mapX,unit.mapY];
			}
		}
		if(AIOrder.is(order,'hold'))return this.getHoldTacticalGoal(unit,order)||[unit.mapX,unit.mapY];
		if(AIOrder.is(order,'move_to'))
			return this.navigator.goalFor(unit,order,this.getTacticalProfile(unit,state))||[unit.mapX,unit.mapY];
		return AIOrder.goal(order)||[unit.mapX,unit.mapY];
	}

	getTrafficPriority(unit)
	{
		if(unit == null) return 0;
		if(unit === this.player.wizard)
		{
			const ents = Entity.getEntitiesAtMap(unit.mapX,unit.mapY);
			if(ents.some(ent => ent.config && ent.config.name === 'pentagram')) return 100;
			return 70;
		}
		const testOverride=this.getAITestOverride(unit);
		const order=testOverride ? testOverride.order : this.getOrder(unit);
		const type=AIOrder.type(order);
		if(order&&typeof order==='object'&&order.priority!=null)return order.priority;
		if(type==='engage')return AIOrder.reason(order)==='intercept'?80:60;
		if(type==='guard'||type==='hold')return 10;
		if(type==='move_to')return 40;
		return 40;
	}

	getCurrentMainGoal(unit)
	{
		const ai=this.ensureUnitAIControl(unit),order=ai.order;
		if(order==null)return null;
		const target=AIOrder.target(order);
		if(target!=null)
		{
			if(target.died||(!AIOrder.is(order,'guard')&&!this.isUnitKnown(target)))
			{
				this.setMainTarget(unit,null,null,null,null);
				return null;
			}
			if(AIOrder.is(order,'guard'))
			{
				const assignment=this.guardCoordinator.ensureAssignment(unit,order);
				return assignment?[assignment.x,assignment.y]:[unit.mapX,unit.mapY];
			}
		}
		if(AIOrder.is(order,'hold'))return this.getHoldTacticalGoal(unit,order);
		if(AIOrder.is(order,'move_to'))
			return this.navigator.goalFor(unit,order,this.getTacticalProfile(unit,ai));
		return AIOrder.goal(order);
	}

	chooseNewMainGoal(unit)
	{
		// Retarget inside a committed operation instead of returning to the wizard after a kill.
		if(['graph17','graph173b','graph174b'].includes(this.getStrategicPlannerName())&&this.getStrategicPlanner().resumeOrder(unit))return this.getCurrentMainGoal(unit);
		let mainGoal=null;
		if(unit.player.wizard&&!unit.player.wizard.died)
		{
			if(this.threats&&this.threats.length>0)this.chooseTargetThreat(unit,this.threats);
			if(this.getOrder(unit)==null)this.chooseGuardTarget(unit);
			mainGoal=this.getCurrentMainGoal(unit);
		}
		else
		{
			const dmap=this.getDistanceMap(unit,unit.mapX,unit.mapY),trgtWiz=this.getNearestEnemyWizard(dmap,unit);
			if(trgtWiz)
			{
				this.setEngageOrder(unit,trgtWiz,{reason:'attack'});
				mainGoal=[trgtWiz.mapX,trgtWiz.mapY];
			}
		}
		return mainGoal;
	}

	getMainGoal(unit)
	{
		this.ensureUnitAIControl(unit);
		let mainGoal=this.getCurrentMainGoal(unit);
		if(mainGoal==null)mainGoal=this.chooseNewMainGoal(unit);
		return mainGoal||[unit.mapX,unit.mapY];
	}

    getTacticalProfile(unit, aiState = null)
    {
        const ai=aiState||this.ensureUnitAIControl(unit),order=ai.order||null,type=AIOrder.type(order);
        const explicit=(order&&typeof order==='object'?order.profile:null)||(ai.profile&&ai.profile!=='auto'?ai.profile:null)||ai.tacticalProfile;
        if(explicit&&explicit!=='auto'&&AI_TACTICAL_PROFILES[explicit])return explicit;
        if(type==='engage'&&AIOrder.reason(order)==='intercept')
        {
            const state=AIOrder.state(order),turns=state?state.threatTurns:null;
            if(turns!=null&&turns<=1)return'critical';
            if(turns!=null&&turns<=2)return'aggressive';
            if(turns!=null&&turns<=3)return'balanced';
            return'cautious';
        }
		if(type==='hold')
		{
			const state=AIOrder.state(order);
			if(state?.graph17&&['HOLD_ZONE','REINFORCE_ZONE'].includes(state.graphGoalType)&&state.areaMode!=='assembly')return'balanced';
			return'cautious';
		}
		if(type==='guard')return'cautious';
        return'balanced';
    }

    stepUnit(unit)
    {
        const ai = this.ensureUnitAIControl(unit);
        ai.target = null;

        const testOverride=this.getAITestOverride(unit);
        const tacticalState=testOverride||ai;
        const mainGoal=testOverride?this.getTacticalGoalFromState(unit,testOverride):this.getMainGoal(unit);
        const profile=this.getTacticalProfile(unit,tacticalState);
        const order=tacticalState.order||null;
        const orderType=AIOrder.type(order);
        const strategicGoal=AIOrder.goal(order);
        if(orderType==='move_to'&&strategicGoal&&this.navigator.reached(unit,order))
        {
            if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('tactics'))AITraceRecorder.tactical(this,unit,order,mainGoal,profile,null,testOverride,'MOVE_TO reached');
            this.completeMoveToOrder(unit,order);
            console.log(unit.config.name+' MOVE_TO completed at '+unit.mapX+','+unit.mapY);
            if(this.aiTestSingleStepUnit===unit)this.finishAITestSingleStep(unit);
            else this.pass();
            return;
        }
        const traceTactics=typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('tactics');
        const planner=new AITurnPlanner(this,unit,mainGoal,{...this.tacticalPlannerOptions,profile,order,traceTactics});
        const result = planner.plan();
        const action = result.actions && result.actions.length ? result.actions[0] : null;
        const testTag=testOverride?' [TEST]':'';
        const traceDecisionId=traceTactics
            ?AITraceRecorder.tactical(this,unit,order,mainGoal,profile,result,testOverride,action?null:'no progressing tactical action'):null;

        if(action == null)
        {
            console.log(unit.config.name + ' ' + (orderType || 'none') + ' [' + profile + ']' + testTag + ' hold: no progressing tactical action');
            this.pass();
            return;
        }

        console.log(unit.config.name + ' ' + (orderType || 'none') + ' [' + profile + ']' + testTag + ' plan: ' + result.actions.map(a => a.label || a.type).join(' -> ') + ' score=' + result.score.toFixed(2));
        if(traceDecisionId!==null)this.executeTacticalAction(unit,action,{traceDecisionId});
        else this.executeTacticalAction(unit,action);
    }

    executeTacticalAction(unit,action,options={})
    {
        const singleStep = options.singleStep === true;
        const trace=typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('tactics');
        if(trace)AITraceRecorder.dispatch(unit,action,'attempt',null,options.traceDecisionId,singleStep);
        const fail = () => {
            if(trace)AITraceRecorder.dispatch(unit,action,'rejected','dispatch failed or unavailable',options.traceDecisionId,singleStep);
            if(singleStep)
            {
				this.finishAITestSingleStep(unit);
                return;
            }
            this.pass();
        };
        const retry = () => {if(singleStep)fail();else{if(trace)AITraceRecorder.dispatch(unit,action,'rejected','target invalid; replan',options.traceDecisionId,singleStep);this.step(unit);}};

        if(action == null)
        {
            fail();
            return;
        }

        switch(action.type)
        {
            case 'traffic_request':
            {
                const blocker=getUnitAtMap(action.to[0],action.to[1]);
                if(blocker&&blocker===action.blocker&&blocker.player===unit.player&&
                    this.traffic.canRequestYield(blocker,this.getTrafficPriority(unit)))
                    this.traffic.onFriendlyBlock(unit,action.to,blocker);
                else fail();
                return;
            }

            case 'move':
                if(!this.startMacroMove(unit,action.to,action.path)) fail();
                return;

            case 'escape':
                if(!AICellPolicy.assess(unit,unit.mapX,unit.mapY).movementTrap){retry();return;}
                if(action.via==='jump'&&!getUnitAtMap(...action.to)&&AIActionSafety.jumpAllowed(this,unit,action.to))
                {
                    unit.aiControl.action={typeName:'jump',params:{position:{x:action.to[0],y:action.to[1]}}};
                    if(!unit.startAbility('jump')){unit.aiControl.action=null;fail();}
                    return;
                }
                if(action.via==='move'&&Math.max(Math.abs(action.to[0]-unit.mapX),Math.abs(action.to[1]-unit.mapY))===1&&
                    !AICellPolicy.assess(unit,...action.to).blocked&&unit.canStepTo(action.to[0]-unit.mapX,action.to[1]-unit.mapY))
                {
                    unit.stepTo(...action.to);
                    return;
                }
                if(action.via==='attack'&&action.target&&!action.target.died&&Math.max(Math.abs(action.target.mapX-unit.mapX),Math.abs(action.target.mapY-unit.mapY))===1&&
                    this.isUnitKnown(action.target)&&unit.canAtackTo(action.target.mapX-unit.mapX,action.target.mapY-unit.mapY))
                {
                    unit.atackTo(action.target.mapX,action.target.mapY);
                    return;
                }
                fail();
                return;

            case 'attack':
                if(action.target && !action.target.died && unit.canAtackTo(action.target.mapX-unit.mapX,action.target.mapY-unit.mapY))
                {
                    unit.atackTo(action.target.mapX,action.target.mapY);
                    return;
                }
                retry();
                return;

            case 'fire':
                if(action.target == null || action.target.died || action.target.player===unit.player || !this.isUnitKnown(action.target))
                {
                    retry();
                    return;
                }
                unit.aiControl.action = {type:'fire',targetId:action.target.id};
                if(!unit.startAbility('fire')){unit.aiControl.action=null;fail();}
                return;

            case 'gas':
            {
                const score=new AIPlannerMatrixAdapter({ai:this,unit}).gasSetupWeight([unit.mapX,unit.mapY]);
                if(!(score>AI_MATRIX_EPS)){fail();return;}
                if(!unit.startAbility('gas')) fail();
                return;
            }

            case 'web':
                if(!unit.startAbility('web')) fail();
                else this.threatSystem.invalidateAll();
                return;

            case 'jump':
            {
                if(AICellPolicy.assess(unit,unit.mapX,unit.mapY).movementTrap||!AIActionSafety.jumpAllowed(this,unit,action.to)){fail();return;}
                unit.aiControl.action = {typeName:'jump',params:{position:{x:action.to[0],y:action.to[1]}}};
                if(!unit.startAbility('jump')){unit.aiControl.action=null;fail();}
                return;
            }
        }

        fail();
    }

    computeDistMatrix(unit,stepPlaces,goal,gDMap)
    {
        for(let place of stepPlaces) place.distWeight = 0;
        if(goal == null)return;
        if(gDMap == null) gDMap = this.getMultiSourceDistanceMap(unit,[goal],{reverse:true}).distances;
        const b=gDMap[unit.mapY]?.[unit.mapX]??-1;
        for(const place of stepPlaces)
        {
            const d=gDMap[place.cell[1]]?.[place.cell[0]]??-1;
            // Never reward the unreachable (-1) sentinel as a shorter route.
            place.distWeight=b<0?0:d<0?-Math.min(10,b):b-d;
        }
    }

    computeAtackMatrix(unit,stepPlaces,dmap)
    {
        for(const place of stepPlaces) place.atackWeight = 0;
        if(unit.features.attackPoints <= 0) return;
        const infected = unit.hasState('infected');
        for(const place of stepPlaces)
        {
            if(place.dist >= unit.features.move) continue;
            let bestAttack = 0, infectionValue = 0;
            for(const target of units)
            {
                if(target == null || target.died || target === unit) continue;
                if(Math.abs(target.mapX-place.cell[0])>1 || Math.abs(target.mapY-place.cell[1])>1) continue;
                if(target.player !== unit.player && !this.isUnitKnown(target)) continue;
                if(target.player !== unit.player)
                    bestAttack = Math.max(bestAttack,AICombatValue.expectedDamageValue(target,unit.features.strength||1));
                if(infected && InfectedState.canInfect(target))
                {
                    const value = AICombatValue.unitValue(target);
                    infectionValue += target.player === unit.player ? -value : value;
                }
            }
            place.atackWeight = bestAttack + infectionValue;
        }
    }

    computeGasMatrix(unit,stepPlaces)
    {
        if(!unit.config.abilities || unit.features.abilityPoints <= 0) return;
        const gas = Object.values(unit.config.abilities).find(a => a && a.type === 'gas');
        if(gas == null) return;
        const range = gas.config.range || 0, damage = gas.config.damage || 1;
        for(const place of stepPlaces)
        {
            place.gasWeight = 0;
            for(const target of units)
            {
                if(target == null || target.died || target === unit || target.features.gasImmunity) continue;
                if(target.player !== unit.player && !this.isUnitKnown(target)) continue;
                const dx=target.mapX-place.cell[0],dy=target.mapY-place.cell[1];
                if(dx*dx+dy*dy > range*range) continue;
                const value = AICombatValue.expectedDamageValue(target,damage);
                place.gasWeight += target.player === unit.player ? -value : value;
            }
        }
    }

    computeFireMatrix(unit,stepPlaces)
    {
        if(!unit.config.abilities || unit.features.abilityPoints <= 0) return;
        const fire = Object.values(unit.config.abilities).find(a => a && a.type === 'fire');
        if(fire == null) return;
        const range = fire.config.range || 0, damage = fire.config.damage || 1;
        for(const place of stepPlaces)
        {
            place.fireWeight = 0;
            for(const target of units)
            {
                if(target == null || target.died || target.player === unit.player || !this.isUnitKnown(target)) continue;
                const dx=target.mapX-place.cell[0],dy=target.mapY-place.cell[1];
                if(dx*dx+dy*dy > range*range) continue;
                if(!checkLineOfSight(place.cell[0],place.cell[1],target.mapX,target.mapY,null,null,u => u===unit ? true : false)) continue;
                place.fireWeight = Math.max(place.fireWeight,AICombatValue.expectedDamageValue(target,damage));
            }
        }
    }

    computeWebMatrix(unit,stepPlaces)
    {
        if(!unit.config.abilities || !unit.config.abilities.web)return;
        let wiz = unit.player.wizard;
        if(wiz != null) {
            if(!wiz.webPlan) wiz.webPlan = this.getWebPlanMap(wiz);
            let webPlan = wiz.webPlan;
            for (let i = 0; i < stepPlaces.length; i++)
            {
                let place = stepPlaces[i];
                place.webWeight = 0;
                for(let w of webPlan)if(place.cell[0] === w.cell[0] && place.cell[1] === w.cell[1])
                {
                    if(Entity.getEntityAtMap(w.cell[0], w.cell[1]) != null) continue;
                    if(this.checkWebCell(wiz,place.cell)) place.webWeight = 1.0/w.dist;
                    break;
                }
            }
        }
        else
        {
            for(let place of stepPlaces) place.webWeight = 0;
        }
    }
  
    computeDangerMatrix(unit,stepPlaces)
    {
        this.threatSystem.syncDynamicBlockers();
        for(const place of stepPlaces)
            place.dangerWeight = this.threatSystem.getDangerAt(unit,place.cell[0],place.cell[1]);
    }
  
    // Historical reachable-position footprint (not the active melee threat map).
    getAttackMap(unit, dmap=null)
    {
        if(dmap == null)dmap = this.getMultiSourceDistanceMap(unit,[[unit.mapX,unit.mapY]],{tacticalMove:true,maxDist:Math.max(0,unit.features.move)}).distances;
        let startCost = dmap[unit.mapY][unit.mapX];
        let attackMap = [];
        for(let i=0;i<map.height;i++) attackMap[i]=[];
        for(let i=0;i<map.height;i++)
            for(let j=0;j<map.width;j++)
                if(dmap[i][j] >=0 && dmap[i][j] <= startCost + unit.features.move) attackMap[i][j]=unit.features.strength;
                else attackMap[i][j]=0;
        return attackMap;
    }
  
    computeEnemyAttackMaps()
    {
        // Threat maps are built lazily per relevant enemy and cached in AIThreatSystem.
        this.threatSystem.syncDynamicBlockers();
    }

    stepWizard(unit)
    {
        if (unit.features.abilityPoints <= 0) {
            this.pass();
            return;
        }

        if (!unit.aiControl) {
            unit.aiControl = {
                pentagramCreated: false,
                spell: null,
                plannedSpell: null,
                spellFailed: false
            };
        }

        unit.aiControl.spell = null;

        if (unit.aiControl.spellFailed) {
            unit.aiControl.spellFailed = false;
            this.pass();
            return;
        }

        let state = GameState.createFrom(units, entities, wallsLayer); 
        const expectedIncome = state.getAvgManaIncome(unit.player.name);
        const currentUpkeep = state.getManaUpkeep(unit.player.name);

        //function checks "can we afford summon?"
        const canAffordSummon = (spellCfg) => {
            if (spellCfg.type !== 'summon') return true;
            const creatureCfg = unitConfigs[spellCfg.id];
            if (!creatureCfg || !creatureCfg.features) return true;
            const upkeep = creatureCfg.features.manaUpkeep || 0;
            if (upkeep === 0) return true;
            return (currentUpkeep + upkeep) + 0.5 <= expectedIncome;
        };
        
        let dmap = this.getDistanceMap(unit, unit.mapX, unit.mapY);
        let enemies = this.getAvailableEnemies(dmap, unit, 3);

        // List of allowed summon spells with correct upkeep
        const getAffordableSummonSpells = () => {
            const list = [];
            for (let spl of Object.keys(unit.abilities.conjure.config.spells)) {
                if(!spellConfigs[spl]) continue;
                if(spellConfigs[spl].type !== 'summon') continue;
                if(unit.abilities.conjure.config.spells[spl] === 0) continue;
                if (!canAffordSummon(spellConfigs[spl])) continue;
                list.push(spl);
            }
            return list;
        };

        let affordableSummons = getAffordableSummonSpells();
        // if enemys are near, try to summon something first
        if (enemies.length > 0 && affordableSummons.length > 0) {
            const affordableNow = affordableSummons.filter(spl => spellConfigs[spl].cost < unit.features.mana);
            if (affordableNow.length > 0) {
                const chosen = affordableNow[randomInt(0, affordableNow.length - 1)];
                unit.aiControl.plannedSpell = spellConfigs[chosen];
            }
        }
        // if no plan yet, try to plan pentagram or something else
        if (!unit.aiControl.plannedSpell) {
            if (!unit.aiControl.pentagramCreated && unit.abilities.conjure.config.spells['pentagram'] != 0 && randomInt(0, 1) === 1) {
                unit.aiControl.plannedSpell = spellConfigs['pentagram'];
            }
            else {
                // summon something random
                if (affordableSummons.length > 0) {
                    /*
                    if(unit.player.name === "player 1") {
                        if(affordableSummons.includes('demon')) unit.aiControl.plannedSpell = spellConfigs['demon'];
                        else if(unit.abilities.conjure.config.spells['pentagram'] != 0) unit.aiControl.plannedSpell = spellConfigs['pentagram'];
                        else {
                            this.pass();
                            return;
                        }
                    }
                    else {
                        const chosen = affordableSummons[randomInt(0, affordableSummons.length - 1)];
                        unit.aiControl.plannedSpell = spellConfigs[chosen];
                    }
                    */
                    const chosen = affordableSummons[randomInt(0, affordableSummons.length - 1)];
                    unit.aiControl.plannedSpell = spellConfigs[chosen];
                }
            }
        }
        if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('tactics'))AITraceRecorder.record('tactics','wizard_decision',()=>({unit:AITraceRecorder.unit(unit),
            plannedSpell:unit.aiControl.plannedSpell?.id??null,affordableSummons,expectedIncome,currentUpkeep,nearbyEnemies:enemies.length,
            canCast:!!unit.aiControl.plannedSpell&&unit.features.mana>=unit.aiControl.plannedSpell.cost}));
        // check if we can cast planned spell
        if (unit.aiControl.plannedSpell) {

            if (unit.features.mana >= unit.aiControl.plannedSpell.cost) {
                unit.aiControl.spell = unit.aiControl.plannedSpell;
                unit.startAbility(unit.abilities.conjure.type);
            }
            else {
                this.pass();
            }
        }
        else {
            // no spell planned, proceed as normal unit
            if (!this.stepCommonUnit(unit)) this.pass();
        }
    }

    onCastSpell(unit,result)
    {
        if(result)
        {
            if(unit.aiControl.plannedSpell.name === 'pentagram')
            {
                unit.aiControl.pentagramCreated = true;
            }
            unit.aiControl.plannedSpell = null;
        }
        else
        {
            unit.aiControl.spellFailed = true;
        }
    }

    selectSpell(unit)
    {
        if(unit.aiControl && unit.aiControl.spell)
        {
            return unit.aiControl.spell;
        }
        return null;
    }

    selectSummonPlace(unit, places)
    {
        let res = {};
        let i = randomInt(0,places.length-1);
        res.x = places[i][0];
        res.y = places[i][1];
        return res;
    }

    onFire(unit,res)
    {
        if(!res) unit.features.abilityPoints = 0;
    }

    selectFireTarget(unit,targets)
    {
        let res = null;
        if(unit.aiControl && unit.aiControl.action && unit.aiControl.action.type === "fire" && unit.aiControl.action.targetId){
            for(let trg of targets) if(trg.id === unit.aiControl.action.targetId && this.isUnitKnown(trg)){unit.aiControl.action=null;return trg;}
        }
        else{
            targets.forEach(trg => {
                if(!this.isUnitKnown(trg)) return;
                if(trg === trg.player.wizard) return trg;
                if(!res || AICombatValue.expectedDamageValue(trg,unit.config.abilities.fire.config.damage) > AICombatValue.expectedDamageValue(res,unit.config.abilities.fire.config.damage)) res = trg;
            });
        }
        return res;
    }

    selectRocketJumpTarget(unit)
    {
        if(unit.aiControl && unit.aiControl.action && unit.aiControl.action.typeName === "jump"){
            const pos = unit.aiControl.action.params.position;
            unit.aiControl.action = null;
            return pos;
        }
        return null;
    }

    getNearestEnemyWizard(dMap,unit)
    {
        let wiz = null;
        let dist = 999999999;
        players.forEach(pl => {
            if(pl !== unit.player && pl.wizard && this.isUnitKnown(pl.wizard))
            {
                if(dMap[pl.wizard.mapY][pl.wizard.mapX] > 0 && dMap[pl.wizard.mapY][pl.wizard.mapX] <= dist)
                {
                    //if(dMap[pl.wizard.mapY][pl.wizard.mapX] < dist || randomInt(0,1) === 1)
                    if(dMap[pl.wizard.mapY][pl.wizard.mapX] < dist)
                    {
                        dist = dMap[pl.wizard.mapY][pl.wizard.mapX];
                        wiz = pl.wizard;
                    }
                }
            }
        });
        return wiz;
    }

    getAvailableEnemies(dMap,unit,dist)
    {
        let startCost = dMap[unit.mapY][unit.mapX];
        let enemies = [];
        players.forEach(pl => {
            if (pl !== unit.player) {
                pl.units.forEach(unt => {
                    if(!this.isUnitKnown(unt)) return;
                    if(dMap[unt.mapY][unt.mapX] > 0 && dMap[unt.mapY][unt.mapX] <= startCost + dist) enemies.push(unt);
                });
            }
        });
        return enemies;
    }
  
    gePossibleEnemies(unit,stepPlaces)
    {
        let enemies = [];
        players.forEach(pl => {
            if (pl !== unit.player) {
                for(let enemy of pl.units)
                {
                    if(!this.isUnitKnown(enemy)) continue;
                    for(let place of stepPlaces)
                    {
                        let dX = Math.abs(place.cell[0] - enemy.mapX);
                        let dY = Math.abs(place.cell[1] - enemy.mapY);
                        if (dX * dX + dY * dY <= enemy.config.features.move * enemy.config.features.move)
                        {
                            enemies.push(enemy);
                            break;
                        }
                    }
                }
            }
        });
        return enemies;
    }
  
    getPenaltyMap(unit,aggressionFactor)
    {
        this.threatSystem.syncDynamicBlockers();
        const penaltyMap = [];
        for(let y=0;y<map.height;y++)
        {
            penaltyMap[y]=[];
            for(let x=0;x<map.width;x++) penaltyMap[y][x]=this.threatSystem.getDangerAt(unit,x,y);
        }
        return penaltyMap;
    }

    /* LEGACY DISTANCE MAP (kept temporarily for regression comparison).
     * The wavefront is NOT proper weighted Dijkstra: nodes may be frozen in a
     * breadth wave before their cheapest path is established. It also charged
     * entity penalties on entry, whereas Web/Glue pay their movement cost on EXIT.
     * To restore: uncomment this method and disable the active one below.
    getDistanceMap(unit,x,y,onEntity,onUnit,onCell,maxDist=0,penaltyMap=null)
    {
        let distMap = [];
        for(let i=0;i<map.height;i++) distMap[i]=[];
        for(let i=0;i<map.height;i++)
            for(let j=0;j<map.width;j++) distMap[i][j]=-1;
        let startCost = 0;
        let border = [[x,y,startCost]];
        distMap[y][x] = startCost;
        let cellInd = [];
        for(let i=0;i<map.height;i++) cellInd[i]=[];
        while(border.length > 0)
        {
            let border2 = [];
            for(let i=0;i<map.height;i++)
                for(let j=0;j<map.width;j++)
                    if(cellInd[i][j] >= 0) cellInd[i][j]=-1;
            for(let k=0;k<border.length;k++)
            {
                let cell = border[k];
                cellInd[cell[1]][cell[0]]=-10;
            }
            while(border.length > 0)
            {
                let cell = border.pop();
                for(let yy=cell[1]-1;yy<=cell[1]+1;yy++)
                    for(let xx=cell[0]-1;xx<=cell[0]+1;xx++)
                    {
                        if(xx<0 || xx>=map.width || yy<0 || yy>=map.height || (xx===cell[0] && yy===cell[1])) continue;
                        if(cellInd[yy][xx] < -1) continue;
                        let d = 1;
                        let wallTile = wallsLayer.getTileAt(xx,yy);
                        if(wallTile != null && wallTile.properties['collides'] === true) continue;
                        let unt = getUnitAtMap(xx,yy,unit.player);
                        if(unt != null && unt !== unit && unt.died == false)
                        {
                            if(onUnit)
                            {
                                if(onUnit(unt) === false) continue;
                            }
                            else
                            {
                                if(unt.player === unit.player) d += unit.config.features.move;
                                else d += unt.config.features.health*unit.config.features.move;
                            }
                        }
                        const policy=AICellPolicy.assess(unit,xx,yy);
                        if(policy.blocked)continue;
                        const cellEntities=Entity.getEntitiesAtMap(xx,yy)||[];
                        if(onEntity)
                        {
                            if(cellEntities.some(entity=>onEntity(entity)===false))continue;
                        }
                        else d+=Math.floor(policy.movePenalty+.5)*unit.config.features.move;
                        if(onCell && onCell([xx,yy]) === false) continue;
                        if(penaltyMap) d += penaltyMap[yy][xx];
                        if(distMap[yy][xx] > -1 && cell[2]+d >= distMap[yy][xx]) continue;
                        if(maxDist > 0 && cell[2]+d > startCost+maxDist) continue;
                        if(cellInd[yy][xx] >= 0)
                        {
                            border2[cellInd[yy][xx]][2]=cell[2]+d;
                        }
                        else
                        {
                            border2.push([xx,yy,cell[2]+d]);
                            cellInd[yy][xx]=border2.length-1;
                        }
                        distMap[yy][xx]=cell[2]+d;
                    }
            }
            border=border2;
        }
        return distMap;
    }
  
    */

    /**
     * getMultiSourceDistanceMap(unit, sources, options={})
     *
     * Generic, non-negative weighted Dijkstra over the 8-neighbor map.
     * `sources` is [[x,y],...] or [{x,y},...]. All sources start at distance 0.
     * Returns {distances, nearestSource}, 2D arrays with -1 for unreachable.
     * nearestSource[y][x] contains the INDEX of the closest initial source.
     *
     * CRITICAL EXIT-COST SEMANTICS: Web/Glue penalize LEAVING their cell.
     * `reverse:false` yields costs from sources TO every reachable cell;
     * `reverse:true` yields costs FROM each cell TO its nearest source.
     * In reverse mode relaxation current->neighbor charges the cost of
     * neighbor->current (including the policy at neighbor), not current->neighbor.
     * Use reverse mode for goal-distance gradients and approaching HOLD entrances.
     *
     * options:
     *   reverse (default false), maxDist (0=unlimited for routes, 0=zero for tactical), tacticalMove (physical MOVE),
     *   onEntity, onUnit,
     *   onCell, penaltyMap, riskPenalty(x,y,fromX,fromY),
     *   occupantAt(x,y), occupantCost(occupant,x,y),
     *   canEnter(x,y) (search-domain restriction).
     * Callbacks retain getDistanceMap's legacy API. When onEntity is supplied,
     * its predicate filters entities, and entity movement penalties are ignored
     * (as in the old method). AICellPolicy.blocked is ALWAYS enforced.
     * A search is a current-world snapshot. Recompute after major world changes.
     *
     * Complexity: O((V+E)log V) time / O(V) memory; E<=8V on this grid.
     */
    getMultiSourceDistanceMap(unit,sources,options={})
    {
        const width=map.width,height=map.height,size=width*height;
        const {reverse=false,maxDist=0,onEntity=null,onUnit=null,onCell=null,penaltyMap=null,canEnter=null,riskPenalty=null,occupantCost=null}=options;
        const limit=options.tacticalMove?Math.max(0,options.maxDist??unit.features.move??0):maxDist>0?maxDist:Infinity;
        const edgeCost=options.tacticalMove?AICellPolicy.tacticalTransitionCost:AICellPolicy.transitionCost;
        const dist=new Float64Array(size),sourceIndex=new Int32Array(size);
        dist.fill(Infinity);sourceIndex.fill(-1);
        const parents=options.trackParents?new Int32Array(size).fill(-1):null;
        const heap=new AIDistanceMinHeap();
        const toIndex=(x,y)=>y*width+x;
        const inBounds=(x,y)=>Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<width&&y<height;
        // Compute destination occupancy and source exit costs once per visited cell.
        const policies=new Map(),occupants=new Map(),entities=new Map();
        const policyAt=(x,y)=>
        {
            const k=toIndex(x,y);
            if(!policies.has(k))policies.set(k,AICellPolicy.assess(unit,x,y));
            return policies.get(k);
        };
        const entityAt=(x,y)=>
        {
            const k=toIndex(x,y);
            if(!entities.has(k))entities.set(k,Entity.getEntitiesAtMap(x,y)||[]);
            return entities.get(k);
        };
        const occupantAt=(x,y)=>
        {
            const k=toIndex(x,y);
            if(!occupants.has(k))occupants.set(k,options.occupantAt?options.occupantAt(x,y):getUnitAtMap(x,y,options.tacticalMove?null:unit.player));
            return occupants.get(k);
        };
        // Include the source even if it is currently occupied; normal candidate
        // validation applies when the search enters it from another cell.
        for(let i=0;i<sources.length;i++)
        {
            const s=sources[i],x=Array.isArray(s)?s[0]:s.x,y=Array.isArray(s)?s[1]:s.y;
            if(!inBounds(x,y)||(canEnter&&!canEnter(x,y)))continue;
            const k=toIndex(x,y);if(dist[k]===0)continue;
            dist[k]=0;sourceIndex[k]=i;heap.push({k,x,y,d:0});
        }
        while(heap.length)
        {
            const current=heap.pop(),k=current.k;
            if(current.d!==dist[k])continue;
            if(current.d>=limit)break;
            for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)
            {
                if(!dx&&!dy)continue;
                const nx=current.x+dx,ny=current.y+dy;
                if(!inBounds(nx,ny)||(canEnter&&!canEnter(nx,ny)))continue;
                const nk=toIndex(nx,ny);
                // In reverse search this corresponds to the REAL edge nx,ny -> current.
                const fromX=reverse?nx:current.x,fromY=reverse?ny:current.y;
                const destX=reverse?current.x:nx,destY=reverse?current.y:ny;
                if(onCell&&onCell([nx,ny])===false)continue;
                const edge=edgeCost.call(AICellPolicy,unit,fromX,fromY,destX,destY,{
                    policyAt,entitiesAt:entityAt,occupantAt,
                    onEntity,onUnit,penaltyMap,riskPenalty,canEnter,occupantCost
                });
                if(edge==null)continue;
                const nd=current.d+edge;
                if(nd>limit||nd>=dist[nk])continue;
                dist[nk]=nd;sourceIndex[nk]=sourceIndex[k];if(parents)parents[nk]=k;heap.push({k:nk,x:nx,y:ny,d:nd});
            }
        }
        const distances=[],nearestSource=[];
        for(let y=0;y<height;y++)
        {
            const row=[],src=[];for(let x=0;x<width;x++)
            {
                const k=toIndex(x,y);row.push(Number.isFinite(dist[k])?dist[k]:-1);src.push(sourceIndex[k]);
            }
            distances.push(row);nearestSource.push(src);
        }
        return {distances,nearestSource,parents};
    }

    /** Backwards-compatible single-source wrapper. For a GOAL map explicitly use
     * getMultiSourceDistanceMap(unit, [[goalX,goalY]], {reverse:true}).distances. */
    getDistanceMap(unit,x,y,onEntity,onUnit,onCell,maxDist=0,penaltyMap=null)
    {
        return this.getMultiSourceDistanceMap(unit,[[x,y]],
            {onEntity,onUnit,onCell,maxDist,penaltyMap}).distances;
    }

    getBaseCost(dMap,x,y)
    {
        let baseCost = dMap[y][x];
        for(let yy=y-1; yy<=y+1; yy++)
            for(let xx=x-1; xx<=x+1; xx++)
            {
                if((xx<0)||(xx>=map.width)||(yy<0)||(yy>=map.height)||((xx===x)&&(yy===y)))continue;
                if(dMap[yy][xx] < 0) continue;
                let c = dMap[yy][xx]+1;
                if(c < baseCost) baseCost = c;
            }
        return baseCost;
    }

    getOptimalStep(dMap,targetCell, startCell)
    {
        let dist = 999999999;
        let cell = [targetCell[0],targetCell[1]];
        while(true)
        {
            let cell2 = [cell[0],cell[1]];
            let dist2 = dist;
            for(let yy=cell[1]-1; yy<=cell[1]+1; yy++)
                for(let xx=cell[0]-1; xx<=cell[0]+1; xx++)
                {
                    if((xx<0)||(xx>=map.width)||(yy<0)||(yy>=map.height)||( (xx===cell[0])&&(yy===cell[1])))continue;
                    if(dMap[yy][xx] > -1)
                    {
                        if(dMap[yy][xx] < dist2 || (dMap[yy][xx] === dist2 && randomInt(0,1) === 1))
                        {
                            dist2 = dMap[yy][xx];
                            cell2 = [xx, yy];
                            if(cell2[0] == startCell[0] && cell2[1] == startCell[1]) return cell;
                        }
                    }
                }
            if(dist2 < dist)
            {
                cell = [cell2[0],cell2[1]];
                dist = dist2;
            }
            else return null;
        }
    }

    getAvailableCells(dMap,unit,bypassEntities,bypassUnits)
    {
        let startCost = dMap[unit.mapY][unit.mapX];
        let cells = [{cell:[unit.mapX,unit.mapY],dist:0}];
        let range = unit.features.move;
        for(let yy=unit.mapY-range; yy<=unit.mapY+range; yy++)
            for(let xx=unit.mapX-range; xx<=unit.mapX+range; xx++)
            {
                if((xx<0)||(xx>=map.width)||(yy<0)||(yy>=map.height)||( (xx===unit.mapX)&&(yy===unit.mapY)))continue;
                if(bypassEntities)
                {
                    if(Entity.getEntityAtMap(xx,yy) != null)continue;
                }
                if(bypassUnits)
                {
                    if(getUnitAtMap(xx,yy) != null)continue;
                }
                //if(dMap[yy][xx] > -1 && dMap[yy][xx] <= startCost + range) cells.push({cell:[xx,yy],dist:(dMap[yy][xx]-startCost)});
              if(dMap[yy][xx] > -1) cells.push({cell:[xx,yy],dist:(dMap[yy][xx]-startCost)});
            }
        return cells;
    }

    getWebPlanMap(wizard)
    {
        let res = [];
        const minR = 3;
        const maxR = 10;
        let r = maxR;
        for (let y = wizard.mapY - r; y <= wizard.mapY + r; y++) {
            for (let x = wizard.mapX - r; x <= wizard.mapX + r; x++) {
                if((x < 0) || (x >= map.width) || (y < 0) || (y >= map.height) || ((x === wizard.mapX) && (y === wizard.mapY))) continue;
                if(Entity.getEntityAtMap(x, y) != null) continue;
                let wallTile = wallsLayer.getTileAt(x, y);
                if (wallTile != null && wallTile.properties['collides'] === true) continue;
                let dX = Math.abs(x - wizard.mapX);
                let dY = Math.abs(y - wizard.mapY);
                let dr = dX*dX + dY*dY;
                if(dr > maxR * maxR) continue;
                if(dr <= minR * minR) continue;
                if (checkLineOfSight(wizard.mapX, wizard.mapY, x, y, null, null, function(){return true;}) === true) res.push({cell: [x, y], dist: dr});
            }
        }
        return res;
    }

    checkWebCell(wizard,cell)
    {
        let dMapBefore = this.getDistanceMap(wizard,wizard.mapX,wizard.mapY,function(ent){return false;},function(unt){return true;},null);
        let dMapAfter = this.getDistanceMap(wizard,wizard.mapX,wizard.mapY,function(ent){return false;},function(unt){return true;},function(c){
            return !(c[0] === cell[0] && c[1] === cell[1]);
        });
        for(let yy=cell[1]-1; yy<=cell[1]+1; yy++)
            for(let xx=cell[0]-1; xx<=cell[0]+1; xx++)
            {
                if((xx<0)||(xx>=map.width)||(yy<0)||(yy>=map.height)||( (xx===cell[0])&&(yy===cell[1])))continue;
                if(dMapBefore[yy][xx] > -1){
                    if(dMapAfter[yy][xx] < 0) return false;
                    if(dMapAfter[yy][xx] - dMapBefore[yy][xx] > 5) return false;
                }
            }
        return true;
    }
  
    chooseGuardTarget(unit)
    {
        const wizard=unit.player?unit.player.wizard:null;
        if(wizard!=null&&!wizard.died)this.setMainTarget(unit,wizard,null,"guard",2);
    }
  
    computeEnemiesInfo()
    {
        if(this.player.wizard){
            let maxDist = 10;
            let maxTurns = 3;
            for(let pl of players){
                if (pl == this.player)continue;
                if(pl.wizard == null || pl.wizard.died)continue;
                let closeUnits = [];
                let distantUnits = [];
                for(let unt of pl.units){
                    if(!this.isUnitKnown(unt)) continue;
                    if(Math.abs(unt.mapX - pl.wizard.mapX) <= maxDist && Math.abs(unt.mapY - pl.wizard.mapY) <= maxDist){                 
                        let dMap = this.getDistanceMap(unt,unt.mapX,unt.mapY);
                        let startCost = dMap[unt.mapY][unt.mapX];
                        let distToWiz = this.getBaseCost(dMap,pl.wizard.mapX,pl.wizard.mapY);
                        if(dMap[pl.wizard.mapY][pl.wizard.mapX] > 0 && distToWiz <= startCost + maxDist){
                            let turns = Math.ceil((distToWiz - startCost) / unt.config.features.move);
                            if(turns <= maxTurns){
                                closeUnits.push(unt);
                                continue;
                            }
                        }
                    }
                    distantUnits.push(unt);
                }
                if(!pl.Info) pl.Info = {sumStr: 0, closeStr: 0};
                let sumCloseStrength = 0;
                for(const unt of closeUnits) sumCloseStrength += AICombatValue.unitValue(unt);
                let sumDistantStrength = 0;
                for(const unt of distantUnits) sumDistantStrength += AICombatValue.unitValue(unt);
                pl.Info.sumStr = sumCloseStrength + sumDistantStrength;
                pl.Info.closeStr = sumCloseStrength;
            }
        }
    }
  
    getStrategicPlannerName()
    {
        return this.player?.strategicPlannerId||this.strategicPlannerId||'legacy';
    }

    // Kept for existing callers and IndependentAIControl's override.
    // The strategy instance belongs to this player, not to an individual unit.
    getStrategicPlanner()
    {
        const id=this.player?.strategicPlannerId||'legacy';
        if(!this.strategicPlanner||this.strategicPlannerId!==id)this.setStrategicPlanner(id);
        return this.strategicPlanner;
    }

    setStrategicPlanner(id,restoring=false)
    {
        // S1.6 and S1.7 use distinct operation state machines. Do not recover
        // one planner's graph orders as the other planner's committed operation.
        if(!restoring&&this.strategicPlannerId!==id&&(['graph17','graph173b','graph174b'].includes(id)||['graph17','graph173b','graph174b'].includes(this.strategicPlannerId)))
            for(const u of this.player?.units||[])if(u&&!u.died)
            {
                if(this.getOrder(u)?.state?.graphGoalKey)this.setOrder(u,null);
                if(u.aiControl)u.aiControl.graphAssignment=null;
            }
        const trace=typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('strategy');
        const oldId=trace?this.getStrategicPlannerName():null;
        const planner=AIStrategicPlannerRegistry.create(id,this);
        this.strategicPlanner=planner;
        this.strategicPlannerId=id;
        if(this.player)this.player.strategicPlannerId=id;
        if(trace)AITraceRecorder.record('strategy','planner_changed',()=>({player:AITraceRecorder.player(this.player),from:oldId,to:id}));
        return planner;
    }

    // Graph is shared by every unit and HOLD zone in this game/map snapshot.
    getTopologyGraph(){return AITopologyRuntime.get();}

    planning(midTurn=false)
    {
        const planner=this.getStrategicPlanner();
        if(typeof AITraceRecorder==='undefined'||!AITraceRecorder.enabled('strategy'))return planner.plan(midTurn);
        const planningId=AITraceRecorder.strategyStart(this,planner,midTurn);
        const result=planner.plan(midTurn);
        AITraceRecorder.strategyEnd(this,planner,midTurn,planningId);
        return result;
    }
  
    /*
    assignTargets(threats)
    {
        //Prepare list of available units
        let activeUnits = [];
        for(const unit of this.player.units){
            if(unit != this.player.wizard){
                activeUnits.push({
                    unit,
                    assigned: false,
                    dmap: this.getDistanceMap(unit,unit.mapX,unit.mapY,null,function(unt){return true;})  
                });
            }
        }
        //Distribute units for defense
        for(const threat of threats){
            //Available units sorted by optimal distribution between attack and defense
            console.log("threat: " + threat.enemy.config.name + " turns: " + threat.turns);
            let logStr = "";
            for(let u of activeUnits) logStr = logStr + u.unit.config.name + " ";
            console.log(" - activeUnits: " + logStr);
            const nearestUnits = activeUnits
            .filter(unt => !unt.assigned)
            .map(unt => {
                let target = null;
                if(unt.unit.aiControl && unt.unit.aiControl.order && unt.unit.aiControl.order == "attack" && unt.unit.aiControl.mainTarget != null && !unt.unit.aiControl.mainTarget.died) target = unt.unit.mainTarget;
                let x = {
                attacker: unt,  
                distanceToEnemy: this.getBaseCost(unt.dmap,threat.enemy.mapX,threat.enemy.mapY) - unt.dmap[unt.unit.mapY][unt.unit.mapX],
                distanceToTarget: (target != null) ? this.getBaseCost(unt.dmap,target.mapX,target.mapY) - unt.dmap[unt.unit.mapY][unt.unit.mapX] : 9999999,
                distanceToOwnWizard: (unt.unit.player.wizard != null) ? this.getBaseCost(unt.dmap,unt.unit.player.wizard.mapX,unt.unit.player.wizard.mapY) - unt.dmap[unt.unit.mapY][unt.unit.mapX] : 9999999
                };
                return x;
            })
            .filter(unt => unt.distanceToOwnWizard <= (threat.turns + 2) * unt.attacker.unit.config.features.move )
            .sort((a, b) => {
                const aAttackPriority = a.distanceToTarget < a.distanceToOwnWizard;
                const bAttackPriority = b.distanceToTarget < b.distanceToOwnWizard;
                if(aAttackPriority && !bAttackPriority) return 1;
                if(!aAttackPriority && bAttackPriority) return -1;
                return a.distanceToEnemy - b.distanceToEnemy;
            });          
            logStr = "";
            for(let u of nearestUnits) logStr = logStr + u.attacker.unit.config.name + "(" + u.distanceToEnemy + "," + u.distanceToTarget + "," + u.distanceToOwnWizard + ") ";
            console.log(" - nearestUnits: " + logStr);
            //Assign units to the enemy
            let totalStrength = 0;
            let enemyStr = AICombatValue.unitValue(threat.enemy);
            for(const { attacker } of nearestUnits) {
                totalStrength += AICombatValue.unitValue(attacker.unit);
                attacker.assigned = true;
                this.setEngageOrder(attacker.unit,threat.enemy,{reason:'intercept',threatTurns:threat.turns});
                console.log("    - " + attacker.unit.config.name + " target: " + threat.enemy.config.name);
                if (totalStrength >= enemyStr) break;
            }          
        }       
    }
    */
  
    // HOLD handles intruders in its own area with focusTarget; distant attackers
    // remain eligible for the existing global interception mechanism.
    isHoldIntruder(unit,enemy)
    {
        const order=this.getAITestOverride(unit)?.order||this.getOrder(unit);
        if(!AIOrder.is(order,'hold'))return false;
        return this.holdCoordinator.getArea(order)?.contains(enemy.mapX,enemy.mapY)===true;
    }

    assignTargets(threats,midTurn=false)
    {
        //Prepare list of available units
        let activeUnits = [];
        for(const unit of this.player.units){
            // Every non-wizard combat unit can intercept, regardless of its current order.
            if(unit != this.player.wizard && (!midTurn || this.canStillAct(unit))){
                activeUnits.push({
                    unit,
                    assigned: false,
                    dmap: this.getDistanceMap(unit,unit.mapX,unit.mapY,null,function(unt){return true;})  
                });
            }
        }
        //Distribute units for defense
        for(const threat of threats){
            //Available units sorted by optimal distribution between attack and defense
            console.log("threat: " + threat.enemy.config.name + " turns: " + threat.turns);
            let logStr = "";
            for(let u of activeUnits) logStr = logStr + u.unit.config.name + " ";
            console.log(" - activeUnits: " + logStr);
            const nearestUnits = activeUnits
            .filter(unt => !unt.assigned && !this.isHoldIntruder(unt.unit,threat.enemy))
            .map(unt => {
                let target = null;
                if(unt.unit.aiControl&&AIOrder.is(unt.unit.aiControl.order,"engage")&&AIOrder.reason(unt.unit.aiControl.order)==='attack'){const orderTarget=AIOrder.target(unt.unit.aiControl.order);if(orderTarget!=null&&!orderTarget.died&&this.isUnitKnown(orderTarget))target=orderTarget;}
                let x = {
                attacker: unt,  
                distanceToEnemy: this.getBaseCost(unt.dmap,threat.enemy.mapX,threat.enemy.mapY) - unt.dmap[unt.unit.mapY][unt.unit.mapX],
                distanceToTarget: (target != null) ? this.getBaseCost(unt.dmap,target.mapX,target.mapY) - unt.dmap[unt.unit.mapY][unt.unit.mapX] : 9999999,
                };
                return x;
            })
            .filter(unt => unt.distanceToEnemy <= (threat.turns + 2) * unt.attacker.unit.config.features.move )
            .sort((a, b) => {
                const aAttackPriority = a.distanceToTarget < a.distanceToEnemy;
                const bAttackPriority = b.distanceToTarget < b.distanceToEnemy;
                if(aAttackPriority && !bAttackPriority) return 1;
                if(!aAttackPriority && bAttackPriority) return -1;
                return a.distanceToEnemy - b.distanceToEnemy;
            });          
            logStr = "";
            for(let u of nearestUnits) logStr = logStr + u.attacker.unit.config.name + "(" + u.distanceToEnemy + "," + u.distanceToTarget + ") ";
            console.log(" - nearestUnits: " + logStr);
            //Assign units to the enemy
            let totalStrength = 0;
            let enemyStr = AICombatValue.unitValue(threat.enemy);
            for(const { attacker } of nearestUnits) {
                totalStrength += AICombatValue.unitValue(attacker.unit);
                attacker.assigned = true;
                this.setEngageOrder(attacker.unit,threat.enemy,{reason:'intercept',threatTurns:threat.turns});
                console.log("    - " + attacker.unit.config.name + " target: " + threat.enemy.config.name);
                if (totalStrength >= enemyStr) break;
            }          
        }       
    }
  
    chooseTargetThreat(unit,threats)
    {
        if(threats != null && threats.length > 0){
            let dmap = this.getDistanceMap(unit,unit.mapX,unit.mapY,null,function(unt){return true;}) 
            let bestThreat = null;
            let bestScore = 999999999;
            for(const threat of threats){
                if(threat.enemy.died || !this.isUnitKnown(threat.enemy))continue;
                //Choose nearest threat
                let score = dmap[threat.enemy.mapY][threat.enemy.mapX];
                if(score < bestScore){
                    bestScore = score;
                    bestThreat = threat;
                }
            }
            if(bestThreat!=null){this.setEngageOrder(unit,bestThreat.enemy,{reason:'intercept',threatTurns:bestThreat.turns});}
            else this.setMainTarget(unit,null,null,null,null);
        }
    }
  
    // Set a first-class order without passing through the legacy five-argument setter.
    setOrder(unit,order)
    {
        const ai=this.ensureUnitAIControl(unit);
        if(order==null){this.setMainTarget(unit,null,null,null,null);return null;}
        const type=AIOrder.type(order),target=AIOrder.target(order),targetPos=AIOrder.targetPos(order);
        if((type==='move_to'||type==='hold')&&(!targetPos||!Number.isInteger(targetPos[0])||!Number.isInteger(targetPos[1])))
            throw new Error(type+' requires integer targetPos [x,y]');
        if(type==='engage'&&target==null)throw new Error('ENGAGE requires a target unit');
        const old=ai.order,oldState=AIOrder.state(old),newState=AIOrder.state(order),same=AIOrder.type(old)===type&&AIOrder.target(old)===target&&
            (!(oldState?.graph17||newState?.graph17)||(oldState?.graph17===newState?.graph17&&oldState?.graphGoalKey===newState?.graphGoalKey&&oldState?.graphGoalType===newState?.graphGoalType))&&
            AIOrder.reason(old)===AIOrder.reason(order)&&
            ((type!=='move_to'&&type!=='hold')||String(AIOrder.targetPos(old))===String(targetPos))&&
            (type!=='move_to'||AIOrder.moveRadius(old)===AIOrder.moveRadius(order)&&AIOrder.state(old)?.assemblyKey===AIOrder.state(order)?.assemblyKey&&
                AIOrder.state(old)?.areaVersion===AIOrder.state(order)?.areaVersion)&&
            (type!=='hold'||(AIOrder.state(old).areaMode===AIOrder.state(order).areaMode&&AIOrder.state(old).radius===AIOrder.state(order).radius&&AIOrder.state(old).zoneId===AIOrder.state(order).zoneId&&
                AIOrder.state(old).assemblyKey===AIOrder.state(order).assemblyKey&&
                (!AIOrder.state(order).assemblyKey||AIOrder.state(old).areaVersion===AIOrder.state(order).areaVersion)));
        if(!same)
        {
            this.clearMacroMove(unit);
            if(this.guardCoordinator&&(AIOrder.is(old,'guard')||type==='guard'))this.guardCoordinator.invalidate();
            if(this.holdCoordinator&&(AIOrder.is(old,'hold')||type==='hold'))this.holdCoordinator.groups.clear();
        }
        ai.order=AIOrder.create(type,target,targetPos,{
            reason:AIOrder.reason(order),profile:order.profile,priority:order.priority,
            state:same?AIOrder.state(old):order.state||{}
        });
        if(!same&&typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('strategy'))AITraceRecorder.orderChange(unit,old,ai.order);
        return ai.order;
    }

    setEngageOrder(unit,target,options={})
    {
        const reason=options.reason||'attack';
        const order=this.setOrder(unit,AIOrder.create('engage',target,
            target?[target.mapX,target.mapY]:null,{...options,reason}));
        if(options.threatTurns!=null)AIOrder.state(order).threatTurns=options.threatTurns;
        return order;
    }

    setMoveToOrder(unit,position,options={})
    {
        return this.setOrder(unit,AIOrder.create('move_to',null,position,{...options,
            state:{...(options.state||{}),radius:Math.max(0,options.radius??options.state?.radius??0)}}));
    }

    setHoldOrder(unit,position,options={})
    {
        const state={...(options.state||{}),areaMode:options.areaMode||options.state?.areaMode||'radius',radius:options.radius||options.state?.radius||5};
        return this.setOrder(unit,AIOrder.create('hold',null,position,{...options,state}));
    }

    completeMoveToOrder(unit,order)
    {
        const pos=AIOrder.targetPos(order);
        if(!pos||!this.navigator.reached(unit,order))return false;
        const state=AIOrder.state(order);state.completed=true;
        const ai=this.ensureUnitAIControl(unit);
        if(ai.order===order)
        {
            const planner=this.getStrategicPlannerName?.()==='graph'?this.getStrategicPlanner():null;
            if(state.assemblyKey&&planner?.onAssemblyArrival?.(unit,order))return true;
            this.setMainTarget(unit,null,null,null,null);
        }
        return true;
    }

    setMainTarget(unit,target,targetPos,order,agression)
    {
        const ai=this.ensureUnitAIControl(unit);
        if(!this.usesStructuredOrders())
        {
            ai.mainTarget=target;
            ai.mainTargetPos=targetPos;
            ai.order=order;
            ai.agression=agression;
            if(order!=="intercept")ai.threatTurns=null;
            return;
        }
        if(order==null)
        {
            if(ai.order&&typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('strategy'))AITraceRecorder.orderChange(unit,ai.order,null);
            ai.order=null;
            this.clearMacroMove(unit);
            return;
        }
        const old=ai.order,newType=AIOrder.normalizeType(order);
        const newReason=newType==='engage'&&order!=='engage'?order:null;
        const sameOrder=AIOrder.type(old)===newType&&AIOrder.target(old)===target&&AIOrder.reason(old)===newReason&&
            (newType!=='move_to'||String(AIOrder.targetPos(old))===String(targetPos));
        if(!sameOrder)this.clearMacroMove(unit);
        const keepState=sameOrder&&typeof old==='object'?old.state:{};
        ai.order=AIOrder.create(order,target,targetPos,{
            reason:newReason,profile:sameOrder&&typeof old==='object'?old.profile:'auto',
            priority:sameOrder&&typeof old==='object'?old.priority:null,state:keepState||{}
        });
        ai.order.state.aggression=agression;
        if(newReason!=='intercept')delete ai.order.state.threatTurns;
        if(!sameOrder&&typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('strategy'))AITraceRecorder.orderChange(unit,old,ai.order);
    }

  
}