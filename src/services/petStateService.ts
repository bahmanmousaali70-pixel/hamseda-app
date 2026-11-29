export type PetMode = 'active' | 'calm' | 'sleep';

export type PetBehavior =
  | 'idle'
  | 'look_around'
  | 'walk'
  | 'jump_happy'
  | 'wave'
  | 'sit_rest'
  | 'sleep'
  | 'wake_up'
  | 'tap_react'
  | 'think_surprise'
  | 'celebrate'
  | 'eat'
  | 'drink'
  | 'knock_glass'
  | 'knock_glass_hard';

export type PetHitZone = 'head' | 'headphones' | 'torso' | 'limbs';

export interface PetDecayCarry {
  hunger: number;
  hydration: number;
  happiness: number;
}

export interface PetPersistedState {
  mode: PetMode;
  hunger: number; // 0..100 (higher = fuller)
  hydration: number; // 0..100 (higher = hydrated)
  happiness: number; // 0..100
  lastFedAt: number;
  lastWateredAt: number;
  lastInteractionAt: number;
  lastDecayCheckAt: number;
  totalInteractions: number;
  lastGreetingIndex: number;
  decayCarry?: PetDecayCarry;
}

export const PET_DECAY_CONFIG = {
  tickIntervalMs: 60_000,
  minElapsedMs: 60_000,
  maxElapsedHours: 24,
  ratesPerHour: {
    hunger: 2.2,
    hydration: 2.6,
    happiness: 1.1,
  },
  modeMultipliers: {
    active: 1,
    calm: 0.8,
    sleep: 0.55,
  },
  maxSingleDrop: {
    hunger: 28,
    hydration: 30,
    happiness: 18,
  },
  floors: {
    hunger: 25,
    hydration: 25,
    happiness: 40,
  },
} as const;

const PET_STATE_STORAGE_KEY = 'refigho_pet_state_v1';

