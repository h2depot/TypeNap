import test from 'node:test';
import assert from 'node:assert/strict';
import { exclusiveDocuments } from './documentTargets.js';
const story = { id: 'story', type: 'story', props: { story_name: 'A' } };
const work = { id: 'work', type: 'work', props: { access_id: 'a' } };
const docs = { a: { story_name: 'A', isEdited: true }, b: { story_name: 'A', isEdited: true }, c: { story_name: 'B', isEdited: true } };
test('closing one host retains documents accessible through the other host', () => {
    assert.deepEqual(exclusiveDocuments(work, [story, work], docs), []);
    assert.deepEqual(exclusiveDocuments(story, [story, work], docs).map(([id]) => id), ['b']);
    assert.deepEqual(exclusiveDocuments(work, [work], docs).map(([id]) => id), ['a']);
    assert.deepEqual(exclusiveDocuments(story, [story], docs).map(([id]) => id), ['a', 'b']);
});
