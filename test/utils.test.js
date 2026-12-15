const test=require('node:test');const assert=require('node:assert/strict');const {parseHexColor,pickWinners,safeChannelName}=require('../src/utils');
test('parseHexColor accepts six digit hex',()=>{assert.equal(parseHexColor('#5865F2'),0x5865F2);assert.equal(parseHexColor('00ff00'),0x00FF00);});
test('parseHexColor rejects malformed colors',()=>{assert.equal(parseHexColor('#fff'),null);assert.equal(parseHexColor('blue'),null);});
test('pickWinners returns unique participants within count',()=>{const result=pickWinners(['a','b','a','c'],2,()=>0);assert.equal(result.length,2);assert.equal(new Set(result).size,2);});
test('pickWinners handles empty entries and invalid count',()=>{assert.deepEqual(pickWinners([],3),[]);assert.deepEqual(pickWinners(['a'],-1),[]);});
test('safeChannelName sanitizes and falls back',()=>{assert.equal(safeChannelName('Ali Test!!'),'ali-test');assert.equal(safeChannelName('!!!'),'member');});
