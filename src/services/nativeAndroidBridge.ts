import {Capacitor, type PluginListenerHandle, registerPlugin} from '@capacitor/core';
import {VOICE_PERSONAS} from '../data/persianLibrary';
import type {
  CallerContact,
  DeviceOwner,
  ScheduledAnnouncement,
  SyncedPhoneContact,
} from '../types/app';

export interface NativeCapabilities {
  isNative: boolean;
  assistantRoleAvailable: boolean;
  assistantRoleHeld: boolean;
  phoneState: boolean;
  callLog: boolean;
  contacts: boolean;
  sms: boolean;
  notificationListener: boolean;
  notifications: boolean;
  batteryIgnored: boolean;
  overlay: boolean;
  keepAliveRunning: boolean;
  exactAlarm: boolean;
  microphone?: boolean;
  dndPolicy?: boolean;
  callPhone?: boolean;
  sendSms?: boolean;
  writeSettings?: boolean;
  camera?: boolean;
}

interface NativeSchedulePayload {
  id: string;
  title: string;
  time: string;
  enabled: boolean;
  days: 'daily' | 'weekdays' | 'weekends';
  voiceGender: 'male' | 'female';
  voiceName?: string;
  spokenText: string;
  autoOpen: boolean;
}

interface NativeCallerPayload {
  id: string;
  name: string;
  latinAlias: string;
  persianPhonetic: string;
  template: string;
  repeatCount: number;
  voiceGender: 'male' | 'female';
  voiceName: string;
}

