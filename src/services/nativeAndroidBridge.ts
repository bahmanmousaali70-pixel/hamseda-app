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
  dateKey?: string;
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

export type NativeMediaMode = 'music' | 'radio';

export interface NativeMediaPlayResult {
  ok: boolean;
  url?: string;
  index?: number;
  mode?: NativeMediaMode;
  generation?: number;
  durationMs?: number;
  error?: string;
}

export interface NativeMediaState {
  ok: boolean;
  mode?: string;
  playing: boolean;
  positionMs: number;
  durationMs: number;
  url?: string;
  generation?: number;
}

export interface NativeMediaEndedEvent {
  mode: NativeMediaMode;
  url?: string;
  error?: boolean;
}

export interface NativeMediaMetadata {
  title: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
}

export interface NativeMediaNotificationState extends NativeMediaMetadata {
  mode: NativeMediaMode;
  playing: boolean;
  loading: boolean;
  positionMs?: number;
  durationMs?: number;
}

export interface NativeMediaControlEvent {
  action: 'play' | 'pause' | 'stop' | 'next' | 'previous' | 'seek';
  mode: NativeMediaMode;
  nativeHandled: boolean;
  positionMs?: number;
}

interface RoozhayeNativePlugin {
  addListener(eventName: 'speechLevel', listenerFunc: (event: {rms:number}) => void): Promise<PluginListenerHandle>;
  addListener(eventName: 'nativeMediaEnded', listenerFunc: (event: NativeMediaEndedEvent) => void): Promise<PluginListenerHandle>;
  addListener(eventName: 'nativeMediaControl', listenerFunc: (event: NativeMediaControlEvent) => void): Promise<PluginListenerHandle>;
  nativeMediaPlay(options: {urls: string[]; mode: NativeMediaMode; timeoutMs?: number} & NativeMediaMetadata): Promise<NativeMediaPlayResult>;
  nativeMediaUpdateNotification(options: NativeMediaNotificationState): Promise<{ok: boolean}>;
  nativeMediaClearNotification(): Promise<{ok: boolean}>;
  nativeMediaPause(): Promise<{ok: boolean}>;
  nativeMediaResume(): Promise<{ok: boolean}>;
  nativeMediaStop(options?: {generation?: number}): Promise<{ok: boolean}>;
  nativeMediaSeek(options: {positionMs: number}): Promise<{ok: boolean}>;
  nativeMediaState(): Promise<NativeMediaState>;
  getNativeCapabilities(): Promise<NativeCapabilities>;
  syncWidgetMediaData(options: {musicJson: string; radioJson: string; musicIndex: number; radioIndex: number}): Promise<{ok: boolean}>;
  setWidgetPairingData(options: {spaceId: string}): Promise<{ok: boolean}>;
  consumeWidgetShoppingItems(): Promise<{json: string}>;
  consumeWidgetReminders(): Promise<{json: string}>;
  playWidgetMedia(options: {mode: 'music' | 'radio'}): Promise<{ok: boolean}>;
  stopWidgetMedia(): Promise<{ok: boolean}>;
  getCurrentLocation(): Promise<{latitude:number;longitude:number}>;
  requestAssistantRole(): Promise<{available: boolean; held: boolean; accepted?: boolean; message?: string}>;
  openAssistantSettings(): Promise<{ok: boolean; openedAction?: string; message?: string}>;
  openBluetoothSettings(): Promise<{ok: boolean; message?: string}>;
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
    notificationsEnabled?: boolean;
    reminderVolumeBoost?: boolean;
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
  getBlockedSmsSenders(): Promise<{senders: string[]}>;
  getSmsAndCallProtectionPolicy(): Promise<{
    blockedSenders?: string;
    blockedEntriesJson?: string;
    blockedKeywords?: string;
    importantSenders?: string;
    quietUntil?: number;
    summarize?: boolean;
    filterOperatorPromotions?: boolean;
    skipBankAndOtp?: boolean;
    callScamWarningEnabled?: boolean;
    callWarnUnsaved?: boolean;
    announceNotificationsEnabled?: boolean;
    notificationListenerGranted?: boolean;
    usageAccessGranted?: boolean;
  }>;
  setCallProtectionPolicy(options: {
    callScamWarningEnabled: boolean;
    callWarnUnsaved: boolean;
    announceNotificationsEnabled?: boolean;
  }): Promise<{ok: boolean}>;
  openAnnounceAccessSettings(options: {kind: 'notifications' | 'usage'}): Promise<{ok: boolean}>;
  addBlockedEntry(options: {
    key: string;
    label?: string;
    type?: string;
  }): Promise<{ok: boolean; blockedSenders?: string; blockedEntriesJson?: string}>;
  removeBlockedEntry(options: {
    key: string;
  }): Promise<{ok: boolean; blockedSenders?: string; blockedEntriesJson?: string}>;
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
  setAssistantConversationActive(options: {active: boolean}): Promise<{ok: boolean}>;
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
    mode?: string;
    ops?: string;
    caption?: string;
    photoPath?: string;
  }): Promise<{
    ok: boolean;
    message?: string;
    recording?: boolean;
    savedPath?: string;
    cancelled?: boolean;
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
  openVoiceInputSettings(): Promise<void>;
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


export async function setWidgetPairingDataNative(spaceId: string): Promise<void> {
  if (!isNativeAndroid()) return;
  try { await RoozhayeNative.setWidgetPairingData({spaceId}); } catch { /* widget sharing data is best-effort */ }
}

export async function consumeWidgetShoppingItemsNative(): Promise<string> {
  if (!isNativeAndroid()) return '[]';
  try { return (await RoozhayeNative.consumeWidgetShoppingItems()).json || '[]'; } catch { return '[]'; }
}

export async function consumeWidgetRemindersNative(): Promise<string> {
  if (!isNativeAndroid()) return '[]';
  try { return (await RoozhayeNative.consumeWidgetReminders()).json || '[]'; } catch { return '[]'; }
}

export async function syncWidgetMediaDataNative(musicJson: string, radioJson: string, musicIndex = -1, radioIndex = -1): Promise<void> {
  if (!isNativeAndroid()) return;
  try { await RoozhayeNative.syncWidgetMediaData({musicJson, radioJson, musicIndex, radioIndex}); } catch { /* widget sync is best-effort */ }
}

export async function playWidgetMediaNative(mode: 'music' | 'radio'): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try { return Boolean((await RoozhayeNative.playWidgetMedia({mode})).ok); } catch { return false; }
}

