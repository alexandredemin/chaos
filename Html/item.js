function createItemData(configName, params = {})
{
    return {
        uid: 'item_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
        configName: configName,
        params: clone(params),
    };
}

//---------------------------- Item class ----------------------------

class Item
{
    constructor(dataOrConfigName, params = {})
    {
        if(typeof dataOrConfigName === 'string')
        {
            this.data = createItemData(dataOrConfigName, params);
        }
        else
        {
            this.data = clone(dataOrConfigName);
            if(this.data.uid == null)
            {
                this.data.uid = 'item_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
            }
            if(this.data.params == null) this.data.params = {};
        }
        this.uid = this.data.uid;
        this.configName = this.data.configName;
        this.params = this.data.params || {};
        this.config = itemConfigs[this.configName];
    }

    serialize()
    {
        return clone(this.data);
    }

    static deserialize(data)
    {
        return new Item(data);
    }

	getDisplayName()
	{
		if(this.params && this.params.name != null) return this.params.name;
		if(this.configName === 'spell_scroll')
		{
			const spellName = this.params?.spell;
			const amount = this.params?.amount;
			if(spellName != null && amount != null) return this.config.name+' ('+spellName+' x'+amount+')';
			if(spellName != null) return this.config.name+' ('+spellName+')';
		}
		return this.config.name;
	}

	getActionTitle(actionId)
	{
		if(this.config == null || this.config.actions == null) return actionId;
		return this.config.actions[actionId]?.title || actionId;
	}

	getActionCost(actionId)
	{
		if(this.config == null || this.config.actions == null || this.config.actions[actionId] == null)
		{
			return {
				abilityPointCost: 0,
				movePointCost: 0
			};
		}
		const cfg = this.config.actions[actionId];
		return {
			abilityPointCost: cfg.abilityPointCost || 0,
			movePointCost: cfg.movePointCost || 0
		};
	}

	canDoAction(actionId, unit)
	{
		if(unit == null) return false;
		if(this.config == null || this.config.actions == null) return false;
		if(this.config.actions[actionId] == null) return false;

		const cost = this.getActionCost(actionId);
		if(unit.features.abilityPoints < cost.abilityPointCost) return false;
		if(unit.features.move < cost.movePointCost) return false;

		switch(actionId)
		{
			case 'drop':
				return true;

			case 'use':
				switch(this.configName)
				{
					case 'healing_potion':
						return true;

					case 'mana_potion':
						return unit.features.mana != null;

					case 'strength_potion':
						return true;

					case 'defense_potion':
						return true;

					case 'speed_potion':
						return true;

					case 'invisible_potion':
						return true;

					case 'spell_scroll':
						return unit.abilities != null && unit.abilities.conjure != null && unit.abilities.conjure.config != null && unit.abilities.conjure.config.spells != null;

					default:
						return false;
				}
		}

		return false;
	}

	getAvailableActions(unit)
	{
		let result = [];
		if(this.config == null || this.config.actions == null) return result;
		for(const actionId in this.config.actions)
		{
			if(this.canDoAction(actionId, unit))
			{
				result.push({
					id: actionId,
					title: this.getActionTitle(actionId),
					config: this.config.actions[actionId]
				});
			}
		}
		return result;
	}

