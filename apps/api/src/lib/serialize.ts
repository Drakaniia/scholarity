/**
 * The ONLY place DB rows become public DTOs. Anonymous content passes through `authorOf`,
 * which drops every identifying column. Never res.json() a raw row from posts/comments.
 */
import { ANONYMOUS_AUTHOR, type AnnouncementDTO, type AuthorDTO, type CommentDTO, type DebateDTO, type DebateReplyDTO, type EventDTO, type MeDTO, type PostDTO, type CampusLocationDTO, type NotificationDTO, type OrganizationDTO, type UniversityInfoDTO } from "@scholarity/shared";
import { mediaUrl } from "./media.js";

const iso = (d: any) => (d ? new Date(d).toISOString() : null);

const roleBadge: Record<string, string> = { student: "Student", alumni: "Alumni", org_rep: "Org Rep", admin: "Moderator" };

/** Row must expose author_id, author_name, author_role, author_avatar, author_verified. */
export function authorOf(row: any, anonymous: boolean): AuthorDTO {
  if (anonymous) return { ...ANONYMOUS_AUTHOR };
  return {
    id: row.author_id,
    displayName: row.author_name,
    badge: row.author_verified === "verified" ? roleBadge[row.author_role] ?? null : null,
    avatarUrl: mediaUrl(row.author_avatar),
  };
}

/** SQL fragment to join author columns. Alias the author table as `au`. */
export const AUTHOR_COLS = `au.display_name AS author_name, ar.name AS author_role, au.avatar_media_id AS author_avatar, au.verification_status AS author_verified`;
export const AUTHOR_JOIN = (col: string) => `JOIN users au ON au.id = ${col} JOIN roles ar ON ar.id = au.role_id`;

export function toPost(r: any, viewerId?: string): PostDTO {
  return {
    id: r.id,
    title: r.title,
    body: r.body,
    category: r.category,
    imageUrl: mediaUrl(r.media_id),
    isAnonymous: r.is_anonymous,
    author: authorOf(r, r.is_anonymous),
    isMine: !!viewerId && r.author_id === viewerId,
    likeCount: Number(r.like_count ?? 0),
    likedByMe: !!r.liked_by_me,
    commentCount: Number(r.comment_count ?? 0),
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
    edited: new Date(r.updated_at).getTime() - new Date(r.created_at).getTime() > 60_000,
  };
}

export function toComment(r: any, viewerId?: string): CommentDTO {
  const removed = r.status === "removed";
  return {
    id: r.id,
    postId: r.post_id,
    parentCommentId: r.parent_comment_id,
    body: removed ? "" : r.body,
    isAnonymous: r.is_anonymous,
    author: removed ? { ...ANONYMOUS_AUTHOR, displayName: "Removed", badge: null } : authorOf(r, r.is_anonymous),
    isMine: !removed && !!viewerId && r.author_id === viewerId,
    status: r.status,
    createdAt: iso(r.created_at)!,
  };
}

export function toDebate(r: any): DebateDTO {
  return {
    id: r.id,
    topic: r.topic,
    description: r.description,
    category: r.category,
    status: r.status,
    creator: authorOf(r, false),
    counts: { pro: Number(r.pro_count ?? 0), con: Number(r.con_count ?? 0), neutral: Number(r.neutral_count ?? 0) },
    replyCount: Number(r.reply_count ?? 0),
    createdAt: iso(r.created_at)!,
    lastActivityAt: iso(r.last_activity_at ?? r.created_at)!,
  };
}

export function toReply(r: any, viewerId?: string): DebateReplyDTO {
  const removed = r.status === "removed";
  return {
    id: r.id,
    debateId: r.debate_id,
    parentReplyId: r.parent_reply_id,
    stance: r.stance,
    body: removed ? "" : r.body,
    author: removed ? { ...ANONYMOUS_AUTHOR, displayName: "Removed", badge: null } : authorOf(r, false),
    isMine: !removed && !!viewerId && r.author_id === viewerId,
    upvoteCount: Number(r.upvote_count ?? 0),
    upvotedByMe: !!r.upvoted_by_me,
    status: r.status,
    createdAt: iso(r.created_at)!,
  };
}

const org = (r: any) => (r.org_id ? { id: r.org_id, name: r.org_name, acronym: r.org_acronym } : null);

export function toAnnouncement(r: any, includeReview = false): AnnouncementDTO {
  const o = org(r);
  return {
    id: r.id,
    title: r.title,
    body: r.body,
    category: r.category,
    publishingAuthority: r.publishing_authority || o?.name || "Central Mindanao University",
    organization: o,
    bannerUrl: mediaUrl(r.banner_media_id),
    status: r.status,
    pinned: r.pinned,
    isOfficial: r.author_role === "admin",
    publishedAt: iso(r.published_at),
    createdAt: iso(r.created_at)!,
    ...(includeReview ? { reviewNotes: r.review_notes ?? null } : {}),
  };
}

export function toEvent(r: any, includeReview = false): EventDTO {
  const o = org(r);
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    category: r.category,
    startsAt: iso(r.starts_at)!,
    endsAt: iso(r.ends_at)!,
    venue: r.venue,
    organization: o,
    location: r.loc_id ? { id: r.loc_id, name: r.loc_name, code: r.loc_code } : null,
    coverUrl: mediaUrl(r.cover_media_id),
    status: r.status,
    organizer: o?.name ?? "Central Mindanao University",
    createdAt: iso(r.created_at)!,
    ...(includeReview ? { reviewNotes: r.review_notes ?? null } : {}),
  };
}

export function toLocation(r: any): CampusLocationDTO {
  return {
    id: r.id, name: r.name, code: r.code, category: r.category, description: r.description,
    offices: r.offices, operatingHours: r.operating_hours,
    latitude: Number(r.latitude), longitude: Number(r.longitude), svgX: Number(r.svg_x), svgY: Number(r.svg_y),
    photoUrl: mediaUrl(r.photo_media_id),
  };
}

export const toInfo = (r: any): UniversityInfoDTO => ({ id: r.id, slug: r.slug, title: r.title, section: r.section, content: r.content, sortOrder: r.sort_order });

export const toNotification = (r: any): NotificationDTO => ({
  id: r.id, type: r.type, title: r.title, body: r.body, referenceType: r.reference_type, referenceId: r.reference_id, isRead: r.is_read, createdAt: iso(r.created_at)!,
});

export const toOrg = (r: any): OrganizationDTO => ({
  id: r.id, name: r.name, acronym: r.acronym, description: r.description, logoUrl: mediaUrl(r.logo_media_id), status: r.status, memberCount: Number(r.member_count ?? 0),
});

export function toMe(r: any, orgs: any[]): MeDTO {
  return {
    id: r.id,
    email: r.email,
    role: r.role,
    displayName: r.display_name,
    bio: r.bio,
    college: r.college,
    graduationYear: r.graduation_year,
    studentIdNumber: r.student_id_number,
    avatarUrl: mediaUrl(r.avatar_media_id),
    avatarMediaId: r.avatar_media_id,
    verificationStatus: r.verification_status,
    accountStatus: r.account_status,
    suspendedUntil: iso(r.suspended_until),
    emailVerified: !!r.email_verified_at,
    isInstitutionalEmail: r.email.toLowerCase().endsWith("@cmu.edu.ph"),
    organizations: orgs.map((o) => ({ id: o.id, name: o.name, acronym: o.acronym, isRep: o.is_rep, position: o.position })),
    createdAt: iso(r.created_at)!,
  };
}
