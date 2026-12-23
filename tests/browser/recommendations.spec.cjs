const {test, expect} = require('@playwright/test');
const {catalog} = require('./catalog-fixtures.cjs');

const source = 'https://t.me/c/1343697350/49416';
const editableSource = 'https://t.me/c/1343697350/46537';
const editableTable = 'https://docs.yandex.ru/edit/d/n1Dvh-VdGQPszOabw6LKqCPegnqahzm72s0qoIz-cKg6UFJkOFBSUEtoQQ?sk=yddb309f6e2c70d89fcb9551c91a89e16';

test('recommendation journal links to the message and its editions', async ({page}) => {
 await page.goto('/site/');
 await page.getByRole('link', {name:'Журнал рекомендаций'}).click();
 const journal = page.locator('#recommendation-journal');
 await expect(journal.getByRole('heading', {name:'Журнал рекомендаций'})).toBeVisible();
 await expect(journal.locator('tbody tr')).toHaveCount(catalog.recommendations.length);
 const row = journal.getByRole('row').filter({has:page.locator(`a[href="${source}"]`)});
 const sourceLink = container => container.locator(`a[href="${source}"]`);
 await expect(sourceLink(row)).toBeVisible();
 await expect(row).toContainText('otherChildFlagBirth');
 await expect(row).toContainText('multipart xsi:nil="true"');
 await expect(row.locator('time')).toHaveAttribute('datetime','2026-10-22');
 await expect(row.locator('.recommendation-status')).toHaveText('Продуктив');
 const childRecommendation = catalog.recommendations.find(r=>r.sources.some(s=>s.url===source));
 for(const link of childRecommendation.sources)await expect(row.locator(`a[href="${link.url}"]`)).toBeVisible();
 await row.getByRole('link', {name:'10110', exact:true}).click();
 await expect(journal).toBeHidden();
 const card = page.locator('#versions');
 const recommendations = journal.locator('.message-recommendations');
 const show = card.getByRole('link', {name:/^Рекомендации \(/});
 await expect(show).toHaveAttribute('href','#recommendations=1&message=10110');
 await show.click();
 await expect(card).toBeHidden();
 await expect(sourceLink(recommendations)).toBeHidden();
 await recommendations.locator('article').filter({has:sourceLink(page)}).locator('summary').click();
 await expect(sourceLink(recommendations)).toBeVisible();
 await expect(recommendations).toContainText('предположением');
 await journal.getByRole('link',{name:'← Карточка сообщения 10110'}).click();
 await expect(card).toBeVisible();
 await card.getByRole('link', {name:'Открыть дерево'}).first().click();
 const viewer = page.locator('#viewer');
 await viewer.getByRole('link', {name:/^Рекомендации \(/}).click();
 await recommendations.locator('article').filter({has:sourceLink(page)}).locator('summary').click();
 await expect(sourceLink(recommendations)).toBeVisible();
 await page.goBack();
 await expect(viewer).toBeVisible();
 const other = catalog.revisions.find(r => !catalog.recommendations.some(item => item.numbers.includes(r.number)));
 await page.goto('/site/#message='+other.number);
 await expect(page.locator('#versions .message-recommendations-link')).toHaveCount(0);
});

test('recommendation journal filters statuses and retains every source and message link', async ({page}) => {
 await page.goto('/site/#recommendations=1');
 const journal = page.locator('#recommendation-journal');
 const status = journal.locator('#recommendation-status-filter');
 for(const value of ['planned','production','obsolete','']){
  await status.selectOption(value);
  await expect(journal.locator('tbody tr')).toHaveCount(catalog.recommendations.filter(r=>!value||r.status===value).length);
 }
 const row = journal.getByRole('row').filter({has:page.locator(`a[href="${editableSource}"]`)});
 await expect(row.getByRole('link',{name:'10010',exact:true})).toBeVisible();
 await expect(row.getByRole('link',{name:'10110',exact:true})).toBeVisible();
 await expect(row.locator(`a[href="${editableTable}"]`)).toBeVisible();
 await row.getByRole('link',{name:'10010',exact:true}).click();
 await page.locator('#versions .message-recommendations-link').click();
 const recommendations = journal.locator('.message-recommendations');
 const item = recommendations.locator('article').filter({has:page.locator(`a[href="${editableSource}"]`)});
 await item.locator('summary').click();
 await expect(item.locator(`a[href="${editableTable}"]`)).toBeVisible();
 await expect(item.locator('.recommendation-status')).toHaveText('Продуктив');
 await expect(item).toContainText('20.08.2026');
});

test('individual recommendations have stable links in the journal and message card', async ({page,context}) => {
 const ids=catalog.recommendations.map(item=>item.id);
 expect(new Set(ids).size).toBe(ids.length);
 expect(ids.every(id=>typeof id==='string' && id.length>0)).toBe(true);
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async url=>{window.copiedUrl=url}}});
 });
 await page.goto('/site/?check=preview#recommendations=1');
 const journal=page.locator('#recommendation-journal');
 await expect(journal.locator('.recommendation-link')).toHaveCount(ids.length);
 const link=journal.getByRole('link',{name:/editable/});
 await expect(link).toHaveAttribute('href','#recommendation=46537');
 await link.click();
 const detail=journal.locator('.recommendation-page');
 await expect(detail.getByRole('heading',{level:1})).toContainText('editable');
 await expect(detail.locator(`a[href="${editableTable}"]`)).toBeVisible();
 await detail.getByRole('button',{name:'Копировать ссылку'}).click();
 await expect(detail.getByRole('status')).toHaveText('Ссылка скопирована');
 const url=await page.evaluate(()=>window.copiedUrl);
 expect(url).toBe(new URL('/site/#recommendation=46537',page.url()).href);
 const tab=await context.newPage();
 await tab.goto(url);
 await expect(tab.locator('.recommendation-page')).toContainText('20.08.2026');
 await expect(tab.locator('.recommendation-page a[href*="t.me/"]')).toHaveCount(1);
 await tab.close();
 await detail.getByRole('link',{name:'10110',exact:true}).click();
 await page.locator('#versions .message-recommendations-link').click();
 await journal.getByRole('link',{name:/editable/}).click();
 await expect(detail).toBeVisible();
 await expect(page).toHaveURL(/#recommendation=46537&message=10110$/);
 await page.goBack();
 await expect(journal.locator('.message-recommendations')).toBeVisible();
 await expect(page).toHaveURL(/#recommendations=1&message=10110$/);
 await page.goForward();
 await expect(detail).toBeVisible();
 await detail.getByRole('link',{name:'← К рекомендациям сообщения 10110'}).click();
 await expect(journal.locator('.message-recommendations')).toBeVisible();
});