	doAction(actionId, unit, context = {}, callbackObject = null)
	{
		if(!this.canDoAction(actionId, unit))
		{
			const result = {
				success: false,
				abilityPointCost: 0,
				movePointCost: 0,
				consumeItem: false
			};

			finishItemAction(callbackObject, result);
			return false;
		}

		const actionCfg = this.config.actions[actionId] || {};
		const cost = this.getActionCost(actionId);

		switch(actionId)
		{
			case 'drop':
			{
				playDropItemEffect(unit.scene, unit, this, () =>
				{
					let itemEntity = getOpenContainerAtUnit(unit);
					if(itemEntity == null) itemEntity = getGroundItemEntityAtMap(unit.mapX, unit.mapY);

					if(itemEntity == null)
					{
						itemEntity = ItemEntity.create(unit.scene, 0, 0, true, [], 'item');
						itemEntity.setPositionFromMap(unit.mapX, unit.mapY);
						itemEntity.start(false);
						entities.push(itemEntity);
					}

					itemEntity.addItem(this);

					finishItemAction(callbackObject, {
						success: true,
						abilityPointCost: cost.abilityPointCost,
						movePointCost: cost.movePointCost,
						consumeItem: actionCfg.consumeItem === true
					});
				});

				return false;
			}

			case 'use':
			{
				switch(this.configName)
				{
					case 'healing_potion':
					{
						playDrinkItemEffect(unit.scene, unit, this, 0x59c01a, () =>
						{
							const maxHealth = unit.config.features.health;
							const value = this.config.effectValue || 1;
							unit.features.health = Math.min(maxHealth, unit.features.health + value);
							if(typeof AITraceRecorder!=='undefined'&&AITraceRecorder.enabled('events'))AITraceRecorder.record('events','unit_healed',()=>({unitId:unit.id,health:unit.features.health,source:'healing_potion'}));

							finishItemAction(callbackObject, {
								success: true,
								abilityPointCost: cost.abilityPointCost,
								movePointCost: cost.movePointCost,
								consumeItem: actionCfg.consumeItem === true
							});
						});

						return false;
					}

					case 'mana_potion':
					{
						playDrinkItemEffect(unit.scene, unit, this, 0x66aaff, () =>
						{
							const value = this.config.effectValue || 1;

							if(unit.features.mana == null)
							{
								finishItemAction(callbackObject, {
									success: false,
									abilityPointCost: 0,
									movePointCost: 0,
									consumeItem: false
								});
								return;
							}

							unit.features.mana += value;

							finishItemAction(callbackObject, {
								success: true,
								abilityPointCost: cost.abilityPointCost,
								movePointCost: cost.movePointCost,
								consumeItem: actionCfg.consumeItem === true
							});
						});

						return false;
					}

					case 'strength_potion':
					{
						playDrinkItemEffect(unit.scene, unit, this, 0xc84b3a, () =>
						{
							StrengthState.apply(unit);

							finishItemAction(callbackObject, {
								success: true,
								abilityPointCost: cost.abilityPointCost,
								movePointCost: cost.movePointCost,
								consumeItem: actionCfg.consumeItem === true
							});
						});

						return false;
					}

					case 'defense_potion':
					{
						playDrinkItemEffect(unit.scene, unit, this, 0x274c9b, () =>
						{
							DefenseState.apply(unit);

							finishItemAction(callbackObject, {
								success: true,
								abilityPointCost: cost.abilityPointCost,
								movePointCost: cost.movePointCost,
								consumeItem: actionCfg.consumeItem === true
							});
						});

						return false;
					}

					case 'speed_potion':
					{
						playDrinkItemEffect(unit.scene, unit, this, 0xb58a2a, () =>
						{
							SpeedState.apply(unit);

							finishItemAction(callbackObject, {
								success: true,
								abilityPointCost: cost.abilityPointCost,
								movePointCost: cost.movePointCost,
								consumeItem: actionCfg.consumeItem === true
							});
						});

						return false;
					}

					case 'invisible_potion':
					{
						playDrinkItemEffect(unit.scene, unit, this, 0x8d4bd1, () =>
						{
							InvisibleState.apply(unit);

							finishItemAction(callbackObject, {
								success: true,
								abilityPointCost: cost.abilityPointCost,
								movePointCost: cost.movePointCost,
								consumeItem: actionCfg.consumeItem === true
							});
						});

						return false;
					}

					case 'spell_scroll':
					{
						playReadScrollEffect(unit.scene, unit, this, () =>
						{
							const reward = resolveSpellScrollParams(this, unit);

							if(reward == null ||
								unit.abilities == null ||
								unit.abilities.conjure == null ||
								unit.abilities.conjure.config == null ||
								unit.abilities.conjure.config.spells == null)
							{
								finishItemAction(callbackObject, {
									success: false,
									abilityPointCost: 0,
									movePointCost: 0,
									consumeItem: false
								});
								return;
							}

							if(unit.abilities.conjure.config.spells[reward.spell] == null)
							{
								unit.abilities.conjure.config.spells[reward.spell] = 0;
							}

							unit.abilities.conjure.config.spells[reward.spell] += reward.amount;

							finishItemAction(callbackObject, {
								success: true,
								abilityPointCost: cost.abilityPointCost,
								movePointCost: cost.movePointCost,
								consumeItem: actionCfg.consumeItem === true
							});
						});

						return false;
					}
				}
			}
		}

		finishItemAction(callbackObject, {
			success: false,
			abilityPointCost: 0,
			movePointCost: 0,
			consumeItem: false
		});

		return false;
	}
}

//---------------------------- Help functions ----------------------------
function getGroundItemEntityAtMap(mapX, mapY)
{
	const ents = Entity.getEntitiesAtMap(mapX, mapY);
	if(ents == null || ents.length <= 0) return null;

	for(let i = 0; i < ents.length; i++)
	{
		const ent = ents[i];
		if(ent instanceof ItemEntity && !(ent instanceof ContainerEntity))
		{
			return ent;
		}
	}

	return null;
}

function getOpenContainerAtUnit(unit)
{
	if(unit == null) return null;

	const ents = Entity.getEntitiesAtMap(unit.mapX, unit.mapY);
	if(ents == null || ents.length <= 0) return null;

	for(let i = 0; i < ents.length; i++)
	{
		const ent = ents[i];

		if(!(ent instanceof ContainerEntity)) continue;
		if(ent.features.open !== true) continue;

		if(typeof ent.canAccessItems === 'function' && ent.canAccessItems(unit))
		{
			return ent;
		}
	}

	return null;
}

function finishItemAction(callbackObject, result)
{
	if(callbackObject != null && typeof callbackObject.onItemActionComplete === 'function')
	{
		callbackObject.onItemActionComplete(result);
	}
}

function fitEffectSpriteSize(sprite, pixelSize)
{
	const frame = sprite.texture ? sprite.texture.get() : null;
	if(frame == null || frame.width <= 0 || frame.height <= 0) return;

	const scale = pixelSize / Math.max(frame.width, frame.height);
	sprite.setScale(scale);
}

