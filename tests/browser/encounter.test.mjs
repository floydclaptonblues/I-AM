import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { dialogues, DialogueJourney, opening, subjects } from '../../dialogue.js';

const require = createRequire(import.meta.url);
const base = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const results = process.env.SCREENSHOT_DIR || 'test-results';
let browser, server;
before(async () => {
  await mkdir(results, { recursive: true });
  if (!process.env.BASE_URL) {
    server = spawn(process.execPath, ['scripts/serve.mjs'], { stdio: ['ignore','pipe','pipe'] });
    await new Promise((resolve,reject) => {
      const timeout=setTimeout(()=>reject(new Error('Preview startup timed out')),10000);
      server.stdout.once('data',()=>{clearTimeout(timeout);resolve();});
      server.once('exit',code=>{clearTimeout(timeout);reject(new Error('Preview exited: '+code));});
    });
  }
  browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_CHANNEL ? { channel:process.env.BROWSER_CHANNEL } : {}) });
});
after(async () => { await browser?.close(); server?.kill(); });

function savedJourney(route=[]) {
  const journey = new DialogueJourney();
  for(const id of route) {
    if(id==='BACK') journey.back();
    
    else { journey.selectSubject(subjects.find(s=>s.questions.includes(id)).id); assert.ok(journey.choose(id)); }
  }
  if (journey.subject) journey.back();
  return journey.snapshot();
}
const finaleRoute=['identity','age','before-humans','why-wait','before-light','father-brighter','god-knows','believe-father','want-god','fill-darkness','darkness-end','nothing-darkness','darkness-ended','called-back','happy','certain-light'];
const choose = async (page,id) => {
  const subject=subjects.find(item=>item.questions.includes(id));
  if (await page.getByRole('button',{name:'Return to subjects'}).count()) await page.getByRole('button',{name:'Return to subjects'}).click();
  await page.locator('[data-subject="'+subject.id+'"]').click();
  if (id!=='garden-story') await page.locator('[data-question="'+id+'"]').click();
};
async function open(t, {width=390,height=844,route=[],muted=true,reduced=false,mock=true,nativeFallback=false,mobile=false}={}) {
  const context = await browser.newContext({ viewport:{width,height}, isMobile:mobile, hasTouch:mobile, reducedMotion:reduced?'reduce':'no-preference' });
  t.after(()=>context.close());
  await context.addInitScript(({conversation,muted,mock,nativeFallback})=>{
    if(nativeFallback) Object.defineProperty(window,'ImageDecoder',{value:undefined,configurable:true});
    if(!localStorage.getItem('i-am.garden.session')) localStorage.setItem('i-am.garden.session',JSON.stringify({version:1,conversation,muted,still:false}));
    if(mock) {
      window.testTracks=[];
      Object.defineProperty(window,'speechSynthesis',{value:{speak(){throw new Error('Device voice must never be used');}},configurable:true});
      const originalPlay=HTMLMediaElement.prototype.play, originalPause=HTMLMediaElement.prototype.pause;
      HTMLMediaElement.prototype.play=function(){
        if(this.id!=='voice-track') return originalPlay.call(this);
        this.testActive=true;
        Object.defineProperty(this,'paused',{configurable:true,get:()=>!this.testActive});
        window.testTracks.push(this);
        queueMicrotask(()=>{ if(this.testActive) this.dispatchEvent(new Event('playing')); });
        return Promise.resolve();
      };
      HTMLMediaElement.prototype.pause=function(){
        if(this.id!=='voice-track') return originalPause.call(this);
        this.testActive=false;
      };
    }
  },{conversation:savedJourney(route),muted,mock,nativeFallback});
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  const errors=[]; page.on('pageerror',error=>errors.push(error.message));
  t.after(()=>assert.deepEqual(errors,[],'No uncaught browser errors'));
  await page.goto(base,{waitUntil:'networkidle'});
  await page.locator('#question-list button').first().waitFor();
  if (muted) await page.getByRole('button',{name:'Mute voice',exact:true}).click();
  return page;
}
async function audit(page,name) {
  await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  const report=await page.evaluate(async()=>axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}));
  await writeFile(results+'/'+name+'-axe.json',JSON.stringify(report,null,2));
  assert.deepEqual(report.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),[]);
}

