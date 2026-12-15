import fs from "fs";
import path from "path";
import crypto from "crypto";
import express, { type Request, type Response } from "express";
import multer from "multer";
import { Complaint, KnowledgeArticle } from "../models";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  classifySchema,
  sentimentSchema,
  inspectMediaSchema,
  translateSchema,
  chatbotSchema,
  type ClassifyDto,
  type SentimentDto,
  type InspectMediaDto,
  type TranslateDto,
  type ChatbotDto,
} from "../schemas/aiAndUploadSchemas";
import { nowIso } from "../services/complaintHelpers";
import { ValidationError } from "../utils/errors";
import {
  classifyComplaint,
  predictCampusIssues,
  analyzeSentiment,
  inspectMediaEvidence,
  translateTextPhrase,
  generateChatbotReply,
} from "../utils/nlpEngine";
import {
  createRateLimiter,
  validateUploadMagicBytes,
  computeSha256,
} from "../utils/security";

export const router = express.Router();

function resolveBackendRoot(): string {
  const parentDir = path.resolve(__dirname, "..");
  return path.basename(parentDir) === "dist" ? path.resolve(parentDir, "..") : parentDir;
}

export const UPLOAD_DIR = path.join(resolveBackendRoot(), "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_MIME_TYPES = new Set<string>([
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

const ALLOWED_EXTENSIONS = new Set<string>([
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
    const ext = path
      .extname(file.originalname || "")
      .toLowerCase()
      .replace(/[^a-z0-9.]/g, "");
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

router.post("/ai/classify", validate(classifySchema), (req: Request, res: Response) => {
  const { description, location } = req.body as ClassifyDto;
  const classified = classifyComplaint(description, location);
  const sentiment = analyzeSentiment(description);
  res.json({ ...classified, sentiment });
});

router.post("/ai/sentiment", validate(sentimentSchema), (req: Request, res: Response) => {
  const { text, description } = req.body as SentimentDto;
  res.json(analyzeSentiment(text || description || ""));
});

router.post("/ai/inspect-media", validate(inspectMediaSchema), (req: Request, res: Response) => {
  const { filename, mimeType, visualHints, description } = req.body as InspectMediaDto;
  res.json(inspectMediaEvidence({ filename, mimeType, visualHints, description }));
});

router.post("/ai/translate", validate(translateSchema), (req: Request, res: Response) => {
  const { text, targetLang } = req.body as TranslateDto;
  res.json(translateTextPhrase(text, targetLang));
});

router.post("/ai/chatbot", validate(chatbotSchema), async (req: Request, res: Response) => {
  const { message } = req.body as ChatbotDto;
  let complaints: Array<Record<string, unknown>> = [];
  let kbArticles: Array<Record<string, unknown>> = [];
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

router.get("/ai/predictions", requireDatabase, async (_req: Request, res: Response) => {
  const all = await Complaint.find().lean();
  res.json(predictCampusIssues(all));
});

router.post("/upload", uploadRateLimiter, upload.array("files", 5), (req: Request, res: Response) => {
  const files = (Array.isArray(req.files) ? req.files : []) as Express.Multer.File[];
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
      accessLevel: "internal" as const,
      aiMediaTags: mediaCheck.findings.map((x) => x.defectType).slice(0, 3),
    });
  }
  res.status(201).json({ files: verifiedFiles });
});
