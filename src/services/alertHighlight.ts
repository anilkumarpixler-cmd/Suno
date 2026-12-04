/**
 * A tapped login notification → Notifications shows that login's card highlighted. The tap (in
 * _layout) leaves the login's id here; the Notifications page takes it once, also when it is
 * already open (the listener).
 */

let pending: number | null = null;
const listeners = new Set<() => void>();

/** The notification of this login was tapped. */
export const requestAlertHighlight = (loginId: number) => {
  pending = loginId;
  listeners.forEach((listener) => listener());
};

/** The login to highlight, once (null: none). */
export const takeAlertHighlight = (): number | null => {
  const id = pending;
  pending = null;
  return id;
};

/** Called when a highlight is asked for. Returns the unsubscribe. */
export const onAlertHighlight = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
