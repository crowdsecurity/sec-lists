/*
 * Native-API integrity probe for the CrowdSec AppSec bot challenge.
 *
 * Reports what each API's source looks like, read through a clean realm so a
 * patched toString cannot hide itself; the appsec-config decides what counts
 * as patched. One character per SCAN entry, so the cookie cost is fixed:
 *   =  native-shaped source
 *   P  native-shaped source, but carries .prototype (native methods and
 *      getters never do)
 *   ~  any other source
 *   -  absent, or not a function
 *   !  reading it threw
 */

// Position in the output is the index here: append only. Reordering or
// removing an entry changes what existing rules read, and needs a v2 file.
const SCAN = [
  "Function.prototype.toString",
  "navigator.permissions.query",
  "navigator.webdriver",
  "navigator.userAgentData.getHighEntropyValues",
  "navigator.deviceMemory",
  "navigator.hardwareConcurrency",
  "navigator.plugins",
  "navigator.mediaDevices.enumerateDevices",
  "speechSynthesis.getVoices",
  "HTMLCanvasElement.prototype.toDataURL",
  "WebGLRenderingContext.prototype.getParameter",
  "WebGLRenderingContext.prototype.getExtension",
  "Intl.DateTimeFormat.prototype.resolvedOptions",
  "navigator.userAgent",
  "navigator.appCodeName",
  "navigator.platform",
  "navigator.languages",
  "devicePixelRatio",
  "matchMedia",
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
    for (const path of SCAN) {
      try {
        out += observe(path, toStr);
      } catch {
        out += "!";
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
