"""Run with Python, Playwright Chromium and Node installed. No cloud account is used."""
import functools
import http.server
import subprocess
import tempfile
import threading
from contextlib import ExitStack
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
client = root / 'dist' if (root / 'dist/index.html').exists() else root
errors, api = [], []

class StaticEditor(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

def click(page, action):
    page.locator('[data-action="'+action+'"]:visible').first.click()

def rename(page, text):
    click(page, 'rename-project')
    page.locator('#project-form [name=title]').fill(text)
    page.locator('#project-form button[type=submit]').click()

def wait_title(page, text):
    page.wait_for_function('t => document.getElementById("project-title").textContent === t', arg=text, timeout=16000)

def capture(page):
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: api.append(r.url) if '/api/' in r.url else None)
    page.set_default_timeout(16000)
    return page

def call_guest(host, guest, initial=False, from_file=False):
    if not host.locator('#peer-panel').is_visible():
        click(host, 'share-project')
    click(host, 'peer-host')
    invite = host.locator('.invite-url').input_value()
    if from_file:
        click(guest,'share-project')
        click(guest,'peer-join')
        guest.locator('[name=offer]').fill(invite)
    else:
        guest.goto(invite)
    guest.locator('#peer-join-form button[type=submit]').click()
    answer = guest.locator('.invite-url').input_value()
    if initial:
        host.locator('[name=answer]').fill(invite)
        host.locator('#peer-answer-form button[type=submit]').click()
        host.wait_for_function('document.querySelector("#peer-answer-form .peer-error")?.textContent.length > 0')
    host.locator('[name=answer]').fill(answer)
    host.locator('#peer-answer-form button[type=submit]').click()
    guest.wait_for_function('!document.querySelector("dialog").open && document.querySelector(".share-button").classList.contains("shared")',timeout=34000)
    host.wait_for_function('document.querySelectorAll(".room-peers li").length>1')
    return invite