interface RoozhayeNativePlugin {
  getNativeCapabilities(): Promise<NativeCapabilities>;
  getFloatingPetStatus(): Promise<{supported: boolean; permissionGranted: boolean; running: boolean}>;
  requestFloatingPetPermission(): Promise<{granted: boolean; settingsOpened?: boolean; error?: string}>;
  startFloatingPet(): Promise<{ok: boolean; permissionRequired?: boolean; error?: string}>;
  stopFloatingPet(): Promise<{ok: boolean; error?: string}>;
  setFloatingPetSettings(options: {intervalMinutes: number; escalationSeconds: number; enabled: boolean; voiceEnabled: boolean}): Promise<{ok: boolean}>;
  setFloatingPetAuthContext(options: {token: string; apiBase: string; assistantName: string; userName: string}): Promise<{ok: boolean}>;
  requestFloatingPetMicrophonePermission(): Promise<{granted: boolean; requested?: boolean}>;
  requestAssistantRole(): Promise<{available: boolean; held: boolean; accepted?: boolean; message?: string}>;
  openAssistantSettings(): Promise<{ok: boolean; openedAction?: string; message?: string}>;
  openAppNotificationSettings(): Promise<{ok: boolean}>;
  openNotificationListenerSettings(): Promise<{ok: boolean}>;
  openNotificationPolicySettings(): Promise<{ok: boolean}>;
  requestGuidePermission(options: {permission: string}): Promise<{granted: boolean; requested?: boolean; needsAssistantRole?: boolean; message?: string}>;
  requestPermissionsAndMiuiSetup(): Promise<NativeCapabilities>;
  requestSmsPermissionsOnly(): Promise<NativeCapabilities>;
  openBatteryAndAutostartSettings(): Promise<NativeCapabilities>;
  openAppInfoSettings(): Promise<{ok: boolean}>;
  openXiaomiOtherPermissions(): Promise<{ok: boolean}>;
  setKeepAliveService(options: {enabled: boolean}): Promise<{running: boolean}>;
  setServerBaseUrl(options: {url: string}): Promise<{ok: boolean}>;
  precacheNativeAudio(options: {text: string; voiceName: string; audioBase64: string}): Promise<{ok: boolean}>;
  setAnnounceToggles(options: {
    announceCalls: boolean;
    announceSms: boolean;
    announceSchedules?: boolean;
    autoOpenMorning: boolean;
    defaultGender: 'male' | 'female';
    defaultVoice: string;
    preferOfflineSpeech?: boolean;
    preferredOfflineEngine?: string;
    speechRate?: number;
  }): Promise<{ok: boolean}>;
  setSmsAnnouncementPolicy(options: {
    blockedSenders: string;
    blockedKeywords: string;
    importantSenders: string;
    quietHours: number;
    summarize: boolean;
    filterOperatorPromotions?: boolean;
    skipBankAndOtp?: boolean;
  }): Promise<{ok: boolean; quietUntil?: number}>;
  syncCallers(options: {callersJson: string}): Promise<{count: number}>;
  syncSchedules(options: {schedulesJson: string}): Promise<{count: number}>;
  wasScheduleFiredNatively(options: {scheduleId: string; todayKey: string}): Promise<{fired: boolean}>;
  markScheduleFiredNatively(options: {scheduleId: string; todayKey: string}): Promise<{ok: boolean}>;
  stopNativeAudio(): Promise<{ok: boolean}>;
  saveBackupJson(options: {
    filename: string;
    content: string;
    shareAfter?: boolean;
  }): Promise<{ok: boolean; savedPath?: string; shared?: boolean; error?: string}>;
  pickJsonFileNative(): Promise<{
    ok: boolean;
    name?: string;
    content?: string;
    cancelled?: boolean;
    error?: string;
  }>;
  readDeviceContacts(): Promise<{
    ok: boolean;
    permissionRequired?: boolean;
    count?: number;
    contactsJson?: string;
    error?: string;
  }>;
  saveLearnedPhonetics(options: {phoneticsJson: string}): Promise<{ok: boolean; count?: number}>;
  speakOfflineNeuralPersian(options: {text: string; rate: number}): Promise<{ok: boolean; error?: string}>;
  getOfflineEngineStatuses(): Promise<{
    ok: boolean;
    activeEngineId?: string;
    enginesJson?: string;
    error?: string;
  }>;
  installOfflineEngine(options: {engineId: string}): Promise<{ok: boolean; error?: string}>;
  deleteOfflineEngine(options: {engineId: string}): Promise<{ok: boolean}>;
  setActiveOfflineEngine(options: {engineId: string}): Promise<{ok: boolean}>;
  speakOfflineEngine(options: {
    engineId?: string;
    text: string;
    rate: number;
    goftari?: boolean;
  }): Promise<{
    ok: boolean;
    engineId?: string;
    synthesisMs?: number;
    durationSec?: number;
    rtf?: number;
    error?: string;
  }>;
  addListener(
    eventName: 'offlineTtsProgress',
    listenerFunc: (event: {
      engineId: string;
      bytesDownloaded: number;
      totalBytes: number;
      stage: string;
    }) => void
  ): Promise<PluginListenerHandle>;
  speakNativeBilingual(options: {text: string; gender: 'male' | 'female'; rate: number}): Promise<{ok: boolean}>;
  testNativeCallAnnouncement(options: {name: string; script: string; gender: 'male' | 'female'; voiceName?: string}): Promise<{ok: boolean}>;
  testNativeSmsAnnouncement(options: {sender: string; body: string; gender: 'male' | 'female'; voiceName?: string}): Promise<{ok: boolean}>;
  setDeviceIdentity(options: {
    deviceOwner: DeviceOwner;
    selfName: string;
    partnerName: string;
    assistantName: string;
  }): Promise<{ok: boolean}>;
  listenOncePersian(): Promise<{
    ok: boolean;
    transcript?: string;
    transcripts?: string[];
    permissionRequired?: boolean;
    errorCode?: number;
    error?: string;
  }>;
  stopListening(): Promise<{ok: boolean}>;
  startWakeWordService(options: {assistantName: string}): Promise<{ok: boolean; permissionRequired?: boolean; message?: string}>;
  stopWakeWordService(): Promise<{ok: boolean}>;
  getWakeWordStatus(): Promise<{enabled: boolean; state: 'preparing' | 'listening' | 'error' | 'stopped'; error?: string; modelReady: boolean}>;
  consumePendingWakeCommand(): Promise<{command: string}>;
  executeDeviceAction(options: {
    action: string;
    phone?: string;
    smsBody?: string;
    confirmed?: boolean;
    name?: string;
    url?: string;
    query?: string;
    hour?: number;
    minute?: number;
    seconds?: number;
  }): Promise<{
    ok: boolean;
    message?: string;
    recording?: boolean;
    savedPath?: string;
    permissionRequired?: boolean;
    needsPolicyAccess?: boolean;
    needsWriteSettings?: boolean;
    needsAccessibility?: boolean;
  }>;
  openExternalUrl(options: {url: string}): Promise<{ok: boolean; error?: string}>;
  searchWebNative(options: {query: string}): Promise<{
    ok: boolean;
    offline?: boolean;
    needsQuery?: boolean;
    query?: string;
    replyText?: string;
    linksJson?: string;
    error?: string;
  }>;
  checkConnectivityNative(options: {url?: string}): Promise<{
    ok: boolean;
    deviceOnline?: boolean;
    vpnActive?: boolean;
    networkType?: string;
    serverOk?: boolean;
    aiReady?: boolean;
    httpCode?: number;
    authRedirect?: boolean;
    error?: string;
  }>;
  triggerPartnerAlertFeedback(options: {
    vibrate: boolean;
    ensureVolume: boolean;
    minVolumePercent: number;
  }): Promise<{
    ok: boolean;
    vibrated?: boolean;
    volumeAdjusted?: boolean;
    musicPercent?: number;
    alarmPercent?: number;
  }>;
}

