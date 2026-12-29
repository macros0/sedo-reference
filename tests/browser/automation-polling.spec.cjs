const {test,expect}=require('@playwright/test');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const {gzipSync}=require('node:zlib');

const sourceURL='https://codeload.sourcecraft.tech/alexey-sagitov/sedo-xsd-collector/tarball/refs/heads/status*';
test.beforeEach(async({page})=>{
 await page.route(sourceURL,route=>route.abort());
});

function statusArchive(latest){
 const payload=Buffer.from(JSON.stringify({format:1,latest}));
 const tar=Buffer.alloc(1024+Math.ceil(payload.length/512)*512+1024);
 const directory='alexey-sagitov-sedo-xsd-collector-83b4dfa/';
 tar.write(directory);
 tar.write('5',156);
 tar.write(directory+'status.json',512);
 tar.write(payload.length.toString(8).padStart(11,'0'),512+124);
 tar.write('0',512+156);
 payload.copy(tar,1024);
 return gzipSync(tar);
}

test('SourceCraft finishes between GitHub reports and the open tab updates automatically',async({page})=>{
 const now=new Date('2026-12-24T04:03:00Z');
 await page.clock.install({time:now});
 await page.clock.pauseAt(new Date(+now+1000));
 const start='2026-12-24T04:01:12Z',finish='2026-12-24T04:02:50Z';
 const contour=key=>({observed_at:finish,content_id:key.repeat(64),changed:false});
 const failed={run_id:'47',state:'failure',complete:false,started_at:'2026-12-23T04:01:13Z',
  finished_at:'2026-12-23T04:02:41Z',error:'TimeoutError',contours:{prod:contour('a')}};
 const report={format:1,generated_at:'2026-12-23T21:07:21Z',collector_source:'sourcecraft',sourcecraft:failed,
  github:{check:{state:'success',finished_at:'2026-12-23T12:51:42Z'},versions:{count:0},publication:{state:'success'}}};
 const success={run_id:'48',state:'success',complete:true,started_at:start,finished_at:finish,
  contours:{prod:contour('a'),test:contour('b')},
  tls:{certificates:{'lk.sfr.gov.ru':{expires_at:'2027-01-06T11:57:53+00:00'}}}};
 let archive=statusArchive({...success,contours:{prod:contour('a')}});
 let githubOffline=false;
 const headers={'access-control-allow-origin':'*'};
 await page.route('https://raw.githubusercontent.com/macros0/sedo-reference/automation-status/status.json*',
  route=>githubOffline?route.abort():route.fulfill({json:report,headers}));
 await page.route(sourceURL,route=>route.fulfill({body:archive,headers}));
 await page.goto('/site/');
 const cards=page.locator('.automation-card');
 const button=page.locator('#automation-refresh');
 await expect(cards.first()).toContainText('TimeoutError');
 await page.locator('#automation-summary').click();
 archive=statusArchive({run_id:'48',started_at:start,state:'processing',complete:false,contours:{}});
 await page.clock.runFor(60000);
 await expect(cards.first()).toContainText('Выполняется');
 archive=statusArchive(success);
 await page.clock.runFor(60000);
 await expect(cards.first()).toContainText('запуск № 48');
 await expect(cards.first()).toContainText('Тестовый: 24.12.2026, 07:02 МСК · XSD без изменений');
 await expect(page.locator('#automation-summary')).toContainText('успешно');
 const warning=cards.first().locator('.automation-certificate');
 await expect(warning).toContainText('Истекает сертификат lk.sfr.gov.ru');
 await expect(warning).toContainText('Действует до 06.01.2027, 14:57 МСК');
 await expect(warning).toContainText('Пока сбор успешен, ничего делать не нужно');
 await expect(page.locator('#automation-summary')).toContainText('предупреждение о сертификатах');
 await page.setViewportSize({width:390,height:844});
 expect(await warning.evaluate(box=>box.scrollWidth<=box.clientWidth)).toBe(true);
 await expect(cards.nth(1)).toContainText('Новых редакций нет');
 archive=statusArchive(failed);
 await page.clock.runFor(60000);
 await expect(button).toBeEnabled();
 await expect(cards.first()).toContainText('запуск № 48');
 archive=statusArchive({...success,run_id:'49',contours:{...success.contours,test:{...contour('c'),changed:true}},
  tls:{certificates:{'lk.sfr.gov.ru':{expires_at:'2027-03-01T11:57:53+00:00'}}}});
 await page.clock.runFor(60000);
 await expect(cards.nth(1)).toContainText('Ожидается обработка новых снимков SourceCraft');
 await expect(warning).toHaveCount(0);
 githubOffline=true;
 await page.clock.runFor(60000);
 await expect(page.locator('#automation-note')).toContainText('Отчёт GitHub временно недоступен');
 await expect(cards.first()).toContainText('запуск № 49');
 githubOffline=false;
 report.collector_source='home';
 await page.clock.runFor(60000);
 await expect(cards.first()).toContainText('Домашний сборщик');
});

