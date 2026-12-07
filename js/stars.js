// Fondo espacial: campo de estrellas (canvas, se dibuja una sola vez por tamaño de pantalla)
// + algunas estrellas que titilan (CSS) + horizonte terrestre (CSS). Sin imágenes externas.
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

export function mountStars(layer = document.querySelector(".bg-layer")) {
  if (!layer || layer.dataset.stars) return;
  layer.dataset.stars = "1";
  layer.innerHTML = `<canvas class="bg-stars" aria-hidden="true"></canvas><div class="bg-twinkle" aria-hidden="true"></div>
    <div class="bg-horizon" aria-hidden="true"><i class="atmo"></i></div><div class="bg-vignette" aria-hidden="true"></div>`;
  const cv = layer.querySelector("canvas"), ctx = cv.getContext("2d");
  // Generador pseudoaleatorio con semilla: las estrellas no "saltan" al redibujar
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const draw = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), w = innerWidth, h = innerHeight;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.width = w + "px"; cv.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    seed = 7;
    const n = Math.min(900, Math.round((w * h) / 1700));
    for (let i = 0; i < n; i++) {
      const x = rnd() * w, y = rnd() * h * 0.92, r = rnd() ** 3 * 1.25 + 0.25, a = 0.25 + rnd() * 0.75;
      ctx.globalAlpha = a * (1 - (y / h) * 0.55); // menos estrellas cerca del horizonte
      ctx.fillStyle = rnd() > 0.92 ? "#dfe3ea" : "#ffffff";
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  };
  draw();
  let t; addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 180); }, { passive: true });
  // Estrellas que titilan
  const tw = layer.querySelector(".bg-twinkle");
  seed = 99;
  tw.innerHTML = Array.from({ length: reduce ? 0 : 26 }, () =>
    `<i style="left:${(rnd() * 100).toFixed(2)}%;top:${(rnd() * 70).toFixed(2)}%;--d:${(2.5 + rnd() * 4).toFixed(2)}s;--o:${(rnd() * 5).toFixed(2)}s;--s:${(1 + rnd() * 1.6).toFixed(1)}px"></i>`).join("");
}
