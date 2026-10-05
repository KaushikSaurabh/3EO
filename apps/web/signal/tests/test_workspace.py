"""Revision acceptance: a navigable workspace, persistent work, and usable laptop navigation."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
BASE = sys.argv[1] if len(sys.argv) > 1 else ROOT.joinpath('index.html').as_uri()

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(BASE)
        expect(page.get_by_role('link', name='All modules', exact=True)).to_be_visible()
        page.get_by_role('link', name='All modules', exact=True).click()
        page.get_by_role('searchbox', name='Search modules').fill('rank')
        page.get_by_role('link', name='Rank tracking', exact=True).click()
        expect(page.get_by_role('heading', name='Rank tracking', exact=True)).to_be_visible()
        expect(page.get_by_role('table')).to_contain_text('national scholarship portal')
        page.get_by_role('link', name='Investigate indexing loss').first.click()
        expect(page.get_by_role('heading', name='12 scholarship guides are excluded from search')).to_be_visible()
        page.get_by_role('button', name='Inspect evidence', exact=True).click()
        page.get_by_role('link', name='Overview', exact=True).first.click()
        page.get_by_role('link', name='Continue investigation', exact=True).click()
        expect(page.get_by_role('heading', name='Follow the evidence')).to_be_visible()
        page.get_by_role('link', name='Back to Rank tracking', exact=True).click()
        expect(page.get_by_role('heading', name='Rank tracking', exact=True)).to_be_visible()
        page.get_by_role('button', name='Find anything').click()
        page.get_by_role('searchbox', name='Find pages, modules, or findings').fill('schema')
        page.get_by_role('link', name='Schema generation', exact=True).click()
        expect(page.get_by_role('heading', name='Schema generation', exact=True)).to_be_visible()
        page.get_by_role('link', name='Review author schema', exact=True).first.click()
        expect(page.get_by_role('heading', name='Article author schema', exact=True)).to_be_visible()
        expect(page.locator('#draft-content')).to_contain_text('"@type": "Article"')
        page.get_by_role('button', name='Approve draft', exact=True).click()
        expect(page.get_by_role('button', name='Download approved draft')).to_be_visible()
        for height in [900, 768, 600]:
            page.set_viewport_size({"width":1280,"height":height})
            assert page.locator('#navigation').evaluate('(e) => getComputedStyle(e).scrollbarWidth === "none"')
            expect(page.get_by_role('link', name='Activity', exact=True)).to_be_visible()
            bounds = page.get_by_role('link', name='Activity', exact=True).bounding_box()
            assert bounds['y'] + bounds['height'] < height, 'Activity must fit without scrolling'
        page.goto(BASE + '#module/blog-post-drafts')
        page.get_by_role('link', name='Revise blog draft', exact=True).first.click()
        expect(page.locator('.editor-surface h2')).to_have_text('College application checklist')
        expect(page.get_by_role('button', name='Approve draft', exact=True)).to_be_disabled()
        page.get_by_role('button', name='Edit draft', exact=True).click()
        page.get_by_role('textbox', name='Draft text').fill('Check the admission notice for the specific institution and programme. Prepare the documents it requires and submit by its published deadline.')
        page.get_by_role('button', name='Save draft', exact=True).click()
        page.get_by_role('checkbox', name='I verified source claims and removed repeated phrases').check()
        expect(page.get_by_role('checkbox', name='I verified source claims and removed repeated phrases')).to_be_checked()
        page.get_by_role('button', name='Approve draft', exact=True).click()
        expect(page.get_by_role('button', name='Download approved draft')).to_be_visible()
        modules = page.evaluate('window.signalModules')
        assert len(modules) == len({m['id'] for m in modules}) == 28
        for m in modules:
            assert len(m['trend']) == 7 and m['trend'][-1] == m['metric']['value'], m['id']
        routes = ['modules'] + ['module/' + m['id'] for m in modules] + ['opportunity/' + id for id in ['schema','answers','alt','links','speed','discovery','canonical','sitemap']] + ['content/' + id for id in ['answer','schema','alt','blog']]
        for width in [1440, 390]:
            page.set_viewport_size({'width': width, 'height': 900})
            for route in routes:
                page.goto(BASE + '#' + route)
                expect(page.locator('h1')).to_be_visible()
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), route + ' overflow'
                if route.startswith('module/'):
                    module = next(m for m in modules if m['id'] == route.split('/')[1])
                    expect(page.get_by_role('heading', name=module['title'], exact=True, level=1)).to_be_visible()
                    expect(page.locator('#module-trend path.series-line')).to_have_count(1)
                    page.locator('#module-trend svg').focus()
                    page.keyboard.press('End')
                    expect(page.locator('#module-trend .chart-tooltip')).to_be_visible()
        page.goto(BASE + '#automation')
        for i in range(28):
            page.get_by_role('button', name='View run', exact=True).nth(i).click()
            expect(page.get_by_role('dialog').locator('tbody tr')).to_have_count(3)
            page.get_by_role('link', name='Open module workspace').click()
            expect(page.locator('#module-trend svg')).to_be_visible()
            page.goto(BASE + '#automation')
        assert not errors, errors
        browser.close()
    print('PASS: 28 module workspaces and run records; 8 finding pages; 4 matching draft editors; resume and contextual return; editorial gate; chart tooltips; desktop/mobile overflow; sidebar fits 600/768/900px; no JS errors')

if __name__ == '__main__':
    main()