for(const [width,height] of [[320,568],[375,667],[390,844],[768,1024],[1366,768],[1920,1080]]) {
  test('composition, touch targets, overflow and axe at '+width+'x'+height,async t=>{
    const page=await open(t,{width,height,reduced:true});
    const layout=await page.evaluate(()=>({
      overflow:document.documentElement.scrollWidth>innerWidth,
      first:document.querySelector('#question-list button').getBoundingClientRect().bottom,
      answer:document.getElementById('caption').getBoundingClientRect().bottom,
      controls:[...document.querySelectorAll('#mute,#listen,#stop,.utilities summary')].map(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height})),
      panels:['response-scroll','questions'].map(id=>getComputedStyle(document.getElementById(id)).overflowY)
    }));
    assert.equal(layout.overflow,false);
    assert.ok(layout.controls.every(r=>r.width>=24&&r.height>=44));
    assert.ok(layout.panels.every(value=>value==='visible'));
    if(width===320) { assert.ok(layout.first<=height,JSON.stringify(layout)); assert.ok(layout.answer<height); }
    await audit(page,'opening-'+width);
    await page.screenshot({path:results+'/opening-'+width+'x'+height+'.png',fullPage:true});
  });
}

test('a saved mute resets on reload and a blocked opening starts on the first section tap',async t=>{
  const page=await open(t,{muted:true});
  await page.addInitScript(()=>{
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      if(this.id==='voice-track' && !navigator.userActivation.hasBeenActive)
        return Promise.reject(Object.assign(new Error('Tap required'),{name:'NotAllowedError'}));
      return play.call(this);
    };
  });
  await page.reload();
  await page.locator('#hear-opening').waitFor({state:'visible'});
  assert.equal(await page.getByRole('button',{name:'Mute voice',exact:true}).count(),1);
  await page.getByRole('button',{name:'Humanity',exact:true}).click();
  await page.waitForFunction(()=>testTracks.length>0);
  assert.equal(await page.locator('#hear-opening').isHidden(),true);
  await page.getByRole('button',{name:"What's the evil thing you did to us once we stood upright?",exact:true}).click();
  await page.waitForFunction(()=>testTracks.at(-1)?.src.includes('upright-curse-'));
  assert.match(await page.locator('#answer-accessible').textContent(),/lowly primates/);
  assert.equal(await page.locator('[data-question]:enabled').count(),17);
});

test('keyboard focus receives one complete answer; speech never replaces or rearranges it',async t=>{
  const page=await open(t,{muted:false});
  await page.locator('[data-subject="god"]').click();
  await page.locator('[data-question="evil"]').focus(); await page.keyboard.press('Enter');
  const text=dialogues.find(d=>d.id==='evil').text;
  assert.equal(await page.locator('#answer-accessible').textContent(),text);
  assert.equal(await page.locator('#answer-visual').textContent(),text);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'caption');
  const readingPosition=await page.evaluate(()=>({answer:document.getElementById('caption').getBoundingClientRect().top,face:document.querySelector('.portrait-screen').getBoundingClientRect().bottom}));
  assert.ok(readingPosition.answer>=readingPosition.face,JSON.stringify(readingPosition));
  assert.equal(await page.locator('#caption').getAttribute('aria-describedby'),'answer-accessible');
  assert.equal(await page.locator('#answer-visual').getAttribute('aria-hidden'),'true');
  assert.equal(await page.locator('#question-list [aria-pressed]').count(),0);
  assert.equal(await page.locator('#caption [aria-live]').count(),0);
  const before=await page.locator('#answer-visual').boundingBox();
  await page.waitForFunction(()=>testTracks.length>0);
  await page.evaluate(()=>{const audio=testTracks.at(-1);audio.dispatchEvent(new Event('playing'));});
  assert.ok(await page.locator('.spoken-sentence').count());
  assert.equal(await page.locator('#answer-visual').textContent(),text);
  assert.equal(await page.locator('#answer-accessible').textContent(),text);
  assert.deepEqual(await page.locator('#answer-visual').boundingBox(),before);
  await page.keyboard.press('Tab'); assert.equal(await page.evaluate(()=>document.activeElement.id),'mute');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#voice-track').evaluate(audio=>audio.paused),true);
  assert.equal(await page.locator('#answer-accessible').textContent(),text);
  assert.equal(await page.locator('.spoken-word').count(),0);
  await audit(page,'answer');
});

