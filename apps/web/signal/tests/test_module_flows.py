from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={'width':1440,'height':950})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(ROOT.joinpath('index.html').as_uri()+'#module/keyword-research')
    expect(page.get_by_role('button',name='Research settings',exact=True)).to_be_visible()
    modules=page.evaluate('window.signalModules')
    for m in modules:
        page.goto(ROOT.joinpath('index.html').as_uri()+'#module/'+m['id'])
        expect(page.get_by_role('heading',name=m['title'],level=1,exact=True)).to_be_visible()
        page.get_by_label('Filter observations').fill('unmatched-xyz')
        expect(page.get_by_text('No matching observations.',exact=True)).to_be_visible()
        page.get_by_label('Filter observations').fill('')
        page.get_by_role('button',name='Inspect observation',exact=True).first.click()
        expect(page.get_by_role('dialog')).to_contain_text(m['columns'][0])
        page.keyboard.press('Escape')
        page.get_by_role('button',name='Execution',exact=True).click()
        expect(page.locator('.execution-sheet')).to_contain_text(m['steps'][0]['name'])
        page.get_by_role('button',name='Results',exact=True).click()
        page.locator('.demo-states summary').click()
        page.get_by_label('Mockup state').select_option('Failed')
        expect(page.get_by_role('button',name='Retry sample',exact=True)).to_be_visible()
        page.get_by_role('button',name='Retry sample',exact=True).click()
        expect(page.locator('.run-message')).to_contain_text('Sample complete',timeout=5000)
        page.locator('.demo-states summary').click()
        page.get_by_label('Mockup state').select_option('First run')
        expect(page.get_by_role('button',name='Run sample',exact=True).last).to_be_visible()
        page.locator('.demo-states summary').click()
        page.get_by_label('Mockup state').select_option('Ready')
    page.goto(ROOT.joinpath('index.html').as_uri()+'#module/keyword-research')
    page.get_by_role('button',name='Research settings',exact=True).click()
    page.get_by_label('Research scope').fill('scholarship')
    page.get_by_role('button',name='Save research scope',exact=True).click()
    expect(page.locator('.scope-summary')).to_contain_text('scholarship')
    for width in [1440,390]:
        page.set_viewport_size({'width':width,'height':950})
        for m in modules:
            page.goto(ROOT.joinpath('index.html').as_uri()+'#module/'+m['id'])
            expect(page.get_by_role('heading',name=m['title'],level=1,exact=True)).to_be_visible()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),m['id']
    assert not errors,errors
    browser.close()
print('PASS: 28 module filters, observation inspectors, execution tabs, first-run/error/retry states; research scope; responsive layouts')
