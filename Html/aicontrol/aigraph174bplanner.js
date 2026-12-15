// S1.7.4b: isolated unlimited-territory experiment; all other S1.7.4a policies inherited.
class Graph174bStrategicPlanner extends Graph173bStrategicPlanner
{
	constructor(ai,config={}){super(ai,{...AI_GRAPH_S174B_CONFIG,...config,maxHoldGoals:null});}
	withinLimits(goals){return goals.filter(g=>this.isOffensive(g.type)).length<=this.config.maxOffensiveGoals;}
	exportState(){return {...super.exportState(),version:5,config:{...this.config,maxHoldGoals:null}};}
	restoreState(data)
	{
		if(data?.version!==5)return false;
		return super.restoreState({...data,version:4,config:{...data.config,maxHoldGoals:null}});
	}
}
AIStrategicPlannerRegistry.register('graph174b',ai=>new Graph174bStrategicPlanner(ai));
