export const ACCOUNT_EVENT = 'jobgenie:account-deleted';
export function clearAccountStorage(storage, userId) {
  if (!storage || !userId) return;
  const keys = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key === `jobgenie:web-onboarding:v1:${userId}` || key?.startsWith(`jobgenie.feedback.web.${userId}.`)) keys.push(key);
  }
  keys.forEach(key => storage.removeItem(key));
}
export function finishAccountDeletion(userId) {
  for (const type of ['localStorage', 'sessionStorage']) {
    try { clearAccountStorage(window[type], userId); } catch { /* Storage can be disabled. Server deletion remains authoritative. */ }
  }
  const event = { userId, type: 'deleted' };
  try { const channel = new BroadcastChannel(ACCOUNT_EVENT); channel.postMessage(event); channel.close(); } catch { /* Use storage events where channels are unavailable. */ }
  try { localStorage.setItem(ACCOUNT_EVENT, JSON.stringify(event)); localStorage.removeItem(ACCOUNT_EVENT); } catch { /* Other tabs still fail server session validation. */ }
  window.location.replace('/login?account=deleted');
}
