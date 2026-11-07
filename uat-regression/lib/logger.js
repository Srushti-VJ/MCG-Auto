// Structured execution log: one JSON line per check -> consumed by reporting/build_reports.py
const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, '..', '..', 'reports', 'raw');
fs.mkdirSync(DIR, { recursive: true });

function log(record) {
  const rec = { ts: new Date().toISOString(), ...record };
  fs.appendFileSync(path.join(DIR, 'execution-log.jsonl'), JSON.stringify(rec) + '\n');
  return rec;
}
// Convenience: log a check and return its pass/fail so the test can soft-assert.
function check({ tc, module, pmItem, scenario, expected, actual, pass, severity = 'Medium', browser = 'chromium', env = 'UAT', evidence = '', observation = '' }) {
  log({ tc, module, pmItem, scenario, expected, actual: String(actual), status: pass ? 'PASS' : 'FAIL', severity: pass ? '' : severity, browser, env, evidence, observation });
  return pass;
}
function writeJson(name, data) {
  fs.writeFileSync(path.join(DIR, name), JSON.stringify(data, null, 2));
}
module.exports = { log, check, writeJson, RAW_DIR: DIR };
