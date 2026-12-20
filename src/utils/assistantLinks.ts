import {normalizeAssistantText} from './deviceIdentity.ts';

/**
 * «بگو، پیدا کن، مطمئن شو، باز کن» — open a chat / channel / group / page /
 * website by the NAME the user says, not by an id they have to hunt down.
 *
 * - An exact @username the user gives opens directly through the official
 *   deep link of Telegram / Bale / Eitaa / Rubika / Instagram.
 * - A name only («اینستاگرام پیج سیاوش قمیشی رو باز کن») is searched by
 *   Refigho itself; the official/verified result must win over fan pages
 *   and look-alikes, and when the evidence is not clear the user is asked
 *   to pick between a few short options. A guessed or wrong page is never
 *   opened, and the user is never sent off to find the id themselves.
 * - Plain intents only (ACTION_VIEW deep links): no accessibility service and no
 *   dangerous permission, so the Myket build is equally safe.
 */

export type LinkPlatform = 'telegram' | 'bale' | 'eitaa' | 'rubika' | 'instagram';

export interface LinkIntent {
  kind: 'messenger' | 'website' | 'google_search';
  platform?: LinkPlatform;
  platformLabel?: string;
  /** چت / کانال / گروه / پیج / سایت */
  targetKind: string;
  /** The name the user said, when no exact id was given. */
  name?: string;
  username?: string;
  /** Ready-to-open official deep link / site / Google search URL. */
  url?: string;
  /** Name only: Refigho must search and verify before opening anything. */
  needsSearch?: boolean;
  query?: string;
  /** Honest final-tap note (follow / send DM stays with the user). */
  note?: string;
}

interface PlatformSpec {
  id: LinkPlatform;
  label: string;
  aliases: string[];
  base: string;
  site: string;
  minUsername: number;
}

const PLATFORMS: PlatformSpec[] = [
  {id: 'telegram', label: 'تلگرام', aliases: ['تلگرام', 'telegram'], base: 'https://t.me/', site: 't.me', minUsername: 5},
  {id: 'bale', label: 'بله', aliases: ['بله', 'ble'], base: 'https://ble.ir/', site: 'ble.ir', minUsername: 5},
  {id: 'eitaa', label: 'ایتا', aliases: ['ایتا', 'eitaa'], base: 'https://eitaa.com/', site: 'eitaa.com', minUsername: 5},
  {id: 'rubika', label: 'روبیکا', aliases: ['روبیکا', 'rubika'], base: 'https://rubika.ir/', site: 'rubika.ir', minUsername: 5},
  {id: 'instagram', label: 'اینستاگرام', aliases: ['اینستاگرام', 'اینستا', 'instagram', 'insta'], base: 'https://www.instagram.com/', site: 'instagram.com', minUsername: 1},
];

export function platformSpec(id: LinkPlatform): PlatformSpec {
  return PLATFORMS.find((p) => p.id === id)!;
}

export function officialDeepLink(platform: LinkPlatform, username: string): string {
  const clean = username.replace(/^@/, '').trim();
  return platform === 'instagram'
    ? `https://www.instagram.com/${clean}/`
    : `${platformSpec(platform).base}${clean}`;
}

const OPEN_VERB = /(باز\s*(?:کن|بکن|ش\s*کن)|بازش\s*کن|برو\s+(?:تو|توی|داخل|به)|بیار\s*بالا|نشون\s*بده|نشان\s*بده|دنبال\s*کن|فالو\s*کن|دایرکت\s*(?:بده|بفرست))/;
const TARGET_KIND = /(چت|گفتگو|گفت‌وگو|کانال|گروه|پیج|صفحه|پروفایل|اکانت|حساب)/;

