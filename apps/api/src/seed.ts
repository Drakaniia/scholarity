/**
 * Seeds roles' admin account plus sample CMU content so the apps open in a working state.
 * Sample content is marked as such; replace with real university data before launch.
 * Campus coordinates are approximate and must be surveyed by the campus planning office.
 */
import { pathToFileURL } from "node:url";
import { db, one, migrate, closeDb } from "./lib/db.js";
import { hashPassword } from "./lib/auth.js";
import { config } from "./lib/config.js";

const DEMO_PASSWORD = "Scholarity2026!";

const LOCATIONS: [string, string, string, string, string | null, string | null, number, number, number, number][] = [
  // name, code, category, description, offices, hours, lat, lng, svgX, svgY
  ["Administration Building", "ADMIN", "administrative", "Seat of university administration. Houses the Office of the President and the main student service windows.", "Office of the President\nOffice of the University Registrar\nCashier\nOffice of Student Affairs", "Mon–Fri 8:00 AM – 5:00 PM", 7.8601, 125.0518, 500, 470],
  ["University Library", "LIB", "library", "Main library with reading halls, a Filipiniana section, theses archive and e-resource terminals.", "Circulation\nFilipiniana & Theses\nE-Library", "Mon–Sat 7:30 AM – 7:00 PM", 7.8594, 125.0527, 585, 520],
  ["College of Information Sciences and Computing", "CISC", "college", "Computer laboratories, faculty offices and the Dean's office for IT and computer science programs.", "Dean's Office\nComputer Labs 1–6", "Mon–Fri 7:00 AM – 6:00 PM", 7.8609, 125.0534, 640, 410],
  ["College of Agriculture", "CA", "college", "CMU's founding discipline. Departments of agronomy, animal science, horticulture and soil science.", "Dean's Office\nDepartment of Agronomy\nDepartment of Animal Science", "Mon–Fri 8:00 AM – 5:00 PM", 7.8622, 125.0503, 380, 300],
  ["College of Arts and Sciences", "CAS", "college", "Home of the natural sciences, mathematics, social sciences and humanities departments.", "Dean's Office\nDepartment of Biology\nDepartment of Mathematics", "Mon–Fri 8:00 AM – 5:00 PM", 7.8588, 125.0507, 410, 580],
  ["College of Engineering", "COE", "college", "Civil, agricultural & biosystems, electrical and mechanical engineering programs and shop facilities.", "Dean's Office\nEngineering Shops", "Mon–Fri 8:00 AM – 5:00 PM", 7.8615, 125.0548, 760, 360],
  ["College of Education", "CED", "college", "Teacher education programs and the laboratory high school coordination office.", "Dean's Office", "Mon–Fri 8:00 AM – 5:00 PM", 7.8578, 125.0522, 540, 660],
  ["College of Business and Management", "CBM", "college", "Accountancy, business administration and agribusiness programs.", "Dean's Office", "Mon–Fri 8:00 AM – 5:00 PM", 7.8583, 125.0540, 700, 620],
  ["College of Veterinary Medicine", "CVM", "college", "Veterinary teaching hospital and clinical laboratories.", "Dean's Office\nVeterinary Teaching Hospital", "Mon–Sat 8:00 AM – 5:00 PM", 7.8634, 125.0520, 520, 200],
  ["College of Forestry and Environmental Science", "CFES", "college", "Forestry, environmental science and the university's watershed research programs.", "Dean's Office", "Mon–Fri 8:00 AM – 5:00 PM", 7.8640, 125.0490, 270, 160],
  ["College of Nursing", "CON", "college", "Nursing skills laboratories and clinical coordination.", "Dean's Office\nSkills Lab", "Mon–Fri 8:00 AM – 5:00 PM", 7.8571, 125.0505, 400, 730],
  ["College of Human Ecology", "CHE", "college", "Food science, nutrition, hospitality and family life programs.", "Dean's Office", "Mon–Fri 8:00 AM – 5:00 PM", 7.8596, 125.0495, 300, 500],
  ["University Hospital", "HOSP", "health", "Campus hospital offering outpatient consultations, emergency care and annual student medical clearance.", "Emergency Room\nOut-Patient Department\nDental Clinic", "Open 24 hours (ER)", 7.8566, 125.0532, 620, 780],
  ["University Gymnasium", "GYM", "sports", "Indoor court and venue for convocations, intramurals and graduation rites.", null, "Event-based", 7.8605, 125.0560, 880, 450],
  ["Oval & Athletic Grounds", "OVAL", "sports", "Track oval and open field used for PE classes, the Charter Day parade and intramurals.", null, "5:00 AM – 7:00 PM", 7.8590, 125.0565, 900, 560],
  ["Men's Dormitory", "MDORM", "dormitory", "On-campus residence hall for male students.", "Dorm Manager's Office", "Curfew 10:00 PM", 7.8625, 125.0558, 840, 260],
  ["Ladies' Dormitory", "LDORM", "dormitory", "On-campus residence hall for female students.", "Dorm Manager's Office", "Curfew 10:00 PM", 7.8630, 125.0540, 700, 230],
  ["University Cafeteria", "CAFE", "dining", "Main canteen near the academic core.", null, "Mon–Sat 6:30 AM – 7:00 PM", 7.8598, 125.0538, 680, 500],
  ["Mt. Musuan Viewpoint", "MUSUAN", "landmark", "Trail head facing Mt. Musuan (Mt. Calayo), the volcano that overlooks the campus and a popular hike for freshmen.", null, "Daylight hours, register at the guard post", 7.8700, 125.0610, 960, 60],
  ["Main Gate", "GATE", "landmark", "University main entrance along the Sayre Highway.", "Security Office", "Open 24 hours", 7.8560, 125.0480, 150, 860],
];

