const express = require("express");
const { KnowledgeArticle, NotificationLog, SystemConfig } = require("../models");
const { requireDatabase } = require("../config/db");
const { requireAuth, requireRoles } = require("../utils/security");
const {
  registerSseClient,
  dispatchMultiChannelNotification,
} = require("../utils/notifications");

const router = express.Router();

router.get("/events", registerSseClient);

router.get("/kb", requireDatabase, async (req, res) => {
  try {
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
  } catch (err) {
    res.status(500).json({ message: "Error loading knowledge base", error: err.message });
  }
});

router.post("/kb", requireDatabase, requireAuth, requireRoles("Administrator", "HOD", "Department Coordinator"), async (req, res) => {
  try {
    const { title, title_kn, category, tags, summary, summary_kn, steps } = req.body || {};
    if (!title || !summary) {
      return res.status(400).json({ message: "Title and summary are required" });
    }
    const article = await KnowledgeArticle.create({
      title: String(title).trim(),
      title_kn: String(title_kn || "").trim(),
      category: category || "Other",
      tags: Array.isArray(tags) ? tags : String(tags || "").split(",").map((s) => s.trim()).filter(Boolean),
      summary: String(summary).trim(),
      summary_kn: String(summary_kn || "").trim(),
      steps: Array.isArray(steps) ? steps : String(steps || "").split("\n").map((s) => s.trim()).filter(Boolean),
      createdBy: req.user.name,
    });
    res.status(201).json(article);
  } catch (err) {
    res.status(500).json({ message: "Error creating KB article", error: err.message });
  }
});

router.post("/kb/:id/helpful", requireDatabase, async (req, res) => {
  try {
    const updated = await KnowledgeArticle.findByIdAndUpdate(
      req.params.id,
      { $inc: { helpfulCount: 1 } },
      { returnDocument: "after" }
    );
    if (!updated) return res.status(404).json({ message: "Article not found" });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ message: "Could not vote helpful", error: err.message });
  }
});

router.get("/notifications", requireDatabase, requireAuth, async (req, res) => {
  try {
    const isStaff = ["Department Coordinator", "HOD", "Administrator"].includes(req.user.role);
    const filter = isStaff ? {} : { recipientEmail: req.user.email };
    const logs = await NotificationLog.find(filter).sort({ createdAt: -1 }).limit(60).lean();
    res.json(logs);
  } catch {
    res.status(500).json({ message: "Error loading notifications" });
  }
});

router.post("/notifications/read-all", requireDatabase, requireAuth, async (req, res) => {
  const isStaff = ["Department Coordinator", "HOD", "Administrator"].includes(req.user.role);
  const filter = isStaff ? { read: false } : { read: false, recipientEmail: req.user.email };
  await NotificationLog.updateMany(filter, { $set: { read: true } });
  res.json({ ok: true });
});

router.post("/notifications/test", requireDatabase, requireAuth, async (req, res) => {
  const { channel, recipient } = req.body || {};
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
});

module.exports = router;