with ExitStack() as stack:
    directory = Path(stack.enter_context(tempfile.TemporaryDirectory()))
    offline = directory / 'Развилка.html'
    subprocess.run(['node', 'scripts/build.mjs', '--offline', str(offline)], cwd=root, check=True)
    httpd = stack.enter_context(http.server.ThreadingHTTPServer(
        ('127.0.0.1', 0), functools.partial(StaticEditor, directory=str(client))))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    stack.callback(httpd.shutdown)
    server, file_url = f'http://127.0.0.1:{httpd.server_port}/', offline.as_uri()
    pw = stack.enter_context(sync_playwright())
    browser = pw.chromium.launch(headless=True)
    host_ctx = browser.new_context(viewport={'width':1360,'height':920})
    guest_ctx = browser.new_context(viewport={'width':1100,'height':830})
    third_ctx = browser.new_context(viewport={'width':390,'height':790})
    host,guest,third = [capture(c.new_page()) for c in (host_ctx,guest_ctx,third_ctx)]
    host.goto(server)
    guest.goto(server)
    third.goto(file_url)
    call_guest(host,guest,True)
    print('Hosted invitation + answer established a real WebRTC channel',flush=True)
    click(host,'close')
    rename(host,'История ведущего')
    wait_title(guest,'История ведущего')
    rename(guest,'Правка соавтора')
    wait_title(host,'Правка соавтора')
    print('Two-way editing through the normal project form passed',flush=True)
    # A guest using the downloaded single-file edition can join by pasting
    # the invitation from the website, without making HTTP requests.
    call_guest(host,third,from_file=True)
    host.wait_for_function('document.querySelectorAll(".room-peers li").length===3')
    wait_title(third,'Правка соавтора')
    click(host,'close')
    third.evaluate("changeProject(p=>{p.nodes[0].description='много строк '.repeat(16000)});renderAll()")
    host.wait_for_function('project().nodes[0].description.length>100000')
    guest.wait_for_function('project().nodes[0].description.length>100000')
    print('Third author, local HTML, and multi-frame Unicode project transfer passed',flush=True)
    # Queue concurrent changes before the debounced writes go out.
    host.evaluate("changeProject(p=>p.genre='Городской роман');renderAll()")
    guest.evaluate("changeProject(p=>p.lore[0].title='Лин');renderAll()")
    for p in (host,guest,third):
        p.wait_for_function("project().genre==='Городской роман' && project().lore[0].title==='Лин'")
    host.evaluate("changeProject(p=>p.title='Север');renderAll()")
    guest.evaluate("changeProject(p=>p.title='Юг');renderAll()")
    host.evaluate("syncRoom(studio.active)")
    guest.wait_for_function("document.querySelector('.share-label').textContent==='Обсудить правки'")
    click(guest,'share-project')
    click(guest,'room-resolve')
    guest.locator('input[value=mine]').first.check()
    guest.locator('#room-conflicts button[type=submit]').click()
    for p in (host,guest,third):
        wait_title(p,'Юг')
    print('Concurrent independent and overlapping edits converged without data loss',flush=True)
    # Stop while the host is online, preserve and reconcile subsequent offline work.
    click(host,'share-project')
    click(host,'peer-stop')
    click(host,'confirm')
    guest.wait_for_function("document.querySelector('.share-label').textContent==='Сеанс завершён'")
    rename(guest,'После отключения')
    guest.goto(server)
    call_guest(host,guest)
    wait_title(host,'После отключения')
    assert guest.evaluate("studio.projects.filter(p=>p.id.startsWith('peer-')).length") == 1
    print('Stopping, retaining the local copy, and rejoining with offline edits passed',flush=True)
    # An acknowledged revision must survive closing the host before an open
    # editing form has had a chance to accept incoming changes.
    click(host,'close')
    click(host,'rename-project')
    guest.evaluate("changeProject(p=>p.lore[0].description='Сохранено у ведущего');renderAll()")
    host.wait_for_function("JSON.parse(localStorage.getItem(peerJournalKey(studio.active)))?.project.lore[0].description==='Сохранено у ведущего'")
    host.reload()
    host.wait_for_function("project().lore[0].description==='Сохранено у ведущего'")
    print('Host recovery while an editor form is open passed',flush=True)
    local_host,local_guest = [capture(browser.new_context().new_page()) for _ in range(2)]
    network = []
    for p in (local_host,local_guest):
        p.on('request',lambda r: network.append(r.url) if r.url.startswith(('https:','http:')) else None)
        p.goto(file_url)
    call_guest(local_host,local_guest,from_file=True)
    rename(local_guest,'Два локальных файла')
    wait_title(local_host,'Два локальных файла')
    assert not network, network
    print('Two downloaded files hosted and edited together with zero HTTP calls',flush=True)
    assert not api, api
    assert not errors, errors
    print('No application errors or cloud API requests during any direct session',flush=True)
    # Existing cloud projects keep their own API and history when the host
    # chooses to launch a separate local copy.
    cloud = capture(browser.new_context().new_page())
    cloud_state = {'revision':1,'owner':True,'peers':[]}
    def cloud_api(route):
        req = route.request
        path = req.url.split('/api/')[1].split('?')[0]
        if path == 'sharing':
            result = {'sharing':True,'canCreate':True}
        elif path == 'rooms' and req.method == 'POST':
            cloud_state['project'] = req.post_data_json['project']
            result = cloud_state
        elif path.endswith('/presence'):
            result = {'ok':True}
        else:
            result = {k:v for k,v in cloud_state.items() if k != 'project'}
        route.fulfill(json=result)
    cloud.route('**/api/**',cloud_api)
    cloud.goto(server)
    click(cloud,'share-project')
    click(cloud,'room-cloud')
    click(cloud,'room-create')
    cloud.locator('#sharing-panel details summary').click()
    click(cloud,'peer-host-copy')
    cloud.wait_for_function("document.querySelector('#peer-panel .invite-url')?.value.includes('#peer=')")
    assert cloud.evaluate("Object.keys(studio.rooms).length===1 && !studio.rooms[studio.active] && roomLink().direct")
    assert cloud_state['project']['title'] == 'Тихий эфир'
    assert not errors, errors
    print('Existing cloud share and explicitly hosting a separate local copy passed',flush=True)
    browser.close()
