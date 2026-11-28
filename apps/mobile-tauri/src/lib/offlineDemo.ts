import {
  ANONYMOUS_AUTHOR,
  type AnnouncementDTO,
  type AuthResponse,
  type CampusLocationDTO,
  type CommentDTO,
  type DashboardDTO,
  type DebateDTO,
  type DebateReplyDTO,
  type EventDTO,
  type MeDTO,
  type NotificationDTO,
  type OrganizationDTO,
  type PostDTO,
  type Stance,
  type UniversityInfoDTO,
} from "@scholarity/shared";

const STORE_KEY = "sch:offline-demo-db:v1";

interface StoredUser extends MeDTO {
  password: string;
}

interface StoredComment extends Omit<CommentDTO, "author" | "isMine"> {
  authorId: string;
}

interface StoredPost extends Omit<PostDTO, "author" | "isMine" | "likedByMe" | "likeCount" | "commentCount"> {
  authorId: string;
  likedBy: string[];
}

interface StoredReply extends Omit<DebateReplyDTO, "author" | "isMine" | "upvotedByMe" | "upvoteCount"> {
  authorId: string;
  upvotedBy: string[];
}

interface StoredDebate extends Omit<DebateDTO, "creator" | "counts" | "replyCount"> {
  creatorId: string;
}

interface StoredVReq {
  id: string;
  userId: string;
  requestedRole: string;
  status: string;
  reviewNotes: string | null;
  createdAt: string;
  organizationName: string | null;
}

interface DemoDB {
  currentUserId: string | null;
  users: StoredUser[];
  organizations: OrganizationDTO[];
  locations: CampusLocationDTO[];
  info: UniversityInfoDTO[];
  announcements: AnnouncementDTO[];
  events: EventDTO[];
  posts: StoredPost[];
  comments: StoredComment[];
  debates: StoredDebate[];
  replies: StoredReply[];
  notifications: (NotificationDTO & { userId: string })[];
  vreqs: StoredVReq[];
  media: Record<string, string>;
}

const uid = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);
const nowIso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();

