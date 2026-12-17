import type { Account } from './hnClient';

/**
 * One action to finish after the user logs in, e.g. the upvote that sent them
 * to the login screen. Only the latest one is kept.
 */
let pending: ((a: Account) => void) | null = null;

export function setAfterLogin(fn: (a: Account) => void) {
  pending = fn;
}

export function runAfterLogin(a: Account) {
  const fn = pending;
  pending = null;
  fn?.(a);
}

export function clearAfterLogin() {
  pending = null;
}