function chooseWeightedSpellFromList(spellIds)
{
	if(spellIds == null || spellIds.length <= 0) return null;
	let weighted = [];
	let totalWeight = 0;

	for(let i = 0; i < spellIds.length; i++)
	{
		const spellId = spellIds[i];
		const cfg = spellConfigs[spellId];
		if(cfg == null) continue;
		const weight = Math.max(1, Math.round(Math.pow(cfg.cost || 1, 1.6)));
		weighted.push({ id: spellId, weight: weight });
		totalWeight += weight;
	}
	if(weighted.length <= 0) return null;

	let roll = randomInt(1, totalWeight);
	for(let i = 0; i < weighted.length; i++)
	{
		roll -= weighted[i].weight;
		if(roll <= 0) return weighted[i].id;
	}
	return weighted[weighted.length - 1].id;
}

function rollSpellScrollReward(unit)
{
	if(unit == null || unit.abilities == null || unit.abilities.conjure == null || unit.abilities.conjure.config == null || unit.abilities.conjure.config.spells == null)
	{
		return null;
	}

	const spellIds = Object.keys(unit.abilities.conjure.config.spells);
	if(spellIds.length <= 0) return null;

	const spellId = chooseWeightedSpellFromList(spellIds);
	if(spellId == null) return null;

	const spellCfg = spellConfigs[spellId];
	if(spellCfg == null) return null;

	const scrollPoints = randomInt(8, 20);
	let amount = Math.max(1, Math.round(scrollPoints / Math.max(1, spellCfg.cost)));

	if(amount > 12) amount = 12;

	return { spell: spellId, amount: amount };
}

function resolveSpellScrollParams(item, unit)
{
	if(item.params == null) item.params = {};

	if(item.params.spell != null && item.params.amount != null) return { spell: item.params.spell, amount: item.params.amount };

	const reward = rollSpellScrollReward(unit);
	if(reward == null) return null;

	item.params.spell = reward.spell;
	item.params.amount = reward.amount;
	item.data.params = clone(item.params);

	return reward;
}

function flashUnitTint(unit, color, flashCount = 3, onComplete = null)
{
	if(!shouldShowActionAnimation(unit))
	{
		if(onComplete != null) onComplete();
		return;
	}
	
	const scene = unit.scene;
	const frameName = unit.frame ? unit.frame.name : undefined;

	const flash = scene.add.image(unit.x, unit.y, unit.texture.key, frameName);
	flash.setOrigin(unit.originX, unit.originY);
	flash.setScale(unit.scaleX, unit.scaleY);
	flash.setRotation(unit.rotation);
	flash.setFlip(unit.flipX, unit.flipY);
	flash.setDepth(unit.depth + 0.1);
	flash.setAlpha(0);
	flash.setTintFill(color);

	const baseScaleX = unit.scaleX;
	const baseScaleY = unit.scaleY;

	let tweens = [];

	for(let i = 0; i < flashCount; i++)
	{
		tweens.push({
			targets: flash,
			alpha: 0.95,
			scaleX: baseScaleX * 1.12,
			scaleY: baseScaleY * 1.12,
			duration: 80,
			ease: 'Quad.Out'
		});

		tweens.push({
			targets: flash,
			alpha: 0.0,
			scaleX: baseScaleX * 0.98,
			scaleY: baseScaleY * 0.98,
			duration: 95,
			ease: 'Quad.In'
		});
	}

	scene.tweens.timeline({
		tweens: tweens,
		onComplete: () =>
		{
			flash.destroy();
			if(onComplete != null) onComplete();
		}
	});
}

function playDrinkItemEffect(scene, unit, item, color, onComplete)
{
	if(!shouldShowActionAnimation(unit))
	{
		if(onComplete != null) onComplete();
		return;
	}
	
	let sprite = scene.add.image(unit.x, unit.y - 8, item.config.sprite);
	sprite.setOrigin(0.5, 0.5);
	sprite.setDepth(unit.depth + 5);
	sprite.setAlpha(1);

	fitEffectSpriteSize(sprite, 16);

	const startScaleX = sprite.scaleX;
	const startScaleY = sprite.scaleY;

	scene.tweens.add({
		targets: sprite,
		y: unit.y - 18,
		scaleX: startScaleX * 2.6,
		scaleY: startScaleY * 2.6,
		alpha: 1,
		duration: 540, //180,
		ease: 'Back.Out',
		onComplete: () =>
		{
			scene.tweens.add({
				targets: sprite,
				scaleX: startScaleX * 3.4,
				scaleY: startScaleY * 3.4,
				alpha: 0,
				angle: 18,
				duration: 330, //110,
				ease: 'Cubic.Out',
				onComplete: () =>
				{
					sprite.destroy();
					flashUnitTint(unit, color, 3, onComplete);
				}
			});
		}
	});
}

