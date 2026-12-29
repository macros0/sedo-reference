const assert=require('node:assert/strict');
const {model,date,safeLink}=require('../web/automation-status.js');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const clockReports=JSON.parse(execFileSync(process.env.SEDO_PYTHON||'python',
 ['-B','-m','tests.status_clock_fixture'],{cwd:path.join(__dirname,'..'),encoding:'utf8'}));
const clockAt=Date.parse('2026-11-13T21:00:00Z');
for(const {utc,report} of require('./fixtures/legacy-automation-status.json')){
 const instant=Date.parse(utc),view=model(report,instant);
 assert.equal(view.tone,'success',report.sourcecraft.finished_at);
 assert.match(view.cards[2].independentDeployment.text,/Независимая выкладка · Успешно/);
 for(const delta of [-1,0,1]){
  assert.equal(model(report,instant+36*3600*1000+delta).tone,delta>0?'stale':'success');
  const running={...report,sourcecraft:{...report.sourcecraft,state:'processing'}};
  assert.equal(model(running,instant+30*60*1000+delta).cards[0].state,delta>0?'stale':'processing');
 }
 const invalid={...report,sourcecraft:{...report.sourcecraft,finished_at_utc:null}};
 assert.equal(model(invalid,instant).cards[0].state,'unknown');
}
assert.equal(date('2021-W53-1T00:00:00Z'),'время неизвестно');
assert.equal(date('2020-W53-7T00:00:00Z'),date('2021-01-03T00:00:00Z'));
assert.equal(date('2026-W46-6T00:00:00'),'время неизвестно');
for(const value of ['20261114T1200+01:0203','20261114T1200+0102:03']){
 assert.equal(date(value),'время неизвестно');
}
for(const [utc,offset] of Object.values(clockReports)){
 const view=model(offset,clockAt);
 assert.deepEqual(view,model(utc,clockAt));
 assert.equal(view.tone,'success');
 assert.match(view.updated,/14\.11\.2026, 00:00 МСК/);
 assert.match(view.cards[2].latestDeployment.text,/14\.11\.2026, 00:00 МСК/);
 for(const delta of [-1,0,1]){
  const after36Hours=clockAt+36*3600*1000+delta;
  assert.equal(model(offset,after36Hours).tone,delta>0?'stale':'success');
 }
}
const working=structuredClone(clockReports.sourcecraft[1]);
for(const save_status of ['retry_requested','superseded']){
 const report=structuredClone(clockReports.sourcecraft[1]);
 report.github.check={...report.github.check,state:'waiting',save_status};
 report.github.versions={count:null};
 report.github.publication={state:'waiting'};
 const view=model(report,clockAt);
 assert.equal(view.tone,'processing');
 assert.match(view.cards[1].lines[0],/Ветка main/);
}
working.sourcecraft.state='processing';
for(const delta of [-1,0,1]){
 const after30Minutes=clockAt+30*60*1000+delta;
 assert.equal(model(working,after30Minutes).cards[0].state,delta>0?'stale':'processing');
}
const legacy=report=>JSON.parse(JSON.stringify(report,(key,value)=>key.endsWith('_utc')?undefined:value));
const legacyUtc=legacy(clockReports.sourcecraft[0]);
const legacyOffset=legacy(clockReports.sourcecraft[1]);
const negative='2026-11-13T17:59:45.000001-03:00:15';
const legacyNegative=JSON.parse(JSON.stringify(legacyOffset,(_,value)=>
 value==='2026-11-14T00:00:15.000001+03:00:15'?negative:value));
