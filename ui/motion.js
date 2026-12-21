// Sample a damped oscillator once per gesture. The compositor interpolates
// transforms between samples. No idle frame callbacks or layout loops.
export function spring(node, duration, frame, velocity = 0, damping = 0.76) {
  if (!node || !duration || !node.animate) return;
  const omega = 9.4,
    drag = damping * omega;
  const rate = Math.sqrt(omega * omega - drag * drag);
  const impulse = (drag - Math.max(-3, Math.min(9, velocity))) / rate;
  const points = Array.from({ length: 32 }, (_, i) => {
    const t = i / 31;
    const amount =
      i === 31
        ? 1
        : 1 -
          Math.exp(-drag * t) *
            (Math.cos(rate * t) + impulse * Math.sin(rate * t));
    return frame(amount);
  });
  return node.animate(points, { duration, easing: "linear" });
}

export function menuMotion(dialog, duration, closed) {
  let g, move, tapOutside;
  const small = matchMedia("(max-width:760px)");
  function enter() {
    g = null;
    move?.cancel();
    dialog.style.transform = "";
    dialog.scrollTop = 0;
    const h = small.matches ? Math.min(160, dialog.offsetHeight * 0.4) : 16;
    move = spring(dialog, duration(), (n) => ({
      transform:
        "translateY(" +
        h * (1 - n) +
        "px) scale(" +
        (small.matches ? 1 : 0.96 + 0.04 * n) +
        ")",
      opacity: 0.3 + 0.7 * Math.min(1, n * 2),
    }));
  }
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    g = null;
    move?.cancel();
    dialog.style.transform = "";
    closed();
  });
  const outside = (e) => {
    const b = dialog.getBoundingClientRect();
    return (
      e.target === dialog &&
      (e.clientX < b.left ||
        e.clientX > b.right ||
        e.clientY < b.top ||
        e.clientY > b.bottom)
    );
  };
  dialog.addEventListener("pointerdown", (e) => {
    tapOutside = outside(e);
    if (
      !e.isPrimary ||
      e.button ||
      !e.target.closest(".sheetHandle") ||
      !small.matches
    )
      return;
    const offset = new DOMMatrixReadOnly(getComputedStyle(dialog).transform)
      .m42;
    move?.cancel();
    g = {
      id: e.pointerId,
      start: e.clientY - offset,
      y: e.clientY,
      offset,
      v: 0,
      time: e.timeStamp,
    };
    dialog.setPointerCapture(g.id);
  });
  dialog.addEventListener("pointermove", (e) => {
    if (g?.id !== e.pointerId) return;
    g.offset = Math.max(0, e.clientY - g.start);
    g.v = (e.clientY - g.y) / Math.max(1, e.timeStamp - g.time);
    g.y = e.clientY;
    g.time = e.timeStamp;
    dialog.style.transform = "translateY(" + g.offset + "px)";
  });
  function finish(e) {
    if (tapOutside && outside(e) && e.type === "pointerup") {
      dialog.close();
      return;
    }
    if (g?.id !== e.pointerId) return;
    const { offset, v, time } = g;
    g = null;
    const h = dialog.offsetHeight,
      dismiss =
        e.type === "pointerup" &&
        (offset > h * 0.27 ||
          (v > 0.6 && e.timeStamp - time < 90 && offset > 30));
    const dest = dismiss ? h + 24 : 0;
    dialog.style.transform = "";
    move = spring(dialog, dismiss ? duration() * 0.52 : duration(), (n) => ({
      transform: "translateY(" + (offset + (dest - offset) * n) + "px)",
    }));
    if (dismiss) {
      if (move) move.onfinish = () => dialog.close();
      else dialog.close();
    }
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    dialog.addEventListener(type, finish);
  return enter;
}

// At most one page reveal. Animate the viewport as a unit instead of
// starting effects for all rows in a large library.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const live = new WeakMap();
export function reveal(node, duration, kind = "page", direction = 1) {
  if (!node) return;
  live.get(node)?.cancel();
  if (!duration || document.hidden || calm.matches || !node.animate) return;
  const from =
    kind === "page"
      ? "translate3d(" + direction * 12 + "px,4px,0)"
      : kind === "cover"
        ? "translate3d(0,6px,0) scale(.97)"
        : "translate3d(0,6px,0)";
  const move = node.animate(
    [
      { opacity: kind === "page" ? 0.6 : 0.44, transform: from },
      { opacity: 1, transform: "translate3d(0,0,0)" },
    ],
    { duration: Math.min(330, duration), easing: "cubic-bezier(.2,.78,.28,1)" },
  );
  live.set(node, move);
  move.onfinish = () => live.delete(node);
}