const RoozhayeNative = registerPlugin<RoozhayeNativePlugin>('RoozhayeNative');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function getVoiceGender(voiceName: string): 'male' | 'female' {
  const persona = VOICE_PERSONAS.find((v) => v.id === voiceName);
  return persona?.gender ?? 'female';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function getNativeCapabilities(): Promise<NativeCapabilities> {
  if (!isNativeAndroid()) {
    return {
      isNative: false,
      assistantRoleAvailable: false,
      assistantRoleHeld: false,
      phoneState: false,
      callLog: false,
      contacts: false,
      sms: false,
      notificationListener: false,
      notifications: typeof Notification !== 'undefined' && Notification.permission === 'granted',
      batteryIgnored: false,
      overlay: false,
      keepAliveRunning: false,
      exactAlarm: false,
    };
  }
  try {
    const caps = await RoozhayeNative.getNativeCapabilities();
    return {
      ...caps,
      notificationListener: Boolean(caps.notificationListener),
    };
  } catch {
    return {
      isNative: true,
      assistantRoleAvailable: false,
      assistantRoleHeld: false,
      phoneState: false,
      callLog: false,
      contacts: false,
      sms: false,
      notificationListener: false,
      notifications: false,
      batteryIgnored: false,
      overlay: false,
      keepAliveRunning: false,
      exactAlarm: false,
    };
  }
}

export async function openAssistantSettingsNative(): Promise<{ok: boolean; message?: string}> {
  if (!isNativeAndroid()) return {ok: false, message: 'این قابلیت فقط در نسخه اندروید در دسترس است.'};
  try {
    const result = await RoozhayeNative.openAssistantSettings();
    return {ok: Boolean(result.ok), message: result.message};
  } catch {
    return {ok: false, message: 'باز کردن تنظیمات دستیار ممکن نشد.'};
  }
}

export async function openAppNotificationSettingsNative(): Promise<{ok: boolean}> {
  if (!isNativeAndroid()) return {ok: false};
  try { return await RoozhayeNative.openAppNotificationSettings(); } catch { return {ok: false}; }
}

export async function openNotificationListenerSettingsNative(): Promise<{ok: boolean}> {
  if (!isNativeAndroid()) return {ok: false};
  try { return await RoozhayeNative.openNotificationListenerSettings(); } catch { return {ok: false}; }
}

export async function openNotificationPolicySettingsNative(): Promise<{ok: boolean}> {
  if (!isNativeAndroid()) return {ok: false};
  try { return await RoozhayeNative.openNotificationPolicySettings(); } catch { return {ok: false}; }
}

export async function requestGuidePermissionNative(permission: 'contacts' | 'phone' | 'callLog' | 'sms' | 'microphone' | 'alarms'): Promise<{granted: boolean; requested?: boolean; needsAssistantRole?: boolean; message?: string}> {
  if (!isNativeAndroid()) return {granted: false, message: 'این مجوز فقط در نسخه اندروید قابل درخواست است.'};
  try { return await RoozhayeNative.requestGuidePermission({permission}); }
  catch { return {granted: false, message: 'درخواست مجوز از اندروید انجام نشد.'}; }
}

export async function requestAssistantRoleNative(): Promise<{available: boolean; held: boolean; accepted?: boolean; message?: string} | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await RoozhayeNative.requestAssistantRole();
  } catch {
    return null;
  }
}