for(const report of [legacyOffset,legacyNegative]){
 assert.deepEqual(model(report,clockAt),model(legacyUtc,clockAt));
 for(const delta of [-1,0,1]){
  assert.equal(model(report,clockAt+36*3600*1000+delta).tone,delta>0?'stale':'success');
  const active=structuredClone(report);
  active.sourcecraft.state='processing';
  assert.equal(model(active,clockAt+30*60*1000+delta).cards[0].state,delta>0?'stale':'processing');
 }
}
for(const normalized of [null,'bad','2026-11-13T21:00:00','2026-11-31T21:00:00Z','2026-11-14T00:00:15+03:00:15','2026-11-13T21:00:00Z\n']){
 const invalid=structuredClone(legacyOffset);
 invalid.sourcecraft.finished_at_utc=normalized;
 const view=model(invalid,clockAt);
 assert.equal(view.cards[0].state,'unknown');
 assert.match(view.cards[2].independentDeployment.text,/Независимая выкладка · Успешно.*00:00 МСК/);
}
for(const stamp of ['2026-11-14T00:00:15.010001+03:00:15.010000','2026-11-13T21:00:00.000001+00:00:00.000002']){
 const fractional=JSON.parse(JSON.stringify(legacyUtc,(_,value)=>value==='2026-11-13T21:00:00.000001Z'?stamp:value));
 assert.deepEqual(model(fractional,clockAt),model(legacyUtc,clockAt));
}
assert.equal(date('2026-11-14t00:00:15+03:00:15'),date('2026-11-13T21:00:00Z'));
const noZone=structuredClone(legacyUtc);
noZone.sourcecraft.finished_at='2026-11-13T21:00:00';
assert.equal(model(noZone,clockAt).cards[0].state,'unknown');
const oldReport=structuredClone(clockReports.home[0]);
delete oldReport.generated_at;
delete oldReport.generated_at_utc;
delete oldReport.github.last_successful_publication.finished_at_utc;
const oldView=model(oldReport,clockAt);
assert.equal(oldView.tone,'unknown');
assert.match(oldView.cards[2].latestDeployment.text,/14\.11\.2026, 00:00 МСК/);
const now=Date.parse('2026-11-13T12:00:00Z');
const data={format:1,generated_at:'2026-11-13T11:00:00Z',sourcecraft:{state:'success',finished_at:'2026-11-13T07:02:00Z',contours:{prod:{observed_at:'2026-11-13T07:01:00Z',changed:false},test:{observed_at:'2026-11-13T07:02:00Z',changed:false}}},github:{check:{state:'success'},versions:{count:0,checked_at:'2026-11-13T08:00:00Z'},publication:{state:'success',finished_at:'2026-11-13T09:00:00Z'}}};
assert.equal(model(data,now).tone,'success');
for(const value of [undefined,'bad']){const missing=structuredClone(data);missing.sourcecraft.finished_at=value;assert.equal(model(missing,now).tone,'unknown','success requires a valid finish time')}
for(const env of ['prod','test']){const old=structuredClone(data);old.sourcecraft.contours[env].observed_at='2026-10-28T07:00:00Z';assert.equal(model(old,now).tone,'stale','each contour must be recent')}

