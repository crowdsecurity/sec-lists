/*
 * JavaScript error traits for the CrowdSec AppSec bot challenge.
 *
 * Reports raw observations only; the appsec-config interprets them.
 */

// Wording of the TypeError thrown when reading a property of null.
// Unknown wordings are sent truncated, so new ones can be added here later.
const NULL_READ = [
  ["Cannot read properties of null", "crp"],
  ["Cannot read property ", "crpo"],
  ["can't access property", "cap"],
  ["o is null", "oin"],
  ["null is not an object", "nino"],
];

function nullReadCode() {
  try {
    const o = null;
    return "none:" + typeof o.x;
  } catch (e) {
    const m = String(e && e.message);
    for (const [prefix, code] of NULL_READ) {
      if (m.indexOf(prefix) === 0) {
        return code;
      }
    }
    return "?" + m.slice(0, 40);
  }
}

export function collectSignals(fp) {
  fp.custom = fp.custom || {};
  // Absent key: module never ran. "err": this probe threw.
  fp.custom.cfErrNull = "err";
  fp.custom.cfErrProps = [];
  fp.custom.cfMoz = false;

  try {
    fp.custom.cfErrNull = nullReadCode();
  } catch {
    // keep "err"
  }
  try {
    fp.custom.cfErrProps = Object.getOwnPropertyNames(new Error("x")).sort();
  } catch {
    // keep []
  }
  try {
    fp.custom.cfMoz = typeof CSS !== "undefined" && CSS.supports("-moz-appearance", "none");
  } catch {
    // keep false
  }
  return undefined;
}