const INFO: [string, string, string, string, number][] = [
  ["founding", "From Mindanao Agricultural School to CMU", "history",
    "Central Mindanao University traces its roots to the **Mindanao Agricultural School**, established in **1910** in Kabacan, Cotabato.\n\nThe school became the **Mindanao Agricultural College** in the 1950s and moved to its present site in **Musuan, Maramag, Bukidnon** in 1956. On **June 18, 1965**, Republic Act No. 4498 converted the college into **Central Mindanao University**.\n\n_Sample content — verify dates and wording with the University Archives before launch._", 1],
  ["campus", "A university at the foot of a volcano", "geography",
    "The CMU campus spans a large agricultural reservation in Musuan, dominated by **Mt. Musuan** (also called Mt. Calayo), an active volcano monitored by PHIVOLCS. The land supports teaching farms, forests and research stations.\n\n_Sample content._", 1],
  ["charter-day", "Charter Day", "traditions",
    "Every June the university commemorates its conversion into a university with a parade, convocation and alumni homecoming.\n\n_Sample content._", 1],
  ["musuan-climb", "The Musuan Climb", "traditions",
    "Many freshmen mark their first semester by climbing Mt. Musuan at dawn. Always register at the guard post and hike in groups.\n\n_Sample content._", 2],
  ["green-and-gold", "Green and Gold", "culture",
    "CMU's colors stand for its agricultural heritage (green) and the harvest of learning (gold). Students call themselves **CMUans**.\n\n_Sample content._", 1],
  ["hymn", "The University Hymn", "culture",
    "The CMU Hymn is sung at every convocation and graduation. Ask your college's student council for the official lyrics sheet.\n\n_Sample content._", 2],
];

