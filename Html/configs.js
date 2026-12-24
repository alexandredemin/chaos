//---------------------------- Entities configs ----------------------------
const entityConfigs = {
    'fire': {
        name: 'fire',
        sprite: 'fire',
        scale: 0.32,
        features: {
            health: 2,
            blocksLOS: true,
            strength: 2,
            survival: 0.25,
            propagation: 0.5,
            slowdown: 0.5,
            tfStrength: 0.75,
            tfDefense: 0.75
        },
        createFunction: (scene,x,y,visible=true) => FireEntity.create(scene,x,y,visible)
    },

    'web': {
        name: 'web',
        sprite: 'web',
        scale: 0.15,
        features: {
            movementTrap: true,
            movementTrapImmunity: 'web',
            health: 1,
            blocksLOS: true,
            strength: 3,
            tfStrength: 0.5,
            tfDefense: 0.5
        },
        createFunction: (scene,x,y,visible=true) => WebEntity.create(scene,x,y,visible)
    },

    'glue_blob': {
        name: 'glue_blob',
        sprite: 'glue_blob',
        scale: 0.15,
        features: {
            movementTrap: true,
            health: 2,
            blocksLOS: true,
            strength: 3,
            survival: 1.0,
            propagation: 0.125,
            slowdown: 0.25,
            tfStrength: 0.25,
            tfDefense: 0.25
        },
        createFunction: (scene,x,y,visible=true) => GlueBlobEntity.create(scene,x,y,visible)
    },

    'pentagram': {
        name: 'pentagram',
        sprite: 'pentagram',
        scale: 0.15,
        depthOffset: -40,
        features: {
            health: 1,
            blocksLOS: false,
            time: 0,
            rewardFrequency: 2,
            mana: 1,
        },
        createFunction: (scene,x,y,visible=true) => PentagramEntity.create(scene,x,y,visible)
    },
  
    'frog': {
        name: 'frog',
        sprite: 'frog',
        scale: 1.0,
        features: {
            health: 5,
            blocksLOS: true,
            alpha: 0.5,
            central: false,
            showtween: false,
        },
        createFunction: (scene,x,y,visible=true) => FrogEntity.create(scene,x,y,visible)
    },

    'door': {
        name: 'door',
        sprite: 'door',
        spriteLocked: 'door_locked',
        framesLocked: { W: 0, N: 2, E: 4, S: 6 },
        scale: 1.0,
        displayOrigin: {x:13,y:18},
        features: {
            direction: 'W',
            open: false,
            closeMode: 'auto',
            lock: null,
            hidden: null,
            tilePatch: null,
            visible: true,
            blocksLOS: true,
            health: 3
        },
        createFunction: (scene,x,y,visible=true) => DoorEntity.create(scene,x,y,visible)
    },

	'monster_generator': {
		name: 'monster_generator',
		sprite: 'hole',
		scale: 1.0,
		features: {
			health: 1,
			blocksLOS: false,
			passable: true,
			stepCost: 0,
			destructible: false, // Reserved for the future damageable-entity system.
			visualSprite: 'hole',
			visualScale: 1.0,
			visualFrame: 0,
			visualOriginMode: 'center',
			depthOffset: -40,
			generatorId: null,
			generator: null // Actual generator settings may be supplied by mapgenerator.js through object properties.
		},
		createFunction: (scene, x, y, visible=true) => MonsterGeneratorEntity.create(scene, x, y, visible)
	},
  
    'mushroom': {
        name: 'mushroom',
        sprite: 'mushroom',
        scale: 0.75,
        features: {
            health: 1,
            blocksLOS: false,
            state: 0,
        },
        createFunction: (scene,x,y,visible=true) => MushroomEntity.create(scene,x,y,visible)
    },

    'item': {
        name: 'item',
        sprite: '',
        scale: 1.0,
        originMode: 'center',
        features: {
            health: 1,
            blocksLOS: false,
            items: [],
        },
        createFunction: (scene, x, y, visible=true) => ItemEntity.create(scene, x, y, visible)
    },

    'chest': {
        name: 'chest',
        sprite: 'chest',
        spriteLocked: null,
        frameClosed: 0,
        frameOpen: 1,
        frameLocked: null,
        scale: 1.0,
        originMode: 'base',
        depthOffset: -20,
        features: {
            health: 1,
            blocksLOS: false,
            items: [],
            open: false,
            closeMode: 'manual',
			hidden: null,
            lock: null,
            destroyWhenEmpty: false,
            containerType: 'low',
            spillOnOpen: false,
            spilled: false,
            monsterSpawnResolved: false,
            monsterSpawn: null
        },
        createFunction: (scene,x,y,visible=true) => ContainerEntity.create(scene,x,y,visible,[],'chest')
    },

    'wardrobe': {
        name: 'wardrobe',
        sprite: 'wardrobe',
        spriteLocked: null,
        frameClosed: 0,
        frameOpen: 1,
        frameLocked: null,
        scale: 0.2,
        originMode: 'base',
        depthOffset: 0,
        features: {
            health: 1,
            blocksLOS: true,
            items: [],
            open: false,
            closeMode: 'manual',
			hidden: null,
            lock: null,
            destroyWhenEmpty: false,
            containerType: 'tall',
            spillOnOpen: true,
            spilled: false,
            monsterSpawnResolved: false,
            monsterSpawn: null
        },
        createFunction: (scene,x,y,visible=true) => ContainerEntity.create(scene,x,y,visible,[],'wardrobe')
    },
};

