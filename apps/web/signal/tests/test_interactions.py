"""Exercise charts, filters, local review, downloads, routes and responsive rendering."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
BASE = sys.argv[1] if len(sys.argv) > 1 else os.environ.get('SIGNAL_TEST_URL', ROOT.joinpath('index.html').as_uri())

def main():
    out = ROOT / 'verification'
    out.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1100}, device_scale_factor=1)
        errors, remote = [], []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.on('request', lambda req: remote.append(req.url) if req.url.startswith('https://') else None)
        page.goto(BASE + '#impact')
        page.wait_for_load_state('networkidle')
        page.locator('#impact-chart svg').focus()
        page.keyboard.press('Home')
        expect(page.locator('#impact-chart .chart-tooltip')).to_contain_text('n/a')

        page.goto(BASE + '#overview')
        page.locator('#score-chart svg').hover(position={'x': 230, 'y': 75})
        expect(page.locator('#score-chart .chart-tooltip')).to_be_visible()
        page.mouse.move(1, 1)
        original = page.locator('#search-chart path.series-line').first.get_attribute('d')
        page.get_by_role('button', name='Impressions', exact=True).click()
        assert page.locator('#search-chart path.series-line').first.get_attribute('d') != original
        page.get_by_role('button', name='Date range', exact=True).click()
        page.get_by_role('button', name='Last 7 days', exact=True).click()
        page.get_by_role('button', name='Apply dates', exact=True).click()
        expect(page.locator('#score-chart svg')).to_contain_text('24 Sep')
        page.get_by_label('Pillar detail').check()
        expect(page.locator('#score-chart path.series-line')).to_have_count(3)
        page.evaluate("sessionStorage.removeItem('3eo-signal-demo')")
        page.goto(BASE + '#overview')
        page.reload()
        expect(page.locator('#toast')).to_be_hidden(timeout=6000)
        page.mouse.move(1, 1)
        page.screenshot(path=str(out / 'overview-desktop.png'), full_page=True)
        with page.expect_download() as download:
            page.get_by_role('button', name='Export', exact=True).click()
        csv_path = download.value.path()
        assert 'composite_health,clicks,impressions' in Path(csv_path).read_text()
        assert len(Path(csv_path).read_text().splitlines()) == 29

        page.goto(BASE + '#visibility')
        expect(page.locator('#engines-chart path.series-line')).to_have_count(5)
        page.get_by_role('checkbox', name='ChatGPT 36%').uncheck()
        expect(page.locator('#engines-chart path.series-line')).to_have_count(4)
        for engine in ['Perplexity', 'Gemini', 'Copilot', 'Grok']:
            page.get_by_role('checkbox', name=engine).uncheck()
        expect(page.locator('#engines-chart path.series-line')).to_have_count(0)
        page.get_by_role('checkbox', name='ChatGPT 36%').check()
        expect(page.locator('#engines-chart path.series-line')).to_have_count(1)
        for engine in ['Perplexity', 'Gemini', 'Copilot', 'Grok']:
            page.get_by_role('checkbox', name=engine).check()
        expect(page.locator('#toast')).to_be_hidden(timeout=6000)
        page.screenshot(path=str(out / 'engines-desktop.png'), full_page=True)

        page.goto(BASE + '#opportunities')
        page.get_by_label('Finding status').select_option('Resolved')
        expect(page.locator('#findings-results tbody tr')).to_have_count(2)
        page.get_by_label('Search findings').fill('does-not-exist')
        expect(page.get_by_role('heading', name='No findings match these filters')).to_be_visible()
        page.get_by_role('button', name='Reset filters', exact=True).click()
        expect(page.locator('#findings-results tbody tr')).to_have_count(7)
        page.get_by_label('Pillar', exact=True).select_option('GEO')
        expect(page.locator('#findings-results tbody tr')).to_have_count(2)

        page.goto(BASE + '#content')
        page.get_by_role('button', name='Edit draft', exact=True).click()
        page.get_by_role('textbox', name='Draft text').fill('A reviewed scholarship answer for this local demo.')
        page.get_by_role('button', name='Save draft', exact=True).click()
        page.get_by_role('button', name='Approve draft', exact=True).click()
        expect(page.get_by_role('button', name='Download approved draft')).to_be_visible()
        page.reload()
        expect(page.get_by_role('button', name='Download approved draft')).to_be_visible()
        page.get_by_role('button', name='Edit draft', exact=True).click()
        page.get_by_role('textbox', name='Draft text').fill('<img src=x onerror=alert(1)> A plain-text draft.')
        page.get_by_role('button', name='Save draft', exact=True).click()
        expect(page.locator('#draft-content img')).to_have_count(0)
        expect(page.locator('#draft-content')).to_contain_text('<img src=x onerror=alert(1)>')
        page.evaluate("sessionStorage.removeItem('3eo-signal-demo')")
        page.goto(BASE + '#overview')
        page.reload()
        expect(page.locator('#toast')).to_be_hidden(timeout=6000)

        for route in ['finding', 'evidence', 'fix', 'impact', 'search', 'readiness', 'visibility', 'content', 'reports', 'automation']:
            page.goto(BASE + '#' + route)
            page.wait_for_timeout(160)
            expect(page.locator('h1')).to_be_visible()
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), route + ' desktop overflow'
            if route in ['finding', 'evidence', 'fix', 'impact']:
                page.screenshot(path=str(out / (route + '-desktop.png')), full_page=True)
        page.get_by_label('Automation tier').select_option('Tier C')
        expect(page.locator('tbody tr')).to_have_count(8)
        page.get_by_role('button', name='View run', exact=True).first.click()
        expect(page.get_by_role('dialog')).to_be_visible()
        page.keyboard.press('Escape')
        expect(page.get_by_role('dialog')).not_to_be_visible()

        page.set_viewport_size({'width':390,'height':844})
        for route in ['overview', 'finding', 'evidence', 'fix', 'impact', 'visibility', 'opportunities', 'search', 'readiness', 'content', 'reports', 'automation']:
            page.goto(BASE + '#' + route)
            page.wait_for_timeout(200)
            if not page.evaluate('document.documentElement.scrollWidth <= innerWidth'):
                page.screenshot(path=str(out / (route + '-overflow.png')), full_page=True)
                print(page.evaluate("Array.from(document.querySelectorAll('*')).filter(e => e.getBoundingClientRect().right > innerWidth).map(e => [e.tagName,e.className,e.getBoundingClientRect().width]).slice(0,20)"))
                raise AssertionError(route + ' mobile overflow')
            if route == 'overview':
                page.get_by_role('button', name='Open navigation', exact=True).click()
                expect(page.get_by_role('link', name='Reports', exact=True)).to_be_visible()
                page.get_by_role('button', name='Close navigation', exact=True).click()
                page.screenshot(path=str(out / 'overview-mobile.png'), full_page=True)
            if route == 'finding':
                page.screenshot(path=str(out / 'finding-mobile.png'), full_page=True)
        assert not errors, errors
        assert not remote, 'Unexpected remote request: ' + str(remote)
        if BASE.startswith('http'):
            assert page.request.get(BASE + '.env').status == 404
            assert page.request.get(BASE + 'tests/test_interactions.py').status == 404
            assert page.request.post(BASE).status == 405
            assert page.request.get(BASE + 'signal.css').headers['content-type'].startswith('text/css')
        browser.close()
    print('PASS: 12 routes; chart hover/keyboard/metrics/range/legends; filters; local draft review; export; desktop/mobile; no JS errors or external requests')

if __name__ == '__main__':
    main()
