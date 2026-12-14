import { relations, sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  boolean,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
};

export const projectStatus = pgEnum("project_status", ["draft", "active", "paused", "archived"]);
export const projectVisibility = pgEnum("project_visibility", ["internal", "shared"]);
export const featureStatus = pgEnum("feature_status", [
  "backlog",
  "planned",
  "development",
  "testing",
  "ready",
  "released",
]);
export const featurePriority = pgEnum("feature_priority", ["low", "medium", "high", "urgent"]);
export const ticketStatus = pgEnum("ticket_status", [
  "open",
  "assigned",
  "investigating",
  "in_progress",
  "waiting_on_user",
  "resolved",
  "closed",
]);
export const ticketType = pgEnum("ticket_type", ["bug", "feature_request", "question"]);
export const ticketPriority = pgEnum("ticket_priority", ["low", "medium", "high", "urgent"]);
export const releaseStatus = pgEnum("release_status", ["draft", "scheduled", "released"]);

export const userRoles = ["admin", "member", "client"] as const;
export type UserRole = (typeof userRoles)[number];

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    role: text("role").notNull().default("client"),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  },
  (table) => [
    check("users_role_check", sql`${table.role} in ('admin', 'member', 'client')`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true, mode: "date" }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true, mode: "date" }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  },
  (table) => [
    index("accounts_user_id_idx").on(table.userId),
    uniqueIndex("accounts_provider_account_idx").on(table.providerId, table.accountId),
  ],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    summary: text("summary"),
    description: text("description"),
    status: projectStatus("status").notNull().default("draft"),
    visibility: projectVisibility("visibility").notNull().default("internal"),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  },
  (table) => [
    uniqueIndex("projects_slug_idx").on(table.slug),
    index("projects_owner_id_idx").on(table.ownerId),
    index("projects_visibility_idx").on(table.visibility),
  ],
);

export const features = pgTable(
  "features",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    status: featureStatus("status").notNull().default("backlog"),
    priority: featurePriority("priority").notNull().default("medium"),
    targetDate: date("target_date", { mode: "string" }),
    assigneeId: text("assignee_id").references(() => users.id, { onDelete: "set null" }),
    position: integer("position").notNull().default(0),
    number: integer("number").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  },
  (table) => [
    uniqueIndex("features_project_number_idx").on(table.projectId, table.number),
    index("features_project_id_idx").on(table.projectId),
    index("features_project_status_idx").on(table.projectId, table.status),
    index("features_assignee_id_idx").on(table.assigneeId),
    index("features_board_order_idx").on(table.projectId, table.status, table.position),
  ],
);

export const featureUpdates = pgTable(
  "feature_updates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    featureId: uuid("feature_id")
      .notNull()
      .references(() => features.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    body: text("body").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  },
  (table) => [
    index("feature_updates_feature_id_idx").on(table.featureId),
    index("feature_updates_created_at_idx").on(table.createdAt),
  ],
);

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    assigneeId: text("assignee_id").references(() => users.id, { onDelete: "set null" }),
    featureId: uuid("feature_id").references(() => features.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    type: ticketType("type").notNull().default("question"),
    priority: ticketPriority("priority").notNull().default("medium"),
    status: ticketStatus("status").notNull().default("open"),
    number: integer("number").notNull(),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  },
  (table) => [
    uniqueIndex("tickets_project_number_idx").on(table.projectId, table.number),
    index("tickets_project_id_idx").on(table.projectId),
    index("tickets_status_idx").on(table.status),
    index("tickets_author_id_idx").on(table.authorId),
    index("tickets_assignee_id_idx").on(table.assigneeId),
    index("tickets_feature_id_idx").on(table.featureId),
  ],
);

export const ticketMessages = pgTable(
  "ticket_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    body: text("body").notNull(),
    internal: boolean("internal").notNull().default(false),
    createdAt: timestamps.createdAt,
  },
  (table) => [index("ticket_messages_ticket_id_idx").on(table.ticketId)],
);

export const ticketEvents = pgTable(
  "ticket_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    actorId: text("actor_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [index("ticket_events_ticket_id_idx").on(table.ticketId)],
);

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    body: text("body").notNull(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    featureId: uuid("feature_id").references(() => features.id, { onDelete: "cascade" }),
    featureUpdateId: uuid("feature_update_id").references(() => featureUpdates.id, { onDelete: "cascade" }),
    ticketId: uuid("ticket_id").references(() => tickets.id, { onDelete: "cascade" }),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  },
  (table) => [
    index("comments_project_id_idx").on(table.projectId),
    index("comments_feature_id_idx").on(table.featureId),
    index("comments_feature_update_id_idx").on(table.featureUpdateId),
    index("comments_ticket_id_idx").on(table.ticketId),
    check(
      "comments_one_target_check",
      sql`num_nonnulls(${table.projectId}, ${table.featureId}, ${table.featureUpdateId}, ${table.ticketId}) = 1`,
    ),
  ],
);