function playReadScrollEffect(scene, unit, item, onComplete)
{
	if(!shouldShowActionAnimation(unit))
	{
		if(onComplete != null) onComplete();
		return;
	}

	let sprite = scene.add.image(unit.x, unit.y - 8, item.config.sprite);
	sprite.setOrigin(0.5, 0.5);
	sprite.setDepth(unit.depth + 5);
	sprite.setAlpha(1);

	fitEffectSpriteSize(sprite, 18);

	const startScaleX = sprite.scaleX;
	const startScaleY = sprite.scaleY;

	scene.tweens.add({
		targets: sprite,
		y: unit.y - 28,
		scaleX: startScaleX * 2.2,
		scaleY: startScaleY * 2.2,
		alpha: 1,
		angle: -12,
		duration: 540, //220,
		ease: 'Back.Out',
		onComplete: () =>
		{
			scene.tweens.add({
				targets: sprite,
				y: unit.y - 42,
				scaleX: startScaleX * 2.9,
				scaleY: startScaleY * 2.9,
				alpha: 0,
				angle: 14,
				duration: 330, //180,
				ease: 'Cubic.Out',
				onComplete: () =>
				{
					sprite.destroy();
					if(onComplete != null) onComplete();
				}
			});
		}
	});
}

function playDropItemEffect(scene, unit, item, onComplete)
{
	if(!shouldShowActionAnimation(unit))
	{
		if(onComplete != null) onComplete();
		return;
	}
	
	let sprite = scene.add.image(unit.x, unit.y - 6, item.config.sprite);
	sprite.setOrigin(0.5, 0.5);
	sprite.setDepth(unit.depth + 5);
	sprite.setAlpha(0);

	fitEffectSpriteSize(sprite, 18);

	const startScaleX = sprite.scaleX;
	const startScaleY = sprite.scaleY;

	scene.tweens.add({
		targets: sprite,
		x: unit.x,
		y: unit.y - 10,
		scaleX: startScaleX * 1.45,
		scaleY: startScaleY * 1.45,
		alpha: 1,
		angle: 8,
		duration: 180,
		ease: 'Cubic.Out',
		onComplete: () =>
		{
			scene.tweens.add({
				targets: sprite,
				x: unit.x,
				y: unit.y + 16,
				scaleX: startScaleX * 0.35,
				scaleY: startScaleY * 0.35,
				alpha: 0,
				angle: -10,
				duration: 280,
				ease: 'Quad.In',
				onComplete: () =>
				{
					sprite.destroy();
					if(onComplete != null) onComplete();
				}
			});
		}
	});
}

function playContainerSpillItemEffect(container, mapX, mapY, item, onComplete)
{
	if(!shouldShowActionAnimation())
	{
		if(onComplete != null) onComplete();
		return;
	}

	const scene = container.scene;
	const targetXY = map.tileToWorldXY(mapX, mapY);
	const targetX = targetXY.x + 8;
	const targetY = targetXY.y + 8;

	let sprite = scene.add.image(container.x, container.y - 8, item.config.sprite);
	sprite.setOrigin(0.5, 0.5);
	sprite.setDepth(container.depth + 8);
	sprite.setAlpha(0);

	fitEffectSpriteSize(sprite, 18);

	const startScaleX = sprite.scaleX;
	const startScaleY = sprite.scaleY;

	scene.tweens.add({
		targets: sprite,
		x: container.x,
		y: container.y - 14,
		scaleX: startScaleX * 1.35,
		scaleY: startScaleY * 1.35,
		alpha: 1,
		angle: randomInt(-10, 10),
		duration: 140,
		ease: 'Cubic.Out',
		onComplete: () =>
		{
			scene.tweens.add({
				targets: sprite,
				x: targetX,
				y: targetY,
				scaleX: startScaleX * 0.45,
				scaleY: startScaleY * 0.45,
				alpha: 0,
				angle: randomInt(-18, 18),
				duration: 260,
				ease: 'Quad.In',
				onComplete: () =>
				{
					sprite.destroy();
					if(onComplete != null) onComplete();
				}
			});
		}
	});
}

function playPickupItemEffect(scene, unit, item, onComplete)
{
	if(!shouldShowActionAnimation(unit))
	{
		if(onComplete != null) onComplete();
		return;
	}
	
	let sprite = scene.add.image(unit.x, unit.y + 10, item.config.sprite);
	sprite.setOrigin(0.5, 0.5);
	sprite.setDepth(unit.depth + 5);
	sprite.setAlpha(1);

	fitEffectSpriteSize(sprite, 18);

	const startScaleX = sprite.scaleX;
	const startScaleY = sprite.scaleY;

	scene.tweens.add({
		targets: sprite,
		x: unit.x,
		y: unit.y - 6,
		scaleX: startScaleX * 1.55,
		scaleY: startScaleY * 1.55,
		alpha: 1,
		angle: -8,
		duration: 180,
		ease: 'Cubic.Out',
		onComplete: () =>
		{
			scene.tweens.add({
				targets: sprite,
				x: unit.x,
				y: unit.y - 2,
				scaleX: startScaleX * 0.35,
				scaleY: startScaleY * 0.35,
				alpha: 0,
				angle: 10,
				duration: 280,
				ease: 'Quad.In',
				onComplete: () =>
				{
					sprite.destroy();
					if(onComplete != null) onComplete();
					/*
					const flash = scene.add.circle(unit.x, unit.y - 4, 6, 0xffffff, 0.95);
					flash.setDepth(unit.depth + 5);

					scene.tweens.add({
						targets: flash,
						radius: 26,
						alpha: 0,
						duration: 240,
						ease: 'Cubic.Out',
						onComplete: () =>
						{
							flash.destroy();
							if(onComplete != null) onComplete();
						}
					});
					*/
				}
			});
		}
	});
}

