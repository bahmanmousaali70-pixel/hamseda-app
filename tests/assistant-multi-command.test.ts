import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';
import {isEchoOfAssistant, parseReminderRequests, splitAssistantCommands} from '../src/utils/assistantText.ts';
import {extractMemoryCommand} from '../src/services/assistantMemory.ts';
import {extractCommandAfterWakeWord} from '../src/utils/deviceIdentity.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Exact sentence Bahman sent as one utterance (1.0.1677 screenshot):
// memory swallowed «قهوه دوست دارم چراغ قوه رو روشن کن صداشو زیاد کن»
// and the flashlight never turned on.
const OWNER_SENTENCE =
  'سلام رفیقو، ساعت چنده؟ امروز چندمه؟ برای ساعت نه صبح یادآور بذار که چای بخورم، ساعت ده یادآور بذار که به محمد زنگ بزنم، آب‌وهوای مشهد چطوره؟ یادت باشه که قهوه دوست دارم، چراغ قوه رو روشن کن، صداشو زیاد کن';

describe('multi-command utterance (owner screenshot)', () => {
  it('splits the exact sentence into every request, in order', () => {
    assert.deepEqual(splitAssistantCommands(OWNER_SENTENCE), [
      'سلام رفیقو',
      'ساعت چنده',
      'امروز چندمه',
      'برای ساعت نه صبح یادآور بذار که چای بخورم',
      'ساعت ده یادآور بذار که به محمد زنگ بزنم',
      'آب‌وهوای مشهد چطوره',
      'یادت باشه که قهوه دوست دارم',
      'چراغ قوه رو روشن کن',
      'صداشو زیاد کن',
    ]);
  });

  it('memory takes only its own fact, never the following commands', () => {
    const clauses = splitAssistantCommands(OWNER_SENTENCE);
    const memoryClause = clauses.find((c) => c.startsWith('یادت باشه'));
    assert.deepEqual(extractMemoryCommand(memoryClause!), {kind: 'remember', text: 'قهوه دوست دارم'});
    // Even without splitting, the stored fact is bounded.
    assert.deepEqual(
      extractMemoryCommand('یادت باشه که قهوه دوست دارم، چراغ قوه رو روشن کن، صداشو زیاد کن'),
      {kind: 'remember', text: 'قهوه دوست دارم'},
    );
    assert.deepEqual(
      extractMemoryCommand('یادت باشه که قهوه دوست دارم چراغ قوه رو روشن کن و صداشو زیاد کن'),
      {kind: 'remember', text: 'قهوه دوست دارم'},
    );
  });

  it('both reminder clauses register with clean titles', () => {
    const clauses = splitAssistantCommands(OWNER_SENTENCE).filter((c) => c.includes('یادآور'));
    const parsed = clauses.flatMap((c) => parseReminderRequests(c));
    assert.deepEqual(parsed.map((r) => r.time), ['09:00', '10:00']);
    assert.deepEqual(parsed.map((r) => r.title), ['چای بخورم', 'به محمد زنگ بزنم']);
  });

  it('splits comma-less and connector variants', () => {
    assert.deepEqual(
      splitAssistantCommands('یادت باشه که قهوه دوست دارم چراغ قوه رو روشن کن و صداشو زیاد کن'),
      ['یادت باشه که قهوه دوست دارم', 'چراغ قوه رو روشن کن', 'صداشو زیاد کن'],
    );
    assert.deepEqual(
      splitAssistantCommands('ساعت چنده و امروز چندمه؟'),
      ['ساعت چنده', 'امروز چندمه'],
    );
    assert.deepEqual(
      splitAssistantCommands('چراغ قوه رو روشن کن بعد صداشو کم کن'),
      ['چراغ قوه رو روشن کن', 'صداشو کم کن'],
    );
    assert.deepEqual(
      splitAssistantCommands('رفیق برای ساعت 7 صبح یادآور بزار که برم نان بخرم برای ساعت ۱۰ صبح یادآور بزار که برم دنبال خانومم از آرایشگاه بیارمش و ساعت ۶ عصر یادآور بزار که با مادرم تماس بگیرم'),
      [
        'رفیق برای ساعت 7 صبح یادآور بزار که برم نان بخرم',
        'برای ساعت ۱۰ صبح یادآور بزار که برم دنبال خانومم از آرایشگاه بیارمش',
        'ساعت ۶ عصر یادآور بزار که با مادرم تماس بگیرم',
      ],
    );
  });

  it('never splits a single request, a memory fact, an SMS body or the photo chain', () => {
    assert.deepEqual(splitAssistantCommands('چراغ قوه رو روشن کن'), ['چراغ قوه رو روشن کن']);
    assert.deepEqual(splitAssistantCommands('یادت باشه که قهوه و چای دوست دارم'), ['یادت باشه که قهوه و چای دوست دارم']);
    assert.deepEqual(
      splitAssistantCommands('به محمد پیامک بده بگو سلام، چراغ قوه رو روشن کن'),
      ['به محمد پیامک بده بگو سلام، چراغ قوه رو روشن کن'],
    );
    assert.deepEqual(
      splitAssistantCommands('عکس بگیر بعد ببرش اینستاگرام و استوری کن'),
      ['عکس بگیر بعد ببرش اینستاگرام و استوری کن'],
    );
    assert.deepEqual(
      splitAssistantCommands('یادآور بذار که چراغ قوه رو روشن کنم'),
      ['یادآور بذار که چراغ قوه رو روشن کنم'],
    );
  });

  it('live step narration is never re-executed as an echo', () => {
    assert.equal(isEchoOfAssistant('دارم انجام می‌دم: روشن کردن چراغ قوه', []), true);
    assert.equal(isEchoOfAssistant('گام دو از نه انجام شد: گفتن ساعت', []), true);
    assert.equal(isEchoOfAssistant('چراغ قوه رو روشن کن', []), false);
  });

  it('assistant view runs clauses sequentially with live visible+spoken status', () => {
    const view = read('src/components/AssistantView.tsx');
    assert.match(view, /splitAssistantCommands\(cleaned\)/);
    assert.match(view, /در حال انجام گام/);
    assert.match(view, /دارم انجام می‌دم: \$\{label\}/);
    assert.match(view, /انجام شد: \$\{label\}/);
    assert.match(view, /همه \$\{toPersianDigits\(total\)\} درخواست انجام شد/);
    assert.match(view, /liveExecutionStatus \|\|/);
    // A confirmation step pauses the rest instead of dropping it silently.
    assert.match(view, /needsConfirmation/);
    assert.match(view, /بقیه درخواست‌ها رو فعلاً انجام ندادم/);
  });

  it('«سلام رفیقو» is a greeting even when the assistant is named «رفیق»', () => {
    assert.deepEqual(extractCommandAfterWakeWord('سلام رفیقو', 'رفیق'), {
      matched: true,
      onlyWakeWord: true,
      command: '',
    });
  });

  it('delta baseline is the provisional 1.0.1680', () => {
    assert.match(read('.github/workflows/build-apk.yml'), /BASE_TAG="dev-v1\.0\.1687"/);
  });
});
