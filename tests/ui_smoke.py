"""Optional browser smoke tests. Run: python tests/ui_smoke.py (requires Playwright and Chromium).

Loads assets inline to work in environments without a local HTTP server.
Does not upload any user data or visit external sites.
"""
from pathlib import Path
import copy
import json
import os

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def assembled(mock_feed=None):
    doc = (ROOT / 'index.html').read_text(encoding='utf-8')
    for asset in ['styles.css','workrooms.css']:
        doc = doc.replace(f'<link rel="stylesheet" href="{asset}" />',
                          '<style>' + (ROOT / asset).read_text() + '</style>')
    for asset in ['data/opportunities.js','advisor.js','google.js','workrooms.js']:
        doc = doc.replace(f'<script src="{asset}"></script>',
                          '<script>' + (ROOT / asset).read_text() + '</script>')
    code = (ROOT / 'app.js').read_text()
    if mock_feed:
        history = [{'id':'epfl-e3', 'field':'deadline', 'old':'2026-11-01',
                    'new':'2026-11-02', 'at':'2026-10-21T00:00:00Z'}]
        response = {'feed':mock_feed,'history':history}
        code = '''window.fetch = async (u) => new Response(JSON.stringify(String(u).includes('changes.json') ? __HISTORY__ : __FEED__), {status:200,headers:{'Content-Type':'application/json'}});
'''.replace('__HISTORY__',json.dumps(history)).replace('__FEED__',json.dumps(mock_feed)) + code
    return doc.replace('<script src="app.js"></script>', '<script>' + code + '</script>')


