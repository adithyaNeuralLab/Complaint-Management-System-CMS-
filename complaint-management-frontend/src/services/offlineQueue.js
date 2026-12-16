const OFFLINE_QUEUE_KEY = "cms_offline_complaint_queue_v1";
let draftSequence = 0;

export function loadOfflineDrafts() {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineDrafts(list) {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function enqueueOfflineDraft(payload) {
  const queue = loadOfflineDrafts();
  const entry = {
    draftId: `DRAFT-${Date.now()}-${++draftSequence}`,
    savedAt: new Date().toISOString(),
    payload,
  };
  const next = [...queue, entry];
  saveOfflineDrafts(next);
  return next;
}

export function removeOfflineDraft(draftId) {
  const next = loadOfflineDrafts().filter((item) => item.draftId !== draftId);
  saveOfflineDrafts(next);
  return next;
}
