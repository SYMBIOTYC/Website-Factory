export const RUN_STATES = Object.freeze({
  REQUESTED: 'REQUESTED',
  SPECIFIED: 'SPECIFIED',
  IMPLEMENTING: 'IMPLEMENTING',
  BUILT: 'BUILT',
  VISUAL_QA: 'VISUAL_QA',
  E2E_QA: 'E2E_QA',
  READY_FOR_RELEASE: 'READY_FOR_RELEASE',
  DEPLOYED: 'DEPLOYED',
  FAILED: 'FAILED'
});

const TRANSITIONS = Object.freeze({
  REQUESTED: new Set(['SPECIFIED', 'FAILED']),
  SPECIFIED: new Set(['IMPLEMENTING', 'FAILED']),
  IMPLEMENTING: new Set(['BUILT', 'FAILED']),
  BUILT: new Set(['VISUAL_QA', 'FAILED']),
  VISUAL_QA: new Set(['E2E_QA', 'FAILED']),
  E2E_QA: new Set(['READY_FOR_RELEASE', 'FAILED']),
  READY_FOR_RELEASE: new Set(['DEPLOYED', 'FAILED']),
  DEPLOYED: new Set(),
  FAILED: new Set()
});

export function canTransition(from, to) {
  return TRANSITIONS[from]?.has(to) ?? false;
}

export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new Error(`Invalid run transition: ${from} -> ${to}`);
  }
}