function seedDb(): DemoDB {
  const day = 86400_000;
  const orgSsc = { id: "org-ssc", name: "Supreme Student Council", acronym: "SSC" };
  const orgCcs = { id: "org-ccs", name: "CISC Computing Society", acronym: "CCS" };
  const orgMtn = { id: "org-mtn", name: "CMU Mountaineers", acronym: "CMU-M" };

  const users: StoredUser[] = [
    {
      id: "u-maria",
      email: "maria.santos@cmu.edu.ph",
      password: "Scholarity2026!",
      role: "student",
      displayName: "Maria Santos",
      bio: "BS Information Technology · Musuan",
      college: "College of Information Sciences and Computing",
      graduationYear: null,
      studentIdNumber: "2023-01420",
      avatarUrl: null,
      avatarMediaId: null,
      verificationStatus: "verified",
      accountStatus: "active",
      suspendedUntil: null,
      emailVerified: true,
      isInstitutionalEmail: true,
      organizations: [{ id: orgCcs.id, name: orgCcs.name, acronym: orgCcs.acronym, isRep: false, position: "Member" }],
      createdAt: nowIso(-30 * day),
    },
    {
      id: "u-josh",
      email: "josh.dela.cruz@cmu.edu.ph",
      password: "Scholarity2026!",
      role: "org_rep",
      displayName: "Josh Dela Cruz",
      bio: "Civil Engineering · SSC Secretary",
      college: "College of Engineering",
      graduationYear: null,
      studentIdNumber: "2022-00811",
      avatarUrl: null,
      avatarMediaId: null,
      verificationStatus: "verified",
      accountStatus: "active",
      suspendedUntil: null,
      emailVerified: true,
      isInstitutionalEmail: true,
      organizations: [{ id: orgSsc.id, name: orgSsc.name, acronym: orgSsc.acronym, isRep: true, position: "Secretary" }],
      createdAt: nowIso(-40 * day),
    },
    {
      id: "u-ana",
      email: "ana.reyes@cmu.edu.ph",
      password: "Scholarity2026!",
      role: "student",
      displayName: "Ana Reyes",
      bio: null,
      college: "College of Agriculture",
      graduationYear: null,
      studentIdNumber: null,
      avatarUrl: null,
      avatarMediaId: null,
      verificationStatus: "verified",
      accountStatus: "active",
      suspendedUntil: null,
      emailVerified: true,
      isInstitutionalEmail: true,
      organizations: [],
      createdAt: nowIso(-20 * day),
    },
  ];

  const locations: CampusLocationDTO[] = [
    { id: "loc-admin", name: "Administration Building", code: "ADMIN", category: "administrative", description: "Seat of university administration. Houses the Office of the President and main student service windows.", offices: "Office of the President\nOffice of the University Registrar\nCashier\nOffice of Student Affairs", operatingHours: "Mon–Fri 8:00 AM – 5:00 PM", latitude: 7.8601, longitude: 125.0518, svgX: 500, svgY: 470, photoUrl: null },
    { id: "loc-lib", name: "University Library", code: "LIB", category: "library", description: "Main library with reading halls, Filipiniana section, theses archive, and e-resource terminals.", offices: "Circulation\nFilipiniana & Theses\nE-Library", operatingHours: "Mon–Sat 7:30 AM – 7:00 PM", latitude: 7.8594, longitude: 125.0527, svgX: 585, svgY: 520, photoUrl: null },
    { id: "loc-cisc", name: "College of Information Sciences and Computing", code: "CISC", category: "college", description: "Computer laboratories, faculty offices, and the Dean's office for IT and CS programs.", offices: "Dean's Office\nComputer Labs 1–6", operatingHours: "Mon–Fri 7:00 AM – 6:00 PM", latitude: 7.8609, longitude: 125.0534, svgX: 640, svgY: 410, photoUrl: null },
    { id: "loc-ca", name: "College of Agriculture", code: "CA", category: "college", description: "CMU's founding discipline. Departments of agronomy, animal science, horticulture, and soil science.", offices: "Dean's Office\nDepartment of Agronomy", operatingHours: "Mon–Fri 8:00 AM – 5:00 PM", latitude: 7.8622, longitude: 125.0503, svgX: 380, svgY: 300, photoUrl: null },
    { id: "loc-coe", name: "College of Engineering", code: "COE", category: "college", description: "Civil, agricultural & biosystems, electrical, and mechanical engineering programs.", offices: "Dean's Office\nEngineering Shops", operatingHours: "Mon–Fri 8:00 AM – 5:00 PM", latitude: 7.8615, longitude: 125.0548, svgX: 760, svgY: 360, photoUrl: null },
    { id: "loc-hosp", name: "University Hospital", code: "HOSP", category: "health", description: "Campus hospital offering outpatient consultations, emergency care, and student medical clearance.", offices: "Emergency Room\nOut-Patient Department", operatingHours: "Open 24 hours (ER)", latitude: 7.8566, longitude: 125.0532, svgX: 620, svgY: 780, photoUrl: null },
    { id: "loc-gym", name: "University Gymnasium", code: "GYM", category: "sports", description: "Indoor court and venue for convocations, intramurals, and graduation rites.", offices: null, operatingHours: "Event-based", latitude: 7.8605, longitude: 125.0560, svgX: 880, svgY: 450, photoUrl: null },
    { id: "loc-musuan", name: "Mt. Musuan Viewpoint", code: "MUSUAN", category: "landmark", description: "Trail head facing Mt. Musuan (Mt. Calayo), overlooking the campus.", offices: null, operatingHours: "Daylight hours", latitude: 7.8700, longitude: 125.0610, svgX: 900, svgY: 95, photoUrl: null },
  ];

  const info: UniversityInfoDTO[] = [
    { id: "info-1", slug: "founding", title: "From Mindanao Agricultural School to CMU", section: "history", content: "Central Mindanao University traces its roots to the **Mindanao Agricultural School**, established in **1910**.\n\nIt moved to **Musuan, Maramag, Bukidnon** in 1956, and on **June 18, 1965**, Republic Act No. 4498 converted it into **Central Mindanao University**.", sortOrder: 1 },
    { id: "info-2", slug: "campus", title: "A university at the foot of a volcano", section: "geography", content: "The CMU campus spans a large agricultural reservation in Musuan, dominated by **Mt. Musuan** (Mt. Calayo).", sortOrder: 1 },
    { id: "info-3", slug: "charter-day", title: "Charter Day", section: "traditions", content: "Every June the university commemorates its conversion into a university with a parade, convocation, and alumni homecoming.", sortOrder: 1 },
    { id: "info-4", slug: "green-and-gold", title: "Green and Gold", section: "culture", content: "CMU's colors stand for its agricultural heritage (green) and the harvest of learning (gold). Students call themselves **CMUans**.", sortOrder: 1 },
  ];

  const announcements: AnnouncementDTO[] = [
    { id: "ann-1", title: "Enrollment for Second Semester AY 2026–2027", body: "Online pre-enlistment opens **December 1**. Settle balances at the Cashier before your scheduled slot.\n\n1. Log in to the student portal\n2. Select your subjects\n3. Print your assessment", category: "academic", publishingAuthority: "Office of the University Registrar", organization: null, bannerUrl: null, status: "published", pinned: true, isOfficial: true, publishedAt: nowIso(-1 * day), createdAt: nowIso(-1 * day) },
    { id: "ann-2", title: "CHED Merit Scholarship applications now open", body: "Students with a GWA of 1.75 or better may apply until **December 15**. Submit requirements at the Office of Student Affairs.", category: "scholarship", publishingAuthority: "Office of Student Affairs", organization: null, bannerUrl: null, status: "published", pinned: false, isOfficial: true, publishedAt: nowIso(-2 * day), createdAt: nowIso(-2 * day) },
    { id: "ann-3", title: "SSC General Assembly", body: "All student leaders are invited to the first general assembly of the semester at the University Gymnasium.", category: "organization", publishingAuthority: "Supreme Student Council", organization: orgSsc, bannerUrl: null, status: "published", pinned: false, isOfficial: false, publishedAt: nowIso(-3 * day), createdAt: nowIso(-3 * day) },
  ];

  const events: EventDTO[] = [
    { id: "evt-1", title: "Freshmen Orientation & Campus Tour", description: "Welcome convocation followed by guided tours of colleges, the Library, and the University Hospital.", category: "academic", startsAt: nowIso(1 * day), endsAt: nowIso(1 * day + 3 * 3600_000), venue: null, organization: null, location: { id: "loc-gym", name: "University Gymnasium", code: "GYM" }, coverUrl: null, status: "published", organizer: "Office of Student Affairs", createdAt: nowIso(-2 * day) },
    { id: "evt-2", title: "Dawn Hike up Mt. Musuan", description: "Register at the guard post by 4:45 AM. Bring water and wear trail shoes.", category: "sports", startsAt: nowIso(3 * day), endsAt: nowIso(3 * day + 4 * 3600_000), venue: null, organization: orgMtn, location: { id: "loc-musuan", name: "Mt. Musuan Viewpoint", code: "MUSUAN" }, coverUrl: null, status: "published", organizer: "CMU Mountaineers", createdAt: nowIso(-2 * day) },
    { id: "evt-3", title: "Tech & Thesis Colloquium", description: "Capstone project showcase and lightning talks from CISC graduating students.", category: "seminar", startsAt: nowIso(5 * day), endsAt: nowIso(5 * day + 3 * 3600_000), venue: null, organization: orgCcs, location: { id: "loc-cisc", name: "College of Information Sciences and Computing", code: "CISC" }, coverUrl: null, status: "published", organizer: "CISC Computing Society", createdAt: nowIso(-1 * day) },
  ];

  const posts: StoredPost[] = [
    { id: "post-1", title: "Found a black Casio calculator near Library", body: "Left it with the guard at the University Library entrance around 2:30 PM. Claim it with your student ID!", category: "lost_found", imageUrl: null, isAnonymous: false, authorId: "u-ana", likedBy: ["u-maria"], createdAt: nowIso(-3 * 3600_000), updatedAt: nowIso(-3 * 3600_000), edited: false },
    { id: "post-2", title: "Study spots with reliable outlets?", body: "Where do you usually review during midterms when the main reading hall is full?", category: "campus_life", imageUrl: null, isAnonymous: true, authorId: "u-maria", likedBy: ["u-josh", "u-ana"], createdAt: nowIso(-9 * 3600_000), updatedAt: nowIso(-9 * 3600_000), edited: false },
  ];

  const comments: StoredComment[] = [
    { id: "com-1", postId: "post-2", parentCommentId: null, body: "CISC ground floor benches or the 2nd floor Filipiniana wing before 10 AM!", isAnonymous: false, authorId: "u-josh", status: "active", createdAt: nowIso(-7 * 3600_000) },
  ];

  const debates: StoredDebate[] = [
    { id: "deb-1", topic: "Should the University Library extend hours until 9:00 PM during finals week?", description: "Many students stay on campus for group review and stable Wi-Fi. Weigh staffing/security costs against student demand.", category: "student_welfare", status: "open", creatorId: "u-josh", createdAt: nowIso(-4 * day), lastActivityAt: nowIso(-2 * 3600_000) },
    { id: "deb-2", topic: "Should college uniform rules be relaxed on Fridays?", description: "Proposed wash-day policy for all colleges. Share constructive pros, cons, or neutral alternatives.", category: "campus_policy", status: "open", creatorId: "u-maria", createdAt: nowIso(-2 * day), lastActivityAt: nowIso(-5 * 3600_000) },
  ];

  const replies: StoredReply[] = [
    { id: "rep-1", debateId: "deb-1", parentReplyId: null, stance: "pro", body: "Extending even just the ground-floor reading hall until 9 PM during the two weeks of finals helps dormers and commuters alike.", authorId: "u-maria", upvotedBy: ["u-josh", "u-ana"], status: "active", createdAt: nowIso(-3 * day) },
    { id: "rep-2", debateId: "deb-1", parentReplyId: null, stance: "con", body: "Lighting, air-conditioning, and overtime pay for library staff need a clear budget allocation first.", authorId: "u-ana", upvotedBy: ["u-josh"], status: "active", createdAt: nowIso(-2 * day) },
    { id: "rep-3", debateId: "deb-2", parentReplyId: null, stance: "pro", body: "A Friday wash-day policy reduces laundry pressure for students living in boarding houses.", authorId: "u-ana", upvotedBy: [], status: "active", createdAt: nowIso(-1 * day) },
  ];

  const notifications: (NotificationDTO & { userId: string })[] = [
    { id: "not-1", userId: "u-maria", type: "announcement", title: "New announcement", body: "Enrollment for Second Semester AY 2026–2027", referenceType: "announcement", referenceId: "ann-1", isRead: false, createdAt: nowIso(-1 * day) },
    { id: "not-2", userId: "u-maria", type: "event", title: "Upcoming event", body: "Freshmen Orientation & Campus Tour", referenceType: "event", referenceId: "evt-1", isRead: false, createdAt: nowIso(-6 * 3600_000) },
  ];

  return {
    currentUserId: null,
    users,
    organizations: [
      { ...orgSsc, description: "The highest student governing body of the university.", logoUrl: null, status: "active", memberCount: 42 },
      { ...orgCcs, description: "Academic organization of computing students.", logoUrl: null, status: "active", memberCount: 128 },
      { ...orgMtn, description: "Outdoor and environmental advocacy club.", logoUrl: null, status: "active", memberCount: 64 },
    ],
    locations,
    info,
    announcements,
    events,
    posts,
    comments,
    debates,
    replies,
    notifications,
    vreqs: [],
    media: {},
  };
}

