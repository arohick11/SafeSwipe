const DEFAULT_WINDOW_MINUTES = 15;

const state = {
  windowMinutes: DEFAULT_WINDOW_MINUTES,
  items: [],
  totals: {
    amount: 0,
    count: 0,
    flagged: 0,
  },
};

function getCutoff(timestamp) {
  const ms = state.windowMinutes * 60 * 1000;
  return new Date(timestamp.getTime() - ms);
}

function normalizeTimestamp(raw) {
  if (!raw) {
    return new Date();
  }

  if (typeof raw.toDate === 'function') {
    return raw.toDate();
  }

  const candidate = new Date(raw);
  if (Number.isNaN(candidate.getTime())) {
    return new Date();
  }

  return candidate;
}

function pruneWindow(cutoff) {
  while (state.items.length && state.items[0].timestamp < cutoff) {
    const removed = state.items.shift();
    state.totals.amount -= removed.amount;
    state.totals.count -= 1;
    if (removed.flagged) {
      state.totals.flagged -= 1;
    }
  }
}

function updateSlidingWindow(entry) {
  const timestamp = normalizeTimestamp(entry?.createdAt);
  const normalized = {
    timestamp,
    amount: Number(entry?.transactionAmount) || 0,
    flagged: Boolean(entry?.flagged),
  };

  state.items.push(normalized);
  state.totals.amount += normalized.amount;
  state.totals.count += 1;
  if (normalized.flagged) {
    state.totals.flagged += 1;
  }

  const cutoff = getCutoff(timestamp);
  pruneWindow(cutoff);

  return {
    windowSize: state.items.length,
    amount: Number(state.totals.amount.toFixed(2)),
    count: state.totals.count,
    flagged: state.totals.flagged,
    windowMinutes: state.windowMinutes,
  };
}

function setWindowMinutes(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return state.windowMinutes;
  }

  state.windowMinutes = minutes;
  if (state.items.length === 0) {
    return state.windowMinutes;
  }

  pruneWindow(getCutoff(new Date()));
  return state.windowMinutes;
}

function resetSlidingWindow() {
  state.items = [];
  state.totals = { amount: 0, count: 0, flagged: 0 };
}

export { updateSlidingWindow, setWindowMinutes, resetSlidingWindow, DEFAULT_WINDOW_MINUTES };
