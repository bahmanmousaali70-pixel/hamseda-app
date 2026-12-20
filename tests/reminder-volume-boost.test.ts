import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('بالا بردن صدای مدیا هنگام اعلام یادآور', () => {
  it('یادآور از مسیر اعلام مخصوص خودش می‌رود', () => {
    const receiver = read('android/app/src/main/java/com/hamseda/app/ScheduleAlarmReceiver.java');
    assert.match(receiver, /announceReminder\(/);
    const service = read('android/app/src/main/java/com/hamseda/app/CallAnnouncerService.java');
    assert.match(service, /EXTRA_IS_REMINDER/);
    assert.match(service, /boostReminderVolume\(\)/);
  });

  it('صدای کم تا حدود نصف بالا می‌رود و بعد برمی‌گردد', () => {
    const service = read('android/app/src/main/java/com/hamseda/app/CallAnnouncerService.java');
    assert.match(service, /Math\.ceil\(max \* 0\.5\)/);
    assert.match(service, /reminderVolumeToRestore = current/);
    assert.match(service, /private void stopSelfSafely\(\) \{\s*\n\s*restoreReminderVolume\(\);/);
  });

  it('حالت بی‌صدا محترم است و در تنظیمات قابل خاموش‌کردن', () => {
    const service = read('android/app/src/main/java/com/hamseda/app/CallAnnouncerService.java');
    assert.match(service, /RINGER_MODE_NORMAL/);
    assert.match(service, /reminder_volume_boost_enabled", true/);
    assert.match(read('src/App.tsx'), /reminderVolumeBoost: true/);
    assert.match(read('src/components/SyncSettingsView.tsx'), /بالا بردن صدا هنگام یادآور/);
    assert.match(read('android/app/src/main/java/com/hamseda/app/RoozhayeNativePlugin.java'), /reminder_volume_boost_enabled/);
  });
});
