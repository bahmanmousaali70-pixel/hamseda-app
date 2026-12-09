#!/usr/bin/env node
'use strict';

// Run from functions/: GOOGLE_APPLICATION_CREDENTIALS=/secure/service-account.json node export-sponsor-data.js [output.json]
// The credential file must remain outside the repository and must never be uploaded to chat.
const fs = require('node:fs');
const path = require('node:path');
const admin = require('firebase-admin');

function normalize(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, child] of Object.entries(value)) out[key] = normalize(child);
    return out;
  }
  return value;
}

async function main() {
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    throw new Error('Set GOOGLE_APPLICATION_CREDENTIALS to a service-account JSON file outside the repository.');
  }
  admin.initializeApp({credential: admin.credential.applicationDefault()});
  const db = admin.firestore();
  const [adsSnap, ordersSnap, placementsSnap] = await Promise.all([
    db.collection('sponsorAds').get(),
    db.collection('myketCampaignOrders').get(),
    db.doc('sponsorSettings/placements').get(),
  ]);
  const payload = {
    format: 'refigho-sponsor-firestore-export-v1',
    exportedAt: new Date().toISOString(),
    sourceProjectId: admin.app().options.projectId || process.env.GCLOUD_PROJECT || '',
    sponsorAds: adsSnap.docs.map((doc) => ({id: doc.id, ...normalize(doc.data())})),
    sponsorSettings: {placements: placementsSnap.exists ? normalize(placementsSnap.data()) : null},
    myketCampaignOrders: ordersSnap.docs.map((doc) => ({id: doc.id, ...normalize(doc.data())})),
    sponsorPricing: null,
    notes: ['Pricing was stored in the admin device localStorage in the inspected app version; export it separately from the admin device before migration.'],
  };
  const output = path.resolve(process.argv[2] || 'sponsor-firestore-export.json');
  fs.writeFileSync(output, JSON.stringify(payload, null, 2), {encoding: 'utf8', mode: 0o600});
  console.log(JSON.stringify({output, ads: payload.sponsorAds.length, orders: payload.myketCampaignOrders.length, placements: Boolean(payload.sponsorSettings.placements)}));
  await admin.app().delete();
}

main().catch((error) => { console.error(error.message || error); process.exitCode = 1; });
