/*
 * Native-API integrity probe for the CrowdSec AppSec bot challenge.
 *
 * Reports what each API's source looks like, read through a clean realm so a
 * patched toString cannot hide itself; the appsec-config decides what counts
 * as patched. Output is one <id><code> pair per SCAN entry, e.g. "00=01=02P".
 * Codes:
 *   =  native-shaped source
 *   P  native-shaped source, but carries .prototype (native methods and
 *      getters never do)
 *   ~  any other source
 *   -  absent, or not a function
 *   !  reading it threw
 * Codes are never hex, so two hex characters in a row are always one whole id
 * and a rule can match one API with e.g. `matches "0f[~P]"`.
 */

// Ids are two lowercase hex characters. Rules match on them: never change or
// reuse an id. Entries can be added, removed or reordered freely.
const SCAN = [
  ["00", "Function.prototype.toString"],
  ["01", "navigator.permissions.query"],
  ["02", "navigator.webdriver"],
  ["03", "navigator.userAgentData.getHighEntropyValues"],
  ["04", "navigator.deviceMemory"],
  ["05", "navigator.hardwareConcurrency"],
  ["06", "navigator.plugins"],
  ["07", "navigator.mediaDevices.enumerateDevices"],
  ["08", "speechSynthesis.getVoices"],
  ["09", "HTMLCanvasElement.prototype.toDataURL"],
  ["0a", "WebGLRenderingContext.prototype.getParameter"],
  ["0b", "WebGLRenderingContext.prototype.getExtension"],
  ["0c", "Intl.DateTimeFormat.prototype.resolvedOptions"],
  ["0d", "navigator.userAgent"],
  ["0e", "navigator.appCodeName"],
  ["0f", "navigator.platform"],
  ["10", "navigator.languages"],
  ["11", "devicePixelRatio"],
  ["12", "matchMedia"],
];

// Shape only, not the name: Gecko prints a getter as "function platform()"
// while its .name is "get platform".
const NATIVE = /^function [^(]*\(\) \{ \[native code\] \}$/;

function lookup(path) {
  const parts = path.split(".");
  let obj = window;
  for (let i = 0; i < parts.length - 1; i++) {
    obj = obj[parts[i]];
    if (obj == null) {
      return null;
    }
  }
  return { obj, name: parts[parts.length - 1] };
}

function observe(path, toStr) {
  const t = lookup(path);
  if (!t) {
    return "-";
  }
  let o = t.obj;
  let d = null;
  while (o !== null && !d) {
    d = Object.getOwnPropertyDescriptor(o, t.name);
    o = Object.getPrototypeOf(o);
  }
  const fn = d && (d.get || d.value);
  if (typeof fn !== "function") {
    return "-";
  }
  if (!NATIVE.test(toStr.call(fn).replace(/\s+/g, " ").trim())) {
    return "~";
  }
  return fn.prototype === undefined ? "=" : "P";
}

export function collectSignals(fp) {
  fp.custom = fp.custom || {};
  // Absent key: module never ran. "": no clean realm to read sources from.
  fp.custom.cfApiObs = "";

  let frame = null;
  try {
    frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-same-origin");
    frame.style.display = "none";
    document.body.appendChild(frame);
    const toStr = frame.contentWindow.Function.prototype.toString;
    let out = "";
    for (const [id, path] of SCAN) {
      try {
        out += id + observe(path, toStr);
      } catch {
        out += id + "!";
      }
    }
    fp.custom.cfApiObs = out;
  } catch {
    // no clean realm: sentinel stands
  } finally {
    if (frame) {
      frame.remove();
    }
  }
  return undefined;
}
