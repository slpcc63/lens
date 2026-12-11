'use strict';
// 2.2: profile type, visiting and photo (record fields are unverified guesses).
const {test} = require('node:test');
const assert = require('node:assert/strict');
const c = require('../src/core.cjs')();

test('accountPatch reads explicit booleans and type strings only', () => {
  assert.deepEqual(c.accountPatch({isVerified:true}), {ptype:'verified'});
  assert.deepEqual(c.accountPatch({data:{isAnonymous:true}}), {ptype:'anonymous'});
  assert.deepEqual(c.accountPatch({verified:false,anonymous:false}), {ptype:'registered'});
  assert.deepEqual(c.accountPatch({accountType:'Anonymous'}), {ptype:'anonymous'});
  assert.deepEqual(c.accountPatch({verified:'yes'}), {});
  assert.deepEqual(c.accountPatch({isTraveling:true,hasPhoto:false}), {visiting:true,photo:false});
  assert.deepEqual(c.accountPatch({profileImage:null}), {photo:false});
  assert.deepEqual(c.accountPatch({profileImage:'https://x/y.jpg'}), {photo:true});
});
test('pinSignals: globe, mask, check, host, placeholder', () => {
  assert.equal(c.pinSignals(['icon-globe']).visiting, true);
  assert.equal(c.pinSignals(['anonymous']).anonymous, true);
  assert.equal(c.pinSignals(['verifiedbadge']).verified, true);
  assert.equal(c.pinSignals(['host-icon']).host, true);
  assert.equal(c.pinSignals(['default-avatar.png']).noPhoto, true);
  assert.deepEqual(c.pinSignals(['marker-container','user']), {});
});
test('rule values: unknown is null, never a mismatch', () => {
  assert.equal(c.ruleValue({}, 'ptype:verified'), null);
  assert.equal(c.ruleValue({ptype:'verified'}, 'ptype:verified'), true);
  assert.equal(c.ruleValue({visiting:false}, 'visiting:no'), true);
  assert.equal(c.ruleValue({photo:true}, 'photo:no'), false);
  assert.equal(c.ruleValue({}, 'photo:yes'), null);
  const groups = c.sanitizeRuleGroups({filters:[{condition:'has',attribute:'ptype:anonymous'},{condition:'has',attribute:'visiting:yes'},{condition:'has',attribute:'photo:bogus'}]});
  assert.deepEqual(groups.filters.map(r => r.attribute), ['ptype:anonymous','visiting:yes']);
});
test('Top/Bottom scoring: a multi-choice group is one point', () => {
  const rules = [{condition:'has',attribute:'body:slim'},{condition:'has',attribute:'body:athletic'},{condition:'has',attribute:'position:top'}];
  const s = c.scoreRules({body:'athletic',position:'top'}, rules);
  assert.equal(s.total, 2); assert.equal(s.matched, 2);
});
