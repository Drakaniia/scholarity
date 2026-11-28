import { z } from "zod";
export { compressImage, guardVerificationPdf } from "./frontend-media.js";

// ---------- Constants / RBAC ----------
export const ROLES = ["student", "alumni", "org_rep", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const VERIFICATION_STATUSES = ["pending", "verified", "rejected"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const ACCOUNT_STATUSES = ["active", "suspended"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const INSTITUTIONAL_DOMAIN = "@cmu.edu.ph";

export const COLLEGES = [
  "College of Agriculture",
  "College of Arts and Sciences",
  "College of Business and Management",
  "College of Education",
  "College of Engineering",
  "College of Forestry and Environmental Science",
  "College of Human Ecology",
  "College of Information Sciences and Computing",
  "College of Nursing",
  "College of Veterinary Medicine",
  "Graduate School",
  "Other / Not applicable",
] as const;

export const ANNOUNCEMENT_CATEGORIES = [
  "academic",
  "administrative",
  "scholarship",
  "student_affairs",
  "organization",
  "emergency",
] as const;
export type AnnouncementCategory = (typeof ANNOUNCEMENT_CATEGORIES)[number];

export const EVENT_CATEGORIES = ["academic", "cultural", "sports", "organization", "seminar", "holiday", "other"] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const POST_CATEGORIES = ["general", "academics", "campus_life", "concerns", "lost_found", "opportunities"] as const;
export type PostCategory = (typeof POST_CATEGORIES)[number];

export const DEBATE_CATEGORIES = ["campus_policy", "academics", "culture", "student_welfare", "technology", "society"] as const;
export type DebateCategory = (typeof DEBATE_CATEGORIES)[number];

export const STANCES = ["pro", "con", "neutral"] as const;
export type Stance = (typeof STANCES)[number];

export const REPORT_REASONS = ["harassment", "hate_speech", "misinformation", "spam", "doxxing", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_TARGETS = ["post", "comment", "debate_reply"] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const MODERATION_ACTIONS = ["dismiss", "remove_content", "warn_user", "suspend_user"] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export const CAMPUS_CATEGORIES = ["college", "administrative", "dormitory", "library", "health", "sports", "landmark", "dining"] as const;
export type CampusCategory = (typeof CAMPUS_CATEGORIES)[number];

export const INFO_SECTIONS = ["history", "culture", "traditions", "geography"] as const;
export type InfoSection = (typeof INFO_SECTIONS)[number];

export const ANONYMOUS_AUTHOR = { id: null, displayName: "Anonymous CMUan", badge: "Verified", avatarUrl: null } as const;

export const LIMITS = {
  imageBytes: 5 * 1024 * 1024,
  pdfBytes: 10 * 1024 * 1024,
  postBody: 5000,
  commentBody: 2000,
  debateReplyBody: 3000,
} as const;

/** Human label for snake_case enum values. */
export const label = (v: string) =>
  v === "emergency" ? "Emergency / Advisory" : v === "doxxing" ? "Doxxing / Privacy Violation" : v === "lost_found" ? "Lost & Found" : v.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

// ---------- Zod request schemas ----------
const password = z.string().min(8, "Password must be at least 8 characters").max(128);
const uuid = z.string().uuid();

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password,
  displayName: z.string().trim().min(2).max(60),
  role: z.enum(["student", "alumni"]),
  college: z.string().max(120).optional().nullable(),
  studentIdNumber: z.string().trim().max(30).optional().nullable(),
  graduationYear: z.coerce.number().int().min(1910).max(2100).optional().nullable(),
  consent: z.literal(true, { message: "You must accept the privacy notice" }),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(128), deviceInfo: z.string().max(200).optional() });
export const refreshSchema = z.object({ refreshToken: z.string().min(20) });
export const verifyEmailSchema = z.object({ code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code") });
export const forgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email() });
export const resetPasswordSchema = z.object({ token: z.string().min(20), password });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: password });

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(2).max(60).optional(),
  bio: z.string().max(300).optional().nullable(),
  college: z.string().max(120).optional().nullable(),
  graduationYear: z.coerce.number().int().min(1910).max(2100).optional().nullable(),
  avatarMediaId: uuid.optional().nullable(),
});

