//---------------------------- AI Test Mode ----------------------------

const AITest = {
	debugUnit: null,
	pickMode: null,
	draft: null,
	menu: null,
	menuCategory: 'orders',
	status: null,
	statusText: null,
	statusClose: null,
	statusVisible: true,
	statusNote: null,
	statusNoteUntil: 0,
	lastStatusTick: 0,
	lastPlan: null,
	consumePointer: false,
	liveRefresh: false,
	guardOverlayMode: 'none',
	guardOverlayObjects: [],
	guardOverlaySignature: null,
	pathGoal: null,
	pathRisk: 0,
	pathLimitMove: false,
	pathViewRadius: 20,
	pathSummary: '',
	dangerRadius: 10,
	tacticalRadius: 15,
	geometryCache: null,
	geometrySummary: '',

	init()
	{
		document.addEventListener('keydown', e => {
			const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
			if(tag === 'input' || tag === 'textarea' || tag === 'select') return;
			if(e.key !== 'F6' && e.key !== 'F7' && e.key !== 'F8' && e.key !== 'Escape') return;

			if(e.key === 'Escape' && this.pickMode != null)
			{
				e.preventDefault();
				this.pickMode = null;
				this.updateStatus('selection cancelled');
				this.openMenu(true);
				return;
			}
			if(e.key === 'F6')
			{
				e.preventDefault();
				this.planOnly();
			}
			else if(e.key === 'F7')
			{
				e.preventDefault();
				this.executeStep();
			}
			else if(e.key === 'F8')
			{
				e.preventDefault();
				this.openMenu();
			}
		}, true);
	},

	ensureUI()
	{
		if(this.status == null)
		{
			this.status = document.createElement('div');
			Object.assign(this.status.style, {
				position:'fixed', left:'8px', top:'8px', zIndex:'3000000', display:'none',
				background:'rgba(0,0,0,.78)', color:'#fff', padding:'6px 28px 6px 8px', border:'1px solid #777',
				font:'13px monospace', whiteSpace:'pre', pointerEvents:'auto', minWidth:'280px'
			});
			this.statusText = document.createElement('div');
			this.status.appendChild(this.statusText);
			this.statusClose = document.createElement('button');
			this.statusClose.textContent = '×';
			this.statusClose.title = 'Close AI Test status';
			Object.assign(this.statusClose.style,{position:'absolute',right:'4px',top:'3px',border:'0',background:'transparent',color:'#ddd',font:'18px sans-serif',cursor:'pointer',padding:'0 3px'});
			this.statusClose.onclick = e => { e.stopPropagation(); this.statusVisible=false; this.status.style.display='none'; this.refreshLiveRefresh(); };
			this.status.appendChild(this.statusClose);
			document.body.appendChild(this.status);
		}
		if(this.menu != null) return;

		this.menu = document.createElement('div');
		Object.assign(this.menu.style, {
			position:'fixed', left:'50%', top:'50%', transform:'translate(-50%,-50%)', zIndex:'3000001',
			width:'430px', maxWidth:'calc(100vw - 24px)', maxHeight:'calc(100vh - 24px)', overflowY:'auto', background:'rgba(12,12,12,.97)', color:'#fff',
			border:'1px solid #888', padding:'14px', font:'14px monospace', display:'none', boxSizing:'border-box'
		});
		document.body.appendChild(this.menu);
	},

	unitName(unit)
	{
		if(unit == null) return 'none';
		const player = unit.player ? unit.player.name : '?';
		return (unit.config ? unit.config.name : 'unit') + ' [' + player + '] @ ' + unit.mapX + ',' + unit.mapY;
	},

	targetName(target,targetPos)
	{
		if(target != null && !target.died) return this.unitName(target);
		if(targetPos != null) return 'position ' + targetPos[0] + ',' + targetPos[1];
		return 'none';
	},

	getCurrentState(unit)
	{
		const ai=unit&&unit.aiControl?unit.aiControl:{};
		return {enabled:false,order:ai.order||null};
	},

	getOverride(unit)
	{
		const ai=unit&&unit.aiControl?unit.aiControl:null;
		return ai&&ai.aiTestOverride&&ai.aiTestOverride.enabled===true?ai.aiTestOverride:null;
	},

	getEffectiveState(unit)
	{
		return this.getOverride(unit)||this.getCurrentState(unit);
	},

	makeDraft(unit)
	{
		const state=this.getOverride(unit)||this.getCurrentState(unit),order=state.order||null,orderState=AIOrder.state(order)||{};
		return {
			order:AIOrder.type(order)||'',
			reason:AIOrder.reason(order)||'attack',
			profile:order&&typeof order==='object'?order.profile||'auto':'auto',
			target:AIOrder.target(order),
			targetPos:AIOrder.targetPos(order),
			threatTurns:orderState.threatTurns??null,
			areaMode:orderState.areaMode||'radius',radius:orderState.radius||5
		};
	},

	setDebugUnit(unit)
	{
		if(unit == null || unit.died) return false;
		this.debugUnit = unit;
		this.draft = this.makeDraft(unit);
		this.lastPlan = null;
		this.guardOverlaySignature = null;
		this.clearGuardOverlay();
		if(AIOrder.is(this.getEffectiveState(unit).order,'move_to'))this.guardOverlayMode='waypoints';
		if(AIOrder.is(this.getEffectiveState(unit).order,'hold'))this.guardOverlayMode='hold:score';
		this.statusVisible = true;
		this.updateStatus(null,true);
		if(this.guardOverlayMode!=='none')this.refreshGuardOverlay(true);
		return true;
	},

	refreshLiveRefresh()
	{
		const menuOpen=this.menu!=null&&this.menu.style.display!=='none';
		const statusOpen=this.statusVisible&&this.status!=null&&this.status.style.display!=='none';
		this.liveRefresh=menuOpen||statusOpen||this.pickMode!=null||this.guardOverlayMode!=='none';
	},

	updateStatus(note=null,forceShow=false)
	{
		this.ensureUI();
		if(forceShow)this.statusVisible=true;
		if(note!=null)
		{
			this.statusNote=note;
			this.statusNoteUntil=(typeof performance!=='undefined'?performance.now():Date.now())+1800;
		}
		if(!this.statusVisible)
		{
			this.status.style.display='none';
			this.refreshLiveRefresh();
			return;
		}
		if(this.debugUnit == null || this.debugUnit.died)
		{
			this.status.style.display = this.pickMode ? 'block' : 'none';
			this.statusText.textContent = this.pickMode ? 'AI TEST\n' + this.pickPrompt() : '';
			return;
		}

		const game=this.getCurrentState(this.debugUnit),effective=this.getEffectiveState(this.debugUnit);
		const gameProfile=this.resolveProfile(this.debugUnit,game),effectiveProfile=this.resolveProfile(this.debugUnit,effective);
		let text='AI TEST | F6 PLAN | F7 STEP | F8 MENU\n';
		text+=this.unitName(this.debugUnit)+'\n';
		text+='GAME: '+(AIOrder.type(game.order)||'none')+' ['+gameProfile+'] -> '+this.targetName(AIOrder.target(game.order),AIOrder.targetPos(game.order));
		if(this.getOverride(this.debugUnit))
			text+='\nTEST: '+(AIOrder.type(effective.order)||'none')+' ['+effectiveProfile+'] -> '+this.targetName(AIOrder.target(effective.order),AIOrder.targetPos(effective.order))+' [ACTIVE]';
		else text+='\nTEST: override off';
		if(this.pickMode)text+='\n'+this.pickPrompt();
		const now=typeof performance!=='undefined'?performance.now():Date.now();
		if(this.statusNote&&now<this.statusNoteUntil)text+='\n'+this.statusNote;
		else if(now>=this.statusNoteUntil)this.statusNote=null;
		this.statusText.textContent=text;
		this.status.style.display='block';
		this.updateCurrentGamePanel();
		this.refreshLiveRefresh();
	},

	tick()
	{
		if(!this.liveRefresh)return;
		const now=typeof performance!=='undefined'?performance.now():Date.now();
		if(now-this.lastStatusTick<250)return;
		this.lastStatusTick=now;
		this.updateCurrentGamePanel();
		if(this.statusVisible&&this.status!=null&&this.status.style.display!=='none')this.updateStatus();
		if(this.guardOverlayMode!=='none')this.refreshGuardOverlay();
        const report=this.menu?.querySelector?.('#aiTestGraphDetails');
        if(report&&this.debugUnit?.player?.aiControl)
        {
            const planner=this.debugUnit.player.aiControl.getStrategicPlanner?.();
            if(typeof GraphStrategicPlanner!=='undefined'&&planner instanceof GraphStrategicPlanner)
                report.textContent=this.formatGraphDecision(planner);
        }
	},

	updateCurrentGamePanel()
	{
		if(this.menu==null||this.menu.style.display==='none'||this.debugUnit==null)return;
		const el=this.menu.querySelector('#aiTestCurrentGame');
		if(el==null)return;
		const current=this.getCurrentState(this.debugUnit),profile=this.resolveProfile(this.debugUnit,current);
		el.innerHTML='<b>Current game AI</b><br>Order: '+(AIOrder.type(current.order)||'none')+'<br>Profile: '+profile+'<br>Target: '+this.targetName(AIOrder.target(current.order),AIOrder.targetPos(current.order));
	},

	pickPrompt()
	{
		if(this.pickMode === 'debugUnit') return 'Click any unit to inspect (ESC cancel)';
		if(this.pickMode === 'targetUnit') return 'Click target unit (ESC cancel)';
		if(this.pickMode === 'targetPosition') return 'Click target map position (ESC cancel)';
		if(this.pickMode === 'pathGoal') return 'Click diagnostic A*/Dijkstra destination (ESC cancel)';
		return '';
	},

	openMenu(preserveDraft=false)
	{
		this.ensureUI();
		if(this.menu.style.display !== 'none')
		{
			this.closeMenu();
			return;
		}

		if((this.debugUnit == null || this.debugUnit.died) && typeof selectedUnit !== 'undefined' && selectedUnit != null && !selectedUnit.died)
			this.setDebugUnit(selectedUnit);
		if(this.debugUnit == null || this.debugUnit.died)
		{
			this.beginPick('debugUnit');
			return;
		}
		if(!preserveDraft || this.draft == null) this.draft = this.makeDraft(this.debugUnit);
		this.renderMenu();
		this.menu.style.display = 'block';
		this.refreshLiveRefresh();
		this.updateStatus();
	},

	closeMenu()
	{
		if(this.menu) this.menu.style.display = 'none';
		this.refreshLiveRefresh();
		this.updateStatus();
	},

	button(label,handler)
	{
		const b=document.createElement('button');
		b.textContent=label;
		Object.assign(b.style,{margin:'3px',padding:'5px 8px',background:'#222',color:'#fff',border:'1px solid #777',cursor:'pointer',font:'13px monospace'});
		b.onclick=handler;
		return b;
	},

	select(values,current,onChange)
	{
		const s=document.createElement('select');
		Object.assign(s.style,{background:'#111',color:'#fff',border:'1px solid #777',padding:'4px',font:'13px monospace'});
		for(const [value,label] of values)
		{
			const o=document.createElement('option');o.value=value;o.textContent=label;s.appendChild(o);
		}
		s.value=current;
		s.onchange=()=>onChange(s.value);
		return s;
	},

	renderMenu()
	{
		const unit=this.debugUnit,current=this.getCurrentState(unit),override=this.getOverride(unit);
		this.menu.innerHTML='';

		const title=document.createElement('div');title.textContent='AI TEST';title.style.fontWeight='bold';title.style.fontSize='16px';title.style.marginBottom='10px';this.menu.appendChild(title);
		const unitLine=document.createElement('div');unitLine.textContent='Unit: '+this.unitName(unit);unitLine.style.marginBottom='6px';this.menu.appendChild(unitLine);
		this.menu.appendChild(this.button('Select another unit',()=>{this.closeMenu();this.beginPick('debugUnit');}));

        const categoryLine=document.createElement('div');categoryLine.style.cssText='margin:8px 0';categoryLine.append('Category: ');
        categoryLine.appendChild(this.select([
            ['orders','Orders'],['strategy','Strategy'],['engage','Engage'],
            ['move_to','Move To'],['path','Pathfinding'],['geometry','Map geometry'],
            ['guard','Guard'],['hold','Hold'],['danger','Danger']
        ],this.menuCategory,v=>{this.menuCategory=v;this.renderMenu();}));
        this.menu.appendChild(categoryLine);

		const game=document.createElement('div');game.id='aiTestCurrentGame';
		game.style.cssText='margin:10px 0;padding:8px;border:1px solid #444;background:#171717;line-height:1.45';
		const currentProfile=this.resolveProfile(unit,current);
		game.innerHTML='<b>Current game AI</b><br>Order: '+(AIOrder.type(current.order)||'none')+'<br>Profile: '+currentProfile+'<br>Target: '+this.targetName(AIOrder.target(current.order),AIOrder.targetPos(current.order));
		this.menu.appendChild(game);

        const test=document.createElement('div');test.style.cssText='margin:10px 0;padding:8px;border:1px solid #555;line-height:1.7';
        const orderPanel=document.createElement('div');
		const orderRow=document.createElement('div');orderRow.append('Order: ');
		orderRow.appendChild(this.select([
			['','none'],['engage','Engage'],['move_to','Move To'],['guard','Guard'],['hold','Hold']
		],this.draft.order,v=>{this.draft.order=v;this.renderMenu();}));orderPanel.appendChild(orderRow);
		if(this.draft.order==='engage')
        {
            const reasonRow=document.createElement('div');reasonRow.append('Reason: ');
            reasonRow.appendChild(this.select([['attack','Attack'],['intercept','Intercept'],['cleanup','Cleanup']],this.draft.reason||'attack',v=>this.draft.reason=v));
            orderPanel.appendChild(reasonRow);
        }
        const profileRow=document.createElement('div');profileRow.append('Profile: ');
		profileRow.appendChild(this.select([
			['auto','Auto'],['cautious','Cautious'],['balanced','Balanced'],['aggressive','Aggressive'],['critical','Critical']
		],this.draft.profile,v=>this.draft.profile=v));orderPanel.appendChild(profileRow);
		if(this.draft.order==='hold')
		{
			const row=document.createElement('div');row.append('HOLD area: ');
			row.appendChild(this.select([['room','Room'],['radius','Radius']],this.draft.areaMode||'radius',v=>{this.draft.areaMode=v;this.renderMenu();}));
			row.append(' radius: ');
			const radius=document.createElement('input');radius.type='number';radius.min=1;radius.max=30;radius.value=this.draft.radius||5;radius.style.width='55px';
			radius.onchange=()=>this.draft.radius=Math.max(1,Math.min(30,Number(radius.value)||5));row.appendChild(radius);orderPanel.appendChild(row);
		}
		const target=document.createElement('div');target.id='aiTestTargetLabel';target.textContent='Target: '+this.targetName(this.draft.target,this.draft.targetPos);orderPanel.appendChild(target);
		const targetButtons=document.createElement('div');
		targetButtons.appendChild(this.button('Select unit target',()=>{this.closeMenu();this.beginPick('targetUnit');}));
		targetButtons.appendChild(this.button('Select position',()=>{this.closeMenu();this.beginPick('targetPosition');}));
		targetButtons.appendChild(this.button('Clear target',()=>{this.draft.target=null;this.draft.targetPos=null;this.renderMenu();}));
		orderPanel.appendChild(targetButtons);

		const pathRow=document.createElement('div');
		pathRow.style.cssText='margin-top:10px;padding:8px;border:1px solid #555;background:#171717';
		const pathTitle=document.createElement('div');pathTitle.textContent='PATHFINDER DIAGNOSTICS (independent of order)';pathTitle.style.fontWeight='bold';pathRow.appendChild(pathTitle);
		const goal=document.createElement('div');goal.textContent='From: '+unit.mapX+','+unit.mapY+'   To: '+(this.pathGoal?this.pathGoal.join(','):'not selected');pathRow.appendChild(goal);
		pathRow.appendChild(this.button('Select path goal on map',()=>{this.closeMenu();this.beginPick('pathGoal');}));
		const riskRow=document.createElement('div');riskRow.append('Risk factor: ');
		const risk=document.createElement('input');risk.type='number';risk.min=0;risk.max=20;risk.step=.25;risk.value=this.pathRisk;risk.style.width='65px';
		risk.onchange=()=>{this.pathRisk=Math.max(0,Math.min(20,Number(risk.value)||0));this.guardOverlaySignature=null;this.refreshGuardOverlay(true);};
		riskRow.appendChild(risk);riskRow.append(' × AI danger at destination');pathRow.appendChild(riskRow);
		const limitRow=document.createElement('label'),limit=document.createElement('input');limit.type='checkbox';limit.checked=this.pathLimitMove;
		limit.onchange=()=>{this.pathLimitMove=limit.checked;this.guardOverlaySignature=null;this.refreshGuardOverlay(true);};
		limitRow.appendChild(limit);limitRow.append(' Limit A* to one-turn budget (steps + cost)');pathRow.appendChild(limitRow);
		const radiusRow=document.createElement('div');radiusRow.append('Show values around start/goal: ');
		radiusRow.appendChild(this.select([['10','10 cells'],['20','20 cells'],['40','40 cells'],['0','whole map']],String(this.pathViewRadius),v=>{this.pathViewRadius=Number(v);this.refreshGuardOverlay(true);}));
		pathRow.appendChild(radiusRow);
		const info=document.createElement('div');info.id='aiTestPathInfo';info.style.cssText='color:#ddd;white-space:pre-wrap;font-size:11px;margin-top:5px';info.textContent=this.pathSummary;pathRow.appendChild(info);
		if(this.menuCategory==='path')test.appendChild(pathRow);
		// The topology is read-only. Geometry is derived once from walls and, on
		// generated maps, from known room rectangles. No merge tuning is needed.
		const geoPanel=document.createElement('div');
		geoPanel.style.cssText='margin-top:10px;padding:8px;border:1px solid #556;background:#18212a';
		const geoHeading=document.createElement('div');geoHeading.textContent='MAP TOPOLOGY (raw watershed / generated rooms)';geoHeading.style.fontWeight='bold';geoPanel.appendChild(geoHeading);
		geoPanel.appendChild(this.button('Show topology graph on map',()=>this.setGuardOverlayMode('geo:graph')));
		geoPanel.appendChild(this.button('Rebuild geometry and graph (after map edits)',()=>{
			this.geometryCache=null;this.guardOverlaySignature=null;
			if(typeof AITopologyRuntime!=='undefined')AITopologyRuntime.invalidate();
			this.guardOverlayMode='geo:graph';this.refreshGuardOverlay(true);this.renderMenu();
		}));
		const geoInfo=document.createElement('div');geoInfo.id='aiTestGeometryInfo';
		geoInfo.style.cssText='font-size:11px;color:#ddd;white-space:pre-wrap;margin-top:5px';
		geoInfo.textContent=this.geometrySummary||'Choose GEOMETRY / TOPOLOGY overlay to calculate';
		geoPanel.appendChild(geoInfo);if(this.menuCategory==='geometry')test.appendChild(geoPanel);
        const overlays={
            orders:[['none','Off']],
            engage:[['none','Off'],['tactical:goalMap','Distance TO target (Dijkstra)'],
                ['tactical:goal','Goal progress'],['tactical:attack','Attack score'],
                ['tactical:fire','Fire score'],['tactical:gas','Gas score'],
                ['tactical:web','Web score'],['tactical:score','Combined profile score'],
                ['tactical:move','Reachable MOVE cost']],
            move_to:[['none','Off'],['waypoints','MOVE_TO waypoints (WP)'],
                ['tactical:goalMap','Distance TO waypoint'],['tactical:goal','Goal progress'],
                ['tactical:score','Combined profile score'],['tactical:move','Reachable MOVE cost']],
            strategy:[['none','Off'],['strategy:goals','Graph S1 active goals']],
            path:[['none','Off'],['path:route','A* route / steps'],['path:astar','A* discovered g-cost'],
                ['path:expanded','A* expanded cells'],['path:dijkstra','Dijkstra from unit'],['path:reverse','Dijkstra to goal']],
            geometry:[['none','Off'],['geo:distance','Clearance (distance to wall)'],['geo:peaks','Local maxima'],
                ['geo:basins','Raw watershed basins'],['geo:graph','Topology graph over map']],
            guard:[['none','Off'],['score','Total GuardScore'],['cellPenalty','Slot penalty / blocked'],
                ['proximity','Proximity'],['intercept','Interception'],['fireShield','Fire shield'],
                ['jumpShield','Jump shield'],['congestion','Congestion'],['pressure','Guard pressure'],['goalDistance','Guard path distance']],
            hold:[['none','Off'],['hold:score','Total HoldScore'],['hold:direction','Direction bonus'],
                ['hold:assignmentUtility','Assignment utility'],['hold:entryThreat','Entry threat weights'],
                ['hold:slotPenalty','Slot penalty / blocked'],['hold:fireProtection','FireProtection'],
                ['hold:externalExposure','ExternalExposure'],['hold:meleeProtection','MeleeProtection'],
                ['hold:fireControl','FireControl'],['hold:meleeControl','MeleeControl'],
                ['hold:congestion','Congestion'],['hold:area','Area and slots'],['hold:entry','Entry cells']],
            danger:[['none','Off'],['danger','Tactical danger total'],['dangerMelee','Melee'],
                ['dangerFire','Fire'],['dangerGas','Gas'],['dangerJump','Jump']]
        };
        if(this.menuCategory==='danger')
        {
            const row=document.createElement('div');row.append('Show danger radius: ');
            row.appendChild(this.select([['6','6 cells'],['10','10 cells'],['15','15 cells'],['20','20 cells']],
                String(this.dangerRadius),v=>{this.dangerRadius=Number(v);this.refreshGuardOverlay(true);}));
            test.appendChild(row);
        }
        if(this.menuCategory==='move_to')
        {
            const hint=document.createElement('div');hint.style.cssText='color:#bbb;font-size:11px;margin-top:6px';
            hint.textContent='Waypoints appear only when the ACTIVE (not draft) order is MOVE_TO and a route exists. Apply an override in Orders if needed.';
            test.appendChild(hint);
        }
        if(this.menuCategory==='engage'||this.menuCategory==='move_to')
        {
            const row=document.createElement('div');row.append('Tactical matrix radius: ');
            row.appendChild(this.select([['8','8 cells'],['15','15 cells'],['20','20 cells']],
                String(this.tacticalRadius),v=>{this.tacticalRadius=Number(v);this.refreshGuardOverlay(true);}));
            test.appendChild(row);
        }
        if(this.menuCategory==='orders')test.appendChild(orderPanel);
        if(this.menuCategory==='strategy')
        {
            const strategy=document.createElement('div');
            const controller=unit.player?.aiControl;
            const isIndependent=controller&&typeof IndependentAIControl!=='undefined'&&controller instanceof IndependentAIControl;
            const currentId=isIndependent?'independent':controller?.getStrategicPlannerName?.()||'legacy';
            strategy.append('Player: '+(unit.player?.name||'?'));
            const row=document.createElement('div');row.style.marginTop='10px';row.append('Strategic planner: ');
            if(isIndependent)row.append('Independent AI (not selectable)');
            else if(controller?.setStrategicPlanner)
                row.appendChild(this.select(AIStrategicPlannerRegistry.list().map(id=>[id,id]),currentId,id=>{
                    controller.setStrategicPlanner(id);
                    this.updateStatus('strategic planner changed; next AI planning uses '+id,true);
                    this.renderMenu();
                }));
            else row.append('not available');
            strategy.appendChild(row);
            const planner=currentId==='graph'?controller?.getStrategicPlanner?.():null;
            if(typeof GraphStrategicPlanner!=='undefined'&&planner instanceof GraphStrategicPlanner)
            {
                const limit=document.createElement('div');limit.style.marginTop='8px';limit.append('Max active goals: ');
                limit.appendChild(this.select([['1','1'],['2','2'],['3','3']],String(planner.config.maxActiveGoals),v=>{
                    planner.config.maxActiveGoals=Number(v);
                    this.updateStatus('Graph maxActiveGoals='+v+' (applies next planning)',true);
                }));
                strategy.appendChild(limit);
                const details=document.createElement('div');details.id='aiTestGraphDetails';
                details.style.cssText='white-space:pre-wrap;font:11px monospace;margin-top:8px;max-height:270px;overflow:auto;color:#ddd';
                details.textContent=this.formatGraphDecision(planner);
                strategy.appendChild(details);
                strategy.appendChild(this.button('Show Graph S1 goals on map',()=>this.setGuardOverlayMode('strategy:goals')));
            }
            const note=document.createElement('div');note.style.cssText='margin-top:8px;color:#bbb;font-size:12px';
            note.textContent='Per-player setting. Changes are used at the next strategic planning call; tactical execution and independent units are unchanged.';
            strategy.appendChild(note);test.appendChild(strategy);
        }
        const overlayRow=document.createElement('div');overlayRow.style.marginTop='8px';overlayRow.append('AI overlay: ');
        const options=overlays[this.menuCategory]||overlays.orders;
        const visibleMode=options.some(([key])=>key===this.guardOverlayMode)?this.guardOverlayMode:'none';
        overlayRow.appendChild(this.select(options,visibleMode,v=>this.setGuardOverlayMode(v)));
        test.appendChild(overlayRow);
        if(this.menuCategory!=='strategy'||unit.player?.aiControl?.getStrategicPlannerName?.()==='graph')
        {
            const overlayButtons=document.createElement('div');
            overlayButtons.appendChild(this.button('Refresh overlay',()=>this.refreshGuardOverlay(true)));
            overlayButtons.appendChild(this.button('Hide overlay',()=>this.setGuardOverlayMode('none')));
            test.appendChild(overlayButtons);
        }

		this.menu.appendChild(test);

		const actions=document.createElement('div');actions.style.marginTop='10px';
		actions.appendChild(this.button('Apply test override',()=>this.applyOverride()));
		actions.appendChild(this.button('Use current game AI order',()=>this.useCurrentOrder()));
		actions.appendChild(this.button('Clear override',()=>this.clearOverride()));
		actions.appendChild(this.button('Close',()=>this.closeMenu()));
        if(this.menuCategory==='orders')this.menu.appendChild(actions);
        else this.menu.appendChild(this.button('Close',()=>this.closeMenu()));
        this.menu.appendChild(this.button('Export game save + AI diagnostics (.json)',()=>this.exportGameDiagnostics()));

		const hint=document.createElement('div');hint.style.cssText='margin-top:10px;color:#bbb;font-size:12px';hint.textContent='F6 = plan only   F7 = execute one AI action   F8 = menu';this.menu.appendChild(hint);
		if(override)
		{
			const mark=document.createElement('div');mark.style.cssText='margin-top:8px;color:#ffd060';mark.textContent='Test override is active';this.menu.appendChild(mark);
		}
	},

	applyOverride()
	{
		const unit=this.debugUnit;if(unit==null)return;
        if((this.draft.order==='move_to'||this.draft.order==='hold')&&(!this.draft.targetPos||!Number.isInteger(this.draft.targetPos[0])||!Number.isInteger(this.draft.targetPos[1])))
        {
            this.updateStatus('MOVE_TO/HOLD: select a map position first',true);return;
        }
        if(this.draft.order==='engage'&&(!this.draft.target||this.draft.target.died))
        {
            this.updateStatus('ENGAGE: select a living target unit first',true);return;
        }
		const ai=unit.player.aiControl.ensureUnitAIControl(unit);
		const order=this.draft.order?AIOrder.create(this.draft.order,(this.draft.order==='move_to'||this.draft.order==='hold')?null:this.draft.target||null,this.draft.targetPos,{reason:this.draft.order==='engage'?(this.draft.reason||'attack'):null,profile:this.draft.profile||'auto',state:{threatTurns:this.draft.threatTurns??null,areaMode:this.draft.areaMode||'radius',radius:this.draft.radius||5}}):null;
		ai.aiTestOverride={enabled:true,order};
		ai.macroMove=null;
		if(unit.player&&unit.player.aiControl&&unit.player.aiControl.guardCoordinator)unit.player.aiControl.guardCoordinator.invalidate();
		if(AIOrder.is(order,'move_to'))this.guardOverlayMode='waypoints';
		if(AIOrder.is(order,'hold'))this.guardOverlayMode='hold:score';
		this.lastPlan=null;
		this.guardOverlaySignature=null;
		if(this.guardOverlayMode!=='none')this.refreshGuardOverlay(true);
		this.updateStatus('override applied');
		this.renderMenu();
	},

	useCurrentOrder()
	{
		this.clearOverride(false);
		this.draft=this.makeDraft(this.debugUnit);
		this.updateStatus('using current game AI order');
		this.renderMenu();
	},

	clearOverride(render=true)
	{
		if(this.debugUnit && this.debugUnit.aiControl){delete this.debugUnit.aiControl.aiTestOverride;this.debugUnit.aiControl.macroMove=null;}
		if(this.debugUnit&&this.debugUnit.player&&this.debugUnit.player.aiControl&&this.debugUnit.player.aiControl.guardCoordinator)this.debugUnit.player.aiControl.guardCoordinator.invalidate();
		this.lastPlan=null;
		this.guardOverlaySignature=null;
		if(this.guardOverlayMode!=='none')this.refreshGuardOverlay(true);
		if(this.debugUnit)this.draft=this.makeDraft(this.debugUnit);
		this.updateStatus('test override cleared');
		if(render&&this.menu&&this.menu.style.display!=='none')this.renderMenu();
	},

	beginPick(mode)
	{
		this.pickMode=mode;
		this.ensureUI();
		if(this.menu)this.menu.style.display='none';
		this.refreshLiveRefresh();
		this.updateStatus();
	},

	acceptUnitPick(unit)
	{
		if(unit==null||unit.died)return false;
		const mode=this.pickMode;
		if(mode!=='debugUnit'&&mode!=='targetUnit'&&mode!=='targetPosition'&&mode!=='pathGoal')return false;
		this.pickMode=null;this.consumePointer=true;pointerPressed=true;
		if(mode==='debugUnit')this.setDebugUnit(unit);
		else if(mode==='pathGoal'){this.pathGoal=[unit.mapX,unit.mapY];this.guardOverlayMode='path:route';this.guardOverlaySignature=null;}
		else if(mode==='targetUnit'){this.draft.target=unit;this.draft.targetPos=[unit.mapX,unit.mapY];}
		else {this.draft.target=null;this.draft.targetPos=[unit.mapX,unit.mapY];}
		this.openMenu(mode!=='debugUnit');
		return true;
	},

	handleUnitPointer(unit,mapX,mapY)
	{
		if(this.pickMode==null||this.consumePointer||unit==null)return false;
		if(mapX!==unit.mapX||mapY!==unit.mapY)return false;
		return this.acceptUnitPick(unit);
	},

	handlePointer(scene,pointer)
	{
		if(this.consumePointer)
		{
			if(!pointer.isDown){this.consumePointer=false;pointerPressed=false;}
			return true;
		}
		if(this.pickMode==null||!pointer.isDown||pointerPressed)return false;
		pointer.updateWorldPoint(scene.cameras.main);
		const tile=map.worldToTileXY(pointer.worldX,pointer.worldY);
		if(tile.x<0||tile.y<0||tile.x>=map.width||tile.y>=map.height)return true;
		pointerPressed=true;this.consumePointer=true;
		const mode=this.pickMode;this.pickMode=null;

		if(mode==='debugUnit'||mode==='targetUnit')
		{
			const unit=getUnitAtMap(tile.x,tile.y);
			if(unit==null){this.beginPick(mode);this.updateStatus('no unit at '+tile.x+','+tile.y,true);return true;}
			this.pickMode=mode;
			this.consumePointer=false;pointerPressed=false;
			this.acceptUnitPick(unit);return true;
		}
		if(mode==='pathGoal')
		{
			this.pathGoal=[tile.x,tile.y];this.guardOverlayMode='path:route';this.guardOverlaySignature=null;this.openMenu(true);this.refreshGuardOverlay(true);return true;
		}
		if(mode==='targetPosition')
		{
			this.draft.target=null;this.draft.targetPos=[tile.x,tile.y];this.openMenu(true);return true;
		}
		return true;
	},

	guardOverlayLabel(mode=this.guardOverlayMode)
	{
		const labels={
			'path:route':'A* route','path:astar':'A* best discovered g','path:expanded':'A* expanded cells',
			'path:dijkstra':'Dijkstra from unit','path:reverse':'Dijkstra to goal',
            'tactical:goalMap':'Tactical goal distance','tactical:goal':'Tactical goal progress',
            'tactical:attack':'Tactical attack','tactical:fire':'Tactical fire',
            'tactical:gas':'Tactical gas','tactical:web':'Tactical Web',
            'tactical:score':'Tactical profile utility','tactical:move':'Tactical MOVE reachability',
			'hold:score':'HOLD: HoldScore','hold:direction':'HOLD: Direction bonus','hold:assignmentUtility':'HOLD: Assignment utility','hold:entryThreat':'HOLD: Entry threat weights','hold:slotPenalty':'HOLD: slot penalty','hold:fireProtection':'HOLD: FireProtection','hold:externalExposure':'HOLD: ExternalExposure','hold:meleeProtection':'HOLD: MeleeProtection',
			'hold:fireControl':'HOLD: FireControl','hold:meleeControl':'HOLD: MeleeControl','hold:congestion':'HOLD: congestion',
			'hold:area':'HOLD area','hold:entry':'HOLD entries',waypoints:'MOVE_TO waypoints',cellPenalty:'GUARD slot penalty',score:'GuardScore',proximity:'Proximity',intercept:'Interception',fireShield:'Fire shield',jumpShield:'Jump shield',congestion:'Congestion penalty',pressure:'Guard pressure',goalDistance:'Guard path distance',danger:'Danger total',dangerMelee:'Danger melee',dangerFire:'Danger fire',dangerGas:'Danger gas',dangerJump:'Danger jump'};
		return labels[mode]||'Off';
	},

	setGuardOverlayMode(mode)
	{
		this.guardOverlayMode=mode||'none';
		this.guardOverlaySignature=null;
		if(this.guardOverlayMode==='none')this.clearGuardOverlay();
		else this.refreshGuardOverlay(true);
		this.refreshLiveRefresh();
		if(this.menu&&this.menu.style.display!=='none')this.renderMenu();
	},

	clearGuardOverlay()
	{
		for(const obj of this.guardOverlayObjects)
		{
			if(obj&&obj.active!==false&&typeof obj.destroy==='function')obj.destroy();
		}
		this.guardOverlayObjects=[];
	},

	getWaypointOverlayContext()
	{
		const unit=this.debugUnit;
		if(!unit||unit.died||!unit.player?.aiControl)return null;
		const state=this.getEffectiveState(unit),order=state.order;
		if(!AIOrder.is(order,'move_to'))return null;
		const ai=unit.player.aiControl,profile=this.resolveProfile(unit,state);
		const navigation=ai.navigator.ensure(unit,order,profile);
		return{unit,order,navigation,scene:unit.scene};
	},

	refreshWaypointOverlay(force=false)
	{
		const ctx=this.getWaypointOverlayContext(),nav=ctx?.navigation;
        if(!ctx?.scene?.add||!nav)
        {
            this.clearGuardOverlay();this.guardOverlaySignature=null;
            const unit=this.debugUnit;
            if(unit?.scene?.add)
            {
                const state=this.getEffectiveState(unit),hasOrder=AIOrder.is(state.order,'move_to');
                const pos=map.tileToWorldXY(unit.mapX,unit.mapY);
                const txt=unit.scene.add.text(pos.x,pos.y-12,
                    hasOrder?'WP: NO ROUTE':'WP: requires MOVE_TO',{
                        font:'6px monospace',color:'#ff9999',backgroundColor:'#111111',resolution:5
                    });
                txt.setDepth(20004);this.guardOverlayObjects.push(txt);
            }
            return;
        }
		const stamp=['wp',ctx.unit.id,ctx.unit.mapX,ctx.unit.mapY,nav.index,
			...nav.waypoints.map(p=>p.x+','+p.y)].join('|');
		if(!force&&stamp===this.guardOverlaySignature)return;
		this.guardOverlaySignature=stamp;
		this.clearGuardOverlay();
        const g=ctx.scene.add.graphics(),start=map.tileToWorldXY(ctx.unit.mapX,ctx.unit.mapY);
        const tileW=map.tileWidth||16,tileH=map.tileHeight||16;
        g.lineStyle(1.6,0xffcf65,.85);g.beginPath();
        g.moveTo(start.x+tileW/2,start.y+tileH/2);
        for(let i=nav.index;i<nav.waypoints.length;i++)
        {
            const p=map.tileToWorldXY(nav.waypoints[i].x,nav.waypoints[i].y);
            g.lineTo(p.x+tileW/2,p.y+tileH/2);
        }
        g.strokePath();g.setDepth(19999);this.guardOverlayObjects.push(g);
		for(let i=0;i<nav.waypoints.length;i++)
		{
			const wp=nav.waypoints[i],current=i===nav.index,last=i===nav.waypoints.length-1;
			const pos=map.tileToWorldXY(wp.x,wp.y),label=last?'GOAL':'WP'+(i+1);
			const txt=ctx.scene.add.text(pos.x+1,pos.y+1,label,{
				font:'5px monospace',color:current?'#ffff66':last?'#77ff99':'#ffae66',
				backgroundColor:'#000000',resolution:6
			});
			txt.setDepth(20001);txt.setAlpha(.95);this.guardOverlayObjects.push(txt);
		}
	},

	/** Pathfinding inspector: uses exactly the SAME transition/cell policies as
	 * macro-MOVE for both algorithms. It does not modify the selected order. */
	computePathDiagnostic(unit,goal,riskFactor=this.pathRisk,limitMove=this.pathLimitMove)
	{
		const ai=unit.player.aiControl,from=[unit.mapX,unit.mapY],debug={};
		ai.threatSystem?.syncDynamicBlockers?.();
		const dangerCache=new Map(),width=map.width;
		const riskPenalty=Number(riskFactor)>0?(x,y)=>{
			const k=y*width+x;
			if(!dangerCache.has(k))dangerCache.set(k,Math.max(0,ai.threatSystem.getDangerAt(unit,x,y)));
			return riskFactor*dangerCache.get(k);
		}:null;
		// Path diagnostics may target an occupied cell (e.g. an enemy).  In a real
		// macro-MOVE it is rightly forbidden to ENTER that cell.  The inspector,
		// however, measures a hypothetical path TO it; only the terminal cell is
		// exempt. No intervening unit or hazardous/impassable entity is bypassed.
		const terminal=(x,y)=>x===goal[0]&&y===goal[1];
		const options={
			canEnter:(x,y)=>terminal(x,y)
				?!AICellPolicy.assess(unit,x,y).blocked
				:ai.canMacroMoveThroughCell(unit,x,y),
			occupantAt:(x,y)=>getUnitAtMap(x,y),
			occupantCost:(occupant,x,y)=>terminal(x,y)?0:Math.max(1,unit.config?.features?.move||1),
			riskPenalty
		};
		const trapped=AICellPolicy.assess(unit,unit.mapX,unit.mapY).movePenalty>0;
		const astar=AIPathfinder.findPath(unit,from,goal,{
			...options,debug,...(limitMove?{maxSteps:trapped?Math.min(1,unit.features.move):Math.max(0,unit.features.move),
				...(trapped?{}:{maxCost:Math.max(0,unit.features.move)})}:{})
		});
		const forward=ai.getMultiSourceDistanceMap(unit,[from],options).distances;
		const reverse=ai.getMultiSourceDistanceMap(unit,[goal],{...options,reverse:true}).distances;
		return{astar,debug,forward,reverse,from,goal,riskFactor,limitMove};
	},

	refreshPathOverlay(force=false)
	{
		const unit=this.debugUnit,goal=this.pathGoal;
		if(!unit||unit.died||!goal||!unit.scene?.add||!unit.player?.aiControl)
		{
			this.clearGuardOverlay();this.guardOverlaySignature=null;
			this.pathSummary='Select a unit and a diagnostic path goal';return;
		}
		const mode=this.guardOverlayMode;
		const stamp=['path',mode,unit.id,unit.mapX,unit.mapY,unit.features.move,goal.join(','),this.pathRisk,this.pathLimitMove,this.pathViewRadius].join('|');
		if(!force&&stamp===this.guardOverlaySignature)return;
		this.guardOverlaySignature=stamp;this.clearGuardOverlay();
		const r=this.computePathDiagnostic(unit,goal),width=map.width;
		const route=r.astar?.cells||[],indices=new Map();
		for(let i=0;i<route.length;i++)indices.set(route[i][1]*width+route[i][0],i+1);
		const reverseCost=r.reverse[unit.mapY]?.[unit.mapX];
		this.pathSummary='A*: '+(r.astar?('cost='+r.astar.cost.toFixed(2)+' steps='+route.length):'NO ROUTE')+
			' | Dijkstra-to-goal='+ (reverseCost>=0?reverseCost.toFixed(2):'unreachable')+
			' | expansions='+r.debug.expansions+
			' | risk='+this.pathRisk+(this.pathLimitMove?' | one-turn budget='+unit.features.move:'');
		const info=this.menu?.querySelector?.('#aiTestPathInfo');if(info)info.textContent=this.pathSummary;
		console.log('AI PATH DIAGNOSTICS',this.pathSummary,'route',r.astar?.cells||null);
		const radius=this.pathViewRadius;
		const inView=(x,y)=>!radius||
			(Math.max(Math.abs(x-unit.mapX),Math.abs(y-unit.mapY))<=radius)||
			(Math.max(Math.abs(x-goal[0]),Math.abs(y-goal[1]))<=radius);
		for(let y=0;y<map.height;y++)for(let x=0;x<map.width;x++)
		{
			const k=y*width+x,step=indices.get(k),start=x===unit.mapX&&y===unit.mapY,end=x===goal[0]&&y===goal[1];
			if(!inView(x,y)&&!step)continue;
			let value='';
			if(mode==='path:route')value=step?String(step):'';
			else if(mode==='path:expanded')value=r.debug.expanded[k]?'●':'';
			else
			{
				const d=mode==='path:astar'?r.debug.g[k]:mode==='path:dijkstra'?r.forward[y][x]:r.reverse[y][x];
				if(Number.isFinite(d)&&d>=0)value=d.toFixed(d>=100?0:1);
			}
			if(start)value='S';if(end)value='G';if(!value)continue;
			const pos=map.tileToWorldXY(x,y),txt=unit.scene.add.text(pos.x+1,pos.y+1,value,{
				font:'5px monospace',color:end?'#88ff88':start?'#88ddff':step?'#ffff66':'#ffffff',
				backgroundColor:'#000000',resolution:6
			});
			txt.setDepth(20003);txt.setAlpha(.95);this.guardOverlayObjects.push(txt);
		}
	},

	// Static geometry heatmaps. A single graphics object avoids creating thousands
	// of Phaser Text objects on larger maps. Region/peak labels are sparse.
	geometryColor(id)
	{
		const palette=[0x58a6ce,0xf0ac52,0x79c58b,0xc48cce,0xe0777b,0x76c4bb,0xdaa663,0x859ad8,0xbaad70,0xd78fb1,0x8ac4dc,0xc4bb84];
		return palette[(id*7+Math.floor(id/12))%palette.length];
	},

	refreshGeometryOverlay(force=false)
	{
		const scene=this.debugUnit?.scene;
		if(!scene?.add||typeof map==='undefined'||typeof wallsLayer==='undefined'||!map||!wallsLayer)
		{this.clearGuardOverlay();this.guardOverlaySignature=null;return;}
		const mode=this.guardOverlayMode;
		const metadata=typeof ScenarioEvents!=='undefined'?ScenarioEvents.mapMetadata:null;
		if(!this.geometryCache||this.geometryCache.gameMap!==map||this.geometryCache.layer!==wallsLayer||
			this.geometryCache.metadata!==metadata||this.geometryCache.width!==map.width||this.geometryCache.height!==map.height)
		{
			const started=typeof performance!=='undefined'?performance.now():Date.now();
			const result=AIStrategicGeometry.fromTilemap(map,wallsLayer,{rawOnly:true});
            // The overlay uses the same cached graph as the strategy.
            const graph=typeof AITopologyRuntime!=='undefined'
                ?AITopologyRuntime.get():AITopologyGraph.fromTilemap(map,wallsLayer,metadata,result);
			const millis=(typeof performance!=='undefined'?performance.now():Date.now())-started;
			this.geometryCache={gameMap:map,layer:wallsLayer,metadata,width:map.width,height:map.height,result,graph};
			this.geometrySummary=`${graph.mode} | Zones ${graph.stats.zones} | Links ${graph.stats.connections} | Components ${graph.stats.components} | Floor ${graph.stats.walkable}/${graph.stats.covered} | Raw basins ${result.stats.basins} | ${millis.toFixed(1)}ms`;
			console.log('AI TOPOLOGY GRAPH',this.geometrySummary,graph.zones,graph.connections);
			const info=this.menu?.querySelector?.('#aiTestGeometryInfo');if(info)info.textContent=this.geometrySummary;
		}
		const {result:geo,graph}=this.geometryCache;
		const stamp=['geo',mode,geo,graph].join('|');
		if(!force&&stamp===this.guardOverlaySignature)return;
		this.guardOverlaySignature=stamp;this.clearGuardOverlay();
		const gfx=scene.add.graphics();this.guardOverlayObjects.push(gfx);
		const tileW=map.tileWidth||16,tileH=map.tileHeight||16,W=geo.width,H=geo.height;
		const label=(x,y,str,color='#ffffff')=>{
			const pos=map.tileToWorldXY(x,y);
			const text=scene.add.text(pos.x+1,pos.y+1,str,{font:'6px monospace',color,backgroundColor:'#111111',resolution:5});
			text.setDepth(20004);this.guardOverlayObjects.push(text);
		};
		for(let y=0;y<H;y++)for(let x=0;x<W;x++)
		{
			const i=y*W+x;if(!geo.free[i])continue;
			let color,alpha=.32;
			if(mode==='geo:distance')
			{
				const t=Math.min(1,geo.distance[i]/10);
				color=(Math.floor(40+t*190)<<16)|(Math.floor(130-t*30)<<8)|Math.floor(235-t*175);
			}
			else if(mode==='geo:peaks')color=0x447c9a;
			else if(mode==='geo:basins')color=this.geometryColor(geo.basin[i]);
			else{color=this.geometryColor(graph.cellZone[i]);alpha=.10;}
			const pos=map.tileToWorldXY(x,y);
			gfx.fillStyle(color,alpha);gfx.fillRect(pos.x,pos.y,tileW,tileH);
		}
		gfx.setDepth(19998);
		if(mode==='geo:distance')
		{
			const stride=Math.max(1,Math.ceil(Math.sqrt(geo.stats.walkable/1400)));
			for(let y=0;y<H;y+=stride)for(let x=0;x<W;x+=stride)
				if(geo.free[y*W+x])label(x,y,geo.distance[y*W+x].toFixed(1));
		}
		else if(mode==='geo:peaks'||mode==='geo:basins')
		{
			for(const p of geo.peaks.slice(0,350))label(p.x,p.y,'P'+p.id,mode==='geo:peaks'?'#ffe780':'#ffffff');
		}
		else if(mode==='geo:graph')
		{
			// Draw the actual FOUR-connected route of every graph edge, rather
			// than straight lines that might cross intervening walls.
			for(const e of graph.connections)
			{
				if(!e.path.length)continue;
				gfx.lineStyle(1.7,0xf8c86a,.90);gfx.beginPath();
				for(let k=0;k<e.path.length;k++)
				{
					const c=e.path[k],p=map.tileToWorldXY(c.x,c.y);
					if(k===0)gfx.moveTo(p.x+tileW/2,p.y+tileH/2);
					else gfx.lineTo(p.x+tileW/2,p.y+tileH/2);
				}
				gfx.strokePath();
			}
			for(const z of graph.zones)
			{
				const pos=map.tileToWorldXY(z.x,z.y);
				gfx.fillStyle(this.geometryColor(z.id),.95);
				gfx.fillCircle(pos.x+tileW/2,pos.y+tileH/2,Math.max(3,Math.min(tileW,tileH)*.29));
			}
			for(const z of graph.zones.slice(0,300))label(z.x,z.y,`Z${z.id}(${z.area})`,'#ffffff');
			for(const e of graph.connections.slice(0,100))
			{
				const p=e.path[(e.path.length/2)|0];
				label(p.x,p.y,`E${e.id}:${e.length}`,'#ffe084');
			}
		}
	},

	getHoldOverlayContext()
	{
		const unit=this.debugUnit;
		if(!unit||unit.died||!unit.player?.aiControl)return null;
		const state=this.getEffectiveState(unit),order=state.order;
		if(!AIOrder.is(order,'hold'))return null;
		const ai=unit.player.aiControl,ctx=ai.holdCoordinator.getContext(unit,order);
		return ctx?{...ctx,unit,scene:unit.scene,coordinator:ai.holdCoordinator}:null;
	},

	refreshHoldOverlay(force=false)
	{
		const ctx=this.getHoldOverlayContext();
		if(!ctx?.scene?.add){this.clearGuardOverlay();this.guardOverlaySignature=null;return;}
		const stamp=['hold',this.guardOverlayMode,ctx.group.epoch,ctx.group.turnStamp,ctx.assignment?.x,ctx.assignment?.y,
			ctx.unit.id,ctx.unit.mapX,ctx.unit.mapY,ctx.focusTarget?.id].join('|');
		if(!force&&this.guardOverlaySignature===stamp)return;
		this.guardOverlaySignature=stamp;this.clearGuardOverlay();
		const mode=this.guardOverlayMode,area=ctx.area,assignments=[...ctx.group.assignments.values()];
		const assignDMap=mode==='hold:assignmentUtility'?ctx.unit.player.aiControl.getDistanceMap(ctx.unit,ctx.unit.mapX,ctx.unit.mapY,null,()=>true):null;
		for(const c of area.cells)
		{
			const b=area.breakdown(ctx.unit,c.x,c.y);
			if(!b)continue;
			const isSlot=assignments.some(a=>a.x===c.x&&a.y===c.y);
			const mySlot=ctx.assignment&&ctx.assignment.x===c.x&&ctx.assignment.y===c.y;
			const isEntry=area.entries.some(e=>e.k===c.k);
			const congestion=ctx.coordinator.congestion(c,assignments.filter(a=>!mySlot||a.x!==c.x||a.y!==c.y).map(a=>({x:a.x,y:a.y})));
			let value='';
			if(mode==='hold:area')value=mySlot?'S':isSlot?'s':isEntry?'E':'·';
			else if(mode==='hold:entry')value=isEntry?'E':'';
			else if(mode==='hold:congestion')value=(-congestion).toFixed(2);
			else if(mode==='hold:entryThreat')
			{
				const index=area.entries.findIndex(e=>e.k===c.k);
				value=index<0?'':(ctx.group.approach?.weights[index]||0).toFixed(2);
			}
			else if(mode==='hold:direction')value=ctx.coordinator.directionBonus(area,ctx.unit,c,ctx.group.approach,b).toFixed(2);
			else if(mode==='hold:assignmentUtility')
			{
				const policy=AICellPolicy.assess(ctx.unit,c.x,c.y);
				const d=assignDMap[c.y]?.[c.x],atStart=assignDMap[ctx.unit.mapY][ctx.unit.mapX];
				const previous=ctx.group.previousAssignments?.get(ctx.unit);
				const keep=previous?.x===c.x&&previous?.y===c.y?ctx.coordinator.config.keepSlotBonus:0;
				value=policy.blocked||d==null||d<0?'X':(
					b.score+ctx.coordinator.directionBonus(area,ctx.unit,c,ctx.group.approach,b)+keep-
					ctx.coordinator.config.travelPenalty*Math.max(0,d-atStart)-policy.slotPenalty-congestion).toFixed(2);
			}
			else if(mode==='hold:slotPenalty')
			{
				const policy=AICellPolicy.assess(ctx.unit,c.x,c.y);
				value=policy.blocked?'X':policy.slotPenalty.toFixed(2);
			}
			else value=(mode==='hold:score'?b.score-congestion:b[mode.slice(5)]??0).toFixed(2);
			if(!value)continue;
			const pos=map.tileToWorldXY(c.x,c.y),txt=ctx.scene.add.text(pos.x+1,pos.y+1,(mySlot?'*':'')+value,{
				font:'5px monospace',color:mySlot?'#ffff66':isSlot?'#ffae66':'#ffffff',backgroundColor:'#000000',resolution:6
			});
			txt.setDepth(20002);txt.setAlpha(.9);this.guardOverlayObjects.push(txt);
		}
	},

    // All orders share the same AIThreatSystem. Danger visualization must not
    // depend on GUARD/HOLD assignment or their evaluation geometry.
    refreshDangerOverlay(force=false)
    {
        const unit=this.debugUnit,scene=unit?.scene,ai=unit?.player?.aiControl;
        if(!unit||unit.died||!scene?.add||!ai){this.clearGuardOverlay();return;}
        ai.threatSystem.syncDynamicBlockers();
        const stamp=['danger',this.guardOverlayMode,unit.id,unit.mapX,unit.mapY,
            unit.features.health,this.dangerRadius,ai.threatSystem.dynamicRevision].join('|');
        if(!force&&this.guardOverlaySignature===stamp)return;
        this.guardOverlaySignature=stamp;this.clearGuardOverlay();
        const radius=this.dangerRadius,mode=this.guardOverlayMode;
        const y1=Math.max(0,unit.mapY-radius),y2=Math.min(map.height-1,unit.mapY+radius);
        const x1=Math.max(0,unit.mapX-radius),x2=Math.min(map.width-1,unit.mapX+radius);
        for(let y=y1;y<=y2;y++)for(let x=x1;x<=x2;x++)
        {
            if(AICellPolicy.assess(unit,x,y).blocked)continue;
            const d=ai.threatSystem.getDangerBreakdown(unit,x,y);
            const value=mode==='dangerMelee'?d.melee:mode==='dangerFire'?d.fire:
                mode==='dangerGas'?d.gas:mode==='dangerJump'?d.jump:d.total;
            if(!Number.isFinite(value))continue;
            const p=map.tileToWorldXY(x,y),txt=scene.add.text(p.x+1,p.y+1,value.toFixed(2),{
                font:'5px monospace',color:value>0?'#ffb987':'#bbbbbb',
                backgroundColor:'#000000',resolution:6
            });
            txt.setDepth(20002);txt.setAlpha(.92);this.guardOverlayObjects.push(txt);
        }
    },

    // Tactical matrices are derived from the same AITurnPlanner/F6 code path,
    // with no dependence on whether the active order is GUARD, HOLD or ENGAGE.
    refreshTacticalOverlay(force=false)
    {
        const unit=this.debugUnit,scene=unit?.scene,ai=unit?.player?.aiControl;
        if(!unit||unit.died||!scene?.add||!ai){this.clearGuardOverlay();return;}
        const state=this.getEffectiveState(unit),goal=this.resolveGoal(state);
        if(!goal){this.clearGuardOverlay();return;}
        ai.threatSystem.syncDynamicBlockers();
        const stamp=['tactical',this.guardOverlayMode,unit.id,unit.mapX,unit.mapY,
            unit.features.move,unit.features.abilityPoints,unit.features.attackPoints,
            goal.join(','),AIOrder.type(state.order),this.tacticalRadius,
            ai.threatSystem.dynamicRevision].join('|');
        if(!force&&this.guardOverlaySignature===stamp)return;
        this.guardOverlaySignature=stamp;this.clearGuardOverlay();
        const profile=this.resolveProfile(unit,state);
        const planner=new AITurnPlanner(ai,unit,goal,{...ai.tacticalPlannerOptions,profile,order:state.order});
        const matrices=planner.matricesFor(planner.rootState()),cells=new Map();
        for(const p of matrices.places)cells.set(p.cell[1]*map.width+p.cell[0],p);
        const mode=this.guardOverlayMode,r=this.tacticalRadius;
        const draw=(x,y,value)=>{
            if(!Number.isFinite(value))return;
            const p=map.tileToWorldXY(x,y),label=scene.add.text(p.x+1,p.y+1,value.toFixed(2),{
                font:'5px monospace',color:'#ffffff',backgroundColor:'#000000',resolution:6
            });
            label.setDepth(20002);label.setAlpha(.92);this.guardOverlayObjects.push(label);
        };
        if(mode==='tactical:goalMap')
        {
            for(let y=Math.max(0,unit.mapY-r);y<=Math.min(map.height-1,unit.mapY+r);y++)
                for(let x=Math.max(0,unit.mapX-r);x<=Math.min(map.width-1,unit.mapX+r);x++)
                    if(planner.goalMap[y][x]>=0)draw(x,y,planner.goalMap[y][x]);
            return;
        }
        const fields={'tactical:goal':'goalScore','tactical:attack':'attackScore',
            'tactical:fire':'fireWeight','tactical:gas':'gasWeight',
            'tactical:web':'webWeight','tactical:score':profile+'Score',
            'tactical:move':'dist'};
        const field=fields[mode];if(!field)return;
        for(const p of matrices.places)
        {
            const x=p.cell[0],y=p.cell[1];
            if(Math.max(Math.abs(x-unit.mapX),Math.abs(y-unit.mapY))>r)continue;
            draw(x,y,p[field]);
        }
    },

    // Download a faithful game save plus the runtime AI information omitted
    // by Unit.serialize(): orders, goals and the tactical goal distance matrix.
    // Nothing is added to game save/load semantics or to Phaser classes.
    exportGameDiagnostics()
    {
        try
        {
            if(typeof saveGame==='function')saveGame();
            const saved=localStorage.getItem('savedGame');
            const orderInfo=u=>{
                const order=u.aiControl?.order||null,target=AIOrder.target(order),state=order?.state||{};
                return{
                    unitId:u.id,player:u.player?.name,name:u.config?.name,x:u.mapX,y:u.mapY,
                    move:u.features?.move,ap:u.features?.abilityPoints,attackPoints:u.features?.attackPoints,
                    health:u.features?.health,dead:!!u.died,
                    order:AIOrder.type(order),reason:AIOrder.reason(order),profile:order?.profile,
                    targetId:target?.id??null,targetName:target?.config?.name??null,
                    targetPos:AIOrder.targetPos(order),graphGoalKey:state.graphGoalKey??null,
                    graphGoalType:state.graphGoalType??null,assignment:state.assignment?
                        {x:state.assignment.x,y:state.assignment.y}:null
                };
            };
            const allUnits=(typeof units!=='undefined'?units:[]).filter(Boolean);
            const data={
                format:'chaos-ai-debug-v1',generatedAt:new Date().toISOString(),
                gameSave:saved?JSON.parse(saved):null,
                units:allUnits.map(orderInfo),selectedUnit:this.debugUnit?.id??null
            };
            const unit=this.debugUnit;
            if(unit&&!unit.died&&unit.player?.aiControl)
            {
                try
                {
                    const plan=this.buildPlan();
                    if(plan.error)data.tactical={error:plan.error};
                    else
                    {
                        const root=plan.planner.rootState();
                        const d=plan.planner.goalMap;
                        data.tactical={
                            goal:plan.goal,profile:plan.profile,rootGoalDistance:plan.planner.rootGoalDistance,
                            rootScore:plan.planner.finalScore(root),score:plan.result.score,
                            actions:(plan.result.actions||[]).map(a=>({type:a.type,label:a.label,
                                to:a.to,score:a.score,targetId:a.target?.id??null})),
                            goalDistanceMap:d
                        };
                    }
                }
                catch(error){data.tactical={error:String(error?.stack||error)};}
                const ai=unit.player.aiControl;
                let graph=null;
                try{graph=ai.getStrategicPlanner?.();}
                catch(error){data.strategyError=String(error);}
                if(graph&&typeof GraphStrategicPlanner!=='undefined'&&graph instanceof GraphStrategicPlanner)
                {
                    data.graph={turn:graph.turn,activeKeys:[...(graph.activeKeys||[])],
                        assignments:[...(graph.assignments||new Map())].map(([u,key])=>[u?.id,key]),
                        goals:(graph.lastDecision?.goals||[]).map(g=>({key:g.key,type:g.type,
                            status:g.status,required:g.required,value:g.value,zoneId:g.zoneId,
                            x:g.x,y:g.y,readiness:g.readiness,goalScore:g.goalScore,
                            assigned:g.assigned?.map(a=>({unitId:a.unit.id,strength:a.strength,travel:a.travel,
                                travelFactor:a.travelFactor,switchFactor:a.switchFactor,quality:a.quality})),
                            readyStrength:g.readyStrength,pendingStrength:g.pendingStrength,potentialStrength:g.potentialStrength,
                            requiredAtReady:g.requiredAtReady,pendingMembers:g.pendingMembers,
                            assemblyDeadline:g.assemblyDeadline,assemblyHardDeadline:g.assemblyHardDeadline,
                            waitDeadline:g.waitDeadline,assemblyDecision:g.assemblyDecision,assembly:g.assembly,assemblySelection:g.assemblySelection})),
                        score:graph.lastDecision?.score,reason:graph.lastDecision?.reason,
                        candidates:graph.lastDecision?.candidates?.map(g=>({key:g.key,type:g.type,zoneId:g.zoneId,value:g.value,required:g.required})),
                        allocationDiagnostics:graph.lastDecision?.allocationDiagnostics,
                        state:graph.exportState(),events:graph.goalEvents.slice()};
                }
                try
                {
                    const radius=10,fields=[];
                    ai.threatSystem?.syncDynamicBlockers?.();
                    for(let y=Math.max(0,unit.mapY-radius);y<=Math.min(map.height-1,unit.mapY+radius);y++)
                        for(let x=Math.max(0,unit.mapX-radius);x<=Math.min(map.width-1,unit.mapX+radius);x++)
                        {
                            const d=ai.threatSystem.getDangerBreakdown(unit,x,y);
                            fields.push({x,y,total:d.total,melee:d.melee,fire:d.fire,gas:d.gas,jump:d.jump});
                        }
                    data.danger=fields;
                }
                catch(error){data.dangerError=String(error);}
            }
            const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
            const url=URL.createObjectURL(blob),a=document.createElement('a');
            a.href=url;a.download='chaos-ai-debug-'+Date.now()+'.json';
            document.body.appendChild(a);a.click();a.remove();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
            this.updateStatus('Exported game save + AI diagnostics',true);
        }
        catch(error)
        {
            console.error('AITest export failed',error);
            this.updateStatus('Export failed: '+String(error),true);
        }
    },

	getGuardOverlayContext()
	{
		const unit=this.debugUnit;
		if(unit==null||unit.died||unit.player==null||unit.player.aiControl==null)return null;
		const state=this.getEffectiveState(unit),order=state?state.order:null;
		if(!AIOrder.is(order,'guard'))return null;
		const coordinator=unit.player.aiControl.guardCoordinator;
		if(coordinator==null)return null;
		const data=coordinator.getGroupFor(unit,order);
		if(data==null||data.group==null||data.group.evaluator==null)return null;
		const assignment=data.assignment;
		const goalMap=assignment?unit.player.aiControl.getMultiSourceDistanceMap(unit,[[assignment.x,assignment.y]],{reverse:true}).distances:null;
		return{unit,state,order,coordinator,group:data.group,evaluator:data.group.evaluator,assignment,goalMap,scene:unit.scene};
	},

	getGuardOverlayValue(ctx,x,y)
	{
		const mode=this.guardOverlayMode,b=ctx.evaluator.getScoreBreakdown(x,y);
		if(mode==='cellPenalty')
		{
			const policy=AICellPolicy.assess(ctx.unit,x,y);
			return policy.blocked?NaN:policy.slotPenalty;
		}
		if(mode==='score')return b.score;
		if(mode==='proximity')return b.proximity;
		if(mode==='intercept')return b.intercept;
		if(mode==='fireShield')return b.fireShield;
		if(mode==='jumpShield')return b.jumpShield;
		if(mode==='congestion')return -b.congestion;
		if(mode==='pressure')return b.pressure;
		if(mode==='goalDistance')return ctx.goalMap&&ctx.goalMap[y]?ctx.goalMap[y][x]:-1;
		if(mode.startsWith('danger'))
		{
			const d=ctx.unit.player.aiControl.threatSystem.getDangerBreakdown(ctx.unit,x,y);
			if(mode==='dangerMelee')return d.melee;
			if(mode==='dangerFire')return d.fire;
			if(mode==='dangerGas')return d.gas;
			if(mode==='dangerJump')return d.jump;
			return d.total;
		}
		return 0;
	},

    // The menu and map overlay read the LIVE assignment map. `lastDecision.goals`
    // alone is a turn-start snapshot and misses casualties / temporary intercepts.
    formatGraphDecision(planner)
    {
        const d=planner.lastDecision;
        if(!d)return 'Graph S1 has not planned yet. Advance a strategic AI turn.';
        const available=d.available??0,guardCount=planner.ai.player.units.filter(u=>u&&!u.died&&
            u!==planner.ai.player.wizard&&!planner.assignments.has(u)&&
            !AIOrder.is(planner.ai.getOrder(u),'intercept')).length;
        const interceptors=planner.ai.player.units.filter(u=>u&&!u.died&&AIOrder.is(planner.ai.getOrder(u),'intercept'));
        const lines=['TURN '+d.turn+' score '+(d.score??0).toFixed(2)+' | '+(d.reason||'')+
            ' | available '+available+' | GUARD '+guardCount+' | interceptors '+interceptors.length];
        for(const g of d.goals||[])
        {
            const live=planner.goalReport(g),ratio=Math.round(live.supplyRatio*100);
            lines.push(g.type+' Z'+g.zoneId+' '+g.status+' value='+g.value.toFixed(1)+
                ' strength='+live.effective.toFixed(1)+'/'+g.required.toFixed(1)+
                (['ASSAULT','EXECUTING'].includes(g.phase||g.status)?' supply='+ratio+'%':' ready='+Math.round(g.readiness*100)+'%')+
                (g.assembly?' assembly='+g.assembly.center.join(',')+' r='+g.assembly.radius+
                    ' cells='+g.assembly.capacity+'/'+g.assembly.required:'' )+
                (g.readyStrength!=null?' force='+g.readyStrength.toFixed(1)+'/'+(g.requiredAtReady||g.required).toFixed(1):'')+
                (g.goalScore!=null?' score='+g.goalScore.toFixed(2):'')+
                ' ['+live.members.map(u=>(u.config?.name||u.id)+
                    (live.detached.includes(u)?'(INT)':'')).join(',')+']');
			if(g.assemblySelection)
			{
				const a=g.assemblySelection;
				lines.push('  Assembly selection: '+a.reason+' | '+a.result+' | '+a.candidates.length+' candidates'+
					(a.wizards.length?' | wizard distance >= '+a.minWizardDistance+' ('+a.wizards.map(w=>'#'+w.unitId+' '+w.x+','+w.y).join('; ')+')':''));
				for(const p of a.approaches)lines.push('    entry '+p.entrance.join(',')+' cost='+(p.cost??'-')+' '+(p.reason||''));
			}
            if(g.assemblyDecision)
            {
                const a=g.assemblyDecision;
                lines.push('  READY '+g.readyStrength+' pending '+g.pendingStrength+' potential '+g.potentialStrength+
                    ' req '+g.requiredAtReady+' | deadline '+a.deadline+' (hard '+(g.assemblyHardDeadline??'-')+')');
                lines.push('  '+a.decision+': '+a.reason);
                for(const p of g.pendingMembers||[])lines.push('    #'+p.unitId+' S='+p.strength+' ETA='+(p.eta??'-')+' '+p.reason);
            }
        }
        const allocation=d.allocationDiagnostics;
        if(allocation)
        {
            lines.push('Greedy additions:');
            for(const a of allocation.steps)lines.push('  #'+a.unitId+' → '+a.key+' gain='+a.gain.toFixed(3)+
                ' ETA='+a.travel.toFixed(1)+' q='+a.quality.toFixed(3)+' delta='+a.utility.toFixed(3));
            for(const u of allocation.unassigned)for(const a of u.goals)lines.push('  #'+u.unitId+' '+a.key+' '+(a.reason||'not selected'));
        }
        lines.push('Candidates:');
        for(const g of d.candidates||[])
            lines.push('  '+g.type+' Z'+g.zoneId+' value='+g.value.toFixed(1)+' req='+g.required.toFixed(1));
        for(const u of interceptors)
        {
            const enemy=AIOrder.target(planner.ai.getOrder(u)),key=planner.assignments.get(u);
            lines.push('INTERCEPT '+(u.config?.name||u.id)+' → '+(enemy?.config?.name||enemy?.id||'?')+
                (key?' (assigned '+key+')':''));
        }
        for(const e of planner.goalEvents.slice(-3))
        {
            lines.push(e.status+' '+e.key+' ('+e.reason+')');
            if(e.assemblyDecision)lines.push('  last READY '+e.readyStrength+' pending '+e.pendingStrength+
                ' potential '+e.potentialStrength+' req '+e.requiredAtReady+' deadline '+e.assemblyDecision.deadline);
        }
        return lines.join('\n');
    },

	// Diagnostic-only drawing. Graph S1 never modifies unit orders here.
    refreshStrategyOverlay(force=false)
    {
        const ai=this.debugUnit?.player?.aiControl,scene=this.debugUnit?.scene;
        const planner=ai?.getStrategicPlanner?.();
        if(typeof GraphStrategicPlanner==='undefined'||!(planner instanceof GraphStrategicPlanner)||!scene?.add||!planner.lastGraph)
        {this.clearGuardOverlay();this.guardOverlaySignature=null;return;}
        const d=planner.lastDecision;
        const liveUnits=ai.player.units.filter(u=>u&&!u.died);
        // Movement, orders, intercepts, deaths and assignment changes invalidate
        // the overlay. AITest.tick() already throttles redraws to ~250 ms; no
        // instrumentation is needed in Unit, GameScene or the tactical executor.
        const stamp=['strategy',planner.turn,d?.score,planner.activeKeys.join(','),this.debugUnit?.id,
            ...liveUnits.map((u,i)=>{
                const order=ai.getOrder(u),state=order?AIOrder.state(order):null;
                const target=AIOrder.target(order);
                return [i,u.mapX,u.mapY,AIOrder.type(order),AIOrder.reason(order),
                    planner.assignments.get(u)||'',state?.graphGoalKey||'',target?.id||'',target?.died||false].join(':');
            })].join('|');
        if(!force&&stamp===this.guardOverlaySignature)return;
        this.guardOverlaySignature=stamp;this.clearGuardOverlay();
        const gfx=scene.add.graphics();this.guardOverlayObjects.push(gfx);
        const W=map.tileWidth||16,H=map.tileHeight||16;
        // Compact fixed assembly area: green filled squares for actual allowed
        // cells, not a circle through walls or the enemy's objective room.
        for(const goal of d?.goals||[])if(goal.assembly&&
            ['ASSEMBLING','WAIT_REINFORCEMENTS'].includes(goal.phase||goal.status))
        {
            gfx.fillStyle(0x39b9ad,.17);
            for(const k of goal.assembly.cells)
            {
                const x=k%map.width,y=Math.floor(k/map.width),p=map.tileToWorldXY(x,y);
                gfx.fillRect(p.x,p.y,W,H);
            }
        }
        const anchor=(x,y)=>{const p=map.tileToWorldXY(x,y);return {x:p.x+W/2,y:p.y+H/2};};
        for(const g of d?.goals||[])
        {
            const live=planner.goalReport(g),a=anchor(g.x,g.y);
            const color=g.type==='HOLD_ZONE'?0x64d89c:g.type==='CAPTURE_ZONE'?0xffc04a:0xff7070;
            gfx.lineStyle(2,color,.95);gfx.strokeCircle(a.x,a.y,Math.max(5,W*.38));
            const ratio=['ASSAULT','EXECUTING'].includes(g.phase||g.status)?live.supplyRatio:g.readiness;
            const percentage=Math.round(ratio*100);
            const name=(g.type==='HOLD_ZONE'?'H':g.type==='CAPTURE_ZONE'?'C':'A')+' Z'+g.zoneId+
                ' '+(g.status==='EXECUTING'?'SUP ':'READY ')+percentage+'%';
            const p=map.tileToWorldXY(g.x,g.y),label=scene.add.text(p.x,p.y-6,name,
                {font:'6px monospace',color:'#ffffff',backgroundColor:'#222222',resolution:5});
            label.setDepth(20004);this.guardOverlayObjects.push(label);
            for(const unit of live.members)
            {
                const b=anchor(unit.mapX,unit.mapY),detached=live.detached.includes(unit);
                gfx.lineStyle(1,color,detached?.25:.65);gfx.lineBetween(b.x,b.y,a.x,a.y);
            }
        }
        for(const unit of liveUnits)
        {
            if(unit===ai.player.wizard)continue;
            const order=ai.getOrder(unit),type=AIOrder.type(order),reason=AIOrder.reason(order);
            const key=planner.assignments.get(unit),zone=key?.startsWith('zone:')?key.slice(5):null;
            let labelText=type==='engage'?(reason==='intercept'?'INT':'ENG'):
                type==='move_to'?'MOVE':type==='hold'?'HOLD':type==='guard'?'GUARD':(type||'IDLE').toUpperCase();
            if(type==='engage'&&reason==='intercept')
                labelText+='→'+(AIOrder.target(order)?.config?.name||'?');
            else if(zone)labelText+=' Z'+zone;
            else if(key?.startsWith('wizard:'))labelText+=' ATTACK';
            const p=map.tileToWorldXY(unit.mapX,unit.mapY),label=scene.add.text(p.x,p.y-7,labelText,
                {font:'6px monospace',color:reason==='intercept'?'#ff7777':'#ffffff',
                    backgroundColor:'#161616',resolution:5});
            label.setDepth(20005);this.guardOverlayObjects.push(label);
        }
    },

	refreshGuardOverlay(force=false)
	{
		if(this.guardOverlayMode==='none'){this.clearGuardOverlay();return;}
		if(this.guardOverlayMode==='waypoints'){this.refreshWaypointOverlay(force);return;}
        if(this.guardOverlayMode.startsWith('tactical:')){this.refreshTacticalOverlay(force);return;}
        if(this.guardOverlayMode.startsWith('danger')){this.refreshDangerOverlay(force);return;}
        if(this.guardOverlayMode==='strategy:goals'){this.refreshStrategyOverlay(force);return;}
		if(this.guardOverlayMode.startsWith('path:')){this.refreshPathOverlay(force);return;}
		if(this.guardOverlayMode.startsWith('geo:')){this.refreshGeometryOverlay(force);return;}
		if(this.guardOverlayMode.startsWith('hold:')){this.refreshHoldOverlay(force);return;}
		const ctx=this.getGuardOverlayContext();
		if(ctx==null||ctx.scene==null||ctx.scene.add==null){this.clearGuardOverlay();return;}
		const threatRevision=ctx.unit.player.aiControl.threatSystem.dynamicRevision??0,a=ctx.assignment,stamp=[this.guardOverlayMode,ctx.group.epoch,ctx.group.turnStamp,ctx.group.anchorX,ctx.group.anchorY,a?a.x:'x',a?a.y:'x',ctx.unit.mapX,ctx.unit.mapY,ctx.unit.features.health,threatRevision].join('|');
		if(!force&&stamp===this.guardOverlaySignature)return;
		this.guardOverlaySignature=stamp;
		this.clearGuardOverlay();

		for(const cell of ctx.evaluator.ringCells)
		{
			const value=this.getGuardOverlayValue(ctx,cell.x,cell.y);
			const pos=map.tileToWorldXY(cell.x,cell.y),isSlot=a&&a.x===cell.x&&a.y===cell.y;
			const str=(isSlot?'*':'')+(Number.isFinite(value)?value.toFixed(2):this.guardOverlayMode==='cellPenalty'?'X':'--');
			const txt=ctx.scene.add.text(pos.x+1,pos.y+1,str,{font:'5px monospace',color:isSlot?'#ffff66':'#ffffff',backgroundColor:'#000000',resolution:6});
			txt.setDepth(20000);txt.setAlpha(.9);this.guardOverlayObjects.push(txt);
		}
	},

	resolveProfile(unit,state)
	{
		const order=state?state.order:null,profile=order&&typeof order==='object'?order.profile:null;
		if(profile&&profile!=='auto'&&AI_TACTICAL_PROFILES[profile])return profile;
		return unit.player.aiControl.getTacticalProfile(unit,state);
	},

	resolveGoal(state)
	{
		if(state==null||this.debugUnit==null||AIOrder.goal(state.order)==null)return null;
		return this.debugUnit.player.aiControl.getTacticalGoalFromState(this.debugUnit,state);
	},

	buildPlan()
	{
		const unit=this.debugUnit;
		if(unit==null||unit.died)return{error:'Select a debug unit first'};
		if(unit.isMoving||unit.processedAbility!=null)return{error:'Unit is busy'};
		const state=this.getEffectiveState(unit),goal=this.resolveGoal(state);
		if(goal==null)return{error:'No AI goal/target assigned. Use F8 to set one.'};
		if(AIOrder.is(state.order,'engage')&&(!AIOrder.target(state.order)||AIOrder.target(state.order).died))return{error:'ENGAGE target is missing or dead'};
		const ai=unit.player.aiControl,profile=this.resolveProfile(unit,state),order=state.order||null;
		const planner=new AITurnPlanner(ai,unit,goal,{...ai.tacticalPlannerOptions,profile,order});
		const result=planner.plan();
		return{unit,state,goal,profile,result,planner};
	},

	formatPlan(plan)
	{
		if(plan.error)return'AI TEST: '+plan.error;
		const destination=AIOrder.goal(plan.state.order),completed=AIOrder.is(plan.state.order,'move_to')&&destination&&plan.unit.mapX===destination[0]&&plan.unit.mapY===destination[1];
		const labels=completed?'MOVE_TO COMPLETE':plan.result.actions&&plan.result.actions.length?plan.result.actions.map(a=>a.label||a.type).join(' -> '):'HOLD';
		const goal=plan.goal?' goal='+plan.goal[0]+','+plan.goal[1]:'';
		const assignment=(AIOrder.is(plan.state.order,'guard')||AIOrder.is(plan.state.order,'hold'))?AIOrder.state(plan.state.order).assignment:null;
		let slot='';
		if(assignment)
		{
			slot=' slot='+assignment.x+','+assignment.y+' score='+Number(assignment.score||0).toFixed(2)+' epoch='+assignment.epoch+' turn='+String(assignment.turnStamp??'?');
			const c=assignment.components;
			if(AIOrder.is(plan.state.order,'hold'))
			{
				const focus=AIOrder.state(plan.state.order).focusTarget;
				slot+=' HOLD_MODE='+(focus?'ENGAGEMENT':'FORMATION')+' focus='+String(focus?.config?.name||'-');
				slot+=' tacticalGoal='+String(plan.goal?.join(',')||'-');
			}
			if(c&&AIOrder.is(plan.state.order,'guard'))slot+=' guardParts[p='+Number(c.proximity||0).toFixed(2)+' i='+Number(c.intercept||0).toFixed(2)+' f='+Number(c.fireShield||0).toFixed(2)+' j='+Number(c.jumpShield||0).toFixed(2)+' c='+Number(c.congestion||0).toFixed(2)+' q='+Number(c.pressure||0).toFixed(2)+' r='+Number(c.idealRadius||0).toFixed(2)+']';
		}
		const f=plan.unit.features||{};
		const resources=' pos='+plan.unit.mapX+','+plan.unit.mapY+' M='+Number(f.move||0)+' AP='+Number(f.abilityPoints||0)+' Atk='+Number(f.attackPoints||0);
		let nav='';
		if(AIOrder.is(plan.state.order,'move_to'))
		{
			const route=AIOrder.state(plan.state.order).navigation;
			if(route)nav=' navigation[WP='+route.waypoints.map((p,i)=>(i===route.index?'*':'')+(i+1)+':'+p.x+','+p.y).join(' > ')+']';
		}
		if(AIOrder.is(plan.state.order,'move_to')&&plan.result.actions?.[0]?.type==='move')
		{
			const target=plan.result.actions[0].to,route=plan.unit.player.aiControl.findMacroMovePath(plan.unit,target);
			nav+=' macroMove['+(route?'steps='+route.length+' '+route.map(c=>c.join(',')).join('>'):'NO EXECUTABLE ROUTE')+']';
		}
		if(AIOrder.is(plan.state.order,'guard')&&plan.planner)
		{
			const d0=plan.planner.rootGoalDistance,first=plan.result.actions&&plan.result.actions.length?plan.result.actions[0]:null;
			let d1=d0;
			if(first&&first.type==='move'&&first.to&&plan.planner.goalMap[first.to[1]])d1=plan.planner.goalMap[first.to[1]][first.to[0]];
			nav=' guardNav[d='+d0;
			if(first&&first.type==='move')
			{
				nav+=' next='+d1+' progress='+(d0>=0&&d1>=0?(d0-d1):'?');
				const ai=plan.unit.player&&plan.unit.player.aiControl,route=ai&&typeof ai.findMacroMovePath==='function'?ai.findMacroMovePath(plan.unit,first.to):null;
				if(route)nav+=' macroPath='+[[plan.unit.mapX,plan.unit.mapY]].concat(route).map(c=>c[0]+','+c[1]).join('>');
			}
			nav+=']';
		}
		return plan.unit.config.name+' '+(AIOrder.type(plan.state.order)||'none')+(AIOrder.is(plan.state.order,'engage')?'('+String(AIOrder.reason(plan.state.order)||'attack')+')':'')+' ['+plan.profile+']'+resources+goal+slot+nav+'\n'+labels+'\nscore='+plan.result.score.toFixed(2);
	},

	planOnly()
	{
		const plan=this.buildPlan();
		this.lastPlan=plan.error?null:plan;
		const text=this.formatPlan(plan);console.log(text);this.updateStatus(text.replace(/\n/g,' | '),true);
		if(this.guardOverlayMode!=='none')this.refreshGuardOverlay(true);
		return plan;
	},

	executeStep()
	{
		if(typeof pointerBlocked!=='undefined'&&pointerBlocked){this.updateStatus('cannot step: game action is in progress');return;}
		const plan=this.buildPlan();
		if(plan.error){console.log(this.formatPlan(plan));this.updateStatus(plan.error,true);return;}
		const text=this.formatPlan(plan);
		console.log(text);
		this.updateStatus(text.replace(/\n/g,' | '),true);
		if(this.guardOverlayMode!=='none')this.refreshGuardOverlay(true);
		const action=plan.result.actions&&plan.result.actions.length?plan.result.actions[0]:null;
		if(action==null)return;

		const unit=plan.unit,ai=unit.player.aiControl,unitAI=ai.ensureUnitAIControl(unit);
		ai.aiTestSingleStepUnit=unit;
		unitAI.aiTestStopAfterAction=true;
		unitAI.aiTestAbilityControl=true;
		console.log('AI TEST STEP: '+(action.label||action.type));
		try{ai.executeTacticalAction(unit,action,{singleStep:true});}
		catch(err){ai.finishAITestSingleStep(unit);throw err;}
		finally{unitAI.aiTestAbilityControl=false;}
		this.lastPlan=null;
		this.updateStatus('executed: '+(action.label||action.type),true);
	},

	onActionComplete(unit)
	{
		if(unit===this.debugUnit)
		{
			this.guardOverlaySignature=null;
			if(this.guardOverlayMode!=='none')this.refreshGuardOverlay(true);
			this.updateStatus('AI step complete');
		}
	}
};

AITest.init();