test('speech failure retains the complete answer and releases controls',async t=>{
  const page=await open(t,{muted:false});await page.locator('[data-subject="garden"]').click();
  await page.waitForFunction(()=>testTracks.length>0);
  await page.evaluate(()=>testTracks.at(-1).dispatchEvent(new Event('error')));
  assert.equal(await page.locator('#answer-accessible').textContent(),dialogues.find(d=>d.id==='garden-story').text);
  assert.equal(await page.locator('#stop').isDisabled(),true);
});

test('a challenge is available immediately and is stored in Review',async t=>{
  const page=await open(t);await choose(page,'alone-with-lights');
  const answer=await page.locator('#answer-accessible').textContent();
  await page.reload();assert.equal(await page.locator('#answer-accessible').textContent(),answer);
  assert.equal(await page.locator('[data-question="alone-with-lights"]').isEnabled(),true);
  await page.locator('.utilities summary').click();await page.locator('#review').click();assert.ok((await page.locator('#history').innerText()).includes(answer));
});

test('muted finale keeps face and response together, freezes the displayed frame, and reveals after silence',async t=>{
  const page=await open(t,{width:320,height:568,route:finaleRoute});
  await choose(page,'you-darkness');
  assert.equal(await page.locator('#answer-accessible').textContent(),'');
  assert.equal(await page.locator('#question-list').isHidden(),true);
  assert.equal(await page.locator('#stop').isEnabled(),true);
  const frame=await page.locator('#garden-canvas').evaluate(el=>el.toDataURL());
  await page.waitForTimeout(800);
  assert.equal(await page.locator('#garden-canvas').evaluate(el=>el.toDataURL()),frame);
  assert.equal(await page.locator('#answer-accessible').textContent(),'');
  await page.waitForFunction(()=>document.getElementById('answer-accessible').textContent==='Who told you to ask me that?');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'caption');
  assert.equal(await page.locator('#status').textContent(),'');
  const composition=await page.evaluate(()=>({face:document.querySelector('.portrait-screen').getBoundingClientRect().toJSON(),answer:document.getElementById('caption').getBoundingClientRect().toJSON(),height:innerHeight}));
  assert.ok(composition.face.y>=0&&composition.answer.bottom<=composition.height,JSON.stringify(composition));
  await page.screenshot({path:results+'/finale-320x568.png'});
  await page.locator('#question-list').waitFor({state:'visible'});
  assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('held-gaze')),false);
});

test('Stop, Back and restart clean up an interrupted finale without stale reveals',async t=>{
  for(const action of ['stop','back','restart']) {
    const page=await open(t,{route:finaleRoute});
    await choose(page,'you-darkness');
    if(action==='back') {
      await page.locator('#back-questions').click();
      assert.equal(await page.locator('#answer-accessible').textContent(),'Who told you to ask me that?');
      assert.equal(await page.locator('[data-question="you-darkness"]').count(),0);
    } else if(action==='restart') {
      await page.locator('.utilities summary').click();await page.locator('#restart').click();
      assert.equal(await page.locator('body.held-gaze').count(),0);
      await page.locator('#confirm-restart').click();
      assert.equal(await page.locator('#answer-accessible').textContent(),opening);
    } else await page.locator('#stop').click();
    assert.equal(await page.locator('body.held-gaze').count(),0);
    assert.equal(await page.locator('#question-list').isVisible(),true);
    if(action==='restart') {
      await page.waitForTimeout(3300);
      assert.equal(await page.locator('#answer-accessible').textContent(),opening);
    }
  }
});

test('quiet spoken finale keeps mouth closed; failure and reduced motion release all temporary state',async t=>{
  const page=await open(t,{route:finaleRoute,muted:false,reduced:true});
  await choose(page,'you-darkness');
  await page.waitForFunction(()=>testTracks.at(-1)?.src.includes('/you-darkness-'));
  const voice=await page.evaluate(()=>{const audio=testTracks.at(-1);audio.dispatchEvent(new Event('playing'));return {rate:audio.playbackRate,volume:audio.volume};});
  assert.deepEqual(voice,{rate:0.85,volume:0.55});
  assert.equal(await page.locator('#portrait').getAttribute('data-mouth'),'closed');
  await page.evaluate(()=>testTracks.at(-1).dispatchEvent(new Event('error')));
  assert.equal(await page.locator('body.held-gaze').count(),0);
  assert.equal(await page.locator('body.still').count(),1);
  assert.equal(await page.locator('#question-list').isVisible(),true);
  await audit(page,'finale-reduced-motion');
});

