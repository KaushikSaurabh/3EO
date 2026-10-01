"""Browser acceptance checks for the directly openable design gallery."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]

def check():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 1000}, device_scale_factor=1)
        page.set_default_timeout(8000)
        errors = []
        requests = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda request: requests.append(request.url))
        page.goto((ROOT / "index.html").as_uri())
        assert page.title() == "3EO — Design directions"
        for direction in ["briefing", "atlas", "workbench"]:
            link = page.locator(f'a[href="{direction}.html"]')
            assert link.count() > 0, f"Missing gallery link: {direction}"
        page.goto((ROOT / "briefing.html").as_uri())
        expect(page.get_by_role("heading", name="Your visibility, in perspective.")).to_be_visible()
        page.get_by_role("link", name="Skip to content").focus()
        page.keyboard.press("Enter")
        expect(page.get_by_role("heading", name="Your visibility, in perspective.")).to_be_visible()
        assert page.evaluate("document.activeElement.id") == "main"
        assert "74" in page.get_by_role("region", name="Composite health").inner_text()
        page.get_by_role("link", name=re.compile(r"^Findings")).click()
        page.get_by_role("button", name="Resolved", exact=True).click()
        expect(page.get_by_text("Sitemap reference restored", exact=True)).to_be_visible()
        assert not page.get_by_text("12 important pages excluded", exact=True).is_visible()
        page.get_by_role("button", name="Recurring", exact=True).click()
        expect(page.get_by_text("12 important pages excluded", exact=True)).to_be_visible()
        page.get_by_role("searchbox", name="Search findings").fill("GPTBot")
        expect(page.get_by_text("GPTBot blocked from /guides", exact=True)).to_be_visible()
        assert not page.get_by_text("12 important pages excluded", exact=True).is_visible()
        page.get_by_role("searchbox", name="Search findings").fill("<img src=x onerror=alert(1)>")
        expect(page.get_by_text("No findings match this search.")).to_be_visible()

        page.goto((ROOT / "atlas.html").as_uri())
        page.get_by_role("button", name="Compare merit scholarships", exact=True).click()
        expect(page.get_by_role("heading", name="A comparison worth citing")).to_be_visible()
        page.get_by_role("link", name="Demand", exact=True).click()
        expect(page.get_by_text("12,480", exact=True)).to_be_visible()
        page.get_by_role("combobox", name="Reporting period").select_option("7")
        expect(page.get_by_text("3,840", exact=True)).to_be_visible()
        expect(page.get_by_text("2,650", exact=True)).to_be_visible()
        page.get_by_role("button", name="Keywords & competitors", exact=True).click()
        expect(page.get_by_role("heading", name="Your competitive search set")).to_be_visible()
        page.get_by_role("button", name="Backlinks", exact=True).click()
        expect(page.get_by_role("heading", name="Backlink audit & link list")).to_be_visible()

        page.goto((ROOT / "workbench.html").as_uri())
        page.get_by_role("button", name="Evidence & history", exact=True).click()
        expect(page.get_by_role("heading", name="From observation to draft")).to_be_visible()
        page.get_by_role("button", name="Preview", exact=True).click()
        page.get_by_role("button", name="Approve draft", exact=True).click()
        assert page.get_by_role("status").inner_text().startswith("Demo: draft approved")
        expect(page.get_by_role("button", name="Approved", exact=True)).to_be_disabled()
        expect(page.get_by_text("2 ready", exact=True)).to_be_visible()
        page.get_by_role("button", name=re.compile(r"Alt text for campus images")).click()
        expect(page.get_by_role("button", name="Approval blocked", exact=True)).to_be_disabled()
        page.reload()
        expect(page.get_by_role("button", name="Approve draft", exact=True)).to_be_enabled()

        # Every advertised destination renders and every local hyperlink resolves.
        routes = ["home", "findings", "performance", "library", "automation", "access", "answers", "battlecard", "report", "audit", "review", "review-schema", "review-blog", "review-alt", "review-links"]
        shots = ROOT / "previews"
        shots.mkdir(exist_ok=True)
        checked = 0
        for width in [1440, 390]:
            page.set_viewport_size({"width": width, "height": 1000 if width == 1440 else 844})
            page.goto((ROOT / "index.html").as_uri())
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "Gallery overflows"
            for direction in ["briefing", "atlas", "workbench"]:
                for route in routes:
                    page.goto((ROOT / f"{direction}.html").as_uri() + "#" + route)
                    assert page.locator("h1").count() == 1, (direction, route, "heading")
                    assert not page.get_by_role("heading", name="This view is not in the study.").count()
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (direction, route, width, "overflow")
                    for href in page.locator("a[href]").evaluate_all("nodes => nodes.map(n => n.getAttribute('href'))"):
                        if href.startswith("#"):
                            assert href[1:] in routes + ["main"], (direction, route, href)
                        else:
                            assert (ROOT / href).exists(), href
                    checked += 1
                    if route == "home":
                        suffix = "" if width == 1440 else "-mobile"
                        page.screenshot(path=str(shots / f"{direction}{suffix}.png"), full_page=False)
                    if width == 1440 and route in ["answers", "review", "findings"] and direction == "briefing":
                        page.screenshot(path=str(shots / f"{route}.png"), full_page=True)
        page.set_viewport_size({"width": 1440, "height": 1000})
        page.goto((ROOT / "index.html").as_uri())
        assert page.locator("img").evaluate_all("images => images.every(img => img.complete && img.naturalWidth > 0)")
        page.screenshot(path=str(shots / "gallery.png"), full_page=True)
        browser.close()
        assert not errors, errors
        assert not [url for url in requests if url.startswith(("http:", "https:"))], "Unexpected network request"
        print(f"PASS: {checked} route/viewport checks; finding lifecycle/search; citation selection; period/lenses; approval/quality gate; no JS errors, external requests or page overflow; screenshots generated")

if __name__ == "__main__":
    check()
