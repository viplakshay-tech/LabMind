import { readFileSync } from "node:fs";

function readReport(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    console.error(`Unable to read npm audit report at ${path}: ${error.message}`);
    process.exitCode = 1;
    return null;
  }
}

function report(label, path) {
  const data = readReport(path);
  if (!data) return;

  const counts = data.metadata?.vulnerabilities ?? {};
  console.log(`\\n=== ${label} ===`);
  console.log(
    `Counts: info=${counts.info ?? 0}, low=${counts.low ?? 0}, moderate=${counts.moderate ?? 0}, high=${counts.high ?? 0}, critical=${counts.critical ?? 0}, total=${counts.total ?? 0}`,
  );

  const vulnerabilities = Object.entries(data.vulnerabilities ?? {});
  if (vulnerabilities.length === 0) {
    console.log("No advisories reported.");
    return;
  }

  for (const [name, item] of vulnerabilities) {
    const via = (item.via ?? []).map((entry) =>
      typeof entry === "string"
        ? entry
        : [entry.title ?? entry.name, entry.url, entry.range].filter(Boolean).join(" | "),
    );
    console.log(
      JSON.stringify({
        package: name,
        severity: item.severity,
        direct: item.isDirect,
        range: item.range,
        via,
        fixAvailable: item.fixAvailable ?? false,
      }),
    );
  }
}

const [allPath, productionPath] = process.argv.slice(2);
if (!allPath || !productionPath) {
  console.error("Usage: node scripts/report-npm-audit.mjs <all-report.json> <production-report.json>");
  process.exit(2);
}
report("All dependencies", allPath);
report("Production dependencies only", productionPath);
