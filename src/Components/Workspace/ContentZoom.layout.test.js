import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

const browser = [process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(path => path && existsSync(path));

test('the whole page scales and is clipped by the fixed workspace; only outer tabs and menu stay fixed',
    { skip: !browser, timeout: 30000 }, () => {
        const temporaryRoot = resolve(tmpdir());
        const directory = mkdtempSync(join(temporaryRoot, 'typenap-content-zoom-'));
        try {
            const css = readFileSync(new URL('./ContentZoom.css', import.meta.url), 'utf8');
            const html = `<!doctype html><meta charset="utf-8"><style>${css}
                .app { width:1000px;height:600px;display:flex;flex-direction:column }
                header { height:48px;flex:none }
                .row { display:flex;flex:1;min-height:0 }
                aside { flex:0 0 200px }
                .sample { width:100px;height:20px }
                .inner-menu { width:180px;height:40px }
                .long { height:4000px }
                </style><div class="app"><header>Tabs</header><div class="row"><aside>Menu</aside>
                <div class="content-zoom"><div class="content-zoom__surface" data-content-zoom>
                <div class="inner-menu">Page sidebar</div><div class="sample">Text</div><div class="long"></div>
                </div></div></div></div>
                <pre id="results"></pre><script>
                const surface = document.querySelector('[data-content-zoom]');
                const host = surface.parentElement;
                const rect = element => {
                    const { x,y,width,height } = element.getBoundingClientRect();
                    return { x,y,width,height };
                };
                const results = [];
                for (const zoom of [1, 2, 3]) {
                    surface.style.setProperty('--content-zoom', zoom);
                    surface.scrollTop = 100;
                    results.push({ zoom, host:rect(host), surface:rect(surface),
                        tabs:rect(document.querySelector('header')), menu:rect(document.querySelector('aside')),
                        innerMenu:rect(document.querySelector('.inner-menu')),
                        clipped:getComputedStyle(host).overflow,
                        scrollbar:getComputedStyle(surface).scrollbarWidth,
                        layoutWidth:surface.clientWidth, layoutHeight:surface.clientHeight,
                        sample:rect(document.querySelector('.sample')), scrollTop:surface.scrollTop,
                        hostScrollTop:host.scrollTop, app:rect(document.querySelector('.app')) });
                }
                const graph = document.createElement('section');
                graph.className = 'graph-map';
                surface.appendChild(graph);
                results.push({ disabled:true, host:rect(host), surface:rect(surface),
                    sample:rect(document.querySelector('.sample')) });
                document.querySelector('#results').textContent = JSON.stringify(results);
                </script>`;
            const page = join(directory, 'fixture.html');
            writeFileSync(page, html);
            const output = execFileSync(browser, ['--headless', '--disable-gpu', '--disable-extensions',
                `--user-data-dir=${join(directory, 'profile')}`, '--dump-dom', pathToFileURL(page).href],
            { encoding: 'utf8', timeout: 25000, stdio: ['ignore', 'pipe', 'pipe'] });
            const results = JSON.parse(output.match(/<pre id="results">([^<]+)<\/pre>/)?.[1] ?? 'null');
            assert.ok(results, 'browser returned layout measurements');
            for (const result of results) {
                assert.equal(result.sample.width, result.disabled ? 100 : 100 * result.zoom);
                if (result.disabled) {
                    assert.deepEqual(result.surface, result.host, 'GraphMap keeps its native viewport');
                    continue;
                }
                assert.equal(result.surface.width, result.host.width * result.zoom);
                assert.equal(result.surface.height, result.host.height * result.zoom);
                assert.deepEqual(result.host, results[0].host, 'black workspace stays fixed');
                assert.equal(result.clipped, 'hidden', 'enlarged page is clipped at workspace boundary');
                assert.equal(result.scrollbar, 'none', 'zoom surface adds no scrollbar');
                assert.equal(result.innerMenu.width, 180 * result.zoom, 'page sidebar scales with the rest of the page');
                assert.equal(result.layoutWidth, results[0].layoutWidth, 'zoom does not resize the page layout');
                assert.equal(result.layoutHeight, results[0].layoutHeight);
                assert.deepEqual(result.tabs, results[0].tabs);
                assert.deepEqual(result.menu, results[0].menu);
                assert.deepEqual(result.app, results[0].app);
                assert.ok(result.scrollTop > 0, 'content remains scrollable');
                assert.equal(result.hostScrollTop, 0, 'outer viewport does not scroll');
            }
        } finally {
            // The browser profile belongs only to the fresh directory created above.
            assert.ok(directory.startsWith(temporaryRoot + (temporaryRoot.includes('\\') ? '\\' : '/')));
            rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        }
    });
