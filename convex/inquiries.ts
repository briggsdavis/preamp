import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import { requireAdmin } from "./admin"
import { isContactSpam } from "./contactSpam"
import { contactTopic } from "./schema"
import { sendContactNotification, sendHiringNotification } from "./submissionEmails"

/** Minimal, forgiving email shape check (server-side guard). */
function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

/**
 * Inquiry inboxes. Submissions come from the public site (no auth); reading
 * them is admin-only. Three streams: contact form, hiring applications, and
 * pop-up email captures.
 */

// --- Summary counts ----------------------------------------------------------

/**
 * Admin: totals + unread counts for each inquiry stream. Powers the summary
 * bars in the Inquiries page and the unread badge in the admin sidebar.
 * (Email captures have no read state, so only a total is reported.)
 */
export const counts = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx)
    const [contact, hiring, captures] = await Promise.all([
      ctx.db.query("contactSubmissions").collect(),
      ctx.db.query("hiringSubmissions").collect(),
      ctx.db.query("emailCaptures").collect(),
    ])
    const unread = (rows: { read?: boolean }[]) => rows.reduce((n, r) => n + (r.read ? 0 : 1), 0)
    const inbox = contact.filter((row) => !isContactSpam(row))
    return {
      contact: { total: inbox.length, unread: unread(inbox), spam: contact.length - inbox.length },
      hiring: { total: hiring.length, unread: unread(hiring) },
      captures: { total: captures.length },
      totalUnread: unread(inbox) + unread(hiring),
    }
  },
})

// --- Contact form -----------------------------------------------------------

export const submitContact = mutation({
  args: {
    firstName: v.string(),
    lastName: v.string(),
    email: v.string(),
    phone: v.string(),
    topic: contactTopic,
    message: v.string(),
    // Hidden honeypot field: people never see it, bots fill it in.
    trap: v.optional(v.string()),
  },
  handler: async (ctx, { trap, ...args }) => {
    // Email is required and must be a valid address (also enforced client-side).
    if (!isValidEmail(args.email)) {
      throw new ConvexError("A valid email address is required.")
    }
    const submission = {
      ...args,
      email: args.email.trim(),
    }
    const spam = Boolean(trap?.trim()) || isContactSpam(submission)
    const id = await ctx.db.insert("contactSubmissions", { ...submission, spam })
    if (!spam) await sendContactNotification(ctx, submission)
    return id
  },
})

export const listContact = query({
  args: { topics: v.optional(v.array(contactTopic)) },
  handler: async (ctx, { topics }) => {
    await requireAdmin(ctx)
    const rows = await ctx.db.query("contactSubmissions").order("desc").collect()
    const classified = rows.map((row) => ({ ...row, spam: isContactSpam(row) }))
    if (!topics || topics.length === 0) return classified
    const wanted = new Set(topics)
    return classified.filter((row) => wanted.has(row.topic ?? "general"))
  },
})

export const deleteContact = mutation({
  args: { id: v.id("contactSubmissions") },
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx)
    await ctx.db.delete(id)
  },
})

/** Mark a contact submission as read / unread. */
export const setContactRead = mutation({
  args: { id: v.id("contactSubmissions"), read: v.boolean() },
  handler: async (ctx, { id, read }) => {
    await requireAdmin(ctx)
    await ctx.db.patch(id, { read })
  },
})

/** Move a contact submission between the inbox and spam. */
export const setContactSpam = mutation({
  args: { id: v.id("contactSubmissions"), spam: v.boolean() },
  handler: async (ctx, { id, spam }) => {
    await requireAdmin(ctx)
    await ctx.db.patch(id, { spam })
  },
})

// --- Hiring applications -----------------------------------------------------

/** Public: upload URL for an applicant's resume (no auth required). */
export const generateResumeUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    return await ctx.storage.generateUploadUrl()
  },
})

export const submitHiring = mutation({
  args: {
    name: v.string(),
    email: v.string(),
    phone: v.string(),
    coffeeExperience: v.string(), // "yes" | "no"
    availability: v.array(v.string()), // ["Part-Time", "Full-Time"]
    favoriteCoffeeShop: v.string(),
    favoriteRecord: v.string(),
    resumeStorageId: v.optional(v.id("_storage")),
    resumeName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!isValidEmail(args.email)) {
      throw new ConvexError("A valid email address is required.")
    }
    if ((args.resumeStorageId === undefined) !== (args.resumeName === undefined)) {
      throw new ConvexError("A resume upload must include both a file and file name.")
    }
    const submission = {
      ...args,
      email: args.email.trim(),
    }
    const resumeUrl = submission.resumeStorageId
      ? await ctx.storage.getUrl(submission.resumeStorageId)
      : null
    if (submission.resumeStorageId && !resumeUrl) {
      throw new ConvexError("The uploaded resume could not be found.")
    }
    const id = await ctx.db.insert("hiringSubmissions", submission)
    await sendHiringNotification(ctx, submission, resumeUrl)
    return id
  },
})

export const listHiring = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx)
    const rows = await ctx.db.query("hiringSubmissions").order("desc").collect()
    return await Promise.all(
      rows.map(async (row) => ({
        ...row,
        resumeUrl: row.resumeStorageId ? await ctx.storage.getUrl(row.resumeStorageId) : null,
      })),
    )
  },
})

export const deleteHiring = mutation({
  args: { id: v.id("hiringSubmissions") },
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx)
    await ctx.db.delete(id)
  },
})

/** Mark a hiring application as read / unread. */
export const setHiringRead = mutation({
  args: { id: v.id("hiringSubmissions"), read: v.boolean() },
  handler: async (ctx, { id, read }) => {
    await requireAdmin(ctx)
    await ctx.db.patch(id, { read })
  },
})

// --- Email captures (from pop-ups) ------------------------------------------

export const captureEmail = mutation({
  args: {
    email: v.string(),
    source: v.string(),
    popupId: v.optional(v.id("popups")),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("emailCaptures", args)
  },
})

export const listEmailCaptures = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx)
    return await ctx.db.query("emailCaptures").order("desc").collect()
  },
})

export const deleteEmailCapture = mutation({
  args: { id: v.id("emailCaptures") },
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx)
    await ctx.db.delete(id)
  },
})