export const verificationRequestSchema = z.object({
  requestedRole: z.enum(["student", "alumni", "org_rep"]),
  organizationId: uuid.optional().nullable(),
  position: z.string().max(80).optional().nullable(),
});

export const announcementSchema = z.object({
  title: z.string().trim().min(4).max(160),
  body: z.string().trim().min(10).max(20000),
  category: z.enum(ANNOUNCEMENT_CATEGORIES),
  organizationId: uuid.optional().nullable(),
  bannerMediaId: uuid.optional().nullable(),
  publishingAuthority: z.string().trim().max(120).optional().nullable(),
  pinned: z.boolean().optional(),
});

export const eventSchema = z
  .object({
    title: z.string().trim().min(4).max(160),
    description: z.string().trim().min(10).max(10000),
    category: z.enum(EVENT_CATEGORIES),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    organizationId: uuid.optional().nullable(),
    campusLocationId: uuid.optional().nullable(),
    coverMediaId: uuid.optional().nullable(),
    venue: z.string().max(160).optional().nullable(),
  })
  .refine((e) => new Date(e.endsAt) > new Date(e.startsAt), { message: "End must be after start", path: ["endsAt"] });

export const postSchema = z.object({
  title: z.string().trim().max(160).optional().nullable(),
  body: z.string().trim().min(1).max(LIMITS.postBody),
  category: z.enum(POST_CATEGORIES),
  mediaId: uuid.optional().nullable(),
  isAnonymous: z.boolean().default(false),
});
export const postUpdateSchema = postSchema.pick({ title: true, body: true, category: true }).partial();

export const commentSchema = z.object({
  body: z.string().trim().min(1).max(LIMITS.commentBody),
  parentCommentId: uuid.optional().nullable(),
  isAnonymous: z.boolean().default(false),
});

export const debateSchema = z.object({
  topic: z.string().trim().min(8).max(200),
  description: z.string().trim().min(10).max(4000),
  category: z.enum(DEBATE_CATEGORIES),
});

export const debateReplySchema = z.object({
  stance: z.enum(STANCES),
  body: z.string().trim().min(2).max(LIMITS.debateReplyBody),
  parentReplyId: uuid.optional().nullable(),
});

export const reportSchema = z.object({
  targetType: z.enum(REPORT_TARGETS),
  targetId: uuid,
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(1000).optional().nullable(),
});

export const resolveReportSchema = z.object({
  action: z.enum(MODERATION_ACTIONS),
  reason: z.string().trim().min(3).max(500),
  suspendDays: z.coerce.number().int().min(1).max(3650).optional().nullable(), // null/absent = permanent
});
export const revealAuthorSchema = z.object({ reason: z.string().trim().min(10, "Give a specific reason (10+ chars)").max(500) });
export const reviewVerificationSchema = z.object({ notes: z.string().trim().max(500).optional().nullable() });
export const suspendUserSchema = z.object({ reason: z.string().trim().min(3).max(500), days: z.coerce.number().int().min(1).max(3650).optional().nullable() });

export const campusLocationSchema = z.object({
  name: z.string().trim().min(2).max(160),
  code: z.string().trim().min(1).max(20),
  category: z.enum(CAMPUS_CATEGORIES),
  description: z.string().max(4000).default(""),
  offices: z.string().max(2000).optional().nullable(),
  operatingHours: z.string().max(200).optional().nullable(),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  svgX: z.coerce.number().min(0).max(1000),
  svgY: z.coerce.number().min(0).max(1000),
  photoMediaId: uuid.optional().nullable(),
});

export const universityInfoSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9-]+$/).max(80),
  title: z.string().trim().min(2).max(160),
  section: z.enum(INFO_SECTIONS),
  content: z.string().min(1).max(30000),
  sortOrder: z.coerce.number().int().default(0),
});

export const organizationSchema = z.object({
  name: z.string().trim().min(2).max(160),
  acronym: z.string().trim().max(20).optional().nullable(),
  description: z.string().max(4000).default(""),
  logoMediaId: uuid.optional().nullable(),
  status: z.enum(["active", "inactive"]).default("active"),
});

export const fcmTokenSchema = z.object({ token: z.string().min(10).max(4096), platform: z.enum(["android", "ios"]) });

