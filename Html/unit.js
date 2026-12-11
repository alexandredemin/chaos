//---------------------------- Unit class ----------------------------
let nextUnitId = 1;

class Unit extends BaseUnit
{
    player = null;
    target = null;
    moveGuard = null;
    isMoving = false;
    filtered = false;
    processedAbility = null;
    states = [];
    recovered = true;

    constructor(config, scene, x, y, visible=true, id=null)
    {
        super(config, scene, x, y, visible);
        if(id)this.id = id;
        else this.id = nextUnitId++;
        this.zOffset = 1;
        if(!Array.isArray(this.features.items)) this.features.items = [];
        this.initAnimations();
    }
  
    serialize() {
        return {
            id: this.id,
            configName: this.config.name,
            mapX: this.mapX,
            mapY: this.mapY,
            features: clone(this.features),
            abilities: clone(this.abilities),
            playerName: this.player.name,
            independentAI: clone(this.independentAI || null),
            aiOrder:this.aiControl?.order&&typeof AIOrder!=='undefined'&&this.aiControl.order.state?.graphGoalKey
                ?{type:AIOrder.type(this.aiControl.order),reason:AIOrder.reason(this.aiControl.order),
                    targetId:AIOrder.target(this.aiControl.order)?.id??null,
                    targetPos:AIOrder.targetPos(this.aiControl.order),
                    state:JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(AIOrder.state(this.aiControl.order))
                        .filter(([k])=>['graphGoalKey','graphGoalType','graph17','assemblyKey','allowedCells','radius','areaMode','zoneId','areaVersion'].includes(k)))))}:null,
            states: this.states.map(s => s.serialize())
        };
    }
  
    static deserialize(data, scene, playersMap) {
        const cfg = unitConfigs[data.configName];
        const u = new Unit(cfg, scene, data.mapX, data.mapY, true, data.id);
        if(data.id >= nextUnitId) nextUnitId = data.id + 1;
        u.setPositionFromMap(data.mapX, data.mapY);
        for (let key in data.features) {u.features[key] = data.features[key];}
        if(!Array.isArray(u.features.items)) u.features.items = [];
        u.abilities = clone(data.abilities);
        u.independentAI = clone(data.independentAI || null);
        u.player = playersMap[data.playerName];
        units.push(u);
        if(u.player){
            if(u.config.name === "wizard") u.player.addWizard(u);
            else u.player.addUnit(u);
        }
        for (let sd of data.states) UnitState.deserialize(sd, u);
        return u;
    }

    getItemCapacity()
    {
        return this.features.itemCapacity || 0;
    }

    hasFreeItemSlot()
    {
        return this.getItemCount() < this.getItemCapacity();
    }

    getItems()
    {
        if(!Array.isArray(this.features.items)) this.features.items = [];
        return this.features.items.map(data => Item.deserialize(data));
    }

    hasItems()
    {
        return Array.isArray(this.features.items) && this.features.items.length > 0;
    }

    getItemCount()
    {
        if(!Array.isArray(this.features.items)) this.features.items = [];
        return this.features.items.length;
    }

    addItem(item)
    {
        if(!Array.isArray(this.features.items)) this.features.items = [];
        if(!this.hasFreeItemSlot()) return false;
        if(item instanceof Item)
        {
            this.features.items.push(item.serialize());
        }
        else if(typeof item === 'string')
        {
            this.features.items.push({
                uid: 'item_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
                configName: item,
                params: {}
            });
        }
        else
        {
            this.features.items.push(clone(item));
        }
        return true;
    }

    removeItem(index=0)
    {
        if(!Array.isArray(this.features.items)) this.features.items = [];
        if(index < 0 || index >= this.features.items.length) return null;
        const itemData = this.features.items.splice(index, 1)[0];
        return Item.deserialize(itemData);
    }

    getItem(index=0)
    {
        if(!Array.isArray(this.features.items)) this.features.items = [];
        if(index < 0 || index >= this.features.items.length) return null;
        return Item.deserialize(this.features.items[index]);
    }

    initAnimations()
    {
        this.scene.anims.create({
            key: this.config.sprite+'run',
            frames: this.scene.anims.generateFrameNumbers(this.config.sprite, { start: 0, end: 3 }),
            frameRate: 14,
            repeat: -1
        });
        this.scene.anims.create({
            key: this.config.sprite+'stop',
            frames: [ { key: this.config.sprite, frame: 0 } ],
            frameRate: 14
        });
    }

    die()
    {
        this.died = true;
        if(this._scenarioDeathEmitted !== true && typeof ScenarioEvents !== 'undefined')
        {
            this._scenarioDeathEmitted = true;
            ScenarioEvents.emit('unit_died',{unit:this,player:this.player || null,playerName:this.player ? this.player.name : null,mapX:this.mapX,mapY:this.mapY});
        }
        const statesCopy = this.states.slice();
        for(let i = 0; i < statesCopy.length; i++)
        {
            if(typeof statesCopy[i].stop === 'function')
            {
                statesCopy[i].stop();
            }
        }
        // Drop items on the ground
        if(Array.isArray(this.features.items) && this.features.items.length > 0)
        {
            let itemEntity = getGroundItemEntityAtMap(this.mapX, this.mapY);
            if(itemEntity == null)
            {
                itemEntity = ItemEntity.create(this.scene, 0, 0, true, []);
                itemEntity.setPositionFromMap(this.mapX, this.mapY);
                itemEntity.start(false);
                entities.push(itemEntity);
            }
            while(this.features.items.length > 0)
            {
                const item = this.removeItem(0);
                if(item != null) itemEntity.addItem(item);
            }
        }

        if(this.player != null)this.player.removeUnit(this);
        units.splice(units.indexOf(this),1);
        this.destroy();
        if(selectedUnit === this)
        {
            selectedUnit = null;
        }
    }

    onCallback()
    {
        cam.stopFollow();
        if(this.player.control === PlayerControl.human)
        {
            showArrows(selectedUnit);
        }
        else {
            this.player.aiControl.step(this);
        }
    }

    beginAsyncStepLock()
    {
        if(!shouldShowActionAnimation(this)) return;
        pointerBlocked = true;
        hideArrows();
    }

    endAsyncStepLock()
    {
        if(!shouldShowActionAnimation(this)) return;
        pointerBlocked = false;
        if(this.player != null && this.player.control === PlayerControl.human && selectedUnit === this)
        {
            showArrows(selectedUnit);
        }
    }

    turnTo(x, y)
    {
        if(x<this.x)
        {
            this.flipX = true;
            //this.body.setOffset(16, 12);
        }
        else
        {
            this.flipX = false;
            //this.body.setOffset(0, 12);
        }
    }

    moveTo(x, y)
    {
        this.isMoving = true;
        this.turnTo(x, y);
        this.target = new Phaser.Math.Vector2();
        this.target.x = x;
        this.target.y = y;

        if(this.moveGuard != null) this.moveGuard.cancel();
        this.moveGuard = AsyncGuard.wrap(
            'unit_move',
            null,
            {
                timeoutMs: 5000,
                data: {
                    unitId: this.id,
                    unitName: this.config.name,
                    fromX: this.mapX,
                    fromY: this.mapY,
                    targetX: x,
                    targetY: y
                },
                onTimeout: () =>
                {
                    if(this.died || this.active === false || !this.isMoving || this.target == null) return;
                    this.setPosition(this.target.x,this.target.y);
                    this.endStep();
                }
            }
        );

        if(gameSettings.showEnemyMoves == true || this.player.control === PlayerControl.human)
        {
            this.anims.play(this.config.sprite+'run', true);           
            this.scene.physics.moveToObject(this, this.target, 25);
            cam.startFollow(this);
        }
        else
        {
            this.setPosition(x, y);
        }
        pointerBlocked = true;
        hideArrows();
    }

    processEntityStepOut(entities, callback, canStep=true)
    {
        while(canStep && entities.length > 0)
        {
            const ent = entities.pop();
            const next = this.processEntityStepOut.bind(this,entities,callback);
            const guarded = AsyncGuard.wrap(
                'entity_step_out',
                next,
                {
                    timeoutMs: 5000,
                    timeoutArgs: [false],
                    data: {
                        unitId: this.id,
                        unitName: this.config.name,
                        entity: ent.config ? ent.config.name : null,
                        x: this.mapX,
                        y: this.mapY
                    }
                }
            );
            const result = ent.onStepOut(this,guarded);
            if(result != null)
            {
                guarded.cancel();
                if(result !== true) canStep = false;
                break;
            }
            return;
        }
        if(callback) callback(canStep);
    }


    checkEntityStepOut(callback)
    {
        const ents = Entity.getEntitiesAtMap(this.mapX, this.mapY);
        if (ents && ents.length > 0) {
            this.processEntityStepOut(ents, callback); //async call
            return;
        }
        else{
            if(callback) callback(true);
        }
    }

    processBeforeEntityStepIn(entities, callback, canStep=true)
    {
        while(canStep && entities.length > 0)
        {
            const ent = entities.pop();
            const next = this.processBeforeEntityStepIn.bind(this,entities,callback);
            const guarded = AsyncGuard.wrap(
                'entity_before_step_in',
                next,
                {
                    timeoutMs: 5000,
                    timeoutArgs: [false],
                    data: {
                        unitId: this.id,
                        unitName: this.config.name,
                        entity: ent.config ? ent.config.name : null,
                        fromX: this.mapX,
                        fromY: this.mapY
                    }
                }
            );
            const result = ent.onBeforeStepIn(this,guarded);
            if(result != null)
            {
                guarded.cancel();
                if(result !== true)
                {
                    canStep = false;
                    break;
                }
            }
            else return;
        }
        if(callback) callback(canStep);
    }

    beforeEntityStepIn(mapX, mapY, callback)
    {
        const ents = Entity.getEntitiesAtMap(mapX, mapY);

        if(ents && ents.length > 0)
        {
            this.processBeforeEntityStepIn(ents, callback);
            return;
        }
        else
        {
            if(callback) callback(true);
        }
    }

   stepTo(mapX, mapY, canStep = null, beforeStepInAllowed = null)
    {
        if(canStep === null)
        {
            this.checkEntityStepOut(this.stepTo.bind(this, mapX, mapY));
            return;
        }
        if(!canStep)
        {
            this.onCallback();
            return;
        }
        if(beforeStepInAllowed === null)
        {
            this.beginAsyncStepLock();
            this.beforeEntityStepIn(mapX, mapY, this.stepTo.bind(this, mapX, mapY, true));
            return;
        }
        if(beforeStepInAllowed !== true)
        {
            this.endAsyncStepLock();
            this.onCallback();
            return;
        }
        this.features.move--;
        this._scenarioStep = {fromX:this.mapX,fromY:this.mapY,toX:mapX,toY:mapY};
        let targetXY = map.tileToWorldXY(mapX, mapY);
        this.endAsyncStepLock();
        this.moveTo(targetXY.x + 8, targetXY.y + 8);
    }

    processEntityStepIn(entities, callback)
    {
        while(entities.length > 0){
            const ent = entities.pop();
            const result = ent.onStepIn(this);
            if(result != null)
            {
                let config = {hit: false, damaged: false, killed: false};
                if(result.hit == true) config.hit = true;
                if(result.damaged == true) config.damaged = true;
                if(result.killed == true) config.killed = true;
                if(config.hit == true || config.damaged == true || config.killed == true)
                {
                    if(shouldShowActionAnimation(this))
                    {
                        cam.startFollow(this);
                        let lm = new LossesAnimationManager(this.scene, 200, 200);
                        if(config.killed){
                            lm.playAt(this.x,this.y,this,callback,null,config);
                        }
                        else
                        {
                            lm.playAt(this.x,this.y,this,this,"processEntityStepIn",config,[entities,callback]);
                        } 
                        return;
                    }
                    else
                    {
                        if(config.killed){
                            this.die();
                            this.player.aiControl.step(this);
                            return;
                        }
                    }
                }
            }
        }
        if(callback) callback();
    }

    entityStepIn(callback)
    {
        const ents = Entity.getEntitiesAtMap(this.mapX, this.mapY);
        if (ents && ents.length > 0) {
            this.processEntityStepIn(ents, callback); //async call
            return;
        }
        else{
            if(callback) callback();
        }
    }

    updateVisability()
    {
        if(gameSettings.fogOfWar && this.player.control === PlayerControl.human){
            updateFog(this);
        }
        if(gameSettings.showEnemyMoves == false && this.player.control === PlayerControl.human){
            checkUnitVisibility(this);
        }
    }

    endStep()
    {
        if(this.moveGuard != null)
        {
            this.moveGuard.cancel();
            this.moveGuard = null;
        }
        this.body.reset(this.target.x, this.target.y);
        this.isMoving = false;
        this.anims.play(this.config.sprite+'stop', true);
        if(this._scenarioStep != null)
        {
            const step = this._scenarioStep;
            this._scenarioStep = null;
            if(this.player.control!==PlayerControl.human)this.player.aiControl?.recordPhysicalMove?.(this,step.fromX,step.fromY,step.toX,step.toY);
            if(typeof ScenarioEvents !== 'undefined') ScenarioEvents.emitUnitPositionChange(this,step.fromX,step.fromY,step.toX,step.toY,'move');
        }
        this.updateVisability();
        this.states.forEach(item => item.onStep());
        this.entityStepIn(this.onCallback.bind(this)); // async call
    }

    getCurrentFeatures()
    {
        let curFeatures = [];
        for (let key in this.config.features) {curFeatures[key] = this.config.features[key];}
        let ent = Entity.getEntityAtMap(this.mapX,this.mapY);
        if(ent != null)
        {
            curFeatures = ent.transformFeatures(this, curFeatures);
        }
        return curFeatures;
    }

    atackTo(mapX, mapY, canStep = null)
    {
        if(canStep === null){
            this.checkEntityStepOut(this.atackTo.bind(this, mapX, mapY)); //async call
            return;
        }
        if(! canStep)
        {
            this.onCallback();
            return;
        }
        this.features.move = this.features.move - this.features.attackCost;
        if(this.features.move < 0)this.features.move = 0;
        this.features.attackPoints--;
        if(this.features.attackPoints < 0)this.features.attackPoints = 0;
        // A committed attack (including a miss) breaks the movement-only sequence.
        if(this.player.control!==PlayerControl.human)this.player.aiControl?.resetMoveHistory?.(this);
        let enemyUnit = getUnitAtMap(mapX, mapY);
        let damaged = false;
        let killed = false;
        let performStandardCalculation = true;
        let enemyHealth = enemyUnit.features.health;
        if(this.config.atack_features != null)if(Object.keys(this.config.atack_features).length > 0)
        {
            for(let i=0; i<Object.keys(this.config.atack_features).length; i++)
            {
                let atackFeature = atackFeatures[this.config.atack_features[Object.keys(this.config.atack_features)[i]].type];
                performStandardCalculation = atackFeature.onAtack(this,enemyUnit);
                if(enemyUnit.features.health < enemyHealth) damaged = true;
                if(enemyUnit.features.health <= 0)
                {
                    killed = true;
                    break;
                }
            }
        }
        if(performStandardCalculation && !killed)
        {
            let curFeatures = this.getCurrentFeatures();
            if(Math.random() <= curFeatures.strength/(curFeatures.strength + enemyUnit.getCurrentFeatures().defense))
            {
                damaged = true;
                enemyUnit.features.health--;
                if(enemyUnit.features.health <= 0) killed = true;
            }
        }
        if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('events'))AITraceRecorder.combat(this,enemyUnit,'attack',damaged,killed);
        if(gameSettings.showEnemyMoves == true || this.player.control === PlayerControl.human)
        {
            let config = {hit: true, damaged: false, killed: false};
            if(killed) config.killed = true;
            if(damaged) config.damaged = true;
            pointerBlocked = true;
            hideArrows();
            cam.startFollow(enemyUnit);
            let lm = new LossesAnimationManager(this.scene, 200, 200);
            lm.playAt(enemyUnit.x,enemyUnit.y,enemyUnit,this,null,config);
        }
        else
        {
            if(killed) enemyUnit.die();
            this.player.aiControl.step(this);
        }
    }

    canAtackTo(offsetX, offsetY)
    {
        if(this.features.move <= 0 || this.features.attackPoints <= 0)return false;
        let x = this.mapX + offsetX;
        let y = this.mapY + offsetY;
        if((x<0)||(x>=map.width)||(y<0)||(y>=map.height))return false;
        let unitAtPos = getUnitAtMap(x, y);
        if(unitAtPos==null)return false;
        if(this.player!==unitAtPos.player)return true;
        return false;
    }

	canStepTo(offsetX, offsetY)
	{
		if(this.features.move <= 0) return false;
		let x = this.mapX + offsetX;
		let y = this.mapY + offsetY;
		if((x < 0) || (x >= map.width) || (y < 0) || (y >= map.height)) return false;
		let unitAtPos = getUnitAtMap(x, y);
		if(unitAtPos != null) return false;
		let wallTile = wallsLayer.getTileAt(x, y);
		if(wallTile != null)
		{
			if(wallTile.properties['collides'] === true)
			{
				return false;
			}
		}
		const ents = Entity.getEntitiesAtMap(x, y);
		if(ents != null && ents.length > 0)
		{
			for(let i = 0; i < ents.length; i++)
			{
				const ent = ents[i];
				if(typeof ent.canStepOn === 'function' && ent.canStepOn(this) !== true)
				{
					return false;
				}
			}
		}
		return true;
	}

    processStates()
    {
        for(let i=0; i<this.states.length; i++)
        {
            if(this.states[i].processed===false)
            {
                this.states[i].onRecover();
                return;
            }
        }
        this.player.processRecover();
    }

    recover()
    {
        this.features.move = this.config.features.move;
        this.features.abilityPoints = this.config.features.abilityPoints;
        this.features.attackPoints = this.config.features.attackPoints;
        if(this.config.abilities != null)if(Object.keys(this.config.abilities).indexOf('conjure') >=0 )
        {
            this.features.mana = this.features.mana + this.features.manaIncome;
        }
        this.states.forEach(item => item.processed=false);
        this.recovered = true;
        this.processStates();
    }

    addState(state)
    {
        this.states.push(state);
        if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('events'))AITraceRecorder.record('events','state_added',()=>({unitId:this.id,state:state.name}));
    }

    removeState(state)
    {
        this.states.splice(this.states.indexOf(state),1);
        if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('events'))AITraceRecorder.record('events','state_removed',()=>({unitId:this.id,state:state.name}));
    }

    hasState(stateName)
    {
        for(var i=0; i<this.states.length; i++)
        {
            if(this.states[i].name === stateName)return true;
        }
        return false;
    }

    getAvailableAbilities()
    {
        let result = [];
        if(this.config.abilities == null) return result;
        const abilityKeys = Object.keys(this.config.abilities);
        for(let i = 0; i < abilityKeys.length; i++)
        {
            const abilityKey = abilityKeys[i];
            const unitAbility = this.config.abilities[abilityKey];

            if(unitAbility == null || unitAbility.type == null) continue;

            const abilityDef = abilities[unitAbility.type];
            if(abilityDef == null || abilityDef.ability == null) continue;

            if(abilityDef.ability.canActivate(this))
            {
                result.push({
                    key: abilityKey,
                    type: unitAbility.type,
                    title: abilityDef.title,
                    icon: abilityDef.icon,
                    order: abilityDef.order,
                });
            }
        }
        result.sort((a, b) => a.order - b.order);
        return result;
    }

    startAbility(abilityType = null)
    {
        if(abilityType == null)
        {
            const availableAbilities = this.getAvailableAbilities();
            if(availableAbilities.length <= 0) return false;
            abilityType = availableAbilities[0].type;
        }

        const abilityDef = abilities[abilityType];
        if(abilityDef == null || abilityDef.ability == null) return false;

        if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('events'))AITraceRecorder.record('events','ability_started',()=>({unitId:this.id,ability:abilityType,pos:[this.mapX,this.mapY]}));
        this._aiAbilityStartAP = this.features.abilityPoints;
        this.processedAbility = abilityDef.ability;
        this.processedAbility.start(this);
        this.processedAbility.next();

        return true;
    }

    endAbility()
    {
        if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('events'))AITraceRecorder.record('events','ability_ended',()=>({unitId:this.id,ability:this.processedAbility?.constructor?.name,pos:[this.mapX,this.mapY],ap:this.features.abilityPoints}));
        this.processedAbility = null;
        // Canceled or unavailable abilities do not clear movement history.
        if(this.player.control!==PlayerControl.human&&this.features.abilityPoints<this._aiAbilityStartAP)
            this.player.aiControl?.resetMoveHistory?.(this);
        this._aiAbilityStartAP=null;
        if(this.player.control === PlayerControl.human)
        {
            setInteractionScenario(userInteractionScenario.movement);
        }
        else
        {
            this.player.aiControl.step(this);
        }
    }

    stopAbility()
    {
        if(this.processedAbility != null)
        {
            if(this.processedAbility.spell != null)
            {
                spellTypes[this.processedAbility.spell.type].stop(false);
            }
            else
            {
                this.processedAbility.stop(this);
            }
        }
    }

    update()
    {
        for(let i = 0; i < this.states.length; i++)
        {
            if(typeof this.states[i].updateVisual === 'function')
            {
                this.states[i].updateVisual();
            }
        }
        if(this.isMoving)
        {
            this.setDepthFromBottom();
            let distance = Phaser.Math.Distance.Between(this.x, this.y, this.target.x, this.target.y);
            if (distance < 2)
            {
                this.endStep();
            }
        }
        else
        {
            if(pointerBlocked===false)
            {
                let pointer = this.scene.input.activePointer;
                if(pointer.isDown && pointerPressed===false)
                {
                    let touchX = pointer.worldX;
                    let touchY = pointer.worldY;
                    let mapX = map.worldToTileXY(touchX,touchY).x;
                    let mapY = map.worldToTileXY(touchX,touchY).y;

                    // AI Test picking must win over the normal own-unit selection handler.
                    if(typeof AITest !== 'undefined' && AITest.pickMode!=null && AITest.handleUnitPointer(this,mapX,mapY)) return;

                    if(this === selectedUnit)
                    {
                        let ind = ((mapY-this.mapY)+1)*3 + ((mapX-this.mapX)+1);
                        let inAdjacentPlaces = (mapX<=this.mapX+1)&&(mapX>=this.mapX-1)&&(mapY<=this.mapY+1)&&(mapY>=this.mapY-1);

                        if(activeInteractionScenario === userInteractionScenario.placeSelection)
                        {
                            if(inAdjacentPlaces && (ind === 4))
                            {
                                pointerPressed = true;
                                selectedUnit.stopAbility();
                            }
                            else
                            {
                                pointerPressed = true;
                                if(placeSelector.check(mapX,mapY)===true) placeSelector.select(mapX,mapY);
                            }
                        }
                        else if(inAdjacentPlaces)
                        {
                            if(activeInteractionScenario === userInteractionScenario.movement)
                            {
                                if(ind === 4)
                                {
                                    pointerPressed = true;
                                    if(this.config.abilities != null)
                                    {
                                        if(Object.keys(this.config.abilities).length > 0)
                                        {
                                            this.startAbility();
                                        }
                                    }

                                }
                                else
                                {
                                    if(ind>4)ind--;
                                    if(arrows[ind].state === ArrowState.green)
                                    {
                                        pointerPressed = true;
                                        this.stepTo(mapX, mapY);
                                    }
                                    else if(arrows[ind].state === ArrowState.red)
                                    {
                                        pointerPressed = true;
                                        this.atackTo(mapX, mapY);
                                    }
                                }
                            }
                            else if(activeInteractionScenario === userInteractionScenario.targetSelection)
                            {
                                if(ind === 4)
                                {
                                    pointerPressed = true;
                                    selectedUnit.stopAbility();
                                }
                            }
                        }
                    }
                    else
                    {
                        if((mapX===this.mapX)&&(mapY===this.mapY))
                        {
                            if(activeInteractionScenario === userInteractionScenario.movement)
                            {
                                if(this.player === players[playerInd])
                                {
                                    pointerPressed = true;
                                    selectUnit(this);
                                }
                            }
                            else if(activeInteractionScenario === userInteractionScenario.targetSelection)
                            {
                                //if(this.player != selectedUnit.player)
                                if(this.filtered)
                                {
                                    pointerPressed = true;
                                    if(selectedUnit != null)
                                    {
                                        if(selectedUnit.processedAbility != null)
                                        {
                                            if(selectedUnit.processedAbility.spell != null)
                                            {
                                                spellTypes[selectedUnit.processedAbility.spell.type].setTarget(this);
                                                spellTypes[selectedUnit.processedAbility.spell.type].next();
                                            }
                                            else
                                            {
                                                selectedUnit.processedAbility.setTarget(this);
                                                selectedUnit.processedAbility.next();
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}