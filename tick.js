// A worker keeps time even when the page is covered. It waits for the page's answer before it asks
// again, so a slow computer skips pictures instead of falling further and further behind.
const EVERY = 160, REST = 40; // milliseconds; the rest is for clicks and drawing
let asked = 0;
function ask() { asked = performance.now(); postMessage(0); }
onmessage = () => setTimeout(ask, Math.max(REST, EVERY - (performance.now() - asked)));
ask();
