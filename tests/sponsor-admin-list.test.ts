import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {readFileSync} from 'node:fs';
import {
  filterSponsorAds,
  getSponsorAdDaysRemaining,
  getSponsorAdElapsedPercent,
  getSponsorAdStatus,
  sortSponsorAds,
  summarizeSponsorAds,
} from '../src/services/sponsorAdminList.ts';
import type {SponsorAdItem} from '../src/types/app.ts';

const now = 1_800_000_000_000;
const day = 86400000;
const base: SponsorAdItem = {
  id: 'a', title: 'تبلیغ', description: 'توضیح', imageUrl: '', linkUrl: 'https://example.com',
  rewardCoins: 0, durationSeconds: 10, active: true, impressions: 0, clicks: 0, createdByUid: 'admin',
};
const live = {...base, id: 'live', title: 'عینک امیر', brandLabel: 'امیر', createdAt: now - 4 * day, expiresAt: now + 10 * day, impressions: 1000, clicks: 50, priority: 8};
const pending = {...base, id: 'pending', title: 'کافه سرو', active: false, createdAt: now - 2 * day, expiresAt: now + 5 * day, impressions: 100, clicks: 2, priority: 3};
const finished = {...base, id: 'finished', title: 'شهر چاپ', createdAt: now - 40 * day, expiresAt: now - 10 * day, impressions: 5000, clicks: 300, priority: 10};
const ads = [pending, finished, live];

describe('sponsor admin list', () => {
  it('classifies live, pending and finished ads', () => {
    assert.equal(getSponsorAdStatus(live, now), 'live');
    assert.equal(getSponsorAdStatus(pending, now), 'pending');
    assert.equal(getSponsorAdStatus(finished, now), 'finished');
    assert.equal(getSponsorAdStatus({...live, linkUrl: ''}, now), 'pending');
  });
  it('searches title and brand and filters by status', () => {
    assert.deepEqual(filterSponsorAds(ads, 'all', 'امیر', now).map((a) => a.id), ['live']);
    assert.deepEqual(filterSponsorAds(ads, 'finished', '', now).map((a) => a.id), ['finished']);
    assert.deepEqual(filterSponsorAds(ads, 'live', 'کافه', now), []);
  });
  it('sorts by newest, ending soon, clicks and priority', () => {
    assert.deepEqual(sortSponsorAds(ads, 'newest').map((a) => a.id), ['pending', 'live', 'finished']);
    assert.deepEqual(sortSponsorAds(ads, 'endingSoon').map((a) => a.id), ['finished', 'pending', 'live']);
    assert.deepEqual(sortSponsorAds(ads, 'mostClicks').map((a) => a.id), ['finished', 'live', 'pending']);
    assert.deepEqual(sortSponsorAds(ads, 'priority').map((a) => a.id), ['finished', 'live', 'pending']);
  });
  it('summarizes counts, impressions, clicks and CTR', () => {
    const s = summarizeSponsorAds(ads, now);
    assert.deepEqual(
      {total: s.total, live: s.live, pending: s.pending, finished: s.finished, impressions: s.impressions, clicks: s.clicks},
      {total: 3, live: 1, pending: 1, finished: 1, impressions: 6100, clicks: 352}
    );
    assert.equal(s.ctrPercent, 5.8);
  });
  it('computes days remaining and elapsed percent', () => {
    assert.equal(getSponsorAdDaysRemaining(live, now), 10);
    assert.equal(getSponsorAdDaysRemaining({...live, expiresAt: 0}, now), null);
    assert.equal(getSponsorAdElapsedPercent(live, now), 29);
    assert.equal(getSponsorAdElapsedPercent(finished, now), 100);
  });
  it('panel exposes search, status tabs, sort and quick toggle', () => {
    const panel = readFileSync('src/components/SponsorAdminPanel.tsx', 'utf8');
    assert.ok(panel.includes('جستجو در عنوان، برند یا لینک تبلیغ'));
    assert.ok(panel.includes("label: 'در انتظار'"));
    assert.ok(panel.includes('نزدیک‌ترین پایان'));
    assert.ok(panel.includes('aria-label={ad.active'));
    assert.ok(panel.includes('پیش‌نمایش کاربر'));
    assert.ok(panel.includes('مجموع نمایش'));
  });
});
