import { requestRender } from "./bus.js";

export function go(hash) {
  if (location.hash === hash) requestRender({ resetScroll: true });
  else location.hash = hash;
}
