"""Revision acceptance: a navigable workspace, persistent work, and usable laptop navigation."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.goto(ROOT.joinpath('index.html').as_uri())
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
        browser.close()
    print('PASS: module discovery -> relevant workspace -> investigation -> resume -> contextual return; matching draft review; sidebar at laptop heights')

if __name__ == '__main__':
    main()
