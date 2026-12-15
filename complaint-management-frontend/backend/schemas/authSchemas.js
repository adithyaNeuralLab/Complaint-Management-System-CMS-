const { z } = require("zod");

const emailField = z
  .string({ required_error: "Email is required" })
  .trim()
  .toLowerCase()
  .email("Please provide a valid email address")
  .max(254);

const registerSchema = {
  body: z.object({
    name: z
      .string({ required_error: "Name, email, and password are required" })
      .trim()
      .min(1, "Name is required")
      .max(120),
    email: emailField,
    password: z
      .string({ required_error: "Name, email, and password are required" })
      .min(6, "Password must be at least 6 characters")
      .max(128, "Password must be at most 128 characters"),
    role: z.string().trim().max(60).optional(),
    department: z.string().trim().max(120).optional(),
    studentOrStaffId: z.string().trim().max(64).optional(),
    phone: z.string().trim().max(32).optional(),
    whatsapp: z.string().trim().max(32).optional(),
  }),
};

const loginSchema = {
  body: z.object({
    email: emailField,
    password: z
      .string({ required_error: "Email and password are required" })
      .min(1, "Password is required")
      .max(128),
    otpCode: z.string().trim().max(16).optional(),
  }),
};

const ssoSchema = {
  body: z.object({
    provider: z.enum(["google", "microsoft"], {
      errorMap: () => ({ message: "Unsupported SSO provider (use google or microsoft)" }),
    }),
    email: emailField,
    name: z.string().trim().max(120).optional(),
  }),
};

const verify2faSchema = {
  body: z.object({
    code: z
      .string({ required_error: "6-digit verification code is required" })
      .trim()
      .regex(/^\d{6}$/, "Invalid 6-digit 2FA verification code"),
  }),
};

const sessionParamsSchema = {
  params: z.object({
    sessionId: z
      .string()
      .trim()
      .min(1, "Session ID is required")
      .max(64),
  }),
};

const refreshSchema = {
  body: z.object({
    refreshToken: z
      .string({ required_error: "Refresh token required" })
      .trim()
      .min(1, "Refresh token required")
      .max(2048),
  }),
};

const logoutSchema = {
  body: z.object({
    refreshToken: z.string().trim().max(2048).optional(),
  }),
};

module.exports = {
  registerSchema,
  loginSchema,
  ssoSchema,
  verify2faSchema,
  sessionParamsSchema,
  refreshSchema,
  logoutSchema,
};