export async function requestNativePermissionsAndMiuiSetup(): Promise<NativeCapabilities | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await RoozhayeNative.requestPermissionsAndMiuiSetup();
  } catch {
    return null;
  }
}

export async function requestSmsPermissionsOnlyNative(): Promise<NativeCapabilities | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await RoozhayeNative.requestSmsPermissionsOnly();
  } catch {
    return null;
  }
}

export async function openBatteryAndAutostartSettingsNative(): Promise<NativeCapabilities | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await RoozhayeNative.openBatteryAndAutostartSettings();
  } catch {
    return null;
  }
}


export async function openAppInfoSettings(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await RoozhayeNative.openAppInfoSettings();
    return res.ok;
  } catch {
    return false;
  }
}

export async function openXiaomiOtherPermissions(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await RoozhayeNative.openXiaomiOtherPermissions();
    return res.ok;
  } catch {
    return false;
  }
}

export async function wasScheduleFiredNatively(scheduleId: string, todayKey: string): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await RoozhayeNative.wasScheduleFiredNatively({scheduleId, todayKey});
    return Boolean(res.fired);
  } catch {
    return false;
  }
}

export async function markScheduleFiredNatively(scheduleId: string, todayKey: string): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await RoozhayeNative.markScheduleFiredNatively({scheduleId, todayKey});
  } catch {
    // ignore
  }
}

export async function stopNativeAudio(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await RoozhayeNative.stopNativeAudio();
  } catch {
    // ignore
  }
}

export async function saveBackupJsonNative(
  filename: string,
  content: string,
  shareAfter = false
): Promise<{ok: boolean; savedPath?: string; shared?: boolean; error?: string}> {
  if (!isNativeAndroid()) return {ok: false};
  try {
    return await RoozhayeNative.saveBackupJson({filename, content, shareAfter});
  } catch (err) {
    return {ok: false, error: err instanceof Error ? err.message : 'خطا در ذخیره فایل'};
  }
}

export async function pickJsonFileNative(): Promise<{
  ok: boolean;
  name?: string;
  content?: string;
  cancelled?: boolean;
  error?: string;
}> {
  if (!isNativeAndroid()) return {ok: false};
  try {
    return await RoozhayeNative.pickJsonFileNative();
  } catch (err) {
    return {ok: false, error: err instanceof Error ? err.message : 'خطا در باز کردن فایل'};
  }
}

export async function setNativeKeepAliveService(enabled: boolean): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await RoozhayeNative.setKeepAliveService({enabled});
    return res.running;
  } catch {
    return false;
  }
}

export async function syncServerBaseUrlToNative(url: string): Promise<void> {
  if (!isNativeAndroid() || !url.trim()) return;
  try {
    await RoozhayeNative.setServerBaseUrl({url: url.trim()});
  } catch {
    // ignore
  }
}

export async function precacheNativeWav(text: string, voiceName: string, buffer: ArrayBuffer): Promise<boolean> {
  if (!isNativeAndroid() || !text.trim() || buffer.byteLength <= 44) return false;
  try {
    const res = await RoozhayeNative.precacheNativeAudio({
      text: text.trim(),
      voiceName,
      audioBase64: arrayBufferToBase64(buffer),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function syncAnnounceTogglesToNative(options: {
  announceCalls: boolean;
  announceSms: boolean;
  announceSchedules?: boolean;
  autoOpenMorning: boolean;
  defaultVoice: string;
  preferOfflineSpeech?: boolean;
  preferredOfflineEngine?: string;
  speechRate?: number;
}): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await RoozhayeNative.setAnnounceToggles({
      announceCalls: options.announceCalls,
      announceSms: options.announceSms,
      announceSchedules: options.announceSchedules ?? true,
      autoOpenMorning: options.autoOpenMorning,
      defaultGender: getVoiceGender(options.defaultVoice),
      defaultVoice: options.defaultVoice,
      preferOfflineSpeech: options.preferOfflineSpeech ?? false,
      preferredOfflineEngine: options.preferredOfflineEngine ?? 'ava_gyro',
      speechRate: options.speechRate ?? 1.0,
    });
  } catch {
    // ignore
  }
}

export async function saveSmsAnnouncementPolicyNative(options: {
  blockedSenders: string;
  blockedKeywords: string;
  importantSenders: string;
  quietHours: number;
  summarize: boolean;
  filterOperatorPromotions?: boolean;
  skipBankAndOtp?: boolean;
}): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const result = await RoozhayeNative.setSmsAnnouncementPolicy(options);
    return Boolean(result.ok);
  } catch {
    return false;
  }
}

