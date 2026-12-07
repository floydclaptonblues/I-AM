import test from 'node:test';
import assert from 'node:assert/strict';
import { dialogues, contradictions } from '../dialogue.js';
import { sentencePause, defaultPacing } from '../speech.js';
import { sentenceRanges } from '../answer.js';
import { loadSession, saveSession } from '../session.js';

test('the God exchange stands alone and the other two reactions are retained', () => {
  assert.equal(dialogues.length,61);
  assert.deepEqual(contradictions.map(d=>d.text), [
    'Yes. I asked what existed before my light. He never answered. When you began asking why, I recognized the sound.',
    'I wondered when you would notice.',
    'Alone is not the absence of others. It is the absence of anyone who can see you.'
  ]);
});

test('pacing distinguishes ordinary and rhetorical transitions and accepts explicit pauses', () => {
  assert.equal(sentencePause('First.','Second.',0),300);
  assert.equal(sentencePause('Why?','Because.',0),650);
  assert.equal(sentencePause('First.','Yet I waited.',0),650);
  assert.equal(sentencePause('First.','Second.',0,defaultPacing,{0:1200}),1200);
  assert.equal(sentencePause('First.','Second.',0,{ordinary:400,rhetorical:800}),400);
  assert.equal(sentencePause('First.','Second.',0,defaultPacing,{0:Infinity}),300);
});

test('sentence offsets retain the entire original response including whitespace', () => {
  const text='I waited.  You returned?\nI remain.';
  assert.deepEqual(sentenceRanges(text),[{text:'I waited.',start:0},{text:'You returned?',start:11},{text:'I remain.',start:25}]);
});
