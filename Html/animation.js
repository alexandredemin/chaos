//---------------------------- Animation classes ----------------------------

// Scene-owned lifetime: release visual resources before continuing gameplay.
// Phaser callbacks may be inside tween, sprite or particle update iterations;
// defer normal completion to a microtask so those iterations can finish safely.
class AnimationLifecycle
{
	static scenes = new WeakMap();

	constructor(scene,dispose,callback,options=null)
	{
		this.dispose=dispose;
		this.callback=callback;
		this.closed=false;
		this.queued=false;
		let lifetimes=AnimationLifecycle.scenes.get(scene);
		if(!lifetimes)
		{
			lifetimes=new Set();
			AnimationLifecycle.scenes.set(scene,lifetimes);
			const cancelAll=()=>{
				scene.events.off('shutdown',cancelAll);
				scene.events.off('destroy',cancelAll);
				AnimationLifecycle.scenes.delete(scene);
				for(const life of [...lifetimes])life.cancel();
			};
			scene.events.once('shutdown',cancelAll);
			scene.events.once('destroy',cancelAll);
		}
		this.lifetimes=lifetimes;
		lifetimes.add(this);
		this.guard=options&&AsyncGuard.wrap(options.label,()=>this.finish(true),{
			timeoutMs:options.timeoutMs,
			data:options.data,
			onCancel:()=>this.cancel()
		});
	}

	// Only the first completion wins; a late engine callback cannot resume a new game.
	complete()
	{
		if(this.closed||this.queued)return;
		this.queued=true;
		queueMicrotask(()=>this.resolve());
	}

	resolve()
	{
		if(this.closed)return;
		if(this.guard)
		{
			if(!this.guard())this.cancel();
		}
		else this.finish(true);
	}

	cancel(){this.finish(false);}

	finish(notify)
	{
		if(this.closed)return;
		this.closed=true;
		this.lifetimes.delete(this);
		const dispose=this.dispose,callback=this.callback,guard=this.guard;
		this.lifetimes=this.dispose=this.callback=this.guard=null;
		if(!notify&&guard)guard.cancel();
		dispose();
		if(notify&&callback)callback();
	}

	static forEffect(effect,callbackObject,options=null,reusable=false)
	{
		return effect.lifecycle=new AnimationLifecycle(effect.scene,
			()=>this.releaseEffect(effect,reusable),()=>callbackObject?.onCallback(),options);
	}

	static follow(effect)
	{
		effect.animationCamera=cam;
		cam.startFollow(effect);
	}

	static releaseEffect(effect,reusable)
	{
		effect.lifecycle=null;
		// Do not stop a camera already following a different object.
		if(effect.animationCamera?._follow===effect)effect.animationCamera.stopFollow();
		effect.animationCamera=null;
		if(effect.tween)
		{
			effect.tween.remove();
			effect.tween=null;
		}
		// Phaser 3.55 ParticleEmitterManager owns its emitters. Detach first,
		// without leaving a death callback or follow reference in the old emitter.
		if(effect.emitter)
		{
			effect.emitter.onParticleDeath();
			effect.emitter.stop();
			effect.emitter.stopFollow();
			effect.emitter.remove();
			effect.emitter=null;
		}
		if(effect.particles)
		{
			if(effect.particles.scene)effect.particles.destroy();
			effect.particles=null;
		}
		if(!effect.scene)return; // The scene may already have destroyed its children.
		effect.anims?.stop();
		if(reusable)effect.setActive(false).setVisible(false);
		else effect.destroy();
	}

	static timeout(label,duration=0)
	{
		// Preserve long projectile durations; fallback is only for missing callbacks.
		return {label,timeoutMs:Math.max(5000,Math.ceil(duration)+4000)};
	}
}

// A loss sequence owns just the current visual (hit -> damage -> disappearance).
// Only this manager owns the lethal outcome and the existing 5s sequence guard.
class LossesAnimationManager
{
	animationQueue = [];
	current = null;
	lifecycle = null;