export async function syncCallersToNative(callers: CallerContact[]): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    const payload: NativeCallerPayload[] = callers.map((c) => ({
      id: c.id,
      name: c.name,
      latinAlias: c.latinAlias ?? '',
      persianPhonetic: c.persianPhonetic ?? '',
      template: c.template,
      repeatCount: c.repeatCount,
      voiceGender: getVoiceGender(c.voiceName),
      voiceName: c.voiceName,
    }));
    await RoozhayeNative.syncCallers({callersJson: JSON.stringify(payload)});
  } catch {
    // ignore if running in web or plugin unavailable
  }
}

export async function syncSchedulesToNative(
  schedules: ScheduledAnnouncement[],
  resolveText: (s: ScheduledAnnouncement) => string,
  autoOpenMorning = true
): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    const payload: NativeSchedulePayload[] = schedules.map((s) => ({
      id: s.id,
      title: s.title,
      time: s.time,
      enabled: s.enabled,
      days: s.days,
      voiceGender: getVoiceGender(s.voiceName),
      voiceName: s.voiceName,
      spokenText: resolveText(s),
      autoOpen: autoOpenMorning && s.topic === 'morning',
    }));
    await RoozhayeNative.syncSchedules({schedulesJson: JSON.stringify(payload)});
  } catch {
    // ignore
  }
}

export async function speakOfflineNeuralPersian(text: string, rate = 1): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const result = await RoozhayeNative.speakOfflineNeuralPersian({text, rate});
    return Boolean(result.ok);
  } catch {
    return false;
  }
}

export interface NativeOfflineEngineStatus {
  id: 'ava_gyro' | 'mana_piper' | 'amir_piper';
  installed: boolean;
  bundledInApk: boolean;
  sizeBytes: number;
  isActive: boolean;
}

export async function getOfflineEngineStatusesNative(): Promise<{
  ok: boolean;
  activeEngineId: string;
  engines: NativeOfflineEngineStatus[];
  error?: string;
}> {
  if (!isNativeAndroid()) {
    return {ok: false, activeEngineId: 'ava_gyro', engines: [], error: 'فقط در نسخه اندروید (APK)'};
  }
  try {
    const res = await RoozhayeNative.getOfflineEngineStatuses();
    if (!res.ok) {
      return {
        ok: false,
        activeEngineId: res.activeEngineId || 'ava_gyro',
        engines: [],
        error: res.error,
      };
    }
    const parsed = res.enginesJson
      ? (JSON.parse(res.enginesJson) as NativeOfflineEngineStatus[])
      : [];
    return {
      ok: true,
      activeEngineId: res.activeEngineId || 'ava_gyro',
      engines: Array.isArray(parsed) ? parsed : [],
    };
  } catch (err) {
    return {
      ok: false,
      activeEngineId: 'ava_gyro',
      engines: [],
      error: err instanceof Error ? err.message : 'خطا در بررسی وضعیت موتورها',
    };
  }
}

export async function installOfflineEngineNative(
  engineId: 'mana_piper' | 'amir_piper'
): Promise<{ok: boolean; error?: string}> {
  if (!isNativeAndroid()) {
    return {ok: false, error: 'نصب موتورهای Sherpa-ONNX فقط در نسخه اندروید (APK) انجام می‌شود.'};
  }
  try {
    return await RoozhayeNative.installOfflineEngine({engineId});
  } catch (err) {
    return {ok: false, error: err instanceof Error ? err.message : 'خطا در دانلود موتور'};
  }
}

