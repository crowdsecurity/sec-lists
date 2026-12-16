/*
 * SharedWorker identity probe for the CrowdSec AppSec bot challenge.
 *
 * CDP's user-agent override reaches the page and dedicated workers, but not
 * SharedWorkers, which are separate targets: a SharedWorker still reports the
 * real browser.
 */

const WORKER_SRC =
  "onconnect=function(e){var p=e.ports[0],n=navigator,o={ua:n.userAgent,pl:n.platform};" +
  "if(!n.userAgentData){p.postMessage(o);return}" +
  "n.userAgentData.getHighEntropyValues(['platform']).then(function(h){o.chPl=h.platform;o.chMob=h.mobile;p.postMessage(o)}," +
  "function(){p.postMessage(o)})}";

// Shared custom_js budget: whatever is left when this deadline fires is
// reported as a timeout, never as a mismatch.
const WORKER_DEADLINE_MS = 400;

export function collectSignals(fp) {
  fp.custom = fp.custom || {};
  // Absent key: module never ran. "": it ran but did not finish.
  fp.custom.cfSwStatus = "";

  if (typeof SharedWorker === "undefined") {
    fp.custom.cfSwStatus = "na";
    return undefined;
  }
  return new Promise((resolve) => {
    const t0 = performance.now();
    let done = false;
    const finish = (status) => {
      if (!done) {
        done = true;
        fp.custom.cfSwStatus = status;
        // Lab cold starts are 7-11 ms on Blink and 21-67 ms on Gecko; this
        // records what real devices pay.
        fp.custom.cfSwMs = Math.round(performance.now() - t0);
        resolve();
      }
    };
    const timer = setTimeout(() => finish("timeout"), WORKER_DEADLINE_MS);
    try {
      const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
      // A unique name, or a cached worker from another tab answers instead.
      const w = new SharedWorker(url, "cs-" + Math.random().toString(36).slice(2));
      w.port.onmessage = (ev) => {
        const o = ev.data || {};
        fp.custom.cfSwUa = String(o.ua || "");
        fp.custom.cfSwPlatform = String(o.pl || "");
        if (o.chPl !== undefined) {
          fp.custom.cfSwChPlatform = String(o.chPl);
          fp.custom.cfSwChMobile = !!o.chMob;
        }
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        finish("ok");
      };
      w.onerror = () => {
        clearTimeout(timer);
        finish("err");
      };
      w.port.start();
    } catch {
      clearTimeout(timer);
      finish("err");
    }
  });
}