export async function stopWidgetMediaNative(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try { return Boolean((await RoozhayeNative.stopWidgetMedia()).ok); } catch { return false; }
}

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

// Native MediaPlayer playback: the WebView <audio> element often never
// starts gateway/radio streams on the phone, so on Android the native
// player tries the same candidates (gateway first) and only resolves
// ok:true once playback has actually started. Every wrapper fails soft
// (ok:false / null) so callers can fall back to web audio, including on
// older installed builds that do not have these plugin methods yet.
export async function nativeMediaPlay(
  urls: string[],
  mode: NativeMediaMode,
  timeoutMs = 12000,
  metadata?: NativeMediaMetadata
): Promise<NativeMediaPlayResult> {
  if (!isNativeAndroid() || urls.length === 0) return {ok: false, error: 'native_unavailable'};
  try {
    return await RoozhayeNative.nativeMediaPlay({
      urls,
      mode,
      timeoutMs,
      title: metadata?.title || '',
      artist: metadata?.artist || '',
      album: metadata?.album || '',
      artworkUrl: metadata?.artworkUrl || '',
    });
  } catch {
    return {ok: false, error: 'native_unavailable'};
  }
}

// Android media notification (shade + lock screen). The native player
// updates it directly; this sync keeps the same notification correct while
// web <audio> fallback owns playback, and clears it on stop.
export async function nativeMediaUpdateNotification(state: NativeMediaNotificationState): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try { return Boolean((await RoozhayeNative.nativeMediaUpdateNotification(state)).ok); } catch { return false; }
}

export async function nativeMediaClearNotification(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try { return Boolean((await RoozhayeNative.nativeMediaClearNotification()).ok); } catch { return false; }
}

export async function addNativeMediaControlListener(
  listener: (event: NativeMediaControlEvent) => void
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try { return await RoozhayeNative.addListener('nativeMediaControl', listener); } catch { return null; }
}