export async function deleteOfflineEngineNative(
  engineId: 'mana_piper' | 'amir_piper'
): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await RoozhayeNative.deleteOfflineEngine({engineId});
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function setActiveOfflineEngineNative(
  engineId: 'ava_gyro' | 'mana_piper' | 'amir_piper'
): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await RoozhayeNative.setActiveOfflineEngine({engineId});
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function speakOfflineEngineNative(options: {
  engineId?: 'ava_gyro' | 'mana_piper' | 'amir_piper';
  text: string;
  rate?: number;
  goftari?: boolean;
}): Promise<{
  ok: boolean;
  engineId?: string;
  synthesisMs?: number;
  durationSec?: number;
  rtf?: number;
  error?: string;
}> {
  if (!isNativeAndroid()) {
    return {ok: false, error: 'فقط در نسخه اندروید (APK) در دسترس است.'};
  }
  try {
    return await RoozhayeNative.speakOfflineEngine({
      engineId: options.engineId,
      text: options.text,
      rate: options.rate ?? 1.0,
      goftari: options.goftari,
    });
  } catch (err) {
    return {ok: false, error: err instanceof Error ? err.message : 'خطا در پخش آفلاین'};
  }
}

export async function addOfflineInstallProgressListener(
  cb: (event: {
    engineId: string;
    bytesDownloaded: number;
    totalBytes: number;
    stage: string;
  }) => void
): Promise<() => void> {
  if (!isNativeAndroid()) return () => {};
  try {
    const handle = await RoozhayeNative.addListener('offlineTtsProgress', cb);
    return () => {
      handle.remove().catch(() => {});
    };
  } catch {
    return () => {};
  }
}

export async function speakNativeBilingual(
  text: string,
  gender: 'male' | 'female',
  rate = 1
): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await RoozhayeNative.speakNativeBilingual({text, gender, rate});
    return res.ok;
  } catch {
    return false;
  }
}

export async function testNativeCallAnnouncement(
  name: string,
  script: string,
  gender: 'male' | 'female',
  voiceName?: string
): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await RoozhayeNative.testNativeCallAnnouncement({name, script, gender, voiceName});
    return res.ok;
  } catch {
    return false;
  }
}

export async function testNativeSmsAnnouncement(
  sender: string,
  body: string,
  gender: 'male' | 'female',
  voiceName?: string
): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await RoozhayeNative.testNativeSmsAnnouncement({sender, body, gender, voiceName});
    return res.ok;
  } catch {
    return false;
  }
}

export async function readDeviceContactsNative(): Promise<{
  ok: boolean;
  permissionRequired?: boolean;
  count: number;
  contacts: SyncedPhoneContact[];
  error?: string;
}> {
  if (!isNativeAndroid()) {
    return {ok: false, count: 0, contacts: [], error: 'فقط در نسخه اندروید (APK)'};
  }
  try {
    const res = await RoozhayeNative.readDeviceContacts();
    if (!res.ok) {
      return {
        ok: false,
        permissionRequired: Boolean(res.permissionRequired),
        count: 0,
        contacts: [],
        error: res.error,
      };
    }
    const parsed = res.contactsJson
      ? (JSON.parse(res.contactsJson) as {name?: string; phone?: string; persianPhonetic?: string}[])
      : [];
    const contacts: SyncedPhoneContact[] = parsed
      .filter((item) => item && typeof item.name === 'string' && item.name.trim())
      .map((item) => ({
        name: String(item.name).trim(),
        phone: String(item.phone || '').trim(),
        persianPhonetic: String(item.persianPhonetic || item.name).trim(),
      }));
    return {
      ok: true,
      count: res.count ?? contacts.length,
      contacts,
    };
  } catch (err) {
    return {
      ok: false,
      count: 0,
      contacts: [],
      error: err instanceof Error ? err.message : 'خطا در خواندن دفترچه تلفن',
    };
  }
}

export async function saveLearnedPhoneticsNative(phonetics: Record<string, string>): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(phonetics)) {
      const key = k.trim().toLowerCase();
      const val = v.trim();
      if (key && val) {
        clean[key] = val;
      }
    }
    const res = await RoozhayeNative.saveLearnedPhonetics({
      phoneticsJson: JSON.stringify(clean),
    });
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function setDeviceIdentityNative(options: {
  deviceOwner: DeviceOwner;
  selfName: string;
  partnerName: string;
  assistantName: string;
}): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await RoozhayeNative.setDeviceIdentity(options);
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function listenOncePersianNative(): Promise<{
  ok: boolean;
  transcript?: string;
  transcripts?: string[];
  permissionRequired?: boolean;
  errorCode?: number;
  error?: string;
}> {
  if (!isNativeAndroid()) {
    return {ok: false, error: 'Web Speech fallback'};
  }
  try {
    return await RoozhayeNative.listenOncePersian();
  } catch (err) {
    return {ok: false, error: err instanceof Error ? err.message : 'خطای میکروفون'};
  }
}

