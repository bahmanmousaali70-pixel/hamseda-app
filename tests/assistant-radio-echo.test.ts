import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {extractRadioStationQuery, isEchoOfAssistant} from '../src/utils/assistantText.ts';

describe('radio command', () => {
  it('extracts only the station name', () => {
    assert.equal(extractRadioStationQuery('رادیو جوان رو باز کن'), 'جوان');
    assert.equal(extractRadioStationQuery('رادیو جوان و برم خونه'), 'جوان');
    assert.equal(extractRadioStationQuery('رادیو آوا بذار'), 'اوا');
    assert.equal(extractRadioStationQuery('رادیو نماهنگ رو پخش کن'), 'نماهنگ');
    assert.equal(extractRadioStationQuery('رادیو رو باز کن'), 'iran');
  });
});

describe('echo filter', () => {
  it('ignores the assistant own voice', () => {
    const reply = 'علی جهانبخش زاده یک فروردین معروف به بابک جهانبخش آهنگساز و خواننده ایرانی است';
    assert.equal(isEchoOfAssistant(reply, [reply]), true);
    assert.equal(isEchoOfAssistant('باشه یه لحظه صبر کن برم درخواستت رو انجام بدم بیام', []), true);
    assert.equal(isEchoOfAssistant('رادیو جوان رو باز کن', [reply]), false);
    assert.equal(isEchoOfAssistant('فردا ساعت هفت بیدارم کن', [reply]), false);
  });
});
