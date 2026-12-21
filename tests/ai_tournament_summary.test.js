// Online means, paired assignment, partial and stopped exclusions.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const Summary=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../Html/aitournamentsummary.js'),'utf8')+'\nAITournamentSummary');
const s=new Summary();
const player=(name,aliveStrength,lostStrength,summonedStrength=0)=>({name,aliveStrength,lostStrength,summonedStrength});
const point=(round,a,b,partial=false)=>({round,partial,players:[a,b]});
const a=player('a',12,4,16),b=player('b',8,8,16);
const row=(status,swap=false)=>({status,players:[{name:'a',planner:swap?'B':'A'},{name:'b',planner:swap?'A':'B'}],telemetry:{players:[a,b]}});
s.add(row('completed'),[point(0,a,b),point(1,a,b),point(2,a,b,true)]);
s.add(row('draw',true),[point(0,a,b)]);
s.add(row('stopped'),[point(0,a,b),point(1,a,b),point(2,a,b)]);
const m=s.metrics('A'),d=s.dynamics();
assert.equal(m.telemetryEntries,2);assert.equal(m.averageSummonedStrength,16);assert.equal(m.averageLostStrength,6);
assert.equal(d.A.length,2);assert.equal(d.A[0].averageArmyStrength,10);assert.equal(d.A[0].averageCumulativeLosses,6);
assert.equal(d.A[0].games,2);assert.equal(d.A[1].games,1);assert.equal(d.A[1].averageArmyStrength,12);
assert.equal(s.metrics('unknown').averageLostStrength,null);
s.add({...row('completed'),players:[{name:'a',planner:'A'},{name:'b',planner:'A'}]},[point(0,a,b)]);
assert.equal(s.dynamics().A[0].entries,4);assert.equal(s.dynamics().A[0].games,3);
console.log('AI_TOURNAMENT_SUMMARY_PASS: paired means, same-planner entries, partial/stopped excluded, no padding');