function clampStat(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function clampCarry(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(0.9999, value);
}

function normalizeDecayCarry(carry?: Partial<PetDecayCarry>): PetDecayCarry {
  return {
    hunger: clampCarry(carry?.hunger),
    hydration: clampCarry(carry?.hydration),
    happiness: clampCarry(carry?.happiness),
  };
}

function stepDecayStat(
  current: number,
  carry: number,
  rawDrop: number,
  maxDrop: number,
  floor: number
): {value: number; carry: number} {
  const safeCurrent = clampStat(current);
  if (safeCurrent <= floor) {
    return {value: safeCurrent, carry: 0};
  }
  const boundedRaw = Math.min(maxDrop, Math.max(0, rawDrop));
  const total = Math.max(0, carry) + boundedRaw;
  const wholeDrop = Math.floor(total);
  const nextValue = Math.max(floor, clampStat(safeCurrent - wholeDrop));
  const nextCarry = nextValue <= floor ? 0 : Math.min(0.9999, total - wholeDrop);
  return {value: nextValue, carry: nextCarry};
}

export function createDefaultPetState(now = Date.now()): PetPersistedState {
  return {
    mode: 'active',
    hunger: 76,
    hydration: 78,
    happiness: 84,
    lastFedAt: now,
    lastWateredAt: now,
    lastInteractionAt: now,
    lastDecayCheckAt: now,
    totalInteractions: 0,
    lastGreetingIndex: -1,
    decayCarry: {hunger: 0, hydration: 0, happiness: 0},
  };
}

export function applyElapsedDecay(state: PetPersistedState, now = Date.now()): PetPersistedState {
  if (!Number.isFinite(now) || now <= 0) return state;

  // Guard against clock rollback or corrupted future/invalid timestamps so decay never freezes or goes negative
  if (
    !Number.isFinite(state.lastDecayCheckAt) ||
    state.lastDecayCheckAt <= 0 ||
    now < state.lastDecayCheckAt
  ) {
    return {
      ...state,
      hunger: clampStat(state.hunger),
      hydration: clampStat(state.hydration),
      happiness: clampStat(state.happiness),
      lastDecayCheckAt: now,
      decayCarry: normalizeDecayCarry(state.decayCarry),
    };
  }

  const elapsedMs = now - state.lastDecayCheckAt;
  if (elapsedMs < PET_DECAY_CONFIG.minElapsedMs) return state;

  const elapsedHours = Math.min(
    PET_DECAY_CONFIG.maxElapsedHours,
    elapsedMs / (1000 * 60 * 60)
  );
  const decayMultiplier = PET_DECAY_CONFIG.modeMultipliers[state.mode] ?? 1;
  const prevCarry = normalizeDecayCarry(state.decayCarry);

  const hungerStep = stepDecayStat(
    state.hunger,
    prevCarry.hunger,
    elapsedHours * PET_DECAY_CONFIG.ratesPerHour.hunger * decayMultiplier,
    PET_DECAY_CONFIG.maxSingleDrop.hunger,
    PET_DECAY_CONFIG.floors.hunger
  );
  const hydrationStep = stepDecayStat(
    state.hydration,
    prevCarry.hydration,
    elapsedHours * PET_DECAY_CONFIG.ratesPerHour.hydration * decayMultiplier,
    PET_DECAY_CONFIG.maxSingleDrop.hydration,
    PET_DECAY_CONFIG.floors.hydration
  );
  const happinessStep = stepDecayStat(
    state.happiness,
    prevCarry.happiness,
    elapsedHours * PET_DECAY_CONFIG.ratesPerHour.happiness * decayMultiplier,
    PET_DECAY_CONFIG.maxSingleDrop.happiness,
    PET_DECAY_CONFIG.floors.happiness
  );

  return {
    ...state,
    hunger: hungerStep.value,
    hydration: hydrationStep.value,
    happiness: happinessStep.value,
    lastDecayCheckAt: now,
    decayCarry: {
      hunger: hungerStep.carry,
      hydration: hydrationStep.carry,
      happiness: happinessStep.carry,
    },
  };
}

export function loadPetState(now = Date.now()): PetPersistedState {
  try {
    const raw = localStorage.getItem(PET_STATE_STORAGE_KEY);
    if (!raw) return createDefaultPetState(now);
    const parsed = JSON.parse(raw) as Partial<PetPersistedState>;
    const validMode: PetMode =
      parsed.mode === 'active' || parsed.mode === 'calm' || parsed.mode === 'sleep'
        ? parsed.mode
        : 'active';
    const base: PetPersistedState = {
      mode: validMode,
      hunger: typeof parsed.hunger === 'number' ? clampStat(parsed.hunger) : 76,
      hydration: typeof parsed.hydration === 'number' ? clampStat(parsed.hydration) : 78,
      happiness: typeof parsed.happiness === 'number' ? clampStat(parsed.happiness) : 84,
      lastFedAt:
        typeof parsed.lastFedAt === 'number' && Number.isFinite(parsed.lastFedAt)
          ? Math.min(now, parsed.lastFedAt)
          : now,
      lastWateredAt:
        typeof parsed.lastWateredAt === 'number' && Number.isFinite(parsed.lastWateredAt)
          ? Math.min(now, parsed.lastWateredAt)
          : now,
      lastInteractionAt:
        typeof parsed.lastInteractionAt === 'number' && Number.isFinite(parsed.lastInteractionAt)
          ? Math.min(now, parsed.lastInteractionAt)
          : now,
      lastDecayCheckAt:
        typeof parsed.lastDecayCheckAt === 'number' && Number.isFinite(parsed.lastDecayCheckAt)
          ? parsed.lastDecayCheckAt
          : now,
      totalInteractions:
        typeof parsed.totalInteractions === 'number' && parsed.totalInteractions >= 0
          ? Math.floor(parsed.totalInteractions)
          : 0,
      lastGreetingIndex:
        typeof parsed.lastGreetingIndex === 'number' ? parsed.lastGreetingIndex : -1,
      decayCarry: normalizeDecayCarry(parsed.decayCarry),
    };
    return applyElapsedDecay(base, now);
  } catch {
    return createDefaultPetState(now);
  }
}

export function savePetState(state: PetPersistedState): void {
  try {
    localStorage.setItem(PET_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

/**
 * Reads user's display name directly from existing app settings (`settings.myName`)
 * without creating any duplicate pet-specific name storage.
 */
export function resolvePetUserName(settingsMyName?: string): {
  displayName: string;
  hasCustomName: boolean;
} {
  const cleaned = typeof settingsMyName === 'string' ? settingsMyName.trim() : '';
  if (!cleaned || cleaned === 'من') {
    return {displayName: 'رفیق', hasCustomName: false};
  }
  return {displayName: cleaned, hasCustomName: true};
}

export function pickPersonalizedGreeting(
  userName: string,
  lastIndex: number
): {text: string; behavior: PetBehavior; index: number} {
  const templates: {text: string; behavior: PetBehavior}[] = [
    {
      text: `سلام ${userName} عزیز! خیلی خوشحالم که اومدی پیشم. امروز حالت چطوره؟`,
      behavior: 'wave',
    },
    {
      text: `به به، ${userName}! من رفیقو هستم و کلی انرژی دارم که کنارت باشم!`,
      behavior: 'jump_happy',
    },
    {
      text: `خوش اومدی ${userName} جان! یکم با هم قدم بزنیم یا کارهای امروز رو ردیف کنیم؟`,
      behavior: 'walk',
    },
    {
      text: `سلام ${userName}! داشتم به کارهای قشنگ امروز فکر می‌کردم که یهو سر رسیدی!`,
      behavior: 'think_surprise',
    },
  ];
  let index = Math.floor(Math.random() * templates.length);
  if (templates.length > 1 && index === lastIndex) {
    index = (index + 1) % templates.length;
  }
  const chosen = templates[index];
  return {text: chosen.text, behavior: chosen.behavior, index};
}

export function buildTapReaction(
  zone: PetHitZone,
  userName: string,
  wasSleeping: boolean
): {text: string; behavior: PetBehavior} {
  if (wasSleeping) {
    return {
      text: `آخیش... بیدار شدم ${userName} جان! خوابم داشت می‌برد، الان کاملاً سرحالم!`,
      behavior: 'wake_up',
    };
  }
  switch (zone) {
    case 'headphones':
      return {
        text: `هدفون فیروزه‌ایم رو دوست داری ${userName}؟ همیشه باهاش حواسم به صدات هست!`,
        behavior: 'think_surprise',
      };
    case 'head':
      return {
        text: `آخی ${userName}! وقتی سرم رو نوازش می‌کنی کلی حالم خوب می‌شه!`,
        behavior: 'tap_react',
      };
    case 'torso':
      return {
        text: `قلقلکم اومد ${userName}! ببین چقدر خوشحال شدم!`,
        behavior: 'jump_happy',
      };
    case 'limbs':
    default:
      return {
        text: `بزن قدش ${userName}! آماده‌ام با هم حرکت کنیم!`,
        behavior: 'wave',
      };
  }
}

export function applyFeedInteraction(
  state: PetPersistedState,
  userName: string,
  now = Date.now()
): {nextState: PetPersistedState; text: string} {
  const settled = applyElapsedDecay(state, now);
  const carry = normalizeDecayCarry(settled.decayCarry);
  const nextState: PetPersistedState = {
    ...settled,
    mode: settled.mode === 'sleep' ? 'active' : settled.mode,
    hunger: clampStat(settled.hunger + 24),
    happiness: clampStat(settled.happiness + 10),
    lastFedAt: now,
    lastInteractionAt: now,
    lastDecayCheckAt: now,
    totalInteractions: settled.totalInteractions + 1,
    decayCarry: {
      ...carry,
      hunger: 0,
    },
  };
  const text =
    nextState.hunger >= 96
      ? `به به، حسابی سیر شدم ${userName} جان! دستت درد نکنه، کلی انرژی گرفتم.`
      : `نوش جونم! مرسی ${userName} عزیز، این خوراکی خیلی چسبید!`;
  return {nextState, text};
}

export function applyWaterInteraction(
  state: PetPersistedState,
  userName: string,
  now = Date.now()
): {nextState: PetPersistedState; text: string} {
  const settled = applyElapsedDecay(state, now);
  const carry = normalizeDecayCarry(settled.decayCarry);
  const nextState: PetPersistedState = {
    ...settled,
    mode: settled.mode === 'sleep' ? 'active' : settled.mode,
    hydration: clampStat(settled.hydration + 26),
    happiness: clampStat(settled.happiness + 8),
    lastWateredAt: now,
    lastInteractionAt: now,
    lastDecayCheckAt: now,
    totalInteractions: settled.totalInteractions + 1,
    decayCarry: {
      ...carry,
      hydration: 0,
    },
  };
  const text =
    nextState.hydration >= 96
      ? `آخ چقدر خنک و گوارا بود ${userName}! دیگه اصلاً تشنه نیستم، ممنونم!`
      : `تشکر ${userName} جان! آب خنک واقعاً سرحالم آورد.`;
  return {nextState, text};
}

export function getBehaviorLabelFa(behavior: PetBehavior): string {
  switch (behavior) {
    case 'idle':
      return 'آرام و آماده';
    case 'look_around':
      return 'نگاه به اطراف';
    case 'walk':
      return 'قدم زدن کوتاه';
    case 'jump_happy':
      return 'پرش و شادی';
    case 'wave':
      return 'دست تکان دادن';
    case 'sit_rest':
      return 'نشستن و استراحت';
    case 'sleep':
      return 'در حال خواب';
    case 'wake_up':
      return 'بیدار شدن';
    case 'tap_react':
      return 'واکنش به لمس';
    case 'think_surprise':
      return 'فکر و تعجب';
    case 'celebrate':
      return 'خوشحالی و تشکر';
    case 'eat':
      return 'در حال غذا خوردن';
    case 'drink':
      return 'در حال نوشیدن آب';
    case 'knock_glass':
      return 'تق‌تق آرام به شیشه';
    case 'knock_glass_hard':
      return 'ضربه محکم به شیشه';
  }
}