	constructor(scene,x,y)
	{
		this.scene=scene;
	}

	onCallback()
	{
		this.current=null;
		this.animateLosses();
	}

	abortAnimations()
	{
		this.current?.lifecycle?.cancel();
		this.current=null;
		this.animationQueue.length=0;
		this.unit=null;
		this.scene=null;
		this.lifecycle=null;
	}

	animateLosses()
	{
		if(!this.lifecycle||this.lifecycle.closed)return;
		if(this.animationQueue.length)
		{
			const Effect=this.animationQueue.pop(),unit=this.unit;
			const anim=this.current=new Effect(this.scene,unit.x,unit.y);
			anim.playAt(unit.x,unit.y,unit,this);
			return;
		}
		this.lifecycle.resolve();
	}

	playAt(x,y,unit,callbackObject,callbackMethod,config,callbackArgs=null)
	{
		this.unit=unit;
		this.lifecycle=new AnimationLifecycle(this.scene,()=>this.abortAnimations(),()=>{
			// Normal completion and timeout use the same lethal outcome.
			// Cancellation/scene shutdown must never apply a new gameplay action.
			if(config.killed&&unit&&!unit.died)unit.die();
			if(typeof callbackObject==='function')callbackObject.apply(null,callbackArgs||[]);
			else if(callbackMethod!=null&&typeof callbackObject?.[callbackMethod]==='function')
				callbackObject[callbackMethod].apply(callbackObject,callbackArgs||[]);
			else callbackObject?.onCallback?.();
		},{label:'losses_animation',timeoutMs:5000,data:{
			unitId:unit?.id,unitName:unit?.config?.name,killed:!!config.killed,damaged:!!config.damaged,hit:!!config.hit
		}});
		if(config.killed)this.animationQueue.push(DisappearanceAnimation);
		if(config.damaged)this.animationQueue.push(DamageAnimation);
		if(config.hit)this.animationQueue.push(HitAnimation);
		this.animateLosses();
	}
}

class HitAnimation extends Phaser.GameObjects.RenderTexture
{
	tween = null;
	lifecycle = null;

	constructor(scene,x,y)
	{
		super(scene,x,y,128,128);
		this.setDepth(10000);
		const circle=scene.add.circle(x,y,64,0xFFFFFF);
		const circle2=scene.add.circle(x,y,48,0x000000);
		circle.setVisible(false);
		circle2.setVisible(false);
		this.setOrigin(0.5,0.5);
		this.clear();
		this.draw(circle,0.5*circle.width,0.5*circle.height);
		this.erase(circle2,0.5*circle.width,0.5*circle.height);
		this.setScale(0);
		circle.destroy();
		circle2.destroy();
		this.setActive(false).setVisible(false);
		scene.add.existing(this);
	}

	playAt(x,y,unit,callbackObject)
	{
		const life=AnimationLifecycle.forEffect(this,callbackObject);
		this.setActive(true).setVisible(true).setPosition(x,y);
		this.tween=this.scene.tweens.add({
			targets:this,
			alpha:{start:0,to:1},
			scale:{start:0,to:0.125},
			ease:'Linear',
			duration:250,
			yoyo:false,
			repeat:1,
			paused:true,
			onComplete:()=>life.complete()
		});
		this.tween.play();
	}
}

class DamageAnimation extends Phaser.GameObjects.Image
{
	tween = null;
	lifecycle = null;

	constructor(scene,x,y)
	{
		super(scene,x,y,'flash');
		this.setDepth(10000);
		this.scale=0.125;
		this.setActive(false).setVisible(false);
		scene.add.existing(this);
	}

	playAt(x,y,unit,callbackObject)
	{
		const life=AnimationLifecycle.forEffect(this,callbackObject);
		this.setActive(true).setVisible(true).setPosition(x,y);
		this.tween=this.scene.tweens.add({
			targets:this,
			alpha:{start:0,to:1},
			scale:{start:0.075,to:0.150},
			ease:'Linear',
			duration:250,
			yoyo:false,
			repeat:1,
			paused:true,
			onComplete:()=>life.complete()
		});
		this.tween.play();
	}
}