export const releases = pgTable(
  "releases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    version: text("version").notNull(),
    name: text("name"),
    releaseDate: date("release_date", { mode: "string" }),
    status: releaseStatus("status").notNull().default("draft"),
    notes: text("notes").notNull().default(""),
    releasedAt: timestamp("released_at", { withTimezone: true, mode: "date" }),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  },
  (table) => [
    uniqueIndex("releases_project_version_idx").on(table.projectId, table.version),
    index("releases_project_id_idx").on(table.projectId),
    index("releases_project_status_idx").on(table.projectId, table.status),
    index("releases_released_at_idx").on(table.releasedAt),
  ],
);

export const releaseFeatures = pgTable(
  "release_features",
  {
    releaseId: uuid("release_id")
      .notNull()
      .references(() => releases.id, { onDelete: "cascade" }),
    featureId: uuid("feature_id")
      .notNull()
      .references(() => features.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.releaseId, table.featureId] }),
    index("release_features_feature_id_idx").on(table.featureId),
  ],
);

export const releaseTickets = pgTable(
  "release_tickets",
  {
    releaseId: uuid("release_id")
      .notNull()
      .references(() => releases.id, { onDelete: "cascade" }),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.releaseId, table.ticketId] }),
    index("release_tickets_ticket_id_idx").on(table.ticketId),
  ],
);

export const notificationCategories = ["features", "updates", "comments", "tickets", "releases"] as const;
export type NotificationCategory = (typeof notificationCategories)[number];

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    link: text("link"),
    readAt: timestamp("read_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamps.createdAt,
  },
  (table) => [
    index("notifications_user_id_idx").on(table.userId),
    index("notifications_user_created_idx").on(table.userId, table.createdAt),
    index("notifications_user_unread_idx").on(table.userId).where(sql`${table.readAt} is null`),
  ],
);

export const notificationPreferences = pgTable("notification_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  featuresInApp: boolean("features_in_app").notNull().default(true),
  featuresPush: boolean("features_push").notNull().default(true),
  updatesInApp: boolean("updates_in_app").notNull().default(true),
  updatesPush: boolean("updates_push").notNull().default(true),
  commentsInApp: boolean("comments_in_app").notNull().default(true),
  commentsPush: boolean("comments_push").notNull().default(true),
  ticketsInApp: boolean("tickets_in_app").notNull().default(true),
  ticketsPush: boolean("tickets_push").notNull().default(true),
  releasesInApp: boolean("releases_in_app").notNull().default(true),
  releasesPush: boolean("releases_push").notNull().default(true),
  featuresEmail: boolean("features_email").notNull().default(true),
  updatesEmail: boolean("updates_email").notNull().default(true),
  commentsEmail: boolean("comments_email").notNull().default(true),
  ticketsEmail: boolean("tickets_email").notNull().default(true),
  releasesEmail: boolean("releases_email").notNull().default(true),
  updatedAt: timestamps.updatedAt,
});

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamps.createdAt,
  },
  (table) => [
    uniqueIndex("push_subscriptions_endpoint_idx").on(table.endpoint),
    index("push_subscriptions_user_id_idx").on(table.userId),
  ],
);

export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ticketId: uuid("ticket_id").references(() => tickets.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    createdAt: timestamps.createdAt,
  },
  (table) => [
    uniqueIndex("attachments_key_idx").on(table.key),
    index("attachments_project_id_idx").on(table.projectId),
    index("attachments_ticket_id_idx").on(table.ticketId),
  ],
);

export const inviteRoles = ["client", "member"] as const;
export type InviteRole = (typeof inviteRoles)[number];

export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    role: text("role").notNull(),
    tokenHash: text("token_hash").notNull(),
    invitedBy: text("invited_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    note: text("note"),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true, mode: "date" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("invites_token_hash_idx").on(table.tokenHash),
    index("invites_email_idx").on(table.email),
    index("invites_pending_idx").on(table.email).where(sql`${table.acceptedAt} is null and ${table.revokedAt} is null`),
    check("invites_role_check", sql`${table.role} in ('client', 'member')`),
  ],
);

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addedBy: text("added_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    index("project_members_user_id_idx").on(table.userId),
  ],
);

export const inviteProjects = pgTable(
  "invite_projects",
  {
    inviteId: uuid("invite_id")
      .notNull()
      .references(() => invites.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.inviteId, table.projectId] }),
    index("invite_projects_project_id_idx").on(table.projectId),
  ],
);

