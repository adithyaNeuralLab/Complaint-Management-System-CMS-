import fs from "fs";
import path from "path";
import crypto from "crypto";
import express, { type Request, type Response } from "express";
import multer from "multer";
import { Complaint, KnowledgeArticle } from "../models";
import { getSystemConfig, requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  classifySchema,
  sentimentSchema,
  inspectMediaSchema,
  translateSchema,
  chatbotSchema,
  suggestReplySchema,
  type ClassifyDto,
  type SentimentDto,
  type InspectMediaDto,
  type TranslateDto,
  type ChatbotDto,
  type SuggestReplyDto,
} from "../schemas/aiAndUploadSchemas";
import { nowIso } from "../services/complaintHelpers";
import {
  buildIsolatedPrompt,
  createLlmAdapter,
  evaluateInputGuardrails,
  generateWithFallback,
  getLlmConfigFromEnv,
  streamWithFallback,
  type ChatMessage,
  type LlmProviderName,
} from "../services/llm";
import {
  appendSessionTurn,
  buildLocalOfficerSuggestedReply,
  clearSessionHistory,
  enrichFallbackReplyWithCitations,
  formatCitationsForPrompt,
  getRagStats,
  getSessionHistory,
  reindexRagCorpus,
  searchRagContext,
  type RagCitation,
} from "../services/rag";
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
  authenticateOptional,
  createRateLimiter,
  requireAuth,
  requireRoles,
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

async function loadAiRuntimeSettings(): Promise<{
  allowExternalAi: boolean;
  piiMaskingEnabled: boolean;
  ragEnabled: boolean;
  maxContextDocs: number;
  preferredProvider?: LlmProviderName;
}> {
  try {
    const cfg = await getSystemConfig();
    return {
      allowExternalAi: Boolean(cfg.aiSettings?.allowExternalAi),
      piiMaskingEnabled: cfg.aiSettings?.piiMaskingEnabled !== false,
      ragEnabled: cfg.aiSettings?.ragEnabled !== false,
      maxContextDocs: Math.max(1, Math.min(8, Number(cfg.aiSettings?.maxContextDocs) || 4)),
      preferredProvider: (cfg.aiSettings?.preferredProvider as LlmProviderName | undefined) || undefined,
    };
  } catch {
    return {
      allowExternalAi: false,
      piiMaskingEnabled: true,
      ragEnabled: true,
      maxContextDocs: 4,
    };
  }
}

router.get("/ai/status", authenticateOptional, async (_req: Request, res: Response) => {
  const envCfg = getLlmConfigFromEnv();
  const runtime = await loadAiRuntimeSettings();
  const adapter = createLlmAdapter();
  const ragStats = getRagStats();
  res.json({
    provider: envCfg.provider,
    model: envCfg.model,
    isExternal: Boolean(adapter?.isExternal),
    configured: adapter ? adapter.isConfigured() : true,
    allowExternalAi: runtime.allowExternalAi,
    piiMaskingEnabled: runtime.piiMaskingEnabled,
    ragEnabled: runtime.ragEnabled,
    ragStats,
  });
});

router.post(
  "/ai/rag/reindex",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD"),
  async (_req: Request, res: Response) => {
    const runtime = await loadAiRuntimeSettings();
    const stats = await reindexRagCorpus({ allowExternalAi: runtime.allowExternalAi });
    res.json({ success: true, ...stats });
  }
);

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