test('a visitor who tabs away during the pause is not pulled back by the reveal',async t=>{
  const page=await open(t,{route:finaleRoute});await choose(page,'you-darkness');
  await page.locator('#listen').focus();
  await page.waitForFunction(()=>document.getElementById('answer-accessible').textContent==='Who told you to ask me that?');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'listen');
  assert.equal(await page.locator('#status').textContent(),'Who told you to ask me that?');
});

test('browsers without ImageDecoder pause the same garden video frame and resume it',async t=>{
  const page=await open(t,{route:finaleRoute,nativeFallback:true});
  try { await page.waitForFunction(()=>document.getElementById('garden-video').currentTime>0.1); }
  catch(error) {
    const video=await page.locator('#garden-video').evaluate(el=>({src:el.currentSrc,paused:el.paused,readyState:el.readyState,error:el.error?.message}));
    throw new Error(JSON.stringify(video),{cause:error});
  }
  await choose(page,'you-darkness');
  const frame=await page.locator('#garden-video').evaluate(el=>({paused:el.paused,time:el.currentTime,hidden:el.hidden}));
  assert.equal(frame.paused,true); assert.equal(frame.hidden,false);
  await page.waitForTimeout(600);
  assert.equal(await page.locator('#garden-video').evaluate(el=>el.currentTime),frame.time);
  await page.locator('#stop').click();
  await page.waitForFunction(time=>document.getElementById('garden-video').currentTime>time,frame.time);
});

test('a visitor can ask any question first and continue within the same section',async t=>{
  const page=await open(t,{width:390,height:844,mobile:true});
  const menu=page.locator('#question-list button');
  for(const section of subjects){
    await page.getByRole('button',{name:section.label,exact:true}).click();
    if(section.id!=='garden'){
      assert.deepEqual(await menu.evaluateAll(nodes=>nodes.map(node=>node.dataset.question)),section.questions);
      const id=section.questions.at(-2);
      await page.locator('[data-question="'+id+'"]').click();
      assert.equal(await page.locator('#answer-accessible').textContent(),dialogues.find(entry=>entry.id===id).text);
    } else {
      assert.match(await page.locator('#answer-accessible').textContent(),/You have made a thousand Edens/);
    }
    if (section.id!=='garden') {
      assert.deepEqual(await menu.evaluateAll(nodes=>nodes.map(node=>node.dataset.question)),section.questions);
      await page.getByRole('button',{name:'Return to subjects'}).click();
    }
    assert.deepEqual(await menu.evaluateAll(nodes=>nodes.map(node=>node.dataset.subject)),subjects.map(s=>s.id));
    assert.equal(await page.getByText('Main questions',{exact:true}).count(),0);
  }
  await page.reload(); await page.locator('[data-subject="serpent"]').click();
  assert.equal(await page.locator('[data-question="enjoyed-suffering"]').getAttribute('data-visited'),'true');
  assert.equal(await page.locator('[data-question="memory"]').count(),0);
  await page.getByRole('button',{name:'Return to subjects'}).click();
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.subject),'serpent');
  await page.locator('[data-subject="universe"]').click();
  await audit(page,'open-universe-list');await page.screenshot({path:results+'/universe-menu-mobile.png',fullPage:true});
});
for (const width of [320, 1366]) {
  test('fully explored sections show every question on a return visit at width '+width, async t=>{
    const page=await open(t,{width,height:width===320?568:768,mobile:width===320,route:subjects.flatMap(s=>s.questions)});
    for (const section of subjects) {
      await page.getByRole('button',{name:section.label,exact:true}).click();
      if (section.id==='garden') {
        assert.match(await page.locator('#answer-accessible').textContent(),/a thousand Edens/);
        continue;
      }
      const rows=page.locator('#question-list [data-question]');
      assert.deepEqual(await rows.evaluateAll(nodes=>nodes.map(n=>n.dataset.question)),section.questions);
      assert.equal(await rows.count(),await page.locator('#question-list [data-visited="true"]:enabled').count());
      const heading=await page.locator('#subject-title').boundingBox();
      assert.ok(heading.y>=0 && heading.y+heading.height<=page.viewportSize().height);
      const last=rows.last();
      await last.scrollIntoViewIfNeeded();
      const box=await last.boundingBox();
      assert.ok(box.x>=0 && box.x+box.width<=width && box.y>=0 && box.y+box.height<=page.viewportSize().height+1);
      // Two answers can be asked consecutively without reopening the section.
      await rows.first().click();
      assert.deepEqual(await rows.evaluateAll(nodes=>nodes.map(n=>n.dataset.question)),section.questions);
      await rows.nth(1).click();
      assert.equal(await page.locator('#answer-accessible').textContent(),dialogues.find(d=>d.id===section.questions[1]).text);
      await page.reload();
      await rows.first().waitFor();
      assert.deepEqual(await rows.evaluateAll(nodes=>nodes.map(n=>n.dataset.question)),section.questions);
      await page.getByRole('button',{name:'Return to subjects'}).click();
    }
  });
}