function cleanName(raw: string): string {
  return raw
    .replace(/^(لطفاً|لطفا|میشه|می‌شه|رفیقو|رفیق|همصدا)\s+/i, '')
    .replace(/\s+(لطفاً|لطفا|مرسی|ممنون)$/i, '')
    .replace(/[؟?!.,،؛:«»"']+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A latin token that can be a public username on the platform. */
function asUsername(token: string, platform: LinkPlatform): string | null {
  const clean = token.replace(/^@/, '').trim();
  if (platform === 'instagram') {
    return /^[A-Za-z0-9](?:[A-Za-z0-9._]{0,28}[A-Za-z0-9_])?$/.test(clean) && !clean.includes('..')
      ? clean
      : null;
  }
  const spec = platformSpec(platform);
  return new RegExp(`^[A-Za-z][A-Za-z0-9_]{${spec.minUsername - 1},31}$`).test(clean) ? clean : null;
}

/**
 * Detect «چت/کانال/گروه/پیج X رو تو تلگرام/بله/ایتا/روبیکا/اینستاگرام باز کن»
 * and the reversed «اینستاگرام پیج X رو باز بکن». A bare «تلگرام رو باز کن»
 * (open the app) and message-sending («به محمد تو تلگرام پیام بده») are NOT
 * matched. «بله» alone means "yes", so Bale needs a chat/channel/group/page
 * word or an explicit «تو/در بله» around it.
 */
export function detectMessengerLinkCommand(raw: string): LinkIntent | null {
  const text = raw.trim();
  if (!text || !OPEN_VERB.test(text)) return null;
  const norm = normalizeAssistantText(text);

  // Instagram Direct: «دایرکت اینستاگرام رو باز کن» opens the inbox;
  // «دایرکت سیاوش قمیشی رو باز کن» finds the page first. Sending the
  // message itself is the user's final tap inside Instagram.
  if (/دایرکت/.test(text) && (/(اینستاگرام|اینستا|instagram)/.test(norm) || !/(تلگرام|بله|ایتا|روبیکا)/.test(norm))) {
    let rest = ` ${text} `
      .replace(/دایرکت/g, ' ')
      .replace(/(اینستاگرام|اینستا|instagram)/gi, ' ')
      .replace(/(پیج|صفحه|پروفایل)/g, ' ')
      .replace(/(باز\s*(?:کن|بکن|ش\s*کن)|بازش\s*کن|برو\s+(?:تو|توی|داخل|به)|دایرکت\s*(?:بده|بفرست)|بده|بفرست)/g, ' ')
      .replace(/(^|\s)(رو|را|تو|توی|در|به|لطفاً|لطفا|رفیقو|رفیق)(?=\s|$)/g, ' ');
    const who = cleanName(rest);
    const note = 'ارسال پیام داخل اینستاگرام با خودته';
    if (!who) {
      return {kind: 'messenger', platform: 'instagram', platformLabel: 'اینستاگرام', targetKind: 'دایرکت', url: 'https://www.instagram.com/direct/inbox/', note};
    }
    const at = who.match(/@?([A-Za-z0-9._]+)/);
    if (/^[A-Za-z0-9._@]+$/.test(who) && at && asUsername(at[1], 'instagram')) {
      const username = asUsername(at[1], 'instagram')!;
      return {kind: 'messenger', platform: 'instagram', platformLabel: 'اینستاگرام', targetKind: 'دایرکت', username, url: officialDeepLink('instagram', username), note};
    }
    return {kind: 'messenger', platform: 'instagram', platformLabel: 'اینستاگرام', targetKind: 'دایرکت', name: who, needsSearch: true, note};
  }

  let spec: PlatformSpec | null = null;
  for (const p of PLATFORMS) {
    const hit = p.aliases.some((a) => new RegExp(`(^|\\s)${a}(\\s|$)`).test(norm));
    if (!hit) continue;
    if (p.id === 'bale' && !TARGET_KIND.test(text) && !/(تو|توی|در|داخل)\s+بله/.test(norm)) continue;
    spec = p;
    break;
  }
  if (!spec) return null;

  const followNote = /(دنبال\s*کن|فالو\s*کن)/.test(text) ? 'دنبال‌کردنش داخل اینستاگرام با خودته' : undefined;
  const kindMatch = text.match(TARGET_KIND);
  const targetKind = kindMatch ? kindMatch[1].replace('گفت‌وگو', 'گفتگو') : spec.id === 'instagram' ? 'پیج' : 'چت';
  // Without a target word, «اینستاگرام رو باز کن» is the app, not a page;
  // a named target («اینستاگرام سیاوش قمیشی رو باز کن») still counts.
  const hasKind = Boolean(kindMatch);

  // Exact @username anywhere in the sentence wins and opens directly.
  const atMatch = text.match(/@([A-Za-z0-9._]+)/);
  if (atMatch) {
    const username = asUsername(atMatch[1], spec.id);
    if (username) {
      return {
        kind: 'messenger', platform: spec.id, platformLabel: spec.label, targetKind,
        username, url: officialDeepLink(spec.id, username), note: followNote,
      };
    }
    return {kind: 'messenger', platform: spec.id, platformLabel: spec.label, targetKind, name: atMatch[1], needsSearch: true};
  }

  // Strip platform, kind, verbs and glue words; what remains is the name
  // (or a bare latin username said without @).
  let rest = ` ${text} `;
  for (const p of PLATFORMS) for (const a of p.aliases) rest = rest.replace(new RegExp(`(^|\\s)${a}(?=\\s|$)`, 'gi'), ' ');
  rest = rest
    .replace(/(چت|گفتگو|گفت‌وگو|کانال|گروه|پیج|صفحه|پروفایل|اکانت|حساب)/g, ' ')
    .replace(/(آیدی|ایدی|نام کاربری|یوزرنیم|username)/gi, ' ')
    .replace(/(باز\s*(?:کن|بکن|ش\s*کن)|بازش\s*کن|برو\s+(?:تو|توی|داخل|به)|بیار\s*بالا|نشون\s*بده|نشان\s*بده)/g, ' ')
    .replace(/(^|\s)(رو|را|تو|توی|در|داخل|به|از|برای|مال|لطفاً|لطفا|رفیقو|رفیق|همصدا)(?=\s|$)/g, ' ');
  const name = cleanName(rest);
  if (!name) return null;
  if (!hasKind && name.split(' ').length > 4) return null;

  const bareUsername = /^[A-Za-z0-9._]+$/.test(name) ? asUsername(name, spec.id) : null;
  if (bareUsername) {
    return {
      kind: 'messenger', platform: spec.id, platformLabel: spec.label, targetKind,
      username: bareUsername, url: officialDeepLink(spec.id, bareUsername), note: followNote,
    };
  }
  return {
    kind: 'messenger', platform: spec.id, platformLabel: spec.label, targetKind,
    name, needsSearch: true, note: followNote,
  };
}

/** Well-known Iranian sites the user names in Persian; anything else is
 * searched and verified, never guessed into a domain. */
const KNOWN_SITES: {aliases: string[]; label: string; url: string}[] = [
  {aliases: ['دیجی کالا', 'دیجیکالا', 'digikala'], label: 'دیجی‌کالا', url: 'https://www.digikala.com/'},
  {aliases: ['اپارات', 'aparat'], label: 'آپارات', url: 'https://www.aparat.com/'},
  {aliases: ['یوتیوب', 'youtube'], label: 'یوتیوب', url: 'https://www.youtube.com/'},
  {aliases: ['گوگل', 'google'], label: 'گوگل', url: 'https://www.google.com/'},
  {aliases: ['ویکی پدیا', 'ویکیپدیا', 'wikipedia'], label: 'ویکی‌پدیا', url: 'https://fa.wikipedia.org/'},
  {aliases: ['دیوار', 'divar'], label: 'دیوار', url: 'https://divar.ir/'},
  {aliases: ['شیپور', 'sheypoor'], label: 'شیپور', url: 'https://www.sheypoor.com/'},
  {aliases: ['اسنپ', 'snapp'], label: 'اسنپ', url: 'https://snapp.ir/'},
  {aliases: ['تپسی', 'tapsi'], label: 'تپسی', url: 'https://tapsi.ir/'},
  {aliases: ['فیلیمو', 'filimo'], label: 'فیلیمو', url: 'https://www.filimo.com/'},
  {aliases: ['نماوا', 'namava'], label: 'نماوا', url: 'https://www.namava.ir/'},
  {aliases: ['مایکت', 'myket'], label: 'مایکت', url: 'https://myket.ir/'},
  {aliases: ['کافه بازار', 'بازار', 'cafebazaar'], label: 'کافه‌بازار', url: 'https://cafebazaar.ir/'},
  {aliases: ['ترب', 'torob'], label: 'ترب', url: 'https://torob.com/'},
  {aliases: ['علی بابا', 'alibaba'], label: 'علی‌بابا', url: 'https://www.alibaba.ir/'},
  {aliases: ['جاباما', 'jabama'], label: 'جاباما', url: 'https://www.jabama.com/'},
  {aliases: ['نشان', 'neshan'], label: 'نشان', url: 'https://neshan.org/'},
  {aliases: ['بلد', 'balad'], label: 'بلد', url: 'https://balad.ir/'},
  {aliases: ['ورزش سه', 'ورزش 3', 'varzesh3'], label: 'ورزش سه', url: 'https://www.varzesh3.com/'},
  {aliases: ['تپ ان اف سی', 'tapnfc'], label: 'TapNFC', url: 'https://tapnfc.ir/'},
];

export function googleSearchUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}

/**
 * «سایت دیجی‌کالا رو باز کن» / «سایت tapnfc.ir رو باز کن» / «برو به سایت X»
 * and explicit Google search: «تو گوگل سرچ کن قیمت طلا», «گوگل کن …»,
 * «قیمت طلا رو تو گوگل جستجو کن». An unknown site name is searched and
 * verified by Refigho, never turned into a guessed domain.
 */
export function detectWebLinkCommand(raw: string): LinkIntent | null {
  const text = raw.trim();
  if (!text) return null;
  const norm = normalizeAssistantText(text);

  // Explicit Google search opens Google in the browser.
  let m = text.match(/^(.+?)\s+(?:رو|را)\s+(?:تو|توی|در)\s+گوگل\s+(?:سرچ|جستجو|جست‌وجو|جست و جو)\s*(?:کن|بکن)?$/i)
    || text.match(/(?:تو|توی|در)\s+گوگل\s+(?:سرچ|جستجو|جست‌وجو|جست و جو|بگرد)(?:\s+(?:کن|بکن))?\s*(?:درباره|راجع به|در مورد)?\s+(.+)$/i)
    || text.match(/^گوگل\s*(?:کن|بکن)\s+(.+)$/i);
  if (m?.[1]?.trim()) {
    const query = cleanName(m[1]);
    if (query) return {kind: 'google_search', targetKind: 'جستجوی گوگل', name: query, query, url: googleSearchUrl(query)};
  }

  if (!/(سایت|وب\s*سایت|وبسایت)/.test(norm) || !OPEN_VERB.test(text)) return null;

  // Explicit domain said out loud («سایت tapnfc.ir رو باز کن»).
  const domain = text.match(/\b((?:[a-z0-9-]+\.)+(?:ir|com|net|org|io|co|me|info|site|online))\b/i);
  if (domain) {
    return {kind: 'website', targetKind: 'سایت', name: domain[1].toLowerCase(), url: `https://${domain[1].toLowerCase()}/`};
  }

  let rest = ` ${text} `;
  rest = rest
    .replace(/(وب\s*سایت|وبسایت|سایت)/g, ' ')
    .replace(/(باز\s*(?:کن|بکن|ش\s*کن)|بازش\s*کن|برو\s+(?:تو|توی|داخل|به)|بیار\s*بالا)/g, ' ')
    .replace(/(^|\s)(رو|را|تو|توی|در|به|لطفاً|لطفا|رفیقو|رفیق|همصدا)(?=\s|$)/g, ' ');
  const name = cleanName(rest);
  if (!name) return null;
  const nameNorm = normalizeAssistantText(name);
  for (const site of KNOWN_SITES) {
    if (site.aliases.some((a) => normalizeAssistantText(a) === nameNorm)) {
      return {kind: 'website', targetKind: 'سایت', name: site.label, url: site.url};
    }
  }
  return {kind: 'website', targetKind: 'سایت', name, needsSearch: true};
}

export function detectLinkCommand(raw: string): LinkIntent | null {
  return detectMessengerLinkCommand(raw) || detectWebLinkCommand(raw);
}

/** Search queries Refigho itself runs to find the official target. */
export function linkSearchQueries(intent: LinkIntent): string[] {
  const name = intent.name || '';
  if (intent.kind === 'website') {
    return [`${name} سایت رسمی`, `${name} وب سایت`];
  }
  const spec = platformSpec(intent.platform!);
  const officialWord = intent.platform === 'instagram' ? 'پیج رسمی' : `${intent.targetKind} رسمی`;
  return [
    `site:${spec.site} ${name}`,
    `${name} ${officialWord} ${spec.label}`,
  ];
}

export interface LinkCandidate {
  username?: string;
  label: string;
  url: string;
  score: number;
  official: boolean;
}

const RESERVED_PATHS: Record<string, Set<string>> = {
  instagram: new Set(['p', 'reel', 'reels', 'explore', 'accounts', 'stories', 'tv', 'direct', 'about', 'developer', 'legal', 'privacy', 'terms', 'challenge', 'web']),
  telegram: new Set(['joinchat', 'addstickers', 'share', 'proxy', 's', 'iv', 'login']),
  bale: new Set(['join', 'post', 'share']),
  eitaa: new Set(['joinchat', 'join']),
  rubika: new Set(['joinc', 'joing', 'join']),
};

const OFFICIAL_MARKERS = /(رسمی|official|verified|تیک\s*(?:آبی|دار)|نشان\s*تأیید|صفحه\s*رسمی|کانال\s*رسمی)/i;
const FAN_MARKERS = /(فن\s*پیج|فن‌پیج|fan\s*page|fanpage|طرفداران|عاشقان|هواداران|غیر\s*رسمی|unofficial)/i;

/**
 * Score search results for a named target. Official/verified evidence and
 * an exact name match raise a candidate; fan-page markers sink it. The
 * caller opens the winner only when it is clearly ahead — otherwise the
 * user picks from the short list. Nothing here ever invents a username.
 */
export function scoreLinkCandidates(
  intent: LinkIntent,
  results: {title: string; url: string; snippet?: string}[],
): LinkCandidate[] {
  const nameNorm = normalizeAssistantText(intent.name || '');
  const nameTokens = nameNorm.split(' ').filter((t) => t.length >= 2);
  const byKey = new Map<string, LinkCandidate>();

  results.forEach((result, index) => {
    const haystack = `${result.title} ${result.snippet || ''}`;
    const hayNorm = normalizeAssistantText(haystack);
    let username: string | undefined;
    let url = result.url.trim();

    if (intent.kind === 'messenger' && intent.platform) {
      const spec = platformSpec(intent.platform);
      const host = spec.site.replace('.', '\\.');
      const match = url.match(new RegExp(`(?:https?://)?(?:www\\.)?${host}/@?([A-Za-z0-9._]+)`, 'i'));
      if (!match) return;
      username = match[1].replace(/\.+$/, '');
      if (RESERVED_PATHS[intent.platform]?.has(username.toLowerCase())) return;
      if (!asUsername(username, intent.platform)) return;
      url = officialDeepLink(intent.platform, username);
    } else if (intent.kind === 'website') {
      const hostMatch = url.match(/^https?:\/\/([^/]+)/i);
      if (!hostMatch) return;
      const host = hostMatch[1].toLowerCase().replace(/^www\./, '');
      if (/(google|duckduckgo|bing|wikipedia|instagram|t\.me|aparat|youtube)\./.test(host)) return;
      url = `https://${host}/`;
      username = host;
    } else {
      return;
    }

    let score = Math.max(0, 30 - index * 6);
    const official = OFFICIAL_MARKERS.test(haystack);
    if (official) score += 45;
    if (FAN_MARKERS.test(haystack) || /(^|[._])fan([._]|$)/i.test(username || '')) score -= 60;
    if (nameNorm && hayNorm.includes(nameNorm)) score += 35;
    else if (nameTokens.length && nameTokens.every((t) => hayNorm.includes(t))) score += 20;
    // A username that is exactly a name token (latin) is strong evidence.
    if (username && nameTokens.includes(username.toLowerCase())) score += 25;

    const key = (username || url).toLowerCase();
    const label = intent.kind === 'website'
      ? username!
      : `@${username}${official ? ' (رسمی)' : ''}`;
    const prev = byKey.get(key);
    if (!prev || score > prev.score) {
      byKey.set(key, {username, label, url, score, official: official || Boolean(prev?.official)});
    } else if (official && !prev.official) {
      prev.official = true;
      prev.score += 45;
      prev.label = intent.kind === 'website' ? prev.label : `@${prev.username} (رسمی)`;
    }
  });

  return [...byKey.values()].sort((a, b) => b.score - a.score).slice(0, 4);
}

/**
 * Decide from scored candidates: open only a clear winner (official, or
 * well ahead of the runner-up); otherwise hand back the short list to ask.
 */
export function decideLinkCandidate(
  candidates: LinkCandidate[],
): {open?: LinkCandidate; ask?: LinkCandidate[]} {
  if (candidates.length === 0) return {};
  const [top, second] = candidates;
  if (candidates.length === 1 && top.score >= 30) return {open: top};
  if (top.official && top.score >= 60 && (!second || top.score - second.score >= 25)) return {open: top};
  if (top.score >= 70 && (!second || top.score - second.score >= 35)) return {open: top};
  return {ask: candidates};
}