class DisappearanceAnimation extends Phaser.GameObjects.Sprite
{
	lifecycle = null;

	constructor(scene,x,y)
	{
		super(scene,x,y,'explosion');
		this.setDepth(10000);
		this.scale=0.150;
		this.setActive(false).setVisible(false);
		scene.add.existing(this);
		if(!scene.anims.exists('explosion'))scene.anims.create({
			key:'explosion',
			frames:scene.anims.generateFrameNumbers('explosion',{start:0,end:5}),
			frameRate:14,
			repeat:0
		});
	}

	playAt(x,y,unit,callbackObject)
	{
		const life=AnimationLifecycle.forEffect(this,callbackObject);
		if(unit)unit.visible=false;
		this.setActive(true).setVisible(true).setPosition(x,y);
		this.once('animationcomplete',()=>life.complete());
		this.anims.hideOnComplete=true;
		this.anims.play('explosion',true);
	}
}

class PortalAnimation extends Phaser.GameObjects.Sprite
{
	lifecycle = null;

	constructor(scene,x,y)
	{
		super(scene,x,y,'portal');
		this.setDepth(10000);
		this.scale=0.150;
		this.setActive(false).setVisible(false);
		scene.add.existing(this);
		if(!scene.anims.exists('portal'))scene.anims.create({
			key:'portal',
			frames:scene.anims.generateFrameNumbers('portal'),
			frameRate:14,
			repeat:0
		});
	}

	playAt(x,y,callbackObject)
	{
		const life=AnimationLifecycle.forEffect(this,callbackObject,AnimationLifecycle.timeout('portal_animation'));
		this.setActive(true).setVisible(true).setPosition(x,y);
		this.once('animationcomplete',()=>life.complete());
		this.anims.hideOnComplete=true;
		this.anims.play('portal',true);
	}
}

// Shared projectile lifetime, with the original trajectory and particle configs.
class ProjectileAnimation extends Phaser.GameObjects.Image
{
	tween = null;
	particles = null;
	emitter = null;
	lifecycle = null;
	animationCamera = null;

	constructor(scene,x,y,texture,scale)
	{
		super(scene,x,y,texture);
		this.setDepth(10000);
		this.scale=scale;
		this.setActive(false).setVisible(false);
		scene.add.existing(this);
	}

	fly(x,y,targetX,targetY,callbackObject,texture,emitterConfig,label,tweenProps={})
	{
		this.setPosition(x,y);
		const duration=Math.max(250,4*Phaser.Math.Distance.Between(x,y,targetX,targetY));
		const life=AnimationLifecycle.forEffect(this,callbackObject,AnimationLifecycle.timeout(label,duration));
		this.tween=this.scene.tweens.add({
			targets:this,
			x:targetX,
			y:targetY,
			...tweenProps,
			ease:'Linear',
			duration,
			yoyo:false,
			paused:true,
			onComplete:()=>life.complete()
		});
		this.setActive(true).setVisible(true);
		this.particles=this.scene.add.particles(texture);
		this.particles.setDepth(10000);
		this.emitter=this.particles.createEmitter(emitterConfig);
		this.emitter.start();
		this.emitter.startFollow(this);
		AnimationLifecycle.follow(this);
		this.tween.play();
	}
}

class ThrowSpellAnimation extends ProjectileAnimation
{
	constructor(scene,x,y){super(scene,x,y,'portal',0.15);}

	playAt(x,y,targetX,targetY,callbackObject)
	{
		this.fly(x,y,targetX,targetY,callbackObject,'portal',{
			scale: { start: 0.1, end: 0 },
			lifespan: 200, // 500,
			speedX: { min: -20, max: 20 },
			speedY: { min: -20, max: 20 },
			blendMode: 'ADD',
			quantity: 10, //5,
			trackVisible: true,
		},'throw_spell_animation');
	}
}