export async function startNativeWakeWordService(assistantName: string): Promise<{ok: boolean; permissionRequired?: boolean; message?: string}> {
  if (!isNativeAndroid()) return {ok: false};
  try {
    return await RoozhayeNative.startWakeWordService({assistantName});
  } catch (err) {
    return {ok: false, message: err instanceof Error ? err.message : 'شروع شنود پس‌زمینه ممکن نشد'};
  }
}

export async function consumePendingWakeCommandNative(): Promise<string> {
  if (!isNativeAndroid()) return '';
  try {
    const result = await RoozhayeNative.consumePendingWakeCommand();
    return result.command?.trim() || '';
  } catch {
    return '';
  }
}

export async function stopNativeWakeWordService(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await RoozhayeNative.stopWakeWordService();
  } catch {
    // Native service may already be stopped.
  }
}

export interface WakeWordStatusNative {
  enabled: boolean;
  state: 'preparing' | 'listening' | 'error' | 'stopped';
  error: string;
  modelReady: boolean;
}

export async function getWakeWordStatusNative(): Promise<WakeWordStatusNative> {
  if (!isNativeAndroid()) {
    return {enabled: false, state: 'stopped', error: '', modelReady: false};
  }
  try {
    const res = await RoozhayeNative.getWakeWordStatus();
    return {
      enabled: Boolean(res.enabled),
      state: res.state || 'stopped',
      error: res.error || '',
      modelReady: Boolean(res.modelReady),
    };
  } catch (err) {
    return {
      enabled: false,
      state: 'error',
      error: err instanceof Error ? err.message : 'بررسی وضعیت سرویس گوش‌به‌زنگ ناموفق بود.',
      modelReady: false,
    };
  }
}

export async function stopListeningNative(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await RoozhayeNative.stopListening();
  } catch {
    // ignore
  }
}

export async function executeDeviceActionNative(options: {
  action: string;
  phone?: string;
  smsBody?: string;
  confirmed?: boolean;
  name?: string;
  url?: string;
  query?: string;
  hour?: number;
  minute?: number;
  seconds?: number;
}): Promise<{
  ok: boolean;
  message?: string;
  recording?: boolean;
  savedPath?: string;
  permissionRequired?: boolean;
  needsPolicyAccess?: boolean;
  needsWriteSettings?: boolean;
  needsAccessibility?: boolean;
}> {
  if (!isNativeAndroid()) {
    if (options.action === 'open_url' && options.url) {
      return {ok: true, message: 'لینک آماده باز شدن در مرورگر است.'};
    }
    return {
      ok: false,
      message: 'این دستور سخت‌افزاری گوشی در نسخه اندروید (APK) اجرا می‌شود.',
    };
  }
  try {
    return await RoozhayeNative.executeDeviceAction(options);
  } catch (err) {
    return {ok: false, message: err instanceof Error ? err.message : 'خطا در اجرای دستور روی گوشی'};
  }
}