//---------------------------- Item configs ----------------------------
const itemConfigs = {

    'key': {
        id: 'key',
        name: 'Key',
        sprite: 'key',
        scale: 0.15,
        stackOffset: {x:0,y:0},
        actions: {
            drop: {title:'Drop',abilityPointCost:0,movePointCost:1,consumeItem:true}
        }
    },

	'spell_scroll': {
		id: 'spell_scroll',
		name: 'Spell scroll',
		sprite: 'spell_scroll2',
		scale: 0.07,
		stackOffset: { x: 0, y: 0 },
		actions: {
			use: { title: 'Read', abilityPointCost: 1, movePointCost: 0, consumeItem: true },
	        drop: { title: 'Drop', abilityPointCost: 0, movePointCost: 1, consumeItem: true }
		}
	},

	'healing_potion': {
		id: 'healing_potion',
		name: 'Healing potion',
		sprite: 'healing_potion',
		scale: 0.1,
		stackOffset: { x: 0, y: 0 },
		effectValue: 2,
		actions: {
			use: { title: 'Drink', abilityPointCost: 0, movePointCost: 1, consumeItem: true },
			drop: { title: 'Drop', abilityPointCost: 0, movePointCost: 1, consumeItem: true }
		}
	},

	'mana_potion': {
		id: 'mana_potion',
		name: 'Mana potion',
		sprite: 'mana_potion',
		scale: 0.1,
		stackOffset: { x: 0, y: 0 },
		effectValue: 5,
		actions: {
			use: { title: 'Drink', abilityPointCost: 0, movePointCost: 1, consumeItem: true },
	        drop: { title: 'Drop', abilityPointCost: 0, movePointCost: 1, consumeItem: true }
		}
	},

    'strength_potion': {
        id: 'strength_potion',
        name: 'Strength potion',
        sprite: 'strength_potion',
        scale: 0.1,
        stackOffset: { x: 0, y: 0 },
        actions: {
            use: { title: 'Drink', abilityPointCost: 0, movePointCost: 1, consumeItem: true },
            drop: { title: 'Drop', abilityPointCost: 0, movePointCost: 1, consumeItem: true }
        }
    },

    'defense_potion': {
        id: 'defense_potion',
        name: 'Defense potion',
        sprite: 'defense_potion',
        scale: 0.1,
        stackOffset: { x: 0, y: 0 },
        actions: {
            use: { title: 'Drink', abilityPointCost: 0, movePointCost: 1, consumeItem: true },
            drop: { title: 'Drop', abilityPointCost: 0, movePointCost: 1, consumeItem: true }
        }
    },

    'speed_potion': {
        id: 'speed_potion',
        name: 'Speed potion',
        sprite: 'speed_potion',
        scale: 0.1,
        stackOffset: { x: 0, y: 0 },
        actions: {
            use: { title: 'Drink', abilityPointCost: 0, movePointCost: 1, consumeItem: true },
            drop: { title: 'Drop', abilityPointCost: 0, movePointCost: 1, consumeItem: true }
        }
    },

    'invisible_potion': {
		id: 'invisible_potion',
		name: 'Invisible potion',
		sprite: 'invisible_potion',
		scale: 0.1,
		stackOffset: { x: 0, y: 0 },
		actions: {
			use: { title: 'Drink', abilityPointCost: 0, movePointCost: 1, consumeItem: true },
			drop: { title: 'Drop', abilityPointCost: 0, movePointCost: 1, consumeItem: true }
		}
	},
};

