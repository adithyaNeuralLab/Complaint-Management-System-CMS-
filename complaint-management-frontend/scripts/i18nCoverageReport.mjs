import { getTranslationCoverageReport } from "../src/i18n/translations.js";

const report = getTranslationCoverageReport();
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
const incomplete = report.locales.filter((l) => l.missingCount > 0);
if (incomplete.length > 0) {
  process.exitCode = 1;
}