export async function nativeMediaPause(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try { return Boolean((await RoozhayeNative.nativeMediaPause()).ok); } catch { return false; }
}

export async function nativeMediaResume(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try { return Boolean((await RoozhayeNative.nativeMediaResume()).ok); } catch { return false; }
}

export async function nativeMediaStop(generation?: number): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try { return Boolean((await RoozhayeNative.nativeMediaStop(generation ? {generation} : {})).ok); } catch { return false; }
}

export async function nativeMediaSeek(positionMs: number): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try { return Boolean((await RoozhayeNative.nativeMediaSeek({positionMs: Math.max(0, Math.round(positionMs))})).ok); } catch { return false; }
}

export async function nativeMediaState(): Promise<NativeMediaState | null> {
  if (!isNativeAndroid()) return null;
  try { return await RoozhayeNative.nativeMediaState(); } catch { return null; }
}

export async function addNativeMediaEndedListener(
  listener: (event: NativeMediaEndedEvent) => void
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try { return await RoozhayeNative.addListener('nativeMediaEnded', listener); } catch { return null; }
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

export async function openBluetoothSettingsNative(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const result = await RoozhayeNative.openBluetoothSettings();
    return Boolean(result.ok);
  } catch {
    return false;
  }
}

export async function requestAssistantRoleNative(): Promise<{available: boolean; held: boolean; accepted?: boolean; message?: string} | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await RoozhayeNative.requestAssistantRole();
  } catch {
    return null;
  }
}

