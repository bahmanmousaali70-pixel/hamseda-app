import assert from 'node:assert/strict';
import test from 'node:test';
import {extractMemoryCommand} from '../src/services/assistantMemory.ts';
test('memory commands',()=>{
 assert.deepEqual(extractMemoryCommand('یادت باشه که قهوه دوست دارم'),{kind:'remember',text:'قهوه دوست دارم'});
 assert.equal(extractMemoryCommand('چی یادته؟')?.kind,'list');
 assert.equal(extractMemoryCommand('فراموش کن قهوه')?.kind,'forget');
 assert.equal(extractMemoryCommand('اینستاگرام رو باز کن'),null);
});
