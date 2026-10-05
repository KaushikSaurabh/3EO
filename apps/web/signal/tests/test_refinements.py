from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
BASE=sys.argv[1] if len(sys.argv)>1 else ROOT.joinpath('index.html').as_uri()
with sync_playwright() as p:
 b=p.chromium.launch();page=b.new_page(viewport={'width':1440,'height':1000});errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)));page.goto(BASE)
 expect(page.locator('footer')).to_have_count(0)
 expect(page.get_by_role('link',name='AEO · Answer readiness',exact=True)).to_be_visible()
 expect(page.get_by_role('link',name='GEO · AI visibility',exact=True)).to_be_visible()
 assert page.locator('.overview-reports').bounding_box()['y']<page.locator('.health-stage').bounding_box()['y']
 page.get_by_role('button',name='Date range',exact=True).click()
 page.get_by_label('Start date',exact=True).fill('2026-09-17')
 page.get_by_label('End date',exact=True).fill('2026-09-23')
 page.get_by_label('Compare with').select_option('custom')
 page.get_by_label('Comparison start').fill('2026-09-10')
 page.get_by_label('Comparison end').fill('2026-09-15')
 page.get_by_role('button',name='Apply dates',exact=True).click()
 expect(page.locator('#date-error')).to_contain_text('same number of days')
 page.get_by_label('Comparison end').fill('2026-09-16')
 page.get_by_role('button',name='Apply dates',exact=True).click()
 expect(page.locator('#search-chart svg')).to_contain_text('17 Sep')
 expect(page.locator('#search-chart svg')).to_contain_text('23 Sep')
 expect(page.locator('#search-chart path.series-line')).to_have_count(2)
 with page.expect_download() as download: page.get_by_role('button',name='Export',exact=True).click()
 csv=Path(download.value.path()).read_text();assert len(csv.splitlines())==8 and '2026-09-17' in csv and '2026-09-24' not in csv
 assert '2026-09-17,73,1380,36300,28' in csv
 page.get_by_role('button',name='Date range',exact=True).click()
 page.get_by_label('Compare with').select_option('none');page.get_by_role('button',name='Apply dates',exact=True).click()
 expect(page.locator('#search-chart path.series-line')).to_have_count(1)
 page.get_by_role('link',name='Settings',exact=True).click()
 page.get_by_role('link',name='Personal preferences',exact=True).click()
 page.get_by_label('Weekly digest').uncheck()
 page.get_by_role('button',name='Save preferences',exact=True).click();page.reload()
 expect(page.get_by_label('Weekly digest')).not_to_be_checked()
 for width in [1440,390]:
  page.set_viewport_size({'width':width,'height':900})
  for route in ['overview','settings','opportunities']:
   page.goto(BASE+'#'+route)
   expect(page.locator('h1')).to_be_visible()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),route
 assert not errors,errors;b.close()
print('PASS: report-first overview; pillar titles; custom dates/comparison/chart/export; footer removal; saved settings; responsive views')