export async function getCurrentLocationNative(): Promise<{latitude:number;longitude:number} | null> {
  if (!isNativeAndroid() || !RoozhayeNative?.getCurrentLocation) return null;
  return await RoozhayeNative.getCurrentLocation();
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

// Settings taps fire this on every change; coalesce bursts into one native
// call with the latest values so rapid tapping can never stack bridge work.
let announceSyncTimer: ReturnType<typeof setTimeout> | null = null;
let announceSyncPending: Parameters<typeof syncAnnounceTogglesToNativeNow>[0] | null = null;

export async function syncAnnounceTogglesToNative(
  options: Parameters<typeof syncAnnounceTogglesToNativeNow>[0],
): Promise<void> {
  if (!isNativeAndroid()) return;
  announceSyncPending = options;
  if (announceSyncTimer) return;
  announceSyncTimer = setTimeout(() => {
    announceSyncTimer = null;
    const pending = announceSyncPending;
    announceSyncPending = null;
    if (pending) void syncAnnounceTogglesToNativeNow(pending);
  }, 400);
}

async function syncAnnounceTogglesToNativeNow(options: {
  announceCalls: boolean;
  announceSms: boolean;
  announceSchedules?: boolean;
  autoOpenMorning: boolean;
  defaultVoice: string;
  preferOfflineSpeech?: boolean;
  preferredOfflineEngine?: string;
  speechRate?: number;
  notificationsEnabled?: boolean;
  reminderVolumeBoost?: boolean;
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
      notificationsEnabled: options.notificationsEnabled ?? true,
      reminderVolumeBoost: options.reminderVolumeBoost ?? true,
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

export async function getBlockedSmsSendersNative(): Promise<string[]> {
  if (!isNativeAndroid()) {
    try {
      return (localStorage.getItem('rmz_sms_blocked_senders') || '')
        .split(/[\\n,;]+/).map((value) => value.trim()).filter(Boolean);
    } catch { return []; }
  }
  try {
    const result = await RoozhayeNative.getBlockedSmsSenders();
    return Array.isArray(result.senders) ? result.senders.map((value) => String(value).trim()).filter(Boolean) : [];
  } catch { return []; }
}


export interface BlockedSenderEntry {
  key: string;
  label: string;
  type: 'sms' | 'call' | 'manual';
  blockedAt: number;
}

export interface NativeProtectionPolicy {
  blockedSenders: string;
  blockedEntries: BlockedSenderEntry[];
  blockedKeywords: string;
  importantSenders: string;
  quietUntil: number;
  summarize: boolean;
  filterOperatorPromotions: boolean;
  skipBankAndOtp: boolean;
  callScamWarningEnabled: boolean;
  callWarnUnsaved: boolean;
  announceNotificationsEnabled: boolean;
  notificationListenerGranted: boolean;
  usageAccessGranted: boolean;
}

const DEFAULT_BLOCKED_KEYWORDS = 'تبریک برنده شدید\nجایزه رایگان\nخرید شارژ\nوام فوری';

function parseBlockedEntries(rawJson?: string, fallbackText?: string): BlockedSenderEntry[] {
  const map = new Map<string, BlockedSenderEntry>();
  if (rawJson) {
    try {
      const arr = JSON.parse(rawJson);
      if (Array.isArray(arr)) {
        for (const item of arr) {
          const key = typeof item?.key === 'string' ? item.key.trim() : '';
          if (!key) continue;
          const norm = key.toLowerCase();
          if (!map.has(norm)) {
            map.set(norm, {
              key,
              label: typeof item?.label === 'string' && item.label.trim() ? item.label.trim() : key,
              type: item?.type === 'call' || item?.type === 'manual' ? item.type : 'sms',
              blockedAt: typeof item?.blockedAt === 'number' ? item.blockedAt : Date.now(),
            });
          }
        }
      }
    } catch {
      // ignore malformed cache
    }
  }
  if (fallbackText && fallbackText.trim()) {
    for (const part of fallbackText.split(/[\n,;]+/)) {
      const key = part.trim();
      if (!key) continue;
      const norm = key.toLowerCase();
      if (!map.has(norm)) {
        map.set(norm, {
          key,
          label: key,
          type: 'manual',
          blockedAt: Date.now(),
        });
      }
    }
  }
  return Array.from(map.values());
}

function persistBlockedListCache(blockedSenders: string, blockedEntries: BlockedSenderEntry[]): void {
  try {
    localStorage.setItem('rmz_sms_blocked_senders', blockedSenders);
    localStorage.setItem('rmz_blocked_entries_json', JSON.stringify(blockedEntries));
  } catch {
    // ignore storage quota errors
  }
}

export async function getSmsAndCallProtectionPolicyNative(): Promise<NativeProtectionPolicy> {
  const localSenders = (() => {
    try { return localStorage.getItem('rmz_sms_blocked_senders') ?? ''; } catch { return ''; }
  })();
  const localJson = (() => {
    try { return localStorage.getItem('rmz_blocked_entries_json') ?? '[]'; } catch { return '[]'; }
  })();
  const fallback: NativeProtectionPolicy = {
    blockedSenders: localSenders,
    blockedEntries: parseBlockedEntries(localJson, localSenders),
    blockedKeywords: (() => {
      try { return localStorage.getItem('rmz_sms_blocked_keywords') ?? DEFAULT_BLOCKED_KEYWORDS; } catch { return DEFAULT_BLOCKED_KEYWORDS; }
    })(),
    importantSenders: (() => {
      try { return localStorage.getItem('rmz_sms_important_senders') ?? ''; } catch { return ''; }
    })(),
    quietUntil: 0,
    summarize: (() => {
      try { return localStorage.getItem('rmz_sms_summarize') !== 'false'; } catch { return true; }
    })(),
    filterOperatorPromotions: (() => {
      try { return localStorage.getItem('rmz_sms_filter_operator_promotions') !== 'false'; } catch { return true; }
    })(),
    skipBankAndOtp: (() => {
      try { return localStorage.getItem('rmz_sms_skip_bank_and_otp') !== 'false'; } catch { return true; }
    })(),
    callScamWarningEnabled: (() => {
      try { return localStorage.getItem('rmz_call_scam_warning_enabled') !== 'false'; } catch { return true; }
    })(),
    callWarnUnsaved: (() => {
      try { return localStorage.getItem('rmz_call_warn_unsaved') !== 'false'; } catch { return true; }
    })(),
    announceNotificationsEnabled: (() => {
      try { return localStorage.getItem('rmz_announce_notifications') === 'true'; } catch { return false; }
    })(),
    notificationListenerGranted: false,
    usageAccessGranted: false,
  };

  if (!isNativeAndroid()) return fallback;
  try {
    const res = await RoozhayeNative.getSmsAndCallProtectionPolicy();
    const blockedSenders = res.blockedSenders ?? '';
    const blockedEntries = parseBlockedEntries(res.blockedEntriesJson, blockedSenders);
    const mergedSenders = blockedEntries.map((e) => e.key).join('\n');
    persistBlockedListCache(mergedSenders, blockedEntries);
    try {
      localStorage.setItem('rmz_call_scam_warning_enabled', String(res.callScamWarningEnabled !== false));
      localStorage.setItem('rmz_call_warn_unsaved', String(res.callWarnUnsaved !== false));
    } catch {
      // ignore
    }
    return {
      blockedSenders: mergedSenders,
      blockedEntries,
      blockedKeywords: res.blockedKeywords ?? fallback.blockedKeywords,
      importantSenders: res.importantSenders ?? fallback.importantSenders,
      quietUntil: Number(res.quietUntil ?? 0),
      summarize: res.summarize !== false,
      filterOperatorPromotions: res.filterOperatorPromotions !== false,
      skipBankAndOtp: res.skipBankAndOtp !== false,
      callScamWarningEnabled: res.callScamWarningEnabled !== false,
      callWarnUnsaved: res.callWarnUnsaved !== false,
      announceNotificationsEnabled: res.announceNotificationsEnabled === true,
      notificationListenerGranted: res.notificationListenerGranted === true,
      usageAccessGranted: res.usageAccessGranted === true,
    };
  } catch {
    return fallback;
  }
}

export async function saveCallProtectionPolicyNative(options: {
  callScamWarningEnabled: boolean;
  callWarnUnsaved: boolean;
  announceNotificationsEnabled?: boolean;
}): Promise<boolean> {
  try {
    localStorage.setItem('rmz_call_scam_warning_enabled', String(options.callScamWarningEnabled));
    localStorage.setItem('rmz_call_warn_unsaved', String(options.callWarnUnsaved));
    if (options.announceNotificationsEnabled !== undefined) {
      localStorage.setItem('rmz_announce_notifications', String(options.announceNotificationsEnabled));
    }
  } catch {
    // ignore
  }
  if (!isNativeAndroid()) return true;
  try {
    const res = await RoozhayeNative.setCallProtectionPolicy(options);
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function addBlockedEntryNative(options: {
  key: string;
  label?: string;
  type?: 'sms' | 'call' | 'manual';
}): Promise<{ok: boolean; entries: BlockedSenderEntry[]; blockedSenders: string}> {
  const cleanKey = options.key.trim();
  if (!cleanKey) {
    const cur = await getSmsAndCallProtectionPolicyNative();
    return {ok: false, entries: cur.blockedEntries, blockedSenders: cur.blockedSenders};
  }
  if (isNativeAndroid()) {
    try {
      const res = await RoozhayeNative.addBlockedEntry({
        key: cleanKey,
        label: options.label?.trim() || cleanKey,
        type: options.type || 'manual',
      });
      const entries = parseBlockedEntries(res.blockedEntriesJson, res.blockedSenders);
      const blockedSenders = entries.map((e) => e.key).join('\n');
      persistBlockedListCache(blockedSenders, entries);
      return {ok: Boolean(res.ok), entries, blockedSenders};
    } catch {
      // fall through to web storage fallback
    }
  }
  const current = await getSmsAndCallProtectionPolicyNative();
  const nextMap = new Map<string, BlockedSenderEntry>();
  for (const e of current.blockedEntries) nextMap.set(e.key.toLowerCase(), e);
  nextMap.set(cleanKey.toLowerCase(), {
    key: cleanKey,
    label: options.label?.trim() || cleanKey,
    type: options.type || 'manual',
    blockedAt: Date.now(),
  });
  const entries = Array.from(nextMap.values());
  const blockedSenders = entries.map((e) => e.key).join('\n');
  persistBlockedListCache(blockedSenders, entries);
  return {ok: true, entries, blockedSenders};
}

export async function removeBlockedEntryNative(
  key: string
): Promise<{ok: boolean; entries: BlockedSenderEntry[]; blockedSenders: string}> {
  const cleanKey = key.trim();
  if (!cleanKey) {
    const cur = await getSmsAndCallProtectionPolicyNative();
    return {ok: false, entries: cur.blockedEntries, blockedSenders: cur.blockedSenders};
  }
  if (isNativeAndroid()) {
    try {
      const res = await RoozhayeNative.removeBlockedEntry({key: cleanKey});
      const entries = parseBlockedEntries(res.blockedEntriesJson, res.blockedSenders);
      const blockedSenders = entries.map((e) => e.key).join('\n');
      persistBlockedListCache(blockedSenders, entries);
      return {ok: Boolean(res.ok), entries, blockedSenders};
    } catch {
      // fall through
    }
  }
  const current = await getSmsAndCallProtectionPolicyNative();
  const entries = current.blockedEntries.filter((e) => e.key.toLowerCase() !== cleanKey.toLowerCase());
  const blockedSenders = entries.map((e) => e.key).join('\n');
  persistBlockedListCache(blockedSenders, entries);
  return {ok: true, entries, blockedSenders};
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
    const today = new Date();
  const todayKey = [today.getFullYear(), String(today.getMonth()+1).padStart(2,'0'), String(today.getDate()).padStart(2,'0')].join('-');
  const payload: NativeSchedulePayload[] = schedules.filter((s) => s.completedDateKey !== (s.dateKey || todayKey)).map((s) => ({
      id: s.id,
      title: s.title,
      time: s.time,
      enabled: s.enabled,
      days: s.days,
      dateKey: s.dateKey,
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
    // Hard cap: if the native recognizer ever hangs (e.g. cancelled while
    // its offline model was loading), answer with a clear Persian error
    // instead of leaving the assistant stuck in "listening" forever.
    return await Promise.race([
      RoozhayeNative.listenOncePersian(),
      new Promise<{ok: boolean; error: string}>((resolve) =>
        setTimeout(() => {
          void stopListeningNative();
          resolve({ok: false, error: 'زمان گوش دادن تمام شد؛ دوباره بگو.'});
        }, 35000),
      ),
    ]);
  } catch (err) {
    return {ok: false, error: err instanceof Error ? err.message : 'خطای میکروفون'};
  }
}

export async function addSpeechLevelListenerNative(listener: (level:number)=>void): Promise<PluginListenerHandle|null> {
  if (!isNativeAndroid()) return null;
  try {
    return await RoozhayeNative.addListener('speechLevel', event => {
      const normalized = Math.max(0, Math.min(1, (event.rms + 2) / 12));
      listener(normalized);
    });
  } catch { return null; }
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

/** Tell Android a live voice conversation is running, so incoming SMS /
 * notification speech is deferred until it ends instead of interrupting. */
export async function setAssistantConversationActiveNative(active: boolean): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await RoozhayeNative.setAssistantConversationActive({active});
  } catch {
    // Older native builds without the method: announcements keep old behavior.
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
  mode?: string;
  ops?: string;
  caption?: string;
  photoPath?: string;
}): Promise<{
  ok: boolean;
  message?: string;
  recording?: boolean;
  savedPath?: string;
  cancelled?: boolean;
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
  links?: {title: string; url: string; snippet?: string}[];
  error?: string;
}> {
  if (!isNativeAndroid()) {
    return {ok: false, error: 'فقط در نسخه اندروید (APK) پشتیبانی می‌شود.'};
  }
  try {
    const res = await RoozhayeNative.searchWebNative({query});
    let links: {title: string; url: string; snippet?: string}[] = [];
    if (res.linksJson) {
      try {
        const parsed = JSON.parse(res.linksJson) as {title?: string; url?: string; snippet?: string}[];
        if (Array.isArray(parsed)) {
          links = parsed
            .filter((item) => item && typeof item.url === 'string' && item.url.trim())
            .map((item) => ({
              title: (item.title || item.url || 'نتیجه جستجو').trim(),
              url: String(item.url).trim(),
              snippet: item.snippet ? String(item.snippet).trim() : undefined,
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


export async function openAnnounceAccessSettingsNative(kind: 'notifications' | 'usage'): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await RoozhayeNative.openAnnounceAccessSettings({kind});
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function openVoiceInputSettingsNative(): Promise<boolean> { if(!isNativeAndroid()) return false; try{await RoozhayeNative.openVoiceInputSettings(); return true;}catch{return false;} }
