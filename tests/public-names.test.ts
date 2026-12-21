import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('public build names', () => {
  it('defaults are generic, not personal names', () => {
    const app = read('src/App.tsx');
    assert.match(app, /myName: 'من'/);
    assert.match(app, /partnerName: 'همراه'/);
    assert.match(app, /assistantName: 'رفیقو'/);
  });

  it('visible backup, download and contact strings carry no personal names', () => {
    const visible = [
      'src/components/SyncSettingsView.tsx',
      'src/components/SponsorTariffView.tsx',
      'src/components/SponsorAdminPanel.tsx',
      'src/services/sponsorAdsService.ts',
      'public/privacy-policy.html',
      'public/delete-account.html',
      'android/app/src/main/java/com/hamseda/app/RoozhayeNativePlugin.java',
    ].map(read).join('\n');
    assert.doesNotMatch(visible, /man-o-zari|ManOZari|bahman\.mousaali|bahman-mousaali/);
    assert.match(visible, /refigho-backup-/);
    assert.match(visible, /Download\/Refigho/);
  });

  it('sample sender and sample texts are neutral, not personal', () => {
    const caller = read('src/components/CallerAnnouncerView.tsx');
    assert.match(caller, /useState\('علی رضایی'\)/);
    assert.doesNotMatch(caller, /partnerOther|زری جان|سلام عزیزم/);
    const samples = [
      'src/components/DriveModeModal.tsx',
      'src/components/OfflineEngineLab.tsx',
      'src/components/SponsorAdminPanel.tsx',
    ].map(read).join('\n');
    assert.doesNotMatch(samples, /سلام عزیزم|تردلند/);
  });
});
