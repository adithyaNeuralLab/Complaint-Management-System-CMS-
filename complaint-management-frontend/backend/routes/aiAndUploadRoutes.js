const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const { Complaint, KnowledgeArticle } = require("../models");
const { requireDatabase } = require("../config/db");
const { validate } = require("../middleware/validate");
const {
  classifySchema,
  sentimentSchema,
  inspectMediaSchema,
  translateSchema,
  chatbotSchema,
} = require("../schemas/aiAndUploadSchemas");
const { nowIso } = require("../services/complaintHelpers");
const { ValidationError } = require("../utils/errors");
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

function resolveBackendRoot() {
  const parentDir = path.resolve(__dirname, "..");
  return path.basename(parentDir) === "dist" ? path.resolve(parentDir, "..") : parentDir;
}

const UPLOAD_DIR = path.join(resolveBackendRoot(), "uploads");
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
      cb(new ValidationError(`Unsupported or mismatched file type: ${file.mimetype}`));
    }
  },
});

const uploadRateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  message: "Too many file uploads. Please wait a minute and try again.",
});

router.post("/ai/classify", validate(classifySchema), (req, res) => {
  const { description, location } = req.body;
  const classified = classifyComplaint(description, location);
  const sentiment = analyzeSentiment(description);
  res.json({ ...classified, sentiment });
});

router.post("/ai/sentiment", validate(sentimentSchema), (req, res) => {
  const { text, description } = req.body;
  res.json(analyzeSentiment(text || description || ""));
});

router.post("/ai/inspect-media", validate(inspectMediaSchema), (req, res) => {
  const { filename, mimeType, visualHints, description } = req.body;
  res.json(inspectMediaEvidence({ filename, mimeType, visualHints, description }));
});

router.post("/ai/translate", validate(translateSchema), (req, res) => {
  const { text, targetLang } = req.body;
  res.json(translateTextPhrase(text, targetLang));
});

router.post("/ai/chatbot", validate(chatbotSchema), async (req, res) => {
  const { message } = req.body;
  let complaints = [];
  let kbArticles = [];
  try {
    [complaints, kbArticles] = await Promise.all([
      Complaint.find(
        { is_archived: { $ne: true }, is_confidential: { $ne: true } },
        {
          complaint_id: 1,
          category: 1,
          status: 1,
          priority: 1,
          location: 1,
          campus_zone: 1,
          assigned_to: 1,
        }
      ).lean(),
      KnowledgeArticle.find({}, { title: 1, category: 1, tags: 1, summary: 1, steps: 1 }).lean(),
    ]);
  } catch {
    // Allow stateless NLP/intent response if DB offline
  }
  res.json(
    generateChatbotReply({
      message,
      complaints,
      kbArticles,
      classifyFn: classifyComplaint,
    })
  );
});

router.get("/ai/predictions", requireDatabase, async (_req, res) => {
  const all = await Complaint.find().lean();
  res.json(predictCampusIssues(all));
});

router.post("/upload", uploadRateLimiter, upload.array("files", 5), (req, res) => {
  const files = req.files || [];
  if (files.length === 0) {
    throw new ValidationError("At least one file is required under field 'files'", [
      { field: "files", message: "No files uploaded" },
    ]);
  }

  const verifiedFiles = [];
  for (const f of files) {
    if (!validateUploadMagicBytes(f.path, f.mimetype)) {
      try {
        fs.unlinkSync(f.path);
      } catch {
        // Ignore cleanup failure on already-unlinked temp file
      }
      throw new ValidationError(`File content does not match declared type for ${f.originalname}`, [
        { field: "files", message: `Magic bytes mismatch for ${f.originalname}` },
      ]);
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