//---------------------------- ItemEntity class ----------------------------
class ItemEntity extends Entity
{
	constructor(scene, x, y, visible=true, items=[], configName='item')
	{
		super(entityConfigs[configName], scene, x, y, visible);
		this.stackSprites = [];
		if(this.config.originMode === 'center')
		{
			this.setOrigin(0.5, 0.5);
		}
		if(!Array.isArray(this.features.items)) this.features.items = [];

		for(let i = 0; i < items.length; i++)
		{
			this.addItem(items[i]);
		}
	}

	static create(scene, x, y, visible=true, items=[], configName='item')
	{
		return new ItemEntity(scene, x, y, visible, items, configName);
	}

	transformFeatures(unit, features)
    {
        return features;
    }

    start(showStart=true)
    {
        if(!Array.isArray(this.features.items)) this.features.items = [];
        super.start(showStart);
    }

    onStartComplete(obj)
    {
        this.syncVisuals();
    }

    addItem(item)
    {
        if(!Array.isArray(this.features.items)) this.features.items = [];
        if(item instanceof Item)
        {
            this.features.items.push(item.serialize());
        }
        else if(typeof item === 'string')
        {
            this.features.items.push(createItemData(item));
        }
        else
        {
            this.features.items.push(clone(item));
        }
        this.syncVisuals();
    }

	removeItem(index=0)
	{
		if(!Array.isArray(this.features.items)) this.features.items = [];
		if(index < 0 || index >= this.features.items.length) return null;
		const itemData = this.features.items.splice(index, 1)[0];
		const item = Item.deserialize(itemData);
		if(this.features.items.length <= 0)
		{
			if(this.features.destroyWhenEmpty === false)
			{
				this.syncVisuals();
			}
			else
			{
				this.die();
			}
		}
		else
		{
			this.syncVisuals();
		}
		return item;
	}

    getTopItem()
    {
        if(!Array.isArray(this.features.items) || this.features.items.length <= 0) return null;
        return Item.deserialize(this.features.items[0]);
    }

    getItems()
    {
        if(!Array.isArray(this.features.items)) this.features.items = [];
        return this.features.items.map(data => Item.deserialize(data));
    }

    getItemCount()
    {
        if(!Array.isArray(this.features.items)) this.features.items = [];
        return this.features.items.length;
    }

	canAccessItems(unit)
	{
		if(HiddenSystem.isHidden(this)) return false;
		if(unit == null) return false;
		return unit.mapX === this.mapX && unit.mapY === this.mapY;
	}

	canStepOn(unit)
	{
		return true;
	}

	syncVisuals()
	{
		const topItem = this.getTopItem();
		if(topItem == null || topItem.config == null)
		{
			this.syncStackSprites();
			return;
		}
		this.setTexture(topItem.config.sprite);
		this.setScale(topItem.config.scale || this.config.scale);
		this.setDepthFromBottom();
		this.syncStackSprites();
	}

    syncStackSprites()
    {
        for(let i = 0; i < this.stackSprites.length; i++)
        {
            this.stackSprites[i].destroy();
        }
        this.stackSprites = [];

        const offsets = [
        { x: -3, y: 1 },
        { x: 3, y: -2 },
        ];

        for(let i = 1; Array.isArray(this.features.items) && i < this.features.items.length && i <= offsets.length; i++)
        {
            const item = Item.deserialize(this.features.items[i]);
            if(item == null || item.config == null) continue;
            const spr = this.scene.add.image(this.x + offsets[i - 1].x, this.y + offsets[i - 1].y, item.config.sprite);
            spr.setOrigin(0.5, 0.5);
            spr.setScale(item.config.scale || this.config.scale);
            spr.setDepth(this.depth - i * 0.01);
            spr.visible = this.visible;
            this.stackSprites.push(spr);
            this.scene.children.bringToTop(this);
        }
    }

    setPositionFromMap(mapX, mapY)
    {
        super.setPositionFromMap(mapX, mapY);
        this.syncVisuals();
    }

    adjastPosition()
    {
        super.adjastPosition();
        this.syncVisuals();
    }

    setVisability(visible)
    {
        super.setVisability(visible);
		const actualVisible = this.getVisability();
        for(let i = 0; i < this.stackSprites.length; i++)
        {
            this.stackSprites[i].visible = actualVisible;
        }
    }

    die()
    {
        for(let i = 0; i < this.stackSprites.length; i++)
        {
            this.stackSprites[i].destroy();
        }
        this.stackSprites = [];
        super.die();
    }

