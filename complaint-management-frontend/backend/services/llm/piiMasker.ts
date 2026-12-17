export interface PiiReplacement {
  placeholder: string;
  category: "EMAIL" | "PHONE" | "ROLL_ID" | "NAME";
  original: string;
}

export interface PiiMaskResult {
  maskedText: string;
  piiCount: number;
  replacements: PiiReplacement[];
  redactionMap: Record<string, string>;
}

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

// Matches Indian (+91-98450-10001, +91 9845010001, 9845010001) & international phone patterns
const PHONE_REGEX =
  /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\b(?:\d{5}[\s.-]\d{5}|\d{3}[\s.-]\d{3}[\s.-]\d{4}|[6-9]\d{9})\b/g;

// Campus roll numbers / student & staff IDs (e.g., STU-2026-014, FAC-2026-009, STAFF-2026-021, 1RV21CS045, 22BCE1042)
const ROLL_ID_REGEX =
  /\b(?:(?:STU|FAC|STAFF|HOD|ADM|SUP|EMP|ROLL|USN)-\d{2,4}-[A-Z0-9]{2,8}|[1-9][A-Z]{2}\d{2}[A-Z]{2,4}\d{3,4}|(?:roll(?:\s*(?:no|number|id))?|usn)\s*[:#-]?\s*[A-Z0-9-]{4,18})\b/gi;

// Honorific names (Dr. Kavita Rao, Prof. Raghavendra Kulkarni, Mr. Aarav Sharma) and self-introductions
const HONORIFIC_NAME_REGEX =
  /\b(?:Mr\.?|Mrs\.?|Ms\.?|Dr\.?|Prof\.?)\s+[A-Z][a-z]{1,24}(?:\s+[A-Z][a-z]{1,24}){0,2}\b/g;

const INTRO_NAME_REGEX =
  /\b((?:my name is|i am|this is|reported by|student name[:\s]+)\s+)([A-Z][a-z]{1,24}(?:\s+[A-Z][a-z]{1,24}){0,2})\b/g;

function escapeRegex(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function maskPii(
  input: string,
  options: { knownNames?: string[] } = {}
): PiiMaskResult {
  let text = String(input || "");
  if (!text) {
    return { maskedText: "", piiCount: 0, replacements: [], redactionMap: {} };
  }

  const replacements: PiiReplacement[] = [];
  const redactionMap: Record<string, string> = {};
  const valueToPlaceholder = new Map<string, string>();
  const counters: Record<PiiReplacement["category"], number> = {
    EMAIL: 0,
    PHONE: 0,
    ROLL_ID: 0,
    NAME: 0,
  };

  const register = (category: PiiReplacement["category"], original: string): string => {
    const key = `${category}:${original.toLowerCase()}`;
    const existing = valueToPlaceholder.get(key);
    if (existing) return existing;
    counters[category] += 1;
    const placeholder = `[${category}_${counters[category]}]`;
    valueToPlaceholder.set(key, placeholder);
    redactionMap[placeholder] = original;
    replacements.push({ placeholder, category, original });
    return placeholder;
  };

  // 1. Emails
  text = text.replace(EMAIL_REGEX, (match) => register("EMAIL", match));

  // 2. Roll numbers / Student & Staff IDs
  text = text.replace(ROLL_ID_REGEX, (match) => register("ROLL_ID", match));

  // 3. Phone numbers
  text = text.replace(PHONE_REGEX, (match) => {
    const digits = match.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 15) return match;
    return register("PHONE", match);
  });

  // 4. Known names supplied from complaint / user records (longest first)
  const uniqueNames = Array.from(
    new Set(
      (options.knownNames || [])
        .map((n) => String(n || "").trim())
        .filter((n) => n.length >= 3 && !/^anonymous/i.test(n))
    )
  ).sort((a, b) => b.length - a.length);

  for (const name of uniqueNames) {
    const pattern = new RegExp(`\\b${escapeRegex(name)}\\b`, "gi");
    text = text.replace(pattern, (match) => register("NAME", match));
  }

  // 5. Honorific & self-introduced names
  text = text.replace(HONORIFIC_NAME_REGEX, (match) => register("NAME", match));
  text = text.replace(INTRO_NAME_REGEX, (_full, prefix: string, name: string) => {
    return `${prefix}${register("NAME", name)}`;
  });

  return {
    maskedText: text,
    piiCount: replacements.length,
    replacements,
    redactionMap,
  };
}

export function restorePii(text: string, redactionMap: Record<string, string>): string {
  let out = String(text || "");
  for (const [placeholder, original] of Object.entries(redactionMap || {})) {
    out = out.split(placeholder).join(original);
  }
  return out;
}