assert.match(model(data,now).cards[0].lines[0],/10:01.*МСК/);
assert.match(model(data,now).summary,/новых редакций нет/);
{
 const report=structuredClone(data);
 const expires=now+30*24*3600*1000;
 const certificate={expires_at_utc:new Date(expires).toISOString()};
 report.sourcecraft.tls={certificates:{
  'lk.sfr.gov.ru':certificate,'Russian_Trusted_Sub_CA_2024.cer':certificate,
  'ecp.sfr.gov.ru':{expires_at:'invalid'},'<script>':certificate
 }};
 const before=model(report,now-1);
 assert.deepEqual(before.cards[0].warnings,[]);
 const view=model(report,now);
 assert.equal(view.tone,'success');
 assert.match(view.summary,/предупреждение о сертификатах/);
 assert.equal(view.cards[0].warnings.length,2);
 assert.match(view.cards[0].warnings[0].title,/lk\.sfr\.gov\.ru/);
 assert.match(view.cards[0].warnings[1].action,/автоматически/);
 assert.match(model(report,expires).cards[0].warnings[0].action,/поддержку СФР/);
 report.collector_source='home';
 assert.doesNotMatch(model(report,now).summary,/сертификат/);
 report.collector_source='sourcecraft';
 report.sourcecraft.state='failure';
 report.sourcecraft.tls={pending_root_sha256:'a'.repeat(64)};
 const pending=model(report,now).cards[0].warnings[0];
 assert.match(pending.action,/APPROVED_ROOT_SHA256/);
 assert.equal(pending.urgent,true);
}
let d=structuredClone(data);d.github.publication.state='failure';assert.equal(model(d,now).tone,'failure');assert.doesNotMatch(model(d,now).summary,/успешно/);
d=structuredClone(data);d.github.publication.state='waiting';d.github.versions.count=4;assert.equal(model(d,now).tone,'processing');assert.match(model(d,now).cards[1].lines[0],/4/);
d=structuredClone(data);d.github.publication.state='superseded';d.github.last_successful_publication={finished_at:'2026-11-13T09:00:00Z'};
assert.equal(model(d,now).cards[2].state,'superseded');
assert.match(model(d,now).summary,/опубликована другая версия/);
assert.match(model(d,now).cards[2].lines[0],/другую версию справочника/);
assert.doesNotMatch(model(d,now).cards[2].lines.join(' '),/Предыдущая|Ожидает/);
const publicationURL=id=>'https://github.com/macros0/sedo-reference/actions/runs/'+id;
const publicationReport=structuredClone(data);
const related={state:'success',run_id:41,url:publicationURL(41),finished_at:'2026-11-13T09:00:00Z'};
const latest={state:'success',run_id:42,url:publicationURL(42),finished_at:'2026-11-13T10:31:00Z'};
publicationReport.github.publication=related;
publicationReport.github.last_successful_publication=latest;
const expectedLast='Последняя успешная выкладка: 13.11.2026, 13:31 МСК';
const publicationCard=model(publicationReport,now).cards[2];
assert.equal(publicationCard.url,related.url);
assert.deepEqual(publicationCard.latestDeployment,{text:expectedLast,url:latest.url},'an independent deployment stays visible alongside the earlier verified publication');
for(const [finished_at,tone,summary] of [
 ['2026-11-13T10:45:00Z','failure',/ошибка независимой выкладки GitHub Pages/],
 ['2026-11-13T10:15:00Z','success',/успешно · новых редакций нет/]
]){
 const report=structuredClone(publicationReport);
 report.github.independent_publication={state:'failure',run_id:43,url:publicationURL(43),finished_at};
 const view=model(report,now);
 assert.equal(view.tone,tone);
 assert.match(view.summary,summary);
 assert.equal(view.cards[2].state,'success');
 assert.equal(view.cards[2].url,related.url);
 assert.match(view.cards[2].independentDeployment.text,/Независимая выкладка · Ошибка/);
 assert.equal(view.cards[2].latestDeployment.url,latest.url);
}
for(const [state,tone] of [['waiting','processing'],['failure','failure'],['superseded','unknown']]){
 const independent=structuredClone(publicationReport);independent.github.publication.state=state;
 const view=model(independent,now);
 assert.equal(view.tone,tone);
 assert.equal(view.cards[2].state,state);
 assert.equal(view.cards[2].latestDeployment.text,expectedLast);
 assert.equal(view.cards[2].latestDeployment.url,latest.url);
}
const stalePublication=model(publicationReport,now+48*3600*1000);
assert.equal(stalePublication.tone,'stale');
assert.equal(stalePublication.cards[2].latestDeployment.url,latest.url);
publicationReport.github.last_successful_publication={...latest,run_attempt:1};
publicationReport.github.publication={...related,run_attempt:2};
let qualified=model(publicationReport,now).cards[2];
assert.equal(qualified.latestDeployment.url,latest.url+'/attempts/1','an independent deployment can belong to an earlier successful attempt');
assert.equal(qualified.url,related.url+'/attempts/2','the verification result also belongs to a specific attempt');
delete publicationReport.github.publication.url;
assert.equal(model(publicationReport,now).cards[2].latestDeployment.url,latest.url+'/attempts/1');
publicationReport.github.publication=publicationReport.github.last_successful_publication;
qualified=model(publicationReport,now).cards[2];
assert.equal(qualified.url,latest.url+'/attempts/1');
assert.equal(qualified.latestDeployment.url,null);
publicationReport.github.publication=related;
publicationReport.github.last_successful_publication=related;
const sameRun=model(publicationReport,now).cards[2];
assert.equal(sameRun.url,related.url);
assert.deepEqual(sameRun.latestDeployment,{text:'Последняя успешная выкладка: 13.11.2026, 12:00 МСК',url:null},'the same run should have only one link');
publicationReport.github.last_successful_publication={...related,run_attempt:1};
publicationReport.github.publication={...related,state:'failure',run_attempt:2,finished_at:'2026-11-13T10:00:00Z'};
const failedRetry=model(publicationReport,now).cards[2];
assert.equal(failedRetry.state,'failure');
assert.equal(failedRetry.latestDeployment.text,'Последняя успешная выкладка: 13.11.2026, 12:00 МСК');
assert.equal(failedRetry.url,related.url+'/attempts/2');
assert.equal(failedRetry.latestDeployment.url,related.url+'/attempts/1');
assert.equal(safeLink(failedRetry.latestDeployment.url),failedRetry.latestDeployment.url);
for(const checkState of ['cancelled','failure']){
 const report=structuredClone(data);
 report.github.check={state:checkState,url:publicationURL(40)};
 report.github.versions={count:null,checked_at:null};
 report.github.publication={state:'not_published'};
 const deployed={...latest,run_attempt:1};
 report.github.last_successful_publication=deployed;
 for(const [attempt,state,label] of [[1,'success','Успешно'],[2,'failure','Ошибка']]){
  report.github.independent_publication={...deployed,state,run_attempt:attempt};
  const view=model(report,now),card=view.cards[2];
  assert.equal(view.cards[1].state,checkState);
  assert.equal(view.cards[1].url,publicationURL(40));
  assert.equal(card.state,'not_published');
  assert.match(card.lines[0],/Публикация по итогам проверки СФР не состоялась/);
  assert.equal(card.url,null);
  assert.match(card.independentDeployment.text,new RegExp('Независимая выкладка · '+label));
  assert.equal(card.independentDeployment.url,deployed.url+'/attempts/'+attempt);
  assert.equal(card.latestDeployment.text,expectedLast);
  assert.equal(card.latestDeployment.url,attempt===1?null:deployed.url+'/attempts/1');
 }
 delete report.github.independent_publication;
 report.github.publication=deployed;
 const legacyPages=model(report,now).cards[2];
 assert.match(legacyPages.lines[0],/Связь с проверкой СФР не подтверждена/);
 assert.doesNotMatch(legacyPages.lines.join(' '),/Обновление опубликовано|Независимая выкладка/);
 assert.equal(legacyPages.url,deployed.url+'/attempts/1');
 report.github.publication={...deployed,candidate_sha:'a'.repeat(40)};
 assert.match(model(report,now).cards[2].lines[0],/Обновление опубликовано/);
}
{
 const report=structuredClone(data);
 report.github.check.state='waiting';
 report.github.versions={count:null,checked_at:null};
 report.github.independent_publication={...latest,state:'failure',run_attempt:2};
 const view=model(report,now);
 assert.match(view.cards[1].lines[0],/Ожидается обработка новых снимков SourceCraft/);
 assert.match(view.cards[2].lines[0],/Обновление опубликовано/);
 assert.match(view.cards[2].independentDeployment.text,/Независимая выкладка · Ошибка/);
 assert.equal(view.cards[2].independentDeployment.url,latest.url+'/attempts/2');
}
for(const state of ['processing','failure']){
 const report=structuredClone(data);
 report.sourcecraft.state=state;
 report.github.check.state='waiting';
 report.github.versions={count:null,checked_at:null};
 const view=model(report,now);
 assert.match(view.cards[1].lines[0],/Ожидается обработка новых снимков SourceCraft/);
 assert.doesNotMatch(view.cards[1].lines.join(' '),/Новых редакций нет/);
 assert.match(view.cards[2].lines[0],/Обновление опубликовано/);
}
d=structuredClone(data);d.github.check.state='processing';d.github.versions.count=null;assert.match(model(d,now).cards[1].lines[0],/выполняется/);
d=structuredClone(data);delete d.sourcecraft.contours.test.observed_at;assert.notEqual(model(d,now).tone,'success');
d=structuredClone(data);d.sourcecraft.state='failure';assert.equal(model(d,now).tone,'failure');
const reportExpiry=Date.parse('2026-11-14T23:00:00Z');
for(const offset of [-1,0,1]){
 const view=model(d,reportExpiry+offset);
 assert.equal(view.tone,'failure');
 assert.match(view.summary,/есть ошибка/);
 if(offset>0)assert.match(view.summary,/данные статуса устарели/);
 else assert.doesNotMatch(view.summary,/устарели/);
}
assert.equal(model(data,now+48*3600*1000).tone,'stale');
d=structuredClone(data);d.generated_at='bad';assert.equal(model(d,now).tone,'unknown');assert.doesNotThrow(()=>date('bad'));
assert.equal(safeLink('javascript:alert(1)'),null);assert.equal(safeLink('https://evil.test'),null);
assert.equal(model(null,now).tone,'unknown');

