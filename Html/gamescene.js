//---------------------------- GameScene ----------------------------

var GameScene = new Phaser.Class({
    Extends: Phaser.Scene,
    initialize:

        function GameScene()
        {
            Phaser.Scene.call(this, { key: 'GameScene' });
        },

    preload: function()
    {
        if(gameSettings.selectedMap !== "random"&&!this.cache.tilemap.exists(gameSettings.selectedMap)) this.load.tilemapTiledJSON(gameSettings.selectedMap, 'maps/'+gameSettings.selectedMap+'.json');
    },
  
    create: function (data)
    {
        if(typeof AITournamentRunner!=='undefined'&&!AITournamentRunner.accepts(data)){this.scene.stop();return;}
        resetMatchState();
        this.origDragPointX=this.origDragPointY=null;
        const savedGame = data?.savedState;

        if (savedGame && savedGame.savedMap) {
            this.loadMapFromSave(savedGame.savedMap);
        }
        else if (gameSettings.selectedMap === "random") {
            const cfg = gameSettings.randomMapConfig || { width: 20, height: 20 };
            this.generateMap(cfg);
        }
        else{
            // Handmade maps have no generated room metadata. Avoid stale metadata
            // when switching from a previously generated dungeon in this session.
            if(typeof ScenarioEvents !== 'undefined') ScenarioEvents.setMapMetadata(null);
            map = this.make.tilemap({ key: gameSettings.selectedMap, tileWidth: 16, tileHeight: 16 });
            this.tileset = map.addTilesetImage('dungeon-tiles','tiles2');
            groundLayer = map.createLayer('Ground', this.tileset, 0, 0);
            wallsLayer = map.createLayer('Walls', this.tileset, 0, 0);    
            wallsTopLayer = map.createBlankLayer('WallsTop', this.tileset, 0, 0);
            //groundLayer.setDepth(0);
            //wallsLayer.setDepth(10);
            wallsTopLayer.setDepth(9000);      
            objectLayer = map.getObjectLayer('Objects');
            this.physics.world.setBounds(0, 0, wallsLayer.width, wallsLayer.height);
        }

        this._createFogGradient();

        if (savedGame) {
            this.loadFromSave(savedGame);
        } else {
            this.initNewGame();
        }

        fireballAnimation = new FireballAnimation(this,200,200);
        gasAnimation = new GasAnimation(this,200,200);

        spellTypes['summon'] = new SummonSpell();
        spellTypes['self'] = new SelfSpell();
        spellTypes['unit'] = new UnitSpell();
        spellTypes['entity'] = new EntitySpell();
        spellTypes['atack'] = new AtackSpell();
        spellTypes['atack_place'] = new AtackPlaceSpell();

        atackFeatures['infectious'] = new InfectiousAtack();

        abilities['conjure'].ability = new ConjureAbility();
        abilities['fire'].ability = new FireAbility();
        abilities['gas'].ability = new GasAbility();
        abilities['web'].ability = new WebAbility();
        abilities['jump'].ability = new JumpAbility();
		abilities['search'].ability = new SearchAbility();
        abilities['use'].ability = new UseAbility();
        abilities['pickup'].ability = new PickUpAbility();
        abilities['inventory'].ability = new InventoryAbility();

        initActionRegistry();

        grayScalePipeline = this.renderer.pipelines.get('Gray');
        grayScalePipeline.set1f('gamma', 1.7);
        grayScalePipeline.set1f('darkness', 1.2);
        customPipeline = this.renderer.pipelines.get('Custom');
        customPipeline.set1f('alpha', 1.0);
        customPipeline.set1f('time', 0.3);

        rangeRenderer = new RangeRenderer(this);
        placeSelector = new PlaceSelector(this);

        //+ init fogs
        if(gameSettings.fogOfWar)
        {
            for(let unit of units)
            {
                if(playerUsesFogOfWar(unit.player)) computeFOV(unit.player, unit.mapX, unit.mapY, 20);
            }
            for(let player of players)
            {
                if(playerUsesFogOfWar(player)) player.initializeFog(this, map);
            }
        }
        //-
        if(gameSettings.showEnemyMoves) for(let ent of entities) if(ent.active)ent.setVisability(true);

        window.addEventListener('resize', resize);
        this.events.once('shutdown',()=>window.removeEventListener('resize',resize));
      
        cam = this.cameras.main;
        resize();

        //this.debug = new DebugOverlay(this);
          
        GameRunController.attach(this);
        if(typeof AIStrategyMonitor !== 'undefined') AIStrategyMonitor.attach(this);
        if(AITournamentRunner.active&&AITournamentRunner.options.fast)this.sys.setVisible(false);
        this.scene.launch('UIScene',data);
    },

    update: function() {

        units.forEach(item => item.update());

        let pointer = this.input.activePointer;

        if(typeof AITest !== 'undefined' && AITest.liveRefresh) AITest.tick();
        if(typeof AIStrategyMonitor !== 'undefined') AIStrategyMonitor.tick(this);
        const canInspect = GameRunController.isPaused() || (!pointerBlocked && players[playerInd]?.control===PlayerControl.human);
        if(canInspect && typeof AITest !== 'undefined' && (AITest.pickMode!=null||AITest.consumePointer) && AITest.handlePointer(this,pointer)) return;

        if(pointer.isDown && canInspect)
        {
            pointer.updateWorldPoint(this.cameras.main);
            let touchX = pointer.worldX;
            let touchY = pointer.worldY;

            let touchUnit = null;
            /*
            if(pointerPressed==false)
            {
                pointerPressed=true;

                if(activeInteractionScenario == userInteractionScenario.movement)
                {
                    let touchMapX = map.worldToTileXY(touchX,touchY).x;
                    let touchMapY = map.worldToTileXY(touchX,touchY).y;
                    touchUnit = getUnitAtMap(touchMapX, touchMapY);
                    if(touchUnit != null && touchUnit != selectedUnit){
                        if(touchUnit.player == players[playerInd]) selectUnit(touchUnit);
                    }
                }
            }
            */
            if(touchUnit == null)
            {
                const cam = this.cameras.main;
                if (this.origDragPointX != null)
                {
                    cam.scrollX += this.origDragPointX - pointer.x;
                    cam.scrollY += this.origDragPointY - pointer.y;
                }
                this.origDragPointX = pointer.x;
                this.origDragPointY = pointer.y;
            }
        }
        else
        {
            pointerPressed=false;
            this.origDragPointX = null;
            this.origDragPointY = null;
        }

    },

    generateMap: function(cfg) {
        const generator = new MapGenerator(cfg);
        const data = generator.generate();
        this.initMap(data);
    },

    initMap: function(data) {
        if(typeof ScenarioEvents !== 'undefined') ScenarioEvents.setMapMetadata(data.metadata || null);
        map = this.make.tilemap({
            width: data.width,
            height: data.height,
            tileWidth: 16,
            tileHeight: 16
        });

        this.tileset = map.addTilesetImage('dungeon-tiles', 'tiles');
        groundLayer = map.createBlankLayer('Ground', this.tileset, 0, 0);
        wallsLayer = map.createBlankLayer('Walls', this.tileset, 0, 0);
        wallsTopLayer = map.createBlankLayer('WallsTop', this.tileset, 0, 0);
        //groundLayer.setDepth(0);
        //wallsLayer.setDepth(10);
        wallsTopLayer.setDepth(9000);

        // fill ground
        for (let y = 0; y < data.height; y++) {
            for (let x = 0; x < data.width; x++) {
                groundLayer.putTileAt(data.ground[y][x], x, y);
            }
        }

        // apply walls with collides property
        for (let y = 0; y < data.height; y++) {
            for (let x = 0; x < data.width; x++) {
                const tileIndex = data.walls[y][x];
                if (tileIndex !== null && tileIndex >= 0) {
                    const tile = wallsLayer.putTileAt(tileIndex, x, y);
                    tile.properties = tile.properties || {};
                    tile.properties.collides = true;
                    if(WALL_NO_COLLISION_TILES.has(tileIndex)) tile.properties.collides = false;
                }
            }
        }

        // apply overlay rules
        for (let y = 0; y < data.height; y++) {
            for (let x = 0; x < data.width; x++) {
                const tileIndex = data.walls[y][x];
                if (tileIndex !== null && tileIndex >= 0) {
                    if(WALL_TOP_AUTOTILE_RULES.mapping.hasOwnProperty(tileIndex)){
                        wallsTopLayer.putTileAt(WALL_TOP_AUTOTILE_RULES.mapping[tileIndex], x, y);
                    }
                    if(WALL_OVERLAY_TILES.has(tileIndex) || this._checkDiagonalPassability(x, y))
                    {
                        const sprite = this.add.sprite(x * 16, y * 16,'tiles',tileIndex).setOrigin(0, 0).setDepth((y + 1) * 16);
                        sprite._mapX = x;
                        sprite._mapY = y;
                        wallOverlays.push(sprite);
                    }
                }
            }
        }

        this.physics.world.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
        // Save objects layer
        objectLayer = {
            objects: data.objects,
        };
    },

    
    _checkDiagonalPassability: function(x, y) {
        const isCollide = (x, y) => {
            const tile = wallsLayer.getTileAt(x, y);
            return tile && tile.properties && tile.properties.collides;
        };

        return (!isCollide(x, y + 1) && !isCollide(x + 1, y)) ||
        (!isCollide(x, y + 1) && !isCollide(x - 1, y)) ||
        (!isCollide(x, y - 1) && !isCollide(x + 1, y)) ||
        (!isCollide(x, y - 1) && !isCollide(x - 1, y));

    },
  
    loadFromSave: function(savedGame) {    
        playerInd = savedGame.playerInd;
        players = [];
        entities = [];
        units = [];
        const playersMap = {};
        for (let p of savedGame.players) {
            let player = new Player(p.name);
            const factionIdFromName = getIndependentFactionIdFromName(p.name);
            player.isIndependent = p.isIndependent === true || factionIdFromName != null;
            player.independentFactionId = p.independentFactionId || factionIdFromName || null;
            if(player.isIndependent === true)
            {
                player.control = PlayerControl.computer;
                if(player.independentFactionId == null)
                {
                    player.independentFactionId = 'default';
                }
            }
            else
            {
                player.control = p.control;
            }
            setupPlayerAI(player);
            if(playerUsesFogOfWar(player))
            {
                if(p.fogExplored) player.fogExplored = p.fogExplored.map(row => row.map(v => !!v));
                if(p.fogVisible) player.fogVisible = p.fogVisible.map(row => row.map(v => !!v));
            }
            // For computer/independent players this intentionally clears fog data.
            // To restore AI fog later, set computerPlayersUseFogOfWar = true.
            initPlayerFogData(player);
            players.push(player);
            playersMap[player.name] = player;
        }
        for (let ud of savedGame.units) Unit.deserialize(ud, this, playersMap);
        for (let ed of savedGame.entities) Entity.deserialize(ed, this);
        // Graph S1 operations must survive save/load, including one-time WAIT
        // usage and the frozen assault roster. Reconstruct unit references only
        // AFTER every entity and unit exists.
        const byId=new Map(units.map(u=>[u.id,u]));
        for(const stored of savedGame.units||[])
        {
            const unit=byId.get(stored.id),data=stored.aiOrder;
            if(!unit||!data||!unit.player?.aiControl?.setOrder)continue;
            const target=data.targetId!=null?byId.get(data.targetId):null;
            if(data.type==='engage'&&!target)continue;
            unit.player.aiControl.setOrder(unit,AIOrder.create(data.type,target,data.targetPos,
                {reason:data.reason,state:data.state||{}}));
        }
        for(const p of savedGame.players||[])
        {
            const ai=playersMap[p.name]?.aiControl;
            if(!ai?.setStrategicPlanner||!['graph','graph17','graph173b','graph174b'].includes(p.strategicPlanner))continue;
            ai.setStrategicPlanner(p.strategicPlanner,true);
            ai.getStrategicPlanner().restoreState(p.strategicPlanner==='graph174b'?p.graphS174b:p.strategicPlanner==='graph173b'?p.graphS173b:p.strategicPlanner==='graph17'?p.graphS17:p.graphS1);
        }
    },

    loadMapFromSave: function(savedMap) {
        this.initMap(savedMap);
    },

    initNewGame: function()
    {
        playerInd = 0;
        let startPos = [];
        let entityObjects = [];
        let independentUnitObjects = [];
        // split objects into start positions and entities
        for (let i = 0; i < objectLayer.objects.length; i++)
        {
            const obj = objectLayer.objects[i];
            const objPos = map.worldToTileXY(obj.x, obj.y);
            if (obj.type === "start" || obj.type === "")
            {
                startPos.push({ x: objPos.x, y: objPos.y });
            }
            else if (obj.type === "entity")
            {
                entityObjects.push({
                    configName: obj.name,   // name in Tiled = key in entityConfigs
                    x: objPos.x,
                    y: objPos.y,
                    properties: obj.properties || [],
                    items: obj.items || []
                });
            }
            else if(obj.type === 'independent_unit')
            {
                independentUnitObjects.push({
                    configName: obj.name,
                    x: objPos.x,
                    y: objPos.y,
                    factionId: obj.factionId || 'default',
                    independentAI: clone(obj.independentAI || null)
                });
            }
        }
        // create entities
        for (let i = 0; i < entityObjects.length; i++)
        {
            const e = entityObjects[i];
            const cfg = entityConfigs[e.configName];
            if (!cfg) continue;
            let entity = cfg.createFunction(this, 0, 0, false);
            entity.setPositionFromMap(e.x, e.y);
            // properties → features
            for (let p = 0; p < e.properties.length; p++)
            {
                const prop = e.properties[p];
                if(entity.features.hasOwnProperty(prop.name))
                {
                    entity.features[prop.name] = clone(prop.value);
                }
            }
            if(Array.isArray(e.items) && entity.features.hasOwnProperty('items'))
            {
                entity.features.items = clone(e.items);
            }
            entity.start(false);
            entities.push(entity);
        }
        // count players
        let playerCount = 0;
        for (let i = 0; i < playersSettings.length; i++)
        {
            if (playersSettings[i].control == null) continue;
            playerCount++;
        }
        if (playerCount > startPos.length) playerCount = startPos.length;
        // choose spread positions
        const chosenPositions = this._pickSpreadPositions(startPos, playerCount, map.width, map.height);
        // shuffle chosen positions
        for (let i = chosenPositions.length - 1; i > 0; i--)
        {
            const j = randomInt(0, i);
            const tmp = chosenPositions[i];
            chosenPositions[i] = chosenPositions[j];
            chosenPositions[j] = tmp;
        }
        // create players and wizards
        let posIndex = 0;
        for (let i = 0; i < playersSettings.length; i++)
        {
            if (playersSettings[i].control == null) continue;
            if (posIndex >= chosenPositions.length) break;
            const player = new Player(playersSettings[i].name);
            players.push(player);
            const wiz = new Unit(unitConfigs['wizard'], this, 0, 0);
            wiz.setPositionFromMap(chosenPositions[posIndex].x, chosenPositions[posIndex].y);
            player.addWizard(wiz);
            units.push(wiz);
            player.control = playersSettings[i].control;
            setupPlayerAI(player);
            const planner = playersSettings[i].strategicPlanner;
            if(player.control===PlayerControl.computer && AIStrategicPlannerRegistry.has(planner))
                player.aiControl.setStrategicPlanner(planner);
            initPlayerFogData(player);
            this.initSpells(wiz);
            posIndex++;
        }
        // Create generated independent guards after normal players.
        for(let i = 0; i < independentUnitObjects.length; i++)
        {
            const independentUnitData = independentUnitObjects[i];
            if(unitConfigs[independentUnitData.configName] == null) continue;
            createIndependentUnit(
                this,
                independentUnitData.configName,
                independentUnitData.x,
                independentUnitData.y,
                independentUnitData.independentAI,
                independentUnitData.factionId
            );
        }
    },

    _pickSpreadPositions: function(allPositions, count, mapWidth, mapHeight) {
        if (count <= 0) return [];
        if (count >= allPositions.length) return allPositions.slice();
        const selected = [];
        // 1) first point: farthest from center ---
        const cx = mapWidth / 2;
        const cy = mapHeight / 2;
        let maxDist = -1;
        let candidates = [];
        for (const p of allPositions) {
            const dx = p.x - cx;
            const dy = p.y - cy;
            const dist = dx * dx + dy * dy;
            if (dist > maxDist) {
                maxDist = dist;
                candidates = [p];
            } else if (dist === maxDist) {
                candidates.push(p);
            }
        }
        const first = candidates[randomInt(0, candidates.length - 1)];
        selected.push(first);
        // --- 2) farthest-point sampling ---
        while (selected.length < count) {
            let bestPos = null;
            let bestDist = -1;
            for (const p of allPositions) {
                if (selected.includes(p)) continue;
                let minDist = Infinity;
                for (const s of selected) {
                    const dx = p.x - s.x;
                    const dy = p.y - s.y;
                    const dist = dx * dx + dy * dy;
                    if (dist < minDist) minDist = dist;
                }
                if (minDist > bestDist) {
                    bestDist = minDist;
                    bestPos = p;
                }
            }
            if (!bestPos) break;
            selected.push(bestPos);
        }
        return selected;
    },
  
    initSpells: function(unit){
        if(gameSettings.spellDistrib == SpellDistribution.random)
        {
            let limit = gameSettings.magicPoints;
            while(limit>0)
            {
                let availableSpells = [];
                let spellNames = Object.keys(unit.abilities.conjure.config.spells);
                for(let i=0;i<spellNames.length;i++) if(spellConfigs[spellNames[i]].cost <= limit) availableSpells.push(spellNames[i]);
                if(availableSpells.length > 0)
                {
                    let selSpl = availableSpells[randomInt(0, availableSpells.length - 1)];
                    unit.abilities.conjure.config.spells[selSpl]++;
                    limit = limit - spellConfigs[selSpl].cost;
                }
                else break;
            }
        }
        else
        {
            for(let spl of Object.keys(unit.abilities.conjure.config.spells)) unit.abilities.conjure.config.spells[spl] = -1;
        }
    },

    _createFogGradient: function () {
        const radius = 32;      // radius of vision in pixels
        const steps = 16;       // number of steps in gradient

        if (this.textures.exists('fogGradient')) return;
        const g = this.make.graphics({ x: 0, y: 0, add: false });
        for (let i = steps; i > 0; i--) {
            const t = i / steps;
            const alpha = Phaser.Math.Linear(1.0, 0.0, t);
            g.fillStyle(0x000000, alpha);
            g.fillCircle(radius, radius, radius * t);
        }
        g.generateTexture('fogGradient', radius * 2, radius * 2);
        g.destroy();
        this.fogRadius = radius;
    }

});
// No objects, IDs, event listeners or diagnostic caches from a previous match.
function resetMatchState()
{
	players=[];units=[];entities=[];arrows=[];wallOverlays=[];uiElements=[];
	playerInd=0;nextUnitId=1;AIMessageBus.nextId=1;
	selectedUnit=null;pointerBlocked=true;pointerPressed=false;
	activeInteractionScenario=userInteractionScenario.movement;
	map=groundLayer=wallsLayer=wallsTopLayer=objectLayer=null;
	cam=rangeRenderer=placeSelector=book=uiScene=null;
	buttonEndTurn=buttonAIStep=fireballAnimation=gasAnimation=null;
	PlaceSelector.scene=null;PlaceSelector.places=[];PlaceSelector.icons=[];
	for(const key of Object.keys(spellTypes))spellTypes[key]=null;
	for(const key of Object.keys(atackFeatures))atackFeatures[key]=null;
	for(const key of Object.keys(abilities))abilities[key].ability=null;
	AITopologyRuntime.invalidate();
	ScenarioEvents.clear();ScenarioEvents.setMapMetadata(null);
	ScenarioEvents.roundIndex=0;ScenarioEvents.sequence=0;ScenarioEvents.activeTurnPlayerInd=null;
	AITest.clearGuardOverlay();
	Object.assign(AITest,{debugUnit:null,pickMode:null,draft:null,lastPlan:null,consumePointer:false,liveRefresh:false,
		guardOverlayMode:'none',guardOverlaySignature:null,pathGoal:null,geometryCache:null});
	if(AITest.menu)AITest.menu.style.display='none';
	if(AITest.status)AITest.status.style.display='none';
}