export async function seed() {
  const roles = Object.fromEntries((await db.query(`SELECT id, name FROM roles`)).rows.map((r: any) => [r.name, r.id]));
  const admin = await one(
    `INSERT INTO users (email, password_hash, role_id, display_name, verification_status, email_verified_at, college)
     VALUES ($1,$2,$3,'CMU Scholarity Admin','verified',now(),'Office of Student Affairs') ON CONFLICT (email) DO UPDATE SET email=EXCLUDED.email RETURNING id`,
    [config.adminEmail, await hashPassword(config.adminPassword), roles.admin]);

  const pw = await hashPassword(DEMO_PASSWORD);
  const mk = async (email: string, name: string, role: string, status: string, college: string, extra: { grad?: number } = {}) =>
    (await one(
      `INSERT INTO users (email, password_hash, role_id, display_name, verification_status, email_verified_at, college, graduation_year)
       VALUES ($1,$2,$3,$4,$5, now(), $6, $7) ON CONFLICT (email) DO UPDATE SET email=EXCLUDED.email RETURNING id`,
      [email, pw, roles[role], name, status, college, extra.grad ?? null])).id as string;
  const maria = await mk("maria.santos@cmu.edu.ph", "Maria Santos", "student", "verified", "College of Information Sciences and Computing");
  const josh = await mk("josh.dela.cruz@cmu.edu.ph", "Josh Dela Cruz", "org_rep", "verified", "College of Engineering");
  const ana = await mk("ana.reyes@cmu.edu.ph", "Ana Reyes", "student", "verified", "College of Agriculture");
  await mk("ben.alumni@example.com", "Ben Villanueva", "alumni", "pending", "College of Forestry and Environmental Science", { grad: 2018 });

  const org = async (name: string, acr: string, desc: string) =>
    (await one(`INSERT INTO organizations (name, acronym, description) VALUES ($1,$2,$3) ON CONFLICT (name) DO UPDATE SET name=EXCLUDED.name RETURNING id`, [name, acr, desc])).id as string;
  const ssc = await org("Supreme Student Council", "SSC", "The highest student governing body of the university. (Sample organization.)");
  const cs = await org("CISC Computing Society", "CCS", "Academic organization of computing students. (Sample organization.)");
  await org("CMU Mountaineers", "CMU-M", "Outdoor and environmental advocacy club. (Sample organization.)");
  await db.query(`INSERT INTO organization_members (organization_id, user_id, position, is_rep, approved_at) VALUES ($1,$2,'Secretary',true,now()) ON CONFLICT DO NOTHING`, [ssc, josh]);
  await db.query(`INSERT INTO organization_members (organization_id, user_id, position, is_rep, approved_at) VALUES ($1,$2,'Member',false,now()) ON CONFLICT DO NOTHING`, [cs, maria]);

  const loc: Record<string, string> = {};
  for (const l of LOCATIONS) {
    const r = await one(
      `INSERT INTO campus_locations (name, code, category, description, offices, operating_hours, latitude, longitude, svg_x, svg_y)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name RETURNING id`, l);
    loc[l[1]] = r.id;
  }
  for (const i of INFO) {
    await db.query(`INSERT INTO university_information (slug, title, section, content, sort_order) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (slug) DO NOTHING`, i);
  }

  const day = 86400_000;
  const at = (d: number, h = 8) => { const t = new Date(Date.now() + d * day); t.setUTCHours(h - 8, 0, 0, 0); return t.toISOString(); }; // h in PH time
  const anns: [string, string, string, string | null, string | null, boolean, number][] = [
    ["Enrollment for Second Semester AY 2026–2027", "Online pre-enlistment opens **December 1**. Settle balances at the Cashier before your scheduled slot.\n\n1. Log in to the student portal\n2. Select your subjects\n3. Print your assessment\n\n_Sample announcement._", "academic", "Office of the University Registrar", null, true, -1],
    ["CHED Merit Scholarship applications now open", "Graduating senior high students and current freshmen with a GWA of 1.75 or better may apply until **December 15**. Submit requirements at the Office of Student Affairs.\n\n_Sample announcement._", "scholarship", "Office of Student Affairs", null, false, -2],
    ["Class suspension advisory: Typhoon signal no. 2", "Classes at all levels are suspended this afternoon. Dormitory residents should stay indoors and follow their dorm managers.\n\n_Sample announcement._", "emergency", "Office of the University President", null, false, -4],
    ["SSC General Assembly", "All student leaders are invited to the first general assembly of the semester at the University Gymnasium.\n\n_Sample announcement._", "organization", null, ssc, false, -3],
  ];
  for (const a of anns) {
    await db.query(
      `INSERT INTO announcements (author_id, organization_id, title, body, category, publishing_authority, pinned, status, published_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'published', now() + ($8 || ' days')::interval)`,
      [a[4] ? josh : admin.id, a[4], a[0], a[1], a[2], a[3], a[5], String(a[6])]);
  }
  await db.query(
    `INSERT INTO announcements (author_id, organization_id, title, body, category, status) VALUES ($1,$2,'Call for Intramurals volunteers','We need 40 volunteers for marshals and first aid. Sign up at the SSC office.\n\n_Sample submission._','organization','pending_approval')`,
    [josh, ssc]);

  const evts: [string, string, string, string | null, string | null, number, number, number, string][] = [
    ["Freshmen Musuan Climb", "Dawn hike up Mt. Musuan for first-year students. Bring water and wear closed shoes. (Sample event.)", "cultural", loc.MUSUAN, cs, 2, 5, 3, "published"],
    ["Intramurals Opening Parade", "Colleges parade around the oval followed by the torch lighting. (Sample event.)", "sports", loc.OVAL, ssc, 4, 7, 4, "published"],
    ["Research Methods Seminar", "Graduate School seminar on mixed-methods research. (Sample event.)", "seminar", loc.LIB, null, 1, 13, 3, "published"],
    ["Hackathon: Smart Campus", "24-hour hackathon on apps for campus life. (Sample event.)", "academic", loc.CISC, cs, 6, 9, 24, "published"],
    ["Charter Day Convocation", "University-wide convocation. (Sample event.)", "academic", loc.GYM, null, 20, 8, 4, "published"],
    ["SSC Leadership Training", "Training for newly elected class officers. (Sample submission.)", "organization", loc.ADMIN, ssc, 9, 8, 8, "pending_approval"],
  ];
  for (const e of evts) {
    await db.query(
      `INSERT INTO events (author_id, organization_id, campus_location_id, title, description, category, starts_at, ends_at, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [e[8] === "published" && !e[4] ? admin.id : josh, e[4], e[3], e[0], e[1], e[2], at(e[5], e[6]), new Date(Date.parse(at(e[5], e[6])) + e[7] * 3600_000).toISOString(), e[8]]);
  }

  const p1 = await one(`INSERT INTO posts (author_id, title, body, category) VALUES ($1,'Study group for Data Structures?','Anyone from CS 2-A want to review for the midterm at the library this Saturday? We can book a discussion room.','academics') RETURNING id`, [maria]);
  await db.query(`INSERT INTO posts (author_id, body, category) VALUES ($1,'Lost: blue umbrella near the CAS building, has a keychain of a carabao. Message me if you found it!','lost_found')`, [ana]);
  const anon = await one(`INSERT INTO posts (author_id, title, body, category, is_anonymous) VALUES ($1,'Dorm water supply','The water in the ladies'' dorm has been off every night this week. Has anyone already reported this to housing? I don''t want to be singled out.','concerns',true) RETURNING id`, [ana]);
  await db.query(`INSERT INTO comments (post_id, author_id, body) VALUES ($1,$2,'Count me in! I''ll bring my notes on trees and graphs.')`, [p1.id, ana]);
  await db.query(`INSERT INTO comments (post_id, author_id, body) VALUES ($1,$2,'The SSC can raise this with Housing this week. Thanks for flagging.')`, [anon.id, josh]);
  await db.query(`INSERT INTO post_reactions (post_id, user_id) VALUES ($1,$2),($1,$3)`, [anon.id, maria, josh]);

  const d1 = await one(`INSERT INTO debates (creator_id, topic, description, category) VALUES ($1,'Should 7:00 AM classes be moved to 7:30 AM?','Many students commute from Valencia and Maramag. Would a later first period improve attendance, or just push dismissal later?','campus_policy') RETURNING id`, [maria]);
  const d2 = await one(`INSERT INTO debates (creator_id, topic, description, category) VALUES ($1,'Is the mandatory uniform policy still worth keeping?','Uniforms build identity and reduce costs for some, but are hot and expensive for others.','student_welfare') RETURNING id`, [ana]);
  const r1 = await one(`INSERT INTO debate_replies (debate_id, author_id, stance, body, upvote_count) VALUES ($1,$2,'pro','Jeepneys from Valencia rarely arrive before 6:50. A 30-minute shift would cut late marks without changing total contact hours.',1) RETURNING id`, [d1.id, ana]);
  await db.query(`INSERT INTO debate_reply_upvotes (reply_id, user_id) VALUES ($1,$2)`, [r1.id, maria]);
  await db.query(`INSERT INTO debate_replies (debate_id, author_id, stance, body) VALUES ($1,$2,'con','Afternoon labs already end at 6 PM. Moving everything later means dorm students eat dinner after curfew prep.')`, [d1.id, josh]);
  await db.query(`INSERT INTO debate_replies (debate_id, author_id, parent_reply_id, stance, body) VALUES ($1,$2,$3,'neutral','Maybe only shift first period for big lecture halls where most commuters are?')`, [d1.id, josh, r1.id]);
  await db.query(`INSERT INTO debate_replies (debate_id, author_id, stance, body) VALUES ($1,$2,'pro','Uniforms make it easier to identify outsiders on a campus this large.')`, [d2.id, maria]);

  await db.query(`INSERT INTO notifications (user_id, type, title, body, reference_type, reference_id) VALUES ($1,'reply','Ana Reyes replied','Count me in! I''ll bring my notes...','post',$2)`, [maria, p1.id]);
  console.log(`Seeded sample data. Admin: ${config.adminEmail}. Demo users (password ${DEMO_PASSWORD}): maria.santos@cmu.edu.ph, josh.dela.cruz@cmu.edu.ph (org rep), ana.reyes@cmu.edu.ph, ben.alumni@example.com (pending)`);
}

export async function seedIfEmpty() {
  const n = await one(`SELECT count(*)::int AS n FROM users`);
  if (n.n === 0 && !config.isTest) await seed();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await migrate();
  await seedIfEmpty();
  await closeDb();
}