function loadDb(): DemoDB {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw) as DemoDB;
  } catch { /* ignore */ }
  const db = seedDb();
  saveDb(db);
  return db;
}

function saveDb(db: DemoDB) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); } catch { /* quota */ }
}

function toMe(u: StoredUser): MeDTO {
  const { password: _, ...me } = u;
  return me;
}

function toAuthor(db: DemoDB, authorId: string, isAnonymous: boolean) {
  if (isAnonymous) return { ...ANONYMOUS_AUTHOR };
  const u = db.users.find((x) => x.id === authorId);
  return {
    id: u?.id ?? null,
    displayName: u?.displayName ?? "CMUan",
    badge: u?.verificationStatus === "verified" ? "Verified" : null,
    avatarUrl: u?.avatarUrl ?? null,
  };
}

function toPostDTO(db: DemoDB, p: StoredPost, meId: string | null): PostDTO {
  return {
    id: p.id,
    title: p.title,
    body: p.body,
    category: p.category,
    imageUrl: p.imageUrl,
    isAnonymous: p.isAnonymous,
    author: toAuthor(db, p.authorId, p.isAnonymous),
    isMine: p.authorId === meId,
    likeCount: p.likedBy.length,
    likedByMe: !!meId && p.likedBy.includes(meId),
    commentCount: db.comments.filter((c) => c.postId === p.id && c.status === "active").length,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    edited: p.edited,
  };
}

