const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('../planner.js');
const month=new Date(2026,10,1,12),now=new Date(2026,10,22,12);
const plan={target:120,weekly:[8,8,8,8,8,0,0],overrides:{}};
const forecast=(p=plan,days={},active=null,time=now)=>P.forecast(p,month,days,active,time,40);
test('actual replaces planned; expired unrecorded days never inflate forecast',()=>{
 const f=forecast(plan,{'2026-11-22':{total:6}});
 assert.equal(f.actual,6);assert.equal(f.planned,48);assert.equal(f.projected,54);
 assert.equal(f.editable,6);assert.equal(f.perShift,11);assert.ok(f.missed>0);
});
test('date override cancels a working day or adds a weekend shift',()=>{
 const f=forecast({...plan,overrides:{'2026-11-22':0,'2026-11-28':4}});
 assert.equal(f.planned,52);assert.equal(f.editable,7);
});
test('current session uses full plan once and recorded day takes precedence',()=>{
 const active={date:'2026-11-22',checkIn:'08:00',breaks:[]};
 const f=forecast(plan,{},active);assert.equal(f.activeEstimate,8);assert.equal(f.projected,56);
 const completed=forecast(plan,{'2026-11-22':{total:5}},active);
 assert.equal(completed.activeEstimate,0);assert.equal(completed.projected,53);
});
test('active overtime and excess break allowance affect only the forecast',()=>{
 const p={target:120,weekly:[2,0,0,0,0,0,0]};
 const a={date:'2026-11-22',checkIn:'08:00',breaks:[{start:'10:00',end:'11:00'}]};
 assert.equal(forecast(p,{},a).activeEstimate,220/60);
});
test('forgotten session is excluded with an explicit warning',()=>{
 const f=forecast(plan,{}, {date:'2026-11-21',checkIn:'08:00',breaks:[]});
 assert.equal(f.unresolved,true);assert.equal(f.activeEstimate,0);
});
test('past month has no future shifts, and no division by zero',()=>{
 const f=P.forecast(plan,new Date(2026,9,1),{},null,now);
 assert.equal(f.projected,0);assert.equal(f.perShift,null);
});
test('leap year and year boundaries use local dates',()=>{
 const p={target:120,weekly:[1,1,1,1,1,1,1]};
 assert.equal(P.forecast(p,new Date(2028,1,1),{},null,new Date(2028,0,1)).planned,29);
 assert.equal(P.forecast(p,new Date(2027,0,1),{},null,new Date(2026,11,31)).planned,31);
});
test('no plan is empty, malformed hours cannot yield NaN',()=>{
 assert.equal(forecast(null).projected,0);
 assert.deepEqual(P.normalize({weekly:[-3,'x',200]}).weekly,[0,0,16,0,0,0,0]);
});
test('forecast leaves inputs untouched and reports excess separately',()=>{
 const p={target:10,weekly:[8,8,8,8,8,0,0]},days={'2026-11-22':{total:20}};
 const before=JSON.stringify([p,days]);const f=forecast(p,days);
 assert.equal(f.gap,0);assert.equal(f.over,58);assert.equal(JSON.stringify([p,days]),before);
});

test('departure uses weekly plan, then dated override, with 8h fallback for no shift',()=>{
 const session={date:'2026-11-22',checkIn:'08:12',breaks:[]};
 const p={weekly:[6,0,0,0,0,0,0]};
 const due=P.departure(p,session,40,now);
 assert.equal(due.target,6);assert.equal(due.at.getHours(),14);assert.equal(due.at.getMinutes(),12);
 assert.equal(P.departure({...p,overrides:{'2026-11-22':4}},session,40,now).target,4);
 for(const plan of [null,{weekly:[0]},{...p,overrides:{'2026-11-22':0}}]){
  const d=P.departure(plan,session,40,now);assert.equal(d.target,8);assert.equal(d.fallback,true);
 }
});
test('departure only adds breaks above the paid allowance, including an open break',()=>{
 const s={date:'2026-11-22',checkIn:'08:00',breaks:[{start:'10:00',end:'10:30'}]};
 assert.equal(P.departure(null,s,40,now).at.getHours(),16);
 s.breaks.push({start:'11:30',end:null});
 const d=P.departure(null,s,40,now);
 assert.equal(d.at.getHours(),16);assert.equal(d.at.getMinutes(),20);assert.equal(d.onBreak,true);
});
test('departure handles overnight shifts, completion and forgotten shifts',()=>{
 const s={date:'2026-11-21',checkIn:'22:00',breaks:[]};
 const d=P.departure(null,s,40,new Date(2026,10,22,2));
 assert.equal(d.at.getDate(),22);assert.equal(d.at.getHours(),6);assert.equal(d.reached,false);
 assert.equal(P.departure(null,s,40,new Date(2026,10,22,6)).reached,true);
 assert.equal(P.departure(null,s,40,new Date(2026,10,22,15)),null);
 assert.equal(P.departure(null,null,40,now),null);
});
test('forecast counts exactly 28, 29, 30 or 31 days for the selected month',()=>{
 const p={weekly:[1,1,1,1,1,1,1]};
 for(const [year,month,count] of [[2027,1,28],[2028,1,29],[2026,3,30],[2026,0,31]]){
  assert.equal(P.forecast(p,new Date(year,month,1),{},null,new Date(2025,0,1)).planned,count);
 }
});

