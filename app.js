import { opening, DialogueJourney, questionLabel, subjects } from './dialogue.js?v=humanity-grief-1';
import { loadSession, saveSession } from './session.js?v=humanity-grief-1';
import { FirstVisitGreeting } from './speech.js?v=sound-humor-1';
import { RecordedNarrator } from './recorded-voice.js?v=humanity-grief-1';
import { AnswerView } from './answer.js?v=immersion-1';
import { GardenPlayer } from './background.js?v=immersion-1';
import { Portrait } from './portrait.js?v=mouth-1';
import { HeldResponse } from './response.js?v=voice-4';
const $ = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const saved = loadSession();
const journey = saved?.journey || new DialogueJourney();
let muted = false, still = saved?.still ?? reduced.matches;
let current = journey.current;
const questionPlaces = new Map();
if (journey.subject && subjects.find(s => s.id === journey.subject)?.questions.includes(current.id)) {
  questionPlaces.set(journey.subject, current.id);
}
function measureReadingControls() {
  document.body.style.setProperty('--portrait-height', document.querySelector('.upper-deck').getBoundingClientRect().height + 'px');
  document.body.style.setProperty('--controls-height', document.querySelector('.control-rail').getBoundingClientRect().height + 'px');
}
const readingControls = new ResizeObserver(measureReadingControls);
readingControls.observe(document.querySelector('.upper-deck'));
readingControls.observe(document.querySelector('.control-rail'));
const garden = new GardenPlayer({ image: $('garden-image'), canvas: $('garden-canvas'), video: $('garden-video') });
const answer = new AnswerView({ visual: $('answer-visual'), accessible: $('answer-accessible') });
let greeting, heldResponse;
const portrait = new Portrait({ setFrame: state => { $('portrait').dataset.mouth = state; } });
const stateLabels = { idle: 'Listening.', loading: 'Waiting for voice.', speaking: 'Speaking.', between: 'Pausing.', finished: 'Listening.', paused: 'Paused.', unavailable: 'Voice unavailable. The complete response is available in the dialogue panel and Review.' };
function showText(text) { answer.set(text); }
function focusAnswer() {
  $('caption').focus({ preventScroll: true });
  if (!heldResponse?.active) $('caption').scrollIntoView({ block: 'start', behavior: 'instant' });
}
const narrator = new RecordedNarrator({
  onState(state) {
    const speaking = state === 'speaking';
    document.body.dataset.speaking = String(speaking);
    portrait.setSpeaking(speaking && !heldResponse?.active);
    // Do not announce the speech engine's sentence/word lifecycle over the answer.
    if (state === 'unavailable') $('status').textContent = stateLabels[state];
    $('stop').disabled = !['loading','speaking','between','paused'].includes(state);
    if (state === 'finished' || state === 'unavailable' || state === 'idle') answer.clear();
    greeting?.observe(state);
    heldResponse?.observe(state);
  },
  onSentence(text, index) { answer.sentence(index); },
  onMouth(level) { portrait.setMouthLevel(level); }
});
narrator.loadCatalog();
greeting = new FirstVisitGreeting({
  muted,
  play: () => narrator.play(current.text), remember,
  onBlocked: () => {
    $('hear-opening').hidden = false;
    $('status').textContent = 'Tap Hear the serpent to enable audio.';
  }
});
function cancelGreeting() { greeting.cancel(); $('hear-opening').hidden = true; }
function stopResponse() { heldResponse?.cancel(); narrator.stop(); }
function play({ focus = false } = {}) {
  cancelGreeting(); stopResponse();
  if (current.response === 'held-gaze') {
    heldResponse.start(current.text, { muted });
    $('response-scroll').focus({ preventScroll: true });
    document.querySelector('.upper-deck').scrollIntoView({ block: 'start', behavior: 'instant' });
    return;
  }
  showText(current.text);
  if (focus) focusAnswer();
  updateMotion();
  if (muted) return;
  narrator.play(current.text);
}
function choose(entry) {
  if (entry.kind === 'subject') {
    const awaitingSound = !$('hear-opening').hidden;
    cancelGreeting(); stopResponse(); showText(current.text);
    if (!journey.selectSubject(entry.id)) return;
    if (entry.id === 'garden') { choose(journey.menuChoices[0]); return; }
    renderChoices({ focus:true, focusId:questionPlaces.get(entry.id) });
    $('status').textContent = '';
    remember();
    if (awaitingSound && !muted) play();
    return;
  }
  if (!journey.choose(entry.id)) return;
  if (journey.subject) questionPlaces.set(journey.subject, entry.id);
  stopResponse();
  current = journey.current;
  updateSound();
  renderChoices();
  $('status').textContent = '';
  play({ focus: true });
  remember();
}
function remember() {
  if (!saveSession(journey, { muted, still })) $('status').textContent = 'This browser could not save your place. You can continue this visit.';
}
function renderChoices({ focus = false, focusId = null } = {}) {
  cancelNumberShortcut();
  const fragment = document.createDocumentFragment();
  journey.menuChoices.forEach((entry,index) => {
    const li = document.createElement('li'), button = document.createElement('button');
    const number = document.createElement('span'); number.className='choice-number'; number.textContent = String(index+1)+'.'; number.setAttribute('aria-hidden','true');
    const label = document.createElement('span'); label.textContent = questionLabel(entry);
    button.type='button';
    if (entry.kind === 'subject') button.dataset.subject=entry.id;
    else {
      button.dataset.question=entry.id;
      if (journey.visited.has(entry.id)) {
        button.dataset.visited='true';
        button.setAttribute('aria-description','Previously asked');
      }
    }
    button.setAttribute('aria-controls',entry.kind === 'subject' ? 'question-list' : 'caption');
    button.append(number,label); button.addEventListener('click',()=>choose(entry)); li.append(button); fragment.append(li);
  });
  $('question-list').replaceChildren(fragment);
  const selectedSubject = Boolean(journey.subject);
  document.body.classList.toggle('reading-answer', current.id !== 'opening');
  document.body.classList.toggle('browsing-questions', selectedSubject && focus);
  $('resume-questions').hidden = focus || (!selectedSubject && current.response !== 'story');
  $('resume-questions').textContent = selectedSubject ? '↓ QUESTIONS' : '↓ SECTIONS';
  $('resume-questions').setAttribute('aria-label', selectedSubject ? 'Return to your place in the questions' : 'Return to sections');
  const menuSubject = journey.menuSubject;
  $('subject-title').hidden = !menuSubject;
  $('subject-title').textContent = menuSubject?.title || '';
  $('questions').setAttribute('aria-label', menuSubject ? 'Questions about ' + menuSubject.title : 'Subjects to ask the serpent about');
  const navigation = $('question-navigation');
  if (selectedSubject) $('question-list').before(navigation);
  else $('question-list').after(navigation);
  navigation.hidden = !journey.canGoBack && !selectedSubject;
  $('back-questions').setAttribute('aria-label', selectedSubject ? 'Return to subjects' : 'Go back to the previous answer');
  $('back-questions').textContent = selectedSubject ? '← SECTIONS' : '← BACK';
  $('questions').scrollTop = 0;
  measureReadingControls();
  if (focus) {
    const target = (focusId && $('question-list').querySelector('[data-question="'+focusId+'"], [data-subject="'+focusId+'"]:enabled'))
      || $('question-list').querySelector('button:enabled') || $('back-questions');
    target.focus({ preventScroll: true });
    if (selectedSubject && focusId) target.scrollIntoView({ block: 'start', behavior: 'instant' });
    else if (selectedSubject) $('questions').scrollIntoView({ block: 'start', behavior: 'instant' });
    else target.scrollIntoView({ block: 'center', behavior: 'instant' });
  }
}
// Keep the answer on screen until the visitor chooses to browse again. Returning
// to the selected row preserves context without hiding or reordering questions.
$('resume-questions').addEventListener('click', () => {
  cancelGreeting(); stopResponse(); showText(current.text);
  renderChoices({ focus:true, focusId:questionPlaces.get(journey.subject) });
});
function returnToQuestions() {
  cancelGreeting();
  const focusId = journey.subject || subjects.find(item => item.questions.includes(current.id))?.id;
  stopResponse(); journey.back(); current = journey.current;
  updateSound(); showText(current.text); renderChoices({focus:true, focusId}); remember();
}
$('back-questions').addEventListener('click', returnToQuestions);
$('listen').addEventListener('click', () => play());
$('hear-opening').addEventListener('click', () => play());
document.addEventListener('click', event => {
  if (!$('hear-opening').hidden && !muted && !event.target.closest('button, a, summary, dialog')) play();
});
$('stop').addEventListener('click', () => { cancelGreeting(); stopResponse(); showText(current.text); });
$('mute').addEventListener('click', () => {
  cancelGreeting();
  muted=!muted; stopResponse(); showText(current.text);
  updateSound();
  $('status').textContent=muted?'Sound off.':'Sound on. Select Replay to hear the response.';
  remember();
});
function updateSound() {
  $('mute').setAttribute('aria-pressed',String(muted)); $('mute').setAttribute('aria-label',muted?'Unmute voice':'Mute voice');
  $('mute').querySelector('span').textContent=muted?'SOUND OFF':'SOUND ON';
  $('listen').disabled=muted && current.response !== 'held-gaze';
}
function updateMotion() {
  const frozen = still || reduced.matches;
  document.body.classList.toggle('still',frozen);
  portrait.setStill(frozen || Boolean(heldResponse?.active));
  $('motion').setAttribute('aria-pressed',String(frozen));
  $('motion').textContent=frozen?'MOTION':'STILL';
  $('motion').setAttribute('aria-label',frozen?'Allow motion':'Pause all motion');
  $('motion').disabled=reduced.matches;
  garden.freeze(frozen || Boolean(heldResponse?.active) || document.hidden);
}
$('motion').addEventListener('click',()=>{still=!still;updateMotion();remember();});
reduced.addEventListener('change',()=>{still=reduced.matches;updateMotion();});
$('garden-image').addEventListener('error',()=>{
  if (!$('garden-image').src.endsWith('/assets/garden-still.svg')) $('garden-image').src='assets/garden-still.svg';
});
fetch('assets/background.json?v=eden-bright-1').then(r=>{if(!r.ok)throw new Error('Background configuration missing');return r.json();}).then(config=>garden.load(config)).then(()=>updateMotion()).catch(()=>updateMotion());
function review() {
  cancelGreeting();
  stopResponse(); showText(current.text);
  $('history').replaceChildren();
  for(const item of journey.transcript){
    const article=document.createElement('article');
    if(item.question){const heading=document.createElement('h3');heading.textContent=item.question;article.append(heading);}
    const text=document.createElement('p');text.textContent=item.text;article.append(text);$('history').append(article);
  }
  $('review-dialog').showModal();
}
$('review').addEventListener('click',review);
$('close-review').addEventListener('click',()=>$('review-dialog').close());
function askToRestart() {
  cancelGreeting();
  stopResponse(); showText(current.text);
  $('restart-dialog').showModal(); $('cancel-restart').focus();
}
$('restart').addEventListener('click', askToRestart);
$('cancel-restart').addEventListener('click', () => $('restart-dialog').close());
$('confirm-restart').addEventListener('click', () => {
  stopResponse(); journey.reset(); current=journey.current;
  questionPlaces.clear();
  updateSound();
  $('history').replaceChildren();
  $('restart-dialog').close();
  showText(current.text); renderChoices({ focus: true });
  play({ focus: true });
  remember();
});
let numberTimer;
function cancelNumberShortcut() {
  clearTimeout(numberTimer); numberTimer = undefined;
}
document.addEventListener('pointerdown', cancelNumberShortcut);
document.addEventListener('keydown',event=>{
  const prefix = numberTimer !== undefined;
  cancelNumberShortcut();
  if ($('review-dialog').open || $('restart-dialog').open || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (event.key === 'Escape') { cancelGreeting(); stopResponse(); showText(current.text); return; }
  if (!/^\d$/.test(event.key) || heldResponse.active) return;
  const items = journey.menuChoices;
  const n = Number((prefix ? '1' : '') + event.key);
  if (!prefix && n === 1 && items.length >= 10) {
    event.preventDefault();
    numberTimer = setTimeout(()=>{ cancelNumberShortcut(); choose(items[0]); }, 650);
  } else if (items[n-1]) {
    event.preventDefault(); choose(items[n-1]);
  }
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){cancelNumberShortcut();cancelGreeting();stopResponse();portrait.suspend();garden.freeze(true);showText(current.text);}
  else {portrait.start();updateMotion();greeting.start();}
});
window.addEventListener('pagehide',()=>{stopResponse();portrait.suspend();garden.freeze(true);});
window.addEventListener('pageshow',event=>{if(event.persisted){portrait.start();updateMotion();}});
heldResponse = new HeldResponse({
  hold: active => {
    document.body.classList.toggle('held-gaze', active);
    $('question-list').hidden = active;
    updateMotion();
  },
  waiting: active => {
    $('response-scroll').setAttribute('aria-busy', String(active));
    if (active) { $('status').textContent=''; $('stop').disabled=false; }
  },
  reveal: text => {
    showText(text);
    if (!text) return;
    // Focus and live announcement are mutually exclusive. Never steal focus back
    // from a visitor who moved to a control during the silence.
    if (document.activeElement === $('response-scroll')) focusAnswer();
    else $('status').textContent = text;
  },
  speak: (text, options) => narrator.play(text, options),
  done: () => { $('stop').disabled=true; }
});
showText(current.text);renderChoices();updateSound();portrait.start();updateMotion();
$('status').textContent = journey.history.length ? 'Your place is remembered. Select a question or Replay.' : 'Select a question or Replay to hear the serpent.';
if (!document.hidden) greeting.start();