//---------------------------- Unit configs ----------------------------
const unitConfigs = {
    'wizard': {
        name: 'wizard',
        sprite: 'wizard',
        scale: 0.9,
        features: {
            move: 2,
            health: 2,
            strength: 2,
            defense: 2,
            abilityPoints: 1,
            attackPoints: 1,
            attackCost: 2,
            mana: 4,
            manaIncome: 1,
			searchPower: 3,
            itemCapacity: 4,
        },
        abilities: {
            conjure: {
                type: 'conjure',
                config: {
                    spells: {'goblin':0,
                             'skeleton':0,
                             'troll':0,
                             'imp':0,
                             'chort':0,
                             'demon':0,
                             'muddy':0,
                             'rat':0,
                             'bat':0,
                             'spider':0,
                             'fire':0,
                             'glue_blob':0,
                             'frog':0,
                             'gigantic':0,
                             'fireball':0,
                             'lightning':0,
                             'pentagram':0}, 
                }
            },
			search: {
				type: 'search',
				config: {radius: 1, abilityPointCost: 1}
			},
            use: {
                type: 'use',
                config: {}
            },
            pickup: {
                type: 'pickup',
                config: {}
            }, 
            inventory: {
			    type: 'inventory',
				config: {}
			}
        }
    },

    'goblin': {
        name: 'goblin',
        sprite: 'goblin',
        scale: 0.9,
        features: {
            move: 2,
            health: 1,
            strength: 1,
            defense: 1,
            abilityPoints: 1,
            attackPoints: 1,
            attackCost: 2,
            itemCapacity: 3,
        },
        abilities: {
            use: {
                type: 'use',
                config: {}
            },
            pickup: {
                type: 'pickup',
                config: {}
            },
            inventory: {
			    type: 'inventory',
				config: {}
			} 
        }
    },

    'troll': {
        name: 'troll',
        sprite: 'troll',
        scale: 0.75,
        features: {
            move: 2,
            health: 3,
            strength: 5,
            defense: 5,
            abilityPoints: 1,
            attackPoints: 1,
            attackCost: 2,
            itemCapacity: 4,
        },
        abilities: {
            use: {
                type: 'use',
                config: {}
            },
            pickup: {
                type: 'pickup',
                config: {}
            },
            inventory: {
			    type: 'inventory',
				config: {}
			} 
        }
    },

    'imp': {
        name: 'imp',
        sprite: 'imp',
        scale: 0.9,
        features: {
            move: 3,
            health: 1,
            strength: 2,
            defense: 1,
            abilityPoints: 1,
            attackPoints: 1,
            attackCost: 3,
            itemCapacity: 1,
        },
        abilities: {
            jump: {
                type: 'jump',
                config: {
                    range: 5,
                    damage: 5
                }
            },
            use: {
                type: 'use',
                config: {}
            },
            pickup: {
                type: 'pickup',
                config: {}
            },
            inventory: {
			    type: 'inventory',
				config: {}
			} 
        }
    },

    'chort': {
        name: 'chort',
        sprite: 'chort',
        scale: 0.9,
        features: {
            move: 3,
            health: 2,
            strength: 3,
            defense: 3,
            abilityPoints: 1,
            attackPoints: 1,
            attackCost: 3,
            itemCapacity: 2,
        },
        abilities: {
            use: {
                type: 'use',
                config: {}
            },
            pickup: {
                type: 'pickup',
                config: {}
            },
            inventory: {
			    type: 'inventory',
				config: {}
			}   
        }
    },

    'demon': {
        name: 'demon',
        sprite: 'demon',
        scale: 0.75,
        features: {
            move: 2,
            health: 3,
            strength: 5,
            defense: 4,
            abilityPoints: 1,
            attackPoints: 1,
            attackCost: 2,
            manaUpkeep: 1,
            itemCapacity: 2,
        },
        abilities: {
            fire: {
                type: 'fire',
                config: {
                    range: 10,
                    damage: 3
                }
            },
            use: {
                type: 'use',
                config: {}
            },
            pickup: {
                type: 'pickup',
                config: {}
            },
            inventory: {
			    type: 'inventory',
				config: {}
			} 
        }
    },

    'muddy': {
        name: 'muddy',
        sprite: 'muddy',
        scale: 0.9,
        features: {
            move: 2,
            health: 2,
            strength: 3,
            defense: 5,
            abilityPoints: 1,
            attackPoints: 1,
            attackCost: 2,
            gasImmunity: true,
            infectionImmunity: true,
        },
        abilities: {
            gas: {
                type: 'gas',
                config: {
                    range: 2,
                    damage: 3
                }
            }
        }
    },

    'rat': {
        name: 'rat',
        sprite: 'rat',
        scale: 0.9,
        features: {
            move: 3,
            health: 1,
            strength: 1,
            defense: 1,
            abilityPoints: 1,
            attackPoints: 1,
            attackCost: 3,
            infectionImmunity: true,
        },
        atack_features: {
            infectious: {
                type: 'infectious'
            }
        }
    },

    'bat': {
        name: 'bat',
        sprite: 'bat',
        scale: 0.9,
        features: {
            move: 6,
            health: 1,
            strength: 1,
            defense: 1,
            abilityPoints: 1,
            attackPoints: 1,
            attackCost: 1,
        }
    },

    'spider': {
        name: 'spider',
        sprite: 'spider',
        scale: 0.55,
        features: {
            move: 3,
            health: 2,
            strength: 2,
            defense: 2,
            abilityPoints: 1,
            attackPoints: 1,
            attackCost: 3,
            webImmunity: true,
        },
        abilities: {
            web: {
                type: 'web',
                config: {
                    strength: 2
                }
            }
        }
    },

    'skeleton': {
        name: 'skeleton',
        sprite: 'skeleton',
        scale: 0.6,
        features: {
            move: 2,
            health: 3,
            strength: 1,
            defense: 1,
            abilityPoints: 1,
            attackPoints: 1,
            attackCost: 2,
            gasImmunity: true,
            infectionImmunity: true,
            itemCapacity: 2,
        },
        abilities: {
            use: {
                type: 'use',
                config: {}
            },
            pickup: {
                type: 'pickup',
                config: {}
            },
            inventory: {
			    type: 'inventory',
				config: {}
			}   
        }
    },
};