    makeMove()
    {
        super.makeMove();
        super.endMove();
    }
}

//---------------------------- Help functions ----------------------------
function playContainerToggleEffect(container,nextOpen,onComplete=null,unit=null,source='use')
{
	playEntityVisualTransition(
		container,
		nextOpen ? 'open' : 'closed',
		() =>
		{
			container.features.open = nextOpen;
			if(typeof ScenarioEvents !== 'undefined') ScenarioEvents.emitEntityAction(nextOpen ? 'opened' : 'closed',container,{unit,source});
			return true;
		},
		onComplete,
		170
	);
}

function playContainerUnlockEffect(container,unit,plan,onComplete=null)
{
	container._unlocking = true;
	playEntityVisualTransition(
		container,
		'closed',
		() =>
		{
			const result = LockSystem.commitUnlock(unit,container,plan);
			container._unlocking = false;
			if(result && typeof ScenarioEvents !== 'undefined') ScenarioEvents.emitEntityAction('unlocked',container,{unit,source:'key'});
			return result;
		},
		onComplete,
		170
	);
}

function isCellAvailableForContainerSpill(unit, container, mapX, mapY)
{
	if(mapX < 0 || mapX >= map.width || mapY < 0 || mapY >= map.height) return false;
	const unitAtPos = getUnitAtMap(mapX, mapY);
	if(unitAtPos != null && unitAtPos !== unit)
	{
		return false;
	}
	let wallTile = wallsLayer.getTileAt(mapX, mapY);
	if(wallTile != null)
	{
		if(wallTile.properties['collides'] === true) return false;
	}
	const ents = Entity.getEntitiesAtMap(mapX, mapY);
	if(ents != null && ents.length > 0)
	{
		for(let i = 0; i < ents.length; i++)
		{
			const ent = ents[i];
			if(ent === container) return false;
			if(typeof ent.canStepOn === 'function' && ent.canStepOn(unit) !== true)
			{
				return false;
			}
		}
	}
	return true;
}

function getContainerSpillCells(unit, container)
{
	let result = [];
	let used = {};
	function addCell(x, y)
	{
		const key = x + ':' + y;
		if(used[key] === true) return;

		if(isCellAvailableForContainerSpill(unit, container, x, y))
		{
			result.push({ x: x, y: y });
			used[key] = true;
		}
	}
	addCell(unit.mapX, unit.mapY);
	for(let y = unit.mapY - 1; y <= unit.mapY + 1; y++)
	{
		for(let x = unit.mapX - 1; x <= unit.mapX + 1; x++)
		{
			addCell(x, y);
		}
	}
	for(let y = container.mapY - 1; y <= container.mapY + 1; y++)
	{
		for(let x = container.mapX - 1; x <= container.mapX + 1; x++)
		{
			addCell(x, y);
		}
	}
	if(result.length <= 0)
	{
		result.push({ x: unit.mapX, y: unit.mapY });
	}
	return result;
}

function getOrCreateGroundItemEntityAtMap(scene, mapX, mapY)
{
	let itemEntity = getGroundItemEntityAtMap(mapX, mapY);

	if(itemEntity == null)
	{
		itemEntity = ItemEntity.create(scene, 0, 0, true, [], 'item');
		itemEntity.setPositionFromMap(mapX, mapY);
		itemEntity.start(false);
		entities.push(itemEntity);
	}

	return itemEntity;
}

//---------------------------- ContainerEntity class ----------------------------
class ContainerEntity extends ItemEntity
{
	constructor(scene, x, y, visible=true, items=[], configName='chest')
	{
		super(scene, x, y, visible, items, configName);
		this.normalizeMonsterSpawnFeatures();
		this.updateSprite();
	}

	static create(scene, x, y, visible=true, items=[], configName='chest')
	{
		return new ContainerEntity(scene, x, y, visible, items, configName);
	}

	normalizeMonsterSpawnFeatures()
	{
		if(this.features.monsterSpawnResolved == null) this.features.monsterSpawnResolved = false;
		if(this.features.monsterSpawn === undefined) this.features.monsterSpawn = null;
	}

	onDeserialize(storedData)
	{
		this.normalizeMonsterSpawnFeatures();
		const storedFeatures = storedData != null ? storedData.features : null;
		// Backward compatibility
		if(storedFeatures == null || storedFeatures.monsterSpawnResolved == null) this.features.monsterSpawnResolved = true;
	}

	setDepthFromBottom(offset=null)
	{
		let depthOffset = offset;
		if(depthOffset == null)
		{
			if(this.features != null && this.features.depthOffset != null)
			{
				depthOffset = this.features.depthOffset;
			}
			else if(this.config != null && this.config.depthOffset != null)
			{
				depthOffset = this.config.depthOffset;
			}
			else if(this.features != null && this.features.containerType === 'tall')
			{
				depthOffset = 0;
			}
			else
			{
				depthOffset = -16;
			}
		}
		if(this.features != null && this.features.containerType === 'tall' && this.features.open === true)
		{
			depthOffset += 1.0;
		}
		super.setDepthFromBottom(depthOffset);
	}