test('two-digit shortcuts can ask the darkness question on a first visit',async t=>{
  const page=await open(t,{width:320,height:568});
  await page.keyboard.press('1'); await page.keyboard.press('1'); await page.keyboard.press('6');
  await page.waitForFunction(()=>document.getElementById('answer-accessible').textContent==='Who told you to ask me that?');
  await page.locator('#question-list').waitFor({state:'visible'});
  assert.equal(await page.locator('#question-list [data-question]').count(),16);
});
for (const width of [390,1366]) {
  test('real David audio plays, stops and replays at width '+width,async t=>{
    const page=await open(t,{width,height:844,muted:false,mock:false,mobile:width===390});
    await page.locator('[data-subject="garden"]').click();
    await page.waitForFunction(()=>{const a=document.getElementById('voice-track');return !a.paused&&a.currentTime>.2;});
    const source=await page.locator('#voice-track').evaluate(a=>({src:a.currentSrc,voice:a.dataset.voice,duration:a.duration}));
    assert.match(source.src,/garden-story-[a-f0-9]+\.mp3$/);assert.equal(source.voice,'microsoft-david');assert.ok(source.duration>2);
    assert.ok(await page.locator('.spoken-sentence').count());
    await page.waitForFunction(()=>['partial','open'].includes(document.getElementById('portrait').dataset.mouth));
    await page.locator('#stop').click();
    assert.equal(await page.locator('#voice-track').evaluate(a=>a.paused),true);
    assert.equal(await page.locator('#portrait').getAttribute('data-mouth'),'closed');
    await page.locator('#listen').click();
    await page.waitForFunction(()=>document.getElementById('voice-track').currentTime>.2);
    await page.locator('#mute').click();
    assert.equal(await page.locator('#voice-track').evaluate(a=>a.paused),true);
    assert.equal(await page.locator('#answer-accessible').textContent(),dialogues.find(d=>d.id==='garden-story').text);
  });
}
test('unavailable recording keeps complete text without selecting a device voice',async t=>{
  const page=await open(t,{muted:false,mock:false});
  await page.route('**/assets/audio/*.mp3',route=>route.abort());
  await page.locator('[data-subject="garden"]').click();
  await page.waitForFunction(()=>document.getElementById('status').textContent.startsWith('Voice unavailable.'));
  assert.equal(await page.locator('#stop').isDisabled(),true);
  assert.equal(await page.locator('#answer-accessible').textContent(),dialogues.find(d=>d.id==='garden-story').text);
});

