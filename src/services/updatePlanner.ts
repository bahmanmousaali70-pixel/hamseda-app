export interface ApkDeltaStep {
  baseVersion: string;
  targetVersion: string;
  manifestUrl: string;
  patchUrl: string;
  patchSize: number;
  targetSize: number;
}

export type ApkUpdatePlan =
  | {
      kind: 'delta';
      installedVersion: string;
      targetVersion: string;
      steps: ApkDeltaStep[];
      totalPatchSize: number;
    }
  | {
      kind: 'full-confirmation';
      installedVersion: string;
      targetVersion: string;
      steps: [];
      totalPatchSize: 0;
    }
  | {
      kind: 'none';
      installedVersion: string;
      targetVersion: string;
      steps: [];
      totalPatchSize: 0;
    };

function versionParts(value: string): number[] | null {
  const match = value.match(/^(\d+)\.(\d+)\.(\d+)$/);
  return match ? match.slice(1).map(Number) : null;
}

export function compareUpdateVersions(a: string, b: string): number {
  const x = versionParts(a);
  const y = versionParts(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  }
  return 0;
}

function isUsableStep(step: ApkDeltaStep, installedVersion: string, targetVersion: string): boolean {
  return !!versionParts(step.baseVersion) && !!versionParts(step.targetVersion) &&
    compareUpdateVersions(step.baseVersion, installedVersion) >= 0 &&
    compareUpdateVersions(step.baseVersion, step.targetVersion) < 0 &&
    compareUpdateVersions(step.targetVersion, targetVersion) <= 0 &&
    step.manifestUrl.length > 0 && step.patchUrl.length > 0 &&
    Number.isFinite(step.patchSize) && step.patchSize > 0 &&
    (!step.targetSize || step.patchSize < step.targetSize);
}

/**
 * Finds the cheapest exact delta path from the installed APK to the target.
 * A path may be direct (1677 -> 1680) or chained through intermediate
 * releases (1677 -> 1678 -> 1679 -> 1680). If no exact path exists the
 * result deliberately asks for explicit full-download confirmation instead
 * of silently selecting the full APK.
 */
export function planApkUpdate(
  installedVersion: string,
  targetVersion: string,
  availableSteps: ApkDeltaStep[],
): ApkUpdatePlan {
  if (!versionParts(installedVersion) || !versionParts(targetVersion) ||
      compareUpdateVersions(targetVersion, installedVersion) <= 0) {
    return {kind: 'none', installedVersion, targetVersion, steps: [], totalPatchSize: 0};
  }

  const edges = availableSteps.filter(step => isUsableStep(step, installedVersion, targetVersion));
  const best = new Map<string, {cost: number; steps: ApkDeltaStep[]}>();
  best.set(installedVersion, {cost: 0, steps: []});

  // Versions only move forward, so relaxing edges in target-version order
  // is enough to find the cheapest chain without a general graph search.
  const ordered = [...edges].sort((a, b) =>
    compareUpdateVersions(a.targetVersion, b.targetVersion) ||
    compareUpdateVersions(a.baseVersion, b.baseVersion) ||
    a.patchSize - b.patchSize);
  for (const edge of ordered) {
    const from = best.get(edge.baseVersion);
    if (!from) continue;
    const cost = from.cost + edge.patchSize;
    const existing = best.get(edge.targetVersion);
    if (!existing || cost < existing.cost ||
        (cost === existing.cost && from.steps.length + 1 < existing.steps.length)) {
      best.set(edge.targetVersion, {cost, steps: [...from.steps, edge]});
    }
  }

  const found = best.get(targetVersion);
  if (!found || found.steps.length === 0) {
    return {kind: 'full-confirmation', installedVersion, targetVersion, steps: [], totalPatchSize: 0};
  }
  return {
    kind: 'delta',
    installedVersion,
    targetVersion,
    steps: found.steps,
    totalPatchSize: found.cost,
  };
}

export interface PartialDownloadState {
  targetVersion: string;
  mode?: string;
  patchPartBytes: number;
  fullPartBytes: number;
}

/**
 * A paused partial is resumable only when it belongs to the currently
 * selected plan. In particular, an old paused full APK must never be
 * resumed automatically after a delta path has been found, and a full
 * partial needs a fresh explicit confirmation in this session.
 */
export function resumablePartialBytes(
  state: PartialDownloadState | null | undefined,
  plan: ApkUpdatePlan | null | undefined,
  explicitFullConfirmed: boolean,
): number {
  if (!state || !plan || state.targetVersion !== plan.targetVersion) return 0;
  if (plan.kind === 'delta' && state.mode === 'delta') {
    return Math.max(0, state.patchPartBytes || 0);
  }
  if (plan.kind === 'full-confirmation' && explicitFullConfirmed && state.mode === 'full') {
    return Math.max(0, state.fullPartBytes || 0);
  }
  return 0;
}
