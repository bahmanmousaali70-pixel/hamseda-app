import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('myket purchase flow', () => {
  it('forwards the payment activity result to the billing helper', () => {
    const plugin = read('android/app/src/main/java/com/hamseda/app/MyketIapPlugin.java');
    assert.match(plugin, /handleOnActivityResult/);
    assert.match(plugin, /helper\.handleActivityResult\(requestCode, resultCode, data\)/);
  });

  it('checks the product is visible to Myket before taking payment', () => {
    const iap = read('src/services/myketIap.ts');
    assert.match(iap, /queryInventory\(\{skus: \[sku\]\}\)/);
    assert.match(iap, /صفحه پرداخت باز نمی‌شود/);
    assert.match(iap, /missingWarning/);
  });

  it('buy button is not silently disabled when Myket returns no price', () => {
    const tariff = read('src/components/SponsorTariffView.tsx');
    assert.match(tariff, /disabled=\{!!buyingCampaignSku\}/);
    assert.doesNotMatch(tariff, /!campaign\.price\?\.trim\(\)/);
  });
});