function toDebateDTO(db: DemoDB, d: StoredDebate): DebateDTO {
  const reps = db.replies.filter((r) => r.debateId === d.id && r.status === "active");
  const counts: Record<Stance, number> = { pro: 0, con: 0, neutral: 0 };
  for (const r of reps) counts[r.stance]++;
  return {
    id: d.id,
    topic: d.topic,
    description: d.description,
    category: d.category,
    status: d.status,
    creator: toAuthor(db, d.creatorId, false),
    counts,
    replyCount: reps.length,
    createdAt: d.createdAt,
    lastActivityAt: d.lastActivityAt,
  };
}

function demoErr(status: number, code: string, message: string, fields?: Record<string, string>) {
  return { status, code, message, fields };
}

export async function offlineDemoUpload(file: File): Promise<{ id: string; url: string }> {
  const url = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Couldn't read file"));
    r.readAsDataURL(file);
  });
  const db = loadDb();
  const id = uid();
  db.media[id] = url;
  saveDb(db);
  return { id, url };
}

export async function offlineDemoRequest<T>(path: string, method: string, body: any, form?: FormData): Promise<T> {
  const db = loadDb();
  const [pathname, qs] = path.split("?");
  const params = new URLSearchParams(qs ?? "");
  const me = db.users.find((u) => u.id === db.currentUserId) ?? null;

  // Auth
  if (pathname === "/auth/login" && method === "POST") {
    const email = String(body?.email ?? "").trim().toLowerCase();
    const u = db.users.find((x) => x.email.toLowerCase() === email && x.password === body?.password);
    if (!u) throw demoErr(401, "invalid_credentials", "Incorrect email or password.");
    db.currentUserId = u.id;
    saveDb(db);
    return { accessToken: `demo-access-${u.id}`, refreshToken: `demo-refresh-${u.id}`, user: toMe(u) } as T;
  }
  if (pathname === "/auth/register" && method === "POST") {
    const email = String(body?.email ?? "").trim().toLowerCase();
    if (db.users.some((x) => x.email.toLowerCase() === email)) throw demoErr(409, "conflict", "An account with this email already exists.");
    const inst = email.endsWith("@cmu.edu.ph");
    const u: StoredUser = {
      id: uid(),
      email,
      password: String(body?.password ?? ""),
      role: body?.role ?? "student",
      displayName: String(body?.displayName ?? "CMUan"),
      bio: null,
      college: body?.college ?? null,
      graduationYear: body?.graduationYear ?? null,
      studentIdNumber: body?.studentIdNumber ?? null,
      avatarUrl: null,
      avatarMediaId: null,
      verificationStatus: "pending",
      accountStatus: "active",
      suspendedUntil: null,
      emailVerified: false,
      isInstitutionalEmail: inst,
      organizations: [],
      createdAt: nowIso(),
    };
    db.users.push(u);
    db.currentUserId = u.id;
    saveDb(db);
    return { accessToken: `demo-access-${u.id}`, refreshToken: `demo-refresh-${u.id}`, user: toMe(u) } as T;
  }
  if (pathname === "/auth/refresh" && method === "POST") {
    const rt = String(body?.refreshToken ?? "");
    const id = rt.startsWith("demo-refresh-") ? rt.slice("demo-refresh-".length) : db.currentUserId;
    const u = db.users.find((x) => x.id === id);
    if (!u) throw demoErr(401, "unauthorized", "Session expired.");
    db.currentUserId = u.id;
    saveDb(db);
    return { accessToken: `demo-access-${u.id}`, refreshToken: `demo-refresh-${u.id}`, user: toMe(u) } as T;
  }
  if (pathname === "/auth/logout" && method === "POST") {
    db.currentUserId = null;
    saveDb(db);
    return undefined as T;
  }
  if (pathname === "/auth/forgot-password" || pathname === "/auth/reset-password") return undefined as T;

  if (!me) throw demoErr(401, "unauthorized", "Please sign in.");

  if (pathname === "/auth/me" && method === "GET") return toMe(me) as T;
  if (pathname === "/auth/me" && method === "PATCH") {
    if (body?.displayName !== undefined) me.displayName = body.displayName;
    if (body?.bio !== undefined) me.bio = body.bio;
    if (body?.college !== undefined) me.college = body.college;
    if (body?.graduationYear !== undefined) me.graduationYear = body.graduationYear;
    if (body?.avatarMediaId !== undefined) {
      me.avatarMediaId = body.avatarMediaId;
      me.avatarUrl = body.avatarMediaId ? db.media[body.avatarMediaId] ?? null : null;
    }
    saveDb(db);
    return toMe(me) as T;
  }
  if (pathname === "/auth/verify-email" && method === "POST") {
    me.emailVerified = true;
    me.verificationStatus = "verified";
    saveDb(db);
    return toMe(me) as T;
  }
  if (pathname === "/auth/resend-verification" && method === "POST") return undefined as T;
  if (pathname === "/auth/change-password" && method === "POST") {
    if (body?.currentPassword !== me.password) throw demoErr(400, "invalid", "Current password is incorrect.");
    me.password = body.newPassword;
    saveDb(db);
    return undefined as T;
  }

  // Dashboard
  if (pathname === "/dashboard") {
    const res: DashboardDTO = {
      announcements: db.announcements.filter((a) => a.status === "published").slice(0, 5),
      events: db.events.filter((e) => e.status === "published").slice(0, 6),
      debates: db.debates.filter((d) => d.status === "open").map((d) => toDebateDTO(db, d)).slice(0, 5),
      posts: db.posts.map((p) => toPostDTO(db, p, me.id)).slice(0, 5),
      unreadNotifications: db.notifications.filter((n) => n.userId === me.id && !n.isRead).length,
    };
    return res as T;
  }

  // Announcements
  if (pathname === "/announcements/mine") return db.announcements.filter((a) => !a.isOfficial) as T;
  if (pathname === "/announcements" && method === "GET") {
    const cat = params.get("category") || "";
    const q = (params.get("q") || "").toLowerCase();
    const items = db.announcements.filter((a) => a.status === "published" && (!cat || a.category === cat) && (!q || `${a.title} ${a.body}`.toLowerCase().includes(q)));
    return { items, nextCursor: null } as T;
  }
  if (pathname === "/announcements" && method === "POST") {
    const org = db.organizations.find((o) => o.id === body?.organizationId);
    const ann: AnnouncementDTO = {
      id: uid(), title: body.title, body: body.body, category: body.category,
      publishingAuthority: org?.name ?? "Organization",
      organization: org ? { id: org.id, name: org.name, acronym: org.acronym } : null,
      bannerUrl: body.bannerMediaId ? db.media[body.bannerMediaId] ?? null : null,
      status: "pending_approval", pinned: false, isOfficial: false, publishedAt: null, createdAt: nowIso(),
    };
    db.announcements.unshift(ann);
    saveDb(db);
    return ann as T;
  }
  if (pathname.startsWith("/announcements/")) {
    const id = pathname.split("/")[2];
    const a = db.announcements.find((x) => x.id === id);
    if (!a) throw demoErr(404, "not_found", "Announcement not found.");
    return a as T;
  }

  // Events
  if (pathname === "/events/mine") return db.events.filter((e) => !!e.organization) as T;
  if (pathname === "/events" && method === "GET") {
    const cat = params.get("category") || "";
    const org = params.get("organizationId") || "";
    return db.events.filter((e) => e.status === "published" && (!cat || e.category === cat) && (!org || e.organization?.id === org)) as T;
  }
  if (pathname === "/events" && method === "POST") {
    const org = db.organizations.find((o) => o.id === body?.organizationId);
    const loc = db.locations.find((l) => l.id === body?.campusLocationId);
    const evt: EventDTO = {
      id: uid(), title: body.title, description: body.description, category: body.category,
      startsAt: body.startsAt, endsAt: body.endsAt, venue: body.venue ?? null,
      organization: org ? { id: org.id, name: org.name, acronym: org.acronym } : null,
      location: loc ? { id: loc.id, name: loc.name, code: loc.code } : null,
      coverUrl: body.coverMediaId ? db.media[body.coverMediaId] ?? null : null,
      status: "pending_approval", organizer: org?.name ?? me.displayName, createdAt: nowIso(),
    };
    db.events.unshift(evt);
    saveDb(db);
    return evt as T;
  }
  if (pathname.startsWith("/events/")) {
    const id = pathname.split("/")[2];
    const e = db.events.find((x) => x.id === id);
    if (!e) throw demoErr(404, "not_found", "Event not found.");
    return e as T;
  }

  // Organizations
  if (pathname === "/organizations") return db.organizations as T;
  if (pathname.startsWith("/organizations/")) {
    const id = pathname.split("/")[2];
    const o = db.organizations.find((x) => x.id === id);
    if (!o) throw demoErr(404, "not_found", "Organization not found.");
    return { ...o, announcements: db.announcements.filter((a) => a.organization?.id === id), events: db.events.filter((e) => e.organization?.id === id) } as T;
  }

  // Campus
  if (pathname === "/campus/locations") return db.locations as T;
  if (pathname.startsWith("/campus/locations/")) {
    const id = pathname.split("/")[3];
    const l = db.locations.find((x) => x.id === id);
    if (!l) throw demoErr(404, "not_found", "Location not found.");
    return { ...l, events: db.events.filter((e) => e.location?.id === id) } as T;
  }
  if (pathname === "/campus/info") return db.info as T;

  // Posts & Comments
  if (pathname === "/posts" && method === "GET") {
    const cat = params.get("category") || "";
    const q = (params.get("q") || "").toLowerCase();
    const mine = params.get("mine") === "1";
    const sort = params.get("sort") || "recent";
    let items = db.posts
      .filter((p) => (!mine || p.authorId === me.id) && (!cat || p.category === cat) && (!q || `${p.title ?? ""} ${p.body}`.toLowerCase().includes(q)))
      .map((p) => toPostDTO(db, p, me.id));
    if (sort === "top") items = [...items].sort((a, b) => b.likeCount - a.likeCount);
    return { items, nextCursor: null } as T;
  }
  if (pathname === "/posts" && method === "POST") {
    const p: StoredPost = {
      id: uid(), title: body.title ?? null, body: body.body, category: body.category ?? "general",
      imageUrl: body.mediaId ? db.media[body.mediaId] ?? null : null,
      isAnonymous: !!body.isAnonymous, authorId: me.id, likedBy: [], createdAt: nowIso(), updatedAt: nowIso(), edited: false,
    };
    db.posts.unshift(p);
    saveDb(db);
    return toPostDTO(db, p, me.id) as T;
  }
  if (/^\/posts\/[^/]+\/like$/.test(pathname) && method === "POST") {
    const id = pathname.split("/")[2];
    const p = db.posts.find((x) => x.id === id);
    if (!p) throw demoErr(404, "not_found", "Post not found.");
    const idx = p.likedBy.indexOf(me.id);
    if (idx >= 0) p.likedBy.splice(idx, 1);
    else p.likedBy.push(me.id);
    saveDb(db);
    return { liked: idx < 0, likeCount: p.likedBy.length } as T;
  }
  if (/^\/posts\/[^/]+\/comments$/.test(pathname)) {
    const postId = pathname.split("/")[2];
    if (method === "GET") {
      return db.comments.filter((c) => c.postId === postId).map((c) => ({
        id: c.id, postId: c.postId, parentCommentId: c.parentCommentId, body: c.body,
        isAnonymous: c.isAnonymous, author: toAuthor(db, c.authorId, c.isAnonymous),
        isMine: c.authorId === me.id, status: c.status, createdAt: c.createdAt,
      })) as T;
    }
    const c: StoredComment = {
      id: uid(), postId, parentCommentId: body.parentCommentId ?? null, body: body.body,
      isAnonymous: !!body.isAnonymous, authorId: me.id, status: "active", createdAt: nowIso(),
    };
    db.comments.push(c);
    saveDb(db);
    return {
      id: c.id, postId: c.postId, parentCommentId: c.parentCommentId, body: c.body,
      isAnonymous: c.isAnonymous, author: toAuthor(db, c.authorId, c.isAnonymous),
      isMine: true, status: c.status, createdAt: c.createdAt,
    } as T;
  }
  if (/^\/posts\/[^/]+$/.test(pathname)) {
    const id = pathname.split("/")[2];
    const idx = db.posts.findIndex((x) => x.id === id);
    if (idx < 0) throw demoErr(404, "not_found", "Post not found.");
    if (method === "GET") return toPostDTO(db, db.posts[idx], me.id) as T;
    if (method === "PATCH") {
      Object.assign(db.posts[idx], { title: body.title ?? null, body: body.body, category: body.category, updatedAt: nowIso(), edited: true });
      saveDb(db);
      return toPostDTO(db, db.posts[idx], me.id) as T;
    }
    if (method === "DELETE") {
      db.posts.splice(idx, 1);
      saveDb(db);
      return undefined as T;
    }
  }
  if (pathname.startsWith("/comments/") && method === "DELETE") {
    const id = pathname.split("/")[2];
    const c = db.comments.find((x) => x.id === id);
    if (c) { c.status = "removed"; saveDb(db); }
    return undefined as T;
  }

  // Studebate
  if (pathname === "/debates" && method === "GET") {
    const cat = params.get("category") || "";
    const status = params.get("status") || "open";
    return db.debates.filter((d) => d.status === status && (!cat || d.category === cat)).map((d) => toDebateDTO(db, d)) as T;
  }
  if (pathname === "/debates" && method === "POST") {
    const d: StoredDebate = {
      id: uid(), topic: body.topic, description: body.description, category: body.category,
      status: "open", creatorId: me.id, createdAt: nowIso(), lastActivityAt: nowIso(),
    };
    db.debates.unshift(d);
    saveDb(db);
    return toDebateDTO(db, d) as T;
  }
  if (/^\/debates\/[^/]+\/replies$/.test(pathname)) {
    const debateId = pathname.split("/")[2];
    if (method === "GET") {
      const sort = params.get("sort") || "top";
      const list = db.replies.filter((r) => r.debateId === debateId).map((r) => ({
        id: r.id, debateId: r.debateId, parentReplyId: r.parentReplyId, stance: r.stance, body: r.body,
        author: toAuthor(db, r.authorId, false), isMine: r.authorId === me.id,
        upvoteCount: r.upvotedBy.length, upvotedByMe: r.upvotedBy.includes(me.id), status: r.status, createdAt: r.createdAt,
      }));
      if (sort === "top") list.sort((a, b) => b.upvoteCount - a.upvoteCount);
      return list as T;
    }
    const r: StoredReply = {
      id: uid(), debateId, parentReplyId: body.parentReplyId ?? null, stance: body.stance,
      body: body.body, authorId: me.id, upvotedBy: [], status: "active", createdAt: nowIso(),
    };
    db.replies.push(r);
    const d = db.debates.find((x) => x.id === debateId);
    if (d) d.lastActivityAt = r.createdAt;
    saveDb(db);
    return {
      id: r.id, debateId: r.debateId, parentReplyId: r.parentReplyId, stance: r.stance, body: r.body,
      author: toAuthor(db, r.authorId, false), isMine: true, upvoteCount: 0, upvotedByMe: false, status: r.status, createdAt: r.createdAt,
    } as T;
  }
  if (/^\/debates\/[^/]+$/.test(pathname)) {
    const id = pathname.split("/")[2];
    const d = db.debates.find((x) => x.id === id);
    if (!d) throw demoErr(404, "not_found", "Debate not found.");
    return toDebateDTO(db, d) as T;
  }
  if (/^\/debate-replies\/[^/]+\/upvote$/.test(pathname) && method === "POST") {
    const id = pathname.split("/")[2];
    const r = db.replies.find((x) => x.id === id);
    if (!r) throw demoErr(404, "not_found", "Reply not found.");
    const idx = r.upvotedBy.indexOf(me.id);
    if (idx >= 0) r.upvotedBy.splice(idx, 1);
    else r.upvotedBy.push(me.id);
    saveDb(db);
    return { upvoted: idx < 0, upvoteCount: r.upvotedBy.length } as T;
  }
  if (pathname.startsWith("/debate-replies/") && method === "DELETE") {
    const id = pathname.split("/")[2];
    const r = db.replies.find((x) => x.id === id);
    if (r) { r.status = "removed"; saveDb(db); }
    return undefined as T;
  }

  // Verification, Reports, Notifications, FCM
  if (pathname === "/verification-requests/mine") return db.vreqs.filter((v) => v.userId === me.id) as T;
  if (pathname === "/verification-requests" && method === "POST") {
    const role = String(form?.get("requestedRole") ?? "student");
    const orgId = String(form?.get("organizationId") ?? "");
    const org = db.organizations.find((o) => o.id === orgId);
    const vr: StoredVReq = {
      id: uid(), userId: me.id, requestedRole: role, status: "pending", reviewNotes: null,
      createdAt: nowIso(), organizationName: org?.name ?? null,
    };
    db.vreqs.unshift(vr);
    saveDb(db);
    return vr as T;
  }
  if (pathname === "/reports" && method === "POST") return undefined as T;
  if (pathname === "/fcm-tokens" && method === "POST") return undefined as T;
  if (pathname === "/notifications/unread-count") {
    return { count: db.notifications.filter((n) => n.userId === me.id && !n.isRead).length } as T;
  }
  if (pathname === "/notifications/read-all" && method === "POST") {
    db.notifications.filter((n) => n.userId === me.id).forEach((n) => { n.isRead = true; });
    saveDb(db);
    return undefined as T;
  }
  if (/^\/notifications\/[^/]+\/read$/.test(pathname) && method === "POST") {
    const id = pathname.split("/")[2];
    const n = db.notifications.find((x) => x.id === id && x.userId === me.id);
    if (n) { n.isRead = true; saveDb(db); }
    return undefined as T;
  }
  if (pathname === "/notifications") return db.notifications.filter((n) => n.userId === me.id) as T;

  throw demoErr(404, "not_found", `Offline demo route not found: ${pathname}`);
}
