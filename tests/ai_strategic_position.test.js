// S1.7.1: actual production topology, pure hypothetical states and physical detours.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..','Html','aicontrol'),ctx=vm.createContext({});
for(const f of ['aiconfig.js','aiheap.js','aistrategicgeometry.js','aitopologygraph.js','aistrategicposition.js'])
	vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx,{filename:f});
const get=s=>vm.runInContext(s,ctx),Topology=get('AITopologyGraph'),Position=get('AIStrategicPosition'),Geometry=get('AIPositionGeometry');
const close=(a,b)=>assert(Math.abs(a-b)<1e-10,`${a} != ${b}`),plain=v=>JSON.parse(JSON.stringify(v));
function fixture(rows)
{
	const width=rows[0].length,height=rows.length,groups=new Map();
	for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(/[A-Z]/.test(rows[y][x]))
	{
		const key=rows[y][x];if(!groups.has(key))groups.set(key,[]);groups.get(key).push([x,y]);
	}
	const rooms=[...groups].map(([id,cells])=>{
		const x=Math.min(...cells.map(p=>p[0])),y=Math.min(...cells.map(p=>p[1]));
		return {id,x,y,w:Math.max(...cells.map(p=>p[0]))-x+1,h:Math.max(...cells.map(p=>p[1]))-y+1};
	});
	const graph=Topology.build({width,height,isWall:(x,y)=>rows[y][x]==='#',metadata:{rooms}}),
		id=key=>graph.zones.find(z=>z.sourceRoomId===key).id,
		pos=key=>[graph.zones[id(key)-1].x,graph.zones[id(key)-1].y],
		enemy=(key,id=key,wizard=false,strength=3)=>{const [x,y]=pos(key);return {id,x,y,wizard,strength};},
		evalPosition=(held=[],enemies=[enemy('E','enemy',true)])=>new Position(graph,{home:pos('W'),heldZones:held.map(id),enemies},{referenceMove:1});
	return {graph,id,pos,enemy,evalPosition};
}
const zone=(p,f,key)=>p.zones.find(z=>z.zoneId===f.id(key));
{
	const f=fixture(['W.A.K.B.E']),ev=f.evalPosition(['K']),base=ev.evaluate(),released=ev.evaluate({heldZones:[]});
	assert.equal(base.territory.safeCount,2);assert.equal(base.territory.accessibleCount,4);
	assert.equal(zone(base,f,'K').secure,false,'a contested approach to a HOLD boundary is not safe rear territory');
	assert.equal(zone(base,f,'W').enemyETA,null);assert.equal(zone(released,f,'W').enemyETA,8);
	assert(base.score>released.score);assert(base.components.wizardSecurity>released.components.wizardSecurity);
	close(base.score,ev.evaluate({heldZones:[f.id('A'),f.id('K')]}).score);
	const result=ev.compare({heldZones:[]},{heldZones:[f.id('B')]});
	assert(result.transitionDelta<0);assert(result.future.score>result.transition.score);close(result.gain,result.futureDelta-result.transitionDelta);
	assert.deepEqual(plain(base),plain(ev.evaluate()),'hypothetical calls do not mutate actual snapshot');
	const e2=f.evalPosition(['A','K']),b=e2.evaluate();
	assert.equal(e2.evaluate({heldZones:[f.id('A')]}).components.wizardSecurity,b.components.wizardSecurity);
	assert.equal(e2.evaluate({heldZones:[f.id('K')]}).components.wizardSecurity,b.components.wizardSecurity);
	assert(e2.evaluate({heldZones:[]}).components.wizardSecurity<b.components.wizardSecurity);
}
{
	const f=fixture(['...A...','W#####E','...B...']),ev=f.evalPosition(),one=ev.evaluate({heldZones:[f.id('A')]}),
		two=ev.evaluate({heldZones:[f.id('A'),f.id('B')]});
	assert.equal(zone(one,f,'W').enemyETA,8);assert.equal(zone(two,f,'W').enemyETA,null);
	assert.equal(zone(ev.evaluate({heldZones:[f.id('B')]}),f,'W').secure,false);
	assert(two.score>one.score);assert(two.components.wizardSecurity>one.components.wizardSecurity);
}
{
	const f=fixture(['W.K.E','.###.','.....']),ev=f.evalPosition(),base=ev.evaluate(),hold=ev.evaluate({heldZones:[f.id('K')]});
	assert.equal(zone(base,f,'W').enemyETA,4);assert.equal(zone(hold,f,'W').enemyETA,8);
	assert.equal(base.territory.safeBinary,hold.territory.safeBinary);assert(hold.territory.safeDistance>base.territory.safeDistance);
	assert(hold.score>base.score);
	const g=fixture(['W.K.Z','.###.','.....']),clean=g.evalPosition([],[g.enemy('K')]),before=clean.evaluate(),after=clean.evaluate({removedEnemyIds:['K']});
	assert.equal(zone(before,g,'Z').ownETA,8);assert.equal(zone(after,g,'Z').ownETA,4);
	// K itself becomes accessible, but Z never became unreachable.
	assert(zone(before,g,'Z').accessible);assert(after.territory.accessibleDistance>before.territory.accessibleDistance);
	close(before.components.offensivePosition,after.components.offensivePosition);
}
{
	const f=fixture(['W.A.K.B.E']),ev=f.evalPosition([],[f.enemy('K'),f.enemy('E','enemy',true)]),before=ev.evaluate(),
		clean=ev.evaluate({removedEnemyIds:['K']}),capture=ev.evaluate({removedEnemyIds:['K'],heldZones:[f.id('K')]});
	assert.equal(before.territory.accessibleCount,2);assert.equal(clean.territory.accessibleCount,4);
	assert(capture.score>clean.score);assert.equal(zone(capture,f,'K').held,true);
	assert.equal(zone(ev.evaluate({heldZones:[f.id('K')]}),f,'K').held,false,'intruder invalidates barrier');
	assert.equal(clean.zoneCount,before.zoneCount);assert.equal(clean.knownEnemyCount,2);assert.equal(clean.remainingEnemyCount,1);
	const dead=ev.evaluate({removedEnemyIds:['K','enemy']});close(dead.components.offensivePosition,before.components.offensivePosition);
	assert.equal(dead.territory.safeCount,dead.zoneCount);assert.equal(dead.wizardEnemyETA,null);
}
{
	const f=fixture(['W...Z','.###.','.....']),ev=f.evalPosition([],[{id:1,x:2,y:0,strength:4}]),before=ev.evaluate();
	assert.equal(f.graph.connections.length,1,'original graph collapses parallel passages');
	assert.equal(zone(before,f,'Z').ownETA,8,'corridor blocker only blocks the occupied passage');
	assert.equal(zone(ev.evaluate({removedEnemyIds:[1]}),f,'Z').ownETA,4);
	const g=fixture(['W...Z']),blocked=g.evalPosition([],[{id:1,x:2,y:0,strength:4}]).evaluate();
	assert.equal(zone(blocked,g,'Z').ownETA,null);assert.equal(zone(blocked,g,'Z').accessible,false);
	const h=fixture(['W.A.K.E']),behind=h.evalPosition(['K'],[h.enemy('E','enemy',true),{id:2,x:1,y:0,strength:3}]).evaluate();
	assert.equal(zone(behind,h,'W').enemyETA,1,'enemy behind the line is still a threat source');
}
{
	const f=fixture(['W.A#E']),ev=f.evalPosition(),result=ev.evaluate();
	assert.equal(result.zoneCount,2);assert.equal(result.knownEnemyCount,0);assert.equal(result.territory.safeCount,2);
	assert.equal(result.components.offensivePosition,0);assert.equal(result.components.wizardSecurity,1);
	const g=fixture(['E.A.W.B.C']),multi=g.evalPosition(['A'],[g.enemy('E','e',true),g.enemy('C','c',true)]).evaluate();
	assert.equal(zone(multi,g,'W').enemyETA,4,'second hostile player still reaches wizard');
	const pos=g.evalPosition([],[g.enemy('E','e',true),g.enemy('C','c',false,8)]),p=pos.evaluate({heldZones:[g.id('A'),g.id('B')]});
	close(p.components.offensivePosition,.7*p.offensive.wizard+.3*p.offensive.army);
	const p2=pos.evaluate({heldZones:[g.id('A')]});assert(p.offensive.army>p2.offensive.army);
	const contaminated=g.evalPosition([],[g.enemy('W','intruder')]).evaluate();
	assert.equal(contaminated.territory.accessibleCount,0);assert.equal(contaminated.components.wizardSecurity,0);
}
// Check portal graph distances against a direct cell BFS, including room interiors
// and multiple physical entrances. Test a family of blocked room combinations.
{
	const f=fixture(['WW..AA..EE','WW..AA..EE','..##..##..','BB......CC','BB..DD..CC','....DD....']);
	const g=f.graph,geo=Geometry.get(g);assert.equal(geo,Geometry.get(g));
	const start=geo.nodeAt(...f.pos('W')),startCell=geo.nodes[start].cell;
	function direct(blocked)
	{
		const d=Array(g.width*g.height).fill(Infinity),q=[startCell];d[startCell]=0;
		for(let k=0;k<q.length;k++)
		{
			const i=q[k],x=i%g.width,y=Math.floor(i/g.width);
			for(const [a,b] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]])if(a>=0&&b>=0&&a<g.width&&b<g.height)
			{
				const j=b*g.width+a;if(!g.free[j]||blocked.has(g.areaZone[j])||d[j]<Infinity)continue;
				d[j]=d[i]+1;q.push(j);
			}
		}
		return d;
	}
	for(let mask=0;mask<32;mask++)
	{
		const blocked=new Set(['A','B','C','D','E'].filter((_,i)=>mask&(1<<i)).map(f.id));
		const expected=direct(blocked),actual=geo.distances([start],blocked);
		for(let i=0;i<geo.nodes.length;i++)assert.equal(actual[i],expected[geo.nodes[i].cell],`portal distance mismatch, mask=${mask}`);
	}
	const evaluator=f.evalPosition(),candidates=['A','B','C','D'].map(f.id);
	for(let mask=0;mask<16;mask++)
	{
		const held=candidates.filter((_,i)=>mask&(1<<i)),before=evaluator.evaluate({heldZones:held});
		for(const z of candidates.filter(z=>!held.includes(z)))
		{
			const after=evaluator.evaluate({heldZones:[...held,z]});
			assert(after.components.safeTerritory+1e-10>=before.components.safeTerritory,'adding a valid HOLD cannot reduce security');
			assert(after.score+1e-10>=before.score,'adding a valid HOLD cannot reduce position score');
		}
	}
	const held=[f.id('A')],enemies=[f.enemy('E','wizard',true)],snap={home:f.pos('W'),heldZones:held,enemies};
	const ev=new Position(g,snap),before=ev.evaluate();held.length=0;enemies[0].x=0;
	assert.deepEqual(plain(ev.evaluate()),plain(before),'snapshot copies external inputs');
	assert.throws(()=>new Position(g,snap,{referenceMove:0}),/Invalid/);
	assert.throws(()=>new Position(g,snap,{positionWeights:{safeTerritory:0,accessibleTerritory:0,offensivePosition:0,wizardSecurity:0,extra:1}}),/Invalid/);
	assert.throws(()=>new Position(g,{home:[-1,0]}),/living wizard/);
	assert.equal(JSON.stringify(before).includes('Infinity'),false);assert(before.score>=0&&before.score<=100);
}
console.log('AI_STRATEGIC_POSITION_PASS: chain, redundant/combined HOLD, detours, cleanup/capture, corridor blockers, multiple players, scope, snapshot purity and 32 direct BFS comparisons');
