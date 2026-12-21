import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('myket purchase flow', () => {
  it('billing placeholders for Myket are defined for the SDK manifest', () => {
    const gradle = read('android/app/build.gradle');
    assert.match(gradle, /marketApplicationId: "ir\.mservices\.market"/);
    assert.match(gradle, /marketPermission: "ir\.mservices\.market\.BILLING"/);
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
  it('warning is prominent and buy error persists in the form', () => {
    const tariff = read('src/components/SponsorTariffView.tsx');
    assert.match(tariff, /role="alert"/);
    assert.match(tariff, /setBuyError\(message\)/);
    assert.match(tariff, /scrollIntoView/);
  });
  it('raw English Myket errors never reach the user', () => {
    const plugin = read('android/app/src/main/java/com/hamseda/app/MyketIapPlugin.java');
    assert.match(plugin, /friendlyMessage\(result\)/);
    assert.match(plugin, /case 6:/);
    assert.match(plugin, /محصول هنوز در پنل مایکت فعال نشده/);
    assert.doesNotMatch(plugin, /result\.getMessage\(\)/);
  });
});