test('published status uses the same instant in every card',async({page})=>{
 const reports=JSON.parse(execFileSync(process.env.SEDO_PYTHON||'python',
  ['-B','-m','tests.status_clock_fixture'],{cwd:path.join(__dirname,'../..'),encoding:'utf8'}));
 const initial=new Date('2026-11-13T21:00:00Z');
 await page.clock.setFixedTime(initial);
 let [report]=reports.sourcecraft;
 let replies=0;
 await page.route('https://raw.githubusercontent.com/macros0/sedo-reference/automation-status/status.json*',async route=>{
  replies++;
  await route.fulfill({json:report,headers:{'access-control-allow-origin':'*'}});
 });
 await page.goto('/site/');
 const summary=page.locator('#automation-summary');
 await expect(summary).toContainText('успешно');
 await summary.click();
 const cards=page.locator('.automation-card'), refresh=page.locator('#automation-refresh');
 async function request(next){
  const expected=replies+1;
  report=next;
  await refresh.click();
  await expect.poll(()=>replies).toBe(expected);
  await expect(refresh).toBeEnabled();
 }
 for(const [name,[utc,offset]] of Object.entries(reports)){
  await request(utc);
  const expected=await cards.allTextContents();
  expect(expected[0]).toContain(name==='home'?'Домашний сборщик':'SourceCraft');
  await request(offset);
  expect(await cards.allTextContents()).toEqual(expected);
  await expect(cards.nth(2)).toContainText('Последняя успешная выкладка: 14.11.2026, 00:00 МСК');
 }
 const legacy=report=>JSON.parse(JSON.stringify(report,(key,value)=>key.endsWith('_utc')?undefined:value));
 const legacyOffset=legacy(reports.sourcecraft[1]);
 const legacyNegative=JSON.parse(JSON.stringify(legacyOffset,(_,value)=>
  value==='2026-11-14T00:00:15.000001+03:00:15'?'2026-11-13T17:59:45.000001-03:00:15':value));
 await request(legacy(reports.sourcecraft[0]));
 const legacyText=await cards.allTextContents();
 const frozen=require('../fixtures/legacy-automation-status.json').slice(0,3).map(row=>row.report);
 for(const old of frozen){
  await request(old);
  await expect(summary).toContainText('успешно');
  expect(await cards.allTextContents()).toEqual(legacyText);
 }
 for(const old of [legacyOffset,legacyNegative]){
  await request(old);
  await expect(summary).toContainText('успешно');
  expect(await cards.allTextContents()).toEqual(legacyText);
 }
 const invalidLegacy=structuredClone(legacyOffset);
 invalidLegacy.sourcecraft.finished_at_utc=null;
 await request(invalidLegacy);
 await expect(cards.first()).toContainText('Нет данных');
 await expect(cards.nth(2)).toContainText('Независимая выкладка · Успешно · 14.11.2026, 00:00 МСК');
 for(const delta of [-1,0,1]){
  await page.clock.setFixedTime(new Date(+initial+36*3600*1000+delta));
  await request(frozen[2]);
  await expect(summary).toContainText(delta>0?'устарели':'успешно');
 }
 const working=structuredClone(frozen[1]);
 working.sourcecraft.state='processing';
 for(const delta of [-1,0,1]){
  await page.clock.setFixedTime(new Date(+initial+30*60*1000+delta));
  await request(working);
  await expect(cards.first()).toContainText(delta>0?'Данные устарели':'Выполняется');
 }
});