//---------------------------- Spell configs ----------------------------
const spellConfigs = {
    'goblin': {
        id: 'goblin',
        name: 'goblin',
        type: 'summon',
        icon: 'goblin',
        scale: 2.0,
        description: 'Summon goblin.\nCost 1',
        cost: 1,
    },
    'skeleton': {
        id: 'skeleton',
        name: 'skeleton',
        type: 'summon',
        icon: 'skeleton',
        scale: 1.5,
        description: 'Summon skeleton.\nCost 3',
        cost: 3,
    },
    'troll': {
        id: 'troll',
        name: 'troll',
        type: 'summon',
        icon: 'troll',
        scale: 1.5,
        description: 'Summon troll.\nCost 6',
        cost: 6,
    },
    'imp': {
        id: 'imp',
        name: 'imp',
        type: 'summon',
        icon: 'imp',
        scale: 2.0,
        description: 'Summon imp.\nCost 3',
        cost: 3,
    },
    'chort': {
        id: 'chort',
        name: 'chort',
        type: 'summon',
        icon: 'chort',
        scale: 2.0,
        description: 'Summon chort.\nCost 4',
        cost: 4,
    },
    'demon': {
        id: 'demon',
        name: 'demon',
        type: 'summon',
        icon: 'demon',
        scale: 1.5,
        description: 'Summon demon.\nCost 10',
        cost: 10,
    },
    'muddy': {
        id: 'muddy',
        name: 'muddy',
        type: 'summon',
        icon: 'muddy',
        scale: 2.0,
        description: 'Summon muddy.\nCost 8',
        cost: 8,
    },
    'rat': {
        id: 'rat',
        name: 'rat',
        type: 'summon',
        icon: 'rat',
        scale: 2.0,
        description: 'Summon rat.\nCost 2',
        cost: 2,
    },
    'bat': {
        id: 'bat',
        name: 'bat',
        type: 'summon',
        icon: 'bat',
        scale: 2.0,
        description: 'Summon bat.\nCost 2',
        cost: 2,
    },
    'spider': {
        id: 'spider',
        name: 'spider',
        type: 'summon',
        icon: 'spider',
        scale: 1.1,
        description: 'Summon spider.\nCost 5',
        cost: 5,
    },
    'fire': {
        id: 'fire',
        name: 'fire',
        type: 'entity',
        entity: 'fire',
        icon: 'fire',
        scale: 0.64,
        description: 'Magic fire.\nCost 6',
        cost: 6,
        range: 10,
    },
    'glue_blob': {
        id: 'glue_blob',
        name: 'glue blob',
        type: 'entity',
        entity: 'glue_blob',
        icon: 'glue_blob',
        scale: 0.3,
        description: 'Glue blob.\nCost 5',
        cost: 5,
        range: 10,
    },
    'frog': {
        id: 'frog',
        name: 'frog',
        type: 'entity',
        entity: 'frog',
        icon: 'frog',
        scale: 0.3,
        description: 'Frog.\nCost 3',
        cost: 3,
        range: 10,
    },
    'gigantic': {
        id: 'gigantic',
        name: 'gigantic',
        type: 'unit',
        icon: 'fireball',
        scale: 0.3,
        description: 'Gigantic.\nCost 4',
        cost: 4,
        range: 10,
    },
    'fireball': {
        id: 'fireball',
        name: 'fire ball',
        type: 'atack',
        icon: 'fireball',
        scale: 0.3,
        description: 'Fireball.\nCost 3',
        cost: 3,
        range: 10,
        damage: 5,
    },
    'lightning': {
        id: 'lightning',
        name: 'lightning',
        type: 'atack_place',
        icon: 'lightning',
        scale: 0.45,
        description: 'Lightning.\nCost 7',
        cost: 7,
        range: 10,
        damage: 10,
        damageRange: 2,
    },
    'pentagram': {
        id: 'pentagram',
        name: 'pentagram',
        type: 'self',
        entity: 'pentagram',
        icon: 'pentagram',
        scale: 0.3,
        description: 'Magic pentagram increases mana.\nCost 7',
        cost: 7,
        range: 0,
    },
};