test('message recommendation lists have a shareable address and retain their status filter', async ({page,context}) => {
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async url=>{window.copiedUrl=url}}});
 });
 await page.goto('/site/#message=10110');
 await page.locator('#versions .message-recommendations-link').click();
 const journal=page.locator('#recommendation-journal');
 const list=journal.locator('.message-recommendations');
 const expected=catalog.recommendations.filter(r=>r.numbers.includes('10110'));
 await expect(list.locator('article')).toHaveCount(expected.length);
 await journal.locator('#recommendation-status-filter').selectOption('production');
 await expect(list.locator('article')).toHaveCount(expected.filter(r=>r.status==='production').length);
 await journal.getByRole('button',{name:'Копировать ссылку на список'}).click();
 const copied=await page.evaluate(()=>window.copiedUrl);
 expect(copied).toBe(new URL('/site/#recommendations=1&message=10110&status=production',page.url()).href);
 const tab=await context.newPage();
 await tab.goto(copied);
 await expect(tab.locator('.message-recommendations article')).toHaveCount(expected.filter(r=>r.status==='production').length);
 await tab.close();
 await list.getByRole('link',{name:/editable/}).click();
 await expect(page).toHaveURL(/#recommendation=46537&message=10110&status=production$/);
 await page.goBack();
 await expect(journal.locator('#recommendation-status-filter')).toHaveValue('production');
 await expect(list.locator('article')).toHaveCount(expected.filter(r=>r.status==='production').length);
 await page.reload();
 await expect(list).toBeVisible();
 await expect(journal.locator('#recommendation-status-filter')).toHaveValue('production');
});

test('manual copy fallback and unavailable recommendation', async ({page}) => {
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}));
 await page.goto('/site/#recommendation=46537');
 await page.getByRole('button',{name:'Копировать ссылку'}).click();
 await expect(page.getByRole('textbox',{name:'Ссылка на рекомендацию'})).toHaveValue(page.url());
 await page.goto('/site/#recommendation=missing');
 await expect(page.getByRole('heading',{name:'Рекомендация не найдена'})).toBeVisible();
 await page.getByRole('link',{name:'Все рекомендации'}).click();
 await expect(page.locator('#recommendation-journal tbody tr')).toHaveCount(catalog.recommendations.length);
});