export const usersRelations = relations(users, ({ many, one }) => ({
  sessions: many(sessions),
  accounts: many(accounts),
  projects: many(projects),
  notifications: many(notifications),
  pushSubscriptions: many(pushSubscriptions),
  projectMemberships: many(projectMembers, { relationName: "memberUser" }),
  membershipsAdded: many(projectMembers, { relationName: "memberAddedBy" }),
  invitesSent: many(invites),
  notificationPreference: one(notificationPreferences, {
    fields: [users.id],
    references: [notificationPreferences.userId],
  }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  owner: one(users, { fields: [projects.ownerId], references: [users.id] }),
  features: many(features),
  tickets: many(tickets),
  releases: many(releases),
  attachments: many(attachments),
  members: many(projectMembers),
  inviteLinks: many(inviteProjects),
}));

export const invitesRelations = relations(invites, ({ one, many }) => ({
  inviter: one(users, { fields: [invites.invitedBy], references: [users.id] }),
  projects: many(inviteProjects),
}));

export const projectMembersRelations = relations(projectMembers, ({ one }) => ({
  project: one(projects, { fields: [projectMembers.projectId], references: [projects.id] }),
  user: one(users, {
    fields: [projectMembers.userId],
    references: [users.id],
    relationName: "memberUser",
  }),
  addedByUser: one(users, {
    fields: [projectMembers.addedBy],
    references: [users.id],
    relationName: "memberAddedBy",
  }),
}));

export const inviteProjectsRelations = relations(inviteProjects, ({ one }) => ({
  invite: one(invites, { fields: [inviteProjects.inviteId], references: [invites.id] }),
  project: one(projects, { fields: [inviteProjects.projectId], references: [projects.id] }),
}));

export const featuresRelations = relations(features, ({ one, many }) => ({
  project: one(projects, { fields: [features.projectId], references: [projects.id] }),
  assignee: one(users, { fields: [features.assigneeId], references: [users.id] }),
  updates: many(featureUpdates),
  comments: many(comments),
  releaseLinks: many(releaseFeatures),
}));

export const featureUpdatesRelations = relations(featureUpdates, ({ one, many }) => ({
  feature: one(features, { fields: [featureUpdates.featureId], references: [features.id] }),
  author: one(users, { fields: [featureUpdates.authorId], references: [users.id] }),
  comments: many(comments),
}));

export const ticketsRelations = relations(tickets, ({ one, many }) => ({
  project: one(projects, { fields: [tickets.projectId], references: [projects.id] }),
  author: one(users, { fields: [tickets.authorId], references: [users.id] }),
  feature: one(features, { fields: [tickets.featureId], references: [features.id] }),
  messages: many(ticketMessages),
  attachments: many(attachments),
  releaseLinks: many(releaseTickets),
}));

export const releasesRelations = relations(releases, ({ one, many }) => ({
  project: one(projects, { fields: [releases.projectId], references: [projects.id] }),
  author: one(users, { fields: [releases.authorId], references: [users.id] }),
  features: many(releaseFeatures),
  tickets: many(releaseTickets),
}));

export const releaseFeaturesRelations = relations(releaseFeatures, ({ one }) => ({
  release: one(releases, { fields: [releaseFeatures.releaseId], references: [releases.id] }),
  feature: one(features, { fields: [releaseFeatures.featureId], references: [features.id] }),
}));

export const releaseTicketsRelations = relations(releaseTickets, ({ one }) => ({
  release: one(releases, { fields: [releaseTickets.releaseId], references: [releases.id] }),
  ticket: one(tickets, { fields: [releaseTickets.ticketId], references: [tickets.id] }),
}));

export const ticketMessagesRelations = relations(ticketMessages, ({ one }) => ({
  ticket: one(tickets, { fields: [ticketMessages.ticketId], references: [tickets.id] }),
  author: one(users, { fields: [ticketMessages.authorId], references: [users.id] }),
}));

export const commentsRelations = relations(comments, ({ one }) => ({
  author: one(users, { fields: [comments.authorId], references: [users.id] }),
  feature: one(features, { fields: [comments.featureId], references: [features.id] }),
  featureUpdate: one(featureUpdates, { fields: [comments.featureUpdateId], references: [featureUpdates.id] }),
}));

export const attachmentsRelations = relations(attachments, ({ one }) => ({
  project: one(projects, { fields: [attachments.projectId], references: [projects.id] }),
  user: one(users, { fields: [attachments.userId], references: [users.id] }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
}));

export const notificationPreferencesRelations = relations(notificationPreferences, ({ one }) => ({
  user: one(users, { fields: [notificationPreferences.userId], references: [users.id] }),
}));

export const pushSubscriptionsRelations = relations(pushSubscriptions, ({ one }) => ({
  user: one(users, { fields: [pushSubscriptions.userId], references: [users.id] }),
}));