	getSpriteKeyForState(isOpen)
	{
		return this.getTextureKeyForState(isOpen ? 'open' : 'closed');
	}

	getVisualState()
	{
		if(LockSystem.isLocked(this)) return 'locked';
		return this.features.open ? 'open' : 'closed';
	}

	start(showStart=true)
	{
		this.normalizeMonsterSpawnFeatures();
		super.start(showStart);
		this.updateSprite();
		HiddenSystem.syncVisibility(this);
	}

	syncVisuals()
	{
		this.updateSprite();
	}

	syncStackSprites()
	{
		for(let i = 0; i < this.stackSprites.length; i++)
		{
			this.stackSprites[i].destroy();
		}
		this.stackSprites = [];
	}

	getTextureKeyForState(state)
	{
		if(state === 'locked' && this.config.spriteLocked != null)
		{
			if(this.scene == null || this.scene.textures == null || this.scene.textures.exists(this.config.spriteLocked))
				return this.config.spriteLocked;
		}
		if(state === 'open' && this.config.spriteOpen != null) return this.config.spriteOpen;
		if(state === 'closed' && this.config.spriteClosed != null) return this.config.spriteClosed;
		return this.config.sprite;
	}

	getFrameForState(state)
	{
		if(state === 'locked' && this.config.frameLocked != null) return this.config.frameLocked;
		if(state === 'open') return this.config.frameOpen ?? 0;
		return this.config.frameClosed ?? 0;
	}

	getVisualDescriptor(state=null)
	{
		if(state == null) state = this.getVisualState();

		return {
			texture:this.getTextureKeyForState(state),
			frame:this.getFrameForState(state)
		};
	}

	getTransitionDepthForState(state)
	{
		if(this.features.containerType === 'tall' && state === 'open') return this.depth+1.0;
		return this.depth+0.01;
	}

	updateSprite()
	{
		const visual = this.getVisualDescriptor();
		this.setTexture(visual.texture,visual.frame);
		this.setScale(this.config.scale || 1.0);
		this.setDepthFromBottom();
	}

	canAccessItems(unit)
	{
		if(HiddenSystem.isHidden(this)) return false;
		if(unit == null) return false;
		if(this.features.open !== true || LockSystem.isLocked(this)) return false;
		if(this.features.containerType === 'low') return unit.mapX === this.mapX && unit.mapY === this.mapY;
		return false;
	}

	canStepOn(unit)
	{
		return this.features.containerType !== 'tall';
	}

	open()
	{
		if(this.features.open) return false;
		this.features.open = true;
		this.updateSprite();
		if(typeof ScenarioEvents !== 'undefined') ScenarioEvents.emitEntityAction('opened',this,{unit:null,source:'direct'});
		return true;
	}

	close(force=false)
	{
		if(!this.features.open) return false;
		if(!force && !OpenableSystem.canClose(this)) return false;
		this.features.open = false;
		this.updateSprite();
		if(typeof ScenarioEvents !== 'undefined') ScenarioEvents.emitEntityAction('closed',this,{unit:null,source:force ? 'forced' : 'auto'});
		return true;
	}

	openForUnit(unit,onComplete=null)
	{
		if(this.features.open)
		{
			if(onComplete != null) onComplete(true,null);
			return true;
		}
		if(this._unlocking === true)
		{
			if(onComplete != null) onComplete(false,'busy');
			return false;
		}

		const finishOpen = () =>
		{
			playContainerToggleEffect(this,true,() =>
			{
				if(onComplete != null) onComplete(true,null);
			},unit);
		};

		if(!LockSystem.isLocked(this))
		{
			finishOpen();
			return null;
		}
		const plan = LockSystem.prepareUnlock(unit,this);
		if(plan.success !== true)
		{
			if(onComplete != null) onComplete(false,plan.reason);
			return false;
		}
		playContainerUnlockEffect(this,unit,plan,success =>
		{
			if(success !== true)
			{
				if(onComplete != null) onComplete(false,'unlock_failed');
				return;
			}
			finishOpen();
		});
		return null;
	}

	getUseCost(unit)
	{
		return {
			abilityPointCost: 0,
			movePointCost: 1
		};
	}

	canUse(unit)
	{
		if(HiddenSystem.isHidden(this)) return false;
		if(unit == null || this._unlocking === true) return false;
		const dx = Math.abs(this.mapX-unit.mapX);
		const dy = Math.abs(this.mapY-unit.mapY);
		if(dx > 1 || dy > 1) return false;
		if(dx === 0 && dy === 0) return false;
		if(this.features.open && !OpenableSystem.canClose(this)) return false;
		return true;
	}