def run():
    errors = []
    with sync_playwright() as p:
        configured = os.environ.get('CHROME_PATH')
        candidates = [configured, '/usr/bin/chromium',
                      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
        executable = next((path for path in candidates if path and Path(path).is_file()), None)
        browser = p.chromium.launch(headless=True, executable_path=executable, args=['--no-sandbox'])
        page = browser.new_page(viewport={'width': 1440, 'height': 950})
        page.on('pageerror', lambda e: errors.append(str(e)))
        def load(tab, html):
            def serve(route):
                if route.request.resource_type == 'document':
                    route.fulfill(status=200, content_type='text/html', body=html)
                else:
                    route.fulfill(status=404, body='')
            tab.route('https://researchtrack.test/**', serve)
            tab.goto('https://researchtrack.test/')

        def home(tab):
            tab.get_by_role('button', name='ResearchTrack home').click()

        load(page, assembled())
        assert page.locator('.sector').count() == 4
        assert page.locator('.sector .medal svg').count() == 4
        assert all(not text.strip() for text in page.locator('.sector .medal').all_text_contents())
        page.locator('.sector[data-view="tasks"] .sector-label').hover()
        page.wait_for_function("getComputedStyle(document.querySelector('#preview-tasks')).opacity === '1'")
        assert page.locator('#preview-tasks strong').inner_text()
        page.locator('#quick-add').focus()
        page.keyboard.press('Tab')
        page.wait_for_function("getComputedStyle(document.querySelector('#preview-calendar')).opacity === '1'")
        for key, section in enumerate(['calendar', 'tasks', 'applications', 'rooms'], start=1):
            page.keyboard.press(str(key))
            assert page.locator('body').get_attribute('data-screen') == section
            assert page.locator('#corner svg').count() == 1
            assert not page.locator('#corner').text_content().strip()
            home(page)
        page.locator('.south').click()
        page.locator('[name="prompt"]').press('2')
        assert page.locator('body').get_attribute('data-screen') == 'overview'
        page.locator('#new-chat').click()
        assert page.locator('#chat-list button').count() == 2
        page.get_by_role('button', name='Close AI Agent').click()
        page.locator('.north').click()
        page.get_by_label('Display name').fill('Example')
        page.get_by_role('button', name='Save profile').click()
        page.get_by_role('button', name='Back to home').click()
        page.locator('.progress-core').click()
        assert page.get_by_role('heading', name='Your research, organized.').count() == 1
        home(page)
        page.locator('.satellites [data-go="opportunities"]').click()
        assert page.locator('.op-card').count() == 22
        page.locator('#discipline-filter').select_option('Physics')
        assert 1 < page.locator('.op-card').count() < 22
        page.locator('#discipline-filter').select_option('all')
        page.locator('#type-filter').select_option('Fellowship')
        assert page.locator('.op-card').count() == 1
        page.locator('#type-filter').select_option('all')
        page.locator('[data-action="new-opportunity"]').click()
        page.locator('#field-name').fill('My verified lead')
        page.locator('#field-institution').fill('Example Institute')
        page.locator('#field-country').fill('Canada')
        page.locator('#field-researchAreas').fill('Physics, Mathematics')
        page.locator('#field-sourceUrl').fill('https://example.edu/research')
        page.locator('#field-applicationUrl').fill('https://example.edu/apply')
        page.locator('#field-labsUrl').fill('https://example.edu/labs')
        page.locator('#field-eligibility').fill('Confirm degree requirements')
        page.locator('#drawer-form [type=submit]').click()
        assert page.locator('.op-card.personal').count() == 1
        assert 'Explore labs' in page.locator('.op-card.personal').inner_text()
        home(page)
        page.locator('.satellites [data-go="advisor"]').click()
        assert page.get_by_role('heading', name='Compare your profile with the catalog.').count() == 1
        page.locator('#advisor-cv-text').fill('Computer Engineering undergraduate. Research in machine learning, statistics and Python. I know linear algebra and algorithms, with theoretical interests in ML.')
        page.locator('#advisor-interests').fill('Machine learning, statistics')
        page.locator('[data-action="advisor-analyze"]').click()
        assert page.locator('.advisor-match').count() == 22
        assert 'Eligibility — check separately from fit' in page.locator('.advisor-grid').inner_text()
        assert 'Aalto' in page.locator('.advisor-grid').inner_text()
        page.locator('[data-action="advisor-add-plan"]').click()
        home(page)
        page.locator('[data-view="tasks"] .medal').click()
        assert 'Verify eligibility' in page.locator('body').inner_text()
        home(page)
        page.locator('.satellites [data-go="advisor"]').click()
        page.locator('[data-action="advisor-email"]').first.click()
        assert page.locator('#advisor-draft-text').count() == 1
        assert 'Dear ' in page.locator('#advisor-draft-text').input_value()
        home(page)
        page.locator('.satellites [data-go="updates"]').click()
        assert page.locator('.source-tile').count() == 22
        home(page)
        page.locator('[data-view="applications"] .medal').click()
        page.locator('#section-links [data-go="contacts"]').click()
        page.locator('[data-action="new-contact"]').click()
        page.locator('#field-name').fill('Dr. Example')
        page.locator('#field-rank').fill('1')
        page.locator('#field-email').fill('example@example.edu')
        page.locator('#field-outreachStatus').select_option('Contacted')
        page.locator('#drawer-form [type=submit]').click()
        assert page.get_by_text('Dr. Example').count() >= 1
        home(page)
        page.locator('[data-view="applications"] .medal').click()
        page.locator('[data-action="edit-application"]').first.click()
        page.locator('#field-lab').fill('Theory Lab')
        page.locator('#drawer-form [type=submit]').click()
        assert 'Theory Lab' in page.locator('table').inner_text()
        home(page)
        page.locator('[data-view="calendar"] .medal').click()
        assert page.locator('.cal-day').count() >= 28
        page.set_viewport_size({'width':390,'height':844})
        assert page.evaluate('document.body.scrollWidth') <= 390
        page.locator('#corner').click()
        assert page.locator('.north').is_visible()
        assert page.evaluate('document.body.scrollWidth') <= 390
        assert not errors, errors
        page2 = browser.new_page(viewport={'width': 1200,'height': 800})
        page2.on('pageerror', lambda e: errors.append(str(e)))
        changed = json.loads((ROOT / 'data/opportunities.json').read_text())
        changed['feedUpdatedAt'] = '2026-10-21T00:00:00Z'
        changed['programs'][0]['deadline'] = '2026-11-02'
        load(page2, assembled(changed))
        page2.wait_for_function("document.querySelector('#update-count').textContent === '1'", timeout=5000)
        home(page2)
        page2.locator('.satellites [data-go="updates"]').click()
        assert 'Nov 2' not in page2.locator('.update-item').first.inner_text() or page2.locator('.update-item').count()>=2
        assert '2026-11-02' in page2.locator('.update-item').first.inner_text()
        page2.locator('[data-action="mark-update"]').click()
        assert page2.locator('#update-count').inner_text()=='0'
        assert not errors, errors
        browser.close()
        print('PASS: overview, updates, contacts, application editing, calendar, responsive layout; feed alerts, marking alerts read, zero uncaught JS errors')


if __name__ == '__main__':
    run()
