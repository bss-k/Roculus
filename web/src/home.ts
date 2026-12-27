import { accountApi } from "./api/account";
import { LOGIN_PATH } from "./lib/paths";

const panel = document.querySelector<HTMLAnchorElement>("#panel")!;
panel.href = LOGIN_PATH;
accountApi.me().then(
  (me) => {
    if (!me) return;
    panel.href = me.dashboardUrl;
    panel.textContent = "Open Roculus";
  },
  () => undefined, // the page works without it
);

// The penguin watches the pointer.
const eyes = document.querySelector<SVGGElement>("#eyes")!;
const REACH = 16; // how far the eyes move, in the drawing's units
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  addEventListener("pointermove", (event) => {
    const face = eyes.ownerSVGElement!.getBoundingClientRect();
    const x = event.clientX - (face.left + face.width / 2);
    const y = event.clientY - (face.top + face.height * 0.7);
    const distance = Math.hypot(x, y) || 1;
    const move = Math.min(REACH, distance / 12);
    eyes.style.transform = `translate(${(x / distance) * move}px, ${(y / distance) * move}px)`;
  });
}
