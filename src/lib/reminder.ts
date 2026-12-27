/**
 * Daily reminder (browser side). The rule that decides whether to notify lives in the service worker
 * (`reminderText` in scripts/service-worker-template.js); the app only keeps its note up to date.
 * Periodic Background Sync exists in installed Chrome/Edge (Android and desktop); elsewhere the setting is hidden.
 */
export const REMINDER_CACHE = "gita-reminder-v1";
export const REMINDER_TAG = "gita-daily-reminder";
export const REMINDER_HOURS = [[7, "Morning"], [12, "Midday"], [19, "Evening"]] as const;

export type ReminderSettings = { enabled: boolean; hour: number };
export type ReminderNote = ReminderSettings & { due: number; practicedDate: string; shownDate?: string };

const settingsKey = (uid: string) => `gita-reminder-v1:${uid}`;
export function readReminder(uid: string): ReminderSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(settingsKey(uid)) ?? "null");
    if (raw && typeof raw.enabled === "boolean" && REMINDER_HOURS.some(([h]) => h === raw.hour)) return { enabled: raw.enabled, hour: raw.hour };
  } catch { /* default */ }
  return { enabled: false, hour: 19 };
}
export const writeReminder = (uid: string, settings: ReminderSettings) => localStorage.setItem(settingsKey(uid), JSON.stringify(settings));

type PeriodicSyncRegistration = ServiceWorkerRegistration & { periodicSync?: { register(tag: string, options: { minInterval: number }): Promise<void>; unregister(tag: string): Promise<void> } };

export function reminderSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "Notification" in window && "PeriodicSyncManager" in window;
}

/** Turn the reminder on (asks for notification permission) or off. Returns why it could not be turned on, if so. */
export async function setReminderEnabled(enabled: boolean): Promise<string | null> {
  const registration = await navigator.serviceWorker.ready as PeriodicSyncRegistration;
  if (!registration.periodicSync) return "Reminders are not available in this browser.";
  if (!enabled) { await registration.periodicSync.unregister(REMINDER_TAG).catch(() => {}); return null; }
  if ((await Notification.requestPermission()) !== "granted") return "Allow notifications for this app to get a reminder.";
  try {
    // The browser decides the real cadence (based on how often the app is used); the worker shows at most one a day.
    await registration.periodicSync.register(REMINDER_TAG, { minInterval: 4 * 60 * 60 * 1000 });
  } catch {
    return "Install the app on your home screen to get a daily reminder.";
  }
  return null;
}

/** Keep the worker's note current: due count, last practice day and the chosen hour. Keeps the day it last showed. */
export async function writeReminderNote(note: Omit<ReminderNote, "shownDate">) {
  if (typeof caches === "undefined") return;
  const cache = await caches.open(REMINDER_CACHE);
  const previous = await (await cache.match("/__reminder"))?.json().catch(() => null) as ReminderNote | null;
  await cache.put("/__reminder", new Response(JSON.stringify({ ...note, shownDate: previous?.shownDate }), { headers: { "Content-Type": "application/json" } }));
}
