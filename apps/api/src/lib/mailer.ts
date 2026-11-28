import { config } from "./config.js";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Dev/test inbox: last emails sent, so tests and the console can read OTPs. */
export const outbox: Mail[] = [];

let transport: { sendMail(m: Mail & { from: string }): Promise<unknown> } | null = null;

export async function sendMail(m: Mail) {
  outbox.push(m);
  if (outbox.length > 50) outbox.shift();
  if (!config.smtpUrl) {
    if (!config.isTest) console.log(`\n📧 [mail → ${m.to}] ${m.subject}\n${m.text}\n`);
    return;
  }
  if (!transport) {
    const nodemailer = await import("nodemailer");
    transport = nodemailer.createTransport(config.smtpUrl);
  }
  await transport.sendMail({ ...m, from: config.mailFrom });
}