// Home mode records GitHub's processing time, independent of SourceCraft's heartbeat.
const home=structuredClone(data);
home.collector_source='home';
home.github.check.url='https://github.com/macros0/sedo-reference/actions/runs/42';
home.sourcecraft.state='failure';
home.sourcecraft.error='inactive heartbeat unavailable';
let homeView=model(home,now);
assert.equal(homeView.tone,'success');
assert.match(homeView.cards[0].title,/Домашний сборщик/);
assert.equal(homeView.cards[0].url,home.github.check.url);
assert.match(homeView.cards[0].lines.join(' '),/GitHub.*11:00 МСК/);
assert.doesNotMatch(homeView.cards[0].lines.join(' '),/SourceCraft|inactive|07:00/);
home.github.check.state='processing';
home.github.versions={count:null,checked_at:null};
homeView=model(home,now);
assert.equal(homeView.cards[0].state,'processing');
assert.equal(homeView.tone,'processing');

// The next scheduled run depends on the current time, never on a stale report
// or the visitor's time zone. 04:00/04:17 UTC are 07:00/07:17 Moscow.
let next=model(data,Date.parse('2026-11-13T03:59:59Z'));
assert.match(next.cards[0].lines.at(-1),/Следующая проверка по расписанию: 13\.11\.2026, 07:00 МСК/);
assert.match(next.cards[1].lines.at(-1),/Следующий забор по расписанию: 13\.11\.2026, 07:17 МСК/);
next=model(data,Date.parse('2026-11-13T04:00:00Z'));
assert.match(next.cards[0].lines.at(-1),/14\.11\.2026, 07:00 МСК/);
assert.match(next.cards[1].lines.at(-1),/13\.11\.2026, 07:17 МСК/);
next=model(data,Date.parse('2026-12-31T21:30:00Z'));
assert.match(next.cards[0].lines.at(-1),/01\.01\.2027, 07:00 МСК/);
assert.match(next.cards[1].lines.at(-1),/01\.01\.2027, 07:17 МСК/);
assert.match(next.updated,/Фактический запуск может задержаться/);
console.log('Automation status states and safe links passed.');

