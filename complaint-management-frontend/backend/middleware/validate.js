const { ValidationError } = require("../utils/errors");

function formatZodIssues(issues, source) {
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
function validate({ body, query, params } = {}) {
  return (req, _res, next) => {
    const details = [];

    if (params) {
      const parsed = params.safeParse(req.params || {});
      if (!parsed.success) {
        details.push(...formatZodIssues(parsed.error.issues, "params"));
      } else {
        Object.assign(req.params, parsed.data);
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

module.exports = {
  validate,
  formatZodIssues,
};
