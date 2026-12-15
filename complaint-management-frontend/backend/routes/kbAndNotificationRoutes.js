const express = require("express");
const { KnowledgeArticle, NotificationLog, SystemConfig } = require("../models");
const { requireDatabase } = require("../config/db");
const { validate } = require("../middleware/validate");
const {
  listKbQuerySchema,
  createKbSchema,
  kbIdParamsSchema,
  testNotificationSchema,
} = require("../schemas/kbAndNotificationSchemas");
const { NotFoundError } = require("../utils/errors");
const { requireAuth, requireRoles } = require("../utils/security");
const {
  registerSseClient,
  dispatchMultiChannelNotification,
} = require("../utils/notifications");

const router = express.Router();

router.get("/events", registerSseClient);

router.get("/kb", requireDatabase, validate(listKbQuerySchema), async (req, res) => {
  const { category, q } = req.query;
  const filter = {};
  if (category && category !== "All") filter.category = category;
  let articles = await KnowledgeArticle.find(filter).sort({ helpfulCount: -1 }).lean();

  if (q && String(q).trim()) {
    const needle = String(q).trim().toLowerCase();
    const tokens = needle.split(/\s+/).filter((t) => t.length > 2);
    articles = articles
      .map((art) => {
        const hay = `${art.title} ${art.title_kn} ${art.summary} ${art.category} ${(art.tags || []).join(" ")}`.toLowerCase();
        let score = hay.includes(needle) ? 5 : 0;
        for (const tok of tokens) {
          if (hay.includes(tok)) score += 1;
        }
        return { ...art, _score: score };
      })
      .filter((art) => art._score > 0)
      .sort((a, b) => b._score - a._score);
  }

  res.json(articles);
});

router.post(
  "/kb",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD", "Department Coordinator"),
  validate(createKbSchema),
  async (req, res) => {
    const { title, title_kn, category, tags, summary, summary_kn, steps } = req.body;
    const article = await KnowledgeArticle.create({
      title,
      title_kn: title_kn || "",
      category: category || "Other",
      tags: Array.isArray(tags)
        ? tags
        : String(tags || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
      summary,
      summary_kn: summary_kn || "",
      steps: Array.isArray(steps)
        ? steps
        : String(steps || "")
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
      createdBy: req.user.name,
    });
    res.status(201).json(article);
  }
);

router.post(
  "/kb/:id/helpful",
  requireDatabase,
  validate(kbIdParamsSchema),
  async (req, res) => {
    const updated = await KnowledgeArticle.findByIdAndUpdate(
      req.params.id,
      { $inc: { helpfulCount: 1 } },
      { returnDocument: "after" }
    );
    if (!updated) throw new NotFoundError("Article not found");
    res.json(updated);
  }
);

router.get("/notifications", requireDatabase, requireAuth, async (req, res) => {
  const isStaff = ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(
    req.user.role
  );
  const filter = isStaff ? {} : { recipientEmail: req.user.email };
  const logs = await NotificationLog.find(filter).sort({ createdAt: -1 }).limit(60).lean();
  res.json(logs);
});

router.post("/notifications/read-all", requireDatabase, requireAuth, async (req, res) => {
  const isStaff = ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(
    req.user.role
  );
  const filter = isStaff ? { read: false } : { read: false, recipientEmail: req.user.email };
  await NotificationLog.updateMany(filter, { $set: { read: true } });
  res.json({ ok: true });
});

router.post(
  "/notifications/test",
  requireDatabase,
  requireAuth,
  validate(testNotificationSchema),
  async (req, res) => {
    const { channel, recipient } = req.body;
    const logs = await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: "TEST_DISPATCH",
      ticketId: "SYSTEM",
      subject: `Test ${channel || "Multi-Channel"} Notification`,
      message: `Triggered by ${req.user.name} (${req.user.role}) for ${recipient || req.user.email}.`,
      recipientEmail: recipient || req.user.email,
      recipientPhone: req.user.phone || "+91-98450-10000",
      recipientRole: req.user.role,
    });
    res.json({ logs });
  }
);

module.exports = router;
