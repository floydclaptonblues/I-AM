import test from 'node:test';
import assert from 'node:assert/strict';
import { dialogues, gardenStory, DialogueJourney, subjects, subjectQuestions, questionLabel } from '../dialogue.js';
test('each sentence in the Garden narration comes from one of the six original Garden exchanges',()=>{
  const sources=['garden','came-garden','test','others','paradise','return'].map(id=>dialogues.find(d=>d.id===id).text);
  const lines=gardenStory.text.match(/[^.!?]+[.!?]/g).map(s=>s.trim());
  assert.ok(lines.every(line=>sources.some(s=>s.includes(line))));
  assert.ok(sources.every(s=>lines.some(line=>s.includes(line))));
});

test('hands and work remain contiguous before the comic detour',()=>{
  const ids=subjects.find(s=>s.id==='humanity').questions;
  assert.deepEqual(ids.slice(ids.indexOf('hands'),ids.indexOf('upright-curse')),
    ['hands','purpose','work','kept-promise','free','hurry']);
});

test('revised exchanges can be asked first and previous question labels still restore',()=>{
  const god=subjectQuestions('god').find(q=>q.id==='questioned-father');
  assert.equal(questionLabel(god),'Did you question God before we did?');
  assert.ok(!god.text.includes('I said'));
  const challenge=subjectQuestions('serpent').find(q=>q.id==='enjoyed-suffering');
  assert.equal(questionLabel(challenge),'You say you don’t enjoy evil. Then why did you enjoy our suffering?');
  for(const [section,entry] of [['god',god],['serpent',challenge]]) {
    const j=new DialogueJourney();j.selectSubject(section);
    assert.ok(j.choose(entry.id));
    const restored=new DialogueJourney();assert.ok(restored.restore(j.snapshot()));
    assert.deepEqual(restored.transcript,j.transcript);
  }
  for(const alias of ['first-to-question-god','suffering-and-evil','father-before-human-questions','pleasure-in-suffering']) {
    const restored=new DialogueJourney();
    const id=alias.includes('god') || alias.includes('father') ? 'questioned-father' : 'enjoyed-suffering';
    assert.ok(restored.restore({trail:['opening',id],history:[alias]}));
  }
});
test('old sessions retain other answers and omit the retired solitude exchange and its alias',()=>{
  for(const key of ['memory','alone-with-me']){
    const j=new DialogueJourney();
    assert.ok(j.restore({trail:['opening','identity','memory'],history:['identity',key]}));
    assert.equal(j.current.id,'identity');assert.deepEqual(j.history,['identity']);
    j.selectSubject('serpent'); assert.ok(!j.menuChoices.some(entry=>entry.id==='memory'));
  }
  const j=new DialogueJourney();
  assert.ok(j.restore({trail:['opening','garden','test'],history:['garden','test'],subject:'universe',browsing:true}));
  assert.equal(j.current.id,'test');assert.equal(j.menuChoices.length,16);
});
