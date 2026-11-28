import { batch, many, NOW } from "./db.js";

interface Notice { type: string; title: string; body: string; referenceType?: string | null; referenceId?: string | null }
export async function notify(users: string[] | "all", n: Notice) {
  try {
    const fields = [n.type, n.title, n.body, n.referenceType ?? null, n.referenceId ?? null];
    if (users === "all") {
      await batch([{ sql: `INSERT INTO notifications(user_id,type,title,body,reference_type,reference_id) SELECT id,?,?,?,?,? FROM users WHERE account_status='active' LIMIT 200`, params: fields }]);
    } else if (users.length) {
      await batch([...new Set(users)].slice(0, 100).map(id => ({ sql: `INSERT INTO notifications(user_id,type,title,body,reference_type,reference_id) VALUES(?,?,?,?,?,?)`, params: [id,...fields] })));
    }
  } catch { console.warn("In-app notification write failed"); }
}
export async function sendEventReminders() {
  const events = await many(`SELECT id,title,starts_at FROM events WHERE status='published' AND reminder_sent_at IS NULL
    AND starts_at>${NOW} AND starts_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','+24 hours') ORDER BY starts_at LIMIT 5`);
  for (const event of events) {
    const time = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(event.starts_at));
    await batch([
      { sql: `INSERT INTO notifications(user_id,type,title,body,reference_type,reference_id)
        SELECT u.id,'event_reminder',?2,?3,'event',?1 FROM users u WHERE u.account_status='active' AND
        NOT EXISTS(SELECT 1 FROM notifications n WHERE n.user_id=u.id AND n.type='event_reminder' AND n.reference_type='event' AND n.reference_id=?1) LIMIT 100`, params: [event.id,`Starting soon: ${event.title}`,`Starts ${time}`] },
      { sql: `UPDATE events SET reminder_sent_at=${NOW} WHERE id=?1 AND reminder_sent_at IS NULL AND NOT EXISTS
        (SELECT 1 FROM users u WHERE u.account_status='active' AND NOT EXISTS(SELECT 1 FROM notifications n WHERE n.user_id=u.id AND n.type='event_reminder' AND n.reference_type='event' AND n.reference_id=?1))`, params: [event.id] },
    ]);
  }
}
