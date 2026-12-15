import type { NextFunction, Request, Response } from "express";
import type { ZodIssue, ZodTypeAny, z } from "zod";
import { ValidationError, type ErrorDetail } from "../utils/errors";

export interface ValidationSchemaSet<
  TParams extends ZodTypeAny = ZodTypeAny,
  TQuery extends ZodTypeAny = ZodTypeAny,
  TBody extends ZodTypeAny = ZodTypeAny,
> {
  params?: TParams;
  query?: TQuery;
  body?: TBody;
}

export type InferSchemaBody<T extends { body?: ZodTypeAny }> =
  T["body"] extends ZodTypeAny ? z.infer<T["body"]> : unknown;

export type InferSchemaQuery<T extends { query?: ZodTypeAny }> =
  T["query"] extends ZodTypeAny ? z.infer<T["query"]> : unknown;

export type InferSchemaParams<T extends { params?: ZodTypeAny }> =
  T["params"] extends ZodTypeAny ? z.infer<T["params"]> : unknown;

export function formatZodIssues(issues: ZodIssue[], source: string): ErrorDetail[] {
  return issues.map((issue) => ({
    field: [source, ...issue.path.map(String)].filter(Boolean).join("."),
    message: issue.message,
    code: issue.code,
  }));
}

/**
 * Express middleware validating req.params, req.query, and/or req.body with Zod schemas.
 * Express 5 safe: defines req.query on the request instance instead of mutating the read-only prototype getter.
 */
export function validate<
  TParams extends ZodTypeAny = ZodTypeAny,
  TQuery extends ZodTypeAny = ZodTypeAny,
  TBody extends ZodTypeAny = ZodTypeAny,
>({ body, query, params }: ValidationSchemaSet<TParams, TQuery, TBody> = {}) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const details: ErrorDetail[] = [];

    if (params) {
      const parsed = params.safeParse(req.params || {});
      if (!parsed.success) {
        details.push(...formatZodIssues(parsed.error.issues, "params"));
      } else {
        Object.assign(req.params, parsed.data as Record<string, string>);
      }
    }

    if (query) {
      const parsed = query.safeParse(req.query || {});
      if (!parsed.success) {
        details.push(...formatZodIssues(parsed.error.issues, "query"));
      } else {
        Object.defineProperty(req, "query", {
          value: parsed.data,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
    }

    if (body) {
      const parsed = body.safeParse(req.body ?? {});
      if (!parsed.success) {
        details.push(...formatZodIssues(parsed.error.issues, "body"));
      } else {
        req.body = parsed.data;
      }
    }

    if (details.length > 0) {
      const summary = details.length === 1 ? details[0].message : "Request validation failed";
      return next(new ValidationError(summary, details));
    }

    return next();
  };
}