class FireballAnimation extends ProjectileAnimation
{
	constructor(scene,x,y){super(scene,x,y,'fireball',0.1);this.rotation=0;}

	playAt(attackUnit,defendUnit,callbackObject)
	{
		this.fly(attackUnit.x,attackUnit.y,defendUnit.x,defendUnit.y,callbackObject,'fireball',
			{
			scale: { start: 0.15, end: 0, ease: 'Power3' },
			lifespan: { min: 500, max: 1000 },
			speedX: { min: -10, max: 10 },
			speedY: { min: -10, max: 10 },
			blendMode: 'ADD',
			quantity: 5,
			trackVisible: true,
		},'fireball_animation',{scale:0.2,rotation:2*3.14});
	}
}

// One reusable anchor per GameScene; every particle manager/emitter is temporary.
class GasAnimation extends Phaser.GameObjects.Image
{
	particles = null;
	emitter = null;
	lifecycle = null;

	constructor(scene,x,y)
	{
		super(scene,x,y);
		this.setDepth(10000);
		this.setActive(false).setVisible(false);
		scene.add.existing(this);
	}

	playAt(unit,callbackObject)
	{
		if(this.lifecycle)throw new Error('Gas animation already playing');
		const life=AnimationLifecycle.forEffect(this,callbackObject,{label:'gas_animation',timeoutMs:10000},true);
		this.setPosition(unit.x,unit.y).setActive(true).setVisible(true);
		this.particles=this.scene.add.particles('gas');
		this.particles.setDepth(10000);
		const emitter=this.emitter=this.particles.createEmitter({
			alpha: { start: 0.75, end: 0 },
			scale: { start: 0.125, end: 1.0 },
			rotate: { min: -180, max: 180 },
			speed: 20,
			lifespan: { min: 2500, max: 3500 },
			blendMode: 'ADD',
			frequency: 100,
			maxParticles: 10
		});
		emitter.start();
		emitter.onParticleDeath(()=>{
			if(emitter.alive.length===0)life.complete();
		},this);
		emitter.startFollow(this);
	}
}

class LightningAnimation
{
	tween = null;
	scene = null;
	graphics = null;
	lifecycle = null;
	x1 = 0;
	y1 = 0;
	x2 = 0;
	y2 = 0;
	prev = 0;

	constructor(scene){this.scene=scene;}

    perpendicular(p1,p2)
    {
        let len=Math.sqrt((p2[0]-p1[0])*(p2[0]-p1[0])+(p2[1]-p1[1])*(p2[1]-p1[1]));
        let n = [(p2[0]-p1[0])/len,(p2[1]-p1[1])/len];
        let n2= [-n[1],n[0]];
        return n2;
    }

    createLightning(startX, startY, endX, endY)
    {
        let segmentList = [];
        segmentList.push([[startX,startY],[endX,endY],[0]]);
        let dist = Math.sqrt((endX-startX)*(endX-startX)+(endY-startY)*(endY-startY));
        let maximumOffset = dist/8;
        let maxIteration = 6;
        let offsetAmount = maximumOffset;
        for(let i=0; i<maxIteration; i++)
        {
            let segmentList2 = [];
            segmentList.forEach(segment => {
                let midPoint = [(segment[0][0]+segment[1][0])/2, (segment[0][1]+segment[1][1])/2];
                let shift = this.perpendicular(segment[0],segment[1]);
                let r = randomInt(-offsetAmount,offsetAmount);
                shift[0] = shift[0]*r;
                shift[1] = shift[1]*r;
                midPoint[0] = midPoint[0] + shift[0];
                midPoint[1] = midPoint[1] + shift[1];
                segmentList2.push([segment[0],midPoint,segment[2]]);
                segmentList2.push([midPoint,segment[1],segment[2]]);

                if(Math.random() > 0.75)
                {
                    let dirlen = randomFloat(0.5,0.7);
                    let direction = [(midPoint[0]-segment[0][0])*dirlen,(midPoint[1]-segment[0][1])*dirlen];
                    let angle = randomFloat(-0.5,0.5);
                    let newdir = [ (direction[0]*Math.cos(angle) - direction[1]*Math.sin(angle)), (direction[0]*Math.sin(angle) + direction[1]*Math.cos(angle)) ];
                    let segEnd = [(midPoint[0]+newdir[0]), (midPoint[1]+newdir[1])];
                    segmentList2.push([midPoint, segEnd, (segment[2]+1)]);
                }
            });
            segmentList = segmentList2;
            offsetAmount = offsetAmount/2;
        }
        return segmentList;
    }

