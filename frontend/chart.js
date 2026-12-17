// All indicator values come from /api/market. The viewport only slices the series.
function createChart() {
  const $ = id => document.getElementById(id);
  const plot = $("plot"), svg = $("chart"), tip = $("tooltip");
  const up = "#ff6575", down = "#27d3a0", muted = "#95a5b9", grid = "#26313d";
  const gold = "#ffc665", violet = "#bb9bff", blue = "#67b5ff", mint = "#63e2c0";
  const layers = {ma: true, boll: false, macd: true};
  const fmt = n => n == null ? "—" : n.toFixed(2);
  const vol = n => n >= 10000 ? fmt(n / 10000) + "万" : String(Math.round(n));
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
  let rows = [], period, prev, end, count, drag, cursor, selected;
  const span = (text, color) => `<span style="color:${color}">${text}</span>`;
  const line = (x, y, x2, y2, color, dash = "") =>
    `<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-dasharray="${dash || 'none'}"/>`;
  const rect = (x, y, width, height, color) =>
    `<rect x="${x}" y="${y}" width="${width}" height="${Math.max(1, height)}" fill="${color}"/>`;
  const label = (x, y, value, color = muted, align = "start") =>
    `<text x="${x}" y="${y}" font-size="12" fill="${color}" dominant-baseline="middle" text-anchor="${align}">${value}</text>`;

  function readouts(bar) {
    const values = [];
    if (period === "minute") values.push(span("分时 " + fmt(bar.close), mint));
    if (layers.ma) {
      values.push(span("MA5 " + fmt(bar.ma5), gold), span("MA10 " + fmt(bar.ma10), blue),
        span("MA20 " + fmt(bar.ma20), violet));
    }
    if (layers.boll) {
      values.push(span("上轨 " + fmt(bar.upper), "#79d8df"));
      if (!layers.ma) values.push(span("中轨 " + fmt(bar.ma20), violet));
      values.push(span("下轨 " + fmt(bar.lower), "#79d8df"));
    }
    $("legend").innerHTML = values.join("") || "K 线 · 不复权";
    $("vol-legend").innerHTML = "成交量 " + span(vol(bar.volume) + " 手", "#d7e1ee");
    $("macd-legend").innerHTML = "MACD " + span("DIF " + fmt(bar.dif), gold) +
      span("DEA " + fmt(bar.dea), blue) + span(fmt(bar.macd), bar.macd >= 0 ? up : down);
  }

  function draw() {
    if (!rows.length) return;
    const width = plot.clientWidth, H = plot.clientHeight, narrow = width < 550;
    const W = width - (narrow ? 54 : 67), bottom = H - 28;
    if (W < 80 || H < 130) return;
    const data = rows.slice(end - count, end);
    const last = data.at(-1);
    const minute = period === "minute";
    const step = W / count, size = Math.min(23, Math.max(1, step * .66));
    const x = i => (i + .5) * step;
    const priceBottom = Math.floor(bottom * (layers.macd ? .56 : .72));
    const volTop = priceBottom + 32, volBottom = layers.macd ? Math.floor(bottom * .77) : bottom;
    const macdTop = volBottom + 32;
    const colors = data.map((b, i) => b.close >= (minute ? (rows[end - count + i - 1]?.close ?? prev) : b.open) ? up : down);
    const keys = layers.ma ? ["ma5", "ma10", "ma20"] : [];
    if (layers.boll) keys.push("upper", "lower", "ma20");
    const prices = data.flatMap(b => [b.high, b.low, ...keys.map(k => b[k])]).filter(Number.isFinite);
    if (minute && prev > 0) prices.push(prev);
    const hi = Math.max(...prices), lo = Math.min(...prices);
    const pad = Math.max((hi - lo) * .09, .02);
    const min = lo - pad, max = hi + pad;
    const py = n => 9 + (max - n) / (max - min) * (priceBottom - 12);
    const volumeMax = Math.max(1, ...data.map(b => b.volume));
    const vy = n => volBottom - n / volumeMax * (volBottom - volTop);
    const amplitude = Math.max(.0001, ...data.flatMap(b => [b.dif, b.dea, b.macd].map(Math.abs)));
    const my = n => (macdTop + bottom) / 2 - n / amplitude * (bottom - macdTop) / 2;
    let out = "";
    function curve(key, scale, color, thickness = 1.55, dashed = false) {
      const points = data.map((b, i) => b[key] == null ? "" : x(i) + "," + scale(b[key])).join(" ");
      out += `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="${thickness}" stroke-linejoin="round" stroke-dasharray="${dashed ? '5 3' : 'none'}"/>`;
    }
    const spacing = period === "m5" ? 125 : narrow ? 82 : 114;
    const ticks = Math.min(count, Math.max(2, Math.floor(W / spacing) + 1));
    for (let i = 0; i < ticks; i++) {
      const index = Math.round(i * (count - 1) / (ticks - 1));
      const t = data[index].time;
      const time = minute || (period === "m5" && narrow) ? t.slice(11) : period === "m5" ? t.slice(5) : narrow ? t.slice(5) : t;
      const xx = x(index);
      out += line(xx, 9, xx, bottom, grid, "3 4") + label(xx, H - 12, time, muted,
        i === 0 ? "start" : i === ticks - 1 ? "end" : "middle");
    }
    const right = width - 2, lastY = py(last.close);
    for (let i = 0; i <= 4; i++) {
      const p = min + i * (max - min) / 4;
      out += line(0, py(p), W, py(p), grid);
      if (Math.abs(py(p) - lastY) > 18) out += label(right, py(p), fmt(p), muted, "end");
    }
    out += line(0, priceBottom + 1, width, priceBottom + 1, grid);
    if (minute) {
      const points = data.map((b, i) => x(i) + "," + py(b.close)).join(" ");
      out += `<defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${mint}" stop-opacity=".21"/><stop offset="1" stop-color="${mint}" stop-opacity="0"/></linearGradient></defs>`;
      out += `<polygon points="${points} ${x(count-1)},${priceBottom} ${x(0)},${priceBottom}" fill="url(#area)"/>`;
      if (prev > 0) out += line(0, py(prev), W, py(prev), muted, "5 5");
      curve("close", py, mint, 1.9);
    } else {
      data.forEach((b, i) => {
        out += line(x(i), py(b.high), x(i), py(b.low), colors[i]);
        out += rect(x(i) - size / 2, py(Math.max(b.open, b.close)), size, Math.abs(py(b.open) - py(b.close)), colors[i]);
      });
    }
    if (layers.ma) {
      curve("ma5", py, gold);
      curve("ma10", py, blue);
    }
    if (layers.ma || layers.boll) curve("ma20", py, violet);
    if (layers.boll) {
      curve("upper", py, "#79d8df", 1.5, true);
      curve("lower", py, "#79d8df", 1.5, true);
    }
    const color = minute ? mint : colors.at(-1);
    out += line(0, lastY, W, lastY, color, "4 4") + rect(W, lastY - 10, width - W, 20, color) +
      label((W + width) / 2, lastY + .5, fmt(last.close), "#08151c", "middle");

    $("vol-legend").style.top = (priceBottom + 6) + "px";
    out += line(0, volBottom, width, volBottom, grid) + label(right, volTop, vol(volumeMax), muted, "end");
    data.forEach((b, i) => {
      if (b.volume) out += rect(x(i) - size / 2, vy(b.volume), size, volBottom - vy(b.volume), colors[i]);
    });
    $("macd-legend").hidden = !layers.macd;
    if (layers.macd) {
      $("macd-legend").style.top = (volBottom + 6) + "px";
      out += line(0, my(0), W, my(0), "#3d4959") + label(right, my(0), "0.00", muted, "end");
      out += label(right, macdTop, fmt(amplitude), muted, "end") + label(right, bottom, fmt(-amplitude), muted, "end");
      data.forEach((b, i) => {
        if (b.macd) out += rect(x(i) - size / 2, Math.min(my(0), my(b.macd)), size, Math.abs(my(0) - my(b.macd)), b.macd > 0 ? up : down);
      });
      curve("dif", my, gold);
      curve("dea", my, blue);
    }
    svg.innerHTML = out + '<g id="cross"></g>';
    $("range").textContent = (minute ? last.time.slice(0, 10) : data[0].time.slice(0, 10) + " 至 " + last.time.slice(0, 10));
    const options = period === "day" ? [30, 60, 120, 350] : period === "m5" ? [48, 96, 144, 240] : [30, 60, 120, 242];
    [...$("ranges").children].forEach((btn, i) => {
      btn.dataset.count = options[i];
      btn.textContent = i === 3 ? "全部" : options[i] + (period === "day" ? " 日" : period === "m5" ? " 根" : " 分");
      btn.setAttribute("aria-pressed", count === (i === 3 ? rows.length : options[i]) && (i === 3 || count < rows.length));
    });
    $("in").disabled = count <= 12;
    $("out").disabled = count >= rows.length;
    tip.hidden = true;
    readouts(last);
    cursor = (index, y) => {
      selected = clamp(index, 0, count - 1);
      const b = data[selected], xx = x(selected), yy = y ?? py(b.close);
      $("cross").innerHTML = line(xx, 4, xx, bottom, muted, "4 3") + line(0, yy, W, yy, muted, "4 3") +
        `<circle cx="${xx}" cy="${py(b.close)}" r="3.5" stroke="#101823" fill="${mint}"/>`;
      readouts(b);
      const entries = minute ? [["价格", fmt(b.close)]] : [["开盘", fmt(b.open)], ["最高", fmt(b.high)], ["最低", fmt(b.low)], ["收盘", fmt(b.close)]];
      entries.push(["成交量", vol(b.volume) + " 手"]);
      tip.innerHTML = b.time + entries.map(([k,v]) => `<div><span>${k}</span>${v}</div>`).join("");
      tip.style.top = (narrow ? priceBottom + 4 : 8) + "px";
      tip.style.left = xx > W / 2 ? "4px" : "auto";
      tip.style.right = xx > W / 2 ? "auto" : "4px";
      tip.hidden = false;
    };
    selected = count - 1;
  }

  function range(n, position = end) {
    count = clamp(n, Math.min(12, rows.length), rows.length);
    end = clamp(position, count, rows.length);
    draw();
  }
  function reset() {
    range(period === "minute" ? rows.length : period === "m5" ? 96 : 60, rows.length);
  }
  function zoom(factor, fraction = 1) {
    const n = clamp(Math.round(count * factor), Math.min(12, rows.length), rows.length);
    range(n, end + Math.round((n - count) * (1 - fraction)));
  }
  function clearCursor() {
    if (tip.hidden) return;
    tip.hidden = true;
    $("cross").replaceChildren();
    readouts(rows[end - 1]);
  }
  const fraction = e => clamp((e.clientX - plot.getBoundingClientRect().left) / (plot.clientWidth - (plot.clientWidth < 550 ? 54 : 67)), 0, 1);
  plot.addEventListener("pointerdown", e => {
    if (!cursor) return;
    plot.setPointerCapture(e.pointerId);
    drag = {start: fraction(e), end};
    cursor(Math.floor(fraction(e) * count));
  });
  plot.addEventListener("pointermove", e => {
    if (!cursor) return;
    if (drag) {
      const offset = Math.round((drag.start - fraction(e)) * count);
      if (count < rows.length && (offset || end !== drag.end)) return range(count, drag.end + offset);
    }
    cursor(Math.floor(fraction(e) * count), e.clientY - plot.getBoundingClientRect().top);
  });
  plot.addEventListener("lostpointercapture", () => drag = null);
  plot.addEventListener("pointerleave", e => { if (e.pointerType !== "touch") clearCursor(); });
  plot.addEventListener("blur", clearCursor);
  plot.addEventListener("wheel", e => {
    if (!cursor || e.ctrlKey) return;
    e.preventDefault();
    zoom(e.deltaY > 0 ? 1.25 : .8, fraction(e));
  }, {passive: false});
  plot.addEventListener("keydown", e => {
    if (!cursor || !["ArrowLeft", "ArrowRight", "Escape"].includes(e.key)) return;
    e.preventDefault();
    if (e.key === "Escape") clearCursor();
    else cursor(selected + (e.key === "ArrowLeft" ? -1 : 1));
  });
  $("in").onclick = () => zoom(.8);
  $("out").onclick = () => zoom(1.25);
  $("reset").onclick = reset;
  $("ranges").onclick = e => { if (e.target.dataset.count) range(+e.target.dataset.count, rows.length); };
  document.querySelectorAll("[data-layer]").forEach(btn => {
    btn.onclick = () => {
      const key = btn.dataset.layer;
      layers[key] = !layers[key];
      btn.setAttribute("aria-pressed", layers[key]);
      draw();
    };
  });
  $("expand").onclick = () => {
    const large = document.querySelector(".chart-panel").classList.toggle("large");
    $("expand").setAttribute("aria-pressed", large);
    $("expand").title = large ? "还原图表" : "放大图表";
    $("expand").setAttribute("aria-label", $("expand").title);
  };
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && document.querySelector(".chart-panel.large")) $("expand").click();
  });
  new ResizeObserver(draw).observe(plot);
  return data => {
    rows = data.bars;
    period = data.period;
    prev = data.quote.prev;
    reset();
  };
}
