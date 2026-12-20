import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';
import {mkdirSync, mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';

// The engine uses bundler-style extensionless imports, so bundle the real
// module once and exercise the actual parser, not a copy of its regexes.
const cacheDir = new URL('../node_modules/.cache/', import.meta.url).pathname;
mkdirSync(cacheDir, {recursive: true});
const bundlePath = join(mkdtempSync(join(cacheDir, 'refigho-engine-')), 'assistantEngine.cjs');
await build({
  entryPoints: [new URL('../src/services/assistantEngine.ts', import.meta.url).pathname],
  outfile: bundlePath,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  packages: 'external',
  plugins: [{
    name: 'stub-browser-deps',
    setup(build) {
      build.onResolve({filter: /^(firebase|@capacitor)/}, (args) => ({path: args.path, namespace: 'stub'}));
      build.onLoad({filter: /.*/, namespace: 'stub'}, () => ({
        contents: `
          const anyFn = () => ({});
          module.exports = {
            Capacitor: {isNativePlatform: () => false, getPlatform: () => 'web'},
            registerPlugin: () => new Proxy({}, {get: () => async () => ({})}),
            initializeApp: anyFn, getAuth: anyFn, getFirestore: anyFn,
            onAuthStateChanged: anyFn, signInAnonymously: anyFn,
            doc: anyFn, getDoc: anyFn, setDoc: anyFn, updateDoc: anyFn,
            collection: anyFn, query: anyFn, where: anyFn, onSnapshot: anyFn,
            serverTimestamp: anyFn, addDoc: anyFn, deleteDoc: anyFn,
            orderBy: anyFn, limit: anyFn, getDocs: anyFn,
            GoogleAuthProvider: anyFn, signInWithPopup: anyFn, signOut: anyFn,
            persistentLocalCache: anyFn, initializeFirestore: anyFn,
            memoryLocalCache: anyFn, connectFirestoreEmulator: anyFn,
          };`,
        loader: 'js',
      }));
    },
  }],
  define: {'import.meta.env': '{}'},
  logLevel: 'silent',
});
const {parseOfflineAssistantCommand} = await import(pathToFileURL(bundlePath).href);
type PendingAssistantIntent = any;

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const contacts = [
  {name: 'خانومی', phone: '09123456789', persianPhonetic: 'خانومی'},
  {name: 'علی', phone: '09351234567', persianPhonetic: 'علی'},
] as any[];

function ctx(pendingIntent: PendingAssistantIntent | null = null) {
  return {
    settings: {myName: 'بهمن', partnerName: 'زری', assistantName: 'رفیق'} as any,
    deviceOwner: 'me' as any,
    isOnline: true,
    syncedContacts: contacts,
    callers: [],
    morningMessage: {title: '', message: '', affirmation: ''} as any,
    pendingIntent,
  };
}

const smsPending: PendingAssistantIntent = {
  type: 'awaiting_sms_confirmation', targetName: 'خانومی', targetPhone: '09123456789', smsBody: 'دارم میام خونه',
};
const callPending: PendingAssistantIntent = {
  type: 'awaiting_call_confirmation', targetName: 'خانومی', targetPhone: '09123456789',
};

describe('hands-free SMS/call with spoken confirmation (owner model)', () => {
  it('«به خانومی پیام بده» asks the text and reads name+number short', () => {
    const r = parseOfflineAssistantCommand('به خانومی پیام بده', ctx())!;
    assert.equal(r.action, 'ask_sms_body');
    assert.equal(r.targetPhone, '09123456789');
    assert.match(r.replyText, /خانومی، شماره ۰۹۱۲ ۳۴۵ ۶۷۸۹/);
    assert.match(r.replyText, /متن پیام چی باشه/);
  });

  it('the dictated text is staged and read back, never sent yet', () => {
    const r = parseOfflineAssistantCommand('بگو دارم میام خونه', ctx({
      type: 'awaiting_sms_body', targetName: 'خانومی', targetPhone: '09123456789',
    }))!;
    assert.equal(r.action, 'send_sms');
    assert.equal(r.confirmationStage, 'sms');
    assert.equal(r.confirmedExecution, undefined);
    assert.match(r.replyText, /خانومی، شماره ۰۹۱۲ ۳۴۵ ۶۷۸۹، متن «دارم میام خونه»/);
    assert.match(r.replyText, /آره همین شماره‌ست/);
  });

  it('«آره همین شماره‌ست» confirms and Refigho itself sends', () => {
    for (const yes of ['آره همین شماره‌ست', 'اره همین شماره ست', 'همینه بفرست', 'درسته بفرستش', 'بله']) {
      const r = parseOfflineAssistantCommand(yes, ctx(smsPending))!;
      assert.equal(r.action, 'send_sms', yes);
      assert.equal(r.confirmedExecution, true, yes);
      assert.equal(r.targetPhone, '09123456789', yes);
      assert.equal(r.smsBody, 'دارم میام خونه', yes);
    }
  });

  it('call: staged read-back, then the spoken yes places the call itself', () => {
    const staged = parseOfflineAssistantCommand('به خانومی زنگ بزن', ctx())!;
    assert.equal(staged.action, 'make_call');
    assert.equal(staged.confirmationStage, 'call');
    assert.match(staged.replyText, /آره همین شماره‌ست تا خودم تماس بگیرم/);
    const yes = parseOfflineAssistantCommand('آره همین شماره‌ست', ctx(callPending))!;
    assert.equal(yes.confirmedExecution, true);
    assert.match(yes.replyText, /خودم تماس می‌گیرم/);
  });

  it('rejection keeps the pending item and asks for the correction', () => {
    for (const no of ['نه', 'شماره اشتباهه', 'همین نیست']) {
      const r = parseOfflineAssistantCommand(no, ctx(smsPending))!;
      assert.equal(r.action, 'answer', no);
      assert.equal(r.keepPendingIntent, true, no);
      assert.match(r.replyText, /نفرستادم/, no);
    }
  });

  it('correcting the number by voice re-stages and re-reads, no send', () => {
    const r = parseOfflineAssistantCommand('شماره‌اش اینه ۰۹۳۵۱۲۳۴۵۶۷', ctx(smsPending))!;
    assert.equal(r.action, 'send_sms');
    assert.equal(r.confirmationStage, 'sms');
    assert.equal(r.confirmedExecution, undefined);
    assert.equal(r.targetPhone, '09351234567');
    assert.match(r.replyText, /۰۹۳۵ ۱۲۳ ۴۵۶۷/);
    const words = parseOfflineAssistantCommand('شماره درست صفر نه سه پنج یک دو سه چهار پنج شش هفت', ctx(callPending))!;
    assert.equal(words.targetPhone, '09351234567');
    assert.equal(words.confirmationStage, 'call');
  });

  it('correcting the text or recipient by voice re-stages for a fresh yes', () => {
    const text = parseOfflineAssistantCommand('متن رو عوض کن بگو دیر می‌رسم', ctx(smsPending))!;
    assert.equal(text.smsBody, 'دیر می‌رسم');
    assert.equal(text.confirmationStage, 'sms');
    assert.equal(text.confirmedExecution, undefined);
    const person = parseOfflineAssistantCommand('نه به علی بفرست', ctx(smsPending))!;
    assert.equal(person.targetName, 'علی');
    assert.equal(person.targetPhone, '09351234567');
    assert.equal(person.smsBody, 'دارم میام خونه');
    assert.equal(person.confirmationStage, 'sms');
  });

  it('an unclear answer never sends and never drops the confirmation', () => {
    const r = parseOfflineAssistantCommand('چی گفتی', ctx(smsPending))!;
    assert.equal(r.action, 'answer');
    assert.equal(r.keepPendingIntent, true);
    assert.match(r.replyText, /هنوز نفرستادم/);
  });

  it('cancel still cancels outright', () => {
    const r = parseOfflineAssistantCommand('لغو کن', ctx(smsPending))!;
    assert.equal(r.action, 'answer');
    assert.equal(r.keepPendingIntent, undefined);
    assert.match(r.replyText, /لغو شد/);
  });

  it('view executes only on confirmedExecution and auto-listens for the yes', () => {
    const view = read('src/components/AssistantView.tsx');
    assert.match(view, /confirmed: result\.confirmedExecution === true/);
    assert.match(view, /!result\.confirmationStage/);
    assert.match(view, /listenOnceRef\.current\?\.\(true\)/);
    assert.match(view, /آره همین شماره‌ست» تا خودم بفرستم/);
    const engine = read('src/services/assistantEngine.ts');
    assert.match(engine, /delete result\.confirmedExecution/);
  });
});