    drawSegments(seg,thikness,color,alpha)
    {
        seg.forEach(segment => {
            let th = Math.max(1,(thikness - segment[2]));
            this.graphics.lineStyle(th, color, alpha);
            this.graphics.beginPath();
            this.graphics.moveTo(segment[0][0], segment[0][1]);
            this.graphics.lineTo(segment[1][0], segment[1][1]);
            this.graphics.closePath();
            this.graphics.strokePath();
        });
    }

    draw()
    {
        this.graphics.clear();
        let scl = 0.5;
        this.graphics.setScale(scl);
        let dx = randomInt(-1,1)/scl*16;
        let dy = randomInt(-1,1)/scl*16;
        let x1 = this.x1/scl;
        let y1 = this.y1/scl;
        let x2 = this.x2/scl;
        let y2 = this.y2/scl;
        if((Math.abs(x1 - (x2 + dx))<8) && (Math.abs(y1 - (y2 + dx))<8))
        {
            dx = 0;
            dy = 0;
        }
        let seg = this.createLightning(x1, y1, this.x2/scl + dx, this.y2/scl +dy);
        this.drawSegments(seg,5,0xffffff,0.1);
        this.drawSegments(seg,1,0xffffff,1);
    }

	onUpdate()
	{
		if(this.lifecycle?.closed||!this.graphics?.scene||!this.tween)return;
		const cur=Math.floor(this.tween.getValue());
		if(cur!==this.prev)
		{
			cam.flash();
			this.draw();
			this.prev=cur;
		}
	}

	playAt(x,y,targetX,targetY,callbackObject)
	{
		const life=this.lifecycle=new AnimationLifecycle(this.scene,()=>{
			this.tween?.remove();
			this.tween=null;
			if(this.graphics?.scene)this.graphics.destroy();
			this.graphics=this.scene=this.lifecycle=null;
		},()=>callbackObject?.onCallback(),AnimationLifecycle.timeout('lightning_animation',1000));
		this.graphics=this.scene.add.graphics();
		this.graphics.setDepth(10000);
		this.prev=0;
		this.x1=x;
		this.y1=y;
		this.x2=targetX;
		this.y2=targetY;
		this.tween=this.scene.tweens.addCounter({
			from:0,
			to:100,
			duration:1000,
			paused:true,
			onUpdate:()=>this.onUpdate(),
			onComplete:()=>life.complete()
		});
		this.tween.play();
		this.draw();
	}
}

class JumpAnimation extends ProjectileAnimation
{
	constructor(scene,unit)
	{
		super(scene,unit.x,unit.y,unit.texture,unit.config.scale);
		this.flipX=unit.flipX;
	}

	playAt(unit,targetX,targetY,callbackObject)
	{
		this.flipX=unit.flipX;
		const flipX=unit.flipX?-1:1;
		this.fly(unit.x,unit.y,targetX,targetY,callbackObject,this.texture,{
			scaleY: { start: unit.scaleY, end: 0 },
			scaleX: {start: flipX * unit.scaleX, end: 0},
			lifespan: 200,
			frequency: 10,
			quantity: 1,
			trackVisible: true,
		},'jump_animation');
	}
}
