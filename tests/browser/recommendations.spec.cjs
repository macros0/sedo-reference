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
 const recommendations = card.locator('.message-recommendations');
 const show = recommendations.getByRole('button', {name:/^Показать рекомендации/});
 await expect(show).toBeVisible();
 await expect(show).toHaveAttribute('aria-expanded', 'false');
 await expect(sourceLink(recommendations)).toBeHidden();
 await show.click();
 await expect(sourceLink(recommendations)).toBeVisible();
 await expect(recommendations).toContainText('предположением');
 await recommendations.getByRole('button', {name:/^Скрыть рекомендации/}).click();
 await expect(show).toHaveAttribute('aria-expanded', 'false');
 await card.getByRole('link', {name:'Открыть дерево'}).first().click();
 const viewer = page.locator('#viewer');
 await viewer.getByRole('button', {name:/^Показать рекомендации/}).click();
 await expect(sourceLink(viewer)).toBeVisible();
 const other = catalog.revisions.find(r => !catalog.recommendations.some(item => item.numbers.includes(r.number)));
 await page.goto('/site/#message='+other.number);
 await expect(page.locator('#versions .message-recommendations')).toHaveCount(0);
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
 const recommendations = page.locator('#versions .message-recommendations');
 await recommendations.getByRole('button',{name:/^Показать рекомендации/}).click();
 const item = recommendations.locator('article').filter({has:page.locator(`a[href="${editableSource}"]`)});
 await expect(item.locator(`a[href="${editableTable}"]`)).toBeVisible();
 await expect(item.locator('.recommendation-status')).toHaveText('Продуктив');
 await expect(item).toContainText('20.08.2026');
});