(async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 let time=0,timerId=0;const timers=new Map(),events=new Map();
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 async function advance(milliseconds){
  const target=time+milliseconds;
  for(;;){
   const next=[...timers].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];
   if(!next)break;
   time=next[1].at;timers.delete(next[0]);next[1].callback();await flush();
  }
  time=target;await flush();
 }
 const context={module:{exports:{}},AbortController,
  setTimeout:(callback,delay)=>{timers.set(++timerId,{callback,at:time+delay});return timerId},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/automation-status.js'),'utf8'),context);
 const {mount}=context.module.exports;
 class Element{constructor(){this.dataset={};this.children=[];this.textContent=''}append(...items){this.children.push(...items)}replaceChildren(...items){this.children=[...items]}}
 const nodes=Object.fromEntries(['automation-status','automation-summary','automation-cards','automation-note','automation-refresh'].map(id=>[id,new Element()]));
 const doc={visibilityState:'visible',getElementById:id=>nodes[id],createElement:()=>new Element(),addEventListener:(type,handler)=>events.set(type,handler)};
 const visibility=state=>{doc.visibilityState=state;events.get('visibilitychange')()};
 let fail=false,calls=0,pending;
 const current=structuredClone(data);current.generated_at=new Date().toISOString();current.sourcecraft.finished_at=current.generated_at;
 for(const value of Object.values(current.sourcecraft.contours))value.observed_at=current.generated_at;
 const app=mount(doc,async(url,options)=>{calls++;assert.equal(options.credentials,'omit');assert.match(url,/raw.githubuser/);if(fail)throw new Error('offline');if(pending)await pending;return {ok:true,json:async()=>current}});
 await flush();
 assert.equal(nodes['automation-status'].dataset.tone,'success');assert.equal(nodes['automation-cards'].children.length,3);
 assert.equal(calls,1);
 await advance(59999);assert.equal(calls,1);
 await advance(1);assert.equal(calls,2,'visible tab refreshes at 60 seconds');
 visibility('hidden');await advance(180000);assert.equal(calls,2,'hidden tab stops polling');
 await app.refresh();assert.equal(calls,2,'hidden tab does not start requests');
 visibility('visible');await flush();assert.equal(calls,3,'returning tab refreshes immediately');
 await nodes['automation-refresh'].onclick();assert.equal(calls,4,'manual refresh remains available');
 await advance(60000);assert.equal(calls,5,'manual refresh leaves one polling timer');
 fail=true;await app.refresh();assert.equal(nodes['automation-status'].dataset.tone,'unknown');assert.match(nodes['automation-summary'].textContent,/недоступен/);assert.equal(nodes['automation-refresh'].disabled,false);
 fail=false;await advance(60000);assert.equal(nodes['automation-status'].dataset.tone,'success','polling recovers after network failure');
 const saved=current.github;
 current.github={check:{state:'cancelled',url:publicationURL(40)},publication:{state:'not_published'},
  independent_publication:{...latest,state:'failure',run_attempt:2},last_successful_publication:{...latest,run_attempt:1}};
 await app.refresh();
 const pagesCard=nodes['automation-cards'].children[2],links=pagesCard.children.filter(el=>el.href);
 assert.deepEqual(links.map(el=>[el.textContent,el.href]),[
  ['Открыть независимую выкладку',latest.url+'/attempts/2'],
  ['Открыть последнюю успешную выкладку',latest.url+'/attempts/1']
 ]);
 current.github=saved;
 const freshGeneratedAt=current.generated_at;
 current.github.publication.state='failure';
 current.generated_at=new Date(Date.parse(freshGeneratedAt)-48*3600*1000).toISOString();
 await app.refresh();
 assert.equal(nodes['automation-status'].dataset.tone,'failure');
 assert.match(nodes['automation-summary'].textContent,/есть ошибка.*данные статуса устарели/);
 current.generated_at=freshGeneratedAt;
 await app.refresh();
 assert.equal(nodes['automation-status'].dataset.tone,'failure');
 assert.match(nodes['automation-summary'].textContent,/есть ошибка/);
 assert.doesNotMatch(nodes['automation-summary'].textContent,/устарели/);
 current.github.publication.state='success';
 let release;pending=new Promise(resolve=>{release=resolve});
 const before=calls,inFlight=app.refresh();
 visibility('hidden');visibility('visible');await app.refresh();assert.equal(calls,before+1,'visibility changes and manual clicks do not overlap requests');
 pending=undefined;release();await inFlight;
 await advance(60000);assert.equal(calls,before+2,'in-flight completion leaves one timer');
 visibility('hidden');await advance(180000);assert.equal(calls,before+2);
 const hiddenEvents=new Map(),hiddenDoc={...doc,visibilityState:'hidden',addEventListener:(type,handler)=>hiddenEvents.set(type,handler)};calls=0;
 mount(hiddenDoc,async()=>{calls++;return {ok:true,json:async()=>current}});
 await flush();await advance(120000);assert.equal(calls,0,'initially hidden tab waits');
 hiddenDoc.visibilityState='visible';hiddenEvents.get('visibilitychange')();await flush();assert.equal(calls,1);
 hiddenDoc.visibilityState='hidden';hiddenEvents.get('visibilitychange')();
 console.log('Automation status rendering, 60-second polling, visibility pause, recovery and request concurrency passed.');
})().catch(error=>{console.error(error);process.exitCode=1});
