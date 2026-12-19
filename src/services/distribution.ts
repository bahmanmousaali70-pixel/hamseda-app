// Distribution channel is fixed at build time. The Myket build must not offer
// direct APK/web-bundle updates or rewarded follow/join missions for external
// social channels; updates for that build go through the app's Myket page.
export const IS_MYKET_BUILD = import.meta.env?.VITE_DISTRIBUTION === 'myket';

export const MYKET_APP_URL = 'https://myket.ir/app/com.refigho.app';
export const MYKET_APP_INTENT_URL = 'myket://details?id=com.refigho.app';