// Expected hours = already worked this month + planned from today to month
// end. January 2027: Sundays 3/10/17/24/31 (5x12=60) and Wednesdays
// 6/13/20/27 (4x7=28) total 88, even though the monthly target is 120.
const janPlan={target:120,weekly:[12,0,0,7,0,0,0],overrides:{}};
const janForecast=(p=janPlan,days={},active=null,time=new Date(2027,0,2,12))=>
  P.forecast(p,new Date(2027,0,1,12),days,active,time,40);

test('expected: Sun 12h + Wed 7h in Jan 2027 from Jan 2 is 88, not the 120 target',()=>{
 const f=janForecast();
 assert.equal(f.daysInMonth,31);
 assert.equal(f.actual,0);
 assert.equal(f.planned,88);
 assert.equal(f.remaining,88);
 assert.equal(f.expected,88);
 assert.equal(f.projected,88);
 assert.equal(f.target,120);
 assert.equal(f.gap,32);
 assert.deepEqual(f.rows.map(r=>r.date),[
  '2027-01-03','2027-01-06','2027-01-10','2027-01-13','2027-01-17',
  '2027-01-20','2027-01-24','2027-01-27','2027-01-31']);
});

test('expected: no work yet this month counts only planned hours from today',()=>{
 // Jan 1 2027 is a Friday (not planned), so the whole month is still ahead.
 const f=janForecast(janPlan,{},null,new Date(2027,0,1,12));
 assert.equal(f.actual,0);
 assert.equal(f.expected,88);
});

test('expected: dated overrides beat the weekly pattern',()=>{
 // Cancel Wed Jan 6, shorten Sun Jan 3 to 4h, add Fri Jan 8 (not in pattern).
 const f=janForecast({...janPlan,overrides:{'2027-01-03':4,'2027-01-06':0,'2027-01-08':5}});
 assert.equal(f.planned,88-8-7+5);
 assert.equal(f.expected,78);
 assert.equal(f.rows.find(r=>r.date==='2027-01-08').hours,5);
 assert.ok(!f.rows.some(r=>r.date==='2027-01-06'));
});

test('expected: mid-month adds actual worked and only future planned days',()=>{
 // On Fri Jan 15: worked Sun 3 (12), Wed 6 (7), Sun 10 (10, less than plan);
 // Wed 13 was planned but not worked, so it is missed and never counted.
 const days={'2027-01-03':{total:12},'2027-01-06':{total:7},'2027-01-10':{total:10}};
 const f=janForecast(janPlan,days,null,new Date(2027,0,15,12));
 assert.equal(f.actual,29);
 // Remaining: Sun 17/24/31 (36) + Wed 20/27 (14).
 assert.equal(f.planned,50);
 assert.equal(f.expected,79);
 assert.equal(f.missed,1);
});

test('expected: today is counted once when active or already recorded',()=>{
 const sunday=new Date(2027,0,3,12);
 const active=janForecast(janPlan,{}, {date:'2027-01-03',checkIn:'08:00',breaks:[]},sunday);
 assert.equal(active.activeEstimate,12);
 assert.equal(active.planned,76);
 assert.equal(active.expected,88);
 const recorded=janForecast(janPlan,{'2027-01-03':{total:12}},
  {date:'2027-01-03',checkIn:'08:00',breaks:[]},sunday);
 assert.equal(recorded.actual,12);
 assert.equal(recorded.activeEstimate,0);
 assert.equal(recorded.expected,88);
});

test('expected: month length changes the planned total for the same pattern',()=>{
 // Feb 2027 has 28 days: Sundays 7/14/21/28 (48) + Wednesdays 3/10/17/24 (28).
 const feb=P.forecast(janPlan,new Date(2027,1,1,12),{},null,new Date(2027,0,2,12),40);
 assert.equal(feb.daysInMonth,28);
 assert.equal(feb.expected,76);
});

test('expected: breakdown audits the total by weekday and overrides',()=>{
 const f=janForecast();
 assert.deepEqual(f.breakdown.map(b=>[b.weekday,b.hours,b.count,b.total,b.source]),
  [[0,12,5,60,'weekly'],[3,7,4,28,'weekly']]);
 assert.equal(f.breakdown.reduce((s,b)=>s+b.total,0),f.planned);
 const o=janForecast({...janPlan,overrides:{'2027-01-08':5}});
 assert.ok(o.breakdown.some(b=>b.source==='override'&&b.weekday===5&&b.total===5));
});

test('expected: a recorded day with total 0 does not block planning',()=>{
 // Jan 3 (Sun, planned 12) has a zero-hour record; it must still be planned.
 const f=janForecast(janPlan,{'2027-01-03':{total:0}},null,new Date(2027,0,2,12));
 assert.equal(f.actual,0);
 assert.equal(f.planned,88);
 assert.equal(f.expected,88);
 assert.ok(f.rows.some(r=>r.date==='2027-01-03'&&r.status==='planned'&&r.hours===12));
 const corrupt=janForecast(janPlan,{'2027-01-03':{total:'x'}},null,new Date(2027,0,2,12));
 assert.equal(corrupt.expected,88);
});