	spillItemsToNearbyCells(unit, onComplete = null)
	{
		let spilledItems = [];
		while(this.getItemCount() > 0)
		{
			const item = this.removeItem(0);
			if(item != null) spilledItems.push(item);
		}
		if(spilledItems.length <= 0)
		{
			if(onComplete != null) onComplete();
			return;
		}
		const cells = getContainerSpillCells(unit, this);
		let finished = 0;
		const onItemComplete = () =>
		{
			finished++;
			if(finished >= spilledItems.length)
			{
				this.updateSprite();
				if(onComplete != null) onComplete();
			}
		};
		for(let i = 0; i < spilledItems.length; i++)
		{
			const item = spilledItems[i];
			const cell = cells[randomInt(0, cells.length - 1)];
			playContainerSpillItemEffect(this, cell.x, cell.y, item, () =>
			{
				const groundItems = getOrCreateGroundItemEntityAtMap(this.scene, cell.x, cell.y);
				groundItems.addItem(item);
				onItemComplete();
			});
		}
	}

	use(unit,context={},callbackObject=null)
	{
		if(!this.canUse(unit))
		{
			finishUseAction(callbackObject,{success:false,reason:'unavailable',abilityPointCost:0,movePointCost:0});
			return false;
		}
		const finishContainerUse = () =>
		{
			finishUseAction(callbackObject,{success:true,abilityPointCost:0,movePointCost:1});
		};
		if(this.features.open)
		{
			playContainerToggleEffect(this,false,finishContainerUse,unit);
			return false;
		}
		this.openForUnit(unit,(success,reason) =>
		{
			if(success !== true)
			{
				finishUseAction(callbackObject,{
					success:false,
					reason:reason || 'locked',
					abilityPointCost:0,
					movePointCost:0
				});
				return;
			}
			this.processFirstOpen(unit,finishContainerUse);
		});
		return false;
	}

	getMonsterSpawnProbability()
	{
		const config = this.features.monsterSpawn;
		if(config == null) return 0;
		const probability = Number(config.probability);
		if(!Number.isFinite(probability))return 0;
		return Math.max(0, Math.min(1, probability));
	}

	//Resolves the one-time random event immediately.
	// Actual monster creation happens later, after spillOnOpen has completed.
	// This prevents a repeated input or callback from resolving the same container twice.
	prepareFirstOpenMonsterSpawn()
	{
		this.normalizeMonsterSpawnFeatures();
		if(this.features.monsterSpawnResolved === true) return {resolved: false, shouldSpawn: false, reason: 'already_resolved', config: null};
		// The event is now permanently resolved
		this.features.monsterSpawnResolved = true;
		const config = this.features.monsterSpawn;
		if(config == null) return {resolved: true, shouldSpawn: false, reason: 'no_config', config: null};
		const probability = this.getMonsterSpawnProbability();
		if(probability <= 0) return {resolved: true, shouldSpawn: false, reason: 'zero_probability', config: clone(config)};
		if(Math.random() >= probability) return {resolved: true, shouldSpawn: false, reason: 'probability_failed', config: clone(config)};
		return {resolved: true, shouldSpawn: true, reason: 'probability_succeeded', config: clone(config)};
	}

	spawnPreparedMonsters(spawnAttempt, triggerUnit, onComplete = null)
	{
		if(spawnAttempt == null || spawnAttempt.shouldSpawn !== true || spawnAttempt.config == null)
		{
			if(onComplete != null)
			{
				onComplete({
					success: false,
					reason: spawnAttempt != null ? spawnAttempt.reason : 'no_spawn_attempt',
					requestedCount: 0,
					plannedMonsterTypes: [],
					spawnedUnits: [],
					spawnCells: [],
					factionId: null
				});
			}
			return;
		}
		const spawnConfig = clone(spawnAttempt.config);
		// Items spilled from a wardrobe create passable ItemEntity objects.
		// By default, container monsters are allowed to appear on such passable entity cells.
		// An explicit value in monsterSpawn overrides this default.
		if(spawnConfig.allowPassableEntityCells == null) spawnConfig.allowPassableEntityCells = true;
		MonsterSpawner.spawn({source: this, scene: this.scene, triggerUnit: triggerUnit, config: spawnConfig},
			result =>
			{
				// Called only after every monster spawn animation in the batch has completed.
				if(onComplete != null) onComplete(result);
			}
		);
	}

	processFirstOpen(unit, onComplete = null)
	{
		// Resolve the one-time random event before starting any asynchronous item animations.
		const spawnAttempt = this.prepareFirstOpenMonsterSpawn();
		
		const afterSpill = () =>
		{
			this.spawnPreparedMonsters(spawnAttempt, unit, () => {if(onComplete != null)onComplete();});
		};

		const shouldResolveSpill =	this.features.containerType === 'tall' && this.features.spillOnOpen === true && this.features.spilled !== true;
		if(!shouldResolveSpill)
		{
			afterSpill();
			return;
		}
		// spilled marks the one-time event itself, not merely the presence of items.
		// An empty wardrobe opened for the first time therefore will not spill newly inserted items on a later opening.
		this.features.spilled = true;
		if(this.getItemCount() <= 0)
		{
			afterSpill();
			return;
		}
		// Wait until every item animation and ItemEntity creation has completed, then create monsters.
		this.spillItemsToNearbyCells(unit, afterSpill);
	}

	makeMove()
	{
		if(this.features.open && OpenableSystem.shouldAutoClose(this) && getUnitAtMap(this.mapX,this.mapY) == null) this.close();
		super.makeMove();
	}
}