router.post(
  "/ai/chatbot",
  authenticateOptional,
  validate(chatbotSchema),
  async (req: Request, res: Response) => {
    const { message, sessionId: requestedSessionId, stream, resetSession } = req.body as ChatbotDto;
    const sessionId =
      requestedSessionId || `CHAT-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const wantsStream =
      Boolean(stream) || String(req.headers.accept || "").includes("text/event-stream");

    if (resetSession) {
      clearSessionHistory(sessionId);
    }

    const runtime = await loadAiRuntimeSettings();

    // 1. Prompt-injection input guardrails
    const guardrail = evaluateInputGuardrails(message);
    if (guardrail.blocked) {
      const blockedPayload = {
        intent: "guardrail_blocked",
        reply: guardrail.refusalMessage || "Request blocked by campus AI safety guardrails.",
        action: null,
        citations: [] as RagCitation[],
        sessionId,
        provider: "local",
        model: "cms-guardrails-v4",
        fallbackUsed: true,
        piiMaskedCount: 0,
        guardrailBlocked: true,
        matchedRules: guardrail.matchedRules,
      };
      if (wantsStream) {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        res.write(`event: meta\ndata: ${JSON.stringify({ sessionId, provider: "local", citations: [], guardrailBlocked: true })}\n\n`);
        res.write(`event: token\ndata: ${JSON.stringify({ token: blockedPayload.reply })}\n\n`);
        res.write(`event: done\ndata: ${JSON.stringify(blockedPayload)}\n\n`);
        res.end();
        return;
      }
      res.json(blockedPayload);
      return;
    }

    // 2. Gather structured campus data + RAG citations + multi-turn session history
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
      // Allow stateless NLP/RAG response if DB offline
    }

    const baseNlp = generateChatbotReply({
      message: guardrail.sanitizedInput,
      complaints,
      kbArticles,
      classifyFn: classifyComplaint,
    });

    const citations = runtime.ragEnabled
      ? await searchRagContext(guardrail.sanitizedInput, {
          topK: runtime.maxContextDocs,
          allowExternalAi: runtime.allowExternalAi,
        })
      : [];

    const history = getSessionHistory(sessionId);
    const ragContextText = formatCitationsForPrompt(citations);
    const { systemPrompt, userPrompt } = buildIsolatedPrompt({
      rolePolicy:
        "Assist students, faculty, and staff with campus grievance filing, ticket status lookups, FAQ troubleshooting, and institutional SLA policies. Cite relevant source IDs in square brackets.",
      retrievedContext: ragContextText,
      userQuery: guardrail.sanitizedInput,
    });

    const messages: ChatMessage[] = [
      ...history,
      { role: "user", content: userPrompt },
    ];

    const fallbackBuilder = (): string =>
      enrichFallbackReplyWithCitations(baseNlp.reply, citations);

    const knownNames = req.user?.name ? [req.user.name] : [];

    // 3a. Streaming SSE mode (token-by-token)
    if (wantsStream) {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });

      res.write(
        `event: meta\ndata: ${JSON.stringify({
          sessionId,
          citations,
          intent: baseNlp.intent,
          action: baseNlp.action || null,
          ticketId: baseNlp.ticketId,
          draftComplaint: baseNlp.draftComplaint,
        })}\n\n`
      );

      const gen = streamWithFallback({
        messages,
        systemPrompt,
        allowExternalAi: runtime.allowExternalAi,
        piiMaskingEnabled: runtime.piiMaskingEnabled,
        knownNames,
        fallbackFn: fallbackBuilder,
        skipInputGuardrails: true,
      });

      let finalResult;
      while (true) {
        const step = await gen.next();
        if (step.done) {
          finalResult = step.value;
          break;
        }
        if (step.value) {
          res.write(`event: token\ndata: ${JSON.stringify({ token: step.value })}\n\n`);
        }
      }

      appendSessionTurn(sessionId, "user", guardrail.sanitizedInput);
      appendSessionTurn(sessionId, "assistant", finalResult.text);

      res.write(
        `event: done\ndata: ${JSON.stringify({
          ...baseNlp,
          reply: finalResult.text,
          citations,
          sessionId,
          provider: finalResult.provider,
          model: finalResult.model,
          fallbackUsed: finalResult.fallbackUsed,
          fallbackReason: finalResult.fallbackReason,
          piiMaskedCount: finalResult.piiMaskedCount || 0,
          guardrailBlocked: Boolean(finalResult.guardrailBlocked),
        })}\n\n`
      );
      res.end();
      return;
    }

    // 3b. Standard JSON mode (100% backwards-compatible)
    const llmResult = await generateWithFallback({
      messages,
      systemPrompt,
      allowExternalAi: runtime.allowExternalAi,
      piiMaskingEnabled: runtime.piiMaskingEnabled,
      knownNames,
      fallbackFn: fallbackBuilder,
      skipInputGuardrails: true,
    });

    appendSessionTurn(sessionId, "user", guardrail.sanitizedInput);
    appendSessionTurn(sessionId, "assistant", llmResult.text);

    res.json({
      ...baseNlp,
      reply: llmResult.text,
      citations,
      sessionId,
      provider: llmResult.provider,
      model: llmResult.model,
      fallbackUsed: llmResult.fallbackUsed,
      fallbackReason: llmResult.fallbackReason,
      piiMaskedCount: llmResult.piiMaskedCount || 0,
      guardrailBlocked: Boolean(llmResult.guardrailBlocked),
      usage: llmResult.usage,
    });
  }
);

router.post(
  "/ai/suggest-reply",
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(suggestReplySchema),
  async (req: Request, res: Response) => {
    const body = req.body as SuggestReplyDto;
    const runtime = await loadAiRuntimeSettings();

    let category = body.category || "General";
    let description = body.description;
    let status = body.status || "In Progress";
    let priority = body.priority || "Medium";
    let studentName = body.studentName || "Student";

    if (body.complaintId) {
      try {
        const existing = await Complaint.findOne({ complaint_id: body.complaintId }).lean();
        if (existing) {
          category = existing.category || category;
          description = existing.description || description;
          status = existing.status || status;
          priority = existing.priority || priority;
          studentName = existing.is_anonymous ? "Student" : existing.student_name || studentName;
        }
      } catch {
        // Proceed with request body fields if DB unavailable
      }
    }

    const citations = runtime.ragEnabled
      ? await searchRagContext(`${category} ${description}`, {
          topK: 3,
          category,
          allowExternalAi: runtime.allowExternalAi,
        })
      : [];

    const ragContext = formatCitationsForPrompt(citations);
    const { systemPrompt, userPrompt } = buildIsolatedPrompt({
      rolePolicy: `Draft a polite, empathetic, policy-aligned officer response (${body.tone} tone) to a campus student regarding their grievance. Include realistic SLA/next-step guidance from campus policy without making unauthorized financial promises. Keep it ready for the officer to review and edit before sending.`,
      retrievedContext: ragContext,
      userQuery: [
        `Complaint ID: ${body.complaintId || "Ticket"}`,
        `Category: ${category} | Priority: ${priority} | Status: ${status}`,
        `Issue Description: ${description}`,
        body.officerNote ? `Officer Action Note: ${body.officerNote}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    });

    const llmResult = await generateWithFallback({
      messages: [{ role: "user", content: userPrompt }],
      systemPrompt,
      allowExternalAi: runtime.allowExternalAi,
      piiMaskingEnabled: runtime.piiMaskingEnabled,
      knownNames: [studentName, req.user?.name || ""].filter(Boolean),
      maxTokens: 350,
      temperature: 0.35,
      scrubOutputPii: false,
      skipInputGuardrails: true,
      fallbackFn: () =>
        buildLocalOfficerSuggestedReply({
          complaintId: body.complaintId,
          studentName,
          category,
          status,
          priority,
          description,
          officerName: req.user?.name,
          officerNote: body.officerNote,
          tone: body.tone,
          citations,
        }),
    });

    res.json({
      suggestedReply: llmResult.text,
      citations,
      provider: llmResult.provider,
      model: llmResult.model,
      fallbackUsed: llmResult.fallbackUsed,
      fallbackReason: llmResult.fallbackReason,
      piiMaskedCount: llmResult.piiMaskedCount || 0,
      guardrailBlocked: Boolean(llmResult.guardrailBlocked),
      policyNotes: citations.map((c) => `[${c.sourceId}] ${c.title}`),
    });
  }
);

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
