// Run against a running local dev/preview server. CHROME_PATH selects a browser.
// Do not run Astro's Vite-based data checks concurrently with the dev server.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
const base = process.env.SITE_URL || 'http://127.0.0.1:4321';
const browser = await puppeteer.launch({headless:true, executablePath:process.env.CHROME_PATH || undefined, ignoreDefaultArgs:['--mute-audio']});
let checks = 0;
const check = (condition, message) => {assert.ok(condition, message); checks++;};
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => {if(m.type()==='error' && !m.text().includes('Failed to load resource')) errors.push(m.text());});
const go = async path => {
  console.log('Checking',path);
  await page.goto(new URL(path, base).href, {waitUntil:'networkidle0'});
  await page.waitForFunction(() => [...document.querySelectorAll('astro-island')].every(e => !e.hasAttribute('ssr')));
  check(await page.$('main'), `Missing main on ${path}`);
};
try {
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  await page.setViewport({width:390,height:844});
  await go('/');
  check(await page.evaluate(()=>document.documentElement.dataset.theme==='dark'), 'New visits start dark');
  await page.click('.theme-toggle');
  await go('/now/');
  check(await page.evaluate(()=>document.documentElement.dataset.theme!=='dark'), 'Explicit light choice survives navigation');
  await page.click('.theme-toggle');
  await go('/now/#journal-entry-5');
  check(await page.$eval('.journal-memory:not([hidden])', e=>e.id)==='journal-entry-5', 'Hash-only journal entry selects its page');
  await page.focus('.journal-memory:not([hidden])');
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('#journal-entry-6:not([hidden])');
  check(true, 'Right arrow turns the focused journal page');
  await page.keyboard.press('ArrowLeft');
  await page.waitForSelector('#journal-entry-5:not([hidden])');
  await page.goBack(); await delay(100);
  check(await page.$eval('.journal-memory:not([hidden])',e=>e.id)==='journal-entry-6', 'Journal history restores selection');
  const count = await page.$$eval('.journal-memory',es=>es.length);
  await go(`/now/?entry=${count-1}`);
  check(!await page.$('.journal-page-corner-next') && !!await page.$('.journal-page-corner-back'), 'Last page has only a backward corner');
  await go('/now/?entry=0');
  check(!!await page.$('.journal-page-corner-next') && !await page.$('.journal-page-corner-back'), 'First page has only a forward corner');
  await go('/now/#journal-year-2024');
  check(await page.$eval('.journal-memory:not([hidden]) time',e=>e.dateTime.startsWith('2024')), 'Year hash opens the first entry in that year');

  await go('/october-feedback/');
  check(await page.$eval('#article-sources',e=>e.getBoundingClientRect().right<=innerWidth), 'Phone sources fit the viewport');
  const section = await page.$eval('.bookmark-ruler-mobile select',e=>e.options[2].value);
  await page.select('.bookmark-ruler-mobile select',section);
  check(await page.evaluate(id=>location.hash==='#'+id,section), 'Bookmark ruler creates a section URL');
  const nativeLink = await page.evaluate(()=>{
    const anchor=document.querySelector('a[href="/september-queue/"]');
    const event=new MouseEvent('click',{bubbles:true,cancelable:true,metaKey:true});
    let handled=false;
    // Stop native navigation only after observing the app's event handlers.
    window.addEventListener('click',e=>{handled=e.defaultPrevented;e.preventDefault();},{once:true});
    anchor.dispatchEvent(event);return !handled;
  });
  check(nativeLink, 'Command-click remains browser-owned');
  const clip = '.article-wide-header .clip-button';
  const clipSelector = await page.$(clip) ? clip : '.clip-button';
  await page.$eval(clipSelector,e=>e.click());
  await go('/builds/');
  await page.click('.paperclip-trigger');
  check(await page.$eval('.paperclip-tray',e=>e.open && e.textContent.includes('Feedback with a delay')), 'Clips persist between pages');
  await page.keyboard.press('Escape');
  check(await page.evaluate(()=>document.activeElement?.classList.contains('paperclip-trigger')), 'Closing clips restores trigger focus');
  await page.click('.workbench-find');
  await page.type('.field-search input','Torus');
  check(await page.$$eval('.field-results a',es=>es.length>0), 'Global search returns Torus records');
  await page.keyboard.press('ArrowDown');
  check(await page.evaluate(()=>!!document.activeElement?.closest('.field-results')), 'Search arrow navigation reaches a result');
  await page.keyboard.press('Escape');
  check(await page.evaluate(()=>document.activeElement?.classList.contains('workbench-find')), 'Closing search restores focus');

  await go('/six-engines/');
  check(await page.$$eval('input[type=range]',es=>es.length===5 && es.every(e=>e.getAttribute('aria-label'))), 'Every ensemble slider has an accessible name');
  const engine = await page.$('.engine-toggle');
  check(engine, 'Recommendation engine is a keyboard-operable button');
  await engine.focus();await page.keyboard.press('Enter');
  check(await engine.evaluate(e=>e.getAttribute('aria-pressed')==='false'), 'Keyboard toggles a recommendation engine');

  // Rendered HTML must remain readable if hydration is delayed or unavailable.
  await page.setJavaScriptEnabled(false);
  await page.goto(new URL('/october-feedback/',base).href,{waitUntil:'networkidle0'});
  check(await page.$eval('.article-wide-body',e=>e.getBoundingClientRect().width>=300), 'Server-rendered mobile article retains its reading width');
  check(await page.$eval('#article-sources',e=>e.getBoundingClientRect().right<=innerWidth), 'Server-rendered sources stay onscreen');
  await page.setJavaScriptEnabled(true);

  // Local instrumentation checks generated audio, without claiming speaker output.
  await go('/');
  await page.evaluate(()=>{
    const Native=window.AudioContext;window.__audio=[];
    window.AudioContext=class extends Native {constructor(...args){super(...args);window.__audio.push(this);const original=this.createBufferSource.bind(this);this.createBufferSource=()=>{const source=original();window.__purr=source;return source;};}};
  });
  await page.click('.workbench-sound');await delay(200);
  check(await page.evaluate(()=>window.__audio[0]?.state==='running'), 'Opt-in audio starts a running context');
  await page.$eval('.companion-pet',e=>e.click());await delay(100);
  check(await page.evaluate(()=>window.__purr?.buffer?.duration===3 && window.__purr.buffer.getChannelData(0).some(v=>Math.abs(v)>.01)), 'Petting generates a non-silent three-second purr');
  await page.evaluate(()=>{window.__purrEnded=false;window.__purr.addEventListener('ended',()=>{window.__purrEnded=true;});});
  await page.click('.workbench-sound');await delay(100);
  check(await page.$eval('.workbench-sound',e=>e.getAttribute('aria-pressed')==='false'), 'Mute disables site sound');
  check(await page.evaluate(()=>window.__purrEnded), 'Mute stops the active purr');
  await page.evaluate(()=>window.__audio[0].close());
  await page.click('.workbench-sound');await delay(150);
  check(await page.evaluate(()=>window.__audio.length===2 && window.__audio[1].state==='running'), 'Audio recovers from a closed context');
  await page.click('.workbench-sound');
  check(errors.length===0, `Browser errors: ${errors.join('\n')}`);
  console.log(`PASS: ${checks} browser regression assertions`);
} finally {await browser.close();}
