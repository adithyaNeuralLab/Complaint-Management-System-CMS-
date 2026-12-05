const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const { Complaint, KnowledgeArticle } = require("../models");
const { requireDatabase } = require("../config/db");
const { nowIso } = require("../services/complaintHelpers");
const {
  classifyComplaint,
  predictCampusIssues,
  analyzeSentiment,
  inspectMediaEvidence,
  translateTextPhrase,
  generateChatbotReply,
} = require("../utils/nlpEngine");
const { createRateLimiter, validateUploadMagicBytes, computeSha256 } = require("../utils/security");

const router = express.Router();

const UPLOAD_DIR = path.join(__dirname, "..", "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "video/mp4",
  "video/webm",
  "text/plain",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const ALLOWED_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".pdf",
  ".mp4",
  ".webm",
  ".txt",
  ".doc",
  ".docx",
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase().replace(/[^a-z0-9.]/g, "");
    const unique = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (ALLOWED_MIME_TYPES.has(file.mimetype) && ALLOWED_EXTENSIONS.has(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported or mismatched file type: ${file.mimetype}`));
    }
  },
});

const uploadRateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  message: "Too many file uploads. Please wait a minute and try again.",
});

router.post("/ai/classify", (req, res) => {
  const { description, location } = req.body || {};
  const classified = classifyComplaint(description || "", location || "");
  const sentiment = analyzeSentiment(description || "");
  res.json({ ...classified, sentiment });
});

router.post("/ai/sentiment", (req, res) => {
  const { text, description } = req.body || {};
  res.json(analyzeSentiment(text || description || ""));
});

router.post("/ai/inspect-media", (req, res) => {
  const { filename, mimeType, visualHints, description } = req.body || {};
  res.json(inspectMediaEvidence({ filename, mimeType, visualHints, description }));
});

router.post("/ai/translate", (req, res) => {
  const { text, targetLang } = req.body || {};
  res.json(translateTextPhrase(text || "", targetLang || "kn"));
});

router.post("/ai/chatbot", async (req, res) => {
  try {
    const { message } = req.body || {};
    let complaints = [];
    let kbArticles = [];
    try {
      [complaints, kbArticles] = await Promise.all([
        Complaint.find({ is_archived: { $ne: true }, is_confidential: { $ne: true } }, { complaint_id: 1, category: 1, status: 1, priority: 1, location: 1, campus_zone: 1, assigned_to: 1 }).lean(),
        KnowledgeArticle.find({}, { title: 1, category: 1, tags: 1, summary: 1, steps: 1 }).lean(),
      ]);
    } catch {
      // Allow stateless NLP/intent response if DB offline
    }
    res.json(
      generateChatbotReply({
        message: message || "",
        complaints,
        kbArticles,
        classifyFn: classifyComplaint,
      })
    );
  } catch (err) {
    res.status(500).json({ message: "Chatbot reply failed", error: err.message });
  }
});

router.get("/ai/predictions", requireDatabase, async (_req, res) => {
  try {
    const all = await Complaint.find().lean();
    res.json(predictCampusIssues(all));
  } catch (err) {
    res.status(500).json({ message: "Prediction analysis failed", error: err.message });
  }
});

router.post("/upload", uploadRateLimiter, upload.array("files", 5), (req, res) => {
  const verifiedFiles = [];
  for (const f of req.files || []) {
    if (!validateUploadMagicBytes(f.path, f.mimetype)) {
      try { fs.unlinkSync(f.path); } catch {}
      return res.status(400).json({
        message: `File content does not match declared type for ${f.originalname}`,
      });
    }
    const fileBuf = fs.readFileSync(f.path);
    const sha256 = computeSha256(fileBuf);
    const mediaCheck = inspectMediaEvidence({ filename: f.originalname, mimeType: f.mimetype });
    verifiedFiles.push({
      filename: f.filename,
      originalName: f.originalname,
      mimeType: f.mimetype,
      size: f.size,
      url: `/uploads/${f.filename}`,
      uploadedAt: nowIso(),
      sha256,
      version: 1,
      accessLevel: "internal",
      aiMediaTags: mediaCheck.findings.map((x) => x.defectType).slice(0, 3),
    });
  }
  return res.status(201).json({ files: verifiedFiles });
});

module.exports = {
  router,
  UPLOAD_DIR,
};
