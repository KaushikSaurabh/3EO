"""Browser-level acceptance checks for the fresh 3EO direction. No backend access."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1100}, device_scale_factor=1)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(ROOT.joinpath("index.html").as_uri())
        page.wait_for_load_state("networkidle")
        expect(page.get_by_role("heading", name="Visibility overview")).to_be_visible()
        expect(page.locator("#score-chart path.series-line")).to_have_count(1)
        chart = page.locator("#score-chart svg")
        chart.focus()
        page.keyboard.press("ArrowLeft")
        expect(page.locator("#score-chart .chart-tooltip")).to_be_visible()
        page.get_by_role("button", name="Investigate issue").click()
        expect(page.get_by_role("heading", name="12 scholarship guides are excluded from search")).to_be_visible()
        page.get_by_role("button", name="Inspect evidence").click()
        expect(page.get_by_text('noindex, follow', exact=False).first).to_be_visible()
        page.get_by_role("button", name="Review fix").click()
        expect(page.get_by_role("heading", name="Remove the indexing barrier")).to_be_visible()
        page.get_by_label("I reviewed the 12 affected URLs").check()
        page.get_by_role("button", name="Approve fix plan").click()
        expect(page.get_by_role("heading", name="Approved. Now verify the impact.")).to_be_visible()
        expect(page.get_by_text("Awaiting implementation", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="Preview successful recheck")).to_be_disabled()
        page.get_by_role("button", name="Mark implemented in demo").click()
        page.get_by_role("button", name="Preview successful recheck").click()
        expect(page.get_by_text("82", exact=True).first).to_be_visible()
        out = ROOT / 'verification'
        out.mkdir(exist_ok=True)
        page.evaluate('window.scrollTo(0, 0)')
        page.mouse.move(1400, 10)
        page.screenshot(path=str(out / 'impact-approved-desktop.png'), full_page=True)
        page.get_by_role("button", name="Return to overview").click()
        expect(page.get_by_role("heading", name="Visibility overview")).to_be_visible()
        assert not errors, errors
        browser.close()
    print("PASS: chart keyboard interaction and finding -> evidence -> fix -> impact journey")

if __name__ == "__main__":
    main()
