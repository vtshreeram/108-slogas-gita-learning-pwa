import { useCallback, useEffect, useState } from "react";
import { readReminder, reminderSupported, setReminderEnabled, writeReminder, writeReminderNote, type ReminderSettings } from "@/lib/reminder";

/** Daily reminder settings for this account, and the note the service worker reads. */
export function useReminder(uid: string | null, due: number, practicedDate: string) {
  const [settings, setSettings] = useState<ReminderSettings>({ enabled: false, hour: 19 });
  const [supported, setSupported] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => { setSupported(reminderSupported()); if (uid) setSettings(readReminder(uid)); }, [uid]);

  // The worker sees the latest due count and practice day (it never notifies after practice that day).
  useEffect(() => {
    if (!uid || !supported) return;
    void writeReminderNote({ ...settings, due, practicedDate }).catch(() => {});
  }, [uid, supported, settings, due, practicedDate]);

  const update = useCallback(async (next: ReminderSettings) => {
    if (!uid) return;
    setMessage("");
    if (next.enabled !== settings.enabled) {
      const problem = await setReminderEnabled(next.enabled).catch(() => "Could not change the reminder.");
      if (problem) { setMessage(problem); return; }
    }
    writeReminder(uid, next);
    setSettings(next);
  }, [uid, settings.enabled]);

  return { settings, supported, message, update };
}
