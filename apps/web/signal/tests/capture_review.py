"""Capture representative screens for a human visual review, with no live data."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    page=browser.new_page(viewport={'width':1440,'height':1000},device_scale_factor=1)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    for name,route in [('overview','overview'),('modules','modules'),('rank-module','module/rank-tracking'),('monitor-module','module/gsc-technical-health'),('draft-module','module/schema-generation'),('report-module','module/monthly-report'),('analytics-module','module/search-analytics'),('competitive-module','module/ai-citation-tracking'),('schema-editor','content/schema'),('blog-editor','content/blog'),('schema-finding','opportunity/schema'),('finding','finding')]:
        page.goto(ROOT.joinpath('index.html').as_uri()+'#'+route)
        page.wait_for_load_state('networkidle')
        page.screenshot(path=str(ROOT/'verification'/f'{name}-desktop.png'),full_page=True)
    page.set_viewport_size({'width':390,'height':844})
    for name,route in [('overview','overview'),('modules','modules'),('module','module/rank-tracking'),('content','content/schema')]:
        page.goto(ROOT.joinpath('index.html').as_uri()+'#'+route)
        page.wait_for_load_state('networkidle')
        page.screenshot(path=str(ROOT/'verification'/f'{name}-mobile.png'),full_page=True)
    assert not errors,errors
    browser.close()
print('Captured sixteen current screens for visual review; no JavaScript errors.')