export async function openExternalUrlNative(url: string): Promise<boolean> {
  if (!url.trim()) return false;
  if (!isNativeAndroid()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  try {
    const res = await RoozhayeNative.openExternalUrl({url: url.trim()});
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function searchWebNative(query: string): Promise<{
  ok: boolean;
  offline?: boolean;
  needsQuery?: boolean;
  query?: string;
  replyText?: string;
  links?: {title: string; url: string}[];
  error?: string;
}> {
  if (!isNativeAndroid()) {
    return {ok: false, error: 'فقط در نسخه اندروید (APK) پشتیبانی می‌شود.'};
  }
  try {
    const res = await RoozhayeNative.searchWebNative({query});
    let links: {title: string; url: string}[] = [];
    if (res.linksJson) {
      try {
        const parsed = JSON.parse(res.linksJson) as {title?: string; url?: string}[];
        if (Array.isArray(parsed)) {
          links = parsed
            .filter((item) => item && typeof item.url === 'string' && item.url.trim())
            .map((item) => ({
              title: (item.title || item.url || 'نتیجه جستجو').trim(),
              url: String(item.url).trim(),
            }));
        }
      } catch {
        links = [];
      }
    }
    return {
      ok: Boolean(res.ok),
      offline: Boolean(res.offline),
      needsQuery: Boolean(res.needsQuery),
      query: res.query,
      replyText: res.replyText,
      links,
      error: res.error,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'خطا در جستجوی مستقیم اندروید',
    };
  }
}

export interface NativeConnectivityReport {
  deviceOnline: boolean;
  vpnActive: boolean;
  networkType: string;
  serverOk: boolean;
  aiReady: boolean;
  httpCode: number;
  authRedirect: boolean;
  error?: string;
}

export async function checkConnectivityNative(url?: string): Promise<NativeConnectivityReport> {
  if (!isNativeAndroid()) {
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    return {
      deviceOnline: online,
      vpnActive: false,
      networkType: online ? 'web' : 'offline',
      serverOk: false,
      aiReady: false,
      httpCode: 0,
      authRedirect: false,
    };
  }
  try {
    const res = await RoozhayeNative.checkConnectivityNative({url: url || ''});
    return {
      deviceOnline: Boolean(res.deviceOnline),
      vpnActive: Boolean(res.vpnActive),
      networkType: res.networkType || 'unknown',
      serverOk: Boolean(res.serverOk),
      aiReady: Boolean(res.aiReady),
      httpCode: res.httpCode ?? 0,
      authRedirect: Boolean(res.authRedirect),
      error: res.error,
    };
  } catch (err) {
    return {
      deviceOnline: typeof navigator !== 'undefined' ? navigator.onLine : false,
      vpnActive: false,
      networkType: 'unknown',
      serverOk: false,
      aiReady: false,
      httpCode: 0,
      authRedirect: false,
      error: err instanceof Error ? err.message : 'خطا در بررسی شبکه',
    };
  }
}

export async function triggerNativePartnerAlertFeedback(options: {
  vibrate: boolean;
  ensureVolume: boolean;
  minVolumePercent?: number;
}): Promise<{
  ok: boolean;
  vibrated?: boolean;
  volumeAdjusted?: boolean;
  musicPercent?: number;
  alarmPercent?: number;
}> {
  if (!isNativeAndroid()) {
    return {ok: false};
  }
  try {
    return await RoozhayeNative.triggerPartnerAlertFeedback({
      vibrate: options.vibrate,
      ensureVolume: options.ensureVolume,
      minVolumePercent: options.minVolumePercent ?? 50,
    });
  } catch {
    return {ok: false};
  }
}

export async function getFloatingPetStatus() {
  if (!isNativeAndroid()) return {supported: false, permissionGranted: false, running: false};
  try { return await RoozhayeNative.getFloatingPetStatus(); }
  catch { return {supported: true, permissionGranted: false, running: false}; }
}
export async function requestFloatingPetPermission() {
  if (!isNativeAndroid()) return {granted: false};
  try { return await RoozhayeNative.requestFloatingPetPermission(); }
  catch { return {granted: false}; }
}
export async function startFloatingPet() {
  if (!isNativeAndroid()) return {ok: false};
  try { return await RoozhayeNative.startFloatingPet(); }
  catch { return {ok: false}; }
}
export async function stopFloatingPet() {
  if (!isNativeAndroid()) return {ok: false};
  try { return await RoozhayeNative.stopFloatingPet(); }
  catch { return {ok: false}; }
}
export async function setFloatingPetAuthContext(options: {token: string; apiBase: string; assistantName: string; userName: string}) {
  if (!isNativeAndroid()) return {ok: false};
  try { return await RoozhayeNative.setFloatingPetAuthContext(options); }
  catch { return {ok: false}; }
}
export async function requestFloatingPetMicrophonePermission() {
  if (!isNativeAndroid()) return {granted: false};
  try { return await RoozhayeNative.requestFloatingPetMicrophonePermission(); }
  catch { return {granted: false}; }
}

export async function setFloatingPetSettings(options: {intervalMinutes: number; escalationSeconds: number; enabled: boolean; voiceEnabled: boolean}) {
  if (!isNativeAndroid()) return {ok: false};
  try { return await RoozhayeNative.setFloatingPetSettings(options); }
  catch { return {ok: false}; }
}
