from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect
BASE=sys.argv[1] if len(sys.argv)>1 else Path(__file__).resolve().parents[1].joinpath('index.html').as_uri()
with sync_playwright() as p:
 b=p.chromium.launch();page=b.new_page(viewport={'width':1440,'height':900});errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)));page.goto(BASE)
 expect(page.get_by_role('link',name='Technical SEO',exact=True)).to_be_visible()
 page.get_by_role('link',name='Technical SEO',exact=True).click()
 expect(page.locator('h1')).to_have_text('Technical SEO')
 expect(page.locator('#group-trend svg')).to_be_visible()
 page.get_by_role('button',name='Expand all',exact=True).click()
 expect(page.locator('#navigation').get_by_role('link',name='Image accessibility',exact=True)).to_be_visible()
 page.locator('#navigation').get_by_role('link',name='Structured data',exact=True).click()
 expect(page.locator('h1')).to_have_text('Schema validation')
 page.get_by_role('link',name='Generated schema',exact=True).click()
 expect(page.locator('h1')).to_have_text('Schema generation')
 expect(page.locator('#navigation a[aria-current="page"]')).to_have_text('Structured data')
 page.reload();expect(page.locator('#navigation').get_by_role('link',name='Image accessibility',exact=True)).to_be_visible()
 mapping=page.evaluate('[...window.signalOverviewModules,...window.signalNavigationGroups.flatMap(g=>g.items.flatMap(i=>i.modules))]')
 modules=page.evaluate('window.signalModules.map(m=>m.id)')
 assert len(mapping)==len(set(mapping))==28 and set(mapping)==set(modules)
 for g in page.evaluate('window.signalNavigationGroups'):
  page.goto(BASE+'#group/'+g['id']);expect(page.locator('h1')).to_have_text(g['title'])
  expect(page.locator('#group-trend svg')).to_be_visible()
 page.goto(BASE+'#work');expect(page.locator('h1')).to_have_text('Work queue')
 expect(page.get_by_role('link',name='Article author schema',exact=True)).to_be_visible()
 page.set_viewport_size({'width':390,'height':844})
 page.get_by_role('button',name='Open navigation',exact=True).click()
 page.locator('#navigation').get_by_role('link',name='SEO · Backlinks',exact=True).click()
 expect(page.locator('h1')).to_have_text('SEO · Backlinks')
 expect(page.get_by_role('button',name='Open navigation',exact=True)).to_be_visible()
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 assert not errors,errors
 b.close()
print('PASS: 28 modules mapped exactly once; eight group hubs; audit/generation context; remembered expansion; work queue; mobile navigation')
