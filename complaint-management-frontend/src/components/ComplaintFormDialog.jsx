import { useId, useRef, useState } from "react";
import {
  ASSIGNEES,
  CATEGORIES,
  PRIORITIES,
  getAssignedPerson,
} from "../constants/complaints.js";
import { IconClose } from "./Icons.jsx";
import { ModalDialog } from "./ModalDialog.jsx";

function ComplaintFormBody({
  titleId,
  initialComplaint,
  submitting,
  onCancel,
  onSubmit,
}) {
  const isEdit = Boolean(initialComplaint);
  const nameId = useId();
  const nameErrId = useId();
  const studentIdField = useId();
  const emailId = useId();
  const emailErrId = useId();
  const categoryId = useId();
  const assigneeId = useId();
  const locationId = useId();
  const descId = useId();
  const descHelpId = useId();
  const descErrId = useId();

  const nameRef = useRef(null);
  const emailRef = useRef(null);
  const descRef = useRef(null);

  const [values, setValues] = useState({
    student_name: initialComplaint?.student_name || "",
    student_id: initialComplaint?.student_id || "",
    student_email: initialComplaint?.student_email || "",
    category: initialComplaint?.category || "Hostel",
    assigned_to:
      initialComplaint?.assigned_to ||
      getAssignedPerson(initialComplaint?.category || "Hostel"),
    customAssignee: false,
    location: initialComplaint?.location || "",
    priority: initialComplaint?.priority || "Medium",
    description: initialComplaint?.description || "",
  });

  const [touched, setTouched] = useState({});
  const [errors, setErrors] = useState({});

  const validateField = (field, val) => {
    if (field === "student_name") {
      if (!val.trim()) return "Student name is required.";
      if (val.trim().length < 2) return "Enter at least 2 characters.";
    }
    if (field === "student_email" && val.trim()) {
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
      }
      return next;
    });

    if (errors[field]) {
      const nextErr = validateField(field, nextVal);
      setErrors((prev) => ({ ...prev, [field]: nextErr }));
    }
  };

  const handleBlur = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    const err = validateField(field, values[field]);
    setErrors((prev) => ({ ...prev, [field]: err }));
  };

  const handleSubmit = (event) => {
    event.preventDefault();

    const nextErrors = {
      student_name: validateField("student_name", values.student_name),
      student_email: validateField("student_email", values.student_email),
      description: validateField("description", values.description),
    };

    setErrors(nextErrors);
    setTouched({
      student_name: true,
      student_email: true,
      description: true,
    });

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
      student_name: values.student_name.trim(),
      student_id: values.student_id.trim(),
      student_email: values.student_email.trim(),
      category: values.category,
      assigned_to: values.assigned_to.trim() || getAssignedPerson(values.category),
      location: values.location.trim(),
      priority: values.priority,
      description: values.description.trim(),
    });
  };

  return (
    <div className="dialog-surface">
      <div className="dialog-header">
        <div>
          <h1 id={titleId} className="dialog-title">
            {isEdit
              ? `Edit Complaint ${initialComplaint.complaint_id}`
              : "Submit New Complaint"}
          </h1>
          <p className="dialog-subtitle">
            {isEdit
              ? "Update complaint details, priority, or department assignment."
              : "Provide clear details so the right campus team can resolve your issue quickly."}
          </p>
        </div>

        <button
          type="button"
          className="dialog-close-btn"
          onClick={onCancel}
          aria-label="Close dialog"
        >
          <IconClose size={18} />
        </button>
      </div>

      <form className="dialog-form" onSubmit={handleSubmit} noValidate>
        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor={nameId} className="form-label">
              Student Name <span aria-hidden="true" className="required-mark">*</span>
            </label>
            <input
              ref={nameRef}
              id={nameId}
              name="student_name"
              type="text"
              className="form-input"
              value={values.student_name}
              onChange={(e) => handleFieldChange("student_name", e.target.value)}
              onBlur={() => handleBlur("student_name")}
              placeholder="e.g. Aarav Sharma"
              autoComplete="name"
              enterKeyHint="next"
              required
              autoFocus
              aria-invalid={Boolean(touched.student_name && errors.student_name)}
              aria-describedby={errors.student_name ? nameErrId : undefined}
            />
            {touched.student_name && errors.student_name && (
              <span id={nameErrId} className="field-error" role="alert">
                {errors.student_name}
              </span>
            )}
          </div>

          <div className="form-field">
            <label htmlFor={studentIdField} className="form-label">
              Student ID / Roll No.
            </label>
            <input
              id={studentIdField}
              name="student_id"
              type="text"
              className="form-input"
              value={values.student_id}
              onChange={(e) => handleFieldChange("student_id", e.target.value)}
              placeholder="e.g. STU-2026-014"
              autoCapitalize="characters"
              spellCheck={false}
              enterKeyHint="next"
            />
          </div>
        </div>

        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor={emailId} className="form-label">
              Campus Email
            </label>
            <input
              ref={emailRef}
              id={emailId}
              name="student_email"
              type="email"
              className="form-input"
              value={values.student_email}
              onChange={(e) => handleFieldChange("student_email", e.target.value)}
              onBlur={() => handleBlur("student_email")}
              placeholder="e.g. name@campus.edu"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="next"
              aria-invalid={Boolean(touched.student_email && errors.student_email)}
              aria-describedby={errors.student_email ? emailErrId : undefined}
            />
            {touched.student_email && errors.student_email && (
              <span id={emailErrId} className="field-error" role="alert">
                {errors.student_email}
              </span>
            )}
          </div>

          <div className="form-field">
            <label htmlFor={locationId} className="form-label">
              Location / Room / Route
            </label>
            <input
              id={locationId}
              name="location"
              type="text"
              className="form-input"
              value={values.location}
              onChange={(e) => handleFieldChange("location", e.target.value)}
              placeholder="e.g. Block B · Room 204"
              enterKeyHint="next"
            />
          </div>
        </div>

        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor={categoryId} className="form-label">
              Category <span aria-hidden="true" className="required-mark">*</span>
            </label>
            <select
              id={categoryId}
              name="category"
              className="form-input"
              value={values.category}
              onChange={(e) => handleFieldChange("category", e.target.value)}
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor={assigneeId} className="form-label">
              Assigned Handler
            </label>
            <select
              id={assigneeId}
              name="assigned_to"
              className="form-input"
              value={values.assigned_to}
              onChange={(e) => handleFieldChange("assigned_to", e.target.value)}
            >
              {ASSIGNEES.map((person) => (
                <option key={person} value={person}>
                  {person}
                </option>
              ))}
            </select>
          </div>
        </div>

        <fieldset className="priority-fieldset">
          <legend className="form-label">
            Priority <span aria-hidden="true" className="required-mark">*</span>
          </legend>
          <div className="priority-radio-group">
            {PRIORITIES.map((level) => (
              <label
                key={level}
                className={`priority-radio-pill priority-pill-${level.toLowerCase()} ${
                  values.priority === level ? "is-checked" : ""
                }`}
              >
                <input
                  type="radio"
                  name="priority"
                  value={level}
                  checked={values.priority === level}
                  onChange={(e) => handleFieldChange("priority", e.target.value)}
                />
                <span>{level}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="form-field">
          <label htmlFor={descId} className="form-label">
            Description <span aria-hidden="true" className="required-mark">*</span>
          </label>
          <textarea
            ref={descRef}
            id={descId}
            name="description"
            rows={4}
            maxLength={1000}
            className="form-textarea"
            value={values.description}
            onChange={(e) => handleFieldChange("description", e.target.value)}
            onBlur={() => handleBlur("description")}
            placeholder="Describe what happened, when it started, and any urgency details..."
            required
            aria-invalid={Boolean(touched.description && errors.description)}
            aria-describedby={`${descHelpId}${errors.description ? ` ${descErrId}` : ""}`}
          />
          <div className="field-footer">
            <span id={descHelpId} className="field-hint">
              Minimum 10 characters ({values.description.trim().length}/1000)
            </span>
            {touched.description && errors.description && (
              <span id={descErrId} className="field-error" role="alert">
                {errors.description}
              </span>
            )}
          </div>
        </div>

        <div className="dialog-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={submitting}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting
              ? isEdit
                ? "Saving..."
                : "Submitting..."
              : isEdit
              ? "Save Changes"
              : "Submit Complaint"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function ComplaintFormDialog({
  open,
  initialComplaint,
  submitting,
  onClose,
  onSubmit,
}) {
  const titleId = useId();
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      className="dialog-lg"
    >
      <ComplaintFormBody
        titleId={titleId}
        initialComplaint={initialComplaint}
        submitting={submitting}
        onCancel={onClose}
        onSubmit={onSubmit}
      />
    </ModalDialog>
  );
}
