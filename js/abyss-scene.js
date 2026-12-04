/* Original deep-water illustration. Redraw only when its container changes size. */
(() => {
  const stage = document.querySelector(".abyss-hero, .sea-auth .page");
  if (!stage) return;

  const canvas = document.createElement("canvas");
  canvas.className = "abyss-scene";
  canvas.setAttribute("aria-hidden", "true");
  stage.prepend(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  function draw() {
    const w = Math.round(stage.clientWidth), h = Math.round(stage.clientHeight);
    if (!w || !h) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * scale; canvas.height = h * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    let seed = 1526;
    function random() {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const light = ctx.createRadialGradient(w * .72, h * -.2, 0, w * .72, h * .02, Math.max(w * .76, h));
    light.addColorStop(0, "#175660"); light.addColorStop(.35, "#103c51");
    light.addColorStop(.66, "#0a2337"); light.addColorStop(1, "#081422");
    ctx.fillStyle = light; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      const start = w * (.24 + random() * .9);
      const width = w * (.002 + random() * .025);
      const far = start - h * (.22 + random() * .24);
      const ray = ctx.createLinearGradient(0, 0, 0, h);
      ray.addColorStop(0, "rgba(130,225,218,.06)"); ray.addColorStop(1, "rgba(130,225,218,0)");
      ctx.fillStyle = ray;
      ctx.beginPath(); ctx.moveTo(start, 0); ctx.lineTo(start + width, 0);
      ctx.lineTo(far + width * 2, h); ctx.lineTo(far, h); ctx.fill();
    }
    for (let i = 0; i < w / 4; i++) {
      const px = random() * w, py = random() * h;
      ctx.fillStyle = `rgba(140,224,217,${.12 + random() * .35})`;
      ctx.beginPath(); ctx.arc(px, py, .3 + random() * 1.1, 0, Math.PI * 2); ctx.fill();
    }

    for (let i = 0; i < 26; i++) {
      const px = w * (.11 + random() * .42), py = h * (.61 + random() * .16);
      const size = 1.2 + random() * 2.3;
      ctx.fillStyle = "#72a7b176";
      ctx.beginPath(); ctx.ellipse(px, py, size, size * .27, -.2, 0, 2 * Math.PI);
      ctx.moveTo(px - size * .7, py); ctx.lineTo(px - size * 1.5, py - size * .42);
      ctx.lineTo(px - size * 1.5, py + size * .34); ctx.fill();
    }

    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath(); ctx.moveTo(0, h);
      for (let px = 0; px <= w + 8; px += 8) {
        const t = px / w;
        const ridge = .79 + layer * .07 + .06 * Math.sin(8 * t + layer * .8) + .036 * Math.sin(21 * t + layer * 2);
        ctx.lineTo(px, h * (ridge + random() * .014));
      }
      ctx.lineTo(w, h); ctx.closePath(); ctx.fillStyle = ["#0d2c3c", "#0b2130", "#081825"][layer]; ctx.fill();
    }
  }
  draw();
  if (typeof ResizeObserver === "function") new ResizeObserver(draw).observe(stage);
  else window.addEventListener("resize", draw);
})();