test('status polls every 60 seconds and pauses for hidden documents',async({page})=>{
 const initial=new Date('2026-11-14T12:00:00Z');
 await page.clock.install({time:initial});await page.clock.pauseAt(new Date(initial.getTime()+1000));
 await page.addInitScript(()=>{
  let state='visible';
  Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>state});
  window.changeVisibilityForTest=value=>{state=value;document.dispatchEvent(new Event('visibilitychange'))};
 });
 let requests=0,offline=false;
 await page.route('https://raw.githubusercontent.com/macros0/sedo-reference/automation-status/status.json*',async route=>{
  requests++;
  if(offline)return route.fulfill({status:503,body:'unavailable',headers:{'access-control-allow-origin':'*'}});
  return route.fulfill({json:{format:1,generated_at:initial.toISOString(),sourcecraft:{state:'success',finished_at:initial.toISOString(),contours:{prod:{observed_at:initial.toISOString()},test:{observed_at:initial.toISOString()}}},github:{check:{state:'success',finished_at:initial.toISOString()},versions:{count:0},publication:{state:'success'}}},headers:{'access-control-allow-origin':'*'}});
 });
 await page.goto('/site/');
 await expect.poll(()=>requests).toBe(1);
 await page.locator('#automation-summary').click();
 const button=page.locator('#automation-refresh');
 await expect(button).toBeEnabled();
 await page.clock.runFor(59999);expect(requests).toBe(1);
 await page.clock.runFor(1);await expect.poll(()=>requests).toBe(2);await expect(button).toBeEnabled();
 await page.evaluate(()=>window.changeVisibilityForTest('hidden'));
 await page.clock.runFor(180000);expect(requests).toBe(2);
 await page.evaluate(()=>window.changeVisibilityForTest('visible'));
 await expect.poll(()=>requests).toBe(3);await expect(button).toBeEnabled();
 await button.click();await expect.poll(()=>requests).toBe(4);await expect(button).toBeEnabled();
 offline=true;await page.clock.runFor(60000);await expect.poll(()=>requests).toBe(5);
 await expect(page.locator('#automation-summary')).toContainText('временно недоступен');await expect(button).toBeEnabled();
 offline=false;await page.clock.runFor(60000);await expect.poll(()=>requests).toBe(6);
 await expect(page.locator('#automation-summary')).toContainText('успешно');
});

test('Pages card keeps the linked check result while showing the latest actual deployment',async({page})=>{
 const runURL=id=>'https://github.com/macros0/sedo-reference/actions/runs/'+id;
 const linked={state:'success',run_id:41,url:runURL(41),run_attempt:2,finished_at:'2026-11-17T15:31:00Z'};
 const latest={state:'success',run_id:42,url:runURL(42),run_attempt:1,finished_at:'2026-11-18T11:51:00Z'};
 const report={format:1,generated_at:new Date().toISOString(),sourcecraft:{},github:{check:{state:'success'},versions:{count:0},publication:linked,last_successful_publication:linked}};
 await page.route('**/automation-status.js*',route=>route.fulfill({path:path.join(__dirname,'../../web/automation-status.js'),contentType:'application/javascript'}));
 await page.route('https://raw.githubusercontent.com/macros0/sedo-reference/automation-status/status.json*',route=>route.fulfill({json:report,headers:{'access-control-allow-origin':'*'}}));
 await page.goto('/site/');
 await page.locator('#automation-summary').click();
 const card=page.locator('.automation-card').filter({hasText:'GitHub Pages'});
 const linkedControl=card.getByRole('link',{name:'Открыть публикацию',exact:true});
 const latestControl=card.getByRole('link',{name:'Открыть последнюю успешную выкладку',exact:true});
 await expect(linkedControl).toHaveAttribute('href',linked.url+'/attempts/2');
 await expect(card.getByRole('link')).toHaveCount(1);
 report.github.last_successful_publication=latest;
 await page.locator('#automation-refresh').click();
 await expect(linkedControl).toHaveAttribute('href',linked.url+'/attempts/2');
 await expect(card).toContainText('17.11.2026, 18:31 МСК');
 await expect(card).toContainText('Последняя успешная выкладка: 18.11.2026, 14:51 МСК',{timeout:2000});
 await expect(latestControl).toHaveAttribute('href',latest.url+'/attempts/1');
});
