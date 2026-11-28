import { readFileSync } from "node:fs";
import { config } from "./config.js";
import { db, many } from "./db.js";

interface Notice {
  type: string;
  title: string;
  body: string;
  referenceType?: string | null;
  referenceId?: string | null;
}

let messaging: any = null;
let pushInit: Promise<void> | null = null;

async function initPush() {
  if (!config.firebaseServiceAccount) return;
  try {
    const { initializeApp, getApps, cert } = await import("firebase-admin/app");
    const { getMessaging } = await import("firebase-admin/messaging");
    const cred = JSON.parse(readFileSync(config.firebaseServiceAccount, "utf8"));
    messaging = getMessaging(getApps()[0] ?? initializeApp({ credential: cert(cred) }));
  } catch (e) {
    console.warn("FCM disabled: could not initialise firebase-admin", e);
  }
}

async function push(userIds: string[] | "all", n: Notice) {
  pushInit ??= initPush();
  await pushInit;
  if (!messaging) return;
  const tokens = userIds === "all"
    ? await many<{ token: string }>(`SELECT f.token FROM fcm_tokens f JOIN users u ON u.id=f.user_id WHERE u.account_status='active'`)
    : await many<{ token: string }>(`SELECT token FROM fcm_tokens WHERE user_id = ANY($1::uuid[])`, [userIds]);
  for (let i = 0; i < tokens.length; i += 500) {
    const batch = tokens.slice(i, i + 500).map((t) => t.token);
    const res = await messaging.sendEachForMulticast({
      tokens: batch,
      notification: { title: n.title, body: n.body },
      data: { type: n.type, referenceType: n.referenceType ?? "", referenceId: n.referenceId ?? "" },
    });
    // Drop tokens FCM reports as dead.
    const dead = res.responses
      .map((r: any, idx: number) => (!r.success && /registration-token-not-registered|invalid-argument/.test(r.error?.code ?? "") ? batch[idx] : null))
      .filter(Boolean);
    if (dead.length) await db.query(`DELETE FROM fcm_tokens WHERE token = ANY($1::text[])`, [dead]);
  }
}

/** In-app notification rows + best-effort FCM push. Never throws into the request path. */
export async function notify(userIds: string[] | "all", n: Notice) {
  try {
    if (userIds !== "all") {
      userIds = [...new Set(userIds)];
      if (!userIds.length) return;
      await db.query(
        `INSERT INTO notifications (user_id, type, title, body, reference_type, reference_id)
         SELECT unnest($1::uuid[]), $2, $3, $4, $5, $6`,
        [userIds, n.type, n.title, n.body, n.referenceType ?? null, n.referenceId ?? null],
      );
    } else {
      await db.query(
        `INSERT INTO notifications (user_id, type, title, body, reference_type, reference_id)
         SELECT id, $1, $2, $3, $4, $5 FROM users WHERE account_status='active'`,
        [n.type, n.title, n.body, n.referenceType ?? null, n.referenceId ?? null],
      );
    }
    push(userIds, n).catch((e) => console.warn("push failed", e));
  } catch (e) {
    console.error("notify failed", e);
  }
}

/** Event reminders: published events starting within 24h get one broadcast reminder. */
export async function sendEventReminders() {
  const due = await many(
    `UPDATE events SET reminder_sent_at = now()
     WHERE status='published' AND reminder_sent_at IS NULL AND starts_at > now() AND starts_at <= now() + interval '24 hours'
     RETURNING id, title, starts_at`,
  );
  for (const e of due) {
    const when = new Date(e.starts_at).toLocaleString("en-PH", { timeZone: "Asia/Manila", weekday: "short", hour: "numeric", minute: "2-digit" });
    await notify("all", { type: "event_reminder", title: `Starting soon: ${e.title}`, body: `Starts ${when}`, referenceType: "event", referenceId: e.id });
  }
}
