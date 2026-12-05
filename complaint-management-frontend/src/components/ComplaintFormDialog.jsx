import { useId, useRef, useState } from "react";
import {
  API_BASE_URL,
  ASSIGNEES,
  CAMPUS_ZONES,
  CATEGORIES,
  classifyLocally,
  computePriorityMatrix,
  findLocalDuplicates,
  getAssignedPerson,
  getDepartmentForCategory,
} from "../constants/complaints.js";
import {
  IconAlert,
  IconCheckCircle,
  IconClose,
  IconLock,
  IconPaperclip,
  IconSparkles,
  IconThumbsUp,
} from "./Icons.jsx";
import { ModalDialog } from "./ModalDialog.jsx";

function ComplaintFormBody({
  titleId,
  initialComplaint,
  currentUser,
  complaints,
  kbArticles,
  demoMode,
  submitting,
  onCancel,
  onSubmit,
  onUpvoteDuplicate,
  onSelfSolved,
}) {
  const isEdit = Boolean(initialComplaint);
  const nameId = useId();
  const nameErrId = useId();
  const studentIdField = useId();
  const emailId = useId();
  const emailErrId = useId();
  const phoneId = useId();
  const categoryId = useId();
  const zoneId = useId();
  const assigneeId = useId();
  const locationId = useId();
  const descId = useId();
  const descHelpId = useId();
  const descErrId = useId();
  const fileId = useId();

  const nameRef = useRef(null);
  const emailRef = useRef(null);
  const descRef = useRef(null);

  const [values, setValues] = useState({
    is_anonymous: initialComplaint?.is_anonymous || false,
    student_name: initialComplaint?.student_name || currentUser?.name || "",
    student_id: initialComplaint?.student_id || currentUser?.studentOrStaffId || "",
    student_email: initialComplaint?.student_email || currentUser?.email || "",
    student_phone: initialComplaint?.student_phone || currentUser?.phone || "",
    category: initialComplaint?.category || "Hostel",
    campus_zone: initialComplaint?.campus_zone || "Hostel Block B",
    assigned_to:
      initialComplaint?.assigned_to ||
      getAssignedPerson(initialComplaint?.category || "Hostel"),
    auto_balance: !isEdit,
    customAssignee: false,
    location: initialComplaint?.location || "",
    urgency: initialComplaint?.urgency || 3,
    severity: initialComplaint?.severity || 3,
    impact: initialComplaint?.impact || 3,
    description: initialComplaint?.description || "",
    attachments: initialComplaint?.attachments || [],
  });

  const [touched, setTouched] = useState({});
  const [errors, setErrors] = useState({});
  const [aiPrediction, setAiPrediction] = useState(null);
  const [duplicates, setDuplicates] = useState([]);
  const [kbSuggestions, setKbSuggestions] = useState([]);
  const [uploading, setUploading] = useState(false);

  const matrix = computePriorityMatrix(values.urgency, values.severity, values.impact);

  const runIntelligenceChecks = async (descText, locText) => {
    const trimmed = descText.trim();
    if (trimmed.length < 8) {
      setDuplicates([]);
      setKbSuggestions([]);
      return;
    }

    // KB self-service suggestions
    const tokens = trimmed.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
    const matchedKb = (kbArticles || [])
      .filter((art) => {
        const hay = `${art.title} ${art.summary} ${(art.tags || []).join(" ")}`.toLowerCase();
        return tokens.some((tok) => hay.includes(tok));
      })
      .slice(0, 2);
    setKbSuggestions(matchedKb);

    if (demoMode) {
      setAiPrediction(classifyLocally(trimmed, locText));
      if (!isEdit) setDuplicates(findLocalDuplicates(trimmed, complaints));
      return;
    }

    try {
      const [aiRes, dupRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/ai/classify`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ description: trimmed, location: locText }),
        }),
        !isEdit
          ? fetch(`${API_BASE_URL}/api/complaints/check-duplicates`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ description: trimmed }),
            })
          : Promise.resolve(null),
      ]);
      if (aiRes?.ok) setAiPrediction(await aiRes.json());
      if (dupRes?.ok) {
        const d = await dupRes.json();
        setDuplicates(d.matches || []);
      }
    } catch {
      setAiPrediction(classifyLocally(trimmed, locText));
      if (!isEdit) setDuplicates(findLocalDuplicates(trimmed, complaints));
    }
  };

  const applyAiSuggestion = () => {
    if (!aiPrediction) return;
    setValues((prev) => ({
      ...prev,
      category: aiPrediction.suggestedCategory,
      campus_zone: aiPrediction.suggestedZone || prev.campus_zone,
      assigned_to: aiPrediction.suggestedAssignee || getAssignedPerson(aiPrediction.suggestedCategory),
      urgency: aiPrediction.urgency,
      severity: aiPrediction.severity,
      impact: aiPrediction.impact,
    }));
  };

  const handleFileUpload = async (event) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    if (demoMode) {
      const localFiles = files.map((f) => ({
        filename: f.name,
        originalName: f.name,
        mimeType: f.type || "application/octet-stream",
        size: f.size,
        url: URL.createObjectURL(f),
        uploadedAt: new Date().toISOString(),
      }));
      setValues((prev) => ({
        ...prev,
        attachments: [...prev.attachments, ...localFiles].slice(0, 5),
      }));
      return;
    }

    setUploading(true);
    try {
      const fd = new FormData();
      for (const f of files) fd.append("files", f);
      const res = await fetch(`${API_BASE_URL}/api/upload`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Upload failed");
      setValues((prev) => ({
        ...prev,
        attachments: [...prev.attachments, ...(data.files || [])].slice(0, 5),
      }));
    } catch (err) {
      setErrors((prev) => ({ ...prev, attachments: err.message }));
    } finally {
      setUploading(false);
    }
  };

  const validateField = (field, val, state = values) => {
    if (field === "student_name" && !state.is_anonymous) {
      if (!val.trim()) return "Reporter name is required.";
      if (val.trim().length < 2) return "Enter at least 2 characters.";
    }
    if (field === "student_email" && val.trim() && !state.is_anonymous) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim())) {
        return "Enter a valid email address (e.g. name@campus.edu).";
      }
    }
    if (field === "description") {
      if (!val.trim()) return "Please describe the complaint.";
      if (val.trim().length < 10) {
        return "Provide at least 10 characters so staff can act on it.";
      }
    }
    return "";
  };

  const handleFieldChange = (field, nextVal) => {
    setValues((prev) => {
      const next = { ...prev, [field]: nextVal };
      if (field === "category" && !prev.customAssignee) {
        next.assigned_to = getAssignedPerson(nextVal);
      }
      if (field === "assigned_to") {
        next.customAssignee = true;
        next.auto_balance = false;
      }
      return next;
    });

    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: validateField(field, nextVal) }));
    }
  };

  const handleBlur = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    const err = validateField(field, values[field]);
    setErrors((prev) => ({ ...prev, [field]: err }));
    if (field === "description" || field === "location") {
      void runIntelligenceChecks(values.description, values.location);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();

    const nextErrors = {
      student_name: validateField("student_name", values.student_name),
      student_email: validateField("student_email", values.student_email),
      description: validateField("description", values.description),
    };

    setErrors(nextErrors);
    setTouched({ student_name: true, student_email: true, description: true });

    if (nextErrors.student_name) {
      nameRef.current?.focus();
      return;
    }
    if (nextErrors.student_email) {
      emailRef.current?.focus();
      return;
    }
    if (nextErrors.description) {
      descRef.current?.focus();
      return;
    }

    onSubmit({
      is_anonymous: values.is_anonymous,
      student_name: values.is_anonymous ? "Anonymous Reporter" : values.student_name.trim(),
      student_id: values.is_anonymous ? "PROTECTED" : values.student_id.trim(),
      student_email: values.is_anonymous ? "" : values.student_email.trim(),
      student_phone: values.is_anonymous ? "" : values.student_phone.trim(),
      category: values.category,
      department: getDepartmentForCategory(values.category),
      campus_zone: values.campus_zone,
      assigned_to: values.assigned_to.trim() || getAssignedPerson(values.category),
      auto_balance: values.auto_balance,
      location: values.location.trim(),
      urgency: matrix.urgency,
      severity: matrix.severity,
      impact: matrix.impact,
      priority_score: matrix.priority_score,
      priority: matrix.priority,
      description: values.description.trim(),
      attachments: values.attachments,
    });
  };

  return (
    <div className="dialog-surface">
      <div className="dialog-header">
        <div>
          <h1 id={titleId} className="dialog-title">
            {isEdit ? `Edit Complaint ${initialComplaint.complaint_id}` : "Submit New Complaint"}
          </h1>
          <p className="dialog-subtitle">
            AI NLP auto-classifies department &amp; priority, checks duplicates, and enforces SLA deadlines.
          </p>
        </div>

        <button type="button" className="dialog-close-btn" onClick={onCancel} aria-label="Close dialog">
          <IconClose size={18} />
        </button>
      </div>

      <form className="dialog-form" onSubmit={handleSubmit} noValidate>
        {!isEdit && (
          <label className="anonymous-toggle-card">
            <input
              type="checkbox"
              checked={values.is_anonymous}
              onChange={(e) => handleFieldChange("is_anonymous", e.target.checked)}
            />
            <IconLock size={16} />
            <div>
              <strong>Submit Anonymously (Privacy Protected)</strong>
              <span className="cell-sub">
                Masks your name, ID, and email for sensitive grievances while providing a private QR tracking token.
              </span>
            </div>
          </label>
        )}

        {!values.is_anonymous && (
          <div className="form-grid-2">
            <div className="form-field">
              <label htmlFor={nameId} className="form-label">
                Reporter Name <span aria-hidden="true" className="required-mark">*</span>
              </label>
              <input
                ref={nameRef}
                id={nameId}
                type="text"
                className="form-input"
                value={values.student_name}
                onChange={(e) => handleFieldChange("student_name", e.target.value)}
                onBlur={() => handleBlur("student_name")}
                autoComplete="name"
                required
                autoFocus
                aria-invalid={Boolean(touched.student_name && errors.student_name)}
                aria-describedby={errors.student_name ? nameErrId : undefined}
              />
              {touched.student_name && errors.student_name && (
                <span id={nameErrId} className="field-error" role="alert">{errors.student_name}</span>
              )}
            </div>

            <div className="form-field">
              <label htmlFor={studentIdField} className="form-label">Student / Staff ID</label>
              <input
                id={studentIdField}
                type="text"
                className="form-input"
                value={values.student_id}
                onChange={(e) => handleFieldChange("student_id", e.target.value)}
                placeholder="STU-2026-014"
              />
            </div>

            <div className="form-field">
              <label htmlFor={emailId} className="form-label">Campus Email (for Email Alerts)</label>
              <input
                ref={emailRef}
                id={emailId}
                type="email"
                className="form-input"
                value={values.student_email}
                onChange={(e) => handleFieldChange("student_email", e.target.value)}
                onBlur={() => handleBlur("student_email")}
                placeholder="name@campus.edu"
                aria-invalid={Boolean(touched.student_email && errors.student_email)}
                aria-describedby={errors.student_email ? emailErrId : undefined}
              />
              {touched.student_email && errors.student_email && (
                <span id={emailErrId} className="field-error" role="alert">{errors.student_email}</span>
              )}
            </div>

            <div className="form-field">
              <label htmlFor={phoneId} className="form-label">Mobile / WhatsApp (for SMS/WA Alerts)</label>
              <input
                id={phoneId}
                type="tel"
                className="form-input"
                value={values.student_phone}
                onChange={(e) => handleFieldChange("student_phone", e.target.value)}
                placeholder="+91-98450-10001"
              />
            </div>
          </div>
        )}

        <div className="form-field">
          <div className="label-action-row">
            <label htmlFor={descId} className="form-label">
              Complaint Description <span aria-hidden="true" className="required-mark">*</span>
            </label>
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={() => runIntelligenceChecks(values.description, values.location)}
            >
              <IconSparkles size={13} />
              <span>Analyze with AI</span>
            </button>
          </div>

          <textarea
            ref={descRef}
            id={descId}
            rows={4}
            maxLength={1200}
            className="form-textarea"
            value={values.description}
            onChange={(e) => handleFieldChange("description", e.target.value)}
            onBlur={() => handleBlur("description")}
            placeholder="Describe the issue clearly (e.g., 'Wi-Fi disconnects in Central Library 2nd floor every 10 minutes')..."
            required
            aria-invalid={Boolean(touched.description && errors.description)}
            aria-describedby={`${descHelpId}${errors.description ? ` ${descErrId}` : ""}`}
          />
          <div className="field-footer">
            <span id={descHelpId} className="field-hint">
              Min 10 characters ({values.description.trim().length}/1200)
            </span>
            {touched.description && errors.description && (
              <span id={descErrId} className="field-error" role="alert">{errors.description}</span>
            )}
          </div>
        </div>

        {/* AI Classification Banner */}
        {aiPrediction && (
          <div className="ai-assist-box">
            <div className="ai-assist-top">
              <span className="ai-assist-badge">
                <IconSparkles size={14} />
                <span>AI NLP Suggestion ({aiPrediction.confidence}% confidence)</span>
              </span>
              <button type="button" className="btn btn-xs btn-primary" onClick={applyAiSuggestion}>
                Apply Suggestion
              </button>
            </div>
            <p className="ai-assist-detail">
              Suggested: <strong>{aiPrediction.suggestedCategory}</strong> →{" "}
              {aiPrediction.suggestedDepartment} · Priority:{" "}
              <strong>{aiPrediction.priority}</strong> (Score {aiPrediction.priority_score}/125)
              {aiPrediction.keywords?.length > 0 && (
                <> · Signals: {aiPrediction.keywords.join(", ")}</>
              )}
            </p>
          </div>
        )}

        {/* Self-Service KB Deflection */}
        {kbSuggestions.length > 0 && !isEdit && (
          <div className="kb-deflect-box">
            <div className="kb-deflect-header">
              <IconCheckCircle size={15} />
              <strong>Suggested Self-Service Solutions (Try before submitting)</strong>
            </div>
            {kbSuggestions.map((art) => (
              <div key={art._id} className="kb-deflect-item">
                <div>
                  <strong>{art.title}</strong>
                  <p className="cell-sub">{art.summary}</p>
                </div>
                <button
                  type="button"
                  className="btn btn-xs btn-resolve"
                  onClick={() => onSelfSolved(art)}
                >
                  Solved my issue
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Duplicate Detection */}
        {duplicates.length > 0 && !isEdit && (
          <div className="dup-warning-box" role="status">
            <div className="kb-deflect-header">
              <IconAlert size={15} />
              <strong>Similar Open Complaints Detected</strong>
            </div>
            {duplicates.map((dup) => (
              <div key={dup.complaint_id} className="dup-item">
                <div className="dup-item-info">
                  <strong>{dup.complaint_id}</strong> ({dup.similarity}% match · {dup.status}) —{" "}
                  <span>{dup.description.slice(0, 95)}...</span>
                </div>
                <button
                  type="button"
                  className="btn btn-xs btn-secondary"
                  onClick={() => onUpvoteDuplicate(dup.complaint_id)}
                >
                  <IconThumbsUp size={12} />
                  <span>Me Too (+1 · {dup.upvote_count})</span>
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor={categoryId} className="form-label">Category</label>
            <select
              id={categoryId}
              className="form-input"
              value={values.category}
              onChange={(e) => handleFieldChange("category", e.target.value)}
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor={zoneId} className="form-label">Campus Zone (Map)</label>
            <select
              id={zoneId}
              className="form-input"
              value={values.campus_zone}
              onChange={(e) => handleFieldChange("campus_zone", e.target.value)}
            >
              {CAMPUS_ZONES.map((z) => (
                <option key={z} value={z}>{z}</option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor={locationId} className="form-label">Specific Room / Bus Route</label>
            <input
              id={locationId}
              type="text"
              className="form-input"
              value={values.location}
              onChange={(e) => handleFieldChange("location", e.target.value)}
              placeholder="e.g. Block B · Room 204"
            />
          </div>

          <div className="form-field">
            <label htmlFor={assigneeId} className="form-label">Assigned Handler</label>
            <select
              id={assigneeId}
              className="form-input"
              value={values.assigned_to}
              onChange={(e) => handleFieldChange("assigned_to", e.target.value)}
            >
              {ASSIGNEES.map((person) => (
                <option key={person} value={person}>{person}</option>
              ))}
            </select>
            {!isEdit && (
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={values.auto_balance}
                  onChange={(e) => handleFieldChange("auto_balance", e.target.checked)}
                />
                <span className="cell-sub">Auto-balance to least-loaded available staff</span>
              </label>
            )}
          </div>
        </div>

        {/* Urgency / Severity / Impact Matrix */}
        <fieldset className="matrix-fieldset">
          <legend className="form-label">
            Priority Scoring Matrix — Computed:{" "}
            <strong className={`priority-text-${matrix.priority.toLowerCase()}`}>
              {matrix.priority} ({matrix.priority_score}/125)
            </strong>
          </legend>
          <div className="matrix-grid">
            <label className="matrix-slider-item">
              <span>Urgency: <strong>{values.urgency}/5</strong></span>
              <input
                type="range"
                min={1}
                max={5}
                value={values.urgency}
                onChange={(e) => handleFieldChange("urgency", Number(e.target.value))}
              />
            </label>
            <label className="matrix-slider-item">
              <span>Severity: <strong>{values.severity}/5</strong></span>
              <input
                type="range"
                min={1}
                max={5}
                value={values.severity}
                onChange={(e) => handleFieldChange("severity", Number(e.target.value))}
              />
            </label>
            <label className="matrix-slider-item">
              <span>Impact: <strong>{values.impact}/5</strong></span>
              <input
                type="range"
                min={1}
                max={5}
                value={values.impact}
                onChange={(e) => handleFieldChange("impact", Number(e.target.value))}
              />
            </label>
          </div>
        </fieldset>

        {/* File Attachments */}
        <div className="form-field">
          <label htmlFor={fileId} className="form-label">
            <IconPaperclip size={14} /> Evidence &amp; Attachments (Images, PDF, Video, Docs · Max 5)
          </label>
          <input
            id={fileId}
            type="file"
            multiple
            accept="image/*,application/pdf,video/mp4,video/webm,.doc,.docx,.txt"
            className="form-input"
            onChange={handleFileUpload}
            disabled={uploading}
          />
          {uploading && <span className="cell-sub">Uploading attachments...</span>}
          {errors.attachments && <span className="field-error">{errors.attachments}</span>}
          {values.attachments.length > 0 && (
            <div className="attachments-chip-row">
              {values.attachments.map((att, idx) => (
                <span key={idx} className="meta-chip">
                  {att.originalName} ({Math.max(1, Math.round(att.size / 1024))} KB)
                  <button
                    type="button"
                    className="chip-remove-btn"
                    aria-label={`Remove ${att.originalName}`}
                    onClick={() =>
                      setValues((prev) => ({
                        ...prev,
                        attachments: prev.attachments.filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="dialog-footer">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting || uploading}>
            {submitting
              ? isEdit ? "Saving..." : "Submitting..."
              : isEdit ? "Save Changes" : "Submit Complaint"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function ComplaintFormDialog({
  open,
  initialComplaint,
  currentUser,
  complaints,
  kbArticles,
  demoMode,
  submitting,
  onClose,
  onSubmit,
  onUpvoteDuplicate,
  onSelfSolved,
}) {
  const titleId = useId();
  return (
    <ModalDialog open={open} onClose={onClose} labelledBy={titleId} className="dialog-xl">
      <ComplaintFormBody
        titleId={titleId}
        initialComplaint={initialComplaint}
        currentUser={currentUser}
        complaints={complaints}
        kbArticles={kbArticles}
        demoMode={demoMode}
        submitting={submitting}
        onCancel={onClose}
        onSubmit={onSubmit}
        onUpvoteDuplicate={onUpvoteDuplicate}
        onSelfSolved={onSelfSolved}
      />
    </ModalDialog>
  );
}