//---------------------------- Spell types ----------------------------
const spellTypes = {
    'summon': null,
    'self': null,
    'unit': null,
    'entity': null,
    'atack': null,
    'atack_place': null,
};


//---------------------------- Attack features ----------------------------
const atackFeatures = {
    'infectious': null
};

//---------------------------- Unit abilities ----------------------------
const abilities = {
    'conjure': {
        title: 'Conjure',
        icon: null,
        order: 10,
        ability: null,
    },
    'fire': {
        title: 'Fire',
        icon: null,
        order: 20,
        ability: null,
    },
    'gas': {
        title: 'Gas',
        icon: null,
        order: 30,
        ability: null,
    },
    'web': {
        title: 'Web',
        icon: null,
        order: 40,
        ability: null,
    },
    'jump': {
        title: 'Jump',
        icon: null,
        order: 50,
        ability: null,
    },
	'search': {
		title: 'Search',
		icon: null,
		order: 80,
		ability: null,
	},
    'use': {
        title: 'Use',
        icon: null,
        order: 100,
        ability: null,
    },
    'pickup': {
        title: 'Pick up',
        icon: null,
        order: 90,
        ability: null,
    },
    'inventory': {
        title: 'Inventory',
        icon: null,
        order: 95,
        ability: null,
    },
};

//---------------------------- Unit states ----------------------------------
const unitStates = {
    'infected': { applyFunction: (unit, stateData) => InfectedState.apply(unit, stateData) },
    'gigantic': { applyFunction: (unit, stateData) => GiganticState.apply(unit, stateData) },
    'strength': { applyFunction: (unit, stateData) => StrengthState.apply(unit, stateData) },
    'defense': { applyFunction: (unit, stateData) => DefenseState.apply(unit, stateData) },
    'speed': { applyFunction: (unit, stateData) => SpeedState.apply(unit, stateData) },
    'invisible': { applyFunction: (unit, stateData) => InvisibleState.apply(unit, stateData) },
};

//---------------------------- Maps ---------------------------------------
const maps = [
  'arena',
  'cellar',
  'dungeon',
  'test'
];