// ---------- DTOs (API response shapes) ----------
export interface AuthorDTO {
  id: string | null;
  displayName: string;
  badge: string | null;
  avatarUrl: string | null;
}

export interface MeDTO {
  id: string;
  email: string;
  role: Role;
  displayName: string;
  bio: string | null;
  college: string | null;
  graduationYear: number | null;
  studentIdNumber: string | null;
  avatarUrl: string | null;
  avatarMediaId: string | null;
  verificationStatus: VerificationStatus;
  accountStatus: AccountStatus;
  suspendedUntil: string | null;
  emailVerified: boolean;
  isInstitutionalEmail: boolean;
  organizations: { id: string; name: string; acronym: string | null; isRep: boolean; position: string | null }[];
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: MeDTO;
}

export interface AnnouncementDTO {
  id: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  publishingAuthority: string;
  organization: { id: string; name: string; acronym: string | null } | null;
  bannerUrl: string | null;
  status: "draft" | "pending_approval" | "published" | "archived";
  pinned: boolean;
  isOfficial: boolean;
  publishedAt: string | null;
  createdAt: string;
  reviewNotes?: string | null;
}

export interface CampusLocationDTO {
  id: string;
  name: string;
  code: string;
  category: CampusCategory;
  description: string;
  offices: string | null;
  operatingHours: string | null;
  latitude: number;
  longitude: number;
  svgX: number;
  svgY: number;
  photoUrl: string | null;
}

export interface EventDTO {
  id: string;
  title: string;
  description: string;
  category: EventCategory;
  startsAt: string;
  endsAt: string;
  venue: string | null;
  organization: { id: string; name: string; acronym: string | null } | null;
  location: { id: string; name: string; code: string } | null;
  coverUrl: string | null;
  status: "pending_approval" | "published" | "archived";
  organizer: string;
  createdAt: string;
  reviewNotes?: string | null;
}

export interface PostDTO {
  id: string;
  title: string | null;
  body: string;
  category: PostCategory;
  imageUrl: string | null;
  isAnonymous: boolean;
  author: AuthorDTO;
  isMine: boolean;
  likeCount: number;
  likedByMe: boolean;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
  edited: boolean;
}

export interface CommentDTO {
  id: string;
  postId: string;
  parentCommentId: string | null;
  body: string;
  isAnonymous: boolean;
  author: AuthorDTO;
  isMine: boolean;
  status: "active" | "removed";
  createdAt: string;
}

export interface DebateDTO {
  id: string;
  topic: string;
  description: string;
  category: DebateCategory;
  status: "open" | "closed" | "removed";
  creator: AuthorDTO;
  counts: Record<Stance, number>;
  replyCount: number;
  createdAt: string;
  lastActivityAt: string;
}

export interface DebateReplyDTO {
  id: string;
  debateId: string;
  parentReplyId: string | null;
  stance: Stance;
  body: string;
  author: AuthorDTO;
  isMine: boolean;
  upvoteCount: number;
  upvotedByMe: boolean;
  status: "active" | "removed";
  createdAt: string;
}

export interface NotificationDTO {
  id: string;
  type: string;
  title: string;
  body: string;
  referenceType: string | null;
  referenceId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface UniversityInfoDTO {
  id: string;
  slug: string;
  title: string;
  section: InfoSection;
  content: string;
  sortOrder: number;
}

export interface OrganizationDTO {
  id: string;
  name: string;
  acronym: string | null;
  description: string;
  logoUrl: string | null;
  status: string;
  memberCount: number;
}

export interface DashboardDTO {
  announcements: AnnouncementDTO[];
  events: EventDTO[];
  debates: DebateDTO[];
  posts: PostDTO[];
  unreadNotifications: number;
}

export interface Paged<T> {
  items: T[];
  nextCursor: string | null;
}

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}

/** Deep-link route for a notification reference. Same routes in mobile app. */
export function notificationHref(n: Pick<NotificationDTO, "referenceType" | "referenceId">): string {
  switch (n.referenceType) {
    case "announcement": return `/announcements/${n.referenceId}`;
    case "event": return `/events/${n.referenceId}`;
    case "post": return `/community/${n.referenceId}`;
    case "debate": return `/studebate/${n.referenceId}`;
    case "verification": return `/profile/verification`;
    default: return `/notifications`;
  }
}