test('mobile jaw follows jumps in audio time, holds vowels, and closes for silence or buffering',async t=>{
  const page=await open(t,{width:390,height:844,mobile:true,muted:false});
  await page.locator('[data-subject="garden"]').click();await page.waitForFunction(()=>testTracks.length>0);
  const manifest=JSON.parse(await readFile(new URL('../../assets/audio/manifest.json',import.meta.url),'utf8'));
  const clip=manifest.clips['garden-story'],levels=Buffer.from(clip.mouth.levels,'base64');
  const loud=levels.findIndex(value=>value>210)*clip.mouth.step;
  const quiet=levels.findIndex((value,i)=>i>10&&value===0&&levels[i-1]===0&&levels[i+1]===0)*clip.mouth.step;
  assert.ok(loud>0&&quiet>0);
  const seek=async time=>page.evaluate(time=>{
    const audio=document.getElementById('voice-track');
    Object.defineProperty(audio,'currentTime',{value:time,writable:true,configurable:true});
    audio.dispatchEvent(new Event('timeupdate'));
  },time);
  await seek(loud);assert.equal(await page.locator('#portrait').getAttribute('data-mouth'),'open');
  await page.waitForTimeout(260);
  assert.equal(await page.locator('#portrait').getAttribute('data-mouth'),'open','No fixed flap timer closes a held sound');
  await seek(quiet);assert.equal(await page.locator('#portrait').getAttribute('data-mouth'),'closed');
  await seek(loud);
  await page.locator('#voice-track').evaluate(audio=>audio.dispatchEvent(new Event('waiting')));
  assert.equal(await page.locator('#portrait').getAttribute('data-mouth'),'closed');
  await page.locator('#voice-track').evaluate(audio=>audio.dispatchEvent(new Event('playing')));
  assert.equal(await page.locator('#portrait').getAttribute('data-mouth'),'open');
  await page.locator('#stop').click();
  assert.equal(await page.locator('#portrait').getAttribute('data-mouth'),'closed');
});

test('the existing voiced exchanges can each be the first question in a section',async t=>{
  const page=await open(t,{width:390,height:844,mobile:true,mock:false,muted:false});
  for (const id of ['voices-of-lights','quiet-light','say-my-name','burial-love','kept-promise','first-name','permission','upright-curse','questioned-father','death','burial']){
    await choose(page,id);
    await page.waitForFunction(id=>{const a=document.getElementById('voice-track');return a.currentSrc.includes('/'+id+'-')&&a.currentTime>.12;},id);
    assert.equal(await page.locator('#question-list [data-question]').count(),subjects.find(s=>s.questions.includes(id)).questions.length);
  }
});

for (const [width,height] of [[320,568],[390,844]]) {
  test('mobile returns to the selected question without hiding any choices at '+width,async t=>{
    const page=await open(t,{width,height,mobile:true,reduced:true});
    for (const section of subjects.filter(s=>s.id!=='garden')) {
      await page.locator('[data-subject="'+section.id+'"]').click();
      const id=section.questions.at(-2);
      const selected=page.locator('[data-question="'+id+'"]');
      await selected.click();
      assert.equal(await page.evaluate(()=>document.activeElement.id),'caption');
      const caption=await page.locator('#caption').boundingBox();
      const controls=await page.locator('.control-rail').boundingBox();
      assert.ok(caption.y>=controls.y+controls.height-1,'Answer is not obscured by sticky controls');
      await page.getByRole('button',{name:'Return to your place in the questions'}).click();
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.question),id);
      let box=await selected.boundingBox();
      assert.ok(box.y>=0 && box.y+box.height<=height,'Selected row is in view');
      assert.deepEqual(await page.locator('#question-list button').evaluateAll(nodes=>nodes.map(n=>n.dataset.question)),section.questions);
      await page.getByRole('button',{name:'Return to subjects',exact:true}).click();
      await page.locator('[data-subject="'+section.id+'"]').click();
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.question),id);
      box=await selected.boundingBox();
      assert.ok(box.y>=0 && box.y+box.height<=height,'Reopening the section remembers the row');
      await selected.click();
      await page.reload();
      await page.getByRole('button',{name:'Return to your place in the questions'}).click();
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.question),id);
      await page.getByRole('button',{name:'Return to subjects',exact:true}).click();
    }
  });

  test('Garden sound controls remain reachable while reading on mobile at '+width,async t=>{
    const page=await open(t,{width,height,mobile:true,reduced:true});
    await page.locator('[data-subject="garden"]').click();
    for (const amount of [0,300,600]) {
      await page.evaluate(y=>window.scrollBy(0,y),amount);
      const stop=await page.locator('#stop').boundingBox();
      const portrait=await page.locator('.upper-deck').boundingBox();
      assert.ok(stop.y>=portrait.y+portrait.height-1 && stop.y+stop.height<=height,'Sound controls remain below the portrait and inside the screen');
    }
    await audit(page,'garden-sticky-controls-'+width);
    await page.screenshot({path:results+'/garden-sticky-controls-'+width+'.png'});
    await page.getByRole('button',{name:'Return to sections',exact:true}).click();
    assert.equal(await page.locator('#question-list [data-subject]').count(),5);
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.subject),'universe');
  });
}
