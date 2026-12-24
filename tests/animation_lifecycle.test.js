// Production animation classes and AsyncGuard; deterministic Phaser API fixture.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {EventEmitter}=require('node:events');
const pending=[],timers=new Map(),failures=[];
let nextTimer=0,callbacks=0;
const cam={_follow:null,startFollow(obj){this._follow=obj;},stopFollow(){this._follow=null;},flash(){}};
const drain=()=>{while(pending.length)pending.shift()();};
const fireTimeout=()=>{const [id,fn]=timers.entries().next().value;timers.delete(id);fn();};
function update(scene,fn)
{
	assert(!scene.inUpdate);
	scene.inUpdate=true;
	try {fn();} finally {scene.inUpdate=false;}
}
class ObjectFixture extends EventEmitter
{
	constructor(scene,x,y,texture)
	{
		super();Object.assign(this,{scene,x,y,texture,visible:true,active:true,width:128,height:128});
	}
	setDepth(){return this;}
	setOrigin(){return this;}
	setScale(s){this.scale=s;return this;}
	setActive(v){this.active=v;return this;}
	setVisible(v){this.visible=v;return this;}
	setPosition(x,y){this.x=x;this.y=y;return this;}
	destroy()
	{
		if(!this.scene)return;
		assert(!this.scene.inUpdate,'cannot destroy during engine iteration');
		this.scene.objects.delete(this);
		this.removeAllListeners();this.scene=null;
	}
	clear(){} draw(){} erase(){} lineStyle(){} beginPath(){} moveTo(){} lineTo(){} closePath(){} strokePath(){}
}
class RenderTextureFixture extends ObjectFixture
{
	constructor(scene,...args){super(scene,...args);scene.textures++;}
	destroy(){if(this.scene)this.scene.textures--;super.destroy();}
}
class SpriteFixture extends ObjectFixture
{
	constructor(...args){super(...args);this.anims={play:()=>{},stop:()=>{}};}
	end(){update(this.scene,()=>this.emit('animationcomplete'));}
}
class SceneFixture
{
	constructor()
	{
		this.events=new EventEmitter();
		this.objects=new Set();this.activeTweens=new Set();this.emitters=new Set();
		this.textures=0;this.inUpdate=false;this.definitions=new Set();
		const add=obj=>{this.objects.add(obj);return obj;};
		this.add={
			existing:add,circle:(...args)=>add(new ObjectFixture(this,...args)),
			graphics:()=>add(new ObjectFixture(this)),
			particles:(texture)=>{
				const manager=add(new ObjectFixture(this,0,0,texture));
				manager.createEmitter=config=>{
					const emitter={
						alive:[{}],start(){},stop(){this.stopped=true;},
						startFollow(obj){this.follow=obj;},stopFollow(){this.follow=null;},
						onParticleDeath(fn){this.death=fn;},
						remove:()=>{assert(!this.inUpdate);this.emitters.delete(emitter);},
						end:()=>update(this,()=>{emitter.alive.length=0;emitter.death?.();})
					};
					this.emitters.add(emitter);return emitter;
				};
				return manager;
			}
		};
		const addTween=config=>{
			const tween={
				config,play(){},getValue(){return 1;},
				remove:()=>{assert(!this.inUpdate,'cannot remove tween during iteration');this.activeTweens.delete(tween);},
				end:()=>update(this,()=>config.onComplete())
			};
			this.activeTweens.add(tween);return tween;
		};
		this.tweens={add:addTween,addCounter:addTween};
		this.anims={
			exists:key=>this.definitions.has(key),
			create:({key})=>{assert(!this.definitions.has(key));this.definitions.add(key);},
			generateFrameNumbers:()=>[]
		};
	}
}
const DeveloperTools={tournamentActive:false,failTournament(reason,snapshot){failures.push({reason,snapshot});}};
const context=vm.createContext({
	Phaser:{GameObjects:{Image:ObjectFixture,RenderTexture:RenderTextureFixture,Sprite:SpriteFixture},Math:{Distance:{Between:(x,y,a,b)=>Math.hypot(a-x,b-y)}}},
	cam,DeveloperTools,document:{hidden:false,addEventListener(){}},
	setTimeout(fn){const id=++nextTimer;timers.set(id,fn);return id;},
	clearTimeout(id){timers.delete(id);},queueMicrotask(fn){pending.push(fn);},
	console,Math,randomInt:()=>0,randomFloat:()=>0.5
});
const run=code=>vm.runInContext(code,context);
for(const file of ['Html/flowwatchdog.js','Html/animation.js'])run(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
const get=name=>run(name);
const Guard=get('AsyncGuard'),Lifecycle=get('AnimationLifecycle'),Loss=get('LossesAnimationManager');
const Hit=get('HitAnimation'),Damage=get('DamageAnimation'),Disappearance=get('DisappearanceAnimation');
const Portal=get('PortalAnimation'),Throw=get('ThrowSpellAnimation'),Fire=get('FireballAnimation'),Jump=get('JumpAnimation');
const Gas=get('GasAnimation'),Lightning=get('LightningAnimation');
function unit()
{
	return {x:32,y:32,id:1,texture:'unit',scaleX:0.1,scaleY:0.1,config:{name:'unit',scale:0.1},visible:true,deaths:0,
		die(){this.deaths++;this.died=true;this.visible=false;}};
}
function clean(scene,objects=0,guards=0)
{
	assert.equal(scene.objects.size,objects,'live scene objects');
	assert.equal(scene.textures,0,'temporary render textures');
	assert.equal(scene.activeTweens.size,0,'live tweens');
	assert.equal(scene.emitters.size,0,'live particle emitters');
	assert.equal(Guard.active.size,guards,'active guards');
	assert.equal(timers.size,guards,'armed timers');
	assert.equal(Lifecycle.scenes.get(scene)?.size||0,0,'live animation lifetimes');
}
const scene=new SceneFixture();
const cb={onCallback(){callbacks++;}};
function losses(config,target=unit(),callback=cb,method=null,args=null)
{
	const manager=new Loss(scene,200,200);
	manager.playAt(target.x,target.y,target,callback,method,config,args);
	return {manager,target};
}
function verifyStep(manager,Type)
{
	const effect=manager.current;
	assert(effect instanceof Type);
	assert.equal(scene.objects.size,1,'only current effect is created');
	const previous=effect.lifecycle;
	if(effect.tween)
	{
		effect.tween.end();effect.tween.end();
	}
	else effect.end();
	assert.equal(effect.scene,scene,'disposal deferred to safe boundary');
	drain();
	assert(previous.closed);
	assert.equal(effect.scene,null,'effect destroyed');
}
for(let i=0;i<200;i++)
{
	const {manager,target}=losses({hit:true});
	verifyStep(manager,Hit);
	assert.equal(target.deaths,0);clean(scene);
}
for(let i=0;i<100;i++)
{
	const {manager,target}=losses({hit:true,damaged:true,killed:true});
	verifyStep(manager,Hit);verifyStep(manager,Damage);
	assert.equal(target.visible,false);assert.equal(target.deaths,0);
	verifyStep(manager,Disappearance);
	assert.equal(target.deaths,1);clean(scene);
}
assert.equal(callbacks,300);
const receiver={call(a,b){assert.equal(this,receiver);assert.equal(a+b,3);callbacks++;}};
losses({},unit(),receiver,'call',[1,2]);clean(scene);
losses({},unit(),(a,b)=>{assert.equal(a+b,7);callbacks++;},null,[3,4]);clean(scene);
assert.equal(callbacks,302);

// Concurrent sequences are independent (no static current effect).
const a=losses({hit:true,killed:true}),b=losses({damaged:true,killed:true});
a.manager.current.tween.end();b.manager.current.tween.end();drain();
assert(a.manager.current instanceof Disappearance);assert(b.manager.current instanceof Disappearance);
a.manager.current.end();b.manager.current.end();drain();
assert.equal(a.target.deaths,1);assert.equal(b.target.deaths,1);clean(scene);

// A normal timeout tears down the current effect before the callback and death is applied once.
for(const afterHit of [false,true])
{
	const {manager,target}=losses({hit:true,killed:true});
	const hit=manager.current,late=hit.tween.config.onComplete;
	if(afterHit){hit.tween.end();drain();assert(manager.current instanceof Disappearance);}
	else hit.tween.end(); // pending normal completion must not run a second time
	const count=callbacks;
	fireTimeout();drain();late();drain();
	assert.equal(callbacks,count+1);assert.equal(target.deaths,1);clean(scene);
}
for(let i=0;i<100;i++)
{
	const p=new Portal(scene,1,1);p.playAt(1,1,cb);p.end();drain();clean(scene);
	for(const Type of [Throw,Fire,Jump])
	{
		const u=unit(),target={x:100,y:80};
		const effect=Type===Jump?new Type(scene,u):new Type(scene,1,1);
		if(Type===Throw)effect.playAt(1,1,target.x,target.y,cb);
		if(Type===Fire)effect.playAt(u,target,cb);
		if(Type===Jump)effect.playAt(u,target.x,target.y,cb);
		const emitter=effect.emitter,particles=effect.particles;
		assert.equal(cam._follow,effect);
		const replacement=i===0?{}:null;
		if(replacement)cam.startFollow(replacement);
		effect.tween.end();drain();
		assert.equal(cam._follow,replacement);cam.stopFollow();
		assert.equal(effect.scene,null);assert.equal(particles.scene,null);
		assert.equal(emitter.follow,null);assert(emitter.stopped);clean(scene);
	}
	const lightning=new Lightning(scene);lightning.playAt(1,1,100,100,cb);
	lightning.tween.end();drain();clean(scene);
}
assert.equal(scene.definitions.size,2);
assert.equal(scene.events.listenerCount('shutdown'),1);
assert.equal(scene.events.listenerCount('destroy'),1);

// GAS retains one anchor but never its previous manager, emitter, callback or follow reference.
const gas=new Gas(scene,200,200);
let stale=null;
for(let i=0;i<100;i++)
{
	const count=callbacks;
	gas.playAt(unit(),cb);
	if(stale){stale();drain();assert.equal(callbacks,count);}
	const emitter=gas.emitter,particles=gas.particles;
	stale=emitter.death;
	emitter.end();drain();
	assert.equal(callbacks,count+1);assert(!gas.active&&!gas.visible);
	assert.equal(gas.emitter,null);assert.equal(gas.particles,null);
	assert.equal(emitter.death,undefined);assert.equal(emitter.follow,null);
	assert.equal(particles.scene,null);clean(scene,1);
}
gas.playAt(unit(),cb);fireTimeout();clean(scene,1);
const portal=new Portal(scene,0,0);portal.playAt(0,0,cb);
const count=callbacks;
fireTimeout();assert.equal(callbacks,count+1);clean(scene,1);

// Explicit guard cancellation and tournament failure are non-notifying.
let state=losses({hit:true,killed:true});
state.manager.current.tween.end();
[...Guard.active][0].cancel();drain();
assert.equal(state.target.deaths,0);assert.equal(callbacks,count+1);clean(scene,1);
DeveloperTools.tournamentActive=true;
state=losses({hit:true,killed:true});
fireTimeout();drain();
assert.equal(failures.length,1);assert.equal(state.target.deaths,0);
assert.equal(callbacks,count+1);clean(scene,1);
DeveloperTools.tournamentActive=false;

// Shutdown/destroy cancels all current lifetimes without resuming gameplay.
state=losses({hit:true,killed:true});
state.manager.current.tween.end();gas.playAt(unit(),cb);
const flying=new Throw(scene,0,0);flying.playAt(0,0,80,80,cb);
scene.events.emit('shutdown');drain();
assert.equal(state.target.deaths,0);assert.equal(callbacks,count+1);
assert.equal(cam._follow,null);clean(scene,1);
assert.equal(scene.events.listenerCount('destroy'),0);
gas.destroy();clean(scene);
const restarted=new Portal(scene,1,1);restarted.playAt(1,1,cb);
scene.events.emit('destroy');drain();
assert.equal(callbacks,count+1);clean(scene);
assert.equal(scene.events.listenerCount('shutdown'),0);
console.log('P1 animation lifecycle: 1100+ effect completions, callback/timeout/cancellation and scene cleanup passed (Phaser API fixture).');
