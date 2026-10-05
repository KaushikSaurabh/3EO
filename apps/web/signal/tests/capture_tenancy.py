"""Current settings and setup screens, using the live local preview by default."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
BASE=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:4310/'
with sync_playwright() as p:
 b=p.chromium.launch();page=b.new_page(viewport={'width':1440,'height':1000});errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 def shot(name):page.screenshot(path=str(ROOT/'verification'/f'{name}.png'),full_page=True)
 for tab in ['brand','organization','people','personal']:
  page.goto(BASE+'#settings/'+tab);expect(page.locator('h1')).to_be_visible()
  shot('settings-'+tab+'-desktop')
  page.set_viewport_size({'width':390,'height':844});shot('settings-'+tab+'-mobile')
  page.set_viewport_size({'width':1440,'height':1000})
 page.get_by_role('button',name='Switch organization or brand').click();shot('brand-switcher-desktop')
 page.get_by_role('button',name='Close',exact=True).click()
 page.goto(BASE+'#onboarding/organization');shot('onboarding-organization-desktop')
 page.goto(BASE+'#onboarding');shot('onboarding-brand-desktop')
 page.set_viewport_size({'width':390,'height':844});shot('onboarding-brand-mobile')
 page.set_viewport_size({'width':1440,'height':1000})
 page.get_by_label('Brand name',exact=True).fill('Campus Brief');page.get_by_label('Website URL').fill('https://campus.example')
 page.get_by_role('button',name='Continue',exact=True).click();shot('onboarding-sources-desktop')
 page.get_by_label('Search Console property').fill('sc-domain:campus.example')
 page.get_by_role('button',name='Simulate access failure').click();shot('onboarding-source-failure-desktop')
 page.get_by_role('button',name='Test sample access').click()
 page.get_by_role('button',name='Continue',exact=True).click();shot('onboarding-rules-desktop')
 page.get_by_role('button',name='Continue',exact=True).click();shot('onboarding-review-desktop')
 page.get_by_role('button',name='Create brand',exact=True).click()
 expect(page.get_by_role('heading',name='Establish your baseline',exact=True)).to_be_visible();shot('onboarding-baseline-desktop')
 page.get_by_role('button',name='Run sample checks',exact=True).click();shot('onboarding-checked-desktop')
 page.get_by_role('link',name='Open brand overview',exact=True).click();shot('new-brand-overview-desktop')
 page.set_viewport_size({'width':390,'height':844});shot('new-brand-overview-mobile')
 assert not errors,errors;b.close()
print('Captured 20 scope/settings/onboarding screenshots through the live preview; no JavaScript errors.')
