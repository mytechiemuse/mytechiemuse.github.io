/* GEARQO — shared tool engine. Every tool page has <div id="tool" data-t="slug">
   and loads this file; the matching builder renders a working tool into that div.
   Everything runs locally in the visitor's browser; nothing is uploaded. */
(function () {
  'use strict';

  /* ---------- pure math (also unit-tested) ---------- */
  var TV = {
    bmi: function (kg, cm) {
      if (!kg || !cm) return null;
      var m = cm / 100, v = kg / (m * m);
      var cat = v < 18.5 ? 'Underweight' : v < 25 ? 'Normal' : v < 30 ? 'Overweight' : 'Obese';
      return { value: Math.round(v * 10) / 10, category: cat };
    },
    loan: function (amount, ratePct, years) {
      if (!amount || !years) return null;
      var r = (ratePct || 0) / 1200, n = years * 12, pmt;
      if (r === 0) pmt = amount / n;
      else { var f = Math.pow(1 + r, n); pmt = amount * r * f / (f - 1); }
      return { monthly: Math.round(pmt * 100) / 100, total: Math.round(pmt * n * 100) / 100, interest: Math.round((pmt * n - amount) * 100) / 100 };
    },
    age: function (dob, now) {
      if (!(dob instanceof Date) || isNaN(dob) || dob > now) return null;
      var y = now.getFullYear() - dob.getFullYear();
      var m = now.getMonth() - dob.getMonth();
      var d = now.getDate() - dob.getDate();
      if (d < 0) { m--; d += new Date(now.getFullYear(), now.getMonth(), 0).getDate(); }
      if (m < 0) { y--; m += 12; }
      var totalDays = Math.floor((now - dob) / 86400000);
      return { years: y, months: m, days: d, totalDays: totalDays };
    },
    pctOf: function (x, y) { return x / 100 * y; },
    whatPct: function (x, y) { return y === 0 ? null : x / y * 100; },
    pctChange: function (a, b) { return a === 0 ? null : (b - a) / a * 100; },
    discount: function (price, pct) { var off = price * pct / 100; return { off: off, final: price - off }; }
  };

  /* ---------- pure helpers for the designer batch + file transfer (unit-tested) ---------- */
  TV.fmtBytes = function (n) {
    if (!n || n <= 0) return '0 B';
    var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return (n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2) + ' ' + u[i];
  };
  TV.mixHex = function (hex, target, f) {
    var a = hexToRgb(hex), b = hexToRgb(target);
    return rgbToHex(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f);
  };
  TV.tintsShades = function (hex, n) {
    var tints = [], shades = [], i, f;
    for (i = 1; i <= n; i++) { f = i / (n + 1); tints.push(TV.mixHex(hex, '#ffffff', f)); shades.push(TV.mixHex(hex, '#000000', f)); }
    return { base: hex, tints: tints, shades: shades };
  };
  TV.quantize = function (data, maxColors) {
    var px = [], i;
    for (i = 0; i + 3 < data.length; i += 4) {
      if (data[i + 3] < 125) continue;
      px.push([data[i], data[i + 1], data[i + 2]]);
    }
    if (!px.length) return [];
    var total = px.length;
    function rangeOf(box) {
      var mn = [255, 255, 255], mx = [0, 0, 0];
      box.forEach(function (p) { for (var c = 0; c < 3; c++) { if (p[c] < mn[c]) mn[c] = p[c]; if (p[c] > mx[c]) mx[c] = p[c]; } });
      return [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
    }
    function avgOf(box) {
      var s = [0, 0, 0];
      box.forEach(function (p) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; });
      var n = box.length || 1;
      return [Math.round(s[0] / n), Math.round(s[1] / n), Math.round(s[2] / n)];
    }
    var boxes = [px], guard = 0;
    while (boxes.length < maxColors && guard++ < 64) {
      var bi = -1, bScore = -1, bCh = 0;
      boxes.forEach(function (box, idx) {
        if (box.length < 2) return;
        var r = rangeOf(box), ch = 0, c;
        for (c = 1; c < 3; c++) if (r[c] > r[ch]) ch = c;
        var score = r[ch] * box.length;
        if (score > bScore) { bScore = score; bi = idx; bCh = ch; }
      });
      if (bi < 0) break;
      var box = boxes.splice(bi, 1)[0];
      box.sort(function (a, b) { return a[bCh] - b[bCh]; });
      var mid = box.length >> 1;
      boxes.push(box.slice(0, mid), box.slice(mid));
    }
    var raw = boxes.map(function (b) {
      var a = avgOf(b);
      return { r: a[0], g: a[1], b: a[2], count: b.length };
    });
    raw.sort(function (a, b) { return b.count - a.count; });
    /* merge near-identical colours (median-cut often splits one big colour into twins) */
    var out = [];
    raw.forEach(function (c) {
      var hit = null;
      for (var i = 0; i < out.length; i++) {
        var d = Math.abs(out[i].r - c.r) + Math.abs(out[i].g - c.g) + Math.abs(out[i].b - c.b);
        if (d < 42) { hit = out[i]; break; }
      }
      if (hit) {
        var n = hit.count + c.count;
        hit.r = Math.round((hit.r * hit.count + c.r * c.count) / n);
        hit.g = Math.round((hit.g * hit.count + c.g * c.count) / n);
        hit.b = Math.round((hit.b * hit.count + c.b * c.count) / n);
        hit.count = n;
      } else out.push(c);
    });
    out.forEach(function (c) { c.hex = rgbToHex(c.r, c.g, c.b); c.share = Math.round(c.count / total * 1000) / 10; });
    out.sort(function (a, b) { return b.count - a.count; });
    return out;
  };
  TV.svgOptimize = function (src, opts) {
    opts = opts || {};
    var s = String(src == null ? '' : src).trim();
    if (!/<svg[\s>]/i.test(s)) return { ok: false, err: 'No <svg> tag found — paste a complete SVG file.' };
    var before = s.length, out = s;
    if (opts.comments) out = out.replace(/<!--[\s\S]*?-->/g, '');
    if (opts.metadata) {
      out = out.replace(/<\?xml[\s\S]*?\?>/g, '');
      out = out.replace(/<!DOCTYPE[\s\S]*?>/gi, '');
      out = out.replace(/<metadata[\s\S]*?<\/metadata>/gi, '');
      out = out.replace(/\s+(inkscape|sodipodi):[a-zA-Z-]+="[^"]*"/g, '');
      out = out.replace(/\s+(inkscape|sodipodi):[a-zA-Z-]+='[^']*'/g, '');
      out = out.replace(/<sodipodi:namedview[\s\S]*?\/>/gi, '');
    }
    if (opts.dims) {
      out = out.replace(/<svg([^>]*?)>/i, function (m, attrs) {
        if (!/viewBox\s*=/i.test(attrs)) return m;
        var a = attrs.replace(/\s+(width|height)\s*=\s*"[^"]*"/gi, '').replace(/\s+(width|height)\s*=\s*'[^']*'/gi, '');
        return '<svg' + a + '>';
      });
    }
    if (opts.whitespace) out = out.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
    if (!/<svg[\s>]/i.test(out)) return { ok: false, err: 'Optimising broke the SVG — try switching an option off.' };
    return { ok: true, out: out, before: before, after: out.length };
  };
  TV.typeScale = function (base, ratio) {
    var names = { '-2': 'Tiny', '-1': 'Small', '0': 'Body text', '1': 'H6', '2': 'H5', '3': 'H4', '4': 'H3', '5': 'H2', '6': 'H1' };
    var out = [], st, px;
    for (st = -2; st <= 6; st++) {
      px = base * Math.pow(ratio, st);
      out.push({ step: st, name: names[String(st)], px: Math.round(px * 100) / 100, rem: Math.round(px / 16 * 10000) / 10000 });
    }
    return out;
  };
  TV.ico = function (pngs) {
    var head = 6, off = head + pngs.length * 16, total = off, i;
    for (i = 0; i < pngs.length; i++) total += pngs[i].data.length;
    var buf = new ArrayBuffer(total), v = new DataView(buf), u8 = new Uint8Array(buf);
    v.setUint16(0, 0, true); v.setUint16(2, 1, true); v.setUint16(4, pngs.length, true);
    pngs.forEach(function (p, idx) {
      var e = head + idx * 16, b = p.size >= 256 ? 0 : p.size;
      u8[e] = b; u8[e + 1] = b; u8[e + 2] = 0; u8[e + 3] = 0;
      v.setUint16(e + 4, 1, true); v.setUint16(e + 6, 32, true);
      v.setUint32(e + 8, p.data.length, true); v.setUint32(e + 12, off, true);
      u8.set(p.data, off); off += p.data.length;
    });
    return buf;
  };
  TV.pattern = function (kind, o) {
    var t = o.tile, fg = o.fg, bg = o.bg, sw = o.sw || 2;
    var dot = o.dot || Math.max(2, Math.round(t * 0.14)), inner = '';
    if (bg && bg !== 'none') inner += '<rect width="' + t + '" height="' + t + '" fill="' + bg + '"/>';
    if (kind === 'dots') inner += '<circle cx="' + (t / 2) + '" cy="' + (t / 2) + '" r="' + dot + '" fill="' + fg + '"/>';
    else if (kind === 'grid') inner += '<path d="M' + t + ' 0H0V' + t + '" fill="none" stroke="' + fg + '" stroke-width="' + sw + '"/>';
    else if (kind === 'diagonal') inner += '<path d="M0 ' + t + 'L' + t + ' 0" fill="none" stroke="' + fg + '" stroke-width="' + sw + '"/>';
    else if (kind === 'waves') inner += '<path d="M0 ' + (t / 2) + ' Q' + (t / 4) + ' 0 ' + (t / 2) + ' ' + (t / 2) + ' T' + t + ' ' + (t / 2) + '" fill="none" stroke="' + fg + '" stroke-width="' + sw + '"/>';
    else if (kind === 'checker') { var hf = t / 2; inner += '<rect width="' + hf + '" height="' + hf + '" fill="' + fg + '"/><rect x="' + hf + '" y="' + hf + '" width="' + hf + '" height="' + hf + '" fill="' + fg + '"/>'; }
    else if (kind === 'plus') {
      var L = Math.round(t * 0.56), w = Math.max(2, sw * 2);
      inner += '<rect x="' + ((t - w) / 2) + '" y="' + ((t - L) / 2) + '" width="' + w + '" height="' + L + '" fill="' + fg + '"/><rect x="' + ((t - L) / 2) + '" y="' + ((t - w) / 2) + '" width="' + L + '" height="' + w + '" fill="' + fg + '"/>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + t + '" height="' + t + '" viewBox="0 0 ' + t + ' ' + t + '">' + inner + '</svg>';
  };
  TV.blobRadius = function (v) {
    return v[0] + '% ' + v[1] + '% ' + v[2] + '% ' + v[3] + '% / ' + v[4] + '% ' + v[5] + '% ' + v[6] + '% ' + v[7] + '%';
  };
  /* ---------- business / accounts math (unit-tested) ---------- */
  TV.bizLoan = function (amount, ratePct, months, feePct) {
    if (!(amount > 0) || !(months > 0)) return null;
    var r = (ratePct || 0) / 1200, n = Math.round(months), pmt;
    if (r === 0) pmt = amount / n;
    else { var f = Math.pow(1 + r, n); pmt = amount * r * f / (f - 1); }
    var fee = amount * (feePct || 0) / 100;
    var bal = amount, years = [], yPrin = 0, yInt = 0, totPay = 0, totInt = 0;
    for (var m = 1; m <= n; m++) {
      var interest = bal * r, prin = pmt - interest;
      if (m === n || prin > bal) prin = bal;
      var pay = prin + interest;
      bal -= prin; yPrin += prin; yInt += interest; totPay += pay; totInt += interest;
      if (m % 12 === 0 || m === n) {
        years.push({ year: years.length + 1, principal: Math.round(yPrin * 100) / 100, interest: Math.round(yInt * 100) / 100, balance: Math.round(Math.max(bal, 0) * 100) / 100 });
        yPrin = 0; yInt = 0;
      }
    }
    return { emi: Math.round(pmt * 100) / 100, total: Math.round(totPay * 100) / 100, interest: Math.round(totInt * 100) / 100, fee: Math.round(fee * 100) / 100, grandTotal: Math.round((totPay + fee) * 100) / 100, years: years };
  };
  TV.gratuity = function (basicMonthly, years) {
    if (!(basicMonthly > 0) || !(years > 0)) return null;
    if (years < 1) return { days: 0, amount: 0, eligible: false, capped: false };
    var daily = basicMonthly / 30;
    var full = Math.floor(years), frac = years - full;
    var days = Math.min(full, 5) * 21 + Math.max(0, full - 5) * 30;
    days += frac * (full < 5 ? 21 : 30);
    var amount = days * daily, cap = basicMonthly * 24, capped = false;
    if (amount > cap) { amount = cap; capped = true; }
    return { days: Math.round(days * 100) / 100, amount: Math.round(amount * 100) / 100, eligible: true, capped: capped };
  };
  /* ---------- HR & workers math (unit-tested) ---------- */
  TV.dateOnly = function (iso) {
    var p = String(iso || '').split('-');
    if (p.length !== 3) return null;
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return isNaN(d) ? null : d;
  };
  TV.isoOf = function (d) {
    function p(n) { return ('0' + n).slice(-2); }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  };
  TV.dayCounts = function (fromIso, toIso, weekend) {
    var a = TV.dateOnly(fromIso), b = TV.dateOnly(toIso);
    if (!a || !b || b < a) return null;
    var wk = {}, total = 0, work = 0;
    (weekend || []).forEach(function (d) { wk[d] = true; });
    var d = new Date(a.getTime());
    while (d <= b) {
      total++;
      if (!wk[d.getDay()]) work++;
      d.setDate(d.getDate() + 1);
    }
    return { total: total, working: work, weekendDays: total - work };
  };
  TV.addDays = function (iso, n) {
    var d = TV.dateOnly(iso);
    if (!d) return null;
    d.setDate(d.getDate() + (parseInt(n, 10) || 0));
    return TV.isoOf(d);
  };
  TV.shiftMinutes = function (start, end, breakMins) {
    function mins(t) {
      var p = String(t || '').split(':');
      if (p.length < 2) return null;
      var v = (+p[0]) * 60 + (+p[1]);
      return isNaN(v) ? null : v;
    }
    var s = mins(start), e = mins(end);
    if (s === null || e === null) return null;
    var gross = e - s;
    if (gross <= 0) gross += 1440;
    var net = gross - (parseFloat(breakMins) || 0);
    if (net < 0) net = 0;
    return { gross: gross, net: net, hours: Math.round(net / 60 * 100) / 100 };
  };
  TV.overtime = function (rows) {
    var th = 0, tp = 0, ok = false;
    (rows || []).forEach(function (r) {
      var hrs = parseFloat(r.hours) || 0, rate = parseFloat(r.rate) || 0, mult = parseFloat(r.mult) || 0;
      if (hrs > 0 && rate > 0 && mult > 0) ok = true;
      th += hrs; tp += hrs * rate * mult;
    });
    return ok ? { hours: Math.round(th * 100) / 100, pay: Math.round(tp * 100) / 100 } : null;
  };
  TV.salaryBreakdown = function (monthly, basicPct) {
    if (!(monthly > 0) || !(basicPct > 0 && basicPct <= 100)) return null;
    var basic = monthly * basicPct / 100, allow = monthly - basic;
    function r2(x) { return Math.round(x * 100) / 100; }
    return {
      basic: r2(basic), allowances: r2(allow),
      annualTotal: r2(monthly * 12), annualBasic: r2(basic * 12),
      dailyBasic: r2(basic / 30), hourlyBasic: r2(basic / 30 / 8),
      dailyTotal: r2(monthly / 30), hourlyTotal: r2(monthly / 30 / 8)
    };
  };
  TV.attSummary = function (marks) {
    var c = { P: 0, A: 0, L: 0, H: 0, W: 0, total: 0 };
    (marks || []).forEach(function (m) { if (Object.prototype.hasOwnProperty.call(c, m)) { c[m]++; c.total++; } });
    c.marked = c.P + c.A + c.L + c.H;
    c.pct = c.marked > 0 ? Math.round(c.P / c.marked * 1000) / 10 : 0;
    return c;
  };
  TV.lateInterest = function (principal, ratePctPerYear, days) {
    if (!(principal > 0) || !(days > 0)) return null;
    var interest = principal * (ratePctPerYear || 0) / 100 * days / 365;
    return { interest: Math.round(interest * 100) / 100, total: Math.round((principal + interest) * 100) / 100, days: days };
  };
  TV.priceCalc = function (price, discountPct, taxPct, includesTax) {
    if (!(price > 0)) return null;
    var d = (discountPct || 0) / 100, t = (taxPct || 0) / 100, net;
    net = includesTax ? price / (1 + t) : price;
    var afterDisc = net * (1 - d);
    var taxAmt = afterDisc * t;
    return {
      startNet: Math.round(net * 100) / 100,
      discountAmt: Math.round((net - afterDisc) * 100) / 100,
      afterDiscount: Math.round(afterDisc * 100) / 100,
      taxAmt: Math.round(taxAmt * 100) / 100,
      final: Math.round((afterDisc + taxAmt) * 100) / 100
    };
  };
  TV.roi = function (invested, returned, years) {
    if (!(invested > 0) || !(returned >= 0)) return null;
    var gain = returned - invested, pct = gain / invested * 100, ann = null;
    if (years > 0 && returned > 0) ann = (Math.pow(returned / invested, 1 / years) - 1) * 100;
    return { gain: Math.round(gain * 100) / 100, pct: Math.round(pct * 100) / 100, annualised: ann === null ? null : Math.round(ann * 100) / 100 };
  };
  TV.dayRate = function (targetMonthly, billableDays, bufferPct) {
    if (!(targetMonthly > 0) || !(billableDays > 0)) return null;
    var need = targetMonthly * (1 + (bufferPct || 0) / 100);
    var day = need / billableDays;
    return { need: Math.round(need * 100) / 100, day: Math.round(day * 100) / 100, hour: Math.round(day / 8 * 100) / 100, week: Math.round(day * 5 * 100) / 100 };
  };
  TV.numWords = function (n) {
    var ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    var tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    function two(x) { return x < 20 ? ones[x] : tens[Math.floor(x / 10)] + (x % 10 ? '-' + ones[x % 10] : ''); }
    function three(x) { var hh = Math.floor(x / 100), r = x % 100; return (hh ? ones[hh] + ' Hundred' + (r ? ' ' : '') : '') + (r ? two(r) : ''); }
    n = Math.floor(Math.abs(n));
    if (n === 0) return 'Zero';
    var parts = [], scales = [[1000000000, 'Billion'], [1000000, 'Million'], [1000, 'Thousand']];
    for (var i = 0; i < scales.length; i++) {
      var q = Math.floor(n / scales[i][0]);
      if (q) { parts.push(three(q) + ' ' + scales[i][1]); n = n % scales[i][0]; }
    }
    if (n) parts.push(three(n));
    return parts.join(' ');
  };
  TV.expTotals = function (entries) {
    var total = 0, byCat = {};
    (entries || []).forEach(function (e) { var a = parseFloat(e.a) || 0; total += a; byCat[e.c] = (byCat[e.c] || 0) + a; });
    return { total: Math.round(total * 100) / 100, byCat: byCat };
  };
  TV.expCsv = function (entries) {
    function esc(v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    var rows = ['Date,Description,Category,Amount'];
    (entries || []).forEach(function (e) { rows.push([esc(e.d), esc(e.t), esc(e.c), (parseFloat(e.a) || 0).toFixed(2)].join(',')); });
    return rows.join('\n');
  };
  TV.rgbToCmyk = function (r, g, b) {
    var R = r / 255, G = g / 255, B = b / 255;
    var k = 1 - Math.max(R, G, B);
    if (k >= 0.9999) return [0, 0, 0, 100];
    var c = (1 - R - k) / (1 - k), m = (1 - G - k) / (1 - k), y = (1 - B - k) / (1 - k);
    return [Math.round(c * 100), Math.round(m * 100), Math.round(y * 100), Math.round(k * 100)];
  };
  TV.cmykToRgb = function (c, m, y, k) {
    var C = c / 100, M = m / 100, Y = y / 100, K = k / 100;
    return [Math.round(255 * (1 - C) * (1 - K)), Math.round(255 * (1 - M) * (1 - K)), Math.round(255 * (1 - Y) * (1 - K))];
  };
  TV.hexToHsl = function (hex) {
    var rgb = hexToRgb(hex), r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, hh = 0, s = 0, d = mx - mn;
    if (d) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) hh = (g - b) / d + (g < b ? 6 : 0);
      else if (mx === g) hh = (b - r) / d + 2;
      else hh = (r - g) / d + 4;
      hh *= 60;
    }
    return [Math.round(hh), Math.round(s * 100), Math.round(l * 100)];
  };
  TV.harmonies = function (hex) {
    var hsl = TV.hexToHsl(hex), H = hsl[0], S = hsl[1], L = hsl[2];
    function c(hue, s, l) { return hslToHex(((hue % 360) + 360) % 360, s == null ? S : s, l == null ? L : l); }
    return {
      'Complementary': [hex.toLowerCase(), c(H + 180)],
      'Analogous': [c(H - 30), hex.toLowerCase(), c(H + 30)],
      'Triadic': [hex.toLowerCase(), c(H + 120), c(H + 240)],
      'Split-complementary': [hex.toLowerCase(), c(H + 150), c(H + 210)],
      'Monochrome': [c(H, S, Math.max(8, L - 30)), c(H, S, Math.max(8, L - 15)), hex.toLowerCase(), c(H, S, Math.min(92, L + 15)), c(H, S, Math.min(92, L + 30))]
    };
  };
  TV.PAPER = { 'A0': [841, 1189], 'A1': [594, 841], 'A2': [420, 594], 'A3': [297, 420], 'A4': [210, 297], 'A5': [148, 210], 'A6': [105, 148], 'Letter': [215.9, 279.4], 'Legal': [215.9, 355.6], 'Tabloid': [279.4, 431.8] };
  /* ---------- civil engineering math (pure, unit-tested) ---------- */
  TV.civil = {
    FT3: 35.3147, M2: 0.092903, LITRE_FT3: 28.3168,
    plaster: function (areaFt2, thickMm, c, s) {
      var areaM2 = areaFt2 * TV.civil.M2, wet = areaM2 * thickMm / 1000, dry = wet * 1.30, sum = c + s;
      var cemM3 = dry * c / sum;
      return { areaM2: areaM2, wetM3: wet, dryM3: dry, cementKg: cemM3 * 1440, bags: cemM3 * 1440 / 50, sandM3: dry * s / sum, sandFt3: dry * s / sum * TV.civil.FT3 };
    },
    paint: function (areaFt2, doors, windows, coats, paintCov, primerCov, usePrimer) {
      var net = Math.max(0, areaFt2 - doors * 21 - windows * 12);
      return { net: net, paintL: net * coats / paintCov, primerL: usePrimer ? net / primerCov : 0 };
    },
    mortar: function (wetM3, c, s) {
      var dry = wetM3 * 1.30, sum = c + s, cemM3 = dry * c / sum;
      return { dryM3: dry, cementKg: cemM3 * 1440, bags: cemM3 * 1440 / 50, sandM3: dry * s / sum, sandFt3: dry * s / sum * TV.civil.FT3 };
    },
    slab: function (lFt, wFt, tIn, c, s, a, steelPct) {
      var wetM3 = lFt * wFt * (tIn / 12) / TV.civil.FT3, dry = wetM3 * 1.54, sum = c + s + a;
      return { wetM3: wetM3, dryM3: dry, cementKg: dry * c / sum * 1440, bags: dry * c / sum * 1440 / 50, sandM3: dry * s / sum, aggM3: dry * a / sum, steelKg: wetM3 * steelPct / 100 * 7850 };
    },
    footingRectFt3: function (l, w, d) { return l * w * d; },
    footingTrapFt3: function (lb, wb, tb, lt, wt, hs) {
      var a1 = lb * wb, a2 = lt * wt;
      return lb * wb * tb + hs / 3 * (a1 + a2 + Math.sqrt(a1 * a2));
    },
    columnFt3: function (bIn, dIn, hFt) { return bIn / 12 * (dIn / 12) * hFt; },
    excavation: function (l, w, d, swell) {
      var bankFt3 = l * w * d, bankM3 = bankFt3 / TV.civil.FT3;
      return { bankFt3: bankFt3, bankM3: bankM3, looseM3: bankM3 * swell };
    },
    formwork: function (kind, x, y, z) {
      if (kind === 'slab') return x * y + 2 * (x + y) * (z / 12);
      if (kind === 'beam') return x * (2 * z + y) / 12;
      if (kind === 'column') return 2 * (x + y) / 12 * z;
      return 2 * (x + y) * z;
    },
    tankLitres: function (kind, a, b, c, unit) {
      var v = kind === 'cyl' ? Math.PI * Math.pow(a / 2, 2) * b : a * b * c;
      return v * (unit === 'm' ? 1000 : TV.civil.LITRE_FT3);
    },
    staircase: function (totalIn, targetRiser, tread) {
      var risers = Math.max(2, Math.round(totalIn / targetRiser)), ar = totalIn / risers, treads = risers - 1, run = treads * tread;
      return { risers: risers, actualRiser: ar, treads: treads, runIn: run, angleDeg: Math.atan(ar / tread) * 180 / Math.PI, twoRT: 2 * ar + tread, stringerIn: Math.sqrt(run * run + Math.pow(totalIn - ar, 2)) };
    },
    blocks: function (wallFt2, bl, bh, bt, joint, c, s, wastePct) {
      var wallM2 = wallFt2 * TV.civil.M2, face = (bl + joint) * (bh + joint), raw = wallM2 / face;
      var wallVol = wallM2 * bt, wet = Math.max(0, wallVol - raw * bl * bh * bt), dry = wet * 1.30, sum = c + s, cemM3 = dry * c / sum;
      return { raw: raw, blocks: Math.ceil(raw * (1 + wastePct / 100)), wetMortarM3: wet, dryMortarM3: dry, cementKg: cemM3 * 1440, bags: cemM3 * 1440 / 50, sandM3: dry * s / sum, sandFt3: dry * s / sum * TV.civil.FT3, adhesiveKg: wet * 1600 };
    },
    rebar: function (lFt, wFt, spMain, spDist, dMain, dDist, cover) {
      function run(spanFt, alongFt, sp, d) {
        var n = Math.floor((spanFt * 12 - 2 * cover) / sp) + 1, lenM = n * (alongFt - 2 * cover / 12) * 0.3048;
        return { n: n, lenM: lenM, kg: lenM * d * d / 162 };
      }
      var m = run(wFt, lFt, spMain, dMain), ds = run(lFt, wFt, spDist, dDist);
      return { nMain: m.n, lenMainM: m.lenM, kgMain: m.kg, nDist: ds.n, lenDistM: ds.lenM, kgDist: ds.kg, totalKg: m.kg + ds.kg };
    },
    roofing: function (lenFt, slopeFt, coverFt, sheetLenFt, overlapFt) {
      var across = Math.ceil(lenFt / coverFt), rows = Math.ceil(slopeFt / (sheetLenFt - overlapFt));
      return { across: across, rows: rows, total: across * rows, areaFt2: lenFt * slopeFt };
    }
  };


  /* ---------- MEP math (HVAC duct, water pipe, electrical, AC, conduit) (pure, unit-tested) ---------- */
  TV.mech = {
    RHO: 1.204,   /* standard air density, kg/m3 */
    NU: 1.516e-5, /* air kinematic viscosity, m2/s */
    EPS: 9.14e-5, /* galvanised steel roughness, m (0.0003 ft) */
    colebrook: function (re, rr) {
      if (!(re > 0)) return 0.02;
      var f = Math.pow(-1.8 * Math.log10(Math.pow(rr / 3.7, 1.11) + 6.9 / re), -2); /* Haaland seed */
      for (var i = 0; i < 12; i++) {
        var g = -2 * Math.log10(rr / 3.7 + 2.51 / (re * Math.sqrt(f)));
        var nf = 1 / (g * g);
        if (Math.abs(nf - f) < 1e-10) { f = nf; break; }
        f = nf;
      }
      return f;
    },
    ductVel: function (q, d) { return q / (Math.PI * d * d / 4); },
    ductPaPerM: function (q, d) {
      var v = TV.mech.ductVel(q, d), re = v * d / TV.mech.NU;
      var f = TV.mech.colebrook(re, TV.mech.EPS / d);
      return f / d * TV.mech.RHO * v * v / 2;
    },
    ductDiaVel: function (q, v) { return Math.sqrt(4 * q / (Math.PI * v)); },
    ductDiaFric: function (q, target) {
      var lo = 0.02, hi = 3.0;
      if (TV.mech.ductPaPerM(q, hi) > target) return hi;
      if (TV.mech.ductPaPerM(q, lo) < target) return lo;
      for (var i = 0; i < 60; i++) {
        var mid = (lo + hi) / 2;
        if (TV.mech.ductPaPerM(q, mid) > target) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    },
    huebscher: function (a, b) { return 1.30 * Math.pow(a * b, 0.625) / Math.pow(a + b, 0.25); },
    rectOther: function (de, a) {
      var lo = a * 0.05, hi = a * 60;
      for (var i = 0; i < 60; i++) {
        var mid = (lo + hi) / 2;
        if (TV.mech.huebscher(a, mid) < de) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    },
    /* NPS label, DN, Schedule 40 inside diameter (inches) — published standard table */
    SCH40: [['1/2', 15, 0.622], ['3/4', 20, 0.824], ['1', 25, 1.049], ['1 1/4', 32, 1.380], ['1 1/2', 40, 1.610], ['2', 50, 2.067], ['2 1/2', 65, 2.469], ['3', 80, 3.068], ['3 1/2', 90, 3.548], ['4', 100, 4.026], ['5', 125, 5.047], ['6', 150, 6.065], ['8', 200, 7.981]],
    pipeVel: function (q, d) { return q / (Math.PI * d * d / 4); },
    pipeDiaVel: function (q, v) { return Math.sqrt(4 * q / (Math.PI * v)); },
    hazen: function (q, d, C) { return 10.67 * Math.pow(q, 1.852) / (Math.pow(C, 1.852) * Math.pow(d, 4.87)); } /* head loss, m of head per m of pipe */,
    /* --- electrical: cable sizing + voltage drop (resistivity at 20 C, ohm*mm2/m) --- */
    RHO_CU: 0.0175, RHO_AL: 0.0282,
    CABLE_SIZES: [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300],
    cableDropV: function (amps, lenM, mm2, rho, threePhase) {
      return (threePhase ? Math.sqrt(3) : 2) * amps * lenM * rho / mm2;
    },
    cableAreaNeeded: function (amps, lenM, rho, threePhase, volts, maxPct) {
      return (threePhase ? Math.sqrt(3) : 2) * amps * lenM * rho / (volts * maxPct / 100);
    },
    cableSizeFor: function (amps, lenM, rho, threePhase, volts, maxPct) {
      for (var i = 0; i < TV.mech.CABLE_SIZES.length; i++) {
        if (TV.mech.cableDropV(amps, lenM, TV.mech.CABLE_SIZES[i], rho, threePhase) <= volts * maxPct / 100) return TV.mech.CABLE_SIZES[i];
      }
      return null;
    },
    /* --- three-phase power: give kW or amps, get the full set --- */
    threePhase: function (kw, amps, volts, pf) {
      var kva, a, k;
      if (kw != null) { k = kw; kva = kw / pf; a = kw * 1000 / (Math.sqrt(3) * volts * pf); }
      else { a = amps; k = Math.sqrt(3) * volts * amps * pf / 1000; kva = k / pf; }
      return { kw: k, kva: kva, hp: k * 1.34102, amps: a };
    },
    /* --- room AC sizing: transparent factor method (see page for the basis) --- */
    acBtu: function (areaFt2, ceilFt, climate, sun, people, kitchen, topFloor) {
      var base = climate === 'moderate' ? 20 : climate === 'veryhot' ? 35 : 28;
      var btu = areaFt2 * base * (ceilFt / 10) * (sun === 'shaded' ? 0.95 : sun === 'sunny' ? 1.15 : 1);
      if (topFloor) btu *= 1.10;
      btu += Math.max(0, (people || 0) - 2) * 600;
      if (kitchen) btu += 4000;
      return btu;
    },
    AC_SIZES: [9000, 12000, 18000, 24000, 30000, 36000, 48000, 60000],
    /* --- conduit fill (NEC Chapter 9 style): EMT trade size, inside diameter in inches --- */
    EMT: [['1/2', 0.622], ['3/4', 0.824], ['1', 1.049], ['1 1/4', 1.380], ['1 1/2', 1.610], ['2', 2.067], ['2 1/2', 2.731], ['3', 3.356], ['3 1/2', 3.834], ['4', 4.334]],
    fillRatio: function (nCables) { return nCables <= 1 ? 0.53 : nCables === 2 ? 0.31 : 0.40; },
    conduitFor: function (totalCableAreaMm2, nCables) {
      var ratio = TV.mech.fillRatio(nCables);
      var reqIdMm = 2 * Math.sqrt((totalCableAreaMm2 / ratio) / Math.PI);
      for (var i = 0; i < TV.mech.EMT.length; i++) {
        var idMm = TV.mech.EMT[i][1] * 25.4;
        if (idMm >= reqIdMm) return { label: TV.mech.EMT[i][0], idMm: idMm, reqIdMm: reqIdMm, ratio: ratio, idx: i };
      }
      var last = TV.mech.EMT[TV.mech.EMT.length - 1];
      return { label: null, idMm: last[1] * 25.4, reqIdMm: reqIdMm, ratio: ratio, idx: TV.mech.EMT.length - 1 };
    }

  };

  if (typeof window !== 'undefined') window.TV = TV;
  if (typeof module !== 'undefined' && module.exports) module.exports = TV;

  if (typeof document === 'undefined') return;

  /* ---------- DOM helpers ---------- */
  /* ---------- everyday life + homemakers math (unit-tested) ---------- */
  TV.r2 = function (n) { return Math.round(n * 100) / 100; };
  TV.billSplit = function (total, tipPct, people) {
    if (!(total >= 0) || !(people >= 1)) return null;
    var tip = total * (tipPct || 0) / 100, grand = total + tip;
    return { tip: TV.r2(tip), grand: TV.r2(grand), per: TV.r2(grand / people) };
  };
  TV.fuelTrip = function (distance, efficiency, price) {
    if (!(distance > 0) || !(efficiency > 0) || !(price >= 0)) return null;
    var fuel = distance / efficiency, cost = fuel * price;
    return { fuel: TV.r2(fuel), cost: TV.r2(cost), perDist: TV.r2(cost / distance) };
  };
  TV.LAND = { sqft: 1, sqm: 10.7639, sqyd: 9, cent: 435.6, gunta: 1089, acre: 43560, hectare: 107639.104 };
  TV.landConvert = function (value, from) {
    if (!(value >= 0) || !TV.LAND[from]) return null;
    var sqft = value * TV.LAND[from], out = {};
    Object.keys(TV.LAND).forEach(function (k) { out[k] = Math.round(sqft / TV.LAND[k] * 10000) / 10000; });
    return out;
  };
  TV.rentGuide = function (income) {
    if (!(income > 0)) return null;
    return { p25: TV.r2(income * 0.25), p30: TV.r2(income * 0.30), p40: TV.r2(income * 0.40) };
  };
  TV.applianceCost = function (watts, hoursPerDay, days, rate) {
    if (!(watts > 0) || !(hoursPerDay > 0) || !(days > 0) || !(rate >= 0)) return null;
    var units = watts * hoursPerDay * days / 1000;
    return { units: TV.r2(units), cost: TV.r2(units * rate), perDay: TV.r2(units * rate / days) };
  };
  TV.marks = function (obtained, total) {
    if (!(total > 0) || !(obtained >= 0)) return null;
    var pct = obtained / total * 100, grade;
    if (pct >= 90) grade = 'A+'; else if (pct >= 80) grade = 'A'; else if (pct >= 70) grade = 'B+';
    else if (pct >= 60) grade = 'B'; else if (pct >= 50) grade = 'C'; else if (pct >= 40) grade = 'D';
    else grade = 'Below 40';
    return { pct: TV.r2(pct), grade: grade };
  };
  TV.attendance = function (attended, total, targetPct) {
    if (!(total > 0) || !(attended >= 0) || attended > total || !(targetPct > 0) || targetPct >= 100) return null;
    var p = targetPct / 100, pct = attended / total * 100, need = 0, canMiss = 0;
    if (attended / total < p) need = Math.ceil((p * total - attended) / (1 - p) - 1e-9);
    else canMiss = Math.floor((attended - p * total) / p + 1e-9);
    return { pct: TV.r2(pct), need: Math.max(0, need), canMiss: Math.max(0, canMiss) };
  };
  TV.COOK_G = {
    'All-purpose flour (maida)': 125, 'Whole wheat flour (atta)': 120, 'Rice flour': 160,
    'Gram flour (besan)': 120, 'Semolina (rava / sooji)': 167, 'Granulated sugar': 200,
    'Powdered sugar': 120, 'Brown sugar (packed)': 220, 'Raw rice (uncooked)': 185,
    'Lentils / dal (uncooked)': 200, 'Rolled oats': 90, 'Cocoa powder': 100,
    'Cornflour (cornstarch)': 128, 'Table salt': 273, 'Butter': 227, 'Oil': 218,
    'Milk': 245, 'Curd / yogurt': 245, 'Honey': 340, 'Water': 236
  };
  TV.COOK_ML = { cup: 236.588, tbsp: 14.7868, tsp: 4.92892, ml: 1, l: 1000 };
  TV.cookConvert = function (ing, amount, from, to) {
    var perCup = TV.COOK_G[ing];
    if (!perCup || !(amount >= 0)) return null;
    var grams;
    if (from === 'g') grams = amount;
    else if (from === 'kg') grams = amount * 1000;
    else if (TV.COOK_ML[from]) grams = amount * TV.COOK_ML[from] * perCup / 236.588;
    else return null;
    if (to === 'g') return TV.r2(grams);
    if (to === 'kg') return TV.r2(grams / 1000);
    if (TV.COOK_ML[to]) return TV.r2(grams / perCup * 236.588 / TV.COOK_ML[to]);
    return null;
  };
  TV.budgetPlan = function (income, amounts) {
    if (!(income >= 0) || !amounts) return null;
    var spent = 0;
    amounts.forEach(function (a) { spent += parseFloat(a) || 0; });
    var balance = income - spent;
    return { spent: TV.r2(spent), balance: TV.r2(balance), savedPct: income > 0 ? TV.r2(balance / income * 100) : 0 };
  };
  TV.elecBill = function (units, slabs, fixed) {
    if (!(units >= 0) || !slabs || !slabs.length) return null;
    var left = units, prev = 0, cost = 0, parts = [];
    for (var i = 0; i < slabs.length && left > 0; i++) {
      var cap = slabs[i].upTo > 0 ? Math.min(left, slabs[i].upTo - prev) : left;
      if (cap < 0) cap = 0;
      var c = cap * (parseFloat(slabs[i].rate) || 0);
      parts.push({ units: TV.r2(cap), rate: parseFloat(slabs[i].rate) || 0, cost: TV.r2(c) });
      cost += c; left -= cap; if (slabs[i].upTo > 0) prev = slabs[i].upTo;
    }
    return { parts: parts, energy: TV.r2(cost), fixed: TV.r2(fixed || 0), total: TV.r2(cost + (fixed || 0)) };
  };
  TV.chit = function (value, months, commissionPct, avgDividend, discountPct) {
    if (!(value > 0) || !(months >= 1)) return null;
    var monthly = value / months;
    return {
      monthly: TV.r2(monthly), totalPaid: TV.r2(monthly * months),
      commission: TV.r2(value * (commissionPct || 0) / 100),
      estDividends: TV.r2((avgDividend || 0) * months),
      prizeEst: TV.r2(value * (1 - (discountPct || 0) / 100))
    };
  };
  TV.lpg = function (price, lastDays, daysRunning) {
    if (!(price > 0) || !(lastDays > 0)) return null;
    var perDay = price / lastDays;
    return { perDay: TV.r2(perDay), spent: TV.r2(perDay * (daysRunning || 0)) };
  };
  TV.daysLeft = function (dateStr, todayStr) {
    var a = new Date(dateStr + 'T00:00:00'), b = new Date(todayStr + 'T00:00:00');
    if (isNaN(a) || isNaN(b)) return null;
    return Math.round((a - b) / 86400000);
  };
  TV.hmMonthTotal = function (entries, ym) {
    var total = 0, byCat = {}, n = 0;
    (entries || []).forEach(function (e) {
      if (!e.d || e.d.slice(0, 7) !== ym) return;
      var a = parseFloat(e.a) || 0; total += a; n++;
      byCat[e.c || 'Other'] = (byCat[e.c || 'Other'] || 0) + a;
    });
    Object.keys(byCat).forEach(function (k) { byCat[k] = TV.r2(byCat[k]); });
    return { total: TV.r2(total), byCat: byCat, n: n };
  };
  TV.moiTotals = function (entries) {
    var given = 0, received = 0;
    (entries || []).forEach(function (e) {
      var a = parseFloat(e.a) || 0;
      if (e.t === 'g') given += a; else received += a;
    });
    return { given: TV.r2(given), received: TV.r2(received), net: TV.r2(received - given) };
  };
  TV.grocTotal = function (items) {
    var total = 0, open = 0;
    (items || []).forEach(function (e) {
      var v = parseFloat(e.p) || 0;
      total += v; if (!e.done) open += v;
    });
    return { total: TV.r2(total), open: TV.r2(open) };
  };

  function h(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) { if (k === 'class') e.className = attrs[k]; else e.setAttribute(k, attrs[k]); }
    if (text != null) e.textContent = text;
    return e;
  }
  function field(labelText, input) {
    var l = h('label', null, labelText); l.appendChild(input); return l;
  }
  function num(attrs) { var i = h('input', attrs || {}); i.type = 'number'; return i; }
  function txt(attrs) { var i = h('input', attrs || {}); i.type = 'text'; return i; }
  function area(rows) { var t = h('textarea', { rows: rows || 6 }); return t; }
  function btn(label, fn) { var b = h('button', { 'class': 'btn', type: 'button' }, label); b.addEventListener('click', fn); return b; }
  function res(box) { var r = h('div', { 'class': 'res' }); box.appendChild(r); return r; }
  /* Date entry as three plain fields (DD / MM / YYYY) — mobile fix, 2026-12-24.
     The native date control renders its segments in the phone's own locale order
     (often MM/DD/YYYY) and silently scrambles day-first typing into a wrong date,
     so every tool whose answer depends on a typed date uses this instead.
     The returned element quacks like a date input: .value reads/writes a
     'YYYY-MM-DD' string ('' until a complete, real calendar date is entered)
     and it accepts 'input' / 'change' listeners. */
  function dateEntry() {
    var wrap = h('div', { 'class': 'dentry' });
    var dd = h('input', { 'class': 'de-d', inputmode: 'numeric', placeholder: 'DD', 'aria-label': 'Day' }); dd.type = 'text';
    var mm = h('input', { 'class': 'de-m', inputmode: 'numeric', placeholder: 'MM', 'aria-label': 'Month' }); mm.type = 'text';
    var yy = h('input', { 'class': 'de-y', inputmode: 'numeric', placeholder: 'YYYY', 'aria-label': 'Year' }); yy.type = 'text';
    wrap.appendChild(dd); wrap.appendChild(h('span', { 'class': 'de-sep' }, '/'));
    wrap.appendChild(mm); wrap.appendChild(h('span', { 'class': 'de-sep' }, '/'));
    wrap.appendChild(yy);
    var listeners = { input: [], change: [] };
    function fire(t) { (listeners[t] || []).forEach(function (fn) { try { fn({ type: t, target: wrap }); } catch (e) {} }); }
    function wire(el, max, next) {
      el.addEventListener('input', function () {
        el.value = el.value.replace(/\D/g, '').slice(0, max);
        if (next && el.value.length === max) { try { next.focus(); next.select(); } catch (e) {} }
        fire('input'); fire('change');
      });
      el.addEventListener('focus', function () { try { el.select(); } catch (e) {} });
      el.addEventListener('keydown', function (e) {
        if ((e.key === '/' || e.key === '-') && next) { e.preventDefault(); try { next.focus(); next.select(); } catch (err) {} }
      });
    }
    wire(dd, 2, mm); wire(mm, 2, yy); wire(yy, 4, null);
    wrap.addEventListener = function (t, fn) { if (listeners[t]) listeners[t].push(fn); };
    Object.defineProperty(wrap, 'value', {
      get: function () {
        var d = parseInt(dd.value, 10), m = parseInt(mm.value, 10), y = parseInt(yy.value, 10);
        if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1000 && y <= 9999)) return '';
        var dt = new Date(y, m - 1, d);
        if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return '';
        function p(n, l) { return ('0000' + n).slice(-l); }
        return p(y, 4) + '-' + p(m, 2) + '-' + p(d, 2);
      },
      set: function (v) {
        var mt = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || '');
        if (mt) { yy.value = mt[1]; mm.value = mt[2]; dd.value = mt[3]; }
        else { dd.value = ''; mm.value = ''; yy.value = ''; }
      }
    });
    return wrap;
  }
  /* Time entry as plain fields (hour / minute / AM-PM) with the same contract:
     .value reads/writes a 24-hour 'HH:MM' string ('' until complete). */
  function timeEntry() {
    var wrap = h('div', { 'class': 'dentry' });
    var hh = h('input', { 'class': 'de-d', inputmode: 'numeric', placeholder: 'HH', 'aria-label': 'Hour' }); hh.type = 'text';
    var mi = h('input', { 'class': 'de-m', inputmode: 'numeric', placeholder: 'MM', 'aria-label': 'Minutes' }); mi.type = 'text';
    var ap = h('select', { 'class': 'de-ap', 'aria-label': 'AM or PM' });
    ap.appendChild(h('option', { value: 'AM' }, 'AM')); ap.appendChild(h('option', { value: 'PM' }, 'PM'));
    wrap.appendChild(hh); wrap.appendChild(h('span', { 'class': 'de-sep' }, ':'));
    wrap.appendChild(mi); wrap.appendChild(ap);
    var listeners = { input: [], change: [] };
    function fire(t) { (listeners[t] || []).forEach(function (fn) { try { fn({ type: t, target: wrap }); } catch (e) {} }); }
    function wire(el, max, next) {
      el.addEventListener('input', function () {
        el.value = el.value.replace(/\D/g, '').slice(0, max);
        if (next && el.value.length === max) { try { next.focus(); next.select(); } catch (e) {} }
        fire('input'); fire('change');
      });
      el.addEventListener('focus', function () { try { el.select(); } catch (e) {} });
    }
    wire(hh, 2, mi); wire(mi, 2, null);
    ap.addEventListener('change', function () { fire('input'); fire('change'); });
    wrap.addEventListener = function (t, fn) { if (listeners[t]) listeners[t].push(fn); };
    Object.defineProperty(wrap, 'value', {
      get: function () {
        var H = parseInt(hh.value, 10), M = parseInt(mi.value, 10);
        if (!(H >= 1 && H <= 12 && M >= 0 && M <= 59)) return '';
        var h24 = (H % 12) + (ap.value === 'PM' ? 12 : 0);
        return ('0' + h24).slice(-2) + ':' + ('0' + M).slice(-2);
      },
      set: function (v) {
        var mt = /^(\d{1,2}):(\d{2})/.exec(v || '');
        if (mt) {
          var H = parseInt(mt[1], 10);
          ap.value = H >= 12 ? 'PM' : 'AM';
          hh.value = String(H % 12 === 0 ? 12 : H % 12); mi.value = mt[2];
        } else { hh.value = ''; mi.value = ''; ap.value = 'AM'; }
      }
    });
    return wrap;
  }
  function fmt(n) { return (Math.round(n * 100) / 100).toLocaleString('en-US'); }
  function download(url, name) { var a = h('a', { href: url, download: name }); document.body.appendChild(a); a.click(); a.remove(); }
  function fileToImg(file, cb) {
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () { cb(img, url); };
    img.src = url;
  }
  function canvasOut(img, w, hh, type, quality) {
    var c = document.createElement('canvas'); c.width = w; c.height = hh;
    c.getContext('2d').drawImage(img, 0, 0, w, hh);
    return c;
  }

  /* ---------- text tools ---------- */
/* Text Compare diff engine (TV.textDiff) — pure functions, LCS-based.
   Designed to be embedded in tools.js as TV.textDiff and unit-tested in node.
   Modes: 'words' (default), 'chars', 'lines'.
   Options: ignoreCase, ignoreSpace (extra whitespace / per-line trim in line mode). */
function tcTokenize(text, mode, opts) {
  var toks = [], i, parts;
  if (mode === 'lines') {
    parts = text.split('\n');
    for (i = 0; i < parts.length; i++) {
      var raw = parts[i];
      var key = raw;
      if (opts.ignoreSpace) key = key.replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
      if (opts.ignoreCase) key = key.toLowerCase();
      toks.push({ text: raw, key: key, unit: true, sepAfter: i < parts.length - 1 });
    }
    return toks;
  }
  if (mode === 'chars') {
    for (i = 0; i < text.length; i++) {
      var c = text.charAt(i);
      var ck = /\s/.test(c) ? (opts.ignoreSpace ? '\u0001' : c) : (opts.ignoreCase ? c.toLowerCase() : c);
      toks.push({ text: c, key: ck, unit: !/\s/.test(c) || !opts.ignoreSpace });
    }
    return toks;
  }
  /* words: alternate word / whitespace tokens, display preserved */
  parts = text.match(/\s+|\S+/g) || [];
  for (i = 0; i < parts.length; i++) {
    var t = parts[i], isWs = /^\s+$/.test(t);
    var k = isWs ? (opts.ignoreSpace ? '\u0001' : t) : (opts.ignoreCase ? t.toLowerCase() : t);
    toks.push({ text: t, key: k, unit: !isWs });
  }
  return toks;
}

function tcLcsOps(A, B) {
  /* A, B: token arrays. Returns ops [{type:'eq'|'del'|'ins', tok}] using LCS over keys.
     Common prefix/suffix trimmed first; DP matrix capped — oversize middle falls back
     to a block replace (still a correct, honest diff, just coarser). */
  var n = A.length, m = B.length, pre = 0, suf = 0, i, j;
  while (pre < n && pre < m && A[pre].key === B[pre].key) pre++;
  while (suf < n - pre && suf < m - pre && A[n - 1 - suf].key === B[m - 1 - suf].key) suf++;
  var aMid = A.slice(pre, n - suf), bMid = B.slice(pre, m - suf);
  var an = aMid.length, bn = bMid.length, mid = [];
  if (an && bn && an * bn <= 16000000) {
    var W = bn + 1, dp = new Uint32Array((an + 1) * W);
    for (i = an - 1; i >= 0; i--) {
      for (j = bn - 1; j >= 0; j--) {
        dp[i * W + j] = aMid[i].key === bMid[j].key
          ? dp[(i + 1) * W + j + 1] + 1
          : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
      }
    }
    i = 0; j = 0;
    while (i < an && j < bn) {
      if (aMid[i].key === bMid[j].key) { mid.push({ type: 'eq', tok: aMid[i] }); i++; j++; }
      else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) { mid.push({ type: 'del', tok: aMid[i] }); i++; }
      else { mid.push({ type: 'ins', tok: bMid[j] }); j++; }
    }
    while (i < an) { mid.push({ type: 'del', tok: aMid[i] }); i++; }
    while (j < bn) { mid.push({ type: 'ins', tok: bMid[j] }); j++; }
  } else {
    for (i = 0; i < an; i++) mid.push({ type: 'del', tok: aMid[i] });
    for (j = 0; j < bn; j++) mid.push({ type: 'ins', tok: bMid[j] });
  }
  var ops = [];
  for (i = 0; i < pre; i++) ops.push({ type: 'eq', tok: A[i] });
  ops = ops.concat(mid);
  for (i = 0; i < suf; i++) ops.push({ type: 'eq', tok: A[n - suf + i] });
  return ops;
}

function textDiff(a, b, opts) {
  opts = opts || {};
  var mode = opts.mode || 'words';
  var A = tcTokenize(String(a == null ? '' : a), mode, opts);
  var B = tcTokenize(String(b == null ? '' : b), mode, opts);
  var raw = tcLcsOps(A, B);
  /* merge runs; count units, groups, LCS units */
  var ops = [], groups = 0, inChange = false, changedUnits = 0, lcsUnits = 0;
  var unitsA = 0, unitsB = 0, i;
  for (i = 0; i < A.length; i++) if (A[i].unit) unitsA++;
  for (i = 0; i < B.length; i++) if (B[i].unit) unitsB++;
  for (i = 0; i < raw.length; i++) {
    var o = raw[i];
    if (o.type === 'eq') { inChange = false; if (o.tok.unit) lcsUnits++; }
    else {
      if (!inChange) { groups++; inChange = true; }
      if (o.tok.unit) changedUnits++;
    }
    var last = ops[ops.length - 1];
    if (last && last.type === o.type) last.text += (mode === 'lines' && last.hadSep ? '\n' : '') + o.tok.text, last.hadSep = o.tok.sepAfter;
    else ops.push({ type: o.type, text: o.tok.text, hadSep: o.tok.sepAfter });
    if (mode === 'lines') { /* keep line structure on the op for the renderer */ }
  }
  /* For line mode the renderer needs per-line ops: rebuild simple line ops */
  var lineOps = null;
  if (mode === 'lines') {
    lineOps = raw.map(function (o) { return { type: o.type, text: o.tok.text }; });
  }
  var sim;
  if (unitsA + unitsB === 0) sim = 100;
  else sim = Math.round((2 * lcsUnits) / (unitsA + unitsB) * 1000) / 10;
  return {
    identical: changedUnits === 0 && groups === 0,
    ops: ops, lineOps: lineOps, groups: groups,
    changedUnits: changedUnits, unitsA: unitsA, unitsB: unitsB,
    similarity: sim, mode: mode
  };
}
  TV.textDiff = textDiff;
  function tWordCounter(box) {
    var ta = area(8); ta.placeholder = 'Type or paste your text here…';
    var r = res(box);
    function upd() {
      var v = ta.value;
      var words = (v.match(/\S+/g) || []).length;
      var chars = v.length, noSp = v.replace(/\s/g, '').length;
      var sents = (v.match(/[.!?]+(\s|$)/g) || []).length;
      var paras = v.split(/\n\s*\n/).filter(function (p) { return p.trim(); }).length;
      r.innerHTML = '';
      r.appendChild(h('p', null, 'Words: ' + words + ' · Characters: ' + chars + ' · Characters (no spaces): ' + noSp));
      r.appendChild(h('p', null, 'Sentences: ' + sents + ' · Paragraphs: ' + paras + ' · Reading time: ~' + Math.max(1, Math.round(words / 200)) + ' min'));
    }
    ta.addEventListener('input', upd);
    box.appendChild(field('Your text', ta)); upd();
  }
  function tCharCounter(box) {
    var ta = area(6); ta.placeholder = 'Type or paste your text here…';
    var r = res(box);
    function upd() {
      var v = ta.value;
      var lines = v === '' ? 0 : v.split('\n').length;
      r.textContent = 'Characters: ' + v.length + ' · Without spaces: ' + v.replace(/\s/g, '').length + ' · Lines: ' + lines;
    }
    ta.addEventListener('input', upd);
    box.appendChild(field('Your text', ta)); upd();
  }
  function tCase(box) {
    var ta = area(6); ta.placeholder = 'Type or paste your text here…';
    var row = h('div');
    function conv(fn) { return function () { ta.value = fn(ta.value); }; }
    row.appendChild(btn('UPPERCASE', conv(function (v) { return v.toUpperCase(); })));
    row.appendChild(btn('lowercase', conv(function (v) { return v.toLowerCase(); })));
    row.appendChild(btn('Title Case', conv(function (v) { return v.toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); }); })));
    row.appendChild(btn('Sentence case', conv(function (v) { return v.toLowerCase().replace(/(^\s*\w|[.!?]\s*\w)/g, function (c) { return c.toUpperCase(); }); })));
    row.appendChild(btn('Copy', function () { ta.select(); document.execCommand('copy'); }));
    box.appendChild(field('Your text', ta)); box.appendChild(row);
  }
  function tReverse(box) {
    var ta = area(5); var r = res(box);
    ta.addEventListener('input', function () { r.textContent = ta.value.split('').reverse().join(''); });
    box.appendChild(field('Your text', ta));
  }
  function tDedupe(box) {
    var ta = area(8); var r = res(box);
    function upd() {
      var seen = {}, out = [];
      ta.value.split('\n').forEach(function (l) { if (!seen[l]) { seen[l] = 1; out.push(l); } });
      r.textContent = out.join('\n');
    }
    ta.addEventListener('input', upd);
    box.appendChild(field('Lines (duplicates are removed in the result below)', ta));
  }
  function tLorem(box) {
    var n = num({ min: 1, max: 50, value: 3 });
    var r = res(box);
    var words = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'.split(' ');
    function gen() {
      var paras = [];
      for (var p = 0; p < (parseInt(n.value, 10) || 1); p++) {
        var s = [];
        for (var i = 0; i < 45; i++) s.push(words[Math.floor(Math.random() * words.length)]);
        var t = s.join(' '); paras.push(t.charAt(0).toUpperCase() + t.slice(1) + '.');
      }
      r.textContent = paras.join('\n\n');
    }
    n.addEventListener('input', gen);
    box.appendChild(field('Paragraphs', n)); gen();
  }
  function tBase64(box) {
    var ta = area(5); var r = res(box);
    function enc() { try { r.textContent = btoa(String.fromCharCode.apply(null, new TextEncoder().encode(ta.value))); } catch (e) { r.textContent = 'Error: ' + e.message; } }
    function dec() { try { var bin = atob(ta.value.trim()); var bytes = Uint8Array.from(bin, function (c) { return c.charCodeAt(0); }); r.textContent = new TextDecoder().decode(bytes); } catch (e) { r.textContent = 'Invalid Base64 input.'; } }
    var row = h('div'); row.appendChild(btn('Encode', enc)); row.appendChild(btn('Decode', dec));
    box.appendChild(field('Text / Base64', ta)); box.appendChild(row);
  }
  function tUrl(box) {
    var ta = area(4); var r = res(box);
    var row = h('div');
    row.appendChild(btn('Encode', function () { r.textContent = encodeURIComponent(ta.value); }));
    row.appendChild(btn('Decode', function () { try { r.textContent = decodeURIComponent(ta.value); } catch (e) { r.textContent = 'Invalid encoded input.'; } }));
    box.appendChild(field('Text / URL', ta)); box.appendChild(row);
  }
  function tJson(box) {
    var ta = area(8); ta.placeholder = 'Paste JSON here…'; var r = res(box);
    var row = h('div');
    row.appendChild(btn('Format', function () { try { r.textContent = JSON.stringify(JSON.parse(ta.value), null, 2); } catch (e) { r.textContent = 'Invalid JSON: ' + e.message; } }));
    row.appendChild(btn('Minify', function () { try { r.textContent = JSON.stringify(JSON.parse(ta.value)); } catch (e) { r.textContent = 'Invalid JSON: ' + e.message; } }));
    box.appendChild(field('JSON', ta)); box.appendChild(row);
  }
  function tHtmlMin(box) {
    var ta = area(8); ta.placeholder = 'Paste HTML here…'; var r = res(box);
    box.appendChild(field('HTML', ta));
    box.appendChild(btn('Minify', function () {
      r.textContent = ta.value.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
    }));
  }

  /* ---------- calculators ---------- */
  function tAge(box) {
    var d = dateEntry();
    var r = res(box);
    function upd() {
      if (!d.value) {
        var any = Array.prototype.some.call(d.querySelectorAll('input'), function (i) { return i.value !== ''; });
        r.textContent = any ? 'Keep going — day, month, then the 4-digit year. The date must be a real calendar date.' : 'Type your date of birth — day, month, year.';
        return;
      }
      var a = TV.age(new Date(d.value + 'T00:00:00'), new Date());
      r.textContent = a ? ('You are ' + a.years + ' years, ' + a.months + ' months and ' + a.days + ' days old (' + a.totalDays.toLocaleString('en-US') + ' days in total).') : 'That date is in the future.';
    }
    d.addEventListener('input', upd);
    box.appendChild(field('Date of birth (day / month / year)', d)); upd();
  }
  function tBmi(box) {
    var w = num({ placeholder: 'e.g. 70', min: 1 }), ht = num({ placeholder: 'e.g. 170', min: 1 });
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Weight (kg)', w)); row.appendChild(field('Height (cm)', ht));
    var r = res(box);
    function upd() {
      var kg = parseFloat(w.value), cm = parseFloat(ht.value);
      var b = TV.bmi(kg, cm);
      r.innerHTML = '';
      if (!b) { r.style.borderColor = ''; r.textContent = 'Enter your weight and height.'; return; }
      var m = cm / 100, lo = 18.5 * m * m, hi = 24.9 * m * m;
      var good = b.value >= 18.5 && b.value < 25;
      var col = good ? '#22c55e' : '#ef4444';
      r.style.borderColor = col;
      var big = h('div', { 'class': 'big' }, 'BMI ' + b.value); big.style.color = col;
      r.appendChild(big);
      r.appendChild(h('p', null, 'Category: ' + b.category + ' · Healthy weight for ' + cm + ' cm: ' + fmt(lo) + ' – ' + fmt(hi) + ' kg'));
      var advice;
      if (b.value >= 25) {
        advice = 'You need to lose about ' + fmt(kg - hi) + ' kg to reach the healthy range. Tip: a daily 30-minute walk and slightly smaller portions bring slow, steady results — about 0.5 kg a week is a healthy pace.';
      } else if (b.value < 18.5) {
        advice = 'You need to gain about ' + fmt(lo - kg) + ' kg to reach the healthy range. Tip: eat a little more at each meal — protein-rich foods like eggs, milk, nuts and lentils help you gain weight the healthy way.';
      } else {
        advice = 'Your weight is in the healthy range for your height. Tip: regular movement and balanced meals will help you stay right here.';
      }
      r.appendChild(h('p', null, advice));
    }
    w.addEventListener('input', upd); ht.addEventListener('input', upd);
    box.appendChild(row); upd();
  }
  function tLoan(box) {
    var a = num({ placeholder: 'e.g. 100000' }), rate = num({ placeholder: 'e.g. 5' }), yrs = num({ placeholder: 'e.g. 5' });
    var row = h('div', { 'class': 'row' });
    row.appendChild(field('Loan amount', a)); row.appendChild(field('Interest rate (% / year)', rate)); row.appendChild(field('Term (years)', yrs));
    var r = res(box);
    function upd() {
      var L = TV.loan(parseFloat(a.value), parseFloat(rate.value), parseFloat(yrs.value));
      r.textContent = L ? ('Monthly payment: ' + fmt(L.monthly) + ' · Total repayment: ' + fmt(L.total) + ' · Total interest: ' + fmt(L.interest)) : 'Enter the amount and term.';
    }
    [a, rate, yrs].forEach(function (i) { i.addEventListener('input', upd); });
    box.appendChild(row); upd();
  }
  function tPct(box) {
    var x1 = num({ placeholder: '%' }), y1 = num({ placeholder: 'of number' });
    var x2 = num({ placeholder: 'number' }), y2 = num({ placeholder: 'of number' });
    var a3 = num({ placeholder: 'from' }), b3 = num({ placeholder: 'to' });
    var r = res(box);
    function upd() {
      var out = [];
      if (x1.value && y1.value) out.push(x1.value + '% of ' + y1.value + ' = ' + fmt(TV.pctOf(parseFloat(x1.value), parseFloat(y1.value))));
      var wp = TV.whatPct(parseFloat(x2.value), parseFloat(y2.value));
      if (x2.value && y2.value && wp !== null) out.push(x2.value + ' is ' + fmt(wp) + '% of ' + y2.value);
      var pc = TV.pctChange(parseFloat(a3.value), parseFloat(b3.value));
      if (a3.value && b3.value && pc !== null) out.push('Change ' + a3.value + ' → ' + b3.value + ': ' + (pc >= 0 ? '+' : '') + fmt(pc) + '%');
      r.textContent = out.length ? out.join('  ·  ') : 'Fill any row to calculate.';
    }
    [x1, y1, x2, y2, a3, b3].forEach(function (i) { i.addEventListener('input', upd); });
    var r1 = h('div', { 'class': 'row' }); r1.appendChild(field('What is', x1)); r1.appendChild(field('% of', y1));
    var r2 = h('div', { 'class': 'row' }); r2.appendChild(field('What % is', x2)); r2.appendChild(field('of', y2));
    var r3 = h('div', { 'class': 'row' }); r3.appendChild(field('Percentage change from', a3)); r3.appendChild(field('to', b3));
    box.appendChild(r1); box.appendChild(r2); box.appendChild(r3); upd();
  }
  function tDiscount(box) {
    var p = num({ placeholder: 'e.g. 250' }), pc = num({ placeholder: 'e.g. 20' });
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Original price', p)); row.appendChild(field('Discount (%)', pc));
    var r = res(box);
    function upd() {
      if (!p.value || !pc.value) { r.textContent = 'Enter the price and discount.'; return; }
      var d = TV.discount(parseFloat(p.value), parseFloat(pc.value));
      r.textContent = 'You save ' + fmt(d.off) + ' · Final price: ' + fmt(d.final);
    }
    p.addEventListener('input', upd); pc.addEventListener('input', upd);
    box.appendChild(row); upd();
  }
  function tUnit(box) {
    var cats = {
      Length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, yd: 0.9144, ft: 0.3048, in: 0.0254 },
      Weight: { kg: 1, g: 0.001, lb: 0.453592, oz: 0.0283495, t: 1000 },
      Temperature: null
    };
    var cat = h('select'); Object.keys(cats).forEach(function (c) { cat.appendChild(h('option', { value: c }, c)); });
    var from = h('select'), to = h('select'), val = num({ placeholder: 'Value' });
    var r = res(box);
    function fillUnits() {
      from.innerHTML = ''; to.innerHTML = '';
      var units = cats[cat.value] ? Object.keys(cats[cat.value]) : ['°C', '°F', 'K'];
      units.forEach(function (u) { from.appendChild(h('option', { value: u }, u)); to.appendChild(h('option', { value: u }, u)); });
      to.selectedIndex = 1;
    }
    function upd() {
      var v = parseFloat(val.value);
      if (isNaN(v)) { r.textContent = 'Enter a value.'; return; }
      var out;
      if (cat.value === 'Temperature') {
        var c = from.value === '°C' ? v : from.value === '°F' ? (v - 32) * 5 / 9 : v - 273.15;
        out = to.value === '°C' ? c : to.value === '°F' ? c * 9 / 5 + 32 : c + 273.15;
      } else {
        out = v * cats[cat.value][from.value] / cats[cat.value][to.value];
      }
      r.textContent = fmt(v) + ' ' + from.value + ' = ' + fmt(out) + ' ' + to.value;
    }
    cat.addEventListener('change', function () { fillUnits(); upd(); });
    [from, to].forEach(function (s) { s.addEventListener('change', upd); });
    val.addEventListener('input', upd);
    var row = h('div', { 'class': 'row' });
    row.appendChild(field('Category', cat)); row.appendChild(field('From', from)); row.appendChild(field('To', to)); row.appendChild(field('Value', val));
    box.appendChild(row); fillUnits(); upd();
  }
  function tColor(box) {
    var pick = h('input', {}); pick.type = 'color'; pick.value = '#cfa14f';
    var hex = txt({ value: '#cfa14f' });
    var r = res(box);
    function upd(src) {
      var v = (src === 'pick' ? pick.value : hex.value).trim();
      if (!/^#?[0-9a-fA-F]{6}$/.test(v)) { r.textContent = 'Enter a 6-digit hex colour like #cfa14f.'; return; }
      if (v.charAt(0) !== '#') v = '#' + v;
      pick.value = v; hex.value = v;
      var R = parseInt(v.slice(1, 3), 16), G = parseInt(v.slice(3, 5), 16), B = parseInt(v.slice(5, 7), 16);
      var mx = Math.max(R, G, B) / 255, mn = Math.min(R, G, B) / 255, l = (mx + mn) / 2, d = mx - mn;
      var s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
      var hue = 0;
      if (d !== 0) {
        if (mx === R / 255) hue = 60 * (((G - B) / 255 / d) % 6);
        else if (mx === G / 255) hue = 60 * ((B - R) / 255 / d + 2);
        else hue = 60 * ((R - G) / 255 / d + 4);
      }
      if (hue < 0) hue += 360;
      r.textContent = 'HEX ' + v.toUpperCase() + ' · RGB rgb(' + R + ', ' + G + ', ' + B + ') · HSL hsl(' + Math.round(hue) + ', ' + Math.round(s * 100) + '%, ' + Math.round(l * 100) + '%)';
    }
    pick.addEventListener('input', function () { upd('pick'); });
    hex.addEventListener('input', function () { upd('hex'); });
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Pick a colour', pick)); row.appendChild(field('Hex code', hex));
    box.appendChild(row); upd('pick');
  }
  function tRandomNum(box) {
    var mn = num({ value: 1 }), mx = num({ value: 100 }), ct = num({ value: 1, min: 1, max: 100 });
    var row = h('div', { 'class': 'row' });
    row.appendChild(field('Min', mn)); row.appendChild(field('Max', mx)); row.appendChild(field('How many', ct));
    var r = res(box);
    box.appendChild(row);
    box.appendChild(btn('Generate', function () {
      var a = parseInt(mn.value, 10), b = parseInt(mx.value, 10), c = Math.min(100, parseInt(ct.value, 10) || 1), out = [];
      if (isNaN(a) || isNaN(b) || b < a) { r.textContent = 'Check the range.'; return; }
      for (var i = 0; i < c; i++) out.push(Math.floor(Math.random() * (b - a + 1)) + a);
      r.textContent = out.join(', ');
    }));
  }
  function tPassword(box) {
    var len = num({ value: 16, min: 4, max: 64 });
    var r = res(box);
    box.appendChild(field('Length', len));
    box.appendChild(btn('Generate password', function () {
      var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*';
      var out = '';
      var buf = new Uint32Array(parseInt(len.value, 10) || 16);
      crypto.getRandomValues(buf);
      for (var i = 0; i < buf.length; i++) out += chars[buf[i] % chars.length];
      r.textContent = out;
    }));
  }

  /* ---------- image tools ---------- */
  function imgFile(box, onImg, extra) {
    var f = h('input', {}); f.type = 'file'; f.accept = 'image/*';
    f.addEventListener('change', function () { if (f.files[0]) fileToImg(f.files[0], function (img, url) { onImg(img, url, f.files[0]); }); });
    box.appendChild(field('Choose an image', f));
    if (extra) extra();
  }
  function tImgPreview(box) {
    var r = res(box);
    imgFile(box, function (img, url, file) {
      r.innerHTML = '';
      var p = h('img', { src: url, alt: 'Preview' }); p.style.maxWidth = '100%'; p.style.borderRadius = '10px';
      r.appendChild(p);
      r.appendChild(h('p', null, file.name + ' · ' + img.naturalWidth + ' × ' + img.naturalHeight + ' px · ' + Math.round(file.size / 1024) + ' KB · ' + (file.type || 'image')));
    });
  }
  function tImgConvert(box, type, label, bgWhite) {
    var r = res(box); var cur = null;
    imgFile(box, function (img, url) {
      cur = img; r.innerHTML = '';
      var p = h('img', { src: url, alt: 'Preview' }); p.style.maxWidth = '100%'; p.style.borderRadius = '10px'; r.appendChild(p);
    });
    box.appendChild(btn('Convert & download ' + label, function () {
      if (!cur) { r.textContent = 'Choose an image first.'; return; }
      var c = document.createElement('canvas'); c.width = cur.naturalWidth; c.height = cur.naturalHeight;
      var cx = c.getContext('2d');
      if (bgWhite) { cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, c.width, c.height); }
      cx.drawImage(cur, 0, 0);
      download(c.toDataURL(type, 0.92), 'converted.' + label.toLowerCase());
    }));
  }
  function tImgResize(box) {
    var w = num({ placeholder: 'Width px' }), keep = h('input', {}); keep.type = 'checkbox'; keep.checked = true;
    var r = res(box); var cur = null;
    imgFile(box, function (img, url) {
      cur = img; if (!w.value) w.value = img.naturalWidth;
      r.textContent = 'Original: ' + img.naturalWidth + ' × ' + img.naturalHeight + ' px';
    });
    var row = h('div', { 'class': 'row' }); row.appendChild(field('New width (px)', w));
    var kl = h('label', null, 'Keep aspect ratio '); kl.appendChild(keep); row.appendChild(kl);
    box.appendChild(row);
    box.appendChild(btn('Resize & download', function () {
      if (!cur) { r.textContent = 'Choose an image first.'; return; }
      var nw = parseInt(w.value, 10) || cur.naturalWidth;
      var nh = keep.checked ? Math.round(cur.naturalHeight * nw / cur.naturalWidth) : cur.naturalHeight;
      download(canvasOut(cur, nw, nh, 'image/png').toDataURL('image/png'), 'resized.png');
    }));
  }
  function tImgCompress(box) {
    var q = h('input', {}); q.type = 'range'; q.min = 10; q.max = 95; q.value = 70;
    var r = res(box); var cur = null, orig = 0;
    imgFile(box, function (img, url, file) {
      cur = img; orig = file.size;
      r.textContent = 'Original: ' + Math.round(orig / 1024) + ' KB · ' + img.naturalWidth + ' × ' + img.naturalHeight + ' px';
    });
    box.appendChild(field('Quality', q));
    box.appendChild(btn('Compress & download JPG', function () {
      if (!cur) { r.textContent = 'Choose an image first.'; return; }
      var url = canvasOut(cur, cur.naturalWidth, cur.naturalHeight, 'image/jpeg').toDataURL('image/jpeg', parseInt(q.value, 10) / 100);
      var approx = Math.round((url.length - 23) * 3 / 4 / 1024);
      r.textContent = 'Compressed size ≈ ' + approx + ' KB (was ' + Math.round(orig / 1024) + ' KB)';
      download(url, 'compressed.jpg');
    }));
  }
  function tImgBg(box) {
    var pick = h('input', {}); pick.type = 'color'; pick.value = '#ffffff';
    var r = res(box); var cur = null;
    imgFile(box, function (img, url) {
      cur = img; r.innerHTML = '';
      var p = h('img', { src: url, alt: 'Preview' }); p.style.maxWidth = '100%'; r.appendChild(p);
    });
    box.appendChild(field('New background colour', pick));
    box.appendChild(btn('Apply & download PNG', function () {
      if (!cur) { r.textContent = 'Choose an image first (works best with transparent PNGs).'; return; }
      var c = document.createElement('canvas'); c.width = cur.naturalWidth; c.height = cur.naturalHeight;
      var cx = c.getContext('2d'); cx.fillStyle = pick.value; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(cur, 0, 0);
      download(c.toDataURL('image/png'), 'new-background.png');
    }));
  }
  function tImgCrop(box) {
    var sel = h('select');
    [['Original', 0], ['Square 1:1', 1], ['Portrait 4:5', 0.8], ['Landscape 16:9', 16 / 9], ['Story 9:16', 9 / 16]].forEach(function (o) {
      sel.appendChild(h('option', { value: o[1] }, o[0]));
    });
    var r = res(box); var cur = null;
    imgFile(box, function (img, url) {
      cur = img; r.innerHTML = '';
      var p = h('img', { src: url, alt: 'Preview' }); p.style.maxWidth = '100%'; r.appendChild(p);
    });
    box.appendChild(field('Crop shape (centre crop)', sel));
    box.appendChild(btn('Crop & download', function () {
      if (!cur) { r.textContent = 'Choose an image first.'; return; }
      var ratio = parseFloat(sel.value);
      var W = cur.naturalWidth, H = cur.naturalHeight, cw = W, ch = H;
      if (ratio > 0) { if (W / H > ratio) cw = Math.round(H * ratio); else ch = Math.round(W / ratio); }
      var c = document.createElement('canvas'); c.width = cw; c.height = ch;
      c.getContext('2d').drawImage(cur, (W - cw) / 2, (H - ch) / 2, cw, ch, 0, 0, cw, ch);
      download(c.toDataURL('image/png'), 'cropped.png');
    }));
  }
  function tQr(box) {
    var t = txt({ placeholder: 'Type text or a link…' });
    var wrap = h('div', { 'class': 'qr' }); box.appendChild(field('Text or URL', t)); box.appendChild(wrap);
    function gen() {
      wrap.innerHTML = '';
      if (!t.value) { wrap.textContent = 'Type something to make a QR code.'; return; }
      if (typeof qrcode === 'undefined') { wrap.textContent = 'QR library could not load — check your connection and refresh.'; return; }
      try {
        var qr = qrcode(0, 'M'); qr.addData(t.value); qr.make();
        wrap.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 8 });
      } catch (e) { wrap.textContent = 'That text is too long for one QR code.'; }
    }
    t.addEventListener('input', gen); gen();
  }
  function tSciCalc(box) {
    var disp = txt({ readonly: '' }); disp.style.fontSize = '1.3rem'; disp.style.textAlign = 'right';
    box.appendChild(disp);
    var keys = ['7', '8', '9', '÷', '(', ')', '4', '5', '6', '×', 'sin', 'cos', '1', '2', '3', '−', 'tan', '√', '0', '.', '%', '+', 'π', 'C', '⌫', '='];
    var grid = h('div', { 'class': 'keys' }); grid.style.gridTemplateColumns = 'repeat(6,1fr)';
    keys.forEach(function (k) {
      var b = h('button', { type: 'button' }, k);
      b.addEventListener('click', function () {
        if (k === 'C') disp.value = '';
        else if (k === '⌫') disp.value = disp.value.slice(0, -1);
        else if (k === '=') {
          try {
            var e = disp.value.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/π/g, 'Math.PI')
              .replace(/√/g, 'Math.sqrt').replace(/sin/g, 'Math.sin').replace(/cos/g, 'Math.cos').replace(/tan/g, 'Math.tan');
            if (!/^[0-9+\-*/().,%\sA-Za-z]*$/.test(e)) throw new Error('bad');
            var v = Function('"use strict";return(' + e + ')')();
            disp.value = (typeof v === 'number') ? String(Math.round(v * 1e12) / 1e12) : 'Error';
          } catch (err) { disp.value = 'Error'; }
        } else disp.value += k;
      });
      grid.appendChild(b);
    });
    box.appendChild(grid);
  }
  function tStopwatch(box) {
    var disp = h('div', { 'class': 'big' }, '00:00.0');
    var laps = res(box);
    var t0 = 0, elapsed = 0, timer = null;
    function show(ms) {
      var m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, ds = Math.floor(ms / 100) % 10;
      disp.textContent = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s + '.' + ds;
    }
    var row = h('div');
    row.appendChild(btn('Start', function () {
      if (timer) return; t0 = Date.now() - elapsed;
      timer = setInterval(function () { elapsed = Date.now() - t0; show(elapsed); }, 50);
    }));
    row.appendChild(btn('Pause', function () { clearInterval(timer); timer = null; }));
    row.appendChild(btn('Lap', function () { var p = h('p', null, 'Lap: ' + disp.textContent); laps.appendChild(p); }));
    row.appendChild(btn('Reset', function () { clearInterval(timer); timer = null; elapsed = 0; show(0); laps.innerHTML = ''; }));
    box.appendChild(h('h3', null, 'Stopwatch')); box.appendChild(disp); box.appendChild(row);
    var mins = num({ placeholder: 'Minutes', min: 0 });
    var tdisp = h('div', { 'class': 'big' }, '00:00');
    var trem = 0, ttimer = null;
    function tshow() { var m = Math.floor(trem / 60), s = trem % 60; tdisp.textContent = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; }
    var trow = h('div');
    trow.appendChild(btn('Start timer', function () {
      if (ttimer) return;
      if (trem <= 0) trem = (parseInt(mins.value, 10) || 0) * 60;
      tshow();
      ttimer = setInterval(function () {
        trem--; tshow();
        if (trem <= 0) {
          clearInterval(ttimer); ttimer = null;
          try { var ac = new (window.AudioContext || window.webkitAudioContext)(); var o = ac.createOscillator(); o.connect(ac.destination); o.start(); setTimeout(function () { o.stop(); }, 600); } catch (e) {}
          tdisp.textContent = 'Done!';
        }
      }, 1000);
    }));
    trow.appendChild(btn('Pause timer', function () { clearInterval(ttimer); ttimer = null; }));
    trow.appendChild(btn('Reset timer', function () { clearInterval(ttimer); ttimer = null; trem = 0; tshow(); }));
    box.appendChild(h('h3', null, 'Countdown timer'));
    box.appendChild(field('Minutes', mins)); box.appendChild(tdisp); box.appendChild(trow);
  }

  function tImgToPdf(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'image/*', multiple: 'multiple' });
    var note = h('p', null, 'No images chosen yet.');
    file.addEventListener('change', function () { note.textContent = file.files.length ? file.files.length + ' image(s) selected.' : 'No images chosen yet.'; });
    box.appendChild(field('Choose images (JPG / PNG)', file));
    box.appendChild(note);
    box.appendChild(btn('Convert to PDF', function () {
      if (!file.files.length) { out.textContent = 'Please choose at least one image first.'; return; }
      if (!window.jspdf || !window.jspdf.jsPDF) { out.textContent = 'The PDF library is still loading — please try again in a few seconds.'; return; }
      out.textContent = 'Building your PDF…';
      var doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
      var files = Array.prototype.slice.call(file.files);
      function next(i) {
        if (i >= files.length) { doc.save('gearqo-images.pdf'); out.textContent = 'Done — your PDF (' + files.length + ' page' + (files.length > 1 ? 's' : '') + ') has downloaded.'; return; }
        var rd = new FileReader();
        rd.onload = function () {
          var img = new Image();
          img.onload = function () {
            if (i > 0) doc.addPage('a4', 'portrait');
            var W = 210, H = 297, m = 10;
            var sc = Math.min((W - 2 * m) / img.width, (H - 2 * m) / img.height);
            var w = img.width * sc, hh = img.height * sc;
            doc.addImage(rd.result, files[i].type.indexOf('png') > -1 ? 'PNG' : 'JPEG', (W - w) / 2, (H - hh) / 2, w, hh);
            next(i + 1);
          };
          img.src = rd.result;
        };
        rd.readAsDataURL(files[i]);
      }
      next(0);
    }));
  }
  function tPdfToImg(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'application/pdf,.pdf' });
    var fmt = h('select');
    fmt.appendChild(h('option', { value: 'image/png' }, 'PNG'));
    fmt.appendChild(h('option', { value: 'image/jpeg' }, 'JPG'));
    box.appendChild(field('Choose a PDF file', file));
    box.appendChild(field('Image format', fmt));
    box.appendChild(btn('Convert pages to images', function () {
      if (!file.files.length) { out.textContent = 'Please choose a PDF file first.'; return; }
      if (!window.pdfjsLib) { out.textContent = 'The PDF library is still loading — please try again in a few seconds.'; return; }
      out.textContent = 'Reading your PDF…';
      file.files[0].arrayBuffer().then(function (buf) { return window.pdfjsLib.getDocument({ data: buf }).promise; }).then(function (pdf) {
        out.innerHTML = '';
        var chain = Promise.resolve();
        function mkPage(p) {
          chain = chain.then(function () {
            return pdf.getPage(p).then(function (page) {
              var vp = page.getViewport({ scale: 2 });
              var cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
              return page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise.then(function () {
                var type = fmt.value, ext = type === 'image/png' ? 'png' : 'jpg';
                var url = cv.toDataURL(type, 0.92);
                var wrap = h('div');
                wrap.appendChild(h('img', { src: url, style: 'max-width:100%;border:1px solid #333;border-radius:8px' }));
                var a = h('a', { href: url, download: 'page-' + p + '.' + ext, 'class': 'btn' }, 'Download page ' + p);
                var pp = h('p'); pp.appendChild(a); wrap.appendChild(pp);
                out.appendChild(wrap);
              });
            });
          });
        }
        for (var p = 1; p <= pdf.numPages; p++) mkPage(p);
        chain.then(function () { out.insertBefore(h('p', null, 'Done — ' + pdf.numPages + ' page(s) converted.'), out.firstChild); });
      }).catch(function () { out.textContent = 'Sorry — that PDF could not be read.'; });
    }));
  }

  var COUNTRIES = [["Afghanistan","Kabul","Afghani"],["Argentina","Buenos Aires","Peso"],["Australia","Canberra","Australian Dollar"],["Austria","Vienna","Euro"],["Bahrain","Manama","Bahraini Dinar"],["Bangladesh","Dhaka","Taka"],["Belgium","Brussels","Euro"],["Brazil","Brasilia","Real"],["Bulgaria","Sofia","Lev"],["Canada","Ottawa","Canadian Dollar"],["Chile","Santiago","Peso"],["China","Beijing","Yuan"],["Colombia","Bogota","Peso"],["Croatia","Zagreb","Euro"],["Czechia","Prague","Koruna"],["Denmark","Copenhagen","Danish Krone"],["Egypt","Cairo","Egyptian Pound"],["Ethiopia","Addis Ababa","Birr"],["Finland","Helsinki","Euro"],["France","Paris","Euro"],["Georgia","Tbilisi","Lari"],["Germany","Berlin","Euro"],["Ghana","Accra","Cedi"],["Greece","Athens","Euro"],["Hungary","Budapest","Forint"],["Iceland","Reykjavik","Icelandic Krona"],["India","New Delhi","Indian Rupee"],["Indonesia","Jakarta","Rupiah"],["Iran","Tehran","Rial"],["Iraq","Baghdad","Iraqi Dinar"],["Ireland","Dublin","Euro"],["Israel","Jerusalem","Shekel"],["Italy","Rome","Euro"],["Japan","Tokyo","Yen"],["Jordan","Amman","Jordanian Dinar"],["Kazakhstan","Astana","Tenge"],["Kenya","Nairobi","Kenyan Shilling"],["Kuwait","Kuwait City","Kuwaiti Dinar"],["Lebanon","Beirut","Lebanese Pound"],["Malaysia","Kuala Lumpur","Ringgit"],["Maldives","Male","Rufiyaa"],["Mexico","Mexico City","Mexican Peso"],["Morocco","Rabat","Dirham"],["Myanmar","Naypyidaw","Kyat"],["Nepal","Kathmandu","Nepalese Rupee"],["Netherlands","Amsterdam","Euro"],["New Zealand","Wellington","New Zealand Dollar"],["Nigeria","Abuja","Naira"],["Norway","Oslo","Norwegian Krone"],["Oman","Muscat","Omani Rial"],["Pakistan","Islamabad","Pakistani Rupee"],["Palestine","Ramallah","Shekel"],["Peru","Lima","Sol"],["Philippines","Manila","Philippine Peso"],["Poland","Warsaw","Zloty"],["Portugal","Lisbon","Euro"],["Qatar","Doha","Qatari Riyal"],["Romania","Bucharest","Leu"],["Russia","Moscow","Ruble"],["Saudi Arabia","Riyadh","Saudi Riyal"],["Singapore","Singapore","Singapore Dollar"],["South Africa","Pretoria","Rand"],["South Korea","Seoul","Won"],["Spain","Madrid","Euro"],["Sri Lanka","Sri Jayawardenepura Kotte","Sri Lankan Rupee"],["Sudan","Khartoum","Sudanese Pound"],["Sweden","Stockholm","Swedish Krona"],["Switzerland","Bern","Swiss Franc"],["Syria","Damascus","Syrian Pound"],["Taiwan","Taipei","Taiwan Dollar"],["Tanzania","Dodoma","Tanzanian Shilling"],["Thailand","Bangkok","Baht"],["Turkey","Ankara","Turkish Lira"],["Uganda","Kampala","Ugandan Shilling"],["Ukraine","Kyiv","Hryvnia"],["United Arab Emirates","Abu Dhabi","UAE Dirham"],["United Kingdom","London","Pound Sterling"],["United States","Washington, D.C.","US Dollar"],["Uzbekistan","Tashkent","Som"],["Vietnam","Hanoi","Dong"],["Yemen","Sanaa","Yemeni Rial"],["Zimbabwe","Harare","Zimbabwe Dollar"],["Algeria","Algiers","Algerian Dinar"],["Angola","Luanda","Kwanza"],["Azerbaijan","Baku","Manat"],["Belarus","Minsk","Belarusian Ruble"],["Bhutan","Thimphu","Ngultrum"],["Bolivia","Sucre","Boliviano"],["Cambodia","Phnom Penh","Riel"],["Cameroon","Yaounde","Central African Franc"],["Cuba","Havana","Cuban Peso"],["Cyprus","Nicosia","Euro"],["Ecuador","Quito","US Dollar"],["Estonia","Tallinn","Euro"],["Fiji","Suva","Fijian Dollar"],["Guatemala","Guatemala City","Quetzal"],["Honduras","Tegucigalpa","Lempira"],["Jamaica","Kingston","Jamaican Dollar"],["Kyrgyzstan","Bishkek","Som"],["Laos","Vientiane","Kip"],["Latvia","Riga","Euro"],["Libya","Tripoli","Libyan Dinar"],["Lithuania","Vilnius","Euro"],["Madagascar","Antananarivo","Ariary"],["Mali","Bamako","West African Franc"],["Mauritius","Port Louis","Mauritian Rupee"],["Mongolia","Ulaanbaatar","Tugrik"],["Mozambique","Maputo","Metical"],["Namibia","Windhoek","Namibian Dollar"],["Nicaragua","Managua","Cordoba"],["Panama","Panama City","Balboa"],["Paraguay","Asuncion","Guarani"],["Rwanda","Kigali","Rwandan Franc"],["Senegal","Dakar","West African Franc"],["Serbia","Belgrade","Serbian Dinar"],["Slovakia","Bratislava","Euro"],["Slovenia","Ljubljana","Euro"],["Somalia","Mogadishu","Somali Shilling"],["Tajikistan","Dushanbe","Somoni"],["Tunisia","Tunis","Tunisian Dinar"],["Turkmenistan","Ashgabat","Turkmen Manat"],["Uruguay","Montevideo","Uruguayan Peso"],["Venezuela","Caracas","Bolivar"],["Zambia","Lusaka","Kwacha"]];
  function tCalendar(box) {
    var out = res(box);
    var now = new Date(); var cur = new Date(now.getFullYear(), now.getMonth(), 1);
    var title = h('div', { 'class': 'big' }, '');
    var grid = h('div', { style: 'display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center' });
    function render() {
      var y = cur.getFullYear(), m = cur.getMonth();
      var names = ['January','February','March','April','May','June','July','August','September','October','November','December'];
      title.textContent = names[m] + ' ' + y;
      grid.innerHTML = '';
      ['Su','Mo','Tu','We','Th','Fr','Sa'].forEach(function (d) { grid.appendChild(h('div', { style: 'font-weight:700;color:var(--gold,#cfa14f);padding:4px 0' }, d)); });
      var first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
      for (var i = 0; i < first; i++) grid.appendChild(h('div', null, ''));
      for (var d = 1; d <= days; d++) {
        var isToday = (d === now.getDate() && m === now.getMonth() && y === now.getFullYear());
        grid.appendChild(h('div', { style: 'padding:7px 0;border-radius:8px;' + (isToday ? 'background:linear-gradient(180deg,#f7e7bb,#cfa14f);color:#171106;font-weight:800' : 'background:rgba(255,255,255,.05)') }, String(d)));
      }
    }
    var row = h('div');
    row.appendChild(btn('‹ Prev', function () { cur.setMonth(cur.getMonth() - 1); render(); }));
    row.appendChild(btn('Today', function () { cur = new Date(now.getFullYear(), now.getMonth(), 1); render(); }));
    row.appendChild(btn('Next ›', function () { cur.setMonth(cur.getMonth() + 1); render(); }));
    box.appendChild(title); box.appendChild(grid); box.appendChild(row);
    out.textContent = 'Today is highlighted in gold.';
    render();
  }
  function tTranslator(box) {
    var out = res(box);
    var src = h('textarea', { rows: '4', maxlength: '500', placeholder: 'Type or paste text (up to 500 characters)…' });
    var langs = [['en','English'],['ta','Tamil'],['hi','Hindi'],['ml','Malayalam'],['te','Telugu'],['kn','Kannada'],['ar','Arabic'],['ur','Urdu'],['bn','Bengali'],['fr','French'],['es','Spanish'],['de','German'],['it','Italian'],['tr','Turkish'],['ru','Russian'],['zh-CN','Chinese'],['ja','Japanese'],['ko','Korean'],['id','Indonesian'],['si','Sinhala']];
    function sel(def) { var s = h('select'); langs.forEach(function (L) { s.appendChild(h('option', { value: L[0] }, L[1])); }); s.value = def; return s; }
    var from = sel('en'), to = sel('ta');
    box.appendChild(field('Your text', src));
    var row = h('div'); row.appendChild(field('From', from)); row.appendChild(field('To', to)); box.appendChild(row);
    box.appendChild(btn('Swap languages', function () { var v = from.value; from.value = to.value; to.value = v; }));
    box.appendChild(btn('Translate', function () {
      var q = src.value.trim();
      if (!q) { out.textContent = 'Please type some text first.'; return; }
      out.textContent = 'Translating…';
      fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(q) + '&langpair=' + encodeURIComponent(from.value) + '|' + encodeURIComponent(to.value))
        .then(function (r) { return r.json(); })
        .then(function (j) { var t = j && j.responseData && j.responseData.translatedText; out.textContent = t || 'No translation returned — please try again.'; })
        .catch(function () { out.textContent = 'Translation service did not respond — please check your connection and try again.'; });
    }));
    var note = h('p', null, 'Free translation by MyMemory. For important documents, always double-check the result.');
    box.appendChild(note);
  }
  function tCurrency(box) {
    var out = res(box);
    var amt = num({ placeholder: 'Amount', step: 'any', value: '100' });
    var curs = ['USD','AED','INR','EUR','GBP','SAR','QAR','KWD','OMR','BHD','PKR','BDT','LKR','NPR','PHP','IDR','MYR','SGD','AUD','CAD','JPY','CNY','TRY','EGP','ZAR','NGN','KES','THB','VND','KRW'];
    function sel(def) { var s = h('select'); curs.forEach(function (c) { s.appendChild(h('option', { value: c }, c)); }); s.value = def; return s; }
    var from = sel('USD'), to = sel('INR');
    box.appendChild(field('Amount', amt));
    var row = h('div'); row.appendChild(field('From', from)); row.appendChild(field('To', to)); box.appendChild(row);
    box.appendChild(btn('Convert', function () {
      var a = parseFloat(amt.value);
      if (!(a > 0)) { out.textContent = 'Please enter an amount.'; return; }
      out.textContent = 'Fetching the latest rate…';
      function use(rates, date) {
        var r = rates[to.value];
        if (!r) { out.textContent = 'Rate not available for ' + to.value + '.'; return; }
        out.textContent = a.toLocaleString() + ' ' + from.value + ' = ' + (a * r).toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ' + to.value + '  ·  1 ' + from.value + ' = ' + r + ' ' + to.value + (date ? '  ·  rates: ' + date : '');
      }
      fetch('https://open.er-api.com/v6/latest/' + from.value).then(function (r) { return r.json(); }).then(function (j) {
        if (j && j.conversion_rates) use(j.conversion_rates, j.time_last_update_utc ? j.time_last_update_utc.slice(0, 16) : '');
        else throw new Error('bad');
      }).catch(function () {
        fetch('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/' + from.value.toLowerCase() + '.json').then(function (r) { return r.json(); }).then(function (j) {
          var base = j[from.value.toLowerCase()] || {}; var rates = {}; curs.forEach(function (c) { if (base[c.toLowerCase()]) rates[c] = base[c.toLowerCase()]; });
          use(rates, j.date || '');
        }).catch(function () { out.textContent = 'Rates could not be loaded — please check your connection and try again.'; });
      });
    }));
  }
  function tCapital(box) {
    var out = res(box);
    var q = h('input', { type: 'text', placeholder: 'Type a country name… e.g. Japan' });
    q.addEventListener('input', function () {
      var v = q.value.trim().toLowerCase();
      if (!v) { out.textContent = 'Type a country name to see its capital.'; return; }
      var hits = COUNTRIES.filter(function (c) { return c[0].toLowerCase().indexOf(v) > -1; }).slice(0, 6);
      if (!hits.length) { out.textContent = 'No country found with that name.'; return; }
      out.innerHTML = '';
      hits.forEach(function (c) {
        var p = h('p'); p.appendChild(h('b', null, c[0] + ' — capital: ')); p.appendChild(document.createTextNode(c[1] + ' · currency: ' + c[2]));
        out.appendChild(p);
      });
    });
    box.appendChild(field('Country', q));
    out.textContent = 'Type a country name to see its capital.';
  }

  function lines(out, arr) { out.innerHTML=''; arr.forEach(function(t){ out.appendChild(h('p',null,t)); }); }
  function tblRes(out, headers, rows) {
    var t = h('table', { style: 'border-collapse:collapse;width:100%;margin-top:8px;font-size:.92rem' });
    var tr = h('tr');
    headers.forEach(function (x) { tr.appendChild(h('th', { style: 'border:1px solid #22304f;background:#0b1120;color:#9aa7ba;padding:6px 8px;text-align:left;font-weight:600' }, x)); });
    t.appendChild(tr);
    rows.forEach(function (r) {
      var tr2 = h('tr');
      r.forEach(function (c) { tr2.appendChild(h('td', { style: 'border:1px solid #22304f;padding:6px 8px;color:#eef2ff' }, c)); });
      t.appendChild(tr2);
    });
    out.appendChild(t);
    return t;
  }
  function tConcreteMix(box) {
    var out = res(box);
    var vol = num({ placeholder: 'Wet volume', step: 'any', value: '1' });
    var grade = h('select');
    [['M5 (1 : 5 : 10)',1,5,10],['M7.5 (1 : 4 : 8)',1,4,8],['M10 (1 : 3 : 6)',1,3,6],['M15 (1 : 2 : 4)',1,2,4],['M20 (1 : 1.5 : 3)',1,1.5,3],['M25 (1 : 1 : 2)',1,1,2]].forEach(function(g){ grade.appendChild(h('option',{value:g[1]+':'+g[2]+':'+g[3]},g[0])); });
    grade.value='1:1.5:3';
    box.appendChild(field('Wet volume of concrete (m\u00B3)', vol));
    box.appendChild(field('Concrete grade', grade));
    box.appendChild(btn('Calculate materials', function(){
      var v=parseFloat(vol.value); if(!(v>0)){ out.textContent='Please enter the volume.'; return; }
      var p=grade.value.split(':').map(Number), sum=p[0]+p[1]+p[2], dry=v*1.54;
      var cemM3=dry*p[0]/sum, cemKg=cemM3*1440, bags=cemKg/50;
      var sand=dry*p[1]/sum, agg=dry*p[2]/sum, water=cemKg*0.5;
      lines(out,['Dry volume: '+dry.toFixed(2)+' m\u00B3','Cement: '+bags.toFixed(1)+' bags ('+Math.ceil(bags)+' bags rounded up) \u00B7 '+cemKg.toFixed(0)+' kg','Sand: '+sand.toFixed(2)+' m\u00B3 ('+(sand*35.3147).toFixed(1)+' ft\u00B3)','Aggregate: '+agg.toFixed(2)+' m\u00B3 ('+(agg*35.3147).toFixed(1)+' ft\u00B3)','Water: about '+water.toFixed(0)+' litres (at water-cement ratio 0.5)','Note: quantities are estimates for nominal mixes — always confirm with your engineer.']);
    }));
  }
  function tBrick(box) {
    var out = res(box);
    var L=num({placeholder:'Wall length',step:'any',value:'10'}), H=num({placeholder:'Wall height',step:'any',value:'10'});
    var th=h('select'); [['4.5 inch (single brick)',4.5],['9 inch (double brick)',9]].forEach(function(o){ th.appendChild(h('option',{value:o[1]},o[0])); });
    var bs=h('select'); [['Standard 9 \u00D7 4.5 \u00D7 3 in',9,4.5,3],['Modular 7.6 \u00D7 3.6 \u00D7 2.4 in',7.6,3.6,2.4]].forEach(function(o){ bs.appendChild(h('option',{value:o[1]+','+o[2]+','+o[3]},o[0])); });
    box.appendChild(field('Wall length (ft)',L)); box.appendChild(field('Wall height (ft)',H)); box.appendChild(field('Wall thickness',th)); box.appendChild(field('Brick size',bs));
    box.appendChild(btn('Calculate bricks', function(){
      var l=parseFloat(L.value),ht=parseFloat(H.value); if(!(l>0&&ht>0)){ out.textContent='Please enter wall length and height.'; return; }
      var wallVol=l*ht*(parseFloat(th.value)/12), d=bs.value.split(',').map(Number), m=0.4;
      var perB=( (d[0]+m)*(d[1]+m)*(d[2]+m) )/1728, bricks=Math.ceil(wallVol/perB);
      var mortar=wallVol-(bricks*(d[0]*d[1]*d[2]/1728));
      lines(out,['Bricks needed: about '+bricks.toLocaleString(),'Mortar (wet): about '+mortar.toFixed(2)+' ft\u00B3','Tip: order 5–10% extra bricks for breakage and cuts.']);
    }));
  }
  function tConcreteVol(box) {
    var out = res(box);
    var L=num({placeholder:'Length',step:'any',value:'10'}), W=num({placeholder:'Width',step:'any',value:'10'}), T=num({placeholder:'Thickness / height',step:'any',value:'0.5'});
    var grade=h('select'); [['M15',6.34],['M20',8.06],['M25',11.09],['M10',4.44]].forEach(function(g){ grade.appendChild(h('option',{value:g[1]},g[0])); });
    box.appendChild(field('Length (ft)',L)); box.appendChild(field('Width (ft)',W)); box.appendChild(field('Thickness / height (ft)',T)); box.appendChild(field('Grade (for cement bags)',grade));
    box.appendChild(btn('Calculate volume', function(){
      var l=parseFloat(L.value),w=parseFloat(W.value),t=parseFloat(T.value); if(!(l>0&&w>0&&t>0)){ out.textContent='Please fill all three sizes.'; return; }
      var ft3=l*w*t, m3=ft3/35.3147, bags=m3*parseFloat(grade.value);
      lines(out,['Concrete volume: '+ft3.toFixed(2)+' ft\u00B3 = '+m3.toFixed(3)+' m\u00B3','Cement needed: about '+bags.toFixed(1)+' bags ('+Math.ceil(bags)+' rounded up)','Works for slabs, beams, columns and footings (rectangular shapes).']);
    }));
  }
  function tSteelWeight(box) {
    var out = res(box);
    var dia=h('select'); [6,8,10,12,16,20,25,32].forEach(function(d){ dia.appendChild(h('option',{value:d},d+' mm')); }); dia.value='12';
    var len=num({placeholder:'Length of one bar',step:'any',value:'12'}), qty=num({placeholder:'Number of bars',step:'1',value:'1'});
    box.appendChild(field('Bar diameter',dia)); box.appendChild(field('Length of one bar (m)',len)); box.appendChild(field('Number of bars',qty));
    box.appendChild(btn('Calculate weight', function(){
      var d=parseFloat(dia.value), l=parseFloat(len.value), q=parseFloat(qty.value)||1; if(!(l>0)){ out.textContent='Please enter the bar length.'; return; }
      var per=(d*d)/162, total=per*l*q;
      lines(out,['Weight per metre: '+per.toFixed(3)+' kg/m','One bar ('+l+' m): '+(per*l).toFixed(2)+' kg','Total for '+q+' bar(s): '+total.toFixed(2)+' kg']);
    }));
  }
  function tTiles(box) {
    var out = res(box);
    var L=num({placeholder:'Room length',step:'any',value:'12'}), W=num({placeholder:'Room width',step:'any',value:'10'});
    var ts=h('select'); [['12 \u00D7 12 inch',1,1,12],['18 \u00D7 18 inch',2.25,1.5,18],['24 \u00D7 24 inch',4,2,24],['24 \u00D7 12 inch',2,2,12]].forEach(function(o){ ts.appendChild(h('option',{value:o[1]+','+o[2]+','+o[3]},o[0])); }); var sk=num({placeholder:'Skirting height (inches) — optional',step:'any'});
    box.appendChild(field('Room length (ft)',L)); box.appendChild(field('Room width (ft)',W)); box.appendChild(field('Tile size',ts)); box.appendChild(field('Skirting height (inches, optional)',sk));
    box.appendChild(btn('Calculate tiles', function(){
      var l=parseFloat(L.value),w=parseFloat(W.value); if(!(l>0&&w>0)){ out.textContent='Please enter room length and width.'; return; }
      var area=l*w, td=ts.value.split(',').map(Number), per=td[0], n=Math.ceil(area/per), nw=Math.ceil(area*1.05/per);
      var tarr=['Floor area: '+area.toFixed(1)+' ft\u00B2','Tiles needed: '+n,'With 5% wastage: '+nw+' tiles — buy this many.']; var skh=parseFloat(sk.value); if(skh>0){ var per2=2*(l+w), pieces=Math.ceil(per2/td[1]), skt=Math.ceil(pieces*skh/td[2]); tarr.push('Skirting ('+skh+' in high): about '+skt+' extra tiles along the '+per2.toFixed(0)+' ft perimeter — usually cut from the same tiles.'); } lines(out,tarr);
    }));
  }
  function tOhmsLaw(box) {
    var out = res(box);
    var V=num({placeholder:'Voltage (V)',step:'any'}), I=num({placeholder:'Current (A)',step:'any'}), R=num({placeholder:'Resistance (\u03A9)',step:'any'}), P=num({placeholder:'Power (W)',step:'any'});
    box.appendChild(field('Voltage V (volts)',V)); box.appendChild(field('Current I (amps)',I)); box.appendChild(field('Resistance R (ohms)',R)); box.appendChild(field('Power P (watts)',P));
    box.appendChild(btn('Calculate', function(){
      var v=parseFloat(V.value),i=parseFloat(I.value),r=parseFloat(R.value),p=parseFloat(P.value);
      if(!isNaN(v)&&!isNaN(i)){ r=v/i; p=v*i; }
      else if(!isNaN(v)&&!isNaN(r)){ i=v/r; p=v*i; }
      else if(!isNaN(v)&&!isNaN(p)){ i=p/v; r=v/i; }
      else if(!isNaN(i)&&!isNaN(r)){ v=i*r; p=v*i; }
      else if(!isNaN(i)&&!isNaN(p)){ v=p/i; r=v/i; }
      else if(!isNaN(r)&&!isNaN(p)){ v=Math.sqrt(p*r); i=p/v; }
      else { out.textContent='Fill in any TWO values, then tap Calculate.'; return; }
      lines(out,['Voltage: '+v.toFixed(2)+' V','Current: '+i.toFixed(2)+' A','Resistance: '+r.toFixed(2)+' \u03A9','Power: '+p.toFixed(2)+' W']);
    }));
    out.textContent='Fill in any two values — the other two are calculated.';
    var lab = h('p', { style: 'margin:18px 0 4px;font-weight:700;color:#e9c883' }, 'Three-phase power \u2014 motors, AC units, three-phase loads');
    box.appendChild(lab);
    var KW = num({ placeholder: 'kW', step: 'any' }), AM = num({ placeholder: 'Amps', step: 'any' });
    var VT = num({ placeholder: 'Line voltage', step: 'any', value: '415' }), PF = num({ placeholder: 'Power factor', step: 'any', value: '0.8' });
    box.appendChild(field('Power (kW) \u2014 fill this OR amps', KW)); box.appendChild(field('Current (amps) \u2014 fill this OR kW', AM));
    box.appendChild(field('Line voltage (V)', VT)); box.appendChild(field('Power factor (0.1 \u2013 1)', PF));
    box.appendChild(btn('Calculate three-phase power', function () {
      var kw = parseFloat(KW.value), am = parseFloat(AM.value), vt = parseFloat(VT.value), pf = parseFloat(PF.value);
      if (!(vt > 0 && pf > 0 && pf <= 1)) { out.textContent = 'Enter the line voltage and a power factor between 0.1 and 1.'; return; }
      if (!(kw > 0) && !(am > 0)) { out.textContent = 'Fill in kW or amps (one of the two), then tap Calculate.'; return; }
      var r = TV.mech.threePhase(kw > 0 ? kw : null, am > 0 ? am : null, vt, pf);
      lines(out, ['Power: ' + r.kw.toFixed(2) + ' kW (' + Math.round(r.kw * 1000).toLocaleString('en-US') + ' W)', 'Apparent power: ' + r.kva.toFixed(2) + ' kVA', 'Horsepower: ' + r.hp.toFixed(2) + ' HP', 'Current: ' + r.amps.toFixed(1) + ' A at ' + vt + ' V three phase, PF ' + pf]);
    }));

  }
  function tVoltageDrop(box) {
    var out = res(box);
    var I = num({ placeholder: 'Current', step: 'any', value: '20' }), L = num({ placeholder: 'Cable length (one way)', step: 'any', value: '30' });
    var lU = selOf([['m', 'metres'], ['ft', 'feet']], 'm');
    var mat = selOf([['cu', 'Copper'], ['al', 'Aluminium']], 'cu');
    var sup = selOf([['230,1', '230 V single phase'], ['415,3', '415 V three phase'], ['400,3', '400 V three phase'], ['240,1', '240 V single phase'], ['120,1', '120 V single phase'], ['208,3', '208 V three phase']], '230,1');
    var lim = selOf([['5', '5% \u2014 power circuits (usual limit)'], ['3', '3% \u2014 lighting circuits']], '5');
    box.appendChild(field('Load current (A)', I)); box.appendChild(field('Cable length, one way', L)); box.appendChild(field('Length unit', lU));
    box.appendChild(field('Conductor material', mat)); box.appendChild(field('Supply', sup)); box.appendChild(field('Maximum allowed drop', lim));
    box.appendChild(btn('Find cable size', function () {
      var i = parseFloat(I.value), l = parseFloat(L.value);
      if (!(i > 0 && l > 0)) { out.textContent = 'Please enter the load current and cable length.'; return; }
      var lm = lU.value === 'ft' ? l * 0.3048 : l;
      var rho = mat.value === 'cu' ? TV.mech.RHO_CU : TV.mech.RHO_AL;
      var pv = sup.value.split(','), volts = +pv[0], three = pv[1] === '3', maxPct = parseFloat(lim.value);
      var limitV = volts * maxPct / 100;
      var rec = TV.mech.cableSizeFor(i, lm, rho, three, volts, maxPct);
      var arr = [];
      if (rec) {
        var d = TV.mech.cableDropV(i, lm, rec, rho, three);
        arr.push('Recommended cable: ' + rec + ' mm\u00B2 ' + (mat.value === 'cu' ? 'copper' : 'aluminium'));
        arr.push('Voltage drop: ' + d.toFixed(2) + ' V (' + (d / volts * 100).toFixed(2) + '%) \u2014 inside the ' + maxPct + '% limit (' + limitV.toFixed(1) + ' V)');
      } else {
        arr.push('Even a 300 mm\u00B2 cable drops more than ' + maxPct + '% on this run \u2014 split the load, shorten the run, or feed it at a higher voltage.');
      }
      arr.push('Exact conductor area needed: ' + TV.mech.cableAreaNeeded(i, lm, rho, three, volts, maxPct).toFixed(2) + ' mm\u00B2 \u2014 standard sizes round UP from there.');
      arr.push('Note: this sizes the cable by voltage drop. It must also carry the current safely \u2014 check the cable current rating for your installation method and match the breaker to it.');
      lines(out, arr);
      var S = TV.mech.CABLE_SIZES, ri = rec ? S.indexOf(rec) : S.length - 1;
      var lo = Math.max(0, ri - 1), hi = Math.min(S.length - 1, ri + 2), rows = [];
      for (var j = lo; j <= hi; j++) {
        var dv = TV.mech.cableDropV(i, lm, S[j], rho, three), pc = dv / volts * 100;
        rows.push([(rec && j === ri ? '\u2605 ' : '') + S[j] + ' mm\u00B2', dv.toFixed(2) + ' V', pc.toFixed(2) + '%', pc <= maxPct ? '\u2713 within ' + maxPct + '%' : '\u2717 over ' + maxPct + '%']);
      }
      out.appendChild(h('p', null, 'Standard sizes near the answer (\u2605 = recommended):'));
      tblRes(out, ['Cable size', 'Drop', 'Drop %', 'Check'], rows);
      out.appendChild(h('p', null, 'Basis: drop = ' + (three ? '\u221A3' : '2') + ' \u00D7 current \u00D7 one-way length \u00D7 resistivity \u00F7 conductor area, with resistivity at 20 \u00B0C (copper 0.0175, aluminium 0.0282 \u03A9\u00B7mm\u00B2/m). A cable running hot drops a little more.'));
    }));
  }
  function tPowerConvert(box) {
    var out = res(box);
    var kw=num({placeholder:'Power in kW',step:'any',value:'10'}), pf=num({placeholder:'Power factor',step:'any',value:'0.8'});
    box.appendChild(field('Power (kW)',kw)); box.appendChild(field('Power factor (0.1 – 1)',pf));
    box.appendChild(btn('Convert', function(){
      var k=parseFloat(kw.value), f=parseFloat(pf.value); if(!(k>0&&f>0&&f<=1)){ out.textContent='Enter kW and a power factor between 0.1 and 1.'; return; }
      var kva=k/f, hp=k*1.341, a1=k*1000/(230*f), a3=k*1000/(Math.sqrt(3)*415*f);
      lines(out,['kVA: '+kva.toFixed(2),'Horsepower: '+hp.toFixed(2)+' HP','Current at 230 V single phase: '+a1.toFixed(1)+' A','Current at 415 V three phase: '+a3.toFixed(1)+' A']);
    }));
  }
  function tTorque(box) {
    var out = res(box);
    var val=num({placeholder:'Value',step:'any',value:'100'});
    var un=h('select'); [['Newton metre (Nm)',1],['Pound-foot (lb-ft)',1.3558],['Kilogram metre (kg-m)',9.8067],['Inch-pound (in-lb)',0.113]].forEach(function(o){ un.appendChild(h('option',{value:o[1]},o[0])); });
    box.appendChild(field('Value',val)); box.appendChild(field('From unit',un));
    box.appendChild(btn('Convert', function(){
      var v=parseFloat(val.value); if(isNaN(v)){ out.textContent='Please enter a value.'; return; }
      var nm=v*parseFloat(un.value);
      lines(out,['Newton metres: '+nm.toFixed(2)+' Nm','Pound-feet: '+(nm/1.3558).toFixed(2)+' lb-ft','Kilogram metres: '+(nm/9.8067).toFixed(3)+' kg-m','Inch-pounds: '+(nm/0.113).toFixed(1)+' in-lb']);
    }));
  }

  function copyText(t, out, msg) {
    function done(){ if(out) out.textContent = msg || ('Copied: ' + t); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, done); else done();
  }
  function hexToRgb(hx) { hx = hx.replace('#',''); return [parseInt(hx.substr(0,2),16), parseInt(hx.substr(2,2),16), parseInt(hx.substr(4,2),16)]; }
  function rgbToHex(r,g,b) { function p(x){ x=Math.max(0,Math.min(255,Math.round(x))); return ('0'+x.toString(16)).slice(-2); } return '#'+p(r)+p(g)+p(b); }
  function hslToHex(h,s,l) { s/=100; l/=100; var k=function(n){ return (n+h/30)%12; }; var a=s*Math.min(l,1-l); var f=function(n){ return l-a*Math.max(-1,Math.min(k(n)-3,Math.min(9-k(n),1))); }; return rgbToHex(f(0)*255,f(8)*255,f(4)*255); }
  function tPalette(box) {
    var out = res(box);
    var scheme = h('select'); ['Analogous','Complementary','Monochrome','Pastel','Vibrant'].forEach(function(s){ scheme.appendChild(h('option',null,s)); });
    var strip = h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' });
    function gen() {
      var base = Math.floor(Math.random()*360), mode = scheme.value, cols = [];
      if (mode==='Analogous') { for (var i=0;i<5;i++) cols.push(hslToHex((base+i*24)%360, 65, 55)); }
      else if (mode==='Complementary') { cols=[hslToHex(base,65,55), hslToHex(base,65,70), hslToHex(base,65,40), hslToHex((base+180)%360,65,55), hslToHex((base+180)%360,65,70)]; }
      else if (mode==='Monochrome') { for (var j=0;j<5;j++) cols.push(hslToHex(base, 55, 25+j*14)); }
      else if (mode==='Pastel') { for (var k2=0;k2<5;k2++) cols.push(hslToHex((base+k2*42)%360, 60, 80)); }
      else { for (var m=0;m<5;m++) cols.push(hslToHex((base+m*72)%360, 80, 55)); }
      strip.innerHTML='';
      cols.forEach(function(c){ var d=h('div',{style:'flex:1;min-width:90px;height:96px;border-radius:12px;background:'+c+';color:#fff;display:flex;align-items:flex-end;justify-content:center;padding:6px;font-weight:700;font-size:12.5px;cursor:pointer;text-shadow:0 1px 3px rgba(0,0,0,.6)'}, c.toUpperCase()); d.title='Tap to copy'; d.addEventListener('click', function(){ copyText(c.toUpperCase(), out); }); strip.appendChild(d); });
      out.textContent='Tap any colour to copy its HEX code.';
    }
    box.appendChild(field('Palette style', scheme)); box.appendChild(strip);
    box.appendChild(btn('Generate palette', gen)); gen();
  }
  function tGradient(box) {
    var out = res(box);
    var c1 = h('input', { type: 'color', value: '#123a8f' }), c2 = h('input', { type: 'color', value: '#f3c969' });
    var ang = h('input', { type: 'range', min: '0', max: '360', value: '120' });
    var prev = h('div', { style: 'height:130px;border-radius:14px;border:1px solid rgba(255,255,255,.2)' });
    var code = h('p');
    function upd() { var css = 'linear-gradient(' + ang.value + 'deg, ' + c1.value + ', ' + c2.value + ')'; prev.style.background = css; code.textContent = 'background: ' + css + ';'; }
    [c1,c2,ang].forEach(function(el){ el.addEventListener('input', upd); });
    var row = h('div'); row.appendChild(field('Colour 1', c1)); row.appendChild(field('Colour 2', c2)); box.appendChild(row);
    box.appendChild(field('Angle (degrees)', ang)); box.appendChild(prev); box.appendChild(code);
    box.appendChild(btn('Copy CSS', function(){ copyText(code.textContent, out); })); upd();
  }
  function tContrast(box) {
    var out = res(box);
    var fg = h('input', { type: 'color', value: '#ffffff' }), bg = h('input', { type: 'color', value: '#123a8f' });
    function lum(rgb) { function f(c){ c/=255; return c<=0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); } return 0.2126*f(rgb[0]) + 0.7152*f(rgb[1]) + 0.0722*f(rgb[2]); }
    function upd() {
      var L1 = lum(hexToRgb(fg.value)), L2 = lum(hexToRgb(bg.value));
      var ratio = (Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
      function badge(name, ok) { return name + ': ' + (ok ? 'PASS \u2713' : 'FAIL \u2717'); }
      lines(out, ['Contrast ratio: ' + ratio.toFixed(2) + ' : 1', badge('WCAG AA — normal text (needs 4.5)', ratio>=4.5), badge('WCAG AA — large text (needs 3)', ratio>=3), badge('WCAG AAA — normal text (needs 7)', ratio>=7)]);
    }
    [fg,bg].forEach(function(el){ el.addEventListener('input', upd); });
    var row = h('div'); row.appendChild(field('Text colour', fg)); row.appendChild(field('Background colour', bg)); box.appendChild(row); upd();
  }
  function tAspect(box) {
    var out = res(box);
    var W = num({ placeholder: 'Width', step: 'any', value: '1920' }), H = num({ placeholder: 'Height', step: 'any', value: '1080' });
    var TW = num({ placeholder: 'New width', step: 'any', value: '1280' });
    box.appendChild(field('Original width', W)); box.appendChild(field('Original height', H)); box.appendChild(field('New width (to resize proportionally)', TW));
    box.appendChild(btn('Calculate ratio', function(){
      var w=parseFloat(W.value), hh=parseFloat(H.value), tw=parseFloat(TW.value);
      if(!(w>0&&hh>0)){ out.textContent='Please enter width and height.'; return; }
      function gcd(a,b){ return b ? gcd(b, a%b) : a; } var g = gcd(Math.round(w), Math.round(hh)) || 1;
      var msg = ['Aspect ratio: ' + (Math.round(w)/g) + ' : ' + (Math.round(hh)/g), 'Decimal: ' + (w/hh).toFixed(4)];
      if (tw>0) msg.push('At width ' + tw + ', the height should be ' + Math.round(tw*hh/w) + '.');
      lines(out, msg);
    }));
  }
  function tImgColorPicker(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'image/*' });
    var cv = h('canvas', { style: 'max-width:100%;border-radius:12px;cursor:crosshair;display:none' });
    var sw = h('div', { style: 'height:56px;border-radius:12px;border:1px solid rgba(255,255,255,.25);display:none' });
    file.addEventListener('change', function(){
      var f = file.files[0]; if (!f) return;
      var img = new Image();
      img.onload = function(){
        var scale = Math.min(1, 640/img.width); cv.width = Math.round(img.width*scale); cv.height = Math.round(img.height*scale);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); cv.style.display='block'; sw.style.display='block';
        out.textContent = 'Now tap anywhere on the image to pick its colour.'; URL.revokeObjectURL(img.src);
      };
      img.src = URL.createObjectURL(f);
    });
    cv.addEventListener('click', function(e){
      var r = cv.getBoundingClientRect(), x = Math.floor((e.clientX-r.left)*cv.width/r.width), y = Math.floor((e.clientY-r.top)*cv.height/r.height);
      var d = cv.getContext('2d').getImageData(x, y, 1, 1).data, hx = rgbToHex(d[0], d[1], d[2]);
      sw.style.background = hx; out.textContent = 'Colour: ' + hx.toUpperCase() + '  ·  RGB(' + d[0] + ', ' + d[1] + ', ' + d[2] + ') — tap the code result to copy.';
      copyText(hx.toUpperCase(), null);
    });
    box.appendChild(field('Choose an image', file)); box.appendChild(cv); box.appendChild(sw);
    out.textContent = 'Your image never leaves your device.';
  }
  function tLorem(box) {
    var out = res(box);
    var words = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'.split(' ');
    var kind = h('select'); ['Paragraphs','Sentences','Words'].forEach(function(s){ kind.appendChild(h('option',null,s)); });
    var cnt = num({ placeholder: 'How many', step: '1', value: '3' });
    box.appendChild(field('Type', kind)); box.appendChild(field('How many', cnt));
    function sentence(n) { var s=''; for (var i=0;i<n;i++) s += words[Math.floor(Math.random()*words.length)] + ' '; return s.trim().charAt(0).toUpperCase() + s.trim().slice(1) + '.'; }
    box.appendChild(btn('Generate', function(){
      var n = Math.max(1, Math.min(50, parseInt(cnt.value)||3)), res2 = '';
      if (kind.value==='Words') { var a=[]; for (var i=0;i<n;i++) a.push(words[Math.floor(Math.random()*words.length)]); res2 = a.join(' '); }
      else if (kind.value==='Sentences') { var b=[]; for (var j=0;j<n;j++) b.push(sentence(8+Math.floor(Math.random()*8))); res2 = b.join(' '); }
      else { var c=[]; for (var k=0;k<n;k++) { var s2=[]; for (var q=0;q<4;q++) s2.push(sentence(8+Math.floor(Math.random()*8))); c.push(s2.join(' ')); } res2 = c.join('\n\n'); }
      out.textContent = res2;
    }));
    box.appendChild(btn('Copy text', function(){ copyText(out.textContent, out, 'Text copied.'); }));
  }
  function tPxRem(box) {
    var out = res(box);
    var val = num({ placeholder: 'Value', step: 'any', value: '16' });
    var un = h('select'); [['Pixels (px)',1],['Rem (rem)',16],['Em (em)',16],['Points (pt)',1.3333],['Percent of 16px (%)',0.16]].forEach(function(o){ un.appendChild(h('option',{value:o[1]},o[0])); });
    box.appendChild(field('Value', val)); box.appendChild(field('From unit', un));
    box.appendChild(btn('Convert', function(){
      var v = parseFloat(val.value); if (isNaN(v)) { out.textContent='Please enter a value.'; return; }
      var px = v*parseFloat(un.value);
      lines(out, ['Pixels: ' + px.toFixed(2) + ' px', 'Rem / Em: ' + (px/16).toFixed(4) + ' rem', 'Points: ' + (px/1.3333).toFixed(2) + ' pt', 'Percent: ' + (px/16*100).toFixed(2) + ' %']);
    }));
    out.textContent = 'Base size is 16px, the web standard.';
  }
  function tShadow(box) {
    var out = res(box);
    var X = h('input', { type: 'range', min: '-60', max: '60', value: '8' }), Y = h('input', { type: 'range', min: '-60', max: '60', value: '12' }), BL = h('input', { type: 'range', min: '0', max: '100', value: '24' }), SP = h('input', { type: 'range', min: '-30', max: '60', value: '0' });
    var col = h('input', { type: 'color', value: '#000000' }), OP = h('input', { type: 'range', min: '0', max: '100', value: '35' });
    var prev = h('div', { style: 'height:120px;margin:14px;border-radius:16px;background:#fdfdfd' });
    var code = h('p');
    function upd() {
      var rgb = hexToRgb(col.value), css = X.value + 'px ' + Y.value + 'px ' + BL.value + 'px ' + SP.value + 'px rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + (OP.value/100) + ')';
      prev.style.boxShadow = css; code.textContent = 'box-shadow: ' + css + ';';
    }
    [X,Y,BL,SP,col,OP].forEach(function(el){ el.addEventListener('input', upd); });
    box.appendChild(field('Horizontal offset', X)); box.appendChild(field('Vertical offset', Y)); box.appendChild(field('Blur', BL)); box.appendChild(field('Spread', SP));
    var row = h('div'); row.appendChild(field('Shadow colour', col)); row.appendChild(field('Opacity', OP)); box.appendChild(row);
    box.appendChild(prev); box.appendChild(code);
    box.appendChild(btn('Copy CSS', function(){ copyText(code.textContent, out); })); upd();
  }

  function tUuid(box) {
    var out = res(box);
    function gen() {
      var arr = [];
      for (var i = 0; i < 5; i++) arr.push((crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c){ var r = Math.random()*16|0, v = c==='x' ? r : (r&0x3|0x8); return v.toString(16); })));
      lines(out, arr);
    }
    box.appendChild(btn('Generate 5 UUIDs', gen));
    box.appendChild(btn('Copy all', function(){ copyText(out.textContent.replace(/\n/g, '\n'), out, 'UUIDs copied.'); }));
    gen();
  }
  function tTimestamp(box) {
    var out = res(box);
    var ts = num({ placeholder: 'Unix timestamp (seconds)', step: '1' });
    var dE = dateEntry(), tE = timeEntry();
    box.appendChild(field('Unix timestamp (seconds)', ts));
    box.appendChild(btn('Convert timestamp to date', function(){
      var v = parseInt(ts.value); if (isNaN(v)) { out.textContent = 'Please enter a timestamp.'; return; }
      var d = new Date(v*1000);
      lines(out, ['Date: ' + d.toLocaleString(), 'UTC: ' + d.toUTCString()]);
    }));
    box.appendChild(field('Pick a date (day / month / year)', dE));
    box.appendChild(field('Pick a time', tE));
    box.appendChild(btn('Convert date to timestamp', function(){
      if (!dE.value) { out.textContent = 'Please enter a full date.'; return; }
      var iso = dE.value + 'T' + (tE.value || '00:00');
      lines(out, ['Unix timestamp: ' + Math.floor(new Date(iso).getTime()/1000) + ' seconds']);
    }));
    box.appendChild(btn('Current timestamp now', function(){
      lines(out, ['Now: ' + Math.floor(Date.now()/1000) + '  ·  ' + new Date().toLocaleString()]);
    }));
  }
  function tResume(box) {
    var out = res(box);
    var LSKEY = 'gearqo-resume-builder-v1';
    var SWATCHES = ['#0f2a52', '#0e7c86', '#7a1f2b', '#1e6b3a', '#5b2a86', '#8a6d1f'];
    var TEMPLATES = [['executive', 'Executive'], ['minimal', 'Minimal'], ['modern', 'Modern']];
    function blankExp() { return { role: '', company: '', start: '', end: '', desc: '' }; }
    function blankEdu() { return { qual: '', inst: '', year: '', desc: '' }; }
    var state = { name: '', title: '', email: '', phone: '', location: '', web: '', summary: '', skills: '', langs: '', photo: '', template: 'executive', accent: '#0f2a52', exp: [blankExp()], edu: [blankEdu()] };
    try {
      var saved = JSON.parse(localStorage.getItem(LSKEY) || 'null');
      if (saved && typeof saved === 'object') {
        ['name', 'title', 'email', 'phone', 'location', 'web', 'summary', 'skills', 'langs', 'photo', 'template', 'accent'].forEach(function (k) { if (typeof saved[k] === 'string') state[k] = saved[k]; });
        if (Array.isArray(saved.exp)) state.exp = saved.exp;
        if (Array.isArray(saved.edu)) state.edu = saved.edu;
      }
    } catch (e) {}
    if (state.template !== 'executive' && state.template !== 'minimal' && state.template !== 'modern') state.template = 'executive';
    if (!state.exp.length) state.exp = [blankExp()];
    if (!state.edu.length) state.edu = [blankEdu()];

    function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
    function listOf(s) { return String(s || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
    function contactParts(d) { return [d.email, d.phone, d.location, d.web].map(function (x) { return (x || '').trim(); }).filter(Boolean); }
    function datesOf(e) { var a = (e.start || '').trim(), b = (e.end || '').trim(); return a && b ? a + ' \u2013 ' + b : (a || b); }
    function expFilled(e) { return ((e.role || '') + (e.company || '') + (e.start || '') + (e.end || '') + (e.desc || '')).trim().length > 0; }
    function eduFilled(e) { return ((e.qual || '') + (e.inst || '') + (e.year || '') + (e.desc || '')).trim().length > 0; }
    function hasContent(d) {
      if ((d.name + d.title + d.summary + d.skills + d.langs).trim()) return true;
      if (contactParts(d).length) return true;
      return d.exp.some(expFilled) || d.edu.some(eduFilled);
    }
    function descHTML(desc, color) {
      var lines = String(desc || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      if (!lines.length) return '';
      if (lines.length === 1) return '<p style="margin:0.9cqw 0 0;font-size:1.92cqw;line-height:1.55;color:' + color + '">' + esc(lines[0].replace(/^[•\-*]\s*/, '')) + '</p>';
      var s = '<ul style="margin:0.9cqw 0 0;padding:0;list-style:none">';
      lines.forEach(function (l) { s += '<li style="font-size:1.92cqw;line-height:1.55;color:' + color + ';padding-left:2.8cqw;text-indent:-2.8cqw">•&ensp;' + esc(l.replace(/^[•\-*]\s*/, '')) + '</li>'; });
      return s + '</ul>';
    }

    /* ----- sheet renderers (sizes in cqw: 100cqw = A4 width) ----- */
    function sheetExecutive(d) {
      var A = d.accent, GOLD = '#c9a227';
      var s = '<div style="background:#ffffff;color:#1d2733;font-family:Georgia,\'Times New Roman\',serif;width:100%;height:100%;box-sizing:border-box;padding:0 7cqw 6.5cqw">';
      s += '<div style="background:' + A + ';margin:0 -7cqw;padding:5.4cqw 7cqw 4.6cqw">';
      s += '<div style="display:flex;justify-content:space-between;align-items:center;gap:4cqw"><div style="min-width:0">';
      s += '<div style="font-size:4.5cqw;line-height:1.15;color:#ffffff;font-weight:700;letter-spacing:0.03em">' + (d.name.trim() ? esc(d.name) : '<span style="opacity:0.55">Your Name</span>') + '</div>';
      if (d.title.trim()) s += '<div style="font-size:2.1cqw;color:#e9c883;margin-top:1.3cqw;letter-spacing:0.22em;text-transform:uppercase;font-family:Arial,sans-serif;font-weight:700">' + esc(d.title) + '</div>';
      var cp = contactParts(d);
      if (cp.length) s += '<div style="font-size:1.8cqw;color:rgba(255,255,255,0.88);margin-top:1.9cqw;font-family:Arial,sans-serif">' + cp.map(esc).join('&nbsp;&nbsp;·&nbsp;&nbsp;') + '</div>';
      s += '</div>';
      if (d.photo) s += '<img src="' + esc(d.photo) + '" alt="" style="width:16.5cqw;height:16.5cqw;object-fit:cover;border-radius:50%;border:0.55cqw solid ' + GOLD + ';flex:none">';
      s += '</div></div>';
      function head(t) { return '<div style="font-size:2.2cqw;letter-spacing:0.18em;text-transform:uppercase;color:' + A + ';border-bottom:0.32cqw solid ' + GOLD + ';padding-bottom:0.9cqw;margin:4.4cqw 0 2.2cqw;font-weight:700">' + t + '</div>'; }
      if (d.summary.trim()) s += head('Profile') + '<p style="margin:0;font-size:1.95cqw;line-height:1.6">' + esc(d.summary).replace(/\n/g, '<br>') + '</p>';
      var exps = d.exp.filter(expFilled);
      if (exps.length) {
        s += head('Experience');
        exps.forEach(function (e) {
          s += '<div style="margin-bottom:3.2cqw"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:3cqw"><span style="font-size:2.1cqw;font-weight:700">' + esc(e.role) + '</span><span style="font-size:1.75cqw;color:#5c6a7a;white-space:nowrap;font-family:Arial,sans-serif">' + esc(datesOf(e)) + '</span></div>';
          if ((e.company || '').trim()) s += '<div style="font-size:1.95cqw;color:' + A + ';font-style:italic;margin-top:0.4cqw">' + esc(e.company) + '</div>';
          s += descHTML(e.desc, '#2a3644') + '</div>';
        });
      }
      var edus = d.edu.filter(eduFilled);
      if (edus.length) {
        s += head('Education');
        edus.forEach(function (e) {
          s += '<div style="margin-bottom:2.6cqw"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:3cqw"><span style="font-size:2.05cqw;font-weight:700">' + esc(e.qual) + '</span><span style="font-size:1.75cqw;color:#5c6a7a;white-space:nowrap;font-family:Arial,sans-serif">' + esc(e.year) + '</span></div>';
          if ((e.inst || '').trim()) s += '<div style="font-size:1.95cqw;font-style:italic;color:#2a3644;margin-top:0.4cqw">' + esc(e.inst) + '</div>';
          s += descHTML(e.desc, '#2a3644') + '</div>';
        });
      }
      var sk = listOf(d.skills);
      if (sk.length) s += head('Skills') + '<p style="margin:0;font-size:1.95cqw;line-height:1.65">' + sk.map(esc).join('&nbsp;&nbsp;·&nbsp;&nbsp;') + '</p>';
      var lg = listOf(d.langs);
      if (lg.length) s += head('Languages') + '<p style="margin:0;font-size:1.95cqw;line-height:1.65">' + lg.map(esc).join(', ') + '</p>';
      if (!hasContent(d)) s += '<p style="margin-top:6cqw;font-size:1.95cqw;color:#98a4b3;font-family:Arial,sans-serif;text-align:center">Your resume will appear here as you type.</p>';
      return s + '</div>';
    }
    function sheetMinimal(d) {
      var A = d.accent;
      var s = '<div style="background:#ffffff;color:#14181d;font-family:Arial,Helvetica,sans-serif;width:100%;height:100%;box-sizing:border-box;padding:6.5cqw 7cqw">';
      s += '<div style="font-size:4.4cqw;line-height:1.15;font-weight:700;letter-spacing:-0.01em">' + (d.name.trim() ? esc(d.name) : '<span style="color:#a7b0ba">Your Name</span>') + '</div>';
      if (d.title.trim()) s += '<div style="font-size:2.05cqw;color:#4a5560;margin-top:1.1cqw">' + esc(d.title) + '</div>';
      var cp = contactParts(d);
      s += '<div style="font-size:1.8cqw;color:#55606b;padding:2.2cqw 0 2.6cqw;border-bottom:0.3cqw solid ' + A + '">' + (cp.length ? cp.map(esc).join('&nbsp;&nbsp;·&nbsp;&nbsp;') : '&nbsp;') + '</div>';
      function head(t) { return '<div style="font-size:1.95cqw;letter-spacing:0.22em;text-transform:uppercase;font-weight:700;color:#14181d;border-bottom:0.14cqw solid #e2e6ea;padding-bottom:0.8cqw;margin:4.2cqw 0 2.1cqw">' + t + '</div>'; }
      if (d.summary.trim()) s += head('Profile') + '<p style="margin:0;font-size:1.95cqw;line-height:1.6;color:#232a31">' + esc(d.summary).replace(/\n/g, '<br>') + '</p>';
      var exps = d.exp.filter(expFilled);
      if (exps.length) {
        s += head('Experience');
        exps.forEach(function (e) {
          s += '<div style="margin-bottom:3cqw"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:3cqw"><span style="font-size:2.05cqw;font-weight:700">' + esc(e.role) + '</span><span style="font-size:1.75cqw;color:#6a7683;white-space:nowrap">' + esc(datesOf(e)) + '</span></div>';
          if ((e.company || '').trim()) s += '<div style="font-size:1.95cqw;color:#3c4652;margin-top:0.4cqw">' + esc(e.company) + '</div>';
          s += descHTML(e.desc, '#232a31') + '</div>';
        });
      }
      var edus = d.edu.filter(eduFilled);
      if (edus.length) {
        s += head('Education');
        edus.forEach(function (e) {
          s += '<div style="margin-bottom:2.6cqw"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:3cqw"><span style="font-size:2cqw;font-weight:700">' + esc(e.qual) + '</span><span style="font-size:1.75cqw;color:#6a7683;white-space:nowrap">' + esc(e.year) + '</span></div>';
          if ((e.inst || '').trim()) s += '<div style="font-size:1.95cqw;color:#3c4652;margin-top:0.4cqw">' + esc(e.inst) + '</div>';
          s += descHTML(e.desc, '#232a31') + '</div>';
        });
      }
      var sk = listOf(d.skills);
      if (sk.length) s += head('Skills') + '<p style="margin:0;font-size:1.95cqw;line-height:1.65;color:#232a31">' + sk.map(esc).join(', ') + '</p>';
      var lg = listOf(d.langs);
      if (lg.length) s += head('Languages') + '<p style="margin:0;font-size:1.95cqw;line-height:1.65;color:#232a31">' + lg.map(esc).join(', ') + '</p>';
      if (!hasContent(d)) s += '<p style="margin-top:6cqw;font-size:1.95cqw;color:#a7b0ba;text-align:center">Your resume will appear here as you type.</p>';
      return s + '</div>';
    }
    function sheetModern(d) {
      var A = d.accent;
      var s = '<div style="background:#ffffff;color:#1c2733;font-family:\'Segoe UI\',Arial,sans-serif;width:100%;height:100%;box-sizing:border-box;display:flex">';
      var cp = contactParts(d);
      var sk = listOf(d.skills);
      var lg = listOf(d.langs);
      s += '<div style="width:30%;background:' + A + ';color:#ffffff;padding:6cqw 3.4cqw;box-sizing:border-box">';
      function sideHead(t, first) { return '<div style="font-size:1.95cqw;letter-spacing:0.16em;text-transform:uppercase;font-weight:700;border-bottom:0.25cqw solid rgba(255,255,255,0.45);padding-bottom:0.9cqw;margin:' + (first ? '0' : '4.6cqw') + ' 0 2.1cqw">' + t + '</div>'; }
      if (d.photo) s += '<img src="' + esc(d.photo) + '" alt="" style="width:15cqw;height:15cqw;border-radius:50%;object-fit:cover;display:block;margin:0 auto 3.6cqw;border:0.5cqw solid rgba(255,255,255,0.55)">';
      s += sideHead('Contact', true);
      if (cp.length) cp.forEach(function (p) { s += '<div style="font-size:1.78cqw;line-height:1.5;margin-bottom:1.1cqw;overflow-wrap:anywhere">' + esc(p) + '</div>'; });
      else s += '<div style="font-size:1.78cqw;color:rgba(255,255,255,0.6)">Your details will appear here.</div>';
      if (sk.length) {
        s += sideHead('Skills', false) + '<div>';
        sk.forEach(function (x) { s += '<span style="display:inline-block;background:rgba(255,255,255,0.16);border-radius:99px;padding:0.7cqw 1.9cqw;margin:0 1cqw 1.2cqw 0;font-size:1.72cqw">' + esc(x) + '</span>'; });
        s += '</div>';
      }
      if (lg.length) {
        s += sideHead('Languages', false);
        lg.forEach(function (x) { s += '<div style="font-size:1.85cqw;line-height:1.5;margin-bottom:0.8cqw">' + esc(x) + '</div>'; });
      }
      s += '</div>';
      s += '<div style="flex:1;padding:6cqw 5.2cqw;box-sizing:border-box;min-width:0">';
      s += '<div style="font-size:4.1cqw;line-height:1.15;font-weight:700;color:#152030">' + (d.name.trim() ? esc(d.name) : '<span style="color:#a7b0ba">Your Name</span>') + '</div>';
      if (d.title.trim()) s += '<div style="font-size:2.1cqw;color:' + A + ';margin-top:1.1cqw;font-weight:600">' + esc(d.title) + '</div>';
      function head(t) { return '<div style="font-size:2.05cqw;letter-spacing:0.14em;text-transform:uppercase;font-weight:700;color:' + A + ';border-bottom:0.28cqw solid ' + A + ';padding-bottom:0.8cqw;margin:4.2cqw 0 2.1cqw">' + t + '</div>'; }
      if (d.summary.trim()) s += head('Profile') + '<p style="margin:0;font-size:1.95cqw;line-height:1.6">' + esc(d.summary).replace(/\n/g, '<br>') + '</p>';
      var exps = d.exp.filter(expFilled);
      if (exps.length) {
        s += head('Experience');
        exps.forEach(function (e) {
          s += '<div style="margin-bottom:3cqw"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:3cqw"><span style="font-size:2.05cqw;font-weight:700">' + esc(e.role) + '</span><span style="font-size:1.72cqw;color:#5c6a7a;white-space:nowrap">' + esc(datesOf(e)) + '</span></div>';
          if ((e.company || '').trim()) s += '<div style="font-size:1.95cqw;color:' + A + ';margin-top:0.4cqw;font-weight:600">' + esc(e.company) + '</div>';
          s += descHTML(e.desc, '#2a3644') + '</div>';
        });
      }
      var edus = d.edu.filter(eduFilled);
      if (edus.length) {
        s += head('Education');
        edus.forEach(function (e) {
          s += '<div style="margin-bottom:2.6cqw"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:3cqw"><span style="font-size:2cqw;font-weight:700">' + esc(e.qual) + '</span><span style="font-size:1.72cqw;color:#5c6a7a;white-space:nowrap">' + esc(e.year) + '</span></div>';
          if ((e.inst || '').trim()) s += '<div style="font-size:1.95cqw;color:#2a3644;margin-top:0.4cqw">' + esc(e.inst) + '</div>';
          s += descHTML(e.desc, '#2a3644') + '</div>';
        });
      }
      if (!hasContent(d)) s += '<p style="margin-top:6cqw;font-size:1.95cqw;color:#98a4b3;text-align:center">Your resume will appear here as you type.</p>';
      return s + '</div></div>';
    }
    function sheetHTML(d) { return d.template === 'minimal' ? sheetMinimal(d) : d.template === 'modern' ? sheetModern(d) : sheetExecutive(d); }

    /* ----- sample library (every person below is fictional) ----- */
    var SAMPLES = [
      { job: 'Sales Executive', accent: '#0f2a52', data: { name: 'Mohammed Rizwan', title: 'Sales Executive', email: 'mohammed.rizwan@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Energetic sales executive with 5 years of B2B and retail sales experience in the UAE. Consistently exceeded monthly targets by building repeat business with corporate clients and following up every lead the same day.', skills: 'B2B Sales, Negotiation, CRM (Salesforce), Lead Generation, Client Retention, MS Excel, Cold Calling, Quotation Preparation', langs: 'English, Arabic, Hindi', exp: [ { role: 'Sales Executive', company: 'Gulf Star Trading LLC, Dubai', start: 'Mar 2022', end: 'Present', desc: 'Exceeded monthly sales target by an average of 18% over two years\nGrew the corporate client base from 40 to 95 accounts\nPrepared quotations and followed up leads within 24 hours' }, { role: 'Sales Representative', company: 'City Electronics, Sharjah', start: 'Jun 2020', end: 'Feb 2022', desc: 'Sold home appliances and electronics to walk-in and phone customers\nHandled billing, delivery scheduling and after-sales follow-up' } ], edu: [ { qual: 'BBA \u2014 Marketing', inst: 'University of Kerala', year: '2020', desc: '' } ] } },
      { job: 'Driver', accent: '#1e6b3a', data: { name: 'Rajesh Kumar', title: 'Light Vehicle Driver', email: 'rajesh.kumar@example.com', phone: '+971 5X XXX XXX XXXX', location: 'Abu Dhabi, UAE', web: '', summary: 'Reliable light vehicle driver with 8 years of driving experience across the UAE and a clean record. Holds a valid UAE driving licence (Category 3) and knows all major routes in Abu Dhabi, Dubai and Sharjah.', skills: 'UAE Driving Licence (Cat. 3), Route Planning, Google Maps & GPS, Vehicle Inspection, Safe Driving, Time Management, Delivery Documentation', langs: 'English, Hindi, Malayalam', exp: [ { role: 'Company Driver', company: 'Al Noor Facilities Management, Abu Dhabi', start: 'Jan 2021', end: 'Present', desc: 'Transport staff and documents between 6 company sites daily\nKeep the vehicle clean, fuelled and serviced on schedule\nZero accidents or fines in 4 years' }, { role: 'Delivery Driver', company: 'Quick Cart Logistics, Dubai', start: 'Apr 2018', end: 'Dec 2020', desc: 'Completed 40\u201360 parcel deliveries per day across Dubai\nCollected cash on delivery and reconciled payments daily' } ], edu: [ { qual: 'Higher Secondary Certificate', inst: 'Govt. Higher Secondary School, Palakkad', year: '2015', desc: '' } ] } },
      { job: 'Nurse', accent: '#0e7c86', data: { name: 'Priya Nair', title: 'Registered Nurse', email: 'priya.nair@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Compassionate registered nurse with 6 years of experience in medical-surgical and emergency wards. DHA licensed, calm under pressure, and known for clear communication with patients and families.', skills: 'Patient Assessment, IV Cannulation, Medication Administration, Wound Care, Infection Control, EMR Documentation, BLS & ACLS, Triage', langs: 'English, Malayalam, Hindi, Arabic (basic)', exp: [ { role: 'Staff Nurse \u2014 Medical Ward', company: 'MediCare Hospital, Dubai', start: 'Feb 2022', end: 'Present', desc: 'Care for up to 8 patients per shift on a 30-bed medical ward\nAdminister medication and IV therapy following the five rights\nTrain and mentor 4 junior nurses and nursing students' }, { role: 'Staff Nurse \u2014 Emergency', company: 'City General Hospital, Kochi', start: 'Jul 2019', end: 'Jan 2022', desc: 'Triaged emergency patients and assisted in resuscitation\nMonitored critical patients and reported changes promptly' } ], edu: [ { qual: 'B.Sc Nursing', inst: 'Rajiv Gandhi University of Health Sciences', year: '2019', desc: '' }, { qual: 'DHA Licence \u2014 Registered Nurse', inst: 'Dubai Health Authority', year: '2022', desc: '' } ] } },
      { job: 'Caregiver', accent: '#7a1f2b', data: { name: 'Maria Clara Santos', title: 'Caregiver / Home Care Assistant', email: 'maria.santos@example.com', phone: '+971 5X XXX XXXX', location: 'Sharjah, UAE', web: '', summary: 'Warm and patient caregiver with 4 years of experience supporting elderly clients and people of determination at home. Trained in first aid, safe mobility assistance and dementia care.', skills: 'Elderly Care, Personal Care & Hygiene, Mobility Assistance, Medication Reminders, Meal Preparation, Dementia Care, First Aid, Vital Signs Monitoring', langs: 'English, Tagalog, Arabic (basic)', exp: [ { role: 'Home Caregiver', company: 'Private Family, Sharjah', start: 'May 2022', end: 'Present', desc: 'Provide daily care for an elderly client with limited mobility\nAssist with bathing, dressing, meals and medication reminders\nAccompany the client to hospital appointments and walks' }, { role: 'Caregiver', company: 'Sunshine Home Care, Manila', start: 'Jan 2020', end: 'Apr 2022', desc: 'Cared for 3 elderly clients on rotating shifts\nRecorded vital signs and reported changes to the family nurse' } ], edu: [ { qual: 'Caregiving NC II Certificate', inst: 'TESDA, Philippines', year: '2019', desc: '' }, { qual: 'First Aid & CPR Certificate', inst: 'Philippine Red Cross', year: '2020', desc: '' } ] } },
      { job: 'Software Developer', accent: '#5b2a86', data: { name: 'Arjun Mehta', title: 'Full-Stack Software Developer', email: 'arjun.mehta@example.com', phone: '+91 98XXX XXXXX', location: 'Bengaluru, India', web: 'github.com/arjunmehta-sample', summary: 'Full-stack developer with 4 years of experience building web applications with React, Node.js and PostgreSQL. Shipped products used by 50,000+ users and enjoy turning business requirements into clean, tested code.', skills: 'JavaScript, TypeScript, React, Node.js, PostgreSQL, REST APIs, Git, Docker, AWS, Unit Testing', langs: 'English, Hindi', exp: [ { role: 'Software Developer', company: 'TechNest Solutions, Bengaluru', start: 'Jun 2022', end: 'Present', desc: 'Built a customer portal in React and Node.js serving 50,000 users\nCut page load time by 45% through caching and query optimisation\nMentor 2 junior developers and review pull requests daily' }, { role: 'Junior Developer', company: 'WebCraft Studio, Pune', start: 'Jul 2021', end: 'May 2022', desc: 'Developed responsive websites and REST API integrations\nFixed bugs and wrote unit tests, raising coverage to 80%' } ], edu: [ { qual: 'B.E. \u2014 Computer Science', inst: 'Visvesvaraya Technological University', year: '2021', desc: '' } ] } },
      { job: 'Data Entry Operator', accent: '#8a6d1f', data: { name: 'Fatima Zahra', title: 'Data Entry Operator', email: 'fatima.zahra@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Fast and accurate data entry operator with a typing speed of 55 WPM and 3 years of experience in logistics and retail data processing. Trusted with confidential records and high-volume daily targets.', skills: 'Typing 55 WPM, MS Excel (VLOOKUP, Pivot Tables), Data Verification, ERP Data Entry, Document Scanning, Record Management, Attention to Detail', langs: 'English, Arabic, Urdu', exp: [ { role: 'Data Entry Operator', company: 'Swiftline Logistics, Dubai', start: 'Feb 2023', end: 'Present', desc: 'Process 300+ shipment records daily with 99.8% accuracy\nVerify invoices against purchase orders and flag mismatches\nMaintain the customer database and clean duplicate records' }, { role: 'Data Entry Clerk', company: 'Retail Point LLC, Dubai', start: 'Jan 2021', end: 'Jan 2023', desc: 'Entered stock, sales and supplier data into the ERP system\nPrepared daily sales reports for the store manager' } ], edu: [ { qual: 'Diploma in Computer Applications', inst: 'National Institute of Technology, Lahore', year: '2020', desc: '' } ] } },
      { job: 'Accountant', accent: '#0f2a52', data: { name: 'Ahmed Hassan', title: 'Accountant', email: 'ahmed.hassan@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Detail-oriented accountant with 6 years of experience in accounts payable/receivable, VAT filing and payroll for trading and contracting companies in the UAE. Advanced user of Tally Prime, QuickBooks and Excel.', skills: 'Accounts Payable & Receivable, VAT Filing (UAE), Tally Prime, QuickBooks, Bank Reconciliation, Payroll (WPS), Financial Reporting, MS Excel', langs: 'English, Arabic, Hindi', exp: [ { role: 'Accountant', company: 'Al Safa Building Materials Trading, Dubai', start: 'Apr 2021', end: 'Present', desc: 'Manage full accounts for a company with AED 12M annual turnover\nFile quarterly VAT returns with zero penalties to date\nProcess monthly payroll for 45 staff through WPS' }, { role: 'Assistant Accountant', company: 'Nile Textiles, Cairo', start: 'Jun 2019', end: 'Mar 2021', desc: 'Recorded daily transactions and supplier invoices\nAssisted with month-end closing and audit preparation' } ], edu: [ { qual: 'B.Com \u2014 Accounting & Finance', inst: 'Cairo University', year: '2019', desc: '' }, { qual: 'ACCA (Part-Qualified)', inst: 'ACCA', year: '2023', desc: '' } ] } },
      { job: 'Chef', accent: '#7a1f2b', data: { name: 'Suresh Thapa', title: 'Chef de Partie', email: 'suresh.thapa@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Passionate chef de partie with 7 years of experience in hotel and restaurant kitchens across the Gulf. Specialised in continental and tandoor sections, with strong HACCP knowledge and a calm hand during busy services.', skills: 'Continental Cuisine, Tandoor & Grill, HACCP & Food Safety, Menu Planning, Stock Control, Kitchen Team Training, Plating & Presentation', langs: 'English, Hindi, Nepali', exp: [ { role: 'Chef de Partie', company: 'The Palm Grove Hotel, Dubai', start: 'Mar 2022', end: 'Present', desc: 'Run the grill section for a 180-cover restaurant\nTrain and supervise 3 commis chefs\nReduced section food waste by 20% through better prep planning' }, { role: 'Commis Chef', company: 'Spice Route Restaurant, Doha', start: 'Aug 2019', end: 'Feb 2022', desc: 'Prepared tandoor breads, kebabs and curries to order\nMaintained hygiene records and cleaning schedules' } ], edu: [ { qual: 'Diploma in Culinary Arts', inst: 'Kathmandu Culinary Institute', year: '2018', desc: '' }, { qual: 'Food Safety Level 3 (HACCP)', inst: 'Dubai Municipality Approved Trainer', year: '2022', desc: '' } ] } },
      { job: 'Waiter', accent: '#0e7c86', data: { name: 'John Mwangi', title: 'Waiter / Food & Beverage Server', email: 'john.mwangi@example.com', phone: '+971 5X XXX XXXX', location: 'Abu Dhabi, UAE', web: '', summary: 'Friendly and attentive waiter with 4 years of experience in hotels and casual dining. Known for remembering regular guests, handling busy sections smoothly and keeping service standards high.', skills: 'Guest Service, Order Taking (POS), Food & Beverage Knowledge, Upselling, Table Setup, Cash & Card Handling, Complaint Handling', langs: 'English, Swahili, Arabic (basic)', exp: [ { role: 'Waiter', company: 'Sahara Sands Hotel, Abu Dhabi', start: 'Jan 2023', end: 'Present', desc: 'Serve a section of 8 tables in an all-day dining restaurant\nAchieved 95%+ guest satisfaction scores for 6 straight months\nTrain new waiters on service sequence and POS use' }, { role: 'Waiter', company: 'Savanna Grill, Nairobi', start: 'Jun 2021', end: 'Dec 2022', desc: 'Took orders, served food and processed payments\nAssisted with banquets and events for up to 200 guests' } ], edu: [ { qual: 'Certificate in Food & Beverage Service', inst: 'Kenya Utalii College', year: '2021', desc: '' } ] } },
      { job: 'Teacher', accent: '#1e6b3a', data: { name: 'Sarah Thomas', title: 'Primary School Teacher', email: 'sarah.thomas@example.com', phone: '+971 5X XXX XXXX', location: 'Sharjah, UAE', web: '', summary: 'Dedicated primary teacher with 6 years of experience in British-curriculum schools. Create engaging, inclusive lessons and build strong relationships with students and parents.', skills: 'Lesson Planning, Classroom Management, Phonics & Literacy, Differentiated Learning, Student Assessment, Parent Communication, Smart Board & EdTech', langs: 'English, Malayalam, Hindi', exp: [ { role: 'Class Teacher \u2014 Year 3', company: 'Bright Future School, Sharjah', start: 'Sep 2021', end: 'Present', desc: 'Teach a class of 26 students across English, maths and science\nRaised average reading levels by 1.5 bands in one academic year\nLead the school\u2019s reading club and annual book fair' }, { role: 'Assistant Teacher', company: 'Little Scholars School, Kochi', start: 'Jun 2019', end: 'Aug 2021', desc: 'Supported lead teachers in KG and primary classes\nPrepared teaching aids and supervised activities' } ], edu: [ { qual: 'B.Ed \u2014 Bachelor of Education', inst: 'Mahatma Gandhi University', year: '2019', desc: '' }, { qual: 'B.A. \u2014 English Literature', inst: 'Mahatma Gandhi University', year: '2017', desc: '' } ] } },
      { job: 'Mechanical Engineer (MEP)', accent: '#0f2a52', data: { name: 'Imran Sheikh', title: 'Mechanical Engineer \u2014 MEP', email: 'imran.sheikh@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Mechanical engineer with 6 years of MEP experience on residential and commercial projects in the UAE. Skilled in HVAC design review, site supervision and coordination with consultants and authorities.', skills: 'HVAC Systems, Plumbing & Drainage, AutoCAD, Revit MEP (basic), Site Supervision, Material Submittals, DEWA & Civil Defence Approvals, Quantity Take-Off', langs: 'English, Urdu, Hindi, Arabic (basic)', exp: [ { role: 'Mechanical Engineer (MEP)', company: 'BuildRight Contracting LLC, Dubai', start: 'Feb 2021', end: 'Present', desc: 'Supervise MEP works on two G+12 residential projects\nReview shop drawings and material submittals for consultant approval\nCoordinate with electrical and civil teams to avoid clashes' }, { role: 'Site Engineer', company: 'PakBuild Engineers, Lahore', start: 'Jul 2019', end: 'Jan 2021', desc: 'Supervised plumbing and firefighting installation on site\nPrepared daily progress reports and measurement sheets' } ], edu: [ { qual: 'B.Sc \u2014 Mechanical Engineering', inst: 'University of Engineering & Technology, Lahore', year: '2019', desc: '' } ] } },
      { job: 'Electrician', accent: '#8a6d1f', data: { name: 'Deepak Sharma', title: 'Electrician', email: 'deepak.sharma@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Skilled electrician with 7 years of experience in building wiring, DB dressing, fault finding and maintenance for residential and commercial projects. Works safely to DEWA standards and reads drawings confidently.', skills: 'Building Wiring, DB Dressing & Termination, Fault Finding, Cable Laying & Glanding, Lighting Installation, Preventive Maintenance, Drawing Reading, Safety Compliance', langs: 'English, Hindi, Nepali', exp: [ { role: 'Electrician', company: 'VoltEdge Electromechanical, Dubai', start: 'Apr 2020', end: 'Present', desc: 'Install wiring, DBs and lighting on villa and warehouse projects\nLocate and repair faults in existing installations\nTest circuits and complete handover checklists' }, { role: 'Electrician Helper', company: 'Sharma Electrical Works, Kathmandu', start: 'Jun 2018', end: 'Mar 2020', desc: 'Assisted senior electricians with conduit and wiring work\nHandled tools, materials and site housekeeping' } ], edu: [ { qual: 'ITI \u2014 Electrician Trade', inst: 'Industrial Training Institute, Delhi', year: '2018', desc: '' } ] } },
      { job: 'Plumber', accent: '#0e7c86', data: { name: 'Nimal Perera', title: 'Plumber', email: 'nimal.perera@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Experienced plumber with 6 years in new installations and maintenance for towers, villas and hotels. Expert in PPR, PVC and copper piping, water heaters and drainage systems.', skills: 'PPR & PVC Piping, Water Heater Installation, Drainage Systems, Leak Detection & Repair, Sanitary Fitting, Pressure Testing, Pump Installation', langs: 'English, Sinhala, Hindi (basic)', exp: [ { role: 'Plumber', company: 'AquaFix Maintenance LLC, Dubai', start: 'Jan 2022', end: 'Present', desc: 'Complete plumbing repairs and installations across 40+ properties\nRespond to emergency leaks within agreed response times\nSupervise 2 plumbing helpers on larger jobs' }, { role: 'Plumber', company: 'Colombo Builders, Sri Lanka', start: 'Mar 2019', end: 'Dec 2021', desc: 'Installed water supply and drainage on new housing projects\nFitted sanitary ware and tested all lines before handover' } ], edu: [ { qual: 'NVQ Level 4 \u2014 Plumbing', inst: 'Vocational Training Authority, Sri Lanka', year: '2019', desc: '' } ] } },
      { job: 'Welder', accent: '#7a1f2b', data: { name: 'Vikram Singh', title: 'Welder / Fabricator', email: 'vikram.singh@example.com', phone: '+971 5X XXX XXXX', location: 'Sharjah, UAE', web: '', summary: 'Certified welder and fabricator with 8 years of experience in MIG, TIG and arc welding for structural steel, gates, tanks and industrial fabrication. Reads fabrication drawings and delivers clean, strong joints.', skills: 'MIG Welding, TIG Welding, Arc Welding, Steel Fabrication, Drawing Reading, Grinding & Finishing, Measurement & Marking, Workshop Safety', langs: 'English, Hindi, Punjabi', exp: [ { role: 'Welder / Fabricator', company: 'SteelCraft Fabrication, Sharjah', start: 'Feb 2020', end: 'Present', desc: 'Fabricate and weld gates, railings, tanks and steel structures\nTIG weld stainless steel for food-industry clients\nTrain 2 junior welders and check their work' }, { role: 'Welder', company: 'Singh Engineering Works, Ludhiana', start: 'May 2017', end: 'Jan 2020', desc: 'Welded agricultural machinery parts and repairs\nOperated cutting, drilling and grinding machines' } ], edu: [ { qual: 'ITI \u2014 Welder Trade', inst: 'Industrial Training Institute, Ludhiana', year: '2017', desc: '' } ] } },
      { job: 'Receptionist', accent: '#5b2a86', data: { name: 'Grace Achieng', title: 'Receptionist / Front Desk Officer', email: 'grace.achieng@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Polished and organised receptionist with 4 years of front-desk experience in clinics and corporate offices. The friendly first point of contact who keeps appointments, calls and visitors running smoothly.', skills: 'Front Desk Operations, Appointment Scheduling, Phone & Email Handling, Visitor Management, MS Office, Records & Filing, Customer Service', langs: 'English, Swahili, Arabic (basic)', exp: [ { role: 'Receptionist', company: 'SmileCare Dental Clinic, Dubai', start: 'Mar 2022', end: 'Present', desc: 'Manage appointments for 5 doctors and greet 60+ patients daily\nAnswer calls, confirm bookings and reduce no-shows by 25%\nHandle billing support and insurance paperwork' }, { role: 'Front Desk Assistant', company: 'Ridgeview Business Centre, Nairobi', start: 'Jan 2021', end: 'Feb 2022', desc: 'Received visitors and managed meeting room bookings\nSorted mail and maintained office supplies' } ], edu: [ { qual: 'Diploma in Business Administration', inst: 'Nairobi Institute of Business Studies', year: '2020', desc: '' } ] } },
      { job: 'Office Administrator', accent: '#0f2a52', data: { name: 'Kavitha Reddy', title: 'Office Administrator', email: 'kavitha.reddy@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Efficient office administrator with 5 years of experience keeping busy offices organised \u2014 documentation, travel, supplies, meetings and management support, all handled calmly and on time.', skills: 'Office Management, Documentation & Filing, Travel & Visa Arrangements, Meeting Coordination, MS Office & Google Workspace, Vendor Coordination, Petty Cash, HR Support', langs: 'English, Telugu, Hindi', exp: [ { role: 'Office Administrator', company: 'TransGulf Trading LLC, Dubai', start: 'Jun 2021', end: 'Present', desc: 'Run day-to-day administration for an office of 35 staff\nArrange travel, visas and hotel bookings for the sales team\nNegotiated supplier contracts, saving 12% on office costs' }, { role: 'Admin Assistant', company: 'Hyderabad Logistics Pvt Ltd', start: 'Aug 2019', end: 'May 2021', desc: 'Maintained records, invoices and correspondence\nSupported the HR team with onboarding documents' } ], edu: [ { qual: 'B.Com \u2014 Computer Applications', inst: 'Osmania University', year: '2019', desc: '' } ] } },
      { job: 'HR Assistant', accent: '#1e6b3a', data: { name: 'Anjali Menon', title: 'HR Assistant', email: 'anjali.menon@example.com', phone: '+971 5X XXX XXXX', location: 'Abu Dhabi, UAE', web: '', summary: 'People-focused HR assistant with 3 years of experience in recruitment support, onboarding, attendance and employee records for a 200-staff company. Discreet, organised and approachable.', skills: 'Recruitment Support, Onboarding, Attendance & Leave Records, Payroll Support, Employee Files, HR Letters, MS Excel, Interview Scheduling', langs: 'English, Malayalam, Hindi', exp: [ { role: 'HR Assistant', company: 'Falcon Retail Group, Abu Dhabi', start: 'Apr 2022', end: 'Present', desc: 'Coordinate interviews and onboarding for 15+ hires per quarter\nMaintain attendance, leave and personnel files for 200 staff\nPrepare offer letters, NOCs and salary certificates' }, { role: 'HR Intern', company: 'PeopleFirst Consultants, Kochi', start: 'Jan 2021', end: 'Mar 2022', desc: 'Screened CVs and scheduled candidate interviews\nUpdated the recruitment tracker and candidate database' } ], edu: [ { qual: 'MBA \u2014 Human Resource Management', inst: 'Mahatma Gandhi University', year: '2021', desc: '' } ] } },
      { job: 'Marketing Executive', accent: '#5b2a86', data: { name: 'Omar Farouk', title: 'Marketing Executive', email: 'omar.farouk@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Results-driven marketing executive with 4 years of experience in digital campaigns, social media and events for retail and F&B brands. Doubled social engagement for my last employer within a year.', skills: 'Social Media Marketing, Content Planning, Meta & Google Ads, Email Campaigns, Event Coordination, Canva & CapCut, Analytics & Reporting, Copywriting', langs: 'English, Arabic', exp: [ { role: 'Marketing Executive', company: 'TasteBuds Restaurants Group, Dubai', start: 'Feb 2022', end: 'Present', desc: 'Plan and run monthly campaigns for 6 restaurant outlets\nGrew Instagram following from 8k to 21k in one year\nManage a monthly ads budget of AED 15,000 with 4.2x ROAS' }, { role: 'Marketing Assistant', company: 'Cairo Retail Co.', start: 'Jun 2020', end: 'Jan 2022', desc: 'Created social content and scheduled posts\nAssisted with in-store promotions and events' } ], edu: [ { qual: 'BBA \u2014 Marketing', inst: 'Ain Shams University', year: '2020', desc: '' } ] } },
      { job: 'Graphic Designer', accent: '#7a1f2b', data: { name: 'Hana Kim', title: 'Graphic Designer', email: 'hana.kim@example.com', phone: '+82 1X XXXX XXXX', location: 'Seoul, South Korea', web: 'hanakim-design.example.com', summary: 'Creative graphic designer with 5 years of experience in branding, social media design and print. I turn brief ideas into clean, memorable visuals that match the brand every time.', skills: 'Adobe Photoshop, Illustrator, InDesign, Figma, Brand Identity, Social Media Design, Print Design, Typography, Photo Retouching', langs: 'English, Korean', exp: [ { role: 'Graphic Designer', company: 'Studio Mono, Seoul', start: 'Mar 2021', end: 'Present', desc: 'Design brand identities and packaging for 30+ clients\nCreate monthly social content sets for 8 retained brands\nPrepare print-ready files and check press proofs' }, { role: 'Junior Designer', company: 'PrintHouse, Busan', start: 'Jul 2019', end: 'Feb 2021', desc: 'Designed flyers, menus and business stationery\nRetouched product photos for e-commerce listings' } ], edu: [ { qual: 'B.F.A. \u2014 Visual Design', inst: 'Hongik University', year: '2019', desc: '' } ] } },
      { job: 'Delivery Rider', accent: '#8a6d1f', data: { name: 'Usman Ali', title: 'Delivery Rider', email: 'usman.ali@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Fast, careful delivery rider with 3 years of experience in food and parcel delivery across Dubai. Valid UAE motorcycle licence, excellent knowledge of Dubai areas, and a strong on-time record.', skills: 'UAE Motorcycle Licence, Route Knowledge (Dubai), Food Handling Hygiene, Delivery Apps (Talabat, Deliveroo), Cash Handling, Customer Service, Bike Maintenance Basics', langs: 'English, Urdu, Hindi, Arabic (basic)', exp: [ { role: 'Delivery Rider', company: 'CloudKitchen Foods, Dubai', start: 'Jan 2023', end: 'Present', desc: 'Complete 45\u201355 deliveries per day with a 98% on-time rate\nKeep food sealed, hot and handled hygienically\nMaintain a 4.9 customer rating over 2,000+ orders' }, { role: 'Bike Rider', company: 'Lahore Courier Services', start: 'Mar 2021', end: 'Dec 2022', desc: 'Delivered documents and parcels across the city\nCollected payments and returned signed receipts daily' } ], edu: [ { qual: 'Matriculation', inst: 'Board of Intermediate & Secondary Education, Lahore', year: '2019', desc: '' } ] } },
      { job: 'Security Guard', accent: '#0f2a52', data: { name: 'Peter D\u2019Souza', title: 'Security Guard', email: 'peter.dsouza@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Vigilant and professional security guard with 6 years of experience in residential towers, malls and events. SIRA licensed, trained in access control, patrolling and emergency response.', skills: 'Access Control, CCTV Monitoring, Patrolling, Incident Reporting, Crowd Management, Fire Safety & Evacuation, First Aid, Customer Assistance', langs: 'English, Hindi, Konkani', exp: [ { role: 'Security Guard', company: 'Shield Security Services, Dubai', start: 'May 2021', end: 'Present', desc: 'Guard a 40-storey residential tower, days and nights\nMonitor CCTV and control vehicle and visitor access\nWrite clear incident reports and hand over between shifts' }, { role: 'Security Guard', company: 'Goa Mall Security, India', start: 'Feb 2019', end: 'Apr 2021', desc: 'Patrolled mall floors and parking areas\nAssisted lost guests and handled shoplifting incidents calmly' } ], edu: [ { qual: 'Higher Secondary Certificate', inst: 'Goa Board of Secondary Education', year: '2016', desc: '' }, { qual: 'SIRA Licence \u2014 Security Guard', inst: 'Security Industry Regulatory Agency, Dubai', year: '2021', desc: '' } ] } },
      { job: 'Housekeeping Attendant', accent: '#0e7c86', data: { name: 'Sunita Gurung', title: 'Housekeeping Attendant', email: 'sunita.gurung@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Hardworking housekeeping attendant with 4 years of experience in 4-star and 5-star hotels. Fast, thorough and proud of spotless rooms and happy guests.', skills: 'Room Cleaning & Turndown, Bathroom Sanitisation, Linen & Laundry Handling, Chemical Safety, Guest Requests, Lost & Found Procedure, Time Management', langs: 'English, Nepali, Hindi', exp: [ { role: 'Housekeeping Attendant', company: 'The Palm Grove Hotel, Dubai', start: 'Feb 2022', end: 'Present', desc: 'Clean and prepare 14\u201316 guest rooms per shift to brand standard\nPass supervisor inspections with an average score of 96%\nRespond quickly and politely to guest requests' }, { role: 'Room Attendant', company: 'Himalaya View Hotel, Pokhara', start: 'Jan 2020', end: 'Jan 2022', desc: 'Cleaned guest rooms, corridors and public areas\nReported maintenance issues to the engineering team' } ], edu: [ { qual: 'Certificate in Housekeeping', inst: 'Nepal Tourism & Hotel Management Academy', year: '2019', desc: '' } ] } },
      { job: 'Pharmacist', accent: '#1e6b3a', data: { name: 'Dr. Layla Haddad', title: 'Pharmacist', email: 'layla.haddad@example.com', phone: '+971 5X XXX XXXX', location: 'Abu Dhabi, UAE', web: '', summary: 'Licensed pharmacist with 5 years of community and hospital pharmacy experience. Accurate dispensing, patient counselling and insurance processing, with a genuine interest in patient wellbeing.', skills: 'Prescription Dispensing, Patient Counselling, Drug Interaction Checks, Insurance Processing, Inventory & Expiry Control, Controlled Medicines Register, Pharmacy Software', langs: 'English, Arabic', exp: [ { role: 'Pharmacist', company: 'WellCare Pharmacy, Abu Dhabi', start: 'Mar 2022', end: 'Present', desc: 'Dispense 120+ prescriptions daily with zero critical errors\nCounsel patients on dosage, side effects and storage\nProcess insurance claims and manage controlled stock' }, { role: 'Hospital Pharmacist', company: 'Beirut General Hospital', start: 'Jul 2020', end: 'Feb 2022', desc: 'Prepared ward stock and IV admixtures under supervision\nChecked prescriptions for interactions and allergies' } ], edu: [ { qual: 'Pharm.D \u2014 Doctor of Pharmacy', inst: 'Lebanese American University', year: '2020', desc: '' }, { qual: 'DOH Licence \u2014 Pharmacist', inst: 'Department of Health, Abu Dhabi', year: '2022', desc: '' } ] } },
      { job: 'Lab Technician', accent: '#5b2a86', data: { name: 'Kevin Otieno', title: 'Medical Lab Technician', email: 'kevin.otieno@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Precise medical lab technician with 5 years of experience in haematology, biochemistry and phlebotomy. Careful with samples, calibration and documentation \u2014 quality results, on time.', skills: 'Phlebotomy, Haematology & Biochemistry Analysers, Sample Processing, Quality Control, Microscopy, LIS Data Entry, Infection Control, Equipment Calibration', langs: 'English, Swahili', exp: [ { role: 'Lab Technician', company: 'MediLab Diagnostics, Dubai', start: 'Apr 2022', end: 'Present', desc: 'Process 150+ samples daily across haematology and biochemistry\nRun daily QC and flag abnormal results to the pathologist\nCollect blood samples from adults and children' }, { role: 'Lab Technologist Assistant', company: 'Nairobi Hospital Laboratories', start: 'Jun 2020', end: 'Mar 2022', desc: 'Received, labelled and sorted patient samples\nPrepared reagents and maintained lab cleanliness' } ], edu: [ { qual: 'Diploma in Medical Laboratory Technology', inst: 'Kenya Medical Training College', year: '2020', desc: '' } ] } },
      { job: 'Civil Engineer', accent: '#0f2a52', data: { name: 'Daniel Osei', title: 'Civil Engineer', email: 'daniel.osei@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Civil engineer with 7 years of experience in high-rise and infrastructure projects. Strong in site execution, structural supervision and QA/QC, with a record of delivering phases ahead of schedule.', skills: 'Site Execution, Structural Works, AutoCAD & Civil 3D, QA/QC Inspections, Quantity Surveying Support, Concrete & Steel Works, Method Statements, Health & Safety', langs: 'English, Twi', exp: [ { role: 'Site Civil Engineer', company: 'BuildRight Contracting LLC, Dubai', start: 'Jan 2021', end: 'Present', desc: 'Supervise structure works for a G+20 residential tower\nCheck reinforcement and formwork before every pour\nCoordinate subcontractors and close consultant NCRs on time' }, { role: 'Civil Engineer', company: 'Accra Infrastructure Ltd', start: 'Aug 2018', end: 'Dec 2020', desc: 'Supervised road drainage and culvert construction\nPrepared measurements and interim payment certificates' } ], edu: [ { qual: 'B.Sc \u2014 Civil Engineering', inst: 'Kwame Nkrumah University of Science & Technology', year: '2018', desc: '' } ] } },
      { job: 'Customer Service Representative', accent: '#0e7c86', data: { name: 'Ayesha Khan', title: 'Customer Service Representative', email: 'ayesha.khan@example.com', phone: '+971 5X XXX XXXX', location: 'Sharjah, UAE', web: '', summary: 'Patient and solution-focused customer service representative with 4 years of call-centre and front-desk experience. I turn frustrated callers into satisfied customers by listening first and following through.', skills: 'Phone & Email Support, Live Chat, Complaint Resolution, CRM Systems, Ticket Management, Data Entry, Upselling, Team Collaboration', langs: 'English, Urdu, Hindi, Arabic (basic)', exp: [ { role: 'Customer Service Representative', company: 'ConnectCall Centre, Sharjah', start: 'Feb 2022', end: 'Present', desc: 'Handle 70+ calls and chats daily for a telecom client\nKeep a 94% first-contact resolution rate\nLog every case accurately in the CRM' }, { role: 'Customer Service Agent', company: 'Karachi Retail Helpline', start: 'May 2020', end: 'Jan 2022', desc: 'Answered product and delivery queries by phone and email\nEscalated and tracked complaints until resolved' } ], edu: [ { qual: 'B.A. \u2014 Mass Communication', inst: 'University of Karachi', year: '2020', desc: '' } ] } },
      { job: 'Bank Clerk', accent: '#1e6b3a', data: { name: 'Rohan Perera', title: 'Bank Clerk / Teller', email: 'rohan.perera@example.com', phone: '+971 5X XXX XXXX', location: 'Dubai, UAE', web: '', summary: 'Accurate and trustworthy bank clerk with 4 years of teller and back-office experience. Fast cash handling, careful KYC checks and friendly service at the counter.', skills: 'Cash Handling & Teller Operations, KYC & Account Opening, Cheque Processing, Remittances, Core Banking Software, Customer Service, Record Keeping, AML Awareness', langs: 'English, Sinhala, Tamil', exp: [ { role: 'Bank Clerk (Teller)', company: 'Gulf Commercial Bank, Dubai', start: 'Mar 2022', end: 'Present', desc: 'Process deposits, withdrawals and remittances for 100+ customers daily\nBalance the till every day with zero shortages\nOpen accounts and complete KYC documentation' }, { role: 'Banking Assistant', company: 'Ceylon Finance PLC, Colombo', start: 'Jun 2020', end: 'Feb 2022', desc: 'Prepared loan files and verified customer documents\nHandled cheque clearing and data entry' } ], edu: [ { qual: 'Diploma in Banking & Finance', inst: 'Institute of Bankers of Sri Lanka', year: '2020', desc: '' } ] } },
      { job: 'Fresher \u2014 Graduate', accent: '#8a6d1f', data: { name: 'Nithya Prakash', title: 'Business Graduate \u2014 Fresher', email: 'nithya.prakash@example.com', phone: '+91 98XXX XXXXX', location: 'Chennai, India', web: '', summary: 'Motivated business graduate seeking a first role in administration and operations. Strong in Excel and documentation, quick to learn new systems, and known for finishing what I start.', skills: 'MS Excel & Word, Data Entry, Documentation, Internet Research, Email Communication, Teamwork, Time Management, Quick Learner', langs: 'English, Tamil, Hindi (basic)', exp: [ { role: 'Administrative Intern', company: 'Chennai Chamber of Commerce', start: 'Jan 2025', end: 'Jun 2025', desc: 'Maintained member records and event registrations in Excel\nDrafted emails and minutes for weekly meetings\nHelped organise a 300-delegate business conference' }, { role: 'Volunteer \u2014 College Fest Coordinator', company: 'Sri Sai College of Arts & Science', start: 'Sep 2024', end: 'Feb 2025', desc: 'Coordinated a 25-member volunteer team\nManaged registrations and sponsor communication' } ], edu: [ { qual: 'BBA \u2014 Business Administration', inst: 'University of Madras', year: '2025', desc: 'Graduated with First Class honours' } ] } }
    ];

    /* ----- page scaffolding ----- */
    var style = h('style');
    style.textContent = '.rb-lab{display:block;font-size:0.82rem;color:#9fb0cc;font-weight:600;margin-bottom:6px}'
      + '.rb-tplb{padding:9px 16px;border-radius:9px;border:1px solid #2a3757;background:#0d1526;color:#dbe3f5;cursor:pointer;font:inherit;font-weight:600;margin:0 8px 8px 0}'
      + '.rb-tplb.on{border-color:#e9c883;color:#e9c883;background:rgba(236,201,135,0.08)}'
      + '.rb-sw{width:32px;height:32px;border-radius:50%;border:2px solid rgba(255,255,255,0.25);cursor:pointer;padding:0;margin:0 6px 6px 0;vertical-align:middle}'
      + '.rb-sw.on{border-color:#e9c883;box-shadow:0 0 0 2px rgba(233,200,131,0.45)}'
      + '.rb-wrap{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;align-items:start}'
      + '@media(max-width:920px){.rb-wrap{grid-template-columns:1fr}}'
      + '.rb-pv{position:sticky;top:96px}@media(max-width:920px){.rb-pv{position:static}}'
      + '.rb-sheetbox{width:100%;aspect-ratio:210/297;background:#ffffff;border-radius:6px;box-shadow:0 14px 40px rgba(0,0,0,0.5);overflow:hidden}'
      + '.rb-sheet{width:100%;height:100%;container-type:inline-size;overflow:hidden}'
      + '.rb-sec{background:rgba(255,255,255,0.03);border:1px solid #2a3757;border-radius:12px;padding:6px 14px 14px;margin-bottom:14px}'
      + '.rb-sec>h3{margin:10px 0 4px;font-size:1rem;color:#e9c883}'
      + '.rb-entry{border:1px dashed #2a3757;border-radius:10px;padding:6px 12px 10px;margin:10px 0}'
      + '.rb-grid2{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}@media(max-width:560px){.rb-grid2{grid-template-columns:1fr}}'
      + '.rb-rm{background:none;border:0;color:#ff9c9c;cursor:pointer;font:inherit;font-size:0.85rem;font-weight:700;padding:8px 0 2px}'
      + '.rb-alt{background:#0d1526;color:#dbe3f5;border:1px solid #2a3757;box-shadow:none}'
      + '.rb-sgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(185px,1fr));gap:14px;margin-top:12px}'
      + '.rb-scard{background:#0d1526;border:1px solid #2a3757;border-radius:12px;padding:10px}'
      + '.rb-scard .rb-sheetbox{box-shadow:none;border:1px solid #d8dde6;border-radius:4px}'
      + '.rb-sjob{color:#e9c883;font-weight:700;margin:10px 0 2px;font-size:0.98rem}'
      + '.rb-sname{color:#ffffff;font-weight:600;font-size:0.92rem}'
      + '.rb-sskills{color:#9aa7ba;font-size:0.8rem;margin:4px 0 10px;line-height:1.45}'
      + '.rb-use{width:100%;margin:0}'
      + '#rbPrint{display:none}'
      + '@media print{@page{size:A4;margin:0}body>*:not(#rbPrint){display:none!important}#rbPrint{display:block!important;width:210mm;container-type:inline-size}#rbPrint .rb-sheet{height:auto;overflow:visible}*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}}';
    box.appendChild(style);

    var printSheet = document.getElementById('rbPrint');
    if (!printSheet) { printSheet = h('div', { id: 'rbPrint' }); document.body.appendChild(printSheet); }

    /* toolbar: templates + accent */
    var bar = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px 26px;align-items:flex-end;justify-content:space-between;margin-bottom:14px' });
    var tplBox = h('div');
    tplBox.appendChild(h('span', { 'class': 'rb-lab' }, 'Template'));
    var tplBtns = [];
    TEMPLATES.forEach(function (t) {
      var b = h('button', { 'class': 'rb-tplb', type: 'button' }, t[1]);
      b.addEventListener('click', function () { state.template = t[0]; syncTpl(); render(); });
      tplBtns.push({ id: t[0], el: b });
      tplBox.appendChild(b);
    });
    bar.appendChild(tplBox);
    var accBox = h('div');
    accBox.appendChild(h('span', { 'class': 'rb-lab' }, 'Accent colour'));
    var swBtns = [];
    SWATCHES.forEach(function (c) {
      var b = h('button', { 'class': 'rb-sw', type: 'button', 'aria-label': 'Accent colour ' + c });
      b.style.background = c;
      b.addEventListener('click', function () { state.accent = c; colorIn.value = c; syncAcc(); render(); });
      swBtns.push({ c: c, el: b });
      accBox.appendChild(b);
    });
    var colorIn = h('input', { type: 'color', 'aria-label': 'Custom accent colour' });
    colorIn.value = state.accent;
    colorIn.style.cssText = 'display:inline-block;width:52px;vertical-align:middle;margin-bottom:6px';
    colorIn.addEventListener('input', function () { state.accent = colorIn.value; syncAcc(); render(); });
    accBox.appendChild(colorIn);
    bar.appendChild(accBox);
    box.appendChild(bar);
    function syncTpl() { tplBtns.forEach(function (x) { x.el.className = 'rb-tplb' + (state.template === x.id ? ' on' : ''); }); }
    function syncAcc() { swBtns.forEach(function (x) { x.el.className = 'rb-sw' + (state.accent.toLowerCase() === x.c ? ' on' : ''); }); }
    syncTpl(); syncAcc();

    var statusEl = h('p', { style: 'color:#9aa7ba;font-size:0.92rem;margin:0 0 12px' }, 'Fill in your details \u2014 your resume builds itself in the preview as you type, and your draft auto-saves in this browser only. Or scroll down to the sample resumes and start from one for your job.');
    box.appendChild(statusEl);

    /* form + preview columns */
    var wrap = h('div', { 'class': 'rb-wrap' });
    var formCol = h('div');
    var pvCol = h('div', { 'class': 'rb-pv' });
    wrap.appendChild(formCol); wrap.appendChild(pvCol);
    box.appendChild(wrap);

    function sec(title) { var d = h('div', { 'class': 'rb-sec' }); d.appendChild(h('h3', null, title)); return d; }
    function textIn(key, type) { var i = h('input', { type: type || 'text' }); i.value = state[key] || ''; i.addEventListener('input', function () { state[key] = i.value; render(); }); return i; }
    function areaIn(key, rows) { var t = h('textarea', { rows: String(rows || 3) }); t.value = state[key] || ''; t.addEventListener('input', function () { state[key] = t.value; render(); }); return t; }
    function entIn(item, key) { var i = h('input', { type: 'text' }); i.value = item[key] || ''; i.addEventListener('input', function () { item[key] = i.value; render(); }); return i; }
    function entArea(item, key) { var t = h('textarea', { rows: '3' }); t.value = item[key] || ''; t.addEventListener('input', function () { item[key] = t.value; render(); }); return t; }

    var expWrapEl = null, eduWrapEl = null, photoThumb = null, photoName = null, photoRm = null;
    function buildExp() {
      if (!expWrapEl) return;
      expWrapEl.innerHTML = '';
      state.exp.forEach(function (e, idx) {
        var ed = h('div', { 'class': 'rb-entry' });
        ed.appendChild(h('div', { style: 'font-weight:700;color:#dbe3f5;font-size:0.9rem;margin-top:6px' }, 'Job ' + (idx + 1)));
        var r1 = h('div', { 'class': 'rb-grid2' });
        r1.appendChild(field('Job title', entIn(e, 'role')));
        r1.appendChild(field('Company', entIn(e, 'company')));
        ed.appendChild(r1);
        var r2 = h('div', { 'class': 'rb-grid2' });
        r2.appendChild(field('Start', entIn(e, 'start')));
        r2.appendChild(field('End', entIn(e, 'end')));
        ed.appendChild(r2);
        ed.appendChild(field('What you did (one point per line)', entArea(e, 'desc')));
        var rm = h('button', { 'class': 'rb-rm', type: 'button' }, 'Remove this job');
        rm.addEventListener('click', function () { state.exp.splice(idx, 1); buildExp(); render(); });
        ed.appendChild(rm);
        expWrapEl.appendChild(ed);
      });
    }
    function buildEdu() {
      if (!eduWrapEl) return;
      eduWrapEl.innerHTML = '';
      state.edu.forEach(function (e, idx) {
        var ed = h('div', { 'class': 'rb-entry' });
        ed.appendChild(h('div', { style: 'font-weight:700;color:#dbe3f5;font-size:0.9rem;margin-top:6px' }, 'Qualification ' + (idx + 1)));
        ed.appendChild(field('Qualification', entIn(e, 'qual')));
        var r = h('div', { 'class': 'rb-grid2' });
        r.appendChild(field('School / University', entIn(e, 'inst')));
        r.appendChild(field('Year', entIn(e, 'year')));
        ed.appendChild(r);
        ed.appendChild(field('Details (optional)', entArea(e, 'desc')));
        var rm = h('button', { 'class': 'rb-rm', type: 'button' }, 'Remove this qualification');
        rm.addEventListener('click', function () { state.edu.splice(idx, 1); buildEdu(); render(); });
        ed.appendChild(rm);
        eduWrapEl.appendChild(ed);
      });
    }
    function syncPhoto() {
      var has = !!state.photo;
      if (photoThumb) { photoThumb.style.display = has ? 'block' : 'none'; if (has) photoThumb.src = state.photo; }
      if (photoName) photoName.textContent = has ? 'Photo added \u2014 it shows on the Executive and Modern templates.' : 'Optional. Shown on the Executive and Modern templates. Never uploaded \u2014 it stays in your browser.';
      if (photoRm) photoRm.style.display = has ? 'inline-block' : 'none';
    }
    function buildForm() {
      formCol.innerHTML = '';
      var sPersonal = sec('Your details');
      sPersonal.appendChild(field('Full name', textIn('name')));
      sPersonal.appendChild(field('Job title', textIn('title')));
      var rowA = h('div', { 'class': 'rb-grid2' });
      rowA.appendChild(field('Email', textIn('email', 'email')));
      rowA.appendChild(field('Phone', textIn('phone', 'tel')));
      sPersonal.appendChild(rowA);
      var rowB = h('div', { 'class': 'rb-grid2' });
      rowB.appendChild(field('Location', textIn('location')));
      rowB.appendChild(field('Website / LinkedIn', textIn('web')));
      sPersonal.appendChild(rowB);
      var photoRow = h('div', { style: 'display:flex;gap:12px;align-items:center;margin-top:10px;flex-wrap:wrap' });
      photoThumb = h('img', { alt: 'Your resume photo', style: 'display:none;width:52px;height:52px;border-radius:50%;object-fit:cover;border:2px solid #c9a227' });
      photoRow.appendChild(photoThumb);
      var photoCtl = h('div');
      var photoIn = h('input', { type: 'file', accept: 'image/*', 'aria-label': 'Add your photo' });
      photoIn.style.cssText = 'border:0;background:none;padding:0';
      photoIn.addEventListener('change', function () {
        var f = photoIn.files && photoIn.files[0];
        if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          var img = new Image();
          img.onload = function () {
            var done = false;
            try {
              var max = 480, w = img.width || max, hh = img.height || max;
              var sc = Math.min(1, max / Math.max(w, hh));
              var cv = document.createElement('canvas');
              cv.width = Math.max(1, Math.round(w * sc)); cv.height = Math.max(1, Math.round(hh * sc));
              var cx = cv.getContext('2d');
              if (cx) { cx.drawImage(img, 0, 0, cv.width, cv.height); state.photo = cv.toDataURL('image/jpeg', 0.85); done = true; }
            } catch (err) {}
            if (!done) state.photo = String(rd.result || '');
            syncPhoto(); render();
          };
          img.onerror = function () { state.photo = String(rd.result || ''); syncPhoto(); render(); };
          img.src = String(rd.result || '');
        };
        rd.readAsDataURL(f);
      });
      photoCtl.appendChild(photoIn);
      photoName = h('div', { style: 'color:#9aa7ba;font-size:0.85rem;margin-top:4px' }, '');
      photoCtl.appendChild(photoName);
      photoRm = h('button', { 'class': 'rb-rm', type: 'button', style: 'display:none' }, 'Remove photo');
      photoRm.addEventListener('click', function () { state.photo = ''; syncPhoto(); render(); });
      photoCtl.appendChild(photoRm);
      photoRow.appendChild(photoCtl);
      sPersonal.appendChild(h('span', { 'class': 'rb-lab', style: 'margin-top:12px' }, 'Your photo (optional)'));
      sPersonal.appendChild(photoRow);
      formCol.appendChild(sPersonal);

      var sSummary = sec('Professional summary');
      sSummary.appendChild(field('Summary', areaIn('summary', 4)));
      formCol.appendChild(sSummary);

      var sExp = sec('Experience');
      expWrapEl = h('div');
      sExp.appendChild(expWrapEl);
      sExp.appendChild(btn('Add another job', function () { state.exp.push(blankExp()); buildExp(); render(); }));
      formCol.appendChild(sExp);
      buildExp();

      var sEdu = sec('Education');
      eduWrapEl = h('div');
      sEdu.appendChild(eduWrapEl);
      sEdu.appendChild(btn('Add another qualification', function () { state.edu.push(blankEdu()); buildEdu(); render(); }));
      formCol.appendChild(sEdu);
      buildEdu();

      var sSkills = sec('Skills & languages');
      sSkills.appendChild(field('Skills (separated by commas)', textIn('skills')));
      sSkills.appendChild(field('Languages (optional, separated by commas)', textIn('langs')));
      formCol.appendChild(sSkills);

      var actions = h('div', { style: 'margin:2px 0 6px' });
      actions.appendChild(btn('Download PDF', doPrint));
      var printB = h('button', { 'class': 'btn rb-alt', type: 'button' }, 'Print');
      printB.addEventListener('click', doPrint);
      actions.appendChild(printB);
      var clearB = h('button', { 'class': 'btn rb-alt', type: 'button' }, 'Clear everything');
      clearB.addEventListener('click', function () {
        if (!window.confirm('Erase your whole resume draft from this browser?')) return;
        try { localStorage.removeItem(LSKEY); } catch (e) {}
        window.location.reload();
      });
      actions.appendChild(clearB);
      formCol.appendChild(actions);
      syncPhoto();
    }
    buildForm();

    pvCol.appendChild(h('span', { 'class': 'rb-lab' }, 'Live preview \u2014 A4'));
    var sheetBox = h('div', { 'class': 'rb-sheetbox' });
    var sheetEl = h('div', { 'class': 'rb-sheet' });
    sheetBox.appendChild(sheetEl);
    pvCol.appendChild(sheetBox);
    var hint = h('p', { style: 'display:none;color:#9aa7ba;font-size:0.9rem;margin-top:10px' }, 'Your resume is longer than one A4 page \u2014 the extra content will flow onto page 2 in the PDF.');
    pvCol.appendChild(hint);

    var saveT = null;
    function save() { try { localStorage.setItem(LSKEY, JSON.stringify(state)); } catch (e) {} }
    function render() {
      var html = sheetHTML(state);
      sheetEl.innerHTML = html;
      printSheet.innerHTML = '<div class="rb-sheet">' + html + '</div>';
      hint.style.display = sheetEl.scrollHeight > sheetEl.clientHeight + 4 ? 'block' : 'none';
      clearTimeout(saveT); saveT = setTimeout(save, 250);
    }
    var oldTitle = document.title;
    function doPrint() {
      render();
      var nm = state.name.trim();
      document.title = nm ? nm + ' \u2013 Resume' : 'Resume';
      window.print();
      setTimeout(function () { document.title = oldTitle; }, 600);
    }
    window.addEventListener('afterprint', function () { document.title = oldTitle; });
    render();

    /* ----- samples section (below the builder) ----- */
    var sWrap = h('div', { style: 'margin-top:30px' });
    sWrap.appendChild(h('h2', { style: 'color:#ffffff;font-size:1.45rem;margin:0 0 6px' }, 'Sample resumes \u2014 ready-made for your job'));
    sWrap.appendChild(h('p', { style: 'color:#9aa7ba;font-size:0.95rem;margin:0 0 6px;max-width:640px' }, 'Complete sample resumes for ' + SAMPLES.length + ' jobs. Every person below is fictional \u2014 search your job, tap \u201CUse this sample\u201D, then replace every detail with your own.'));
    var searchLab = h('label', null, 'Search samples by job');
    var searchIn = h('input', { type: 'search', 'aria-label': 'Search samples by job' });
    searchLab.appendChild(searchIn);
    searchLab.style.maxWidth = '420px';
    sWrap.appendChild(searchLab);
    var grid = h('div', { 'class': 'rb-sgrid' });
    var noRes = h('p', { style: 'display:none;color:#9aa7ba;margin-top:12px' }, 'No sample matches that job yet \u2014 you can still build your resume from scratch above.');
    var cards = [];
    SAMPLES.forEach(function (sm) {
      var card = h('div', { 'class': 'rb-scard' });
      var mini = h('div', { 'class': 'rb-sheetbox' });
      var miniSheet = h('div', { 'class': 'rb-sheet' });
      var v = {};
      for (var k in sm.data) v[k] = sm.data[k];
      v.template = 'executive'; v.accent = sm.accent; v.photo = '';
      miniSheet.innerHTML = sheetHTML(v);
      mini.appendChild(miniSheet);
      card.appendChild(mini);
      card.appendChild(h('div', { 'class': 'rb-sjob' }, sm.job));
      card.appendChild(h('div', { 'class': 'rb-sname' }, sm.data.name));
      card.appendChild(h('div', { 'class': 'rb-sskills' }, sm.data.skills.split(',').slice(0, 4).join(' \u00B7 ')));
      var use = h('button', { 'class': 'btn rb-use', type: 'button' }, 'Use this sample');
      use.addEventListener('click', function () { loadSample(sm); });
      card.appendChild(use);
      grid.appendChild(card);
      cards.push({ el: card, hay: (sm.job + ' ' + sm.data.name + ' ' + sm.data.title + ' ' + sm.data.skills).toLowerCase() });
    });
    sWrap.appendChild(grid);
    sWrap.appendChild(noRes);
    box.appendChild(sWrap);
    searchIn.addEventListener('input', function () {
      var q = searchIn.value.trim().toLowerCase(), shown = 0;
      cards.forEach(function (c) {
        var on = !q || c.hay.indexOf(q) !== -1;
        c.el.style.display = on ? '' : 'none';
        if (on) shown++;
      });
      noRes.style.display = shown ? 'none' : 'block';
    });
    function loadSample(sm) {
      var d = JSON.parse(JSON.stringify(sm.data));
      ['name', 'title', 'email', 'phone', 'location', 'web', 'summary', 'skills', 'langs'].forEach(function (k) { state[k] = d[k] || ''; });
      state.exp = (d.exp && d.exp.length) ? d.exp : [blankExp()];
      state.edu = (d.edu && d.edu.length) ? d.edu : [blankEdu()];
      if (sm.accent) { state.accent = sm.accent; colorIn.value = sm.accent; syncAcc(); }
      buildForm();
      render();
      statusEl.textContent = 'Sample loaded: ' + sm.job + ' (' + sm.data.name + '). This person is fictional \u2014 now replace every detail with your own.';
      if (box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.scrollTo(0, Math.max(0, box.getBoundingClientRect().top + window.pageYOffset - 90));
    }
    out.textContent = 'Everything you type \u2014 including your photo \u2014 stays in this browser only. Nothing is uploaded, ever.';
  }
  function tCoverLetter(box) {
    var out = res(box);
    var nm = h('input', { type: 'text', placeholder: 'Your name' });
    var role = h('input', { type: 'text', placeholder: 'Job title you are applying for' });
    var comp = h('input', { type: 'text', placeholder: 'Company name' });
    var yrs = h('input', { type: 'text', placeholder: 'e.g. 3 years of sales experience in the UAE' });
    var contact = h('input', { type: 'text', placeholder: 'Your phone and email' });
    box.appendChild(field('Your name', nm)); box.appendChild(field('Job title', role)); box.appendChild(field('Company', comp)); box.appendChild(field('Your strongest point', yrs)); box.appendChild(field('Contact line', contact));
    box.appendChild(btn('Write my cover letter', function(){
      if (!nm.value || !role.value || !comp.value) { out.textContent = 'Please fill at least your name, the job title and the company.'; return; }
      var d = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      var letter = d + '\n\nDear Hiring Manager,\n\nI am writing to apply for the ' + role.value + ' position at ' + comp.value + '. With ' + (yrs.value || 'relevant experience') + ', I am confident I can contribute to your team from the first week.\n\nI take pride in honest, hard work and in learning quickly. My experience has taught me to handle customers and colleagues with patience and respect, and to finish what I start.\n\nI would welcome the chance to discuss how I can help ' + comp.value + '. Thank you for your time and consideration.\n\nSincerely,\n' + nm.value + (contact.value ? '\n' + contact.value : '');
      out.textContent = letter;
    }));
    box.appendChild(btn('Copy letter', function(){ copyText(out.textContent, out, 'Cover letter copied.'); }));
  }
  function tSalary(box) {
    var out = res(box);
    var amt = num({ placeholder: 'Amount', step: 'any', value: '5000' });
    var per = h('select'); [['Year',2080],['Month',173.33],['Week',40],['Day',8],['Hour',1]].forEach(function(o){ per.appendChild(h('option',{value:o[1]},'per '+o[0])); }); per.value='173.33';
    box.appendChild(field('Salary amount', amt)); box.appendChild(field('Period', per));
    box.appendChild(btn('Convert', function(){
      var a = parseFloat(amt.value); if (!(a>0)) { out.textContent = 'Please enter an amount.'; return; }
      var hr = a/parseFloat(per.value);
      function f(x){ return x.toLocaleString(undefined, { maximumFractionDigits: 0 }); }
      lines(out, ['Per year: ' + f(hr*2080), 'Per month: ' + f(hr*2080/12), 'Per week: ' + f(hr*40), 'Per day (8 hrs): ' + f(hr*8), 'Per hour: ' + f(hr)]);
      out.textContent += ' Based on a 40-hour week, before tax and deductions.';
    }));
  }
  function tDateCalc(box) {
    var out = res(box);
    var d1 = dateEntry(), d2 = dateEntry();
    box.appendChild(field('From date', d1)); box.appendChild(field('To date', d2));
    box.appendChild(btn('Days between dates', function(){
      if (!d1.value || !d2.value) { out.textContent = 'Please pick both dates.'; return; }
      var days = Math.round(Math.abs(new Date(d2.value) - new Date(d1.value))/86400000);
      lines(out, ['Days between: ' + days, 'That is ' + (days/7).toFixed(1) + ' weeks, or about ' + (days/30.44).toFixed(1) + ' months.']);
    }));
    var base = dateEntry(), n = num({ placeholder: 'Days to add (use minus to go back)', step: '1', value: '30' });
    box.appendChild(field('Start date', base)); box.appendChild(field('Add days', n));
    box.appendChild(btn('Add days to date', function(){
      if (!base.value) { out.textContent = 'Please pick a start date.'; return; }
      var d = new Date(base.value); d.setDate(d.getDate() + (parseInt(n.value)||0));
      lines(out, ['Result date: ' + d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })]);
    }));
    out.textContent = 'Handy for notice periods, probation dates, visa validity and contracts.';
  }

  function tGpa(box) {
    var out = res(box);
    var ta = h('textarea', { rows: '6', placeholder: 'One subject per line: grade point, credits\nExample:\n9,4\n8,3\n10,2' });
    box.appendChild(field('Subjects (grade point 0–10, credits)', ta));
    box.appendChild(btn('Calculate GPA', function(){
      var lines = ta.value.split('\n').filter(function(l){ return l.trim(); }), tp = 0, tc = 0;
      lines.forEach(function(l){ var p = l.split(',').map(function(x){ return parseFloat(x); }); if (p.length>=2 && !isNaN(p[0]) && !isNaN(p[1])) { tp += p[0]*p[1]; tc += p[1]; } });
      if (!tc) { out.textContent = 'Please enter lines like "9,4" — grade point, then credits.'; return; }
      var g = tp/tc;
      lines2(out, ['GPA / CGPA: ' + g.toFixed(2) + ' out of 10', 'Approximate percentage: ' + (g*9.5).toFixed(1) + '% (CGPA \u00D7 9.5, the CBSE method)', 'Total credits counted: ' + tc]);
    }));
    function lines2(o, a){ lines(o, a); }
  }
  function tStudyTimer(box) {
    var out = res(box);
    var mins = num({ placeholder: 'Minutes', step: '1', value: '25' });
    var disp = h('div', { 'class': 'big' }, '25:00');
    var left = 25*60, iv = null;
    function show(){ var m = Math.floor(left/60), s = left%60; disp.textContent = m + ':' + ('0'+s).slice(-2); }
    function stop(){ if (iv) { clearInterval(iv); iv = null; } }
    box.appendChild(field('Study minutes (25 is the classic Pomodoro)', mins)); box.appendChild(disp);
    box.appendChild(btn('Start', function(){ stop(); left = Math.max(1, parseInt(mins.value)||25)*60; show(); iv = setInterval(function(){ left--; show(); if (left<=0) { stop(); out.textContent = 'Time! Take a 5-minute break, then go again.'; } }, 1000); }));
    box.appendChild(btn('Pause', stop));
    box.appendChild(btn('Reset', function(){ stop(); left = (parseInt(mins.value)||25)*60; show(); }));
    out.textContent = 'Focus on one topic until the timer ends — no phone.';
  }
  function tQuadratic(box) {
    var out = res(box);
    var A = num({ placeholder: 'a', step: 'any', value: '1' }), Bq = num({ placeholder: 'b', step: 'any', value: '-3' }), C = num({ placeholder: 'c', step: 'any', value: '2' });
    box.appendChild(field('a (x\u00B2 term)', A)); box.appendChild(field('b (x term)', Bq)); box.appendChild(field('c (constant)', C));
    box.appendChild(btn('Solve ax\u00B2 + bx + c = 0', function(){
      var a = parseFloat(A.value), b = parseFloat(Bq.value), c = parseFloat(C.value);
      if (!a) { out.textContent = 'a must not be 0 for a quadratic equation.'; return; }
      var d = b*b - 4*a*c;
      if (d < 0) lines(out, ['Discriminant: ' + d.toFixed(3), 'No real roots — the roots are complex: ' + (-b/(2*a)).toFixed(3) + ' \u00B1 ' + (Math.sqrt(-d)/(2*a)).toFixed(3) + 'i']);
      else { var r1 = (-b + Math.sqrt(d))/(2*a), r2 = (-b - Math.sqrt(d))/(2*a); lines(out, ['Discriminant: ' + d.toFixed(3), 'x\u2081 = ' + r1.toFixed(4), 'x\u2082 = ' + r2.toFixed(4)]); }
    }));
  }
  function tRoman(box) {
    var out = res(box);
    var n = num({ placeholder: 'Number (1–3999)', step: '1', value: '2026' });
    var r = h('input', { type: 'text', placeholder: 'Roman numeral — e.g. MMXXVI' });
    box.appendChild(field('Number', n));
    box.appendChild(btn('To Roman', function(){
      var v = parseInt(n.value); if (!(v>=1 && v<=3999)) { out.textContent = 'Enter a number between 1 and 3999.'; return; }
      var table = [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']], s = '';
      table.forEach(function(t){ while (v>=t[0]) { s += t[1]; v -= t[0]; } });
      lines(out, [n.value + ' in Roman numerals: ' + s]);
    }));
    box.appendChild(field('Roman numeral', r));
    box.appendChild(btn('To Number', function(){
      var s = (r.value||'').toUpperCase().trim(), vals = { I:1, V:5, X:10, L:50, C:100, D:500, M:1000 }, total = 0, ok = s.length>0;
      for (var i = 0; i < s.length; i++) { var cur = vals[s[i]], nxt = vals[s[i+1]]||0; if (!cur) { ok = false; break; } total += (cur < nxt) ? -cur : cur; }
      lines(out, ok ? [s + ' = ' + total] : ['That does not look like a valid Roman numeral.']);
    }));
  }
  function tGst(box) {
    var out = res(box);
    var amt = num({ placeholder: 'Amount', step: 'any', value: '1000' });
    var country = h('select');
    [['ae', 'United Arab Emirates — VAT'], ['in', 'India — GST'], ['sa', 'Saudi Arabia — VAT'], ['uk', 'United Kingdom — VAT'], ['custom', 'Custom — any country, any rate']].forEach(function (o) { country.appendChild(h('option', { value: o[0] }, o[1])); });
    var CONF = {
      ae: { tax: 'VAT', rates: [5], note: 'VAT in the UAE is 5%.' },
      'in': { tax: 'GST', rates: [5, 12, 18, 28], note: 'India GST slabs: 5%, 12%, 18%, 28%. Within your state the tax splits into CGST + SGST; to another state it is IGST.' },
      sa: { tax: 'VAT', rates: [15], note: 'VAT in Saudi Arabia is 15%.' },
      uk: { tax: 'VAT', rates: [20], note: 'The standard VAT rate in the UK is 20%.' },
      custom: { tax: 'Tax', rates: [], note: 'Type any tax rate for any country.' }
    };
    var note = h('p', null, '');
    var rate = h('select');
    var rateField = field('VAT rate', rate);
    var cust = num({ placeholder: 'Your tax rate %', step: 'any', min: '0' });
    var custField = field('Custom tax rate (%)', cust); custField.style.display = 'none';
    var supply = h('select');
    supply.appendChild(h('option', { value: 'intra' }, 'Intra-state — CGST + SGST'));
    supply.appendChild(h('option', { value: 'inter' }, 'Inter-state — IGST'));
    var supplyField = field('Type of supply (India)', supply); supplyField.style.display = 'none';
    var mode = h('select'); ['Add tax to amount', 'Remove tax from amount'].forEach(function (o) { mode.appendChild(h('option', null, o)); });
    function setLabel(f, text) { if (f.childNodes[0]) f.childNodes[0].textContent = text; }
    function syncCountry() {
      var c = CONF[country.value];
      note.textContent = c.note;
      setLabel(rateField, c.tax + ' rate');
      rate.innerHTML = '';
      c.rates.forEach(function (r) { rate.appendChild(h('option', { value: r }, c.tax + ' ' + r + '%')); });
      var isCustom = country.value === 'custom';
      rateField.style.display = isCustom ? 'none' : '';
      custField.style.display = isCustom ? '' : 'none';
      supplyField.style.display = country.value === 'in' ? '' : 'none';
    }
    country.addEventListener('change', syncCountry);
    box.appendChild(field('Country', country));
    box.appendChild(note);
    box.appendChild(field('Amount', amt));
    box.appendChild(rateField); box.appendChild(custField); box.appendChild(supplyField);
    box.appendChild(field('Mode', mode));
    syncCountry();
    box.appendChild(btn('Calculate', function () {
      var a = parseFloat(amt.value);
      if (!(a > 0)) { out.textContent = 'Please enter an amount.'; return; }
      var c = CONF[country.value];
      var rt = country.value === 'custom' ? parseFloat(cust.value) : parseFloat(rate.value);
      if (!(rt >= 0)) { out.textContent = 'Please enter your custom tax rate.'; return; }
      var split = country.value === 'in' ? supply.value : null;
      var r = TV.taxCalc(a, rt, mode.selectedIndex === 0 ? 'add' : 'remove', split);
      var L = [];
      if (mode.selectedIndex === 0) {
        L.push('Amount: ' + fmt(r.base));
        if (r.parts) r.parts.forEach(function (p) { L.push(p[0] + ' (' + fmt(p[1]) + '%): ' + fmt(p[2])); });
        else L.push(c.tax + ' (' + fmt(rt) + '%): ' + fmt(r.tax));
        L.push('Total with ' + c.tax + ': ' + fmt(r.total));
      } else {
        L.push('Amount before ' + c.tax + ': ' + fmt(r.base));
        if (r.parts) r.parts.forEach(function (p) { L.push(p[0] + ' included (' + fmt(p[1]) + '%): ' + fmt(p[2])); });
        else L.push(c.tax + ' included (' + fmt(rt) + '%): ' + fmt(r.tax));
        L.push('Total you entered: ' + fmt(r.total));
      }
      lines(out, L);
    }));
  }

  function tMargin(box) {
    var out = res(box);
    var cost = num({ placeholder: 'Cost price', step: 'any', value: '800' }), price = num({ placeholder: 'Selling price', step: 'any', value: '1000' });
    box.appendChild(field('Cost price', cost)); box.appendChild(field('Selling price', price));
    box.appendChild(btn('Calculate margin', function(){
      var c = parseFloat(cost.value), p = parseFloat(price.value); if (!(c>0 && p>0)) { out.textContent = 'Enter both prices.'; return; }
      var profit = p-c;
      lines(out, ['Profit per unit: ' + profit.toFixed(2), 'Profit margin: ' + (profit/p*100).toFixed(2) + '% (of selling price)', 'Markup: ' + (profit/c*100).toFixed(2) + '% (on cost)']);
    }));
  }
  function tBreakeven(box) {
    var out = res(box);
    var fixed = num({ placeholder: 'Fixed costs per month', step: 'any', value: '10000' }), price = num({ placeholder: 'Selling price per unit', step: 'any', value: '250' }), vc = num({ placeholder: 'Variable cost per unit', step: 'any', value: '150' });
    box.appendChild(field('Fixed costs (rent, salaries…)', fixed)); box.appendChild(field('Selling price per unit', price)); box.appendChild(field('Variable cost per unit (materials…)', vc));
    box.appendChild(btn('Find break-even point', function(){
      var f = parseFloat(fixed.value), p = parseFloat(price.value), v = parseFloat(vc.value);
      if (!(f>=0 && p>v)) { out.textContent = 'Selling price must be higher than the variable cost.'; return; }
      var units = Math.ceil(f/(p-v));
      lines(out, ['Break-even: ' + units.toLocaleString() + ' units per month', 'Revenue at break-even: ' + (units*p).toLocaleString(), 'Every unit after that adds ' + (p-v).toFixed(2) + ' of profit.']);
    }));
  }
  function tInvoice(box) {
    var out = res(box);
    var seller = h('input', { type: 'text', placeholder: 'Your business name' });
    var buyer = h('input', { type: 'text', placeholder: 'Customer name' });
    var items = h('textarea', { rows: '5', placeholder: 'One item per line: Description, Qty, Rate\nExample:\nLogo design, 1, 500\nBusiness cards, 100, 2' });
    var tax = num({ placeholder: 'Tax % (0 if none)', step: 'any', value: '5' });
    box.appendChild(field('From (your business)', seller)); box.appendChild(field('Bill to (customer)', buyer)); box.appendChild(field('Items', items)); box.appendChild(field('Tax %', tax));
    box.appendChild(btn('Create invoice', function(){
      var rows = items.value.split('\n').filter(Boolean), sub = 0, body = '';
      rows.forEach(function(l){ var p = l.split(','); var q = parseFloat(p[p.length-2])||0, rt = parseFloat(p[p.length-1])||0, d = p.slice(0, p.length-2).join(','); var tot = q*rt; sub += tot; body += '<tr><td style="padding:6px;border-bottom:1px solid #ddd">' + d.replace(/</g,'&lt;') + '</td><td style="padding:6px;border-bottom:1px solid #ddd;text-align:right">' + q + '</td><td style="padding:6px;border-bottom:1px solid #ddd;text-align:right">' + rt.toFixed(2) + '</td><td style="padding:6px;border-bottom:1px solid #ddd;text-align:right">' + tot.toFixed(2) + '</td></tr>'; });
      if (!sub) { out.textContent = 'Add at least one item line like "Logo design, 1, 500".'; return; }
      var tx = sub*(parseFloat(tax.value)||0)/100;
      var html = '<div style="background:#fff;color:#152030;border-radius:12px;padding:22px;font-family:Arial,sans-serif"><h1 style="margin:0;color:#0b2a5b">INVOICE</h1><p style="margin:4px 0;font-size:13px">From: <b>' + (seller.value||'').replace(/</g,'&lt;') + '</b> · Bill to: <b>' + (buyer.value||'').replace(/</g,'&lt;') + '</b> · Date: ' + new Date().toLocaleDateString('en-GB') + '</p><table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:10px"><tr><th style="text-align:left;padding:6px;border-bottom:2px solid #0b2a5b">Item</th><th style="text-align:right;padding:6px;border-bottom:2px solid #0b2a5b">Qty</th><th style="text-align:right;padding:6px;border-bottom:2px solid #0b2a5b">Rate</th><th style="text-align:right;padding:6px;border-bottom:2px solid #0b2a5b">Amount</th></tr>' + body + '</table><p style="text-align:right;font-size:14px;margin:10px 0 0">Subtotal: ' + sub.toFixed(2) + '<br>Tax: ' + tx.toFixed(2) + '<br><b style="font-size:17px">Total: ' + (sub+tx).toFixed(2) + '</b></p></div>';
      out.innerHTML = html;
      out.textContent += '';
    }));
    box.appendChild(btn('Print / Save as PDF', function(){ window.print(); }));
    out.textContent = 'Fill the boxes and tap Create invoice. Use Print to save it — choose only the invoice area by printing from a screenshot if needed.';
  }
  function tGoldenHour(box) {
    var out = res(box);
    var date = dateEntry(); date.value = new Date().toISOString().slice(0,10);
    var lat = num({ placeholder: 'Latitude', step: 'any', value: '25.2048' }), lng = num({ placeholder: 'Longitude', step: 'any', value: '55.2708' });
    box.appendChild(field('Date', date)); box.appendChild(field('Latitude (Dubai 25.20, Chennai 13.08)', lat)); box.appendChild(field('Longitude (Dubai 55.27, Chennai 80.27)', lng));
    box.appendChild(btn('Calculate sun times', function(){
      var la = parseFloat(lat.value), ln = parseFloat(lng.value), d = new Date(date.value || new Date());
      if (isNaN(la) || isNaN(ln)) { out.textContent = 'Please enter latitude and longitude.'; return; }
      var start = Date.UTC(d.getUTCFullYear(), 0, 0), N = Math.floor((d - start)/86400000);
      var lngHour = ln/15, rad = Math.PI/180;
      function calc(isRise) {
        var t = N + ((isRise ? 6 : 18) - lngHour)/24;
        var M = (0.9856*t) - 3.289; M = ((M % 360) + 360) % 360;
        var L = (M + 1.916*Math.sin(M*rad) + 0.020*Math.sin(2*M*rad) + 282.634) % 360; if (L < 0) L += 360;
        var RA = Math.atan(0.91764*Math.tan(L*rad))/rad; RA = ((RA % 360) + 360) % 360; RA += (Math.floor(L/90)*90 - Math.floor(RA/90)*90); RA /= 15;
        var sinDec = 0.39782*Math.sin(L*rad), cosDec = Math.cos(Math.asin(sinDec));
        var cosH = (Math.cos(90.833*rad) - sinDec*Math.sin(la*rad))/(cosDec*Math.cos(la*rad));
        if (cosH > 1 || cosH < -1) return null;
        var H = isRise ? 360 - Math.acos(cosH)/rad : Math.acos(cosH)/rad; H /= 15;
        var T = H + RA - 0.06571*t - 6.622, UT = ((T - lngHour) % 24 + 24) % 24;
        return UT;
      }
      function fmt(ut) { if (ut === null) return '—'; var hh = Math.floor(ut), mm = Math.round((ut-hh)*60); if (mm === 60) { hh++; mm = 0; } var ap = hh >= 12 ? 'PM' : 'AM'; var h12 = hh % 12; if (h12 === 0) h12 = 12; return h12 + ':' + ('0'+mm).slice(-2) + ' ' + ap + ' (UTC)'; }
      var sr = calc(true), ss = calc(false);
      lines(out, ['Sunrise: ' + fmt(sr), 'Morning golden hour: about 1 hour after sunrise', 'Sunset: ' + fmt(ss), 'Evening golden hour: about 1 hour before sunset', 'Times are in UTC — add your timezone offset (UAE +4, India +5:30).']);
    }));
  }
  function tDof(box) {
    var out = res(box);
    var focal = num({ placeholder: 'Focal length (mm)', step: 'any', value: '50' }), ap = num({ placeholder: 'Aperture (f-number)', step: 'any', value: '2.8' }), dist = num({ placeholder: 'Subject distance (m)', step: 'any', value: '3' });
    var sensor = h('select'); [['Full frame',0.029],['APS-C (Canon)',0.019],['APS-C (Sony/Nikon)',0.023],['Micro Four Thirds',0.015]].forEach(function(o){ sensor.appendChild(h('option',{value:o[1]},o[0])); });
    box.appendChild(field('Focal length (mm)', focal)); box.appendChild(field('Aperture (f/)', ap)); box.appendChild(field('Subject distance (m)', dist)); box.appendChild(field('Sensor', sensor));
    box.appendChild(btn('Calculate depth of field', function(){
      var f = parseFloat(focal.value), N2 = parseFloat(ap.value), s = parseFloat(dist.value)*1000, c = parseFloat(sensor.value);
      if (!(f>0 && N2>0 && s>f)) { out.textContent = 'Please check the values.'; return; }
      var H = (f*f)/(N2*c) + f, near = s*(H-f)/(H+s-2*f), far = s*(H-f)/(H-s) ;
      lines(out, ['Hyperfocal distance: ' + (H/1000).toFixed(2) + ' m', 'Sharp from: ' + (near/1000).toFixed(2) + ' m', 'Sharp to: ' + (s >= H ? 'infinity' : (far/1000).toFixed(2) + ' m'), 'Total depth of field: ' + (s >= H ? 'to infinity' : ((far-near)/1000).toFixed(2) + ' m')]);
    }));
  }
  function tPrintSize(box) {
    var out = res(box);
    var W = num({ placeholder: 'Image width (px)', step: '1', value: '6000' }), H = num({ placeholder: 'Image height (px)', step: '1', value: '4000' }), dpi = num({ placeholder: 'Print quality (DPI)', step: '1', value: '300' });
    box.appendChild(field('Image width (pixels)', W)); box.appendChild(field('Image height (pixels)', H)); box.appendChild(field('DPI (300 = top quality, 150 = large posters)', dpi));
    box.appendChild(btn('Calculate print size', function(){
      var w = parseFloat(W.value), hh = parseFloat(H.value), d = parseFloat(dpi.value); if (!(w>0 && hh>0 && d>0)) { out.textContent = 'Fill all three values.'; return; }
      lines(out, ['Largest print at ' + d + ' DPI: ' + (w/d).toFixed(1) + ' \u00D7 ' + (hh/d).toFixed(1) + ' inches', 'In centimetres: ' + (w/d*2.54).toFixed(1) + ' \u00D7 ' + (hh/d*2.54).toFixed(1) + ' cm', 'Megapixels: ' + (w*hh/1000000).toFixed(1) + ' MP']);
    }));
  }
  function t500Rule(box) {
    var out = res(box);
    var focal = num({ placeholder: 'Focal length (mm)', step: 'any', value: '24' });
    var crop = h('select'); [['Full frame',1],['APS-C Sony/Nikon (1.5\u00D7)',1.5],['APS-C Canon (1.6\u00D7)',1.6],['Micro Four Thirds (2\u00D7)',2]].forEach(function(o){ crop.appendChild(h('option',{value:o[1]},o[0])); });
    box.appendChild(field('Focal length (mm)', focal)); box.appendChild(field('Sensor', crop));
    box.appendChild(btn('Calculate max shutter speed', function(){
      var f = parseFloat(focal.value); if (!(f>0)) { out.textContent = 'Enter the focal length.'; return; }
      var s = 500/(f*parseFloat(crop.value));
      lines(out, ['500 Rule: use ' + s.toFixed(1) + ' seconds or faster for sharp stars', 'NPF rule (stricter, sharper): about ' + (s/2.5).toFixed(1) + ' seconds', 'Tip: a dark site away from city lights matters more than the exact number.']);
    }));
  }

  function tYtMoney(box) {
    var out = res(box);
    var views = num({ placeholder: 'Views per day', step: '1', value: '10000' });
    var niche = h('select');
    [['Entertainment / Vlogs',1,3],['Tech',3,8],['Finance / Business',8,20],['Kids content',0.5,2],['Education',2,6],['YouTube Shorts (any niche)',0.03,0.1]].forEach(function(o){ niche.appendChild(h('option',{value:o[1]+','+o[2]},o[0])); });
    box.appendChild(field('Views per day', views)); box.appendChild(field('Channel niche (sets the RPM range)', niche));
    box.appendChild(btn('Estimate earnings', function(){
      var v = parseFloat(views.value); if (!(v>0)) { out.textContent = 'Enter your daily views.'; return; }
      var r = niche.value.split(',').map(Number), lo = v/1000*r[0], hi = v/1000*r[1];
      function f(x){ return x.toLocaleString(undefined, { maximumFractionDigits: 0 }); }
      lines(out, ['Estimated per day: $' + f(lo) + ' – $' + f(hi), 'Estimated per month: $' + f(lo*30) + ' – $' + f(hi*30), 'Estimated per year: $' + f(lo*365) + ' – $' + f(hi*365), 'Honest note: this is a rough estimate from typical RPM ranges. Real earnings depend on audience country, watch time and season — many channels earn outside this range.']);
    }));
  }
  function tHashtags(box) {
    var out = res(box);
    var kw = h('input', { type: 'text', placeholder: 'Your topic — e.g. street food' });
    var topic = h('select');
    var BANK = {
      'Photography': ['#photography','#photooftheday','#instaphoto','#photographer','#naturephotography','#portraitphotography','#streetphotography','#travelphotography','#photographylovers','#capturethemoment'],
      'Food': ['#foodie','#foodphotography','#instafood','#foodstagram','#yummy','#foodblogger','#homecooking','#foodlover','#tasty','#streetfood'],
      'Travel': ['#travel','#wanderlust','#travelgram','#instatravel','#travelphotography','#explore','#adventure','#vacation','#travelblogger','#beautifuldestinations'],
      'Fitness': ['#fitness','#gym','#workout','#fitnessmotivation','#training','#health','#fit','#gymlife','#exercise','#bodybuilding'],
      'Business': ['#business','#entrepreneur','#smallbusiness','#startup','#marketing','#success','#businessowner','#hustle','#entrepreneurlife','#branding'],
      'Music': ['#music','#musician','#instamusic','#livemusic','#newmusic','#singer','#musicvideo','#musiclover','#producer','#indiemusic'],
      'Fashion': ['#fashion','#style','#ootd','#fashionblogger','#instafashion','#outfitoftheday','#fashionstyle','#streetstyle','#moda','#lookbook'],
      'Film & Video': ['#filmmaking','#cinematography','#videography','#filmmaker','#cinematic','#videoediting','#shortfilm','#behindthescenes','#director','#filmproduction'],
      'Tech': ['#technology','#tech','#gadgets','#innovation','#smartphone','#techreview','#instatech','#android','#iphone','#technews']
    };
    Object.keys(BANK).forEach(function(k){ topic.appendChild(h('option', null, k)); });
    box.appendChild(field('Your topic (optional)', kw)); box.appendChild(field('Category', topic));
    box.appendChild(btn('Generate hashtags', function(){
      var tags = BANK[topic.value].slice();
      if (kw.value.trim()) { var mine = '#' + kw.value.trim().toLowerCase().replace(/[^a-z0-9 ]/g,'').replace(/ +/g,''); if (mine.length > 1) tags.unshift(mine); }
      out.textContent = tags.join(' ');
    }));
    box.appendChild(btn('Copy hashtags', function(){ copyText(out.textContent, out, 'Hashtags copied.'); }));
    out.textContent = 'Pick a category — about 10 well-matched hashtags beat 30 random ones.';
  }
  function tVideoSize(box) {
    var out = res(box);
    var dur = num({ placeholder: 'Duration (minutes)', step: 'any', value: '10' });
    var br = h('select'); [['4K video (45 Mbps)',45],['1080p high quality (16 Mbps)',16],['1080p standard (8 Mbps)',8],['720p (5 Mbps)',5],['Audio only (0.32 Mbps)',0.32]].forEach(function(o){ br.appendChild(h('option',{value:o[1]},o[0])); });
    box.appendChild(field('Duration (minutes)', dur)); box.appendChild(field('Quality / bitrate', br));
    box.appendChild(btn('Calculate file size', function(){
      var d = parseFloat(dur.value); if (!(d>0)) { out.textContent = 'Enter the duration.'; return; }
      var mb = parseFloat(br.value)*d*60/8;
      lines(out, ['Estimated size: ' + (mb >= 1024 ? (mb/1024).toFixed(2) + ' GB' : mb.toFixed(0) + ' MB'), 'Real files vary a little with content — busy scenes compress less than still ones.']);
    }));
  }
  function tUploadTime(box) {
    var out = res(box);
    var size = num({ placeholder: 'File size', step: 'any', value: '2' });
    var unit = h('select'); ['GB','MB'].forEach(function(u){ unit.appendChild(h('option', null, u)); });
    var speed = num({ placeholder: 'Upload speed (Mbps)', step: 'any', value: '20' });
    box.appendChild(field('File size', size)); box.appendChild(field('Unit', unit)); box.appendChild(field('Upload speed (Mbps) — check your plan or a speed test', speed));
    box.appendChild(btn('Calculate upload time', function(){
      var s = parseFloat(size.value), sp = parseFloat(speed.value); if (!(s>0 && sp>0)) { out.textContent = 'Enter size and speed.'; return; }
      var mbits = s*(unit.value === 'GB' ? 8192 : 8), secs = mbits/sp;
      var hh = Math.floor(secs/3600), mm = Math.floor((secs%3600)/60), ss2 = Math.round(secs%60);
      lines(out, ['Upload time: about ' + (hh ? hh + ' hr ' : '') + mm + ' min ' + ss2 + ' sec', 'Tip: upload overnight or schedule the post — most platforms let you upload early and publish later.']);
    }));
  }
  function tSlowMo(box) {
    var out = res(box);
    var rec = num({ placeholder: 'Recorded at (fps)', step: 'any', value: '120' }), play = num({ placeholder: 'Played back at (fps)', step: 'any', value: '24' }), len = num({ placeholder: 'Clip length (seconds)', step: 'any', value: '10' });
    box.appendChild(field('Recorded frame rate (fps)', rec)); box.appendChild(field('Playback frame rate (fps)', play)); box.appendChild(field('Real clip length (seconds)', len));
    box.appendChild(btn('Calculate slow motion', function(){
      var r = parseFloat(rec.value), p = parseFloat(play.value), l = parseFloat(len.value); if (!(r>0 && p>0 && l>0)) { out.textContent = 'Fill all three values.'; return; }
      var factor = r/p, dur = l*factor;
      lines(out, ['Slow-down factor: ' + factor.toFixed(2) + '\u00D7 slower', 'On screen it will run: ' + dur.toFixed(1) + ' seconds', factor <= 1 ? 'Note: recording at or below playback speed gives no slow motion.' : 'Smooth slow motion needs the recorded rate to be a clean multiple of playback.']);
    }));
  }
  function tFilmStorage(box) {
    var out = res(box);
    var br = num({ placeholder: 'Bitrate (Mbps)', step: 'any', value: '100' });
    var hrs = num({ placeholder: 'Hours shot per day', step: 'any', value: '2' }), days = num({ placeholder: 'Shooting days', step: '1', value: '3' });
    box.appendChild(field('Camera bitrate (Mbps) — check your camera menu', br)); box.appendChild(field('Hours per day', hrs)); box.appendChild(field('Shooting days', days));
    box.appendChild(btn('Calculate storage', function(){
      var b = parseFloat(br.value), hh = parseFloat(hrs.value), d = parseFloat(days.value); if (!(b>0 && hh>0 && d>0)) { out.textContent = 'Fill all three values.'; return; }
      var gb = b*3600/8/1000*hh*d;
      lines(out, ['Total footage: about ' + (gb >= 1000 ? (gb/1000).toFixed(2) + ' TB' : gb.toFixed(0) + ' GB'), 'Per day: ' + (b*3600/8/1000*hh).toFixed(0) + ' GB — carry at least double in cards and backup drives.', 'Rule of every set: two copies before any card is formatted.']);
    }));
  }
  function tCallSheet(box) {
    var out = res(box);
    var prod = h('input', { type: 'text', placeholder: 'Film / project name' });
    var date = dateEntry(), call = h('input', { type: 'text', placeholder: 'Call time — e.g. 6:30 AM' });
    var loc = h('input', { type: 'text', placeholder: 'Location' });
    var scenes = h('textarea', { rows: '4', placeholder: 'Scenes today — one per line' });
    var cast = h('textarea', { rows: '3', placeholder: 'Cast & crew — one per line' });
    box.appendChild(field('Production', prod)); box.appendChild(field('Shoot date', date)); box.appendChild(field('Call time', call)); box.appendChild(field('Location', loc)); box.appendChild(field('Scenes', scenes)); box.appendChild(field('Cast & crew', cast));
    box.appendChild(btn('Create call sheet', function(){
      function esc(t){ return (t||'').replace(/</g,'&lt;'); }
      function list(t){ return (t||'').split('\n').filter(Boolean).map(function(l){ return '<p style="margin:0 0 4px;font-size:14px">' + esc(l) + '</p>'; }).join(''); }
      out.innerHTML = '<div style="background:#fff;color:#152030;border-radius:12px;padding:22px;font-family:Arial,sans-serif"><h1 style="margin:0;color:#0b2a5b">CALL SHEET</h1><p style="font-size:15px;margin:6px 0"><b>' + esc(prod.value || 'Production') + '</b></p><p style="font-size:14px;margin:2px 0">Date: ' + esc(date.value) + ' · Call time: <b>' + esc(call.value) + '</b></p><p style="font-size:14px;margin:2px 0">Location: ' + esc(loc.value) + '</p><h3 style="color:#0b2a5b;margin:14px 0 4px">Scenes</h3>' + list(scenes.value) + '<h3 style="color:#0b2a5b;margin:14px 0 4px">Cast & Crew</h3>' + list(cast.value) + '</div>';
    }));
    box.appendChild(btn('Print / Save as PDF', function(){ window.print(); }));
    out.textContent = 'Fill the boxes, create the sheet, then print or save it as a PDF to share with the team.';
  }
  function tShotList(box) {
    var out = res(box);
    var ta = h('textarea', { rows: '7', placeholder: 'One shot per line: Scene, Shot type, Description\nExample:\n1, Wide, Village street at dawn\n1, Close-up, Hero sees the letter' });
    box.appendChild(field('Shots', ta));
    box.appendChild(btn('Build shot list', function(){
      var rows = ta.value.split('\n').filter(Boolean);
      if (!rows.length) { out.textContent = 'Add at least one shot line.'; return; }
      function esc(t){ return (t||'').replace(/</g,'&lt;'); }
      var body = rows.map(function(l, i){ var p = l.split(','); return '<tr><td style="padding:6px;border-bottom:1px solid #ddd">' + (i+1) + '</td><td style="padding:6px;border-bottom:1px solid #ddd">' + esc(p[0]||'') + '</td><td style="padding:6px;border-bottom:1px solid #ddd">' + esc(p[1]||'') + '</td><td style="padding:6px;border-bottom:1px solid #ddd">' + esc(p.slice(2).join(',')) + '</td></tr>'; }).join('');
      out.innerHTML = '<div style="background:#fff;color:#152030;border-radius:12px;padding:18px;font-family:Arial,sans-serif"><table style="width:100%;border-collapse:collapse;font-size:14px"><tr><th style="text-align:left;padding:6px;border-bottom:2px solid #0b2a5b">#</th><th style="text-align:left;padding:6px;border-bottom:2px solid #0b2a5b">Scene</th><th style="text-align:left;padding:6px;border-bottom:2px solid #0b2a5b">Shot</th><th style="text-align:left;padding:6px;border-bottom:2px solid #0b2a5b">Description</th></tr>' + body + '</table></div>';
    }));
    box.appendChild(btn('Print / Save as PDF', function(){ window.print(); }));
  }

  function tScanner(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'image/*' });
    var mode = h('select'); ['Colour scan','Greyscale','Black & white document'].forEach(function(o){ mode.appendChild(h('option', null, o)); });
    var th = h('input', { type: 'range', min: '80', max: '220', value: '150' });
    var cv = h('canvas', { style: 'max-width:100%;border-radius:12px;display:none' });
    var img = null;
    function draw() {
      if (!img) return;
      var scale = Math.min(1, 1500/Math.max(img.width, img.height));
      cv.width = Math.round(img.width*scale); cv.height = Math.round(img.height*scale);
      var ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, cv.width, cv.height);
      var id = ctx.getImageData(0, 0, cv.width, cv.height), d = id.data, m = mode.selectedIndex, t = parseInt(th.value);
      for (var i = 0; i < d.length; i += 4) {
        var g = 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2];
        if (m === 0) { var f = 1.25; d[i] = (d[i]-128)*f + 140; d[i+1] = (d[i+1]-128)*f + 140; d[i+2] = (d[i+2]-128)*f + 140; }
        else if (m === 1) { var g2 = (g-128)*1.3 + 138; d[i] = d[i+1] = d[i+2] = g2; }
        else { var v = g > t ? 255 : 30; d[i] = d[i+1] = d[i+2] = v; }
      }
      ctx.putImageData(id, 0, 0); cv.style.display = 'block';
      out.textContent = 'Scan ready — download it as an image or a PDF.';
    }
    file.addEventListener('change', function(){
      var f = file.files[0]; if (!f) return;
      img = new Image(); img.onload = function(){ draw(); URL.revokeObjectURL(img.src); }; img.src = URL.createObjectURL(f);
    });
    [mode, th].forEach(function(el){ el.addEventListener('input', draw); });
    box.appendChild(field('Photo of the document', file));
    var row = h('div'); row.appendChild(field('Scan style', mode)); row.appendChild(field('B&W sharpness', th)); box.appendChild(row);
    box.appendChild(cv);
    box.appendChild(btn('Download scanned image', function(){ if (!img) { out.textContent = 'Choose a photo first.'; return; } var a = h('a', { href: cv.toDataURL('image/png'), download: 'scan.png' }); a.click(); }));
    box.appendChild(btn('Download as PDF', function(){
      if (!img) { out.textContent = 'Choose a photo first.'; return; }
      if (!window.jspdf) { out.textContent = 'PDF library is still loading — try again in a few seconds.'; return; }
      var pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
      var pw = 210, ph = 297, iw = pw - 16, ih = iw*cv.height/cv.width; if (ih > ph - 16) { ih = ph - 16; iw = ih*cv.width/cv.height; }
      pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', (pw-iw)/2, 8, iw, ih); pdf.save('scan.pdf');
    }));
    out.textContent = 'Take a photo of any paper — bill, certificate, notes — and turn it into a clean scan. Everything happens on your device.';
  }
  function tNotes(box) {
    var KEY = 'gearqo-notes';
    var saveTimer = null;
    var notes = load();
    var currentId = null;

    function uid() { return 'n' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36); }
    function load() {
      var a = [];
      try { a = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { a = []; }
      if (!Array.isArray(a)) a = [];
      a.forEach(function (n) {
        if (!n.id) n.id = uid();
        if (!n.u) n.u = Date.now();
        if (typeof n.t !== 'string') n.t = '';
        if (typeof n.b !== 'string') n.b = '';
      });
      a.sort(function (x, y) { return y.u - x.u; });
      return a;
    }
    function persist() {
      try { localStorage.setItem(KEY, JSON.stringify(notes)); return true; } catch (e) { return false; }
    }
    function current() {
      for (var i = 0; i < notes.length; i++) if (notes[i].id === currentId) return notes[i];
      return null;
    }
    function relTime(ts) {
      var s = Math.floor((Date.now() - ts) / 1000);
      if (s < 45) return 'just now';
      var m = Math.floor(s / 60);
      if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
      var hh = Math.floor(m / 60);
      if (hh < 24) return hh + (hh === 1 ? ' hour ago' : ' hours ago');
      var d = Math.floor(hh / 24);
      if (d < 30) return d + (d === 1 ? ' day ago' : ' days ago');
      var dt = new Date(ts);
      return dt.getDate() + '/' + (dt.getMonth() + 1) + '/' + dt.getFullYear();
    }
    function wordCount(v) { var t = v.trim(); return t === '' ? 0 : t.split(/\s+/).length; }

    var topRow = h('div', { style: 'display:flex;align-items:center;gap:10px;flex-wrap:wrap' });
    var newBtn = btn('New note', function () { newNote(); });
    var saved = h('span', { style: 'margin-left:auto;font-size:.85rem;color:#9fe8b1', 'aria-live': 'polite' }, '');
    topRow.appendChild(newBtn); topRow.appendChild(saved);
    box.appendChild(topRow);

    var title = h('input', { type: 'text', placeholder: 'Note title', 'aria-label': 'Note title', style: 'display:block;width:100%;max-width:100%;padding:10px;border:1px solid #2a3757;border-radius:8px;font:inherit;font-weight:700;margin-top:4px;background:#0b1120;color:#eef2ff' });
    var body = h('textarea', { rows: '12', placeholder: 'Write your note…', 'aria-label': 'Note text', style: 'line-height:1.55' });
    box.appendChild(field('Title', title));
    box.appendChild(field('Note', body));

    var meta = h('div', { style: 'display:flex;gap:14px;flex-wrap:wrap;font-size:.85rem;color:#9aa7ba;margin-top:6px' });
    var counts = h('span'); var edited = h('span');
    meta.appendChild(counts); meta.appendChild(edited);
    box.appendChild(meta);

    var btnRow = h('div');
    btnRow.appendChild(btn('Download .txt', function () { download(); }));
    btnRow.appendChild(btn('Copy', function () { copyNote(); }));
    btnRow.appendChild(btn('Clear', function () { clearNote(); }));
    box.appendChild(btnRow);

    var listHead = h('h3', { style: 'margin:18px 0 6px;font-size:1rem;color:#f5edd8' }, 'Your notes');
    var list = h('div');
    box.appendChild(listHead); box.appendChild(list);

    function setSaved(txt, warn) {
      saved.textContent = txt;
      saved.style.color = warn ? '#f0a3a3' : '#9fe8b1';
    }
    function updateMeta() {
      var v = body.value;
      counts.textContent = v.length + (v.length === 1 ? ' character' : ' characters') + ' · ' + wordCount(v) + (wordCount(v) === 1 ? ' word' : ' words');
      var n = current();
      edited.textContent = n ? 'Last edited ' + relTime(n.u) : '';
    }
    function renderList() {
      list.innerHTML = '';
      listHead.textContent = 'Your notes (' + notes.length + ')';
      if (!notes.length) { list.appendChild(h('p', { style: 'color:#9aa7ba;margin:4px 0' }, 'No notes yet. Start writing above — your note saves itself as you type.')); return; }
      notes.forEach(function (n) {
        var row = h('div', { style: 'display:flex;align-items:center;gap:8px;border:1px solid ' + (n.id === currentId ? '#cfa14f' : '#2a3757') + ';background:' + (n.id === currentId ? 'rgba(236,201,135,.07)' : '#0b1120') + ';border-radius:10px;padding:9px 10px;margin:7px 0' });
        var open = h('button', { type: 'button', style: 'flex:1;min-width:0;background:none;border:0;color:inherit;font:inherit;text-align:left;cursor:pointer;padding:0' });
        var t = h('b', { style: 'display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis' }, n.t || 'Untitled note');
        var snip = (n.b || '').replace(/\s+/g, ' ').trim();
        var sub = h('span', { style: 'display:block;font-size:.8rem;color:#9aa7ba;white-space:nowrap;overflow:hidden;text-overflow:ellipsis' }, 'Edited ' + relTime(n.u) + (snip ? ' · ' + snip : ''));
        open.appendChild(t); open.appendChild(sub);
        open.addEventListener('click', function () { openNote(n.id); body.focus(); });
        var del = h('button', { type: 'button', 'class': 'btn', style: 'margin:0;padding:6px 11px;background:#26314e;color:#f3c1c1;box-shadow:none', 'aria-label': 'Delete note' }, 'Delete');
        del.addEventListener('click', function () { deleteNote(n.id); });
        row.appendChild(open); row.appendChild(del);
        list.appendChild(row);
      });
    }
    function openNote(id) {
      currentId = id;
      var n = current();
      title.value = n ? n.t : '';
      body.value = n ? n.b : '';
      setSaved(n ? 'Saved' : '', false);
      updateMeta(); renderList();
    }
    function newNote() {
      var n = { id: uid(), t: '', b: '', u: Date.now() };
      notes.unshift(n);
      persist();
      openNote(n.id);
      title.focus();
    }
    function ensureNote() {
      var n = current();
      if (n) return n;
      n = { id: uid(), t: '', b: '', u: Date.now() };
      notes.unshift(n);
      currentId = n.id;
      return n;
    }
    function scheduleSave() {
      setSaved('Saving…', false);
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        if (persist()) setSaved('Saved ✓', false); else setSaved('Could not save — browser storage is full', true);
        renderList(); updateMeta();
      }, 350);
    }
    function onEdit() {
      var n = ensureNote();
      n.t = title.value; n.b = body.value; n.u = Date.now();
      notes.sort(function (x, y) { return y.u - x.u; });
      updateMeta();
      scheduleSave();
    }
    function deleteNote(id) {
      var n = null, i;
      for (i = 0; i < notes.length; i++) if (notes[i].id === id) n = notes[i];
      if (!n) return;
      if (!window.confirm('Delete this note' + (n.t ? ' (“' + n.t + '”)' : '') + '? This cannot be undone.')) return;
      notes = notes.filter(function (x) { return x.id !== id; });
      persist();
      if (currentId === id) { if (notes.length) openNote(notes[0].id); else { currentId = null; title.value = ''; body.value = ''; setSaved('', false); updateMeta(); renderList(); } }
      else renderList();
    }
    function clearNote() {
      if (!body.value && !title.value) return;
      if (!window.confirm('Clear this note? The note stays in your list, emptied.')) return;
      var n = ensureNote();
      title.value = ''; body.value = ''; n.t = ''; n.b = ''; n.u = Date.now();
      persist(); setSaved('Saved ✓', false); updateMeta(); renderList();
      body.focus();
    }
    function copyNote() {
      var text = (title.value ? title.value + '\n\n' : '') + body.value;
      function done() { setSaved('Copied ✓', false); }
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(done, function () { fallback(); }); }
      else fallback();
      function fallback() { body.select(); try { document.execCommand('copy'); } catch (e) {} done(); }
    }
    function download() {
      var name = (title.value || 'note').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'note';
      var text = (title.value ? title.value + '\n\n' : '') + body.value;
      var a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name + '.txt' });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    }
    title.addEventListener('input', onEdit);
    body.addEventListener('input', onEdit);
    if (notes.length) openNote(notes[0].id); else { updateMeta(); renderList(); }
  }
  function tSnippets(box) {
    var out = res(box);
    var KEY = 'gearqo-snippets';
    var title = h('input', { type: 'text', placeholder: 'Snippet name — e.g. Centre a div' });
    var lang = h('select'); ['JavaScript','HTML','CSS','Python','SQL','Other'].forEach(function(o){ lang.appendChild(h('option', null, o)); });
    var code = h('textarea', { rows: '6', placeholder: 'Paste your code…' });
    var list = h('div');
    function load() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
    function saveAll(a) { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) {} }
    function render() {
      var a = load(); list.innerHTML = '';
      if (!a.length) { list.appendChild(h('p', null, 'No snippets saved yet.')); return; }
      a.forEach(function(n, i) {
        var row = h('div', { style: 'display:flex;gap:8px;align-items:center;margin:6px 0' });
        row.appendChild(h('b', { style: 'flex:1' }, (n.t || 'Snippet') + ' · ' + n.l));
        row.appendChild(btn('Copy', function(){ copyText(n.c, out, 'Snippet copied.'); }));
        row.appendChild(btn('Delete', function(){ var x = load(); x.splice(i, 1); saveAll(x); render(); }));
        list.appendChild(row);
      });
    }
    box.appendChild(field('Name', title)); box.appendChild(field('Language', lang)); box.appendChild(field('Code', code));
    box.appendChild(btn('Save snippet', function(){ if (!code.value.trim()) { out.textContent = 'Paste some code first.'; return; } var a = load(); a.unshift({ t: title.value, l: lang.value, c: code.value }); saveAll(a); render(); out.textContent = 'Snippet saved in this browser.'; }));
    box.appendChild(list); render();
    out.textContent = 'Your personal code library — saved only in this browser.';
  }

  function tRedact(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'image/*' });
    var cv = h('canvas', { style: 'max-width:100%;border-radius:12px;display:none;touch-action:none;cursor:crosshair' });
    var img = null, boxes = [], drag = null;
    function redraw() {
      if (!img) return;
      var ctx = cv.getContext('2d');
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      ctx.fillStyle = '#000';
      boxes.forEach(function(b){ ctx.fillRect(b.x, b.y, b.w, b.h); });
      if (drag) ctx.fillRect(drag.x, drag.y, drag.w, drag.h);
    }
    function pos(e) {
      var r = cv.getBoundingClientRect();
      return { x: (e.clientX - r.left)*cv.width/r.width, y: (e.clientY - r.top)*cv.height/r.height };
    }
    file.addEventListener('change', function(){
      var f = file.files[0]; if (!f) return;
      img = new Image();
      img.onload = function(){
        var scale = Math.min(1, 1600/Math.max(img.width, img.height));
        cv.width = Math.round(img.width*scale); cv.height = Math.round(img.height*scale);
        boxes = []; cv.style.display = 'block'; redraw(); URL.revokeObjectURL(img.src);
        out.textContent = 'Now drag over every name, number or detail you want to hide.';
      };
      img.src = URL.createObjectURL(f);
    });
    cv.addEventListener('pointerdown', function(e){ if (!img) return; var p = pos(e); drag = { x: p.x, y: p.y, w: 0, h: 0, sx: p.x, sy: p.y }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', function(e){ if (!drag) return; var p = pos(e); drag.x = Math.min(drag.sx, p.x); drag.y = Math.min(drag.sy, p.y); drag.w = Math.abs(p.x - drag.sx); drag.h = Math.abs(p.y - drag.sy); redraw(); });
    cv.addEventListener('pointerup', function(){ if (!drag) return; if (drag.w > 4 && drag.h > 4) boxes.push({ x: drag.x, y: drag.y, w: drag.w, h: drag.h }); drag = null; redraw(); out.textContent = boxes.length + ' area(s) hidden. Download when you are done.'; });
    box.appendChild(field('Photo or screenshot of the document', file));
    box.appendChild(cv);
    box.appendChild(btn('Undo last box', function(){ boxes.pop(); redraw(); }));
    box.appendChild(btn('Clear all boxes', function(){ boxes = []; redraw(); }));
    box.appendChild(btn('Download redacted image', function(){
      if (!img) { out.textContent = 'Choose an image first.'; return; }
      redraw();
      var a = h('a', { href: cv.toDataURL('image/png'), download: 'redacted.png' }); a.click();
      out.textContent = 'Downloaded. The black boxes are burned into this image — the hidden details cannot be recovered from it.';
    }));
    out.textContent = 'Hide names, phone numbers, account numbers and addresses before you share a document. The photo never leaves your device.';
  }

  function wavBlob(buffer) {
    var nCh = Math.min(2, buffer.numberOfChannels), len = buffer.length, rate = buffer.sampleRate;
    var bytes = 44 + len*nCh*2, ab = new ArrayBuffer(bytes), v = new DataView(ab);
    function ws(off, s) { for (var i = 0; i < s.length; i++) v.setUint8(off+i, s.charCodeAt(i)); }
    ws(0, 'RIFF'); v.setUint32(4, bytes-8, true); ws(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, nCh, true); v.setUint32(24, rate, true); v.setUint32(28, rate*nCh*2, true); v.setUint16(32, nCh*2, true); v.setUint16(34, 16, true);
    ws(36, 'data'); v.setUint32(40, len*nCh*2, true);
    var chans = []; for (var c = 0; c < nCh; c++) chans.push(buffer.getChannelData(c));
    var off = 44;
    for (var i = 0; i < len; i++) for (var c2 = 0; c2 < nCh; c2++) { var s = Math.max(-1, Math.min(1, chans[c2][i])); v.setInt16(off, s < 0 ? s*0x8000 : s*0x7FFF, true); off += 2; }
    return new Blob([ab], { type: 'audio/wav' });
  }
  function saveBlob(blob, name) { var a = h('a', { href: URL.createObjectURL(blob), download: name }); a.click(); }
  function decodeFile(file, out, cb) {
    out.textContent = 'Reading the audio…';
    var ac = new (window.AudioContext || window.webkitAudioContext)();
    file.arrayBuffer().then(function(ab){ return ac.decodeAudioData(ab); }).then(function(buf){ cb(buf); }).catch(function(){ out.textContent = 'That file could not be read as audio. Try an MP3 or WAV file.'; });
  }

  /* ---------- MP3 Noise Cleaner — spectral-gate noise reduction (pure DSP on TV, unit-tested) ----------
     Steady-noise removal: estimate the noise spectrum from the quietest frames of the
     recording itself, then gate every frame against it (spectral subtraction with a
     floor, smoothed across frequency and time so the result stays natural). */
  var NC_N = 2048, NC_HOP = 512;
  var NC_WIN = new Float32Array(NC_N);
  for (var nci = 0; nci < NC_N; nci++) NC_WIN[nci] = 0.5 - 0.5 * Math.cos(2 * Math.PI * nci / NC_N);
  TV.NC_PRESETS = {
    light: { alpha: 1.0, floor: 0.30 },
    medium: { alpha: 1.7, floor: 0.15 },
    strong: { alpha: 2.6, floor: 0.07 }
  };
  function ncFft(re, im) {
    var n = re.length, i, j = 0, bit, len, a, b, tr, ti, ur, ui, vr, vi, wr, wi, wpr, wpi, t;
    for (i = 1; i < n; i++) {
      bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { tr = re[i]; re[i] = re[j]; re[j] = tr; ti = im[i]; im[i] = im[j]; im[j] = ti; }
    }
    for (len = 2; len <= n; len <<= 1) {
      var ang = -2 * Math.PI / len;
      wpr = Math.cos(ang); wpi = Math.sin(ang);
      for (i = 0; i < n; i += len) {
        wr = 1; wi = 0;
        for (j = 0; j < len / 2; j++) {
          a = i + j; b = a + len / 2;
          ur = re[a]; ui = im[a];
          vr = re[b] * wr - im[b] * wi; vi = re[b] * wi + im[b] * wr;
          re[a] = ur + vr; im[a] = ui + vi;
          re[b] = ur - vr; im[b] = ui - vi;
          t = wr * wpr - wi * wpi; wi = wr * wpi + wi * wpr; wr = t;
        }
      }
    }
  }
  function ncIfft(re, im) {
    var n = re.length, i;
    for (i = 0; i < n; i++) im[i] = -im[i];
    ncFft(re, im);
    for (i = 0; i < n; i++) { re[i] /= n; im[i] = -im[i] / n; }
  }
  /* channels: array of Float32Array of equal length. Resolves {channels, beforeDb, afterDb}
     where the dB values are the measured background-noise level in the quietest frames. */
  TV.ncClean = function (channels, presetKey, onProgress) {
    var P = TV.NC_PRESETS[presetKey] || TV.NC_PRESETS.medium;
    var nCh = channels.length, len = channels[0].length, c, i, f, k;
    var pad = NC_N, Lp = len + 2 * pad, half = NC_N / 2 + 1;
    var F = Math.max(1, Math.floor((Lp - NC_N) / NC_HOP) + 1);
    var padded = [];
    for (c = 0; c < nCh; c++) { var pc = new Float32Array(Lp); pc.set(channels[c], pad); padded.push(pc); }
    /* frame loudness on the channel mix (subsampled step 2 — plenty for a loudness ranking) */
    var rms = new Float32Array(F);
    for (f = 0; f < F; f++) {
      var s0 = f * NC_HOP, acc = 0;
      for (c = 0; c < nCh; c++) { var d0 = padded[c]; for (i = 0; i < NC_N; i += 2) { var v0 = d0[s0 + i]; acc += v0 * v0; } }
      rms[f] = Math.sqrt(acc / ((NC_N / 2) * nCh));
    }
    /* quietest frames carry the noise profile; drop pure digital-silence frames when real ones exist */
    var order = []; for (f = 0; f < F; f++) order.push(f);
    order.sort(function (a, b) { return rms[a] - rms[b]; });
    var band = order.slice(0, Math.max(4, Math.floor(F * 0.25)));
    var real = band.filter(function (fi) { return rms[fi] > 1e-5; });
    var quiet = (real.length >= 4 ? real : band).slice(0, 300);
    var beforeAcc = 0; for (i = 0; i < quiet.length; i++) beforeAcc += rms[quiet[i]];
    var beforeRms = quiet.length ? beforeAcc / quiet.length : 0;
    /* average magnitude spectrum of the quiet frames, per channel */
    var re = new Float32Array(NC_N), im = new Float32Array(NC_N);
    var noise = [];
    for (c = 0; c < nCh; c++) {
      var accN = new Float32Array(half), dN = padded[c];
      for (var qi = 0; qi < quiet.length; qi++) {
        var s1 = quiet[qi] * NC_HOP;
        for (i = 0; i < NC_N; i++) { re[i] = dN[s1 + i] * NC_WIN[i]; im[i] = 0; }
        ncFft(re, im);
        for (k = 0; k < half; k++) accN[k] += Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      }
      for (k = 0; k < half; k++) accN[k] /= (quiet.length || 1);
      noise.push(accN);
    }
    var wsum = new Float32Array(Lp), outs = [];
    function processChannel(ci) {
      return new Promise(function (resolve) {
        var d = padded[ci], Nz = noise[ci], out = new Float32Array(Lp);
        var prevG = new Float32Array(half), G = new Float32Array(half), Gs = new Float32Array(half);
        for (k = 0; k < half; k++) prevG[k] = 1;
        var fr = 0;
        function step() {
          var end = Math.min(F, fr + 150);
          for (; fr < end; fr++) {
            var s0 = fr * NC_HOP;
            for (i = 0; i < NC_N; i++) { re[i] = d[s0 + i] * NC_WIN[i]; im[i] = 0; }
            ncFft(re, im);
            for (k = 0; k < half; k++) {
              var M = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
              var g = M > 1e-9 ? (M - P.alpha * Nz[k]) / M : P.floor;
              G[k] = g < P.floor ? P.floor : (g > 1 ? 1 : g);
            }
            for (k = 0; k < half; k++) {
              var gs = 0.25 * G[Math.max(0, k - 1)] + 0.5 * G[k] + 0.25 * G[Math.min(half - 1, k + 1)];
              if (gs < prevG[k]) gs = 0.55 * prevG[k] + 0.45 * gs;
              Gs[k] = gs; prevG[k] = gs;
            }
            for (k = 0; k < half; k++) { re[k] *= Gs[k]; im[k] *= Gs[k]; }
            for (k = half; k < NC_N; k++) { var kk = NC_N - k; re[k] *= Gs[kk]; im[k] *= Gs[kk]; }
            ncIfft(re, im);
            for (i = 0; i < NC_N; i++) { out[s0 + i] += re[i] * NC_WIN[i]; if (ci === 0) wsum[s0 + i] += NC_WIN[i] * NC_WIN[i]; }
          }
          if (onProgress) onProgress((ci + fr / F) / nCh);
          if (fr < F) setTimeout(step, 0); else resolve(out);
        }
        step();
      });
    }
    var chain = Promise.resolve();
    for (c = 0; c < nCh; c++) (function (ci) {
      chain = chain.then(function () { return processChannel(ci); }).then(function (o) { outs[ci] = o; });
    })(c);
    return chain.then(function () {
      /* measured noise level after cleaning, over the same quiet frames */
      var afterAcc = 0;
      for (var qi2 = 0; qi2 < quiet.length; qi2++) {
        var s2 = quiet[qi2] * NC_HOP, a2 = 0;
        for (c = 0; c < nCh; c++) { var dA = outs[c]; for (i = 0; i < NC_N; i += 2) { var w = wsum[s2 + i]; var vA = w > 1e-3 ? dA[s2 + i] / w : 0; a2 += vA * vA; } }
        afterAcc += Math.sqrt(a2 / ((NC_N / 2) * nCh));
      }
      var afterRms = quiet.length ? afterAcc / quiet.length : 0;
      var result = [], peak = 0;
      for (c = 0; c < nCh; c++) {
        var o = new Float32Array(len);
        for (i = 0; i < len; i++) { var w2 = wsum[i + pad]; o[i] = w2 > 1e-3 ? outs[c][i + pad] / w2 : 0; if (Math.abs(o[i]) > peak) peak = Math.abs(o[i]); }
        result.push(o);
      }
      if (peak > 0.98) { var sc = 0.98 / peak; for (c = 0; c < nCh; c++) for (i = 0; i < len; i++) result[c][i] *= sc; }
      function toDb(x) { return x > 0 ? Math.round(20 * Math.log(x) / Math.LN10 * 10) / 10 : -100; }
      return { channels: result, beforeDb: toDb(beforeRms), afterDb: toDb(afterRms) };
    });
  };
  function tVocalRemover(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'audio/*' });
    var mode = h('select'); ['Remove vocals (karaoke / instrumental)','Extract the centre (usually the voice)'].forEach(function(o){ mode.appendChild(h('option', null, o)); });
    box.appendChild(field('Song file (MP3, WAV…)', file)); box.appendChild(field('Mode', mode));
    box.appendChild(btn('Process and download', function(){
      var f = file.files[0]; if (!f) { out.textContent = 'Choose a song file first.'; return; }
      decodeFile(f, out, function(buf){
        var n = buf.length, off = new OfflineAudioContext(2, n, buf.sampleRate), src = off.createBufferSource(); src.buffer = buf;
        var proc = off.createScriptProcessor ? null : null;
        var gainNode = off.createGain(); src.connect(gainNode); gainNode.connect(off.destination); src.start();
        // channel math is done after render by mixing manually below
        off.startRendering().then(function(){
          var L = buf.numberOfChannels > 0 ? buf.getChannelData(0) : null, R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
          var outBuf = new OfflineAudioContext(2, n, buf.sampleRate).createBuffer(2, n, buf.sampleRate);
          var oL = outBuf.getChannelData(0), oR = outBuf.getChannelData(1), extract = mode.selectedIndex === 1;
          for (var i = 0; i < n; i++) { var val = extract ? (L[i]+R[i])/2 : (L[i]-R[i])/2; oL[i] = val; oR[i] = val; }
          saveBlob(wavBlob(outBuf), extract ? 'vocals.wav' : 'instrumental.wav');
          out.textContent = 'Done — your file is downloading. This classic method works best when the voice sits in the centre of the mix; some songs keep echoes of the vocal.';
        });
      });
    }));
    out.textContent = 'Works on most songs where the singer is in the centre. The file never leaves your device.';
  }
  function tAudioTrimmer(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'audio/*' });
    var start = num({ placeholder: 'Start (seconds)', step: 'any', value: '0' }), end = num({ placeholder: 'End (seconds)', step: 'any', value: '30' });
    var dur = h('p');
    var buf = null;
    file.addEventListener('change', function(){ var f = file.files[0]; if (!f) return; decodeFile(f, out, function(b){ buf = b; dur.textContent = 'Song length: ' + b.duration.toFixed(1) + ' seconds.'; end.value = Math.min(30, Math.floor(b.duration)); }); });
    box.appendChild(field('Audio file', file)); box.appendChild(dur);
    var row = h('div'); row.appendChild(field('Start (sec)', start)); row.appendChild(field('End (sec)', end)); box.appendChild(row);
    box.appendChild(btn('Trim and download', function(){
      if (!buf) { out.textContent = 'Choose an audio file first.'; return; }
      var s = Math.max(0, parseFloat(start.value)||0), e = Math.min(buf.duration, parseFloat(end.value)||0);
      if (!(e > s)) { out.textContent = 'End must be after start.'; return; }
      var rate = buf.sampleRate, len = Math.floor((e-s)*rate), ob = new OfflineAudioContext(2, len, rate).createBuffer(buf.numberOfChannels, len, rate);
      for (var c = 0; c < buf.numberOfChannels; c++) { var src = buf.getChannelData(c), dst = ob.getChannelData(c), off = Math.floor(s*rate); for (var i = 0; i < len; i++) dst[i] = src[off+i] || 0; }
      saveBlob(wavBlob(ob), 'trimmed.wav'); out.textContent = 'Done — trimmed audio is downloading.';
    }));
  }
  function tSpeedChanger(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'audio/*' });
    var rate = h('input', { type: 'range', min: '50', max: '200', value: '100' });
    var lab = h('p', null, 'Speed: 1.00\u00D7');
    rate.addEventListener('input', function(){ lab.textContent = 'Speed: ' + (rate.value/100).toFixed(2) + '\u00D7'; });
    var keep = h('input', { type: 'checkbox' }); keep.checked = true;
    box.appendChild(field('Audio file', file)); box.appendChild(field('Speed', rate)); box.appendChild(lab);
    var row = h('label'); row.appendChild(keep); row.appendChild(document.createTextNode(' Keep the pitch natural (untick for chipmunk / deep voice)')); box.appendChild(row);
    box.appendChild(btn('Apply and download', function(){
      var f = file.files[0]; if (!f) { out.textContent = 'Choose an audio file first.'; return; }
      decodeFile(f, out, function(buf){
        var r = rate.value/100, off = new OfflineAudioContext(buf.numberOfChannels, Math.ceil(buf.length/r), buf.sampleRate);
        var src = off.createBufferSource(); src.buffer = buf; src.playbackRate.value = r;
        if ('preservesPitch' in src) src.preservesPitch = keep.checked;
        src.connect(off.destination); src.start();
        off.startRendering().then(function(rb){ saveBlob(wavBlob(rb), 'speed-changed.wav'); out.textContent = 'Done — your file is downloading.'; });
      });
    }));
  }
  function tAudioEnhancer(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'audio/*' });
    box.appendChild(field('Audio file (voice note, song, recording…)', file));
    box.appendChild(btn('Clean it up and download', function(){
      var f = file.files[0]; if (!f) { out.textContent = 'Choose an audio file first.'; return; }
      decodeFile(f, out, function(buf){
        var off = new OfflineAudioContext(buf.numberOfChannels, buf.length, buf.sampleRate);
        var src = off.createBufferSource(); src.buffer = buf;
        var hp = off.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 70;
        var comp = off.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
        var g = off.createGain(); g.gain.value = 1.4;
        src.connect(hp); hp.connect(comp); comp.connect(g); g.connect(off.destination); src.start();
        off.startRendering().then(function(rb){
          // normalise to 0.95 peak
          var peak = 0; for (var c = 0; c < rb.numberOfChannels; c++) { var d = rb.getChannelData(c); for (var i = 0; i < d.length; i += 7) peak = Math.max(peak, Math.abs(d[i])); }
          if (peak > 0) { var k = 0.95/peak; for (var c2 = 0; c2 < rb.numberOfChannels; c2++) { var d2 = rb.getChannelData(c2); for (var j = 0; j < d2.length; j++) d2[j] *= k; } }
          saveBlob(wavBlob(rb), 'cleaned.wav');
          out.textContent = 'Done — low rumble removed, levels evened and volume normalised. Your cleaned file is downloading.';
        });
      });
    }));
    out.textContent = 'Removes low rumble and hum, evens out loud and quiet parts, and sets a healthy volume. For voice notes, songs and recordings.';
  }
  function tMp3NoiseCleaner(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'audio/*,.mp3,.wav,.m4a,.ogg,.opus,.flac' });
    var strength = h('select');
    [['light', 'Light — gentle, keeps the sound most natural'], ['medium', 'Medium — fan, hiss and hum (recommended)'], ['strong', 'Strong — hardest cleaning, may soften some detail']].forEach(function (o) {
      var op = h('option', { value: o[0] }, o[1]); if (o[0] === 'medium') op.selected = true; strength.appendChild(op);
    });
    var buf = null, origName = 'recording';
    var beforeWrap = h('div');
    file.addEventListener('change', function () {
      var f = file.files[0]; if (!f) return;
      origName = (f.name || 'recording').replace(/\.[^.]+$/, '') || 'recording';
      beforeWrap.innerHTML = ''; buf = null;
      decodeFile(f, out, function (b) {
        buf = b;
        beforeWrap.appendChild(h('p', null, 'Before — your original recording (' + b.duration.toFixed(1) + ' seconds):'));
        beforeWrap.appendChild(h('audio', { controls: 'controls', src: URL.createObjectURL(f), style: 'width:100%' }));
        out.textContent = 'Ready. Pick a strength and tap "Remove the noise". Longer files take longer to clean.';
      });
    });
    box.appendChild(field('Your audio file (MP3, WAV, M4A, OGG…)', file));
    box.appendChild(beforeWrap);
    box.appendChild(field('Cleaning strength', strength));
    var cleanBtn = btn('Remove the noise', function () {
      if (!buf) { out.textContent = 'Choose an audio file first.'; return; }
      cleanBtn.disabled = true;
      out.textContent = 'Cleaning… 0% — keep this tab open.';
      var chans = [];
      for (var c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
      TV.ncClean(chans, strength.value, function (p) { out.textContent = 'Cleaning… ' + Math.round(p * 100) + '% — keep this tab open.'; }).then(function (r) {
        var ob = new OfflineAudioContext(buf.numberOfChannels, buf.length, buf.sampleRate).createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
        for (var c2 = 0; c2 < buf.numberOfChannels; c2++) ob.getChannelData(c2).set(r.channels[c2]);
        var blob = wavBlob(ob), url = URL.createObjectURL(blob);
        out.innerHTML = '';
        out.appendChild(h('p', null, 'After — your cleaned recording:'));
        out.appendChild(h('audio', { controls: 'controls', src: url, style: 'width:100%' }));
        out.appendChild(btn('Download cleaned file (WAV)', function () { saveBlob(blob, origName + '-clean.wav'); }));
        var red = Math.round((r.beforeDb - r.afterDb) * 10) / 10;
        out.appendChild(h('p', null, red >= 2
          ? 'Measured on your file: background noise went from ' + r.beforeDb + ' dB to ' + r.afterDb + ' dB — about ' + red + ' dB quieter. Listen to both and keep the one you like.'
          : 'Measured on your file: the background noise level barely changed (' + r.beforeDb + ' dB → ' + r.afterDb + ' dB) — this recording was already fairly clean, or its noise keeps changing, which no cleaner can fully remove.'));
        cleanBtn.disabled = false;
      }).catch(function () {
        out.textContent = 'Something went wrong while cleaning that file. Try a shorter file, or the Light strength.';
        cleanBtn.disabled = false;
      });
    });
    box.appendChild(cleanBtn);
    out.textContent = 'Removes steady background noise — fan hum, hiss, air-conditioner and traffic drone — from your own recording. It works best when the noise stays the same from start to end. It cannot fully remove crowd noise, echoes, or sounds that keep changing. Everything is processed on this device — your file is never uploaded.';
  }
  function tMetronome(box) {
    var out = res(box);
    var bpm = h('input', { type: 'range', min: '40', max: '220', value: '90' });
    var lab = h('div', { 'class': 'big' }, '90 BPM');
    var ac = null, iv = null, beat = 0;
    bpm.addEventListener('input', function(){ lab.textContent = bpm.value + ' BPM'; if (iv) { start(); } });
    function click(accent) {
      var o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = accent ? 1600 : 1000; o.connect(g); g.connect(ac.destination);
      var t = ac.currentTime; g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      o.start(t); o.stop(t + 0.08);
    }
    function start() {
      stop(); ac = ac || new (window.AudioContext || window.webkitAudioContext)(); beat = 0;
      click(true);
      iv = setInterval(function(){ beat++; click(beat % 4 === 0); }, 60000/parseInt(bpm.value));
    }
    function stop() { if (iv) { clearInterval(iv); iv = null; } }
    box.appendChild(field('Tempo', bpm)); box.appendChild(lab);
    box.appendChild(btn('Start', start)); box.appendChild(btn('Stop', stop));
    var taps = [];
    box.appendChild(btn('Tap tempo', function(){
      var now = Date.now(); taps.push(now); if (taps.length > 5) taps.shift();
      if (taps.length > 1) { var avg = (taps[taps.length-1] - taps[0])/(taps.length-1); var b = Math.round(60000/avg); if (b >= 40 && b <= 220) { bpm.value = b; lab.textContent = b + ' BPM (from your taps)'; } }
    }));
    out.textContent = 'The strong click starts each group of four beats.';
  }

  function tImageUpscaler(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'image/*' });
    var scaleSel = h('select'); ['2','3','4'].forEach(function(o){ scaleSel.appendChild(h('option', null, o + '\u00D7 bigger')); });
    var sharp = h('input', { type: 'range', min: '0', max: '100', value: '45' });
    var enh = h('input', { type: 'checkbox' }); enh.checked = true;
    var prev = h('canvas', { style: 'max-width:100%;border-radius:12px;display:none' });
    var img = null;
    file.addEventListener('change', function(){
      var f = file.files[0]; if (!f) return;
      img = new Image();
      img.onload = function(){ out.textContent = 'Image loaded: ' + img.width + '\u00D7' + img.height + ' px. Choose the size and press Enhance.'; URL.revokeObjectURL(img.src); };
      img.src = URL.createObjectURL(f);
    });
    box.appendChild(field('Low-quality image', file));
    var row = h('div'); row.appendChild(field('Upscale', scaleSel)); row.appendChild(field('Sharpening', sharp)); box.appendChild(row);
    var row2 = h('label'); row2.appendChild(enh); row2.appendChild(document.createTextNode(' Auto-enhance colour & contrast')); box.appendChild(row2);
    box.appendChild(prev);
    box.appendChild(btn('Enhance and download', function(){
      if (!img) { out.textContent = 'Choose an image first.'; return; }
      out.textContent = 'Working… big images can take a few seconds.';
      setTimeout(function(){
        var f = parseInt(scaleSel.value);
        var tw = img.width*f, th2 = img.height*f, mx = Math.max(tw, th2);
        if (mx > 4200) { var k = 4200/mx; tw = Math.round(tw*k); th2 = Math.round(th2*k); }
        // step-upscale for smoother results
        var cur = document.createElement('canvas'); cur.width = img.width; cur.height = img.height;
        cur.getContext('2d').drawImage(img, 0, 0);
        while (cur.width < tw) {
          var nw = Math.min(tw, Math.round(cur.width*1.5)), nh = Math.round(nw*cur.height/cur.width);
          var nc = document.createElement('canvas'); nc.width = nw; nc.height = nh;
          var nctx = nc.getContext('2d'); nctx.imageSmoothingEnabled = true; nctx.imageSmoothingQuality = 'high';
          nctx.drawImage(cur, 0, 0, nw, nh); cur = nc;
        }
        if (enh.checked) { var ectx = cur.getContext('2d'); ectx.filter = 'contrast(1.07) saturate(1.15) brightness(1.02)'; ectx.drawImage(cur, 0, 0); ectx.filter = 'none'; }
        // unsharp mask
        var sAmt = parseInt(sharp.value)/100*0.9;
        if (sAmt > 0) {
          var ctx = cur.getContext('2d'), id = ctx.getImageData(0, 0, cur.width, cur.height), d = id.data, w = cur.width, hh = cur.height;
          var src = new Uint8ClampedArray(d), kern = [0,-sAmt,0,-sAmt,1+4*sAmt,-sAmt,0,-sAmt,0];
          for (var y = 1; y < hh-1; y++) for (var x = 1; x < w-1; x++) {
            var idx = (y*w+x)*4;
            for (var ch = 0; ch < 3; ch++) {
              var sum = 0, ki = 0;
              for (var ky = -1; ky <= 1; ky++) for (var kx = -1; kx <= 1; kx++) { sum += src[((y+ky)*w+(x+kx))*4+ch]*kern[ki++]; }
              d[idx+ch] = sum;
            }
          }
          ctx.putImageData(id, 0, 0);
        }
        prev.width = cur.width; prev.height = cur.height; prev.getContext('2d').drawImage(cur, 0, 0); prev.style.display = 'block';
        var a = h('a', { href: cur.toDataURL('image/png'), download: 'enhanced.png' }); a.click();
        out.textContent = 'Done — enhanced image ' + cur.width + '\u00D7' + cur.height + ' px is downloading.';
      }, 30);
    }));
    out.textContent = 'Enlarges 2–4\u00D7 with smooth scaling, sharpening and colour enhancement. Honest note: this cleans and enlarges — it cannot invent detail that was never in the photo.';
  }
  function tVideoEnhancer(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'video/*' });
    var vid = h('video', { controls: 'true', style: 'width:100%;border-radius:12px;display:none' });
    var bright = h('input', { type: 'range', min: '70', max: '140', value: '105' });
    var contr = h('input', { type: 'range', min: '70', max: '150', value: '112' });
    var sat = h('input', { type: 'range', min: '50', max: '180', value: '118' });
    var resSel = h('select'); ['Keep original','720p HD','1080p Full HD'].forEach(function(o){ resSel.appendChild(h('option', null, o)); });
    function filt() { return 'brightness(' + bright.value/100 + ') contrast(' + contr.value/100 + ') saturate(' + sat.value/100 + ')'; }
    [bright, contr, sat].forEach(function(el){ el.addEventListener('input', function(){ vid.style.filter = filt(); }); });
    file.addEventListener('change', function(){
      var f = file.files[0]; if (!f) return;
      vid.src = URL.createObjectURL(f); vid.style.display = 'block'; vid.style.filter = filt();
      out.textContent = 'Preview the look with the sliders, then press Enhance.';
    });
    box.appendChild(field('Low-quality video', file)); box.appendChild(vid);
    var r1 = h('div'); r1.appendChild(field('Brightness', bright)); r1.appendChild(field('Contrast', contr)); box.appendChild(r1);
    var r2 = h('div'); r2.appendChild(field('Colour', sat)); r2.appendChild(field('Output size', resSel)); box.appendChild(r2);
    box.appendChild(btn('Enhance and download', function(){
      if (!vid.src) { out.textContent = 'Choose a video first.'; return; }
      try {
        var vw = vid.videoWidth, vh = vid.videoHeight, target = [0, 720, 1080][resSel.selectedIndex];
        var oh = target ? Math.min(target, vh*1.5) : vh, ow = Math.round(vw*oh/vh);
        var cv = document.createElement('canvas'); cv.width = ow - (ow % 2); cv.height = oh - (oh % 2);
        var ctx = cv.getContext('2d');
        var stream = cv.captureStream(30);
        var AC = new (window.AudioContext || window.webkitAudioContext)();
        try { var msrc = AC.createMediaElementSource(vid); var dest = AC.createMediaStreamDestination(); msrc.connect(dest); dest.stream.getAudioTracks().forEach(function(t){ stream.addTrack(t); }); } catch (e) {}
        var rec = new MediaRecorder(stream, { mimeType: 'video/webm' }), chunks = [];
        rec.ondataavailable = function(e){ if (e.data.size) chunks.push(e.data); };
        rec.onstop = function(){ saveBlob(new Blob(chunks, { type: 'video/webm' }), 'enhanced-video.webm'); out.textContent = 'Done — your enhanced video is downloading (WebM format, plays in Chrome and most apps).'; };
        function loop(){ if (vid.paused || vid.ended) return; ctx.filter = filt(); ctx.drawImage(vid, 0, 0, cv.width, cv.height); out.textContent = 'Enhancing… ' + Math.round(vid.currentTime/Math.max(1, vid.duration)*100) + '% — keep this tab open.'; requestAnimationFrame(loop); }
        vid.currentTime = 0; vid.play(); rec.start(200); loop();
        vid.onended = function(){ setTimeout(function(){ rec.stop(); }, 300); };
      } catch (err) { out.textContent = 'Your browser could not process this video. Try Chrome and a shorter clip.'; }
    }));
    out.textContent = 'Boosts brightness, contrast and colour and can upscale the size. It processes in real time — a 1-minute video takes about 1 minute. Colour and clarity improve; detail that was never recorded cannot be created.';
  }

  function tStatusMaker(box) {
    var out = res(box);
    var W = 1080, H = 1920;
    var file = h('input', { type: 'file', accept: 'image/*' });
    var nameIn = h('input', { type: 'text', placeholder: 'Name — e.g. Priya' });
    var subIn = h('input', { type: 'text', placeholder: 'Extra line — e.g. 25.12.2026 or Wishing you joy' });
    var tplSel = h('select');
    ['Birthday — Party (dark)', 'Birthday — Pastel (light)', 'Anniversary — Gold', 'Anniversary — Rose'].forEach(function(o){ tplSel.appendChild(h('option', null, o)); });
    var zoom = h('input', { type: 'range', min: '100', max: '300', value: '100' });
    var cv = h('canvas', { width: W, height: H, style: 'max-width:340px;width:100%;border-radius:14px;touch-action:none;cursor:grab' });
    var img = null, offX = 0, offY = 0, drag = null;
    var confetti = []; for (var i = 0; i < 90; i++) confetti.push({ x: (i*197) % W, y: (i*331) % H, r: 4 + (i % 5)*2, rot: (i*47) % 360, c: i % 5 });
    function heart(ctx, x, y, s, col) {
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.fillStyle = col; ctx.beginPath();
      ctx.moveTo(0, 10); ctx.bezierCurveTo(-22, -8, -10, -26, 0, -12); ctx.bezierCurveTo(10, -26, 22, -8, 0, 10); ctx.fill(); ctx.restore();
    }
    function balloon(ctx, x, y, s, col) {
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 34); ctx.bezierCurveTo(-8, 52, 8, 66, 0, 84); ctx.stroke();
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, 0, 26, 34, 0, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(-9, -12, 7, 12, -0.4, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-5, 36); ctx.lineTo(5, 36); ctx.lineTo(0, 44); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    function draw() {
      var ctx = cv.getContext('2d'), t = tplSel.selectedIndex;
      var conf = [
        { bg: ['#2b1055', '#7597de'], frame: '#ffd76a', title: 'Happy Birthday', tc: '#ffffff', pal: ['#ff5d8f', '#ffd166', '#6aebff', '#95ff8a', '#c39bff'] },
        { bg: ['#ffeef6', '#ffd9e8'], frame: '#e2547a', title: 'Happy Birthday', tc: '#7a1f3d', pal: ['#ff8fab', '#e2547a', '#ffb3c9', '#c9184a', '#ffccd5'] },
        { bg: ['#0c0a08', '#2a2118'], frame: '#d4af37', title: 'Happy Anniversary', tc: '#f5d97e', pal: ['#d4af37', '#f5d97e', '#b8860b', '#fff2c0', '#a67c00'] },
        { bg: ['#3d0c1e', '#7a1f3d'], frame: '#ffb3c9', title: 'Happy Anniversary', tc: '#ffffff', pal: ['#ff8fab', '#ffb3c9', '#e2547a', '#fff0f3', '#c9184a'] }
      ][t];
      var g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, conf.bg[0]); g.addColorStop(1, conf.bg[1]);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      confetti.forEach(function(c){ ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot*Math.PI/180); ctx.fillStyle = conf.pal[c.c]; ctx.globalAlpha = 0.5; ctx.fillRect(-c.r, -c.r/2, c.r*2, c.r); ctx.restore(); });
      ctx.globalAlpha = 1;
      if (t === 0 || t === 1) { balloon(ctx, 120, 130, 1.5, conf.pal[0]); balloon(ctx, 950, 110, 1.3, conf.pal[1]); balloon(ctx, 880, 260, 1.0, conf.pal[3]); balloon(ctx, 190, 300, 0.9, conf.pal[2]); }
      if (t >= 2) { heart(ctx, 130, 130, 2.2, conf.pal[0]); heart(ctx, 950, 120, 1.8, conf.pal[1]); heart(ctx, 880, 300, 1.2, conf.pal[0]); heart(ctx, 200, 290, 1.1, conf.pal[1]); }
      ctx.textAlign = 'center';
      ctx.fillStyle = conf.tc; ctx.font = '900 96px Georgia, serif';
      ctx.fillText(conf.title, W/2, 210);
      // photo frame
      var fx = 90, fy = 330, fw = W - 180, fh = 1090;
      ctx.save();
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(fx, fy, fw, fh, 36); else ctx.rect(fx, fy, fw, fh);
      ctx.clip();
      ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(fx, fy, fw, fh);
      if (img) {
        var z = zoom.value/100, base = Math.max(fw/img.width, fh/img.height), dw = img.width*base*z, dh = img.height*base*z;
        ctx.drawImage(img, fx + (fw-dw)/2 + offX, fy + (fh-dh)/2 + offY, dw, dh);
      } else {
        ctx.fillStyle = conf.tc; ctx.font = '700 44px Arial'; ctx.fillText('Your photo appears here', W/2, fy + fh/2);
      }
      ctx.restore();
      ctx.strokeStyle = conf.frame; ctx.lineWidth = 10;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(fx, fy, fw, fh, 36); else ctx.rect(fx, fy, fw, fh); ctx.stroke();
      ctx.strokeStyle = conf.frame; ctx.lineWidth = 4; ctx.strokeRect(28, 28, W-56, H-56);
      var nm = nameIn.value.trim();
      if (nm) { ctx.fillStyle = conf.tc; ctx.font = '900 84px Georgia, serif'; ctx.fillText(nm, W/2, 1560); }
      var sb = subIn.value.trim();
      if (sb) { ctx.fillStyle = conf.tc; ctx.font = 'italic 46px Georgia, serif'; ctx.fillText(sb, W/2, 1650); }
      ctx.fillStyle = conf.tc; ctx.globalAlpha = 0.55; ctx.font = '32px Arial'; ctx.fillText('Made with Gearqo', W/2, 1835); ctx.globalAlpha = 1;
    }
    function pos(e) { var r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left)*W/r.width, y: (e.clientY - r.top)*H/r.height }; }
    cv.addEventListener('pointerdown', function(e){ if (!img) return; var p = pos(e); drag = { x: p.x, y: p.y, ox: offX, oy: offY }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', function(e){ if (!drag) return; var p = pos(e); offX = drag.ox + (p.x - drag.x); offY = drag.oy + (p.y - drag.y); draw(); });
    cv.addEventListener('pointerup', function(){ drag = null; });
    file.addEventListener('change', function(){
      var f = file.files[0]; if (!f) return;
      img = new Image(); img.onload = function(){ offX = 0; offY = 0; draw(); URL.revokeObjectURL(img.src); }; img.src = URL.createObjectURL(f);
    });
    [nameIn, subIn, tplSel, zoom].forEach(function(el){ el.addEventListener('input', draw); });
    box.appendChild(field('Your photo', file));
    box.appendChild(field('Template', tplSel));
    var row = h('div'); row.appendChild(field('Name on the design', nameIn)); row.appendChild(field('Extra line (date / wishes)', subIn)); box.appendChild(row);
    box.appendChild(field('Photo zoom (drag the photo to move it)', zoom));
    box.appendChild(cv);
    box.appendChild(btn('Download status image', function(){
      if (!img) { out.textContent = 'Add your photo first.'; return; }
      draw();
      var a = h('a', { href: cv.toDataURL('image/png'), download: 'status.png' }); a.click();
      out.textContent = 'Downloaded — 1080\u00D71920, ready for WhatsApp status.';
    }));
    draw();
    out.textContent = 'Your photo is never uploaded anywhere — the design is made inside your browser, on your device.';
  }


  /* ---------- designer batch (2026-12-24) ---------- */
  function dataUrlBytes(u) {
    var b = atob(u.split(',')[1]), arr = new Uint8Array(b.length), i;
    for (i = 0; i < b.length; i++) arr[i] = b.charCodeAt(i);
    return arr;
  }
  function swatchEl(hex, sub) {
    var rgb = hexToRgb(hex), dark = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) < 110;
    var d = h('div', { 'class': 'gq-sw', style: 'background:' + hex + ';color:' + (dark ? '#fff' : '#141414') }, hex.toUpperCase());
    if (sub) d.appendChild(h('span', { style: 'display:block;font-weight:400;font-size:11px;opacity:.85' }, sub));
    d.title = 'Tap to copy';
    return d;
  }

  function tPhotoPalette(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'image/*' });
    var count = h('select');
    [5, 6, 8, 10].forEach(function (n) { var o = h('option', { value: n }, n + ' colours'); if (n === 6) o.selected = true; count.appendChild(o); });
    var img = h('img', { style: 'max-width:100%;max-height:200px;border-radius:12px;display:none;margin-top:10px' });
    var grid = h('div', { 'class': 'gq-swatches' });
    var cur = [];
    function run() {
      if (!img.src) return;
      var scale = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
      var cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.naturalWidth * scale)); cv.height = Math.max(1, Math.round(img.naturalHeight * scale));
      var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, cv.width, cv.height);
      var data;
      try { data = cx.getImageData(0, 0, cv.width, cv.height).data; } catch (e) { out.textContent = 'That image could not be read.'; return; }
      cur = TV.quantize(data, parseInt(count.value, 10) || 6);
      grid.innerHTML = '';
      cur.forEach(function (c) {
        var d = swatchEl(c.hex, 'RGB ' + c.r + ', ' + c.g + ', ' + c.b + ' · ' + c.share + '%');
        d.addEventListener('click', function () { copyText(c.hex.toUpperCase(), out); });
        grid.appendChild(d);
      });
      out.textContent = cur.length ? 'Tap any colour to copy its HEX code.' : 'No colours found in that image.';
    }
    file.addEventListener('change', function () {
      var f = file.files[0]; if (!f) return;
      if (img.src) URL.revokeObjectURL(img.src);
      img.onload = function () { img.style.display = 'block'; run(); };
      img.src = URL.createObjectURL(f);
    });
    count.addEventListener('change', run);
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Choose a photo', file)); row.appendChild(field('How many colours', count));
    box.appendChild(row); box.appendChild(img); box.appendChild(grid);
    var brow = h('div');
    brow.appendChild(btn('Copy all HEX codes', function () {
      if (!cur.length) { out.textContent = 'Choose a photo first.'; return; }
      copyText(cur.map(function (c) { return c.hex.toUpperCase(); }).join(', '), out, 'All HEX codes copied.');
    }));
    brow.appendChild(btn('Copy as CSS variables', function () {
      if (!cur.length) { out.textContent = 'Choose a photo first.'; return; }
      var css = ':root {\n' + cur.map(function (c, i) { return '  --photo-colour-' + (i + 1) + ': ' + c.hex + ';'; }).join('\n') + '\n}';
      copyText(css, out, 'CSS variables copied.');
    }));
    box.appendChild(brow);
    out.textContent = 'Choose a photo — its main colours appear below. Your photo never leaves your device.';
  }

  function tSvgOptimizer(box) {
    var out = res(box);
    var ta = area(8); ta.placeholder = 'Paste your SVG code here…';
    var file = h('input', { type: 'file', accept: '.svg,image/svg+xml' });
    function chk(label, checked) {
      var c = h('input', { type: 'checkbox' }); c.checked = checked;
      var l = h('label', { style: 'display:flex;gap:8px;align-items:center;margin:6px 0' }); l.appendChild(c); l.appendChild(document.createTextNode(label));
      return { el: l, box: c };
    }
    var cComments = chk('Remove comments', true), cMeta = chk('Remove editor junk (metadata, prolog, Inkscape leftovers)', true),
        cWs = chk('Minify whitespace', true), cDims = chk('Remove width/height (keeps viewBox, makes it scale)', false);
    var res2 = area(8); res2.readOnly = true; res2.placeholder = 'Optimised SVG appears here…';
    var prev = h('img', { style: 'max-width:100%;max-height:220px;display:none;margin-top:10px;background:repeating-conic-gradient(#2a2f3a 0 25%, #20242e 0 50%) 0 0/24px 24px;border-radius:12px;padding:8px' });
    var lastOut = '';
    file.addEventListener('change', function () {
      var f = file.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () { ta.value = String(rd.result || ''); };
      rd.readAsText(f);
    });
    box.appendChild(field('Paste SVG code', ta));
    box.appendChild(field('…or open an SVG file', file));
    box.appendChild(cComments.el); box.appendChild(cMeta.el); box.appendChild(cWs.el); box.appendChild(cDims.el);
    box.appendChild(btn('Optimise SVG', function () {
      var r = TV.svgOptimize(ta.value, { comments: cComments.box.checked, metadata: cMeta.box.checked, whitespace: cWs.box.checked, dims: cDims.box.checked });
      if (!r.ok) { out.textContent = r.err; prev.style.display = 'none'; lastOut = ''; return; }
      lastOut = r.out; res2.value = r.out;
      var pct = r.before ? Math.round((1 - r.after / r.before) * 100) : 0;
      out.textContent = 'Done: ' + TV.fmtBytes(r.before) + ' → ' + TV.fmtBytes(r.after) + ' (' + (pct >= 0 ? '−' + pct + '%' : '+' + (-pct) + '%') + '). Preview below — check it looks right before using it.';
      var url = URL.createObjectURL(new Blob([r.out], { type: 'image/svg+xml' }));
      prev.onload = function () { URL.revokeObjectURL(url); };
      prev.src = url; prev.style.display = 'block';
    }));
    box.appendChild(field('Optimised SVG', res2));
    box.appendChild(prev);
    var brow = h('div');
    brow.appendChild(btn('Copy optimised SVG', function () { if (!lastOut) { out.textContent = 'Optimise first.'; return; } copyText(lastOut, out, 'Optimised SVG copied.'); }));
    brow.appendChild(btn('Download optimised SVG', function () {
      if (!lastOut) { out.textContent = 'Optimise first.'; return; }
      var url = URL.createObjectURL(new Blob([lastOut], { type: 'image/svg+xml' }));
      download(url, 'optimised.svg'); setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }));
    box.appendChild(brow);
    out.textContent = 'Everything happens in your browser — your SVG is never uploaded.';
  }

  function tFavicon(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'image/*' });
    var sizes = [16, 32, 48, 180, 192, 512];
    var previews = h('div', { style: 'display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end;margin-top:10px' });
    var dlRow = h('div');
    var snip = area(5); snip.readOnly = true;
    var made = [];
    file.addEventListener('change', function () {
      var f = file.files[0]; if (!f) return;
      fileToImg(f, function (img) {
        made = []; previews.innerHTML = ''; dlRow.innerHTML = '';
        var side = Math.min(img.width, img.height), sx = (img.width - side) / 2, sy = (img.height - side) / 2;
        sizes.forEach(function (s) {
          var cv = document.createElement('canvas'); cv.width = s; cv.height = s;
          cv.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, s, s);
          var url = cv.toDataURL('image/png');
          made.push({ size: s, url: url });
          var wrap = h('div', { style: 'text-align:center' });
          var im = h('img', { src: url, style: 'width:' + Math.min(s, 64) + 'px;height:' + Math.min(s, 64) + 'px;image-rendering:auto;border-radius:8px;background:#20242e' });
          wrap.appendChild(im); wrap.appendChild(h('p', { style: 'margin:4px 0;font-size:12px' }, s + '×' + s));
          previews.appendChild(wrap);
          dlRow.appendChild(btn('Download ' + s + '×' + s, function () { download(url, 'favicon-' + s + 'x' + s + '.png'); }));
        });
        dlRow.appendChild(btn('Download favicon.ico (16+32+48)', function () {
          var pngs = made.filter(function (m) { return m.size <= 48; }).map(function (m) { return { size: m.size, data: dataUrlBytes(m.url) }; });
          var blob = new Blob([TV.ico(pngs)], { type: 'image/x-icon' });
          var url = URL.createObjectURL(blob); download(url, 'favicon.ico');
          setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        }));
        snip.value = '<link rel="icon" type="image/x-icon" href="/favicon.ico">\n' +
          '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">\n' +
          '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">\n' +
          '<link rel="apple-touch-icon" sizes="180x180" href="/favicon-180x180.png">';
        out.textContent = 'Your favicons are ready below. A square picture works best — yours was centre-cropped to a square.';
      });
    });
    box.appendChild(field('Choose a picture (a square logo works best)', file));
    box.appendChild(previews); box.appendChild(dlRow);
    box.appendChild(field('HTML code for your site', snip));
    box.appendChild(btn('Copy HTML code', function () { if (!snip.value) { out.textContent = 'Choose a picture first.'; return; } copyText(snip.value, out, 'HTML code copied.'); }));
    out.textContent = 'Your picture never leaves your device.';
  }

  function tPattern(box) {
    var out = res(box);
    var kind = h('select');
    [['dots', 'Dots'], ['grid', 'Grid lines'], ['diagonal', 'Diagonal lines'], ['waves', 'Waves'], ['checker', 'Checkerboard'], ['plus', 'Plus signs']].forEach(function (k) { kind.appendChild(h('option', { value: k[0] }, k[1])); });
    var fg = h('input', { type: 'color', value: '#ecc987' });
    var bg = h('input', { type: 'color', value: '#121b31' });
    var transp = h('input', { type: 'checkbox' });
    var tile = h('input', { type: 'range', min: '12', max: '96', value: '36' });
    var weight = h('input', { type: 'range', min: '1', max: '12', value: '3' });
    var prev = h('div', { style: 'height:230px;border-radius:14px;border:1px solid rgba(255,255,255,.2);margin-top:10px' });
    var code = h('p', { style: 'word-break:break-all' });
    function cur() {
      return TV.pattern(kind.value, { tile: parseInt(tile.value, 10), fg: fg.value, bg: transp.checked ? 'none' : bg.value, sw: parseInt(weight.value, 10), dot: Math.max(2, parseInt(weight.value, 10) * 1.6) });
    }
    function upd() {
      var svg = cur(), uri = 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
      prev.style.backgroundImage = 'url("' + uri + '")'; prev.style.backgroundRepeat = 'repeat';
      prev.style.backgroundColor = transp.checked ? 'transparent' : bg.value;
      code.textContent = 'background-color: ' + (transp.checked ? 'transparent' : bg.value) + '; background-image: url("' + uri + '");';
    }
    [kind, fg, bg, transp, tile, weight].forEach(function (el) { el.addEventListener('input', upd); el.addEventListener('change', upd); });
    box.appendChild(field('Pattern style', kind));
    var r1 = h('div', { 'class': 'row' }); r1.appendChild(field('Pattern colour', fg)); r1.appendChild(field('Background colour', bg)); box.appendChild(r1);
    var tl = h('label', { style: 'display:flex;gap:8px;align-items:center;margin:6px 0' }); tl.appendChild(transp); tl.appendChild(document.createTextNode('Transparent background')); box.appendChild(tl);
    box.appendChild(field('Tile size', tile)); box.appendChild(field('Line / dot thickness', weight));
    box.appendChild(prev); box.appendChild(code);
    var brow = h('div');
    brow.appendChild(btn('Copy CSS', function () { copyText(code.textContent, out); }));
    brow.appendChild(btn('Download SVG tile', function () {
      var url = URL.createObjectURL(new Blob([cur()], { type: 'image/svg+xml' }));
      download(url, 'pattern-tile.svg'); setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }));
    brow.appendChild(btn('Download PNG tile (480px)', function () {
      var svg = cur(), img = new Image();
      img.onload = function () {
        var cv = document.createElement('canvas'); cv.width = 480; cv.height = 480;
        cv.getContext('2d').drawImage(img, 0, 0, 480, 480);
        download(cv.toDataURL('image/png'), 'pattern-tile.png'); URL.revokeObjectURL(img.src);
      };
      img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    }));
    box.appendChild(brow);
    upd();
    out.textContent = 'The tile repeats seamlessly — use it as a website or design background.';
  }

  function tTypeScale(box) {
    var out = res(box);
    var base = num({ step: 'any', value: '16', min: '8', max: '32' });
    var ratio = h('select');
    [[1.125, '1.125 — Major second (subtle)'], [1.2, '1.2 — Minor third'], [1.25, '1.25 — Major third'], [1.333, '1.333 — Perfect fourth'], [1.5, '1.5 — Perfect fifth'], [1.618, '1.618 — Golden ratio']].forEach(function (r) {
      var o = h('option', { value: r[0] }, r[1]); if (r[0] === 1.25) o.selected = true; ratio.appendChild(o);
    });
    var table = h('div');
    function upd() {
      var b = parseFloat(base.value) || 16, r = parseFloat(ratio.value) || 1.25;
      var steps = TV.typeScale(b, r);
      table.innerHTML = '';
      steps.slice().reverse().forEach(function (s) {
        var row = h('div', { style: 'display:flex;gap:12px;align-items:baseline;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.08);flex-wrap:wrap' });
        row.appendChild(h('span', { style: 'min-width:86px;font-weight:700' }, s.name));
        row.appendChild(h('span', { style: 'min-width:130px;color:#9aa7ba;font-size:13px' }, s.px + ' px · ' + s.rem + ' rem'));
        var sample = h('span', { style: 'font-size:' + Math.min(s.px, 52) + 'px;line-height:1.1' }, 'Design');
        row.appendChild(sample);
        table.appendChild(row);
      });
    }
    [base, ratio].forEach(function (el) { el.addEventListener('input', upd); el.addEventListener('change', upd); });
    var r1 = h('div', { 'class': 'row' }); r1.appendChild(field('Base size (px)', base)); r1.appendChild(field('Scale ratio', ratio)); box.appendChild(r1);
    box.appendChild(table);
    box.appendChild(btn('Copy as CSS variables', function () {
      var b = parseFloat(base.value) || 16, r = parseFloat(ratio.value) || 1.25;
      var names = { '-2': 'tiny', '-1': 'small', '0': 'body', '1': 'h6', '2': 'h5', '3': 'h4', '4': 'h3', '5': 'h2', '6': 'h1' };
      var css = ':root {\n' + TV.typeScale(b, r).map(function (s) { return '  --font-' + names[String(s.step)] + ': ' + s.rem + 'rem;'; }).join('\n') + '\n}';
      copyText(css, out, 'CSS variables copied.');
    }));
    upd();
    out.textContent = 'A type scale keeps every heading size in proportion — pick a base and a ratio.';
  }

  function tTintsShades(box) {
    var out = res(box);
    var col = h('input', { type: 'color', value: '#cfa14f' });
    var hexIn = txt({ value: '#cfa14f', maxlength: '7' });
    var steps = h('select');
    [5, 10].forEach(function (n) { var o = h('option', { value: n }, n + ' steps each way'); if (n === 10) o.selected = true; steps.appendChild(o); });
    var strip = h('div', { 'class': 'gq-swatches' });
    var cur = null;
    function upd() {
      var hex = col.value, n = parseInt(steps.value, 10) || 10;
      cur = TV.tintsShades(hex, n);
      strip.innerHTML = '';
      var all = cur.shades.slice().reverse().concat([hex]).concat(cur.tints);
      all.forEach(function (hx, i) {
        var isBase = hx === hex && i === cur.shades.length;
        var d = swatchEl(hx, isBase ? 'BASE' : '');
        if (isBase) d.style.outline = '3px solid #fff';
        d.addEventListener('click', function () { copyText(hx.toUpperCase(), out); });
        strip.appendChild(d);
      });
      out.textContent = 'Tap any colour to copy its HEX code.';
    }
    col.addEventListener('input', function () { hexIn.value = col.value; upd(); });
    hexIn.addEventListener('input', function () {
      var v = hexIn.value.trim(); if (/^#[0-9a-fA-F]{6}$/.test(v)) { col.value = v; upd(); }
    });
    steps.addEventListener('change', upd);
    var r1 = h('div', { 'class': 'row' }); r1.appendChild(field('Base colour', col)); r1.appendChild(field('HEX code', hexIn)); r1.appendChild(field('Steps', steps)); box.appendChild(r1);
    box.appendChild(strip);
    box.appendChild(btn('Copy as CSS variables', function () {
      if (!cur) return;
      var css = ':root {\n  --base: ' + cur.base + ';\n' +
        cur.shades.map(function (s, i) { return '  --shade-' + (i + 1) + ': ' + s + ';'; }).join('\n') + '\n' +
        cur.tints.map(function (t, i) { return '  --tint-' + (i + 1) + ': ' + t + ';'; }).join('\n') + '\n}';
      copyText(css, out, 'CSS variables copied.');
    }));
    upd();
  }

  function tRadius(box) {
    var out = res(box);
    var defs = [30, 70, 70, 30, 30, 30, 70, 70];
    var names = ['Top-left (across)', 'Top-right (across)', 'Bottom-right (across)', 'Bottom-left (across)', 'Top-left (down)', 'Top-right (down)', 'Bottom-right (down)', 'Bottom-left (down)'];
    var sliders = defs.map(function (v) { var s = h('input', { type: 'range', min: '0', max: '100', value: v }); return s; });
    var stage = h('div', { style: 'display:flex;justify-content:center;padding:18px;background:repeating-conic-gradient(#2a2f3a 0 25%, #20242e 0 50%) 0 0/24px 24px;border-radius:14px;margin-top:10px' });
    var blob = h('div', { style: 'width:210px;height:210px;background:linear-gradient(135deg,#f0d79a,#cfa14f 55%,#7c5a1e)' });
    stage.appendChild(blob);
    var code = h('p');
    function vals() { return sliders.map(function (s) { return parseInt(s.value, 10); }); }
    function upd() { var css = TV.blobRadius(vals()); blob.style.borderRadius = css; code.textContent = 'border-radius: ' + css + ';'; }
    sliders.forEach(function (s, i) { s.addEventListener('input', upd); box.appendChild(field(names[i], s)); });
    box.appendChild(stage); box.appendChild(code);
    var brow = h('div');
    brow.appendChild(btn('Copy CSS', function () { copyText(code.textContent, out); }));
    brow.appendChild(btn('Random blob', function () {
      sliders.forEach(function (s) { s.value = 15 + Math.floor(Math.random() * 75); }); upd();
    }));
    box.appendChild(brow);
    upd();
    out.textContent = 'Move the eight sliders to shape the blob — the CSS updates live.';
  }

  function tSvgToPng(box) {
    var out = res(box);
    var ta = area(6); ta.placeholder = 'Paste SVG code here (or open a file below)…';
    var file = h('input', { type: 'file', accept: '.svg,image/svg+xml' });
    var width = num({ value: '1024', min: '16', max: '8192', step: '1' });
    var bgSel = h('select');
    ['Transparent', 'White', 'Black', 'Custom colour'].forEach(function (s) { bgSel.appendChild(h('option', null, s)); });
    var bgCol = h('input', { type: 'color', value: '#121b31' });
    var prev = h('img', { style: 'max-width:100%;display:none;margin-top:10px;background:repeating-conic-gradient(#2a2f3a 0 25%, #20242e 0 50%) 0 0/24px 24px;border-radius:12px' });
    var lastUrl = '';
    file.addEventListener('change', function () {
      var f = file.files[0]; if (!f) return;
      var rd = new FileReader(); rd.onload = function () { ta.value = String(rd.result || ''); }; rd.readAsText(f);
    });
    var r1 = h('div', { 'class': 'row' }); r1.appendChild(field('Output width (px)', width)); r1.appendChild(field('Background', bgSel)); r1.appendChild(field('Custom background', bgCol)); box.appendChild(r1);
    box.appendChild(field('SVG code', ta)); box.appendChild(field('…or open an SVG file', file));
    box.appendChild(btn('Convert to PNG', function () {
      var src = ta.value.trim();
      if (!/<svg[\s>]/i.test(src)) { out.textContent = 'Paste a complete SVG first.'; return; }
      var w = Math.max(16, Math.min(8192, parseInt(width.value, 10) || 1024));
      var img = new Image();
      img.onload = function () {
        var nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height;
        if (!nw || !nh) { out.textContent = 'That SVG has no size or viewBox, so it cannot be sized. Add a viewBox in an editor and try again.'; return; }
        var cv = document.createElement('canvas'); cv.width = w; cv.height = Math.max(1, Math.round(w * nh / nw));
        var cx = cv.getContext('2d');
        if (bgSel.value !== 'Transparent') { cx.fillStyle = bgSel.value === 'White' ? '#ffffff' : bgSel.value === 'Black' ? '#000000' : bgCol.value; cx.fillRect(0, 0, cv.width, cv.height); }
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(img.src);
        if (lastUrl) URL.revokeObjectURL(lastUrl);
        cv.toBlob(function (b) {
          if (!b) { out.textContent = 'Conversion failed in this browser.'; return; }
          lastUrl = URL.createObjectURL(b);
          prev.src = lastUrl; prev.style.display = 'block';
          out.textContent = 'Done: ' + cv.width + '×' + cv.height + ' PNG, ' + TV.fmtBytes(b.size) + '. Use the Download button below.';
        }, 'image/png');
      };
      img.onerror = function () { out.textContent = 'That SVG could not be drawn — check the code is complete and valid.'; };
      img.src = URL.createObjectURL(new Blob([src], { type: 'image/svg+xml' }));
    }));
    box.appendChild(prev);
    box.appendChild(btn('Download PNG', function () {
      if (!lastUrl) { out.textContent = 'Convert first, then download.'; return; }
      download(lastUrl, 'converted.png');
    }));
    out.textContent = 'Your SVG never leaves your device.';
  }

  /* ---------- file transfer (peer-to-peer, 2026-12-24) ---------- */
  var FT_CHUNK = 65536, FT_CHUNK_BIG = 262144, FT_WINDOW = 1048576, FT_ACK_EVERY = 8;
  var FT_BUF_HIGH = 8388608, FT_AHEAD = 67108864;
  var FT_ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };
  function ftCode() {
    var a = 'abcdefghjkmnpqrstuvwxyz23456789', s = '', r = new Uint32Array(6), i;
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(r); else for (i = 0; i < 6; i++) r[i] = Math.floor(Math.random() * 4294967296);
    for (i = 0; i < 6; i++) s += a[r[i] % a.length];
    return s;
  }
  function ftEncode(obj) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function ftDecode(str) {
    var b = String(str).trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    return JSON.parse(decodeURIComponent(escape(atob(b))));
  }
  function ftIceDone(pc) {
    return new Promise(function (res) {
      if (pc.iceGatheringState === 'complete') return res();
      var to = setTimeout(res, 5000);
      pc.addEventListener('icegatheringstatechange', function () {
        if (pc.iceGatheringState === 'complete') { clearTimeout(to); res(); }
      });
    });
  }
  function ftNormalise(d, t) {
    if (typeof d === 'string') { try { var o = JSON.parse(d); if (o && o.t && t.onCtl) t.onCtl(o); } catch (e) {} }
    else if (d instanceof ArrayBuffer) { if (t.onBin) t.onBin(d); }
    else if (typeof Blob !== 'undefined' && d instanceof Blob) { d.arrayBuffer().then(function (b) { if (t.onBin) t.onBin(b); }); }
    else if (d && typeof d === 'object' && d.t) { if (t.onCtl) t.onCtl(d); }
    else if (d && d.buffer instanceof ArrayBuffer) { if (t.onBin) t.onBin(d.buffer.slice(d.byteOffset || 0, (d.byteOffset || 0) + d.byteLength)); }
  }
  function ftPeerTransport(conn) {
    var t = {
      onCtl: null, onBin: null, onClose: null,
      sendCtl: function (o) { try { conn.send(o); } catch (e) {} },
      sendBin: function (b) { try { conn.send(b); } catch (e) {} },
      close: function () { try { conn.close(); } catch (e) {} },
      /* PeerJS splits/reassembles big payloads itself, so large chunks are safe here.
         buffered() reads the real RTCDataChannel send queue (PeerJS exposes it as
         conn.dataChannel) so the pump can pace on bufferedAmount. */
      chunkSize: FT_CHUNK_BIG,
      buffered: function () { var dc = conn.dataChannel; return (dc && typeof dc.bufferedAmount === 'number') ? dc.bufferedAmount : null; }
    };
    conn.on('data', function (d) { ftNormalise(d, t); });
    conn.on('close', function () { if (t.onClose) t.onClose(); });
    return t;
  }
  function ftDcTransport(dc, maxMsg) {
    var cs = FT_CHUNK;
    if (maxMsg && maxMsg > 0) cs = Math.max(16384, Math.min(FT_CHUNK_BIG, maxMsg));
    var t = {
      onCtl: null, onBin: null, onClose: null,
      sendCtl: function (o) { try { dc.send(JSON.stringify(o)); } catch (e) {} },
      sendBin: function (b) { try { dc.send(b); } catch (e) {} },
      close: function () { try { dc.close(); } catch (e) {} },
      chunkSize: cs,
      buffered: function () { return (typeof dc.bufferedAmount === 'number') ? dc.bufferedAmount : null; }
    };
    dc.onmessage = function (e) { ftNormalise(e.data, t); };
    dc.onclose = function () { if (t.onClose) t.onClose(); };
    return t;
  }
  function ftPump(sendBin, file, getAcked, getBuffered, chunkSize, onProgress, isDead) {
    var offset = 0, cs = chunkSize || FT_CHUNK;
    function step() {
      if (isDead() || offset >= file.size) return;
      if (getBuffered) {
        /* bufferedAmount pacing: keep the channel's send queue usefully full so the
           connection runs at full speed, pause when it backs up past FT_BUF_HIGH,
           and never run more than FT_AHEAD bytes ahead of the receiver's acks. */
        var b = getBuffered();
        if ((b !== null && b > FT_BUF_HIGH) || offset - getAcked() >= FT_AHEAD) { setTimeout(step, 20); return; }
      } else if (offset - getAcked() >= FT_WINDOW) { setTimeout(step, 30); return; }
      var slice = file.slice(offset, offset + cs);
      slice.arrayBuffer().then(function (buf) {
        if (isDead()) return;
        sendBin(buf);
        offset += buf.byteLength;
        onProgress(offset);
        step();
      }, function () { if (!isDead()) setTimeout(step, 60); });
    }
    step();
    return { done: function () { return offset >= file.size; }, sent: function () { return offset; } };
  }
  function ftAttachSender(t, file, ui) {
    var acked = 0, metaSent = false, dead = false, t0 = 0, pump = null, iv = null;
    var handle = { cancel: function () { dead = true; if (iv) clearInterval(iv); t.close(); } };
    ui.status('Connected! Waiting for the receiving side to be ready…');
    t.onBin = function () {};
    t.onCtl = function (m) {
      if (!m || dead) return;
      if (m.t === 'hello' && !metaSent) {
        metaSent = true;
        t.sendCtl({ t: 'meta', name: file.name, size: file.size, type: file.type || 'application/octet-stream' });
        ui.status('The other side can see the file. Starting…');
      } else if (m.t === 'ready') {
        if (pump) return;
        t0 = Date.now();
        ui.status('Sending… keep this page open until it finishes.');
        pump = ftPump(function (b) { t.sendBin(b); }, file, function () { return acked; },
          t.buffered ? function () { return t.buffered(); } : null, t.chunkSize || FT_CHUNK,
          function (sent) { ui.progress(sent, acked, file.size, t0); }, function () { return dead; });
        iv = setInterval(function () {
          if (dead) { clearInterval(iv); return; }
          if (pump.done()) { clearInterval(iv); t.sendCtl({ t: 'fin' }); ui.progress(file.size, acked, file.size, t0); }
        }, 120);
      } else if (m.t === 'ack') {
        acked = Math.max(acked, m.bytes || 0);
        ui.progress(pump ? pump.sent() : 0, acked, file.size, t0);
      } else if (m.t === 'got') {
        dead = true; if (iv) clearInterval(iv);
        ui.success();
      }
    };
    t.onClose = function () {
      if (!dead) { dead = true; if (iv) clearInterval(iv); ui.error('The connection closed before the file finished. Keep both pages open and try again.'); }
    };
    return handle;
  }
  function ftDiskSupported() { return typeof window.showSaveFilePicker === 'function'; }
  /* Asks the receiver where the file should go BEFORE any bytes move. On Chromium
     (showSaveFilePicker) they can pick a save location and the file is then streamed
     straight to disk; everywhere else done(null) selects the in-memory flow.
     done(writable) is called exactly once per user choice. */
  function ftPrepareSaveUI(wrap, say, meta, done) {
    if (!ftDiskSupported()) { done(null); return; }
    wrap.innerHTML = '';
    wrap.style.display = 'block';
    wrap.appendChild(h('p', { style: 'margin:0 0 8px' }, '💾 This browser can save the file straight to disk as it arrives — best for big files, because nothing is held in memory. Pick where to save it and the transfer starts.'));
    var bDisk = btn('Choose where to save', function () {
      bDisk.disabled = true; bMem.disabled = true;
      var opts = { suggestedName: String(meta.name || 'download').replace(/[\\/:*?"<>|]/g, '_') };
      window.showSaveFilePicker(opts).then(function (handle) { return handle.createWritable(); }).then(function (w) {
        wrap.innerHTML = ''; wrap.style.display = 'none';
        done(w);
      }).catch(function (err) {
        bDisk.disabled = false; bMem.disabled = false;
        if (err && err.name === 'AbortError') say('Save cancelled — choose where to save, or receive in memory instead.');
        else say('That save place could not be used — try again, or receive in memory instead.');
      });
    });
    var bMem = btn('Receive in memory instead', function () {
      wrap.innerHTML = ''; wrap.style.display = 'none';
      done(null);
    });
    wrap.appendChild(bDisk);
    wrap.appendChild(h('span', { style: 'display:inline-block;width:8px' }));
    wrap.appendChild(bMem);
  }
  function ftAttachReceiver(t, ui) {
    var meta = null, received = 0, sinceAck = 0, finished = false;
    var sink = null, sinkIsDisk = false, sinkReady = false;
    var writeChain = Promise.resolve(), writeErr = null;
    function memSink() {
      var parts = [];
      return {
        write: function (buf) { parts.push(buf); },
        settle: function () { var b = new Blob(parts, { type: (meta && meta.type) || 'application/octet-stream' }); parts = []; return Promise.resolve(b); },
        abort: function () { parts = []; }
      };
    }
    function diskSink(w) {
      return {
        write: function (buf) { return w.write(buf); },
        settle: function () { return w.close().then(function () { return null; }); },
        abort: function () { try { var p = w.abort(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
      };
    }
    function finish() {
      if (finished || !meta) return;
      finished = true;
      writeChain.then(function () {
        if (writeErr) {
          if (sink && sink.abort) sink.abort();
          ui.error('Saving the file failed part-way (' + (writeErr.name || 'error') + '). Any partial copy is incomplete — delete it and try again, or receive in memory instead.');
          return;
        }
        sink.settle().then(function (blob) {
          t.sendCtl({ t: 'got' });
          if (blob) ui.download(blob, meta);
          else if (ui.savedDisk) ui.savedDisk(meta);
          else ui.status('✅ The whole file has arrived and was saved to disk.');
        }, function () { ui.error('The file arrived but could not be finished on disk. Try again, or receive in memory instead.'); });
      });
    }
    t.onCtl = function (m) {
      if (!m) return;
      if (m.t === 'meta') {
        meta = m; received = 0; sinceAck = 0; finished = false;
        if (helloIv) { clearInterval(helloIv); helloIv = null; }
        sink = null; sinkIsDisk = false; sinkReady = false; writeErr = null; writeChain = Promise.resolve();
        ui.fileInfo(m);
        var begin = function (w) {
          sinkIsDisk = !!w;
          sink = w ? diskSink(w) : memSink();
          sinkReady = true;
          ui.status('Receiving… keep this page open.');
          t.sendCtl({ t: 'ready' });
        };
        if (ui.prepareSave) { ui.status('Your file is ready to receive — choose how to save it first.'); ui.prepareSave(m, begin); }
        else begin(null);
      } else if (m.t === 'fin') {
        if (meta && received >= meta.size) finish();
      }
    };
    t.onBin = function (buf) {
      if (!meta || finished || !sinkReady) return;
      received += buf.byteLength; sinceAck++;
      /* writes are chained so disk writes stay in order and acks only count bytes
         that are actually stored, not just arrived */
      writeChain = writeChain.then(function () { return sink.write(buf); }).catch(function (e) { if (!writeErr) writeErr = e; });
      ui.progress(received, meta.size);
      if (sinceAck >= FT_ACK_EVERY || received >= meta.size) {
        sinceAck = 0;
        var upto = received;
        writeChain.then(function () { if (!writeErr) t.sendCtl({ t: 'ack', bytes: upto }); });
      }
      if (received >= meta.size) finish();
    };
    t.onClose = function () {
      if (helloIv) { clearInterval(helloIv); helloIv = null; }
      if (!finished) {
        if (sink && sinkIsDisk) sink.abort();
        ui.error('The connection closed before the file arrived completely. Ask the sender to make a fresh link and try again.');
      }
    };
    /* Say hello, and repeat until the sender answers with the file details:
       in the backup code flow the sender only starts listening when they tap
       "Send the file", which can be after this side first says hello. */
    var helloIv = setInterval(function () {
      if (meta || finished) { clearInterval(helloIv); helloIv = null; return; }
      t.sendCtl({ t: 'hello' });
    }, 3000);
    t.sendCtl({ t: 'hello' });
  }
  function ftProgressEls() {
    var wrap = h('div', { style: 'display:none;margin-top:10px' });
    var barWrap = h('div', { 'class': 'ft-bar' }), bar = h('i');
    barWrap.appendChild(bar);
    var text = h('p', { style: 'margin:6px 0;font-size:14px' });
    wrap.appendChild(barWrap); wrap.appendChild(text);
    return {
      el: wrap,
      show: function () { wrap.style.display = 'block'; },
      hide: function () { wrap.style.display = 'none'; },
      set: function (frac, msg) { bar.style.width = Math.max(0, Math.min(100, Math.round(frac * 100))) + '%'; text.textContent = msg; }
    };
  }
  function ftSenderUI(st, er, prog) {
    var t0 = 0;
    return {
      status: function (m) { st.textContent = m; er.textContent = ''; },
      error: function (m) { er.textContent = m; },
      progress: function (sent, acked, size, start) {
        prog.show();
        if (start) t0 = start;
        var el = t0 ? (Date.now() - t0) / 1000 : 0;
        var speed = el > 1 && sent > 0 ? ' · ' + TV.fmtBytes(sent / el) + '/s' : '';
        prog.set(size ? sent / size : 0, 'Sent ' + Math.round((size ? sent / size : 0) * 100) + '% (' + TV.fmtBytes(sent) + ' of ' + TV.fmtBytes(size) + ') · Confirmed by the other side: ' + Math.round((size ? acked / size : 0) * 100) + '%' + speed);
      },
      success: function () { st.textContent = '✅ Sent! The other person has the whole file. You can close this page now.'; }
    };
  }
  function ftReceiverUI(st, er, prog, info, dlWrap) {
    return {
      status: function (m) { st.textContent = m; er.textContent = ''; },
      error: function (m) { er.textContent = m; },
      fileInfo: function (m) {
        info.style.display = 'block';
        info.innerHTML = '';
        info.appendChild(h('p', { style: 'margin:0;font-weight:700' }, '📄 ' + m.name));
        info.appendChild(h('p', { style: 'margin:4px 0' }, 'Size: ' + TV.fmtBytes(m.size) + (m.type ? ' · Type: ' + m.type : '')));
        prog.show(); prog.set(0, 'Starting…');
      },
      progress: function (got, size) {
        prog.show();
        prog.set(size ? got / size : 0, 'Received ' + Math.round((size ? got / size : 0) * 100) + '% (' + TV.fmtBytes(got) + ' of ' + TV.fmtBytes(size) + ')');
      },
      download: function (blob, m) {
        st.textContent = '✅ The whole file has arrived. Save it now — nothing is kept after you close this page.';
        prog.set(1, 'Complete: ' + TV.fmtBytes(blob.size));
        dlWrap.innerHTML = '';
        var url = URL.createObjectURL(blob);
        var a = h('a', { href: url, download: m.name, 'class': 'btn', style: 'display:inline-block;text-decoration:none' }, '⬇ Download ' + m.name + ' (' + TV.fmtBytes(blob.size) + ')');
        dlWrap.appendChild(a);
        dlWrap.style.display = 'block';
      },
      prepareSave: function (m, done) {
        ftPrepareSaveUI(dlWrap, function (msg) { st.textContent = msg; }, m, done);
      },
      savedDisk: function (m) {
        st.textContent = '✅ The whole file has arrived and was saved straight to disk as “' + m.name + '”. You can close this page now.';
        prog.set(1, 'Complete: ' + TV.fmtBytes(m.size) + ' — saved to disk');
        dlWrap.innerHTML = '';
        dlWrap.style.display = 'none';
      }
    };
  }
  /* ---------- link-service brokers + resilient sessions (2026-12-27) ----------
     The link way needs a signalling broker to introduce the two browsers.
     Primary: our own broker (gearqo-signal, a small Cloudflare Worker that
     speaks the PeerJS protocol). The free public PeerJS Cloud broker proved
     unreliable — on 2026-12-27 it accepted registrations but killed the
     sender's socket with a 1011 server error the moment it relayed a
     connection offer, which is exactly the "The link service hit a problem
     (network)" dead-end seen on a real phone. PeerJS Cloud remains as an
     automatic fallback. A share link records which broker it was made on
     (#c = ours, #x = cloud) so the receiver always goes to the same one.
     Sessions below keep a Peer registered with quiet backoff retries: a
     dropped broker socket shows a soft "reconnecting" status and recovers
     by itself instead of dead-ending the user. */
  var FT_BROKER_OURS = { host: 'gearqo-signal.webtechqo.workers.dev', port: 443, path: '/', secure: true, key: 'peerjs' };
  var FT_RECOVERABLE = { network: 1, 'server-error': 1, 'socket-error': 1, 'socket-closed': 1, disconnected: 1, 'unavailable-id': 1 };
  function ftSessionToken() { return 't' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); }
  function ftNewPeerOn(broker, id, token) {
    var o = null;
    if (broker === 0) o = { host: FT_BROKER_OURS.host, port: FT_BROKER_OURS.port, path: FT_BROKER_OURS.path, secure: FT_BROKER_OURS.secure, key: FT_BROKER_OURS.key };
    if (token) { o = o || {}; o.token = token; }
    if (id) return o ? new Peer(id, o) : new Peer(id);
    return o ? new Peer(o) : new Peer();
  }
  // cfg: {broker, id (null for anonymous), token, onOpen(peer, reconnected),
  //       onPeerError(e), onState(state), onFatal(e)}
  // 'peer-unavailable' is NOT a broker failure (it means the other side is
  // not registered on this broker) and is passed straight to onPeerError.
  function ftPeerSession(cfg) {
    var dead = false, peer = null, timer = null, tries = 0, fails = 0, opened = false, fatalSent = false;
    var BUDGET = 5; // fresh-peer attempts allowed before the first 'open'
    function state(s) { if (cfg.onState) cfg.onState(s); }
    function clearTimer() { if (timer) { clearTimeout(timer); timer = null; } }
    function destroyPeer() { if (peer) { try { peer.destroy(); } catch (e) {} peer = null; } }
    function fatal(e) { if (fatalSent) return; fatalSent = true; dead = true; clearTimer(); destroyPeer(); if (cfg.onFatal) cfg.onFatal(e); }
    function backoff() { return [700, 1600, 3200, 6500, 12000, 20000][Math.min(fails, 5)]; }
    function schedule(fn) { if (dead || timer) return; timer = setTimeout(function () { timer = null; fn(); }, backoff()); }
    function launch() {
      if (dead) return;
      destroyPeer();
      tries++;
      var p;
      try { p = ftNewPeerOn(cfg.broker, cfg.id || null, cfg.token); } catch (e) { schedule(launch); return; }
      peer = p;
      wire(p);
    }
    function recover() {
      if (dead) return;
      fails++;
      state(opened ? 'reconnecting' : 'connecting');
      schedule(function () {
        if (dead) return;
        if (peer && !peer.destroyed && peer.disconnected) {
          // Socket-only reconnect: live data connections survive this.
          try { peer.reconnect(); return; } catch (e) {}
        }
        launch();
      });
    }
    function wire(p) {
      p.on('open', function () {
        var reconn = opened;
        opened = true; tries = 0; fails = 0;
        state('live');
        cfg.onOpen(p, reconn);
      });
      p.on('error', function (e) {
        var t = (e && e.type) || '';
        if (t === 'peer-unavailable') { if (cfg.onPeerError) cfg.onPeerError(e); return; }
        if (FT_RECOVERABLE[t]) {
          if (!opened && tries >= BUDGET) { fatal(e); return; }
          recover();
          return;
        }
        if (cfg.onPeerError) cfg.onPeerError(e);
      });
      p.on('disconnected', function () { recover(); });
    }
    launch();
    return {
      broker: cfg.broker,
      peer: function () { return peer; },
      destroy: function () { dead = true; clearTimer(); destroyPeer(); }
    };
  }

  /* ---------- dedicated receive screen (share-link arrivals, 2026-12-25) ----------
     Opening a share link (#c=CODE, inside the Gearqo PWA scope, so on Android it
     opens inside the installed Gearqo app) lands on this clean receive-only view:
     file name + size, progress, save choice — no tool chrome. The code flow below
     it on the page keeps working exactly as before. */
  function ftReceiveScreen(code, hasPeer, brokerIdx) {
    var scr = h('div', { 'class': 'rs-overlay', id: 'ftRecvScreen' });
    var card = h('div', { 'class': 'rs-card' });
    card.appendChild(h('div', { 'class': 'rs-ic' }, '📥'));
    card.appendChild(h('h2', { 'class': 'rs-h' }, 'You\u2019re receiving a file'));
    card.appendChild(h('p', { 'class': 'rs-sub' }, 'It travels directly from the sender\u2019s device to yours — never uploaded or stored anywhere.'));
    var info = h('div', { 'class': 'rs-info' });
    var prog = ftProgressEls();
    var actions = h('div', { 'class': 'rs-actions' });
    var dl = h('div', { 'class': 'rs-dl' });
    var status = h('p', { 'class': 'ft-status rs-status' }, 'Connecting…');
    var err = h('p', { 'class': 'ft-err rs-err' });
    var retry = btn('Connect again', function () { rsConnect(); });
    retry.style.display = 'none';
    card.appendChild(info);
    card.appendChild(prog.el);
    card.appendChild(actions);
    card.appendChild(dl);
    card.appendChild(status);
    card.appendChild(err);
    card.appendChild(retry);
    card.appendChild(h('p', { 'class': 'rs-keep' }, '🔒 Keep this page open until the transfer finishes — if it closes, the transfer stops and nothing is kept.'));
    var full = h('button', { type: 'button', 'class': 'rs-full' }, 'Use the full File Transfer tool instead');
    full.addEventListener('click', function () {
      if (rsSession) { try { rsSession.destroy(); } catch (e) {} }
      if (scr.parentNode) scr.parentNode.removeChild(scr);
    });
    card.appendChild(full);
    scr.appendChild(card);
    document.body.appendChild(scr);

    var ui = {
      status: function (m) { status.textContent = m; err.textContent = ''; },
      error: function (m) { err.textContent = m; retry.style.display = 'inline-block'; },
      fileInfo: function (m) {
        info.innerHTML = '';
        info.appendChild(h('p', { style: 'margin:0;font-weight:700;font-size:17px' }, '📄 ' + m.name));
        info.appendChild(h('p', { style: 'margin:4px 0 0' }, 'Size: ' + TV.fmtBytes(m.size) + (m.type ? ' · Type: ' + m.type : '')));
        info.style.display = 'block';
        prog.show(); prog.set(0, 'Starting…');
      },
      progress: function (got, size) {
        prog.show();
        prog.set(size ? got / size : 0, 'Received ' + Math.round((size ? got / size : 0) * 100) + '% (' + TV.fmtBytes(got) + ' of ' + TV.fmtBytes(size) + ')');
      },
      prepareSave: function (m, done) { ftPrepareSaveUI(actions, function (msg) { status.textContent = msg; }, m, done); },
      download: function (blob, m) {
        status.textContent = '✅ The whole file has arrived. Save it now — nothing is kept after you close this page.';
        prog.set(1, 'Complete: ' + TV.fmtBytes(blob.size));
        dl.innerHTML = '';
        var url = URL.createObjectURL(blob);
        dl.appendChild(h('a', { href: url, download: m.name, 'class': 'btn', style: 'display:inline-block;text-decoration:none' }, '⬇ Download ' + m.name + ' (' + TV.fmtBytes(blob.size) + ')'));
        dl.style.display = 'block';
      },
      savedDisk: function (m) {
        status.textContent = '✅ Saved straight to your device as “' + m.name + '”. You can close this page now.';
        prog.set(1, 'Complete: ' + TV.fmtBytes(m.size) + ' — saved to disk');
        actions.innerHTML = '';
      }
    };

    var rsSession = null, rsTimer = null, rsToken = ftSessionToken();
    function rsConnect() {
      err.textContent = ''; retry.style.display = 'none';
      if (!hasPeer) { err.textContent = 'The automatic link service could not be loaded on this device. Use the full tool (link below) — its backup code way needs no service at all.'; return; }
      if (rsSession) { try { rsSession.destroy(); } catch (e) {} rsSession = null; }
      status.textContent = 'Connecting…';
      var gotMeta = false, attached = false, connPeer = null;
      rsSession = ftPeerSession({
        broker: brokerIdx || 0, id: null, token: rsToken,
        onOpen: function (p) {
          if (attached || connPeer === p) return; // same peer re-opened: its queued offer still flushes
          connPeer = p;
          var conn = p.connect('gearqo-ft-' + code, { reliable: true });
          conn.on('open', function () {
            if (attached) return;
            attached = true;
            status.textContent = 'Connected — waiting for the file…';
            var ui2 = Object.create(ui);
            ui2.fileInfo = function (mm) { gotMeta = true; ui.fileInfo(mm); };
            ftAttachReceiver(ftPeerTransport(conn), ui2);
            clearTimeout(rsTimer);
            rsTimer = setTimeout(function () {
              if (!gotMeta) { err.textContent = 'Connected, but no file arrived. Ask the sender to check their page is still open with the file chosen.'; retry.style.display = 'inline-block'; }
            }, 25000);
          });
          conn.on('error', function () { if (!attached) { err.textContent = 'The connection failed. Check your internet and try again.'; retry.style.display = 'inline-block'; } });
        },
        onPeerError: function (e) {
          if (e.type === 'peer-unavailable') err.textContent = 'That link is not live. Make sure the sender still has their page open, then connect again.';
          else err.textContent = 'Could not connect (' + e.type + '). Check your internet, or use the full tool\u2019s backup code way.';
          retry.style.display = 'inline-block';
        },
        onState: function (s) { if (s === 'reconnecting' && !attached) status.textContent = 'The link service connection dropped — reconnecting…'; },
        onFatal: function () { err.textContent = 'Could not reach the link service. Check your internet, then connect again.'; retry.style.display = 'inline-block'; }
      });
    }
    rsConnect();
  }

  function tFileTransfer(box) {
    var hasPeer = typeof window.Peer === 'function';
    var note = h('div', { 'class': 'ft-note' });
    note.appendChild(h('p', null, '📡 Your file travels directly from this device to the other person\u2019s device — it is never uploaded to, or stored on, any server. Gearqo only helps the two browsers find each other.'));
    note.appendChild(h('p', null, '⏰ Both people must keep this page open at the same time. If either page closes, the transfer stops.'));
    note.appendChild(h('p', null, '🔑 Share the link or code only with the person you mean to send to — anyone who has it can receive the file while your page is open.'));
    note.appendChild(h('p', null, 'Honest limits: in Chrome or Edge the receiver can save the file straight to disk as it arrives, so even very large files move safely. In other browsers the whole file is held in memory on the receiving device while it moves — files up to a few hundred MB are usually fine there, but a file over about 1–2 GB can fail on a phone or a low-memory computer. Speed depends on both connections.'));
    box.appendChild(note);

    var tabs = h('div', { 'class': 'ft-tabs' });
    var tabSend = h('button', { type: 'button', 'class': 'ft-tab on' }, '📤 Send a file');
    var tabRecv = h('button', { type: 'button', 'class': 'ft-tab' }, '📥 Receive a file');
    tabs.appendChild(tabSend); tabs.appendChild(tabRecv);
    box.appendChild(tabs);
    var sendPanel = h('div'), recvPanel = h('div'); recvPanel.hidden = true;
    box.appendChild(sendPanel); box.appendChild(recvPanel);
    function showTab(send) {
      tabSend.classList.toggle('on', send); tabRecv.classList.toggle('on', !send);
      sendPanel.hidden = !send; recvPanel.hidden = send;
    }
    tabSend.addEventListener('click', function () { showTab(true); });
    tabRecv.addEventListener('click', function () { showTab(false); });

    /* ---------- SEND ---------- */
    var curFile = null;
    var drop = h('div', { 'class': 'ft-drop' }, 'Tap here to choose a file, or drop a file onto this box');
    var fileIn = h('input', { type: 'file', style: 'display:none' });
    var fileInfo = h('p', { style: 'font-weight:700' });
    drop.addEventListener('click', function () { fileIn.click(); });
    drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', function () { drop.classList.remove('over'); });
    drop.addEventListener('drop', function (e) {
      e.preventDefault(); drop.classList.remove('over');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]);
    });
    fileIn.addEventListener('change', function () { if (fileIn.files[0]) setFile(fileIn.files[0]); });
    function setFile(f) {
      curFile = f;
      fileInfo.textContent = '📄 ' + f.name + ' — ' + TV.fmtBytes(f.size);
      sErr.textContent = ''; mErr.textContent = '';
    }
    sendPanel.appendChild(drop); sendPanel.appendChild(fileIn); sendPanel.appendChild(fileInfo);

    var sStatus = h('p', { 'class': 'ft-status' }), sErr = h('p', { 'class': 'ft-err' });
    var sProg = ftProgressEls();
    var createBtn = btn('Create my share link', startPeerSend);
    var linkWrap = h('div', { style: 'display:none;margin-top:8px' });
    var bigCode = h('div', { 'class': 'ft-code' });
    var linkIn = h('input', { type: 'text', readonly: 'readonly' });
    var copyRow = h('div'); copyRow.appendChild(btn('Copy link', function () { copyText(linkIn.value, sStatus, 'Link copied — send it to the other person.'); }));
    linkWrap.appendChild(h('p', { style: 'margin:6px 0' }, 'Send this link to the other person (WhatsApp, email, anything):'));
    linkWrap.appendChild(field('Share link', linkIn)); linkWrap.appendChild(copyRow);
    linkWrap.appendChild(h('p', { style: 'margin:10px 0 2px' }, '…or tell them this code to type on this page:'));
    linkWrap.appendChild(bigCode);
    var cancelBtn = btn('Cancel transfer', function () { if (sendHandle) sendHandle.cancel(); stopSendSession(); sStatus.textContent = 'Cancelled. Create a new link to try again.'; sProg.hide(); });
    linkWrap.appendChild(cancelBtn);
    sendPanel.appendChild(createBtn); sendPanel.appendChild(linkWrap);
    sendPanel.appendChild(sProg.el); sendPanel.appendChild(sStatus); sendPanel.appendChild(sErr);
    var sUI = ftSenderUI(sStatus, sErr, sProg);
    var peer = null, sendHandle = null;
    var sendSession = null, sendBroker = 0, sendToken = null, sendWiredPeer = null;
    function pageUrl() { return location.href.split('#')[0]; }
    function stopSendSession() {
      if (sendSession) { try { sendSession.destroy(); } catch (e) {} sendSession = null; }
      peer = null; sendWiredPeer = null;
    }
    function startPeerSend() {
      if (!curFile) { sErr.textContent = 'Choose a file first.'; return; }
      if (!hasPeer) { sErr.textContent = 'The automatic link service could not be loaded (your network may be blocking it). Use the backup code way below — it needs no service at all.'; return; }
      stopSendSession();
      sProg.hide(); sErr.textContent = '';
      var code = ftCode();
      sendToken = ftSessionToken();
      sendBroker = 0;
      sStatus.textContent = 'Setting up your link…';
      openSendSession(code);
    }
    function openSendSession(code) {
      var broker = sendBroker;
      sendSession = ftPeerSession({
        broker: broker, id: 'gearqo-ft-' + code, token: sendToken,
        onOpen: function (p, reconn) {
          peer = p;
          linkIn.value = pageUrl() + (broker === 0 ? '#c=' : '#x=') + code;
          bigCode.textContent = code.toUpperCase();
          linkWrap.style.display = 'block';
          sErr.textContent = '';
          sStatus.textContent = reconn
            ? 'Reconnected — your link is live again. Waiting for the other person to open it… keep this page open.'
            : 'Your link is live. Waiting for the other person to open it… keep this page open.';
          if (sendWiredPeer !== p) {
            sendWiredPeer = p;
            p.on('connection', function (conn) {
              conn.on('open', function () {
                if (!curFile) { sErr.textContent = 'Choose the file again, then ask them to reconnect.'; return; }
                sendHandle = ftAttachSender(ftPeerTransport(conn), curFile, sUI);
              });
            });
          }
        },
        onPeerError: function () { /* e.g. a departed receiver — the sender just keeps waiting */ },
        onState: function (s) {
          if (s === 'reconnecting') sStatus.textContent = 'The link service connection dropped — reconnecting… your link stays the same, keep this page open.';
          else if (s === 'connecting' && sendSession) sStatus.textContent = 'Setting up your link…';
        },
        onFatal: function () {
          if (broker === 0) {
            sendBroker = 1;
            sStatus.textContent = 'Our link service is not answering — trying the backup service…';
            openSendSession(code);
          } else {
            sErr.textContent = 'The link service hit a problem. Check your internet, or use the backup code way below.';
          }
        }
      });
    }

    /* send — backup code way */
    var sDet = h('details', { style: 'margin-top:16px' });
    sDet.appendChild(h('summary', { style: 'cursor:pointer;font-weight:700' }, 'Backup: connect with codes instead (no link, no service)'));
    var mStatus = h('p', { 'class': 'ft-status' }), mErr = h('p', { 'class': 'ft-err' });
    var mProg = ftProgressEls();
    var offerTa = area(4); offerTa.readOnly = true; offerTa.placeholder = 'Your connection code appears here…';
    var answerTa = area(4); answerTa.placeholder = 'Paste the other person\u2019s reply code here…';
    var mpc = null, mSendBtn = null, mHandle = null, mTransport = null;
    sDet.appendChild(h('p', null, 'Step 1: tap “Create connection code” and send the long code to the other person. Step 2: they open this page, choose Receive → backup way, and send you a reply code. Step 3: paste their reply code here and connect, then send the file.'));
    sDet.appendChild(btn('Create connection code', function () {
      mErr.textContent = '';
      try {
        if (mpc) { try { mpc.close(); } catch (e) {} }
        mpc = new RTCPeerConnection(FT_ICE);
        var dc = mpc.createDataChannel('gearqo-file');
        dc.binaryType = 'arraybuffer';
        dc.onopen = function () {
          mTransport = ftDcTransport(dc, (mpc && mpc.sctp) ? mpc.sctp.maxMessageSize : 0);
          mStatus.textContent = 'Connected! Now tap “Send the file”.';
          if (mSendBtn) mSendBtn.disabled = false;
        };
        dc.onclose = function () { mStatus.textContent = 'Connection closed.'; };
        mpc.createOffer().then(function (o) { return mpc.setLocalDescription(o); }).then(function () { return ftIceDone(mpc); }).then(function () {
          offerTa.value = ftEncode(mpc.localDescription);
          mStatus.textContent = 'Connection code ready — send it to the other person, then wait for their reply code.';
        }).catch(function () { mErr.textContent = 'Could not create a connection code in this browser.'; });
      } catch (e) { mErr.textContent = 'This browser does not support direct connections.'; }
    }));
    sDet.appendChild(field('Your connection code (send this)', offerTa));
    sDet.appendChild(btn('Copy connection code', function () { if (!offerTa.value) { mErr.textContent = 'Create the code first.'; return; } copyText(offerTa.value, mStatus, 'Connection code copied.'); }));
    sDet.appendChild(field('Their reply code (paste here)', answerTa));
    sDet.appendChild(btn('Connect with reply code', function () {
      if (!mpc) { mErr.textContent = 'Create your connection code first.'; return; }
      try {
        var ans = ftDecode(answerTa.value);
        mpc.setRemoteDescription(ans).then(function () { mStatus.textContent = 'Connecting…'; }).catch(function () { mErr.textContent = 'That reply code could not be used — check it was copied fully.'; });
      } catch (e) { mErr.textContent = 'That reply code does not look right — check it was copied fully.'; }
    }));
    mSendBtn = btn('Send the file', function () {
      if (!curFile) { mErr.textContent = 'Choose a file at the top first.'; return; }
      if (!mTransport) { mErr.textContent = 'Not connected yet — finish the code steps above.'; return; }
      mHandle = ftAttachSender(mTransport, curFile, ftSenderUI(mStatus, mErr, mProg));
    });
    mSendBtn.disabled = true;
    sDet.appendChild(mSendBtn);
    sDet.appendChild(mProg.el); sDet.appendChild(mStatus); sDet.appendChild(mErr);
    sendPanel.appendChild(sDet);

    /* ---------- RECEIVE ---------- */
    var rStatus = h('p', { 'class': 'ft-status' }), rErr = h('p', { 'class': 'ft-err' });
    var rProg = ftProgressEls();
    var rInfo = h('div', { style: 'display:none;margin-top:10px' });
    var rDl = h('div', { style: 'display:none;margin-top:10px' });
    var rUI = ftReceiverUI(rStatus, rErr, rProg, rInfo, rDl);
    var codeIn = txt({ placeholder: 'e.g. K7M2QX', style: 'text-transform:uppercase' });
    var rPeer = null, rTimer = null, rSession = null, rToken = ftSessionToken();
    recvPanel.appendChild(h('p', null, 'The sender gives you a link or a 6-letter code. Open the link (the code fills itself in), or type the code here, then tap Connect. Keep this page open until the file arrives.'));
    recvPanel.appendChild(field('Sender\u2019s code', codeIn));
    function tryReceive(code, broker) {
      if (rSession) { try { rSession.destroy(); } catch (e) {} rSession = null; }
      var gotMeta = false, attached = false, connPeer = null;
      rSession = ftPeerSession({
        broker: broker, id: null, token: rToken,
        onOpen: function (p) {
          rPeer = p;
          if (attached || connPeer === p) return; // same peer re-opened: its queued offer still flushes
          connPeer = p;
          var conn = p.connect('gearqo-ft-' + code, { reliable: true });
          conn.on('open', function () {
            if (attached) return;
            attached = true;
            rStatus.textContent = 'Connected — waiting for the file…';
            var t = ftPeerTransport(conn);
            var ui2 = Object.create(rUI);
            var origFile = rUI.fileInfo;
            ui2.fileInfo = function (m) { gotMeta = true; origFile(m); };
            ftAttachReceiver(t, ui2);
            clearTimeout(rTimer);
            rTimer = setTimeout(function () {
              if (!gotMeta) rErr.textContent = 'Connected, but no file arrived. Ask the sender to check their page is still open with the file chosen.';
            }, 25000);
          });
          conn.on('error', function () { if (!attached) rErr.textContent = 'The connection failed. Check the code and try again.'; });
        },
        onPeerError: function (e) {
          if (e.type === 'peer-unavailable') {
            // The sender is not on this broker — a typed code does not say
            // which service made it, so try the other one before giving up.
            if (broker === 0) { tryReceive(code, 1); return; }
            rErr.textContent = 'That code is not live. Check the code, and make sure the sender still has their page open — then try again.';
          } else rErr.textContent = 'Could not connect (' + e.type + '). Check your internet, or use the backup code way below.';
        },
        onState: function (s) { if (s === 'reconnecting' && !attached) rStatus.textContent = 'The link service connection dropped — reconnecting…'; },
        onFatal: function () {
          if (broker === 0) { tryReceive(code, 1); return; }
          rErr.textContent = 'Could not reach the link service. Check your internet, or use the backup code way below.';
        }
      });
    }
    recvPanel.appendChild(btn('Connect', function () {
      var code = codeIn.value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      if (code.length < 4) { rErr.textContent = 'Type the 6-letter code from the sender.'; return; }
      if (!hasPeer) { rErr.textContent = 'The automatic link service could not be loaded. Use the backup code way below — it needs no service at all.'; return; }
      rErr.textContent = ''; rInfo.style.display = 'none'; rDl.style.display = 'none'; rProg.hide();
      rStatus.textContent = 'Connecting…';
      tryReceive(code, 0);
    }));
    recvPanel.appendChild(rProg.el); recvPanel.appendChild(rInfo); recvPanel.appendChild(rDl);
    recvPanel.appendChild(rStatus); recvPanel.appendChild(rErr);

    /* receive — backup code way */
    var rDet = h('details', { style: 'margin-top:16px' });
    rDet.appendChild(h('summary', { style: 'cursor:pointer;font-weight:700' }, 'Backup: connect with codes instead (no link, no service)'));
    var rmStatus = h('p', { 'class': 'ft-status' }), rmErr = h('p', { 'class': 'ft-err' });
    var rmProg = ftProgressEls();
    var rmInfo = h('div', { style: 'display:none;margin-top:10px' });
    var rmDl = h('div', { style: 'display:none;margin-top:10px' });
    var rmUI = ftReceiverUI(rmStatus, rmErr, rmProg, rmInfo, rmDl);
    var offerIn = area(4); offerIn.placeholder = 'Paste the sender\u2019s connection code here…';
    var replyTa = area(4); replyTa.readOnly = true; replyTa.placeholder = 'Your reply code appears here…';
    var rpc = null;
    rDet.appendChild(h('p', null, 'Paste the sender\u2019s connection code, create your reply code, and send the reply code back to them. When they connect and send, the file arrives here.'));
    rDet.appendChild(field('Sender\u2019s connection code', offerIn));
    rDet.appendChild(btn('Create my reply code', function () {
      rmErr.textContent = '';
      try {
        var offer = ftDecode(offerIn.value);
        if (rpc) { try { rpc.close(); } catch (e) {} }
        rpc = new RTCPeerConnection(FT_ICE);
        rpc.ondatachannel = function (ev) {
          var dc = ev.channel;
          dc.binaryType = 'arraybuffer';
          dc.onopen = function () {
            rmStatus.textContent = 'Connected — waiting for the file…';
            ftAttachReceiver(ftDcTransport(dc), rmUI);
          };
        };
        rpc.setRemoteDescription(offer).then(function () { return rpc.createAnswer(); }).then(function (a) { return rpc.setLocalDescription(a); }).then(function () { return ftIceDone(rpc); }).then(function () {
          replyTa.value = ftEncode(rpc.localDescription);
          rmStatus.textContent = 'Reply code ready — send it back to the sender.';
        }).catch(function () { rmErr.textContent = 'That connection code could not be used — check it was copied fully.'; });
      } catch (e) { rmErr.textContent = 'That connection code does not look right — check it was copied fully.'; }
    }));
    rDet.appendChild(field('Your reply code (send this back)', replyTa));
    rDet.appendChild(btn('Copy reply code', function () { if (!replyTa.value) { rmErr.textContent = 'Create the reply code first.'; return; } copyText(replyTa.value, rmStatus, 'Reply code copied.'); }));
    rDet.appendChild(rmProg.el); rDet.appendChild(rmInfo); rDet.appendChild(rmDl);
    rDet.appendChild(rmStatus); rDet.appendChild(rmErr);
    recvPanel.appendChild(rDet);

    /* arriving from a share link: #c = made on our broker, #x = made on the
       PeerJS Cloud fallback — the receiver must use the same one */
    var mC = /#c=([a-z0-9]{4,})/i.exec(location.hash || '');
    var mX = /#x=([a-z0-9]{4,})/i.exec(location.hash || '');
    var m = mC || mX;
    if (m) {
      codeIn.value = m[1].toUpperCase();
      showTab(false);
      rStatus.textContent = 'A file is being shared with you — tap Connect to receive it.';
      ftReceiveScreen(m[1].toLowerCase(), hasPeer, mX ? 1 : 0);
    }
    if (!hasPeer) {
      sStatus.textContent = 'Note: the automatic link service did not load on this device — the backup code way (below, in each tab) still works and needs no service.';
    }
  }
  /* ---------- business / accounts tools ---------- */
  function escHtml(s) { return String(s == null ? '' : s).replace(/</g, '&lt;'); }
  function docTable(itemsText) {
    var rows = String(itemsText || '').split('\n').filter(Boolean), sub = 0, body = '';
    rows.forEach(function (l) {
      var p = l.split(','), q = parseFloat(p[p.length - 2]) || 0, rt = parseFloat(p[p.length - 1]) || 0, d = p.slice(0, p.length - 2).join(',');
      var tot = q * rt; sub += tot;
      body += '<tr><td style="padding:6px;border-bottom:1px solid #ddd">' + escHtml(d) + '</td><td style="padding:6px;border-bottom:1px solid #ddd;text-align:right">' + q + '</td><td style="padding:6px;border-bottom:1px solid #ddd;text-align:right">' + rt.toFixed(2) + '</td><td style="padding:6px;border-bottom:1px solid #ddd;text-align:right">' + tot.toFixed(2) + '</td></tr>';
    });
    return { sub: sub, body: body, count: rows.length };
  }
  function tQuotation(box) {
    var out = res(box);
    var seller = h('input', { type: 'text', placeholder: 'Your business name' });
    var buyer = h('input', { type: 'text', placeholder: 'Customer name' });
    var qno = h('input', { type: 'text', placeholder: 'e.g. Q-2026-014' });
    var qdate = dateEntry(); qdate.value = new Date().toISOString().slice(0, 10);
    var valid = dateEntry();
    var items = h('textarea', { rows: '5', placeholder: 'One item per line: Description, Qty, Rate\nExample:\nWebsite design, 1, 3000\nHosting setup, 1, 500' });
    var disc = num({ placeholder: 'Discount % (0 if none)', step: 'any', value: '0' });
    var tax = num({ placeholder: 'Tax / VAT % (0 if none)', step: 'any', value: '5' });
    var notes = h('input', { type: 'text', placeholder: 'e.g. 50% advance, balance on delivery' });
    box.appendChild(field('From (your business)', seller)); box.appendChild(field('Prepared for (customer)', buyer));
    box.appendChild(field('Quotation number', qno)); box.appendChild(field('Date', qdate)); box.appendChild(field('Valid until', valid));
    box.appendChild(field('Items', items)); box.appendChild(field('Discount %', disc)); box.appendChild(field('Tax / VAT %', tax)); box.appendChild(field('Notes / terms (optional)', notes));
    box.appendChild(btn('Create quotation', function () {
      var t = docTable(items.value);
      if (!t.sub && !t.count) { out.textContent = 'Add at least one item line like "Website design, 1, 3000".'; return; }
      var dAmt = t.sub * (parseFloat(disc.value) || 0) / 100;
      var taxed = t.sub - dAmt, tx = taxed * (parseFloat(tax.value) || 0) / 100, total = taxed + tx;
      var meta = 'From: <b>' + escHtml(seller.value) + '</b> · Prepared for: <b>' + escHtml(buyer.value) + '</b>' + (qno.value ? ' · No: ' + escHtml(qno.value) : '') + ' · Date: ' + (qdate.value ? new Date(qdate.value + 'T00:00:00').toLocaleDateString('en-GB') : '') + (valid.value ? ' · <b>Valid until: ' + new Date(valid.value + 'T00:00:00').toLocaleDateString('en-GB') + '</b>' : '');
      var sums = 'Subtotal: ' + t.sub.toFixed(2) + (dAmt ? '<br>Discount: −' + dAmt.toFixed(2) : '') + '<br>Tax / VAT: ' + tx.toFixed(2) + '<br><b style="font-size:17px">Total: ' + total.toFixed(2) + '</b>';
      out.innerHTML = '<div style="background:#fff;color:#152030;border-radius:12px;padding:22px;font-family:Arial,sans-serif"><h1 style="margin:0;color:#0b2a5b">QUOTATION</h1><p style="margin:4px 0;font-size:13px">' + meta + '</p><table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:10px"><tr><th style="text-align:left;padding:6px;border-bottom:2px solid #0b2a5b">Item</th><th style="text-align:right;padding:6px;border-bottom:2px solid #0b2a5b">Qty</th><th style="text-align:right;padding:6px;border-bottom:2px solid #0b2a5b">Rate</th><th style="text-align:right;padding:6px;border-bottom:2px solid #0b2a5b">Amount</th></tr>' + t.body + '</table><p style="text-align:right;font-size:14px;margin:10px 0 0">' + sums + '</p>' + (notes.value ? '<p style="font-size:13px;margin:12px 0 0">Notes: ' + escHtml(notes.value) + '</p>' : '') + '<p style="font-size:12px;color:#667;margin:10px 0 0">This is an estimate, not a tax invoice. Prices hold until the validity date above.</p></div>';
    }));
    box.appendChild(btn('Print / Save as PDF', function () { window.print(); }));
    out.textContent = 'Fill the boxes and tap Create quotation. Discount is applied first, then tax on the discounted amount — the standard way quotes are totalled.';
  }
  function tReceipt(box) {
    var out = res(box);
    var seller = h('input', { type: 'text', placeholder: 'Your business name' });
    var rno = h('input', { type: 'text', placeholder: 'e.g. R-1042' });
    var rdate = dateEntry(); rdate.value = new Date().toISOString().slice(0, 10);
    var from = h('input', { type: 'text', placeholder: 'Who paid you' });
    var amt = num({ placeholder: 'Amount received', step: 'any' });
    var curr = h('input', { type: 'text', value: 'AED' });
    var method = h('select'); ['Cash', 'Card', 'Bank transfer', 'Cheque'].forEach(function (o) { method.appendChild(h('option', null, o)); });
    var ref = h('input', { type: 'text', placeholder: 'Cheque no. / transfer ref (optional)' });
    var forWhat = h('input', { type: 'text', placeholder: 'e.g. Advance for website project' });
    box.appendChild(field('Your business', seller)); box.appendChild(field('Receipt number', rno)); box.appendChild(field('Date', rdate));
    box.appendChild(field('Received from', from)); box.appendChild(field('Amount', amt)); box.appendChild(field('Currency', curr));
    box.appendChild(field('Payment method', method)); box.appendChild(field('Reference (optional)', ref)); box.appendChild(field('For (payment towards)', forWhat));
    box.appendChild(btn('Create receipt', function () {
      var a = parseFloat(amt.value);
      if (!(a > 0)) { out.textContent = 'Enter the amount received.'; return; }
      var whole = Math.floor(a), fils = Math.round((a - whole) * 100);
      if (fils === 100) { whole += 1; fils = 0; }
      var words = escHtml(curr.value || 'AED') + ' ' + TV.numWords(whole) + (fils ? ' and ' + fils + '/100' : '') + ' Only';
      var meta = (seller.value ? '<b>' + escHtml(seller.value) + '</b>' : '') + (rno.value ? ' · Receipt No: ' + escHtml(rno.value) : '') + ' · Date: ' + (rdate.value ? new Date(rdate.value + 'T00:00:00').toLocaleDateString('en-GB') : '');
      out.innerHTML = '<div style="background:#fff;color:#152030;border-radius:12px;padding:22px;font-family:Arial,sans-serif"><h1 style="margin:0;color:#0b2a5b">RECEIPT</h1><p style="margin:4px 0;font-size:13px">' + meta + '</p><p style="font-size:15px;margin:14px 0 6px">Received with thanks from <b>' + escHtml(from.value) + '</b></p><p style="font-size:15px;margin:6px 0">the sum of <b>' + words + '</b></p>' + (forWhat.value ? '<p style="font-size:14px;margin:6px 0">For: ' + escHtml(forWhat.value) + '</p>' : '') + '<p style="font-size:14px;margin:6px 0">Payment method: ' + escHtml(method.value) + (ref.value ? ' · Ref: ' + escHtml(ref.value) : '') + '</p><p style="text-align:right;font-size:18px;margin:14px 0 0"><b>' + escHtml(curr.value || 'AED') + ' ' + a.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</b></p><p style="font-size:12px;color:#667;margin:16px 0 0">Signature: ______________________</p></div>';
    }));
    box.appendChild(btn('Print / Save as PDF', function () { window.print(); }));
    out.textContent = 'Fill the boxes and tap Create receipt — the amount is written out in words automatically, like a proper accounts receipt.';
  }
  function tBizLoan(box) {
    var out = res(box);
    var amt = num({ placeholder: 'Loan amount', step: 'any', value: '500000' });
    var rate = num({ placeholder: 'Annual interest rate %', step: 'any', value: '6' });
    var months = num({ placeholder: 'Term (months)', step: '1', value: '36' });
    var fee = num({ placeholder: 'Processing fee % (0 if none)', step: 'any', value: '1' });
    box.appendChild(field('Loan amount', amt)); box.appendChild(field('Interest rate (% per year)', rate)); box.appendChild(field('Term (months)', months)); box.appendChild(field('Processing fee %', fee));
    box.appendChild(btn('Calculate EMI', function () {
      var L = TV.bizLoan(parseFloat(amt.value), parseFloat(rate.value), parseFloat(months.value), parseFloat(fee.value));
      if (!L) { out.textContent = 'Enter the loan amount and term.'; return; }
      var rows = '';
      L.years.forEach(function (y) { rows += '<tr><td style="padding:6px;border-bottom:1px solid #ddd">Year ' + y.year + '</td><td style="padding:6px;border-bottom:1px solid #ddd;text-align:right">' + fmt(y.principal) + '</td><td style="padding:6px;border-bottom:1px solid #ddd;text-align:right">' + fmt(y.interest) + '</td><td style="padding:6px;border-bottom:1px solid #ddd;text-align:right">' + fmt(y.balance) + '</td></tr>'; });
      out.innerHTML = '';
      ['Monthly EMI: ' + fmt(L.emi),
       'Processing fee (one-time): ' + fmt(L.fee),
       'Total interest: ' + fmt(L.interest),
       'Total repayment (EMI × term): ' + fmt(L.total),
       'Total cost including fee: ' + fmt(L.grandTotal)].forEach(function (t) { out.appendChild(h('p', null, t)); });
      var tbl = h('table', { style: 'width:100%;border-collapse:collapse;font-size:14px;margin-top:8px' });
      tbl.innerHTML = '<tr><th style="text-align:left;padding:6px;border-bottom:2px solid #cfa14f">Period</th><th style="text-align:right;padding:6px;border-bottom:2px solid #cfa14f">Principal paid</th><th style="text-align:right;padding:6px;border-bottom:2px solid #cfa14f">Interest paid</th><th style="text-align:right;padding:6px;border-bottom:2px solid #cfa14f">Balance left</th></tr>' + rows;
      out.appendChild(tbl);
      out.appendChild(h('p', null, 'Estimate for a standard reducing-balance business loan. Your bank\u2019s exact figures can differ slightly with fees and insurance.'));
    }));
  }
  function tGratuity(box) {
    var out = res(box);
    var totalSal = num({ placeholder: 'Total monthly salary', step: 'any', value: '8000' });
    var basicSal = num({ placeholder: 'Basic salary (monthly, from contract)', step: 'any', value: '4800' });
    var start = dateEntry();
    var end = dateEntry(); end.value = new Date().toISOString().slice(0, 10);
    box.appendChild(field('Total monthly salary', totalSal)); box.appendChild(field('Basic salary (monthly)', basicSal));
    box.appendChild(field('Job start date', start)); box.appendChild(field('Last working day', end));
    box.appendChild(btn('Calculate salary figures & gratuity', function () {
      var tot = parseFloat(totalSal.value), bas = parseFloat(basicSal.value);
      if (!(tot > 0 && bas > 0)) { out.textContent = 'Enter both salary figures.'; return; }
      if (!start.value || !end.value) { out.textContent = 'Pick the start and end dates.'; return; }
      var sd = new Date(start.value + 'T00:00:00'), ed = new Date(end.value + 'T00:00:00');
      if (ed <= sd) { out.textContent = 'The last working day must be after the start date.'; return; }
      var svc = TV.age(sd, ed), yearsFloat = svc.years + svc.months / 12 + svc.days / 365;
      var g = TV.gratuity(bas, yearsFloat);
      var ls = [
        'Annual package: ' + fmt(tot * 12) + ' · Daily rate (÷30): ' + fmt(tot / 30) + ' · Hourly (÷30 days, 8 hrs): ' + fmt(tot / 240),
        'Service: ' + svc.years + ' years, ' + svc.months + ' months, ' + svc.days + ' days'
      ];
      if (!g.eligible) ls.push('End-of-service gratuity: none — UAE gratuity starts after 1 full year of service.');
      else {
        ls.push('Gratuity days earned: ' + g.days + ' days of basic salary (21 days/year for the first 5 years, 30 days/year after that)');
        ls.push('Daily basic wage: ' + fmt(bas / 30));
        ls.push('Estimated gratuity: ' + fmt(g.amount) + (g.capped ? ' (capped at 2 years\u2019 basic salary, the legal maximum)' : ''));
      }
      ls.push('Estimate only, based on the UAE Labour Law end-of-service rules on basic salary. Your final figure is confirmed by your employer / MOHRE and can differ with contract type and unpaid leave.');
      lines(out, ls);
    }));
  }
  function tLatePay(box) {
    var out = res(box);
    var amt = num({ placeholder: 'Invoice amount', step: 'any', value: '10000' });
    var due = dateEntry();
    var paid = dateEntry(); paid.value = new Date().toISOString().slice(0, 10);
    var rate = num({ placeholder: 'Late fee rate %', step: 'any', value: '12' });
    var period = h('select'); ['per year', 'per month'].forEach(function (o) { period.appendChild(h('option', null, o)); });
    box.appendChild(field('Invoice amount', amt)); box.appendChild(field('Due date', due)); box.appendChild(field('Payment date (today if still unpaid)', paid));
    box.appendChild(field('Late payment rate %', rate)); box.appendChild(field('Rate period', period));
    box.appendChild(btn('Calculate late interest', function () {
      var a = parseFloat(amt.value);
      if (!(a > 0)) { out.textContent = 'Enter the invoice amount.'; return; }
      if (!due.value || !paid.value) { out.textContent = 'Pick both dates.'; return; }
      var days = Math.round((new Date(paid.value + 'T00:00:00') - new Date(due.value + 'T00:00:00')) / 86400000);
      if (days <= 0) { lines(out, ['Not overdue — the payment date is on or before the due date.', 'Amount due: ' + fmt(a)]); return; }
      var annual = (parseFloat(rate.value) || 0) * (period.value === 'per month' ? 12 : 1);
      var L = TV.lateInterest(a, annual, days);
      lines(out, ['Days overdue: ' + days, 'Interest rate used: ' + annual + '% per year (simple interest, no compounding)', 'Late interest: ' + fmt(L.interest), 'Total now due: ' + fmt(L.total), 'Note: only charge late fees your contract or invoice terms actually allow — this is a calculation aid, not legal advice.']);
    }));
  }
  function tExpenses(box) {
    var out = res(box);
    var KEY = 'gearqo-expense-tracker-v1', entries = [];
    try { entries = JSON.parse(localStorage.getItem(KEY) || '[]'); if (!Array.isArray(entries)) entries = []; } catch (e) { entries = []; }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(entries)); } catch (e) {} }
    var dIn = dateEntry(); dIn.value = new Date().toISOString().slice(0, 10);
    var desc = h('input', { type: 'text', placeholder: 'e.g. Office rent — December' });
    var cat = h('select'); ['Rent', 'Salaries & Wages', 'Supplies & Materials', 'Transport', 'Marketing', 'Utilities', 'Equipment', 'Food & Hospitality', 'Other'].forEach(function (o) { cat.appendChild(h('option', null, o)); });
    var amt = num({ placeholder: 'Amount', step: 'any' });
    var month = h('input', { type: 'month' }); month.value = new Date().toISOString().slice(0, 7);
    box.appendChild(field('Date', dIn)); box.appendChild(field('Description', desc)); box.appendChild(field('Category', cat)); box.appendChild(field('Amount', amt));
    box.appendChild(btn('Add expense', function () {
      var a = parseFloat(amt.value);
      if (!dIn.value || !(a > 0)) { out.textContent = 'Pick a date and enter an amount above 0.'; return; }
      entries.push({ d: dIn.value, t: desc.value.trim() || 'Expense', c: cat.value, a: a });
      entries.sort(function (x, y) { return x.d < y.d ? -1 : 1; });
      save(); desc.value = ''; amt.value = '';
      month.value = dIn.value.slice(0, 7);
      render();
    }));
    box.appendChild(field('Show month', month));
    month.addEventListener('change', render);
    var row = h('div');
    row.appendChild(btn('Download CSV (this month)', function () {
      var list = entries.filter(function (e) { return e.d.slice(0, 7) === month.value; });
      download('data:text/csv;charset=utf-8,' + encodeURIComponent(TV.expCsv(list)), 'expenses-' + month.value + '.csv');
    }));
    row.appendChild(btn('Clear all data', function () {
      if (window.confirm('Delete ALL saved expenses from this browser? Export a CSV first if you need them.')) { entries = []; save(); render(); }
    }));
    box.appendChild(row);
    function render() {
      out.innerHTML = '';
      var list = entries.map(function (e, i) { return { e: e, i: i }; }).filter(function (x) { return x.e.d.slice(0, 7) === month.value; });
      if (!entries.length) { out.textContent = 'No expenses saved yet. Add your first one above — entries are saved only in this browser on this device, nothing is uploaded.'; return; }
      if (!list.length) { out.textContent = 'No expenses in ' + month.value + '. Pick another month or add one above.'; return; }
      var tbl = h('table', { style: 'width:100%;border-collapse:collapse;font-size:14px' });
      var thead = h('tr');
      ['Date', 'Description', 'Category', 'Amount', ''].forEach(function (t, ix) { var th = h('th', { style: 'text-align:' + (ix === 3 ? 'right' : 'left') + ';padding:6px;border-bottom:2px solid #cfa14f' }, t); thead.appendChild(th); });
      tbl.appendChild(thead);
      list.forEach(function (x) {
        var tr = h('tr');
        [x.e.d, x.e.t, x.e.c].forEach(function (v) { tr.appendChild(h('td', { style: 'padding:6px;border-bottom:1px solid #333' }, v)); });
        tr.appendChild(h('td', { style: 'padding:6px;border-bottom:1px solid #333;text-align:right' }, fmt(parseFloat(x.e.a) || 0)));
        var td = h('td', { style: 'padding:6px;border-bottom:1px solid #333;text-align:right' });
        var del = h('button', { 'class': 'btn', type: 'button' }, '✕');
        del.addEventListener('click', function () { entries.splice(x.i, 1); save(); render(); });
        td.appendChild(del); tr.appendChild(td); tbl.appendChild(tr);
      });
      out.appendChild(tbl);
      var tot = TV.expTotals(list.map(function (x) { return x.e; }));
      out.appendChild(h('p', null, 'Total for ' + month.value + ': ' + fmt(tot.total) + ' across ' + list.length + ' entries'));
      var parts = Object.keys(tot.byCat).sort().map(function (c) { return c + ': ' + fmt(tot.byCat[c]); });
      out.appendChild(h('p', null, 'By category — ' + parts.join(' · ')));
      out.appendChild(h('p', null, 'Saved only in this browser (localStorage) — clearing browser data deletes these entries, so export a CSV for your records.'));
    }
    render();
  }
  function tDiscountTax(box) {
    var price = num({ placeholder: 'e.g. 1050', step: 'any' }), disc = num({ placeholder: 'e.g. 10', step: 'any', value: '0' }), tax = num({ placeholder: 'e.g. 5', step: 'any', value: '5' });
    var mode = h('select'); ['Price excludes tax', 'Price includes tax'].forEach(function (o) { mode.appendChild(h('option', null, o)); });
    var row = h('div', { 'class': 'row' });
    row.appendChild(field('Price', price)); row.appendChild(field('Discount (%)', disc)); row.appendChild(field('Tax / VAT (%)', tax)); row.appendChild(field('Shelf price is', mode));
    var r = res(box);
    function upd() {
      var P = TV.priceCalc(parseFloat(price.value), parseFloat(disc.value), parseFloat(tax.value), mode.selectedIndex === 1);
      if (!P) { r.textContent = 'Enter a price to see the full breakdown.'; return; }
      var ls = [];
      if (mode.selectedIndex === 1) ls.push('Price before tax (taken out of the shelf price): ' + fmt(P.startNet));
      ls.push('Discount: −' + fmt(P.discountAmt));
      ls.push('Price after discount (before tax): ' + fmt(P.afterDiscount));
      ls.push('Tax: +' + fmt(P.taxAmt));
      ls.push('Customer pays: ' + fmt(P.final));
      lines(r, ls);
    }
    [price, disc, tax].forEach(function (i) { i.addEventListener('input', upd); });
    mode.addEventListener('change', upd);
    box.appendChild(row); upd();
  }
  function tRoi(box) {
    var out = res(box);
    var inv = num({ placeholder: 'Money invested', step: 'any', value: '50000' });
    var ret = num({ placeholder: 'Money returned / final value', step: 'any', value: '75000' });
    var yrs = num({ placeholder: 'Period (years) — for annualised return', step: 'any', value: '2' });
    box.appendChild(field('Invested', inv)); box.appendChild(field('Returned', ret)); box.appendChild(field('Period (years)', yrs));
    box.appendChild(btn('Calculate ROI', function () {
      var R = TV.roi(parseFloat(inv.value), parseFloat(ret.value), parseFloat(yrs.value));
      if (!R) { out.textContent = 'Enter what you invested and what came back.'; return; }
      var ls = [(R.gain >= 0 ? 'Gain: +' : 'Loss: ') + fmt(R.gain), 'Return on investment (ROI): ' + R.pct + '%'];
      if (R.annualised !== null) ls.push('Annualised return: ' + R.annualised + '% per year');
      ls.push('ROI compares money out vs money back only — it does not count your time or running costs unless you included them in the figures.');
      lines(out, ls);
    }));
  }
  function tDayRate(box) {
    var out = res(box);
    var target = num({ placeholder: 'Target income per month', step: 'any', value: '15000' });
    var days = num({ placeholder: 'Billable days per month', step: 'any', value: '20' });
    var buffer = num({ placeholder: 'Buffer for tax & expenses %', step: 'any', value: '20' });
    box.appendChild(field('Target take-home (per month)', target)); box.appendChild(field('Billable days per month', days)); box.appendChild(field('Buffer % (tax, software, unpaid admin time)', buffer));
    box.appendChild(btn('Calculate my rate', function () {
      var D = TV.dayRate(parseFloat(target.value), parseFloat(days.value), parseFloat(buffer.value));
      if (!D) { out.textContent = 'Enter your target income and billable days.'; return; }
      lines(out, ['You must bill per month: ' + fmt(D.need), 'Day rate: ' + fmt(D.day), 'Hourly rate (8-hour day): ' + fmt(D.hour), 'Weekly rate (5 billable days): ' + fmt(D.week), 'Billable days are the days you can actually charge a client — most freelancers and small agencies manage 15–22 a month after admin, marketing and holidays.']);
    }));
  }

  /* ---------- HR & workers tools ---------- */
  function fmtDateLong(iso) {
    var d = TV.dateOnly(iso);
    return d ? d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
  }
  function hm(mins) {
    mins = Math.round(mins);
    var h = Math.floor(mins / 60), m = mins % 60;
    return h + ' h ' + ('0' + m).slice(-2) + ' min';
  }
  function wkPicker(defaults) {
    var wrap = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px' });
    var names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], boxes = [];
    names.forEach(function (n, i) {
      var lab = h('label', { style: 'display:inline-flex;align-items:center;gap:4px;font-size:14px' });
      var cb = h('input', { type: 'checkbox' });
      cb.checked = (defaults || []).indexOf(i) >= 0;
      lab.appendChild(cb); lab.appendChild(document.createTextNode(n));
      wrap.appendChild(lab); boxes.push(cb);
    });
    wrap.getWeekend = function () { var r = []; boxes.forEach(function (cb, i) { if (cb.checked) r.push(i); }); return r; };
    return wrap;
  }
  function tWorkingDays(box) {
    var out = res(box);
    var d1 = dateEntry(), d2 = dateEntry();
    var wk = wkPicker([0, 6]);
    box.appendChild(field('From date', d1)); box.appendChild(field('To date', d2));
    box.appendChild(field('Weekend days (tick your weekly off days)', wk));
    box.appendChild(btn('Count working days', function () {
      if (!d1.value || !d2.value) { out.textContent = 'Please pick both dates.'; return; }
      var c = TV.dayCounts(d1.value, d2.value, wk.getWeekend());
      if (!c) { out.textContent = 'The To date must be on or after the From date.'; return; }
      lines(out, ['Total calendar days: ' + c.total, 'Working days: ' + c.working, 'Weekend / weekly-off days: ' + c.weekendDays]);
    }));
    out.textContent = 'Counts both the first and the last day. UAE weekends are Saturday and Sunday for most offices — tick Friday instead if that is your weekly off.';
  }
  function tNoticePeriod(box) {
    var out = res(box);
    var nd = dateEntry();
    var days = num({ placeholder: 'Notice period in days', step: '1', value: '30' });
    var mode = h('select');
    ['Day after the notice date (usual)', 'Including the notice date'].forEach(function (o) { mode.appendChild(h('option', null, o)); });
    box.appendChild(field('Date notice is given / resignation accepted', nd));
    box.appendChild(field('Notice period (days — 30 is common in the UAE)', days));
    box.appendChild(field('How the days are counted', mode));
    box.appendChild(btn('Find my last working day', function () {
      var n = parseInt(days.value, 10);
      if (!nd.value || !(n > 0)) { out.textContent = 'Pick the notice date and enter the notice period in days.'; return; }
      var last = TV.addDays(nd.value, mode.selectedIndex === 0 ? n : n - 1);
      var ls = ['Last working day: ' + fmtDateLong(last)];
      var today = TV.isoOf(new Date());
      var diff = Math.round((TV.dateOnly(last) - TV.dateOnly(today)) / 86400000);
      if (diff > 0) ls.push('That is ' + diff + ' calendar days from today (' + Math.floor(diff / 7) + ' weeks and ' + (diff % 7) + ' days).');
      else if (diff === 0) ls.push('That is today.');
      else ls.push('That date has already passed.');
      ls.push('This counts calendar days, the way most UAE contracts count a notice period. If your contract counts working days instead, use the Working Days Calculator. Always confirm the final date with your HR in writing.');
      lines(out, ls);
    }));
  }
  function tShiftHours(box) {
    var out = res(box);
    var st = timeEntry(), en = timeEntry();
    var brk = num({ placeholder: 'Break minutes (e.g. 60)', step: '1', value: '60' });
    var per = num({ placeholder: 'Shifts like this per week', step: '1', value: '6' });
    var rate = num({ placeholder: 'Hourly rate (optional)', step: 'any' });
    box.appendChild(field('Shift start', st)); box.appendChild(field('Shift end (next day is fine for night shifts)', en));
    box.appendChild(field('Unpaid break (minutes)', brk)); box.appendChild(field('Shifts per week', per)); box.appendChild(field('Hourly rate (optional — for pay)', rate));
    box.appendChild(btn('Calculate shift hours', function () {
      var r = TV.shiftMinutes(st.value, en.value, brk.value);
      if (!r) { out.textContent = 'Please set both the start and end times.'; return; }
      var n = Math.max(1, parseInt(per.value, 10) || 1);
      var ls = ['Time at work (before break): ' + hm(r.gross), 'Paid time per shift: ' + hm(r.net) + ' (' + r.hours + ' hours)', 'Paid time per week (' + n + ' shifts): ' + hm(r.net * n) + ' (' + Math.round(r.hours * n * 100) / 100 + ' hours)'];
      var rt = parseFloat(rate.value);
      if (rt > 0) ls.push('Pay per shift: ' + fmt(r.hours * rt) + ' · Pay per week: ' + fmt(r.hours * n * rt));
      lines(out, ls);
    }));
  }
  function tOvertime(box) {
    var out = res(box);
    var rate = num({ placeholder: 'Your hourly rate', step: 'any' });
    var sal = num({ placeholder: 'Monthly salary (optional — fills the hourly rate)', step: 'any' });
    box.appendChild(field('Hourly rate', rate));
    box.appendChild(field('…or monthly salary (hourly = salary ÷ 30 days ÷ 8 hours, the usual UAE payroll basis)', sal));
    box.appendChild(btn('Use monthly salary', function () {
      var s = parseFloat(sal.value);
      if (!(s > 0)) { out.textContent = 'Enter your monthly salary first.'; return; }
      rate.value = Math.round(s / 240 * 100) / 100;
      out.textContent = 'Hourly rate set to ' + rate.value + ' — now enter your overtime hours below and tap Calculate.';
    }));
    var defs = [
      ['Normal overtime hours (weekday, after hours)', '1.25'],
      ['Rest-day / weekend overtime hours', '1.5'],
      ['Night overtime hours', '1.5']
    ];
    var rows = [];
    defs.forEach(function (d) {
      var hrs = num({ placeholder: 'Hours', step: 'any', value: '0' });
      var mult = num({ placeholder: 'Multiplier', step: 'any', value: d[1] });
      box.appendChild(field(d[0] + ' — hours', hrs));
      box.appendChild(field(d[0] + ' — pay multiplier (editable)', mult));
      rows.push({ hrs: hrs, mult: mult, label: d[0] });
    });
    var cHrs = num({ placeholder: 'Hours', step: 'any', value: '0' });
    var cMult = num({ placeholder: 'Multiplier', step: 'any', value: '1' });
    box.appendChild(field('Any other overtime — hours', cHrs));
    box.appendChild(field('Any other overtime — pay multiplier (editable)', cMult));
    rows.push({ hrs: cHrs, mult: cMult, label: 'Other overtime' });
    box.appendChild(btn('Calculate overtime pay', function () {
      var rt = parseFloat(rate.value);
      if (!(rt > 0)) { out.textContent = 'Enter your hourly rate (or use the monthly salary button above).'; return; }
      var data = rows.map(function (r) { return { hours: r.hrs.value, rate: rt, mult: r.mult.value, label: r.label }; });
      var t = TV.overtime(data);
      if (!t) { out.textContent = 'Enter at least one row of overtime hours.'; return; }
      var ls = data.filter(function (r) { return (parseFloat(r.hours) || 0) > 0; }).map(function (r) {
        return r.label + ': ' + (parseFloat(r.hours) || 0) + ' h × ' + rt + ' × ' + (parseFloat(r.mult) || 0) + ' = ' + fmt((parseFloat(r.hours) || 0) * rt * (parseFloat(r.mult) || 0));
      });
      ls.push('Total overtime: ' + t.hours + ' hours');
      ls.push('Total overtime pay: ' + fmt(t.pay));
      ls.push('The 1.25× and 1.5× multipliers are the usual UAE Labour Law rates for overtime and rest-day/night work. Your contract or company policy controls the final figure — edit the multipliers to match it.');
      lines(out, ls);
    }));
  }
  function tSalaryBreakdown(box) {
    var out = res(box);
    var m = num({ placeholder: 'Total monthly salary', step: 'any', value: '8000' });
    var bp = num({ placeholder: 'Basic salary % of total', step: 'any', value: '60' });
    box.appendChild(field('Total monthly salary (full package)', m));
    box.appendChild(field('Basic salary share (%) — from your contract; 60% is common in the UAE', bp));
    box.appendChild(btn('Break it down', function () {
      var b = TV.salaryBreakdown(parseFloat(m.value), parseFloat(bp.value));
      if (!b) { out.textContent = 'Enter a monthly salary and a basic share between 1 and 100%.'; return; }
      lines(out, [
        'Basic salary (monthly): ' + fmt(b.basic),
        'Allowances (monthly): ' + fmt(b.allowances),
        'Per year — total: ' + fmt(b.annualTotal) + ' · basic: ' + fmt(b.annualBasic),
        'Per day (÷ 30) — total: ' + fmt(b.dailyTotal) + ' · basic: ' + fmt(b.dailyBasic),
        'Per hour (÷ 30 days, 8 hrs) — total: ' + fmt(b.hourlyTotal) + ' · basic: ' + fmt(b.hourlyBasic),
        'End-of-service gratuity in the UAE is calculated on the BASIC salary — that is why the basic share matters. Estimate yours with the UAE Gratuity Calculator (in this section).'
      ]);
    }));
  }
  function tLeaveBalance(box) {
    var out = res(box);
    var ent = num({ placeholder: 'Annual leave entitlement (days)', step: 'any', value: '30' });
    var taken = num({ placeholder: 'Days already taken this year', step: 'any', value: '0' });
    var carry = num({ placeholder: 'Days carried over from last year', step: 'any', value: '0' });
    var months = num({ placeholder: 'Months completed this year (optional — for accrual)', step: 'any' });
    box.appendChild(field('Annual leave entitlement (days — 30 is the UAE standard after one year)', ent));
    box.appendChild(field('Leave days already taken', taken));
    box.appendChild(field('Carried over from last year (days)', carry));
    box.appendChild(field('Months of this leave year completed (optional)', months));
    box.appendChild(btn('Check my balance', function () {
      var e = parseFloat(ent.value), t = parseFloat(taken.value) || 0, c = parseFloat(carry.value) || 0;
      if (!(e > 0)) { out.textContent = 'Enter your annual entitlement.'; return; }
      var ls = ['Total available this year: ' + fmt(e + c) + ' days (' + fmt(e) + ' entitlement + ' + fmt(c) + ' carried over)', 'Already taken: ' + fmt(t) + ' days', 'Balance remaining: ' + fmt(e + c - t) + ' days'];
      var mo = parseFloat(months.value);
      if (mo > 0) {
        var acc = Math.round(e * Math.min(mo, 12) / 12 * 100) / 100;
        ls.push('Accrued by now (' + mo + ' months): ' + fmt(acc) + ' days' + (c ? ' + ' + fmt(c) + ' carried over' : '') + ' — usable balance if your company releases leave only as it accrues: ' + fmt(Math.max(0, acc + c - t)) + ' days');
      }
      ls.push('Rules differ by company — some let you use the full year\u2019s leave in advance, others only what you have accrued. Your HR policy decides.');
      lines(out, ls);
    }));
  }
  function tLeavePlanner(box) {
    var out = res(box);
    var bal = num({ placeholder: 'Your current leave balance (days)', step: 'any', value: '20' });
    var d1 = dateEntry(), d2 = dateEntry();
    var hol = num({ placeholder: 'Public holidays inside those dates', step: '1', value: '0' });
    var wk = wkPicker([0, 6]);
    box.appendChild(field('Current leave balance (days)', bal));
    box.appendChild(field('Leave starts', d1)); box.appendChild(field('Leave ends (last day away)', d2));
    box.appendChild(field('Public holidays that fall inside the trip (days)', hol));
    box.appendChild(field('Weekend days (your weekly off days)', wk));
    box.appendChild(btn('Plan this leave', function () {
      if (!d1.value || !d2.value) { out.textContent = 'Pick the start and end dates.'; return; }
      var c = TV.dayCounts(d1.value, d2.value, wk.getWeekend());
      if (!c) { out.textContent = 'The end date must be on or after the start date.'; return; }
      var hdays = Math.max(0, parseInt(hol.value, 10) || 0);
      var need = Math.max(0, c.working - hdays);
      var b = parseFloat(bal.value) || 0;
      var ls = ['Calendar days away: ' + c.total, 'Weekly-off days inside: ' + c.weekendDays, 'Public holidays deducted: ' + hdays, 'Leave days needed from your balance: ' + need, 'Balance after this leave: ' + fmt(b - need) + ' days'];
      if (need > b) ls.push('Careful: this trip needs ' + need + ' days but your balance is ' + fmt(b) + ' — the extra ' + fmt(need - b) + ' days would be unpaid leave unless your company agrees otherwise.');
      lines(out, ls);
    }));
  }
  function tPayslip(box) {
    var out = res(box);
    var comp = txt({ placeholder: 'e.g. Al Noor Trading LLC' });
    var emp = txt({ placeholder: 'e.g. Priya Kumar' });
    var desig = txt({ placeholder: 'e.g. Sales Executive' });
    var month = h('input', { type: 'month' });
    var basic = num({ placeholder: 'Basic salary', step: 'any', value: '0' });
    function moneyRow(labelText, ph) { var n = num({ placeholder: ph || '0', step: 'any', value: '0' }); box.appendChild(field(labelText, n)); return n; }
    box.appendChild(field('Company name', comp)); box.appendChild(field('Employee name', emp)); box.appendChild(field('Designation', desig)); box.appendChild(field('Payslip month', month));
    box.appendChild(field('Basic salary', basic));
    var hra = moneyRow('Housing allowance', '0'), tra = moneyRow('Transport allowance', '0'), oth = moneyRow('Other allowances', '0');
    var otp = moneyRow('Overtime pay', '0'), bon = moneyRow('Bonus / other earnings', '0');
    var ded1 = moneyRow('Deduction — unpaid leave / absence', '0'), ded2 = moneyRow('Deduction — loan / advance recovery', '0'), ded3 = moneyRow('Deduction — other', '0');
    box.appendChild(btn('Create payslip', function () {
      function v(x) { return parseFloat(x.value) || 0; }
      var earn = [['Basic salary', v(basic)], ['Housing allowance', v(hra)], ['Transport allowance', v(tra)], ['Other allowances', v(oth)], ['Overtime pay', v(otp)], ['Bonus / other earnings', v(bon)]];
      var ded = [['Unpaid leave / absence', v(ded1)], ['Loan / advance recovery', v(ded2)], ['Other deductions', v(ded3)]];
      var gross = earn.reduce(function (s, r) { return s + r[1]; }, 0);
      var td = ded.reduce(function (s, r) { return s + r[1]; }, 0);
      out.innerHTML = '';
      var wrap = h('div', { style: 'background:#fff;color:#111;padding:18px;border-radius:10px' });
      wrap.appendChild(h('h3', { style: 'margin:0 0 2px;color:#111' }, comp.value.trim() || 'Company'));
      wrap.appendChild(h('p', { style: 'margin:0 0 10px;color:#333' }, 'Payslip — ' + (month.value || '') + (emp.value.trim() ? ' · ' + emp.value.trim() : '') + (desig.value.trim() ? ' · ' + desig.value.trim() : '')));
      var tbl = h('table', { style: 'width:100%;border-collapse:collapse;font-size:14px;color:#111' });
      function row(a, b, bold) {
        var tr = h('tr');
        tr.appendChild(h('td', { style: 'padding:5px 6px;border-bottom:1px solid #ccc' + (bold ? ';font-weight:700' : '') }, a));
        tr.appendChild(h('td', { style: 'padding:5px 6px;border-bottom:1px solid #ccc;text-align:right' + (bold ? ';font-weight:700' : '') }, fmt(b)));
        tbl.appendChild(tr);
      }
      earn.forEach(function (r) { if (r[1]) row(r[0], r[1]); });
      row('Gross pay', gross, true);
      ded.forEach(function (r) { if (r[1]) row(r[0], -r[1]); });
      row('Total deductions', td, true);
      row('NET PAY', gross - td, true);
      wrap.appendChild(tbl);
      wrap.appendChild(h('p', { style: 'margin:10px 0 0;color:#333;font-size:12px' }, 'Generated with Gearqo. This payslip is a simple statement of the figures entered — check them against your payroll records.'));
      out.appendChild(wrap);
    }));
    box.appendChild(btn('Print / Save as PDF', function () { window.print(); }));
    out.textContent = 'Fill the boxes and tap Create payslip, then Print to save it as a PDF.';
  }
  function tOfferLetter(box) {
    var out = res(box);
    var comp = txt({ placeholder: 'e.g. Al Noor Trading LLC' });
    var cand = txt({ placeholder: 'e.g. Priya Kumar' });
    var title = txt({ placeholder: 'e.g. Sales Executive' });
    var loc = txt({ placeholder: 'e.g. Dubai, UAE' });
    var start = dateEntry();
    var sal = num({ placeholder: 'Total monthly salary', step: 'any' });
    var bp = num({ placeholder: 'Basic salary % of total', step: 'any', value: '60' });
    var prob = num({ placeholder: 'Probation period (months)', step: '1', value: '6' });
    var notice = num({ placeholder: 'Notice period (days)', step: '1', value: '30' });
    var leave = num({ placeholder: 'Annual leave (days)', step: '1', value: '30' });
    var hr = txt({ placeholder: 'e.g. Fatima Al Mansoori, HR Manager' });
    box.appendChild(field('Company name', comp)); box.appendChild(field('Candidate name', cand)); box.appendChild(field('Job title', title));
    box.appendChild(field('Work location', loc)); box.appendChild(field('Joining date', start));
    box.appendChild(field('Total monthly salary', sal)); box.appendChild(field('Basic salary (% of total)', bp));
    box.appendChild(field('Probation (months)', prob)); box.appendChild(field('Notice period (days)', notice)); box.appendChild(field('Annual leave (days)', leave));
    box.appendChild(field('Signed by (name & title)', hr));
    box.appendChild(btn('Create offer letter', function () {
      var s = parseFloat(sal.value), p = parseFloat(bp.value);
      if (!comp.value.trim() || !cand.value.trim() || !title.value.trim() || !(s > 0)) { out.textContent = 'Fill at least the company, candidate, job title and salary.'; return; }
      var basic = Math.round(s * (p > 0 && p <= 100 ? p : 60) / 100 * 100) / 100;
      var L = [];
      L.push(comp.value.trim());
      L.push('');
      L.push('Date: ' + new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }));
      L.push('');
      L.push('Dear ' + cand.value.trim() + ',');
      L.push('');
      L.push('We are pleased to offer you the position of ' + title.value.trim() + (loc.value.trim() ? ' at our ' + loc.value.trim() + ' office' : '') + '. The main terms of your employment are:');
      L.push('');
      L.push('• Joining date: ' + (start.value ? fmtDateLong(start.value) : 'to be agreed'));
      L.push('• Monthly salary: ' + fmt(s) + ' in total, made up of a basic salary of ' + fmt(basic) + ' and allowances of ' + fmt(Math.round((s - basic) * 100) / 100) + '.');
      L.push('• Probation: ' + (parseInt(prob.value, 10) || 0) + ' months from the joining date.');
      L.push('• Annual leave: ' + (parseInt(leave.value, 10) || 0) + ' days per year.');
      L.push('• Notice period: ' + (parseInt(notice.value, 10) || 0) + ' days from either side, as per the UAE Labour Law and your employment contract.');
      L.push('');
      L.push('This offer is subject to the terms of the employment contract, which you will sign on or before your joining date, and to verification of your documents.');
      L.push('');
      L.push('Please sign and return a copy of this letter to confirm your acceptance. We look forward to welcoming you to the team.');
      L.push('');
      L.push('For ' + comp.value.trim());
      L.push(hr.value.trim() || 'HR Department');
      L.push('');
      L.push('Accepted: ______________________   Date: ____________');
      L.push(cand.value.trim());
      out.innerHTML = '';
      var ta = h('textarea', { rows: '24', style: 'width:100%' });
      ta.value = L.join('\n');
      out.appendChild(ta);
      out.appendChild(h('p', null, 'This is a generated template, not a legal document — have your HR or legal adviser review it before issuing. You can edit the text above before printing.'));
    }));
    box.appendChild(btn('Print / Save as PDF', function () { window.print(); }));
  }
  function tAttendanceRegister(box) {
    var out = res(box);
    var KEY = 'gearqo-attendance-register-v1', state = { employees: [], marks: {} };
    try { var raw = JSON.parse(localStorage.getItem(KEY) || 'null'); if (raw && Array.isArray(raw.employees) && raw.marks) state = raw; } catch (e) {}
    function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
    var month = h('input', { type: 'month' }); month.value = new Date().toISOString().slice(0, 7);
    var nameIn = txt({ placeholder: 'Employee name — e.g. Priya Kumar' });
    box.appendChild(field('Register month', month));
    box.appendChild(field('Add employee', nameIn));
    box.appendChild(btn('Add employee', function () {
      var n = nameIn.value.trim();
      if (!n) { out.textContent = 'Type an employee name first.'; return; }
      if (state.employees.indexOf(n) >= 0) { out.textContent = n + ' is already on the list.'; return; }
      state.employees.push(n); save(); nameIn.value = ''; render();
    }));
    month.addEventListener('change', render);
    var btnRow = h('div');
    btnRow.appendChild(btn('Download CSV (this month)', function () {
      var dim = daysInMonth(), head = ['Employee'];
      for (var d = 1; d <= dim; d++) head.push(String(d));
      head.push('Present', 'Absent', 'Leave', 'Half day', 'Weekly off', 'Attendance %');
      var rows = [head.join(',')];
      state.employees.forEach(function (emp) {
        var r = ['"' + emp.replace(/"/g, '""') + '"'], ms = [];
        for (var d2 = 1; d2 <= dim; d2++) { var mk = state.marks[key(emp, d2)] || ''; ms.push(mk); r.push(mk); }
        var s = TV.attSummary(ms);
        r.push(s.P, s.A, s.L, s.H, s.W, s.pct + '%');
        rows.push(r.join(','));
      });
      download('data:text/csv;charset=utf-8,' + encodeURIComponent(rows.join('\n')), 'attendance-register-' + month.value + '.csv');
    }));
    btnRow.appendChild(btn('Clear this month\u2019s marks', function () {
      if (!window.confirm('Remove all attendance marks for ' + month.value + '? Employee names stay.')) return;
      Object.keys(state.marks).forEach(function (k) { if (k.split('|')[1].slice(0, 7) === month.value) delete state.marks[k]; });
      save(); render();
    }));
    btnRow.appendChild(btn('Clear all data', function () {
      if (!window.confirm('Delete ALL attendance data (employees and marks) from this browser?')) return;
      state = { employees: [], marks: {} }; save(); render();
    }));
    box.appendChild(btnRow);
    function daysInMonth() { var p = month.value.split('-'); return new Date(+p[0], +p[1], 0).getDate(); }
    function key(emp, d) { return emp + '|' + month.value + '-' + ('0' + d).slice(-2); }
    function render() {
      out.innerHTML = '';
      if (!state.employees.length) { out.textContent = 'Add your first employee above. The register is saved only in this browser on this device — nothing is uploaded, and clearing browser data deletes it, so download a CSV for your records.'; return; }
      var dim = daysInMonth();
      var wrap = h('div', { style: 'overflow-x:auto' });
      var tbl = h('table', { style: 'border-collapse:collapse;font-size:12px;white-space:nowrap' });
      var head = h('tr');
      head.appendChild(h('th', { style: 'padding:4px 6px;border-bottom:2px solid #cfa14f;text-align:left' }, 'Employee'));
      for (var d = 1; d <= dim; d++) head.appendChild(h('th', { style: 'padding:4px 2px;border-bottom:2px solid #cfa14f' }, String(d)));
      head.appendChild(h('th', { style: 'padding:4px 6px;border-bottom:2px solid #cfa14f' }, 'Attendance'));
      tbl.appendChild(head);
      state.employees.forEach(function (emp) {
        var tr = h('tr');
        var nameTd = h('td', { style: 'padding:4px 6px;border-bottom:1px solid #333' });
        nameTd.appendChild(document.createTextNode(emp + ' '));
        var del = h('button', { 'class': 'btn', type: 'button', style: 'padding:1px 7px;font-size:11px' }, '✕');
        del.addEventListener('click', function () {
          if (!window.confirm('Remove ' + emp + ' and all their marks?')) return;
          state.employees = state.employees.filter(function (e) { return e !== emp; });
          Object.keys(state.marks).forEach(function (k) { if (k.split('|')[0] === emp) delete state.marks[k]; });
          save(); render();
        });
        nameTd.appendChild(del);
        tr.appendChild(nameTd);
        var pctTd = h('td', { style: 'padding:4px 6px;border-bottom:1px solid #333;font-weight:700' }, '');
        for (var dd = 1; dd <= dim; dd++) {
          (function (day) {
            var td = h('td', { style: 'padding:2px 1px;border-bottom:1px solid #333' });
            var sel = h('select', { style: 'font-size:11px;padding:1px 0;max-width:44px' });
            ['', 'P', 'A', 'L', 'H', 'W'].forEach(function (o) { sel.appendChild(h('option', { value: o }, o || '–')); });
            sel.value = state.marks[key(emp, day)] || '';
            sel.addEventListener('change', function () {
              if (sel.value) state.marks[key(emp, day)] = sel.value; else delete state.marks[key(emp, day)];
              save();
              var ms = [];
              for (var x = 1; x <= dim; x++) ms.push(state.marks[key(emp, x)] || '');
              var s = TV.attSummary(ms.filter(function (v) { return v; }));
              pctTd.textContent = s.marked ? s.pct + '% (P' + s.P + ' A' + s.A + ' L' + s.L + ' H' + s.H + ')' : '';
            });
            td.appendChild(sel); tr.appendChild(td);
          })(dd);
        }
        var ms0 = [];
        for (var x0 = 1; x0 <= dim; x0++) { var mv = state.marks[key(emp, x0)]; if (mv) ms0.push(mv); }
        var s0 = TV.attSummary(ms0);
        pctTd.textContent = s0.marked ? s0.pct + '% (P' + s0.P + ' A' + s0.A + ' L' + s0.L + ' H' + s0.H + ')' : '';
        tr.appendChild(pctTd);
        tbl.appendChild(tr);
      });
      wrap.appendChild(tbl);
      out.appendChild(wrap);
      out.appendChild(h('p', null, 'P = Present · A = Absent · L = Leave · H = Half day · W = Weekly off. Attendance % = Present ÷ (Present + Absent + Leave + Half day); weekly-off days are not counted. Saved only in this browser — download the CSV for your records.'));
    }
    render();
  }

  /* ---------- designer batch 2 — A-to-Z pass (2026-12-24) ---------- */
  function tCmyk(box) {
    var out = res(box);
    var col = h('input', { type: 'color', value: '#d4af37' });
    var hexIn = txt({ value: '#D4AF37' });
    var rIn = num({ value: 212, min: 0, max: 255 }), gIn = num({ value: 175, min: 0, max: 255 }), bIn = num({ value: 55, min: 0, max: 255 });
    var cIn = num({ value: 0, min: 0, max: 100 }), mIn = num({ value: 18, min: 0, max: 100 }), yIn = num({ value: 74, min: 0, max: 100 }), kIn = num({ value: 17, min: 0, max: 100 });
    var prev = h('div', { style: 'height:110px;border-radius:14px;background:#d4af37;margin:8px 0' });
    var syncing = false;
    function clamp(v, mx) { v = parseInt(v, 10); if (isNaN(v)) v = 0; return Math.max(0, Math.min(mx, v)); }
    function show(rgb, cmyk) {
      var hex = rgbToHex(rgb[0], rgb[1], rgb[2]);
      prev.style.background = hex;
      out.textContent = 'HEX ' + hex.toUpperCase() + ' · RGB ' + rgb.join(', ') + ' · CMYK ' + cmyk.join(', ') + '. Note: screen CMYK is a close approximation — for exact brand colours, ask your printer for a printed proof.';
    }
    function fromRgb() {
      if (syncing) return; syncing = true;
      var rgb = [clamp(rIn.value, 255), clamp(gIn.value, 255), clamp(bIn.value, 255)];
      var cmyk = TV.rgbToCmyk(rgb[0], rgb[1], rgb[2]);
      cIn.value = cmyk[0]; mIn.value = cmyk[1]; yIn.value = cmyk[2]; kIn.value = cmyk[3];
      hexIn.value = rgbToHex(rgb[0], rgb[1], rgb[2]).toUpperCase(); col.value = rgbToHex(rgb[0], rgb[1], rgb[2]);
      show(rgb, cmyk); syncing = false;
    }
    function fromCmyk() {
      if (syncing) return; syncing = true;
      var cmyk = [clamp(cIn.value, 100), clamp(mIn.value, 100), clamp(yIn.value, 100), clamp(kIn.value, 100)];
      var rgb = TV.cmykToRgb(cmyk[0], cmyk[1], cmyk[2], cmyk[3]);
      rIn.value = rgb[0]; gIn.value = rgb[1]; bIn.value = rgb[2];
      hexIn.value = rgbToHex(rgb[0], rgb[1], rgb[2]).toUpperCase(); col.value = rgbToHex(rgb[0], rgb[1], rgb[2]);
      show(rgb, cmyk); syncing = false;
    }
    [rIn, gIn, bIn].forEach(function (i) { i.addEventListener('input', fromRgb); });
    [cIn, mIn, yIn, kIn].forEach(function (i) { i.addEventListener('input', fromCmyk); });
    col.addEventListener('input', function () { var rgb = hexToRgb(col.value); rIn.value = rgb[0]; gIn.value = rgb[1]; bIn.value = rgb[2]; fromRgb(); });
    hexIn.addEventListener('change', function () {
      var v = hexIn.value.trim().replace(/^#/, '');
      if (/^[0-9a-fA-F]{6}$/.test(v)) { var rgb = hexToRgb('#' + v); rIn.value = rgb[0]; gIn.value = rgb[1]; bIn.value = rgb[2]; fromRgb(); }
    });
    var row1 = h('div', { 'class': 'row' }); row1.appendChild(field('Pick a colour', col)); row1.appendChild(field('HEX', hexIn));
    box.appendChild(row1);
    var row2 = h('div', { 'class': 'row' }); row2.appendChild(field('Red (0–255)', rIn)); row2.appendChild(field('Green (0–255)', gIn)); row2.appendChild(field('Blue (0–255)', bIn));
    box.appendChild(row2);
    var row3 = h('div', { 'class': 'row' }); row3.appendChild(field('Cyan %', cIn)); row3.appendChild(field('Magenta %', mIn)); row3.appendChild(field('Yellow %', yIn)); row3.appendChild(field('Black (K) %', kIn));
    box.appendChild(row3);
    box.appendChild(prev);
    var brow = h('div');
    brow.appendChild(btn('Copy HEX', function () { copyText(hexIn.value.toUpperCase(), out, 'HEX copied.'); }));
    brow.appendChild(btn('Copy CMYK', function () { copyText('cmyk(' + [cIn.value, mIn.value, yIn.value, kIn.value].join(', ') + ')', out, 'CMYK copied.'); }));
    box.appendChild(brow);
    fromRgb();
  }

  function tPaper(box) {
    var out = res(box);
    var sel = h('select');
    Object.keys(TV.PAPER).forEach(function (n) { sel.appendChild(h('option', { value: n }, n)); });
    sel.value = 'A4';
    var landC = h('input', { type: 'checkbox' });
    var landL = h('label', { style: 'display:flex;gap:8px;align-items:center;margin:6px 0' }); landL.appendChild(landC); landL.appendChild(document.createTextNode('Landscape (swap width and height)'));
    var prev = h('div', { style: 'background:#2b3446;border:2px solid #e9c883;border-radius:6px;margin:10px auto;transition:all .2s' });
    var table = h('div', { style: 'font-size:16px;line-height:1.9' });
    function run() {
      var mm = TV.PAPER[sel.value], w = mm[0], hh = mm[1];
      if (landC.checked) { var t = w; w = hh; hh = t; }
      var inch = function (v) { return (v / 25.4).toFixed(2); };
      var cm = function (v) { return (v / 10).toFixed(1); };
      var px = function (v, dpi) { return Math.round(v / 25.4 * dpi); };
      table.innerHTML = '';
      [['Millimetres', w + ' × ' + hh + ' mm'], ['Centimetres', cm(w) + ' × ' + cm(hh) + ' cm'], ['Inches', inch(w) + ' × ' + inch(hh) + ' in'],
       ['Pixels at 72 DPI (screen)', px(w, 72) + ' × ' + px(hh, 72) + ' px'], ['Pixels at 150 DPI', px(w, 150) + ' × ' + px(hh, 150) + ' px'], ['Pixels at 300 DPI (print)', px(w, 300) + ' × ' + px(hh, 300) + ' px']
      ].forEach(function (r) {
        var d = h('div', { style: 'display:flex;justify-content:space-between;border-bottom:1px solid #232a38;padding:2px 0' });
        d.appendChild(h('span', { style: 'color:#9aa7ba' }, r[0])); d.appendChild(h('strong', null, r[1])); table.appendChild(d);
      });
      var mx = Math.max(w, hh), sc = 250 / mx;
      prev.style.width = Math.round(w * sc) + 'px'; prev.style.height = Math.round(hh * sc) + 'px';
      out.textContent = sel.value + (landC.checked ? ' landscape' : ' portrait') + ': ' + w + ' × ' + hh + ' mm. For print, export at the 300 DPI pixel size.';
    }
    sel.addEventListener('change', run); landC.addEventListener('change', run);
    box.appendChild(field('Paper size', sel)); box.appendChild(landL); box.appendChild(prev); box.appendChild(table);
    run();
  }

    /* ---------- Poster Maker — prompt-led, all occasions (all artwork drawn in code; no images) ---------- */
  function tChristmasPoster(box) {
    var out = res(box);
    /* SEASON DEFAULT (owner, 2026-12-28): New Year is listed FIRST and is the default
       occasion while the season lasts. REVISIT AFTER 2 JAN - change the default occasion
       (state.fam / state.tpl / state.greet and the gIn value below) and reorder FAMS
       for the next season. */
    var FAMS = [
      { id: 'newyear', name: 'New Year', greet: 'Happy New Year', wishPh: 'Wishing you health, happiness and success in the year ahead', tpls: [
        { id: 'ny-fireworks', name: 'Fireworks Night' },
        { id: 'ny-gold', name: 'Golden Sparkle' },
        { id: 'ny-midnight', name: 'Midnight Sky' },
        { id: 'ny-bubbles', name: 'Champagne Bubbles' },
        { id: 'ny-city', name: 'City Lights' },
        { id: 'ny-clock', name: 'Midnight Countdown' },
        { id: 'ny-aurora', name: 'Northern Lights' },
        { id: 'ny-lanterns', name: 'Sky Lanterns' },
        { id: 'ny-rose', name: 'Rose Gold Party' }
      ] },
      { id: 'birthday', name: 'Birthday', greet: 'Happy Birthday', wishPh: 'Wishing you a wonderful day and a great year ahead', tpls: [
        { id: 'bday-balloons', name: 'Balloons & Confetti' },
        { id: 'bday-cake', name: 'Birthday Cake' },
        { id: 'bday-bunting', name: 'Party Bunting' },
        { id: 'bday-gold', name: 'Gold Celebration' },
        { id: 'bday-neon', name: 'Neon Party' }
      ] },
      { id: 'eid', name: 'Eid', greet: 'Eid Mubarak', wishPh: 'Wishing you and your family peace, health and blessings', tpls: [
        { id: 'eid-night', name: 'Crescent & Lanterns' },
        { id: 'eid-geo', name: 'Geometric Gold' },
        { id: 'eid-arch', name: 'Golden Arch' }
      ] },
      { id: 'diwali', name: 'Diwali', greet: 'Happy Diwali', wishPh: 'Wishing you light, health and prosperity', tpls: [
        { id: 'diwali-diyas', name: 'Diya Lights' },
        { id: 'diwali-rangoli', name: 'Rangoli Gold' },
        { id: 'diwali-marigold', name: 'Marigold Lights' }
      ] },
      { id: 'christmas', name: 'Christmas', greet: 'Merry Christmas', wishPh: 'Wishing you joy, health and happiness this Christmas', tpls: [
        { id: 'classic', name: 'Classic Red & Gold' },
        { id: 'snowy', name: 'Snowy Night' },
        { id: 'goldblack', name: 'Gold on Black' },
        { id: 'cream', name: 'Cream & Ornaments' },
        { id: 'santa', name: 'Cute Santa' },
        { id: 'village', name: 'Snow Village' },
        { id: 'minimal', name: 'Minimal White & Gold' },
        { id: 'wreath', name: 'Wreath & Candles' },
        { id: 'xmas-cabin', name: 'Cosy Cabin' }
      ] },
      { id: 'generic', name: 'Celebration', greet: 'Congratulations', wishPh: 'Wishing you every happiness', tpls: [
        { id: 'gen-floral', name: 'Floral Frame' },
        { id: 'gen-party', name: 'Confetti Party' },
        { id: 'gen-garden', name: 'Garden Lights' }
      ] }
    ];
    var state = { fam: 'newyear', tpl: 'ny-fireworks', size: 'post', greet: 'Happy New Year', wish: '', from: '', photoImg: null, bg: null, accent: null, font: '', photoShape: 'round', photoZoom: 1 };
    /* user text-font choices: system font stacks only (no webfonts are loaded on the
       page), each ending in a generic family so canvas always renders them */
    var POSTER_FONTS = {
      serif: 'Georgia, "Times New Roman", serif',
      display: '"Arial Black", "Arial Bold", Arial, sans-serif',
      hand: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive',
      sans: 'Arial, Helvetica, sans-serif'
    };
    /* Photographic AI backgrounds: bg.js (same folder) carries one photo background per
       design and is loaded on demand; until it arrives — or if it fails — the drawn
       scene below renders exactly as before. */
    var BGIDS = ['classic', 'snowy', 'goldblack', 'cream', 'santa', 'village', 'minimal', 'wreath', 'xmas-cabin', 'bday-balloons', 'bday-cake', 'bday-bunting', 'bday-gold', 'bday-neon', 'ny-fireworks', 'ny-gold', 'ny-midnight', 'ny-bubbles', 'ny-city', 'ny-clock', 'ny-aurora', 'ny-lanterns', 'ny-rose', 'eid-night', 'eid-geo', 'eid-arch', 'diwali-diyas', 'diwali-rangoli', 'diwali-marigold', 'gen-floral', 'gen-party', 'gen-garden'];
    var bgImgs = {};
    function startBgLoad() {
      var D = window.POSTER_BG_DATA; if (!D) return;
      BGIDS.forEach(function (id) {
        if (!D[id] || bgImgs[id]) return;
        var im = new Image();
        im.onload = function () { bgImgs[id] = im; if (state.tpl === id || state.bg === id) render(); };
        im.src = D[id];
      });
      if (typeof buildBgRow === 'function') buildBgRow();
    }
    function loadBgData() {
      if (window.POSTER_BG_DATA) { startBgLoad(); return; }
      var s = document.createElement('script');
      s.src = 'bg.js'; s.async = true; s.onload = startBgLoad;
      document.head.appendChild(s);
    }
    function famObj() { for (var i = 0; i < FAMS.length; i++) if (FAMS[i].id === state.fam) return FAMS[i]; return FAMS[0]; }
    function famGreet() { return famObj().greet; }

    var cv = h('canvas', { style: 'max-width:100%;height:auto;border-radius:14px;box-shadow:0 10px 34px rgba(0,0,0,.45);display:block;margin:12px auto 4px' });
    var SIZES = { post: [1080, 1080], story: [1080, 1920], wallpaper: [1080, 1920] };

    /* seeded random so the design is stable while typing */
    function rng(seed) { var a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

    /* ---- richness pass (2026-12-25): shading, glow, grain, vignette, gold foil ---- */
    function hx(c) { var n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    function mixc(c1, c2, t) { var a = hx(c1), b = hx(c2); return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * t) + ',' + Math.round(a[1] + (b[1] - a[1]) * t) + ',' + Math.round(a[2] + (b[2] - a[2]) * t) + ')'; }
    function lighten(c, t) { return mixc(c, '#ffffff', t); }
    function darken(c, t) { return mixc(c, '#000000', t); }
    function lum(c) { var a = hx(c); return (0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]) / 255; }
    function glowC(cx, x, y, r, rgb, alpha) {
      if (r <= 0) return;
      cx.save();
      var g = cx.createRadialGradient(x, y, 1, x, y, r);
      g.addColorStop(0, 'rgba(' + rgb + ',' + alpha + ')');
      g.addColorStop(1, 'rgba(' + rgb + ',0)');
      cx.fillStyle = g; cx.fillRect(x - r, y - r, r * 2, r * 2);
      cx.restore();
    }
    var grainTile = null;
    function grain(cx, W, H, alpha) {
      if (!grainTile) {
        /* small tile, upscaled smooth: soft paper mottling that PNG still compresses well */
        grainTile = document.createElement('canvas'); grainTile.width = grainTile.height = 52;
        var gc = grainTile.getContext('2d'), id = gc.createImageData(52, 52), dd = id.data, gr = rng(99);
        for (var i = 0; i < dd.length; i += 4) { var v = 122 + Math.floor(gr() * 76); dd[i] = dd[i + 1] = dd[i + 2] = v; dd[i + 3] = 255; }
        gc.putImageData(id, 0, 0);
      }
      cx.save(); cx.globalAlpha = alpha; cx.globalCompositeOperation = 'overlay';
      var ts = Math.max(240, Math.round(W / 3));
      for (var gy = 0; gy < H; gy += ts) for (var gx = 0; gx < W; gx += ts) cx.drawImage(grainTile, gx, gy, ts, ts);
      cx.restore();
    }
    function vignette(cx, W, H, dark, warm) {
      cx.save();
      var r = Math.sqrt(W * W + H * H) * 0.62;
      var g = cx.createRadialGradient(W / 2, H * 0.46, r * 0.40, W / 2, H * 0.46, r);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, warm ? 'rgba(84,52,8,' + dark + ')' : 'rgba(2,4,12,' + dark + ')');
      cx.fillStyle = g; cx.fillRect(0, 0, W, H);
      cx.restore();
    }
    function corners(cx, x, y, w, h, len, color, lw) {
      cx.save(); cx.strokeStyle = color; cx.fillStyle = color; cx.lineWidth = lw; cx.lineCap = 'round';
      var cs = [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]];
      for (var i = 0; i < 4; i++) {
        var px = cs[i][0], py = cs[i][1], sx = cs[i][2], sy = cs[i][3];
        cx.beginPath(); cx.moveTo(px + sx * len, py); cx.lineTo(px, py); cx.lineTo(px, py + sy * len); cx.stroke();
        cx.beginPath(); cx.arc(px + sx * len * 0.5, py + sy * len * 0.5, lw * 1.2, 0, 7); cx.fill();
      }
      cx.restore();
    }
    function finish(cx, W, H, tpl, wall) {
      var LIGHT = { cream: 1, 'bday-cake': 1, 'ny-bubbles': 1, minimal: 1, 'gen-floral': 1, 'ny-rose': 1 };
      var v = LIGHT[tpl] ? 0.10 : 0.20;
      if (tpl === 'minimal') v = 0.05;
      if (tpl === 'eid-geo' || tpl === 'goldblack' || tpl === 'ny-gold' || tpl === 'bday-gold') v = 0.13;
      vignette(cx, W, H, wall ? v * 0.65 : v, !!LIGHT[tpl]);
      grain(cx, W, H, tpl === 'minimal' ? 0.03 : (LIGHT[tpl] ? 0.035 : 0.045));
    }
    function star(cx, x, y, r, color) {
      cx.save(); cx.fillStyle = color; cx.beginPath();
      for (var i = 0; i < 10; i++) { var ang = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r * 0.45 : r; var px = x + Math.cos(ang) * rad, py = y + Math.sin(ang) * rad; i ? cx.lineTo(px, py) : cx.moveTo(px, py); }
      cx.closePath(); cx.fill(); cx.restore();
    }
    function sparkle(cx, x, y, r, color, alpha) {
      cx.save(); cx.globalAlpha = alpha; cx.fillStyle = color; cx.beginPath();
      cx.moveTo(x, y - r); cx.quadraticCurveTo(x, y, x + r, y); cx.quadraticCurveTo(x, y, x, y + r); cx.quadraticCurveTo(x, y, x - r, y); cx.quadraticCurveTo(x, y, x, y - r); cx.fill(); cx.restore();
    }
    function flake(cx, x, y, r, color, alpha) {
      cx.save(); cx.globalAlpha = alpha; cx.strokeStyle = color; cx.lineWidth = Math.max(1.2, r / 6); cx.lineCap = 'round';
      for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        var bx = x + Math.cos(a) * r * 0.62, by = y + Math.sin(a) * r * 0.62;
        cx.moveTo(bx, by); cx.lineTo(bx + Math.cos(a + 0.7) * r * 0.34, by + Math.sin(a + 0.7) * r * 0.34);
        cx.moveTo(bx, by); cx.lineTo(bx + Math.cos(a - 0.7) * r * 0.34, by + Math.sin(a - 0.7) * r * 0.34); cx.stroke(); }
      cx.restore();
    }
    function tree(cx, x, yBase, s, body, dark, gold) {
      /* s = height of tree */
      cx.save();
      cx.fillStyle = 'rgba(0,0,0,.15)'; cx.beginPath(); cx.ellipse(x, yBase + s * 0.02, s * 0.36, s * 0.05, 0, 0, 7); cx.fill();
      cx.fillStyle = '#6b4226'; cx.fillRect(x - s * 0.045, yBase - s * 0.07, s * 0.09, s * 0.08);
      var tiers = [[0.50, 0.16], [0.40, 0.42], [0.29, 0.68]];
      for (var i = 0; i < 3; i++) {
        var w = s * tiers[i][0], topY = yBase - s * tiers[i][1] - s * 0.30, botY = yBase - s * tiers[i][1] + s * 0.06;
        var tg = cx.createLinearGradient(0, topY, 0, botY);
        tg.addColorStop(0, lighten(body, 0.18)); tg.addColorStop(0.55, body); tg.addColorStop(1, dark);
        cx.fillStyle = tg;
        cx.beginPath(); cx.moveTo(x - w, botY); cx.lineTo(x, topY); cx.lineTo(x + w, botY);
        cx.quadraticCurveTo(x, botY + s * 0.05, x - w, botY); cx.fill();
      }
      var gcol = hx(gold);
      glowC(cx, x, yBase - s * 1.0, s * 0.17, gcol[0] + ',' + gcol[1] + ',' + gcol[2], 0.38);
      star(cx, x, yBase - s * 1.0, s * 0.075, gold);
      var R = rng(7), cols = ['#e63946', gold, '#f4f1de', '#e63946', gold];
      for (var b = 0; b < 14; b++) {
        var ty = yBase - s * (0.12 + R() * 0.72), tw = s * 0.46 * (1 - (yBase - ty) / s) + s * 0.05;
        var bxc = x + (R() * 2 - 1) * tw * 0.8, bcol = cols[b % cols.length];
        var bgx = cx.createRadialGradient(bxc - s * 0.008, ty - s * 0.008, 0.5, bxc, ty, s * 0.021);
        bgx.addColorStop(0, lighten(bcol, 0.45)); bgx.addColorStop(0.4, bcol); bgx.addColorStop(1, darken(bcol, 0.25));
        cx.fillStyle = bgx;
        cx.beginPath(); cx.arc(bxc, ty, s * 0.021, 0, 7); cx.fill();
      }
      cx.restore();
    }
    function bauble(cx, x, y, r, color) {
      cx.save();
      cx.fillStyle = '#c9a227'; cx.fillRect(x - r * 0.28, y - r * 1.28, r * 0.56, r * 0.3);
      var g = cx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r * 1.05);
      g.addColorStop(0, lighten(color, 0.55)); g.addColorStop(0.30, color); g.addColorStop(0.78, darken(color, 0.18)); g.addColorStop(1, darken(color, 0.42));
      cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill();
      cx.fillStyle = 'rgba(255,255,255,.75)'; cx.beginPath(); cx.arc(x - r * 0.36, y - r * 0.38, r * 0.17, 0, 7); cx.fill();
      cx.fillStyle = 'rgba(255,255,255,.20)'; cx.beginPath(); cx.ellipse(x + r * 0.30, y + r * 0.55, r * 0.28, r * 0.13, 0.6, 0, 7); cx.fill();
      cx.restore();
    }
    function wreath(cx, x, y, r, leaf, berry, gold) {
      cx.save();
      var R = rng(11), i, a;
      for (i = 0; i < 44; i++) {
        a = i / 44 * Math.PI * 2; var rr = r + (R() - 0.5) * r * 0.16;
        cx.fillStyle = i % 3 ? leaf : '#14532d';
        cx.beginPath(); cx.ellipse(x + Math.cos(a) * rr, y + Math.sin(a) * rr, r * 0.16, r * 0.09, a, 0, 7); cx.fill();
      }
      for (i = 0; i < 9; i++) { a = R() * Math.PI * 2; var wx = x + Math.cos(a) * r, wy = y + Math.sin(a) * r;
        var wg = cx.createRadialGradient(wx - r * 0.02, wy - r * 0.02, 0.5, wx, wy, r * 0.055);
        wg.addColorStop(0, lighten(berry, 0.4)); wg.addColorStop(1, darken(berry, 0.25));
        cx.fillStyle = wg; cx.beginPath(); cx.arc(wx, wy, r * 0.055, 0, 7); cx.fill(); }
      /* bow at bottom */
      cx.fillStyle = berry;
      cx.beginPath(); cx.moveTo(x, y + r * 1.02); cx.lineTo(x - r * 0.30, y + r * 0.82); cx.lineTo(x - r * 0.26, y + r * 1.22); cx.closePath(); cx.fill();
      cx.beginPath(); cx.moveTo(x, y + r * 1.02); cx.lineTo(x + r * 0.30, y + r * 0.82); cx.lineTo(x + r * 0.26, y + r * 1.22); cx.closePath(); cx.fill();
      cx.fillStyle = gold; cx.beginPath(); cx.arc(x, y + r * 1.02, r * 0.09, 0, 7); cx.fill();
      cx.restore();
    }
    function candle(cx, x, yBase, s, glow) {
      cx.save();
      if (glow) { var g = cx.createRadialGradient(x, yBase - s * 1.06, 2, x, yBase - s * 1.06, s * 0.85); g.addColorStop(0, 'rgba(255,190,80,.5)'); g.addColorStop(1, 'rgba(255,190,80,0)'); cx.fillStyle = g; cx.fillRect(x - s, yBase - s * 2, s * 2, s * 2.1); }
      var cb2 = cx.createLinearGradient(x - s * 0.16, 0, x + s * 0.16, 0);
      cb2.addColorStop(0, '#fffaf0'); cb2.addColorStop(0.6, '#f7f0dc'); cb2.addColorStop(1, '#e0d0ac');
      cx.fillStyle = cb2; cx.fillRect(x - s * 0.16, yBase - s * 0.82, s * 0.32, s * 0.82);
      cx.fillStyle = '#e8dcc0'; cx.fillRect(x - s * 0.16, yBase - s * 0.82, s * 0.32, s * 0.09);
      cx.fillStyle = '#ffdf8a'; cx.beginPath(); cx.ellipse(x, yBase - s * 1.02, s * 0.085, s * 0.20, 0, 0, 7); cx.fill();
      cx.fillStyle = '#ff9d2e'; cx.beginPath(); cx.ellipse(x, yBase - s * 0.97, s * 0.045, s * 0.11, 0, 0, 7); cx.fill();
      cx.restore();
    }
    function balloon(cx, x, y, r, color) {
      cx.save();
      var g = cx.createRadialGradient(x - r * 0.34, y - r * 0.42, r * 0.08, x, y, r * 1.08);
      g.addColorStop(0, lighten(color, 0.5)); g.addColorStop(0.32, color); g.addColorStop(0.75, darken(color, 0.16)); g.addColorStop(1, darken(color, 0.38));
      cx.fillStyle = g; cx.beginPath(); cx.ellipse(x, y, r * 0.82, r, 0, 0, 7); cx.fill();
      cx.strokeStyle = 'rgba(0,0,0,.13)'; cx.lineWidth = 1.6; cx.stroke();
      cx.fillStyle = darken(color, 0.15); cx.beginPath(); cx.moveTo(x - r * 0.10, y + r * 0.96); cx.lineTo(x + r * 0.10, y + r * 0.96); cx.lineTo(x, y + r * 1.12); cx.closePath(); cx.fill();
      cx.strokeStyle = 'rgba(255,255,255,.45)'; cx.lineWidth = 2;
      cx.beginPath(); cx.moveTo(x, y + r * 1.12); cx.quadraticCurveTo(x + r * 0.22, y + r * 1.45, x, y + r * 1.8); cx.stroke();
      cx.fillStyle = 'rgba(255,255,255,.75)'; cx.beginPath(); cx.ellipse(x - r * 0.32, y - r * 0.42, r * 0.15, r * 0.25, -0.5, 0, 7); cx.fill();
      cx.restore();
    }
    function confetti(cx, R, W, y0, y1, n, cols) {
      /* two depth layers: small dim pieces far away, larger shaded pieces near */
      for (var layer = 0; layer < 2; layer++) {
        var cnt = layer ? Math.ceil(n * 0.55) : n;
        for (var i = 0; i < cnt; i++) {
          var x = R() * W, y = y0 + R() * (y1 - y0), s = layer ? 9 + R() * 11 : 5 + R() * 7, a = R() * Math.PI;
          cx.save(); cx.translate(x, y); cx.rotate(a);
          cx.globalAlpha = layer ? 0.75 + R() * 0.25 : 0.35 + R() * 0.3;
          cx.fillStyle = layer ? cols[i % cols.length] : darken(cols[i % cols.length], 0.1);
          if (layer) { cx.shadowColor = 'rgba(0,0,0,.25)'; cx.shadowBlur = 3; cx.shadowOffsetY = 1.5; }
          if (i % 3 === 0) { cx.beginPath(); cx.arc(0, 0, s * 0.36, 0, 7); cx.fill(); }
          else cx.fillRect(-s / 2, -s * 0.18, s, s * 0.36);
          cx.restore();
        }
      }
      cx.globalAlpha = 1;
    }
    function bunting(cx, W, yTop, drop, cols) {
      var rows = [0, 1];
      for (var rI = 0; rI < rows.length; rI++) {
        var yy = yTop + rI * drop * 1.15, sag = drop * (rI ? 0.8 : 1);
        cx.save(); cx.strokeStyle = 'rgba(255,255,255,.65)'; cx.lineWidth = 3;
        cx.beginPath(); cx.moveTo(W * 0.03, yy); cx.quadraticCurveTo(W * 0.5, yy + sag * 2, W * 0.97, yy); cx.stroke();
        var n = 9, i, t, px, py;
        for (i = 0; i < n; i++) {
          t = (i + 0.5) / n;
          px = (1 - t) * (1 - t) * W * 0.03 + 2 * (1 - t) * t * W * 0.5 + t * t * W * 0.97;
          py = (1 - t) * (1 - t) * yy + 2 * (1 - t) * t * (yy + sag * 2) + t * t * yy;
          var fcol = cols[(i + rI * 3) % cols.length];
          var fg = cx.createLinearGradient(px, py, px, py + drop * 0.92);
          fg.addColorStop(0, lighten(fcol, 0.22)); fg.addColorStop(1, darken(fcol, 0.20));
          cx.fillStyle = fg;
          cx.beginPath(); cx.moveTo(px - W * 0.026, py); cx.lineTo(px + W * 0.026, py); cx.lineTo(px, py + drop * 0.92); cx.closePath(); cx.fill();
          cx.fillStyle = 'rgba(255,255,255,.35)'; cx.fillRect(px - W * 0.026, py, W * 0.052, 2.5);
        }
        cx.restore();
      }
    }
    function firework(cx, x, y, r, color, R) {
      cx.save(); cx.strokeStyle = color; cx.lineCap = 'round';
      var fgc = hx(color);
      glowC(cx, x, y, r * 1.15, fgc[0] + ',' + fgc[1] + ',' + fgc[2], 0.20);
      for (var i = 0; i < 18; i++) {
        var a = i / 18 * Math.PI * 2 + R() * 0.2, len = r * (0.55 + R() * 0.45);
        cx.lineWidth = 3.5; cx.globalAlpha = 0.9; cx.shadowColor = color; cx.shadowBlur = 13;
        cx.beginPath(); cx.moveTo(x + Math.cos(a) * r * 0.14, y + Math.sin(a) * r * 0.14); cx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); cx.stroke();
        cx.shadowBlur = 0;
        cx.fillStyle = color; cx.globalAlpha = 1;
        cx.beginPath(); cx.arc(x + Math.cos(a) * len, y + Math.sin(a) * len, 3.2, 0, 7); cx.fill();
        cx.fillStyle = 'rgba(255,255,255,.8)';
        cx.beginPath(); cx.arc(x + Math.cos(a) * len, y + Math.sin(a) * len, 1.3, 0, 7); cx.fill();
      }
      for (var j = 0; j < 9; j++) {
        var a2 = j / 9 * Math.PI * 2 + 0.3, len2 = r * 0.34;
        cx.strokeStyle = 'rgba(255,255,255,.85)'; cx.globalAlpha = 0.7; cx.lineWidth = 2.2;
        cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + Math.cos(a2) * len2, y + Math.sin(a2) * len2); cx.stroke();
      }
      cx.globalAlpha = 1; sparkle(cx, x, y, r * 0.16, '#ffffff', 0.95);
      cx.restore();
    }
    function lantern(cx, x, yTop, s, gold) {
      /* hangs from yTop; s = height of lantern body. Geometric only — no figures. */
      cx.save();
      var glow = cx.createRadialGradient(x, yTop + s * 0.55, 2, x, yTop + s * 0.55, s * 1.05);
      glow.addColorStop(0, 'rgba(255,196,86,.45)'); glow.addColorStop(1, 'rgba(255,196,86,0)');
      cx.fillStyle = glow; cx.fillRect(x - s * 1.1, yTop - s * 0.5, s * 2.2, s * 2.2);
      cx.strokeStyle = gold; cx.lineWidth = 2.5;
      cx.beginPath(); cx.moveTo(x, yTop - s * 0.42); cx.lineTo(x, yTop); cx.stroke();
      cx.fillStyle = gold; cx.fillRect(x - s * 0.16, yTop - s * 0.02, s * 0.32, s * 0.09);
      var grd = cx.createLinearGradient(x, yTop, x, yTop + s);
      grd.addColorStop(0, '#ffb84d'); grd.addColorStop(0.5, '#ffdf8a'); grd.addColorStop(1, '#f59e0b');
      cx.fillStyle = grd;
      cx.beginPath();
      cx.moveTo(x - s * 0.20, yTop + s * 0.07);
      cx.quadraticCurveTo(x - s * 0.52, yTop + s * 0.30, x - s * 0.44, yTop + s * 0.55);
      cx.quadraticCurveTo(x - s * 0.40, yTop + s * 0.78, x - s * 0.16, yTop + s * 0.90);
      cx.lineTo(x + s * 0.16, yTop + s * 0.90);
      cx.quadraticCurveTo(x + s * 0.40, yTop + s * 0.78, x + s * 0.44, yTop + s * 0.55);
      cx.quadraticCurveTo(x + s * 0.52, yTop + s * 0.30, x + s * 0.20, yTop + s * 0.07);
      cx.closePath(); cx.fill();
      cx.fillStyle = 'rgba(255,255,255,.30)';
      cx.beginPath(); cx.ellipse(x - s * 0.19, yTop + s * 0.48, s * 0.065, s * 0.30, 0.15, 0, 7); cx.fill();
      cx.strokeStyle = 'rgba(146,64,14,.55)'; cx.lineWidth = 2;
      [-0.22, 0, 0.22].forEach(function (off) {
        cx.beginPath(); cx.moveTo(x + off * s, yTop + s * 0.10);
        cx.quadraticCurveTo(x + off * s * 1.5, yTop + s * 0.5, x + off * s, yTop + s * 0.88); cx.stroke();
      });
      cx.fillStyle = gold; cx.fillRect(x - s * 0.16, yTop + s * 0.90, s * 0.32, s * 0.08);
      cx.strokeStyle = gold; cx.lineWidth = 2;
      for (var i = -1; i <= 1; i++) { cx.beginPath(); cx.moveTo(x + i * s * 0.10, yTop + s * 0.98); cx.lineTo(x + i * s * 0.10, yTop + s * 1.16); cx.stroke(); }
      cx.restore();
    }
    function diya(cx, x, yBase, s, body) {
      /* s = width of the lamp */
      cx.save();
      var glow = cx.createRadialGradient(x, yBase - s * 0.30, 2, x, yBase - s * 0.30, s * 0.95);
      glow.addColorStop(0, 'rgba(255,178,64,.5)'); glow.addColorStop(1, 'rgba(255,178,64,0)');
      cx.fillStyle = glow; cx.fillRect(x - s, yBase - s * 1.3, s * 2, s * 1.6);
      cx.fillStyle = '#ffdf8a'; cx.beginPath(); cx.ellipse(x, yBase - s * 0.34, s * 0.075, s * 0.20, 0, 0, 7); cx.fill();
      cx.fillStyle = '#ff9d2e'; cx.beginPath(); cx.ellipse(x, yBase - s * 0.28, s * 0.04, s * 0.11, 0, 0, 7); cx.fill();
      cx.fillStyle = 'rgba(255,246,200,.9)'; cx.beginPath(); cx.ellipse(x, yBase - s * 0.30, s * 0.018, s * 0.05, 0, 0, 7); cx.fill();
      var g = cx.createLinearGradient(0, yBase - s * 0.22, 0, yBase + s * 0.30);
      g.addColorStop(0, body); g.addColorStop(1, '#5f1d0e');
      cx.fillStyle = g;
      cx.beginPath(); cx.moveTo(x - s * 0.5, yBase - s * 0.20);
      cx.quadraticCurveTo(x, yBase + s * 0.42, x + s * 0.5, yBase - s * 0.20);
      cx.quadraticCurveTo(x, yBase - s * 0.02, x - s * 0.5, yBase - s * 0.20); cx.fill();
      cx.fillStyle = '#ffd76a'; cx.beginPath(); cx.ellipse(x, yBase - s * 0.20, s * 0.5, s * 0.055, 0, 0, 7); cx.fill();
      cx.fillStyle = 'rgba(0,0,0,.22)'; cx.beginPath(); cx.ellipse(x, yBase + s * 0.20, s * 0.40, s * 0.06, 0, 0, 7); cx.fill();
      cx.restore();
    }
    function geoStar(cx, x, y, r, color, alpha) {
      cx.save(); cx.globalAlpha = alpha; cx.fillStyle = color; cx.beginPath();
      for (var i = 0; i < 16; i++) { var ang = -Math.PI / 2 + i * Math.PI / 8, rad = i % 2 ? r * 0.52 : r; var px = x + Math.cos(ang) * rad, py = y + Math.sin(ang) * rad; i ? cx.lineTo(px, py) : cx.moveTo(px, py); }
      cx.closePath(); cx.fill(); cx.restore();
    }
    function flower(cx, x, y, r, petal, centre) {
      cx.save();
      for (var i = 0; i < 5; i++) { var a = i / 5 * Math.PI * 2 - Math.PI / 2, ex = x + Math.cos(a) * r * 0.62, ey = y + Math.sin(a) * r * 0.62;
        var pg = cx.createRadialGradient(x, y, r * 0.08, ex, ey, r * 0.9);
        pg.addColorStop(0, lighten(petal, 0.28)); pg.addColorStop(1, darken(petal, 0.14));
        cx.fillStyle = pg; cx.beginPath(); cx.ellipse(ex, ey, r * 0.52, r * 0.30, a, 0, 7); cx.fill(); }
      var cg3 = cx.createRadialGradient(x - r * 0.1, y - r * 0.1, 0.5, x, y, r * 0.30);
      cg3.addColorStop(0, lighten(centre, 0.35)); cg3.addColorStop(1, darken(centre, 0.2));
      cx.fillStyle = cg3; cx.beginPath(); cx.arc(x, y, r * 0.30, 0, 7); cx.fill();
      cx.restore();
    }
    function house(cx, x, yBase, s, wall, roof, win) {
      cx.save();
      var hw = cx.createLinearGradient(0, yBase - s * 0.62, 0, yBase);
      hw.addColorStop(0, lighten(wall, 0.13)); hw.addColorStop(1, darken(wall, 0.16));
      cx.fillStyle = hw; cx.fillRect(x - s * 0.5, yBase - s * 0.62, s, s * 0.62);
      var hr = cx.createLinearGradient(0, yBase - s * 1.05, 0, yBase - s * 0.60);
      hr.addColorStop(0, lighten(roof, 0.16)); hr.addColorStop(1, darken(roof, 0.18));
      cx.fillStyle = hr; cx.beginPath(); cx.moveTo(x - s * 0.66, yBase - s * 0.60); cx.lineTo(x, yBase - s * 1.05); cx.lineTo(x + s * 0.66, yBase - s * 0.60); cx.closePath(); cx.fill();
      cx.fillStyle = '#ffffff'; cx.beginPath(); cx.moveTo(x - s * 0.66, yBase - s * 0.60); cx.lineTo(x, yBase - s * 1.05); cx.lineTo(x + s * 0.66, yBase - s * 0.60); cx.lineTo(x + s * 0.58, yBase - s * 0.60); cx.lineTo(x, yBase - s * 0.96); cx.lineTo(x - s * 0.58, yBase - s * 0.60); cx.closePath(); cx.fill();
      cx.fillStyle = win; cx.fillRect(x - s * 0.32, yBase - s * 0.48, s * 0.20, s * 0.20); cx.fillRect(x + s * 0.12, yBase - s * 0.48, s * 0.20, s * 0.20);
      glowC(cx, x - s * 0.22, yBase - s * 0.38, s * 0.30, '255,205,90', 0.35);
      glowC(cx, x + s * 0.22, yBase - s * 0.38, s * 0.30, '255,205,90', 0.35);
      cx.fillStyle = '#5b3a1e'; cx.fillRect(x - s * 0.09, yBase - s * 0.34, s * 0.18, s * 0.34);
      cx.fillStyle = '#e63946'; cx.beginPath(); cx.arc(x, yBase - s * 0.78, s * 0.045, 0, 7); cx.fill();
      cx.restore();
    }
    function moon(cx, x, y, r, color) {
      cx.save();
      glowC(cx, x, y, r * 2.7, '250,240,200', 0.26);
      cx.fillStyle = color; cx.beginPath();
      cx.arc(x, y, r, 0, 7); cx.arc(x + r * 0.42, y - r * 0.22, r * 0.86, 0, 7);
      cx.fill('evenodd'); cx.restore();
    }
    function fitFont(cx, text, maxW, base, weight, family) {
      var fs = base;
      cx.font = weight + ' ' + fs + 'px ' + family;
      while (cx.measureText(text).width > maxW && fs > 18) { fs -= 4; cx.font = weight + ' ' + fs + 'px ' + family; }
      return fs;
    }
    function wrap2(cx, text, maxW) {
      var words = text.split(/\s+/), lines = [], cur = '';
      for (var i = 0; i < words.length; i++) { var t = cur ? cur + ' ' + words[i] : words[i]; if (cx.measureText(t).width > maxW && cur) { lines.push(cur); cur = words[i]; } else cur = t; }
      if (cur) lines.push(cur);
      return lines.slice(0, 3);
    }
    function drawTexts(cx, W, yG, yW, yF, o) {
      cx.save(); cx.textAlign = 'center'; cx.textBaseline = 'middle';
      if (o.shadow) { cx.shadowColor = 'rgba(0,0,0,.35)'; cx.shadowBlur = 10; cx.shadowOffsetY = 3; }
      var g = state.greet.trim() || famGreet();
      /* user accent colour (v2): re-tints greeting + words — darkened on light designs, bright on dark ones */
      if (state.accent) {
        o = Object.assign({}, o, {
          greetColor: lum(o.greetColor) < 0.45 ? darken(state.accent, 0.15) : state.accent,
          textColor: lum(o.textColor) < 0.5 ? darken(state.accent, 0.38) : mixc(state.accent, '#ffffff', 0.72),
          accentGold: o.gold ? state.accent : null
        });
      }
      /* user font choice (v3): one family for greeting, wishes and from lines */
      if (state.font && POSTER_FONTS[state.font]) { o = Object.assign({}, o, { greetFont: POSTER_FONTS[state.font], textFont: POSTER_FONTS[state.font] }); }
      var fs = fitFont(cx, g, W * (o.gold ? 0.84 : 0.88), o.greetSize, o.greetWeight, o.greetFont);
      if (o.gold) {
        var gg = cx.createLinearGradient(0, yG - fs * 0.58, 0, yG + fs * 0.58);
        if (o.accentGold) { var agc = o.accentGold; gg.addColorStop(0, lighten(agc, 0.62)); gg.addColorStop(0.35, lighten(agc, 0.22)); gg.addColorStop(0.58, agc); gg.addColorStop(0.78, lighten(agc, 0.42)); gg.addColorStop(1, darken(agc, 0.32)); }
        else gg.addColorStop(0, '#fff6cf'), gg.addColorStop(0.35, '#f7d774'), gg.addColorStop(0.58, '#c39a2e'), gg.addColorStop(0.78, '#f7e7bb'), gg.addColorStop(1, '#9c741f');
        cx.fillStyle = gg;
        cx.shadowColor = 'rgba(60,38,0,.45)'; cx.shadowBlur = Math.max(6, fs * 0.10); cx.shadowOffsetY = 3;
        try { cx.letterSpacing = Math.max(1, Math.round(fs * 0.03)) + 'px'; } catch (e) {}
      } else cx.fillStyle = o.greetColor;
      cx.font = o.greetWeight + ' ' + fs + 'px ' + o.greetFont;
      cx.fillText(g, W / 2, yG);
      try { cx.letterSpacing = '0px'; } catch (e) {}
      cx.shadowColor = 'transparent'; cx.shadowBlur = 0; cx.shadowOffsetY = 0;
      var y = yW;
      if (state.wish.trim()) {
        cx.fillStyle = o.textColor;
        var wfs = fitFont(cx, state.wish.trim(), W * 0.84, o.wishSize, '400', o.textFont);
        cx.font = '400 ' + wfs + 'px ' + o.textFont;
        var lines = wrap2(cx, state.wish.trim(), W * 0.84);
        cx.font = '400 ' + Math.min(wfs, o.wishSize) + 'px ' + o.textFont;
        for (var i = 0; i < lines.length; i++) { cx.fillText(lines[i], W / 2, y); y += o.wishSize * 1.35; }
      }
      if (state.from.trim()) {
        cx.fillStyle = o.textColor; cx.globalAlpha = 0.92;
        var ffs = fitFont(cx, '— ' + state.from.trim(), W * 0.8, o.fromSize, '600', o.textFont);
        cx.font = '600 ' + ffs + 'px ' + o.textFont;
        cx.fillText('— ' + state.from.trim(), W / 2, yF);
        cx.globalAlpha = 1;
      }
      cx.restore();
    }

    /* drawn fallback palettes for the v2 designs (used until their photo background loads):
       [top colour, bottom colour, sparkle/accent colour] */
    var NEWDRAW = {
      'ny-city': ['#0b1030', '#27407c', '#ffd166'], 'ny-clock': ['#0a1830', '#1d3a5f', '#f7d774'],
      'ny-aurora': ['#04101f', '#0b3b39', '#7dffb0'], 'ny-lanterns': ['#12082e', '#2a1656', '#ffb35c'],
      'ny-rose': ['#f7e3da', '#eec9bd', '#b06a4f'], 'xmas-cabin': ['#0d2138', '#274b73', '#ffd9a0'],
      'bday-neon': ['#160a2e', '#3b0764', '#ff5da2'], 'eid-arch': ['#0b2e35', '#14532d', '#f7d774'],
      'diwali-marigold': ['#2a0e04', '#5f1d0e', '#ffb703'], 'gen-garden': ['#0a241c', '#14532d', '#ffe9a8']
    };

    function render() {
      var dim = SIZES[state.size], W = dim[0], H = dim[1];
      cv.width = W; cv.height = H;
      /* supersample: draw the whole scene at 2x on an offscreen canvas, then
         downscale onto the visible canvas — smoother edges and gradients,
         while the exported PNG keeps the exact spec size. */
      var SS = 2;
      if (!render._oc) render._oc = document.createElement('canvas');
      var oc = render._oc; oc.width = W * SS; oc.height = H * SS;
      var cx = oc.getContext('2d');
      cx.setTransform(SS, 0, 0, SS, 0, 0);
      var wall = state.size === 'wallpaper';
      var tall = H > W;
      /* text anchor points */
      var yG, yW, yF, artY, artS;
      if (!tall) { artY = H * 0.40; artS = H * 0.46; yG = H * 0.755; yW = H * 0.845; yF = H * 0.925; }
      else if (wall) { artY = H * 0.47; artS = H * 0.30; yG = H * 0.735; yW = H * 0.805; yF = H * 0.875; }
      else { artY = H * 0.38; artS = H * 0.30; yG = H * 0.665; yW = H * 0.735; yF = H * 0.805; }
      /* with a photo, the artwork makes room for a photo frame above the greeting
         (on Wallpaper the frame sits below the quiet top band, with the artwork) */
      if (state.photoImg) {
        if (!tall) { artY = H * 0.335; artS = H * 0.35; yG = H * 0.80; yW = H * 0.87; yF = H * 0.935; }
        else if (wall) { artY = H * 0.45; artS = H * 0.28; yG = H * 0.80; yW = H * 0.855; yF = H * 0.905; }
        else { artY = H * 0.335; artS = H * 0.28; yG = H * 0.715; yW = H * 0.78; yF = H * 0.84; }
      }
      var R = rng(42), i, x, y;
      var tpl = state.tpl;
      var SERIF = 'Georgia, "Times New Roman", serif', SANS = 'Arial, Helvetica, sans-serif';
      /* text styling when a photographic background carries the design */
      function textOpts(id) {
        var B = { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#ffffff', textColor: '#eef2ff', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true };
        var M = {
          'classic': { greetColor: '#f7d774', gold: true, textColor: '#fdf6e0' },
          'goldblack': { greetColor: '#e9c883', gold: true, textColor: '#d9c48f', shadow: false },
          'cream': { greetColor: '#b01218', textColor: '#6b4f2a', shadow: false },
          'santa': { greetWeight: '800', greetFont: SANS, textColor: '#ffe9c9' },
          'village': { textColor: '#d7e6fa' },
          'minimal': { greetSize: W * 0.082, greetWeight: '600', greetColor: '#2b2b2b', textColor: '#7a7261', shadow: false },
          'wreath': { greetColor: '#f7e7bb', gold: true, textColor: '#f3ead2' },
          'bday-balloons': { greetSize: W * 0.115, greetWeight: '800', greetFont: SANS, textColor: '#f3e8ff' },
          'bday-cake': { greetSize: W * 0.11, greetWeight: '800', greetFont: SANS, greetColor: '#d6336c', textColor: '#7a4a21', shadow: false },
          'bday-bunting': { greetSize: W * 0.115, greetWeight: '800', greetFont: SANS, textColor: '#d9f5ef' },
          'bday-gold': { greetColor: '#e9c883', gold: true, textColor: '#d9c48f', shadow: false },
          'ny-fireworks': { textColor: '#c7d6f5' },
          'ny-gold': { greetColor: '#e9c883', gold: true, textColor: '#d9c48f', shadow: false },
          'ny-midnight': { greetColor: '#dbeafe', textColor: '#b9cdf3' },
          'ny-bubbles': { greetColor: '#8a6d1f', textColor: '#6b5a2a', shadow: false },
          'eid-night': { greetColor: '#f7e7bb', gold: true, textColor: '#e6f2ec' },
          'eid-geo': { greetColor: '#ffe9a8', gold: true, textColor: '#eaf5ee' },
          'diwali-diyas': { greetColor: '#ffd76a', gold: true, textColor: '#ffe9c9' },
          'diwali-rangoli': { greetColor: '#ffd76a', gold: true, textColor: '#f3e2ff' },
          'gen-floral': { greetColor: '#7b2d5b', textColor: '#6d5c4d', shadow: false },
          'gen-party': { greetSize: W * 0.11, greetWeight: '800', greetFont: SANS, textColor: '#f3e8ff' },
          'xmas-cabin': { greetColor: '#f7e7bb', gold: true, textColor: '#f3ead2' },
          'bday-neon': { greetSize: W * 0.115, greetWeight: '800', greetFont: SANS, greetColor: '#ffffff', textColor: '#ffd7f2' },
          'ny-city': { textColor: '#c7d6f5' },
          'ny-clock': { greetColor: '#f7d774', gold: true, textColor: '#fdf6e0' },
          'ny-aurora': { greetColor: '#dcffe9', textColor: '#c9f5dd' },
          'ny-lanterns': { greetColor: '#ffcf87', textColor: '#ffe9c9' },
          'ny-rose': { greetColor: '#9c3d54', textColor: '#7c4a3a', shadow: false },
          'eid-arch': { greetColor: '#f7e7bb', gold: true, textColor: '#eaf5ee' },
          'diwali-marigold': { greetColor: '#ffd76a', gold: true, textColor: '#ffe9c9' },
          'gen-garden': { greetColor: '#ffe9a8', gold: true, textColor: '#e6f2ec' }
        };
        var o = M[id] || {}, k;
        for (k in o) B[k] = o[k];
        return B;
      }
      /* background is chosen separately from the design (v2): state.bg wins when set and loaded */
      var effBg = (state.bg && bgImgs[state.bg]) ? state.bg : tpl;
      var bgIm = bgImgs[effBg] || null;
      if (bgIm) {
        /* photographic background: cover-fit, then a soft scrim so the words stay readable */
        var biw = bgIm.naturalWidth || bgIm.width, bih = bgIm.naturalHeight || bgIm.height;
        var bsc = Math.max(W / biw, H / bih), bdw = biw * bsc, bdh = bih * bsc;
        cx.drawImage(bgIm, (W - bdw) / 2, (H - bdh) / 2, bdw, bdh);
        /* scrim follows the DESIGN's text (light text gets a dark band, dark text a light one),
           so words stay readable on any swapped-in background */
        var to2 = textOpts(tpl);
        var sg = cx.createLinearGradient(0, H * 0.50, 0, H);
        if (!to2.shadow) { sg.addColorStop(0, 'rgba(255,252,244,0)'); sg.addColorStop(0.55, 'rgba(255,252,244,.34)'); sg.addColorStop(1, 'rgba(255,252,244,.68)'); }
        else { sg.addColorStop(0, 'rgba(0,0,0,0)'); sg.addColorStop(0.55, 'rgba(0,0,0,.32)'); sg.addColorStop(1, 'rgba(0,0,0,.60)'); }
        cx.fillStyle = sg; cx.fillRect(0, H * 0.50, W, H * 0.50);
        if (state.accent) { var argb = hx(state.accent); var atg = cx.createLinearGradient(0, H * 0.42, 0, H); atg.addColorStop(0, 'rgba(' + argb[0] + ',' + argb[1] + ',' + argb[2] + ',0)'); atg.addColorStop(1, 'rgba(' + argb[0] + ',' + argb[1] + ',' + argb[2] + ',.16)'); cx.fillStyle = atg; cx.fillRect(0, H * 0.42, W, H * 0.58); }
        drawTexts(cx, W, yG, yW, yF, to2);
      }
      else if (tpl === 'classic') {
        var g = cx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#8f1220'); g.addColorStop(0.5, '#b01a28'); g.addColorStop(1, '#7a0d18');
        cx.fillStyle = g; cx.fillRect(0, 0, W, H);
        glowC(cx, W / 2, artY, W * 0.54, '255,176,102', 0.20);
        cx.strokeStyle = '#e9c883'; cx.lineWidth = 5; cx.strokeRect(W * 0.035, H * 0.028, W * 0.93, H * 0.944);
        cx.lineWidth = 1.6; cx.strokeRect(W * 0.055, H * 0.045, W * 0.89, H * 0.91);
        corners(cx, W * 0.035 + 9, H * 0.028 + 9, W * 0.93 - 18, H * 0.944 - 18, W * 0.05, '#e9c883', 3);
        for (i = 0; i < 26; i++) { x = R() * W; y = (wall ? H * 0.27 : 0) + R() * H * (wall ? 0.68 : 0.95); sparkle(cx, x, y, 5 + R() * 9, '#f7d774', 0.25 + R() * 0.4); }
        tree(cx, W / 2, artY + artS * 0.52, artS, '#1e7a46', '#14532d', '#f7d774');
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#f7d774', gold: true, textColor: '#fdf6e0', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'snowy') {
        var g2 = cx.createLinearGradient(0, 0, 0, H); g2.addColorStop(0, '#0a1c38'); g2.addColorStop(0.7, '#14335f'); g2.addColorStop(1, '#1b4070');
        cx.fillStyle = g2; cx.fillRect(0, 0, W, H);
        moon(cx, W * 0.80, wall ? H * 0.33 : H * 0.15, W * 0.055, '#f4f6fb');
        for (i = 0; i < 90; i++) { x = R() * W; y = R() * H; if (wall && y < H * 0.27) continue; flake(cx, x, y, 3 + R() * 8, '#ffffff', 0.25 + R() * 0.55); }
        cx.fillStyle = '#eef4fb'; cx.beginPath(); cx.ellipse(W / 2, H * 1.02, W * 0.75, H * 0.16, 0, Math.PI, 0); cx.fill();
        tree(cx, W * 0.30, artY + artS * 0.55, artS * 0.92, '#0d2f2a', '#082118', '#dfe9f5');
        tree(cx, W * 0.72, artY + artS * 0.58, artS * 0.66, '#0d2f2a', '#082118', '#dfe9f5');
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.10, greetWeight: '700', greetFont: SERIF, greetColor: '#ffffff', textColor: '#d7e6fa', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'goldblack') {
        cx.fillStyle = '#0a0a0c'; cx.fillRect(0, 0, W, H);
        cx.strokeStyle = 'rgba(201,162,39,.85)'; cx.lineWidth = 2.5; cx.strokeRect(W * 0.045, H * (tall ? 0.025 : 0.04), W * 0.91, H * (tall ? 0.95 : 0.92));
        corners(cx, W * 0.045 + 9, H * (tall ? 0.025 : 0.04) + 9, W * 0.91 - 18, H * (tall ? 0.95 : 0.92) - 18, W * 0.045, '#c9a227', 2.5);
        for (i = 0; i < 22; i++) { x = R() * W; y = (wall ? H * 0.28 : H * 0.05) + R() * H * 0.6; sparkle(cx, x, y, 4 + R() * 8, '#e9c883', 0.3 + R() * 0.45); }
        /* gold line tree */
        cx.save(); cx.strokeStyle = '#e9c883'; cx.lineWidth = 4; cx.lineJoin = 'round';
        cx.shadowColor = 'rgba(233,200,131,.75)'; cx.shadowBlur = 12;
        var tx = W / 2, tb = artY + artS * 0.52, ts = artS;
        for (i = 0; i < 3; i++) { var w = ts * (0.50 - i * 0.105), topY = tb - ts * (0.16 + i * 0.26) - ts * 0.30, botY = tb - ts * (0.16 + i * 0.26) + ts * 0.06; cx.beginPath(); cx.moveTo(tx - w, botY); cx.lineTo(tx, topY); cx.lineTo(tx + w, botY); cx.stroke(); }
        cx.beginPath(); cx.moveTo(tx, tb); cx.lineTo(tx, tb + ts * 0.07); cx.stroke();
        star(cx, tx, tb - ts * 1.02, ts * 0.07, '#e9c883');
        cx.restore();
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.10, greetWeight: '700', greetFont: SERIF, greetColor: '#e9c883', gold: true, textColor: '#d9c48f', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: false });
      }
      else if (tpl === 'cream') {
        cx.fillStyle = '#faf3e2'; cx.fillRect(0, 0, W, H);
        cx.strokeStyle = '#b01218'; cx.lineWidth = 4; cx.strokeRect(W * 0.035, H * (tall ? 0.02 : 0.035), W * 0.93, H * (tall ? 0.96 : 0.93));
        corners(cx, W * 0.035 + 9, H * (tall ? 0.02 : 0.035) + 9, W * 0.93 - 18, H * (tall ? 0.96 : 0.93) - 18, W * 0.05, '#c9a227', 3);
        var cols = ['#b01218', '#1e7a46', '#c9a227', '#b01218', '#1e7a46', '#c9a227', '#b01218'];
        var topY0 = wall ? H * 0.26 : H * 0.055;
        for (i = 0; i < 7; i++) {
          x = W * (0.10 + i * 0.133); var drop = (i % 3) * H * 0.045 + H * 0.02;
          cx.strokeStyle = 'rgba(107,79,42,.55)'; cx.lineWidth = 2.5;
          cx.beginPath(); cx.moveTo(x, topY0); cx.lineTo(x, topY0 + drop + H * 0.055); cx.stroke();
          bauble(cx, x, topY0 + drop + H * 0.055 + W * 0.052, W * 0.050, cols[i]);
        }
        for (i = 0; i < 16; i++) { x = R() * W; y = H * 0.30 + R() * H * 0.36; sparkle(cx, x, y, 5 + R() * 8, '#c9a227', 0.35 + R() * 0.3); }
        tree(cx, W * 0.5, artY + artS * 0.60, artS * 0.52, '#1e7a46', '#14532d', '#c9a227');
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.10, greetWeight: '700', greetFont: SERIF, greetColor: '#b01218', textColor: '#6b4f2a', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: false });
      }
      else if (tpl === 'santa') {
        var g5 = cx.createLinearGradient(0, 0, 0, H); g5.addColorStop(0, '#c1272d'); g5.addColorStop(1, '#9c1620');
        cx.fillStyle = g5; cx.fillRect(0, 0, W, H);
        for (i = 0; i < 60; i++) { x = R() * W; y = R() * H; if (wall && y < H * 0.27) continue; cx.fillStyle = 'rgba(255,255,255,.5)'; cx.beginPath(); cx.arc(x, y, 2 + R() * 3.4, 0, 7); cx.fill(); }
        var fx = W / 2, fy = artY - artS * 0.06, fr = artS * 0.34;
        /* beard */
        var bdG = cx.createLinearGradient(0, fy, 0, fy + fr * 1.7);
        bdG.addColorStop(0, '#ffffff'); bdG.addColorStop(1, '#dde5ee');
        cx.fillStyle = bdG;
        cx.beginPath(); cx.arc(fx, fy + fr * 0.52, fr * 1.02, 0, Math.PI); cx.fill();
        for (i = 0; i < 5; i++) { cx.beginPath(); cx.arc(fx - fr * 0.8 + i * fr * 0.4, fy + fr * 0.95, fr * 0.30, 0, 7); cx.fill(); }
        cx.beginPath(); cx.arc(fx, fy + fr * 1.28, fr * 0.34, 0, 7); cx.fill();
        /* face */
        var fcG = cx.createRadialGradient(fx - fr * 0.3, fy - fr * 0.35, fr * 0.15, fx, fy, fr * 1.05);
        fcG.addColorStop(0, '#ffe9d0'); fcG.addColorStop(0.55, '#ffd9b8'); fcG.addColorStop(1, '#f2c094');
        cx.fillStyle = fcG; cx.beginPath(); cx.arc(fx, fy, fr, 0, 7); cx.fill();
        /* hat */
        var htG = cx.createLinearGradient(0, fy - fr * 1.5, 0, fy - fr * 0.35);
        htG.addColorStop(0, '#f0524f'); htG.addColorStop(0.6, '#d9232e'); htG.addColorStop(1, '#a3121d');
        cx.fillStyle = htG;
        cx.beginPath(); cx.moveTo(fx - fr * 1.05, fy - fr * 0.42);
        cx.quadraticCurveTo(fx - fr * 0.9, fy - fr * 1.5, fx + fr * 0.25, fy - fr * 1.42);
        cx.quadraticCurveTo(fx + fr * 1.05, fy - fr * 1.30, fx + fr * 1.02, fy - fr * 0.55);
        cx.quadraticCurveTo(fx, fy - fr * 0.95, fx - fr * 1.05, fy - fr * 0.42); cx.fill();
        cx.fillStyle = '#ffffff'; cx.beginPath(); cx.arc(fx + fr * 1.06, fy - fr * 0.52, fr * 0.21, 0, 7); cx.fill();
        cx.fillStyle = '#ffffff'; roundRect(cx, fx - fr * 1.12, fy - fr * 0.58, fr * 2.24, fr * 0.34, fr * 0.17); cx.fill();
        /* eyes, nose, cheeks, moustache */
        cx.fillStyle = '#26221f';
        cx.beginPath(); cx.arc(fx - fr * 0.36, fy - fr * 0.05, fr * 0.075, 0, 7); cx.fill();
        cx.beginPath(); cx.arc(fx + fr * 0.36, fy - fr * 0.05, fr * 0.075, 0, 7); cx.fill();
        cx.fillStyle = '#f1948a'; cx.globalAlpha = 0.55;
        cx.beginPath(); cx.arc(fx - fr * 0.62, fy + fr * 0.28, fr * 0.15, 0, 7); cx.fill();
        cx.beginPath(); cx.arc(fx + fr * 0.62, fy + fr * 0.28, fr * 0.15, 0, 7); cx.fill();
        cx.globalAlpha = 1;
        cx.fillStyle = '#e2574c'; cx.beginPath(); cx.ellipse(fx, fy + fr * 0.22, fr * 0.14, fr * 0.11, 0, 0, 7); cx.fill();
        cx.fillStyle = '#ffffff';
        cx.beginPath(); cx.ellipse(fx - fr * 0.24, fy + fr * 0.44, fr * 0.30, fr * 0.13, -0.35, 0, 7); cx.fill();
        cx.beginPath(); cx.ellipse(fx + fr * 0.24, fy + fr * 0.44, fr * 0.30, fr * 0.13, 0.35, 0, 7); cx.fill();
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '800', greetFont: SANS, greetColor: '#ffffff', textColor: '#ffe9c9', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'village') {
        var g6 = cx.createLinearGradient(0, 0, 0, H); g6.addColorStop(0, '#141c3f'); g6.addColorStop(0.6, '#2c3a6e'); g6.addColorStop(1, '#46589c');
        cx.fillStyle = g6; cx.fillRect(0, 0, W, H);
        moon(cx, W * 0.78, wall ? H * 0.34 : H * 0.16, W * 0.06, '#f7f3df');
        for (i = 0; i < 70; i++) { x = R() * W; y = R() * H * 0.55; if (wall && y < H * 0.27) continue; sparkle(cx, x, y, 3 + R() * 6, '#ffffff', 0.3 + R() * 0.5); }
        /* hills */
        cx.fillStyle = '#dfe9f7'; cx.beginPath(); cx.ellipse(W * 0.16, artY + artS * 0.78, W * 0.62, artS * 0.52, 0, Math.PI, 0); cx.fill();
        cx.fillStyle = '#f4f8fd'; cx.beginPath(); cx.ellipse(W * 0.88, artY + artS * 0.86, W * 0.66, artS * 0.58, 0, Math.PI, 0); cx.fill();
        var vgG = cx.createLinearGradient(0, artY + artS * 0.72, 0, H);
        vgG.addColorStop(0, '#ffffff'); vgG.addColorStop(1, '#d7e5f6');
        cx.fillStyle = vgG; cx.fillRect(0, artY + artS * 0.72, W, H - (artY + artS * 0.72));
        var hb = artY + artS * 0.74;
        house(cx, W * 0.26, hb, W * 0.20, '#8a5a34', '#5d3a1a', '#ffd76a');
        house(cx, W * 0.55, hb + artS * 0.05, W * 0.26, '#a5713d', '#6e4520', '#ffd76a');
        house(cx, W * 0.83, hb, W * 0.18, '#7c4f2c', '#54341a', '#ffd76a');
        tree(cx, W * 0.115, hb + artS * 0.02, artS * 0.34, '#14532d', '#0d3a20', '#f7d774');
        tree(cx, W * 0.955, hb + artS * 0.03, artS * 0.28, '#14532d', '#0d3a20', '#f7d774');
        for (i = 0; i < 40; i++) { x = R() * W; y = R() * H; if (wall && y < H * 0.27) continue; flake(cx, x, y, 3 + R() * 6, '#ffffff', 0.3 + R() * 0.5); }
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.10, greetWeight: '700', greetFont: SERIF, greetColor: '#16324f', textColor: '#33506e', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: false });
      }
      else if (tpl === 'minimal') {
        cx.fillStyle = '#fdfcf8'; cx.fillRect(0, 0, W, H);
        cx.strokeStyle = '#c9a227'; cx.lineWidth = 2;
        cx.beginPath(); cx.moveTo(W * 0.30, artY - artS * 0.62); cx.lineTo(W * 0.70, artY - artS * 0.62); cx.stroke();
        /* thin gold line tree */
        cx.save(); cx.strokeStyle = '#b8912a'; cx.lineWidth = 3; cx.lineJoin = 'round';
        var mx = W / 2, mb = artY + artS * 0.42, ms = artS;
        for (i = 0; i < 3; i++) { var w2 = ms * (0.46 - i * 0.10), tY = mb - ms * (0.14 + i * 0.26) - ms * 0.30, bY = mb - ms * (0.14 + i * 0.26) + ms * 0.05; cx.beginPath(); cx.moveTo(mx - w2, bY); cx.lineTo(mx, tY); cx.lineTo(mx + w2, bY); cx.stroke(); }
        cx.beginPath(); cx.moveTo(mx, mb); cx.lineTo(mx, mb + ms * 0.08); cx.stroke();
        star(cx, mx, mb - ms * 1.0, ms * 0.055, '#b8912a');
        cx.restore();
        cx.strokeStyle = '#c9a227'; cx.beginPath(); cx.moveTo(W * 0.30, artY + artS * 0.66); cx.lineTo(W * 0.70, artY + artS * 0.66); cx.stroke();
        var gTxt = (state.greet.trim() || famGreet()).toUpperCase();
        cx.save(); cx.textAlign = 'center'; cx.textBaseline = 'middle';
        var fs7 = fitFont(cx, gTxt, W * 0.86, W * 0.072, '600', SERIF);
        try { cx.letterSpacing = '6px'; } catch (e) {}
        cx.fillStyle = '#2b2b2b'; cx.font = '600 ' + fs7 + 'px ' + SERIF;
        cx.fillText(gTxt, W / 2, yG);
        try { cx.letterSpacing = '0px'; } catch (e) {}
        cx.restore();
        drawTexts(cx, W, -9999, yW, yF, { greetSize: 1, greetWeight: '700', greetFont: SERIF, greetColor: 'rgba(0,0,0,0)', textColor: '#7a7261', wishSize: W * 0.040, fromSize: W * 0.038, textFont: SANS, shadow: false });
      }
      else if (tpl === 'wreath') {
        var g8 = cx.createLinearGradient(0, 0, 0, H); g8.addColorStop(0, '#0f4030'); g8.addColorStop(1, '#082a1f');
        cx.fillStyle = g8; cx.fillRect(0, 0, W, H);
        for (i = 0; i < 20; i++) { x = R() * W; y = (wall ? H * 0.28 : H * 0.04) + R() * H * 0.55; sparkle(cx, x, y, 4 + R() * 7, '#f7d774', 0.22 + R() * 0.3); }
        wreath(cx, W / 2, artY - artS * 0.02, artS * 0.40, '#1e7a46', '#e63946', '#e9c883');
        glowC(cx, W / 2, artY - artS * 0.02, artS * 0.30, '247,215,116', 0.30);
        star(cx, W / 2, artY - artS * 0.02, artS * 0.085, '#e9c883');
        candle(cx, W * 0.16, artY + artS * 0.46, artS * 0.34, true);
        candle(cx, W * 0.84, artY + artS * 0.46, artS * 0.34, true);
        candle(cx, W * 0.27, artY + artS * 0.50, artS * 0.24, true);
        candle(cx, W * 0.73, artY + artS * 0.50, artS * 0.24, true);
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.10, greetWeight: '700', greetFont: SERIF, greetColor: '#f7e7bb', gold: true, textColor: '#f3ead2', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'bday-balloons') {
        var gb1 = cx.createLinearGradient(0, 0, 0, H); gb1.addColorStop(0, '#2a1650'); gb1.addColorStop(1, '#4b2078');
        cx.fillStyle = gb1; cx.fillRect(0, 0, W, H);
        glowC(cx, W / 2, artY, W * 0.58, '168,102,255', 0.22);
        confetti(cx, R, W, wall ? H * 0.28 : H * 0.04, H * 0.66, 54, ['#ff5d8f', '#ffd166', '#4ecdc4', '#f7f7f7', '#ff8c42']);
        balloon(cx, W * 0.20, artY - artS * 0.10, W * 0.105, '#ff5d8f');
        balloon(cx, W * 0.80, artY - artS * 0.16, W * 0.115, '#4ecdc4');
        balloon(cx, W * 0.50, artY - artS * 0.34, W * 0.085, '#ffd166');
        balloon(cx, W * 0.34, artY + artS * 0.16, W * 0.07, '#ff8c42');
        balloon(cx, W * 0.66, artY + artS * 0.12, W * 0.075, '#c77dff');
        for (i = 0; i < 18; i++) { x = R() * W; y = (wall ? H * 0.28 : H * 0.03) + R() * H * 0.5; sparkle(cx, x, y, 4 + R() * 7, '#ffe9a8', 0.3 + R() * 0.4); }
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.115, greetWeight: '800', greetFont: SANS, greetColor: '#ffffff', textColor: '#f3e8ff', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'bday-cake') {
        cx.fillStyle = '#fff7e8'; cx.fillRect(0, 0, W, H);
        cx.strokeStyle = '#e8a2bf'; cx.lineWidth = 4; cx.strokeRect(W * 0.035, H * (tall ? 0.02 : 0.035), W * 0.93, H * (tall ? 0.96 : 0.93));
        corners(cx, W * 0.035 + 9, H * (tall ? 0.02 : 0.035) + 9, W * 0.93 - 18, H * (tall ? 0.96 : 0.93) - 18, W * 0.05, '#e8a2bf', 3);
        confetti(cx, R, W, H * 0.05, H * 0.30, 30, ['#ff5d8f', '#ffd166', '#4ecdc4', '#c77dff']);
        var cb = artY + artS * 0.52, cw = W * 0.54;
        /* plate */
        var plG = cx.createRadialGradient(W / 2, cb, 4, W / 2, cb + artS * 0.03, cw * 0.62);
        plG.addColorStop(0, '#f8eed6'); plG.addColorStop(1, '#d8bf92');
        cx.fillStyle = plG; cx.beginPath(); cx.ellipse(W / 2, cb + artS * 0.03, cw * 0.62, artS * 0.055, 0, 0, 7); cx.fill();
        cx.fillStyle = 'rgba(0,0,0,.10)'; cx.beginPath(); cx.ellipse(W / 2, cb + artS * 0.045, cw * 0.55, artS * 0.035, 0, 0, 7); cx.fill();
        /* tiers */
        var tiersB = [[0.54, 0.30, '#ff8fab'], [0.43, 0.52, '#ffd166'], [0.32, 0.72, '#4ecdc4']];
        for (i = 0; i < 3; i++) {
          var tw3 = W * tiersB[i][0], th3 = artS * 0.20, ty3 = cb - artS * tiersB[i][1];
          var cg2 = cx.createLinearGradient(0, ty3, 0, ty3 + th3);
          cg2.addColorStop(0, lighten(tiersB[i][2], 0.18)); cg2.addColorStop(0.75, tiersB[i][2]); cg2.addColorStop(1, darken(tiersB[i][2], 0.15));
          cx.fillStyle = cg2; roundRect(cx, W / 2 - tw3 / 2, ty3, tw3, th3, 12); cx.fill();
          cx.fillStyle = 'rgba(255,255,255,.85)';
          for (var dI = 0; dI < 7; dI++) { cx.beginPath(); cx.arc(W / 2 - tw3 / 2 + tw3 * (dI + 0.5) / 7, ty3 + 3, artS * 0.028, 0, 7); cx.fill(); }
        }
        candle(cx, W * 0.42, cb - artS * 0.72 + artS * 0.02, artS * 0.17, true);
        candle(cx, W * 0.50, cb - artS * 0.72 + artS * 0.02, artS * 0.20, true);
        candle(cx, W * 0.58, cb - artS * 0.72 + artS * 0.02, artS * 0.17, true);
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.11, greetWeight: '800', greetFont: SANS, greetColor: '#d6336c', textColor: '#7a4a21', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: false });
      }
      else if (tpl === 'bday-bunting') {
        var gb3 = cx.createLinearGradient(0, 0, 0, H); gb3.addColorStop(0, '#0f766e'); gb3.addColorStop(1, '#134e4a');
        cx.fillStyle = gb3; cx.fillRect(0, 0, W, H);
        bunting(cx, W, wall ? H * 0.285 : H * 0.055, H * 0.075, ['#ff5d8f', '#ffd166', '#4ecdc4', '#f7f7f7', '#ff8c42']);
        confetti(cx, R, W, H * 0.30, H * 0.62, 48, ['#ffd166', '#ff5d8f', '#ffffff', '#4ecdc4']);
        for (i = 0; i < 12; i++) { x = R() * W; y = H * 0.30 + R() * H * 0.3; sparkle(cx, x, y, 5 + R() * 8, '#ffe9a8', 0.35 + R() * 0.4); }
        star(cx, W * 0.16, artY + artS * 0.1, W * 0.028, '#ffd166');
        star(cx, W * 0.84, artY + artS * 0.1, W * 0.028, '#ffd166');
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.115, greetWeight: '800', greetFont: SANS, greetColor: '#ffffff', textColor: '#d9f5ef', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'bday-gold') {
        cx.fillStyle = '#0c0a08'; cx.fillRect(0, 0, W, H);
        cx.strokeStyle = 'rgba(201,162,39,.85)'; cx.lineWidth = 2.5; cx.strokeRect(W * 0.045, H * (tall ? 0.025 : 0.04), W * 0.91, H * (tall ? 0.95 : 0.92));
        corners(cx, W * 0.045 + 9, H * (tall ? 0.025 : 0.04) + 9, W * 0.91 - 18, H * (tall ? 0.95 : 0.92) - 18, W * 0.045, '#c9a227', 2.5);
        balloon(cx, W * 0.17, artY - artS * 0.05, W * 0.095, '#c9a227');
        balloon(cx, W * 0.83, artY - artS * 0.05, W * 0.095, '#e9c883');
        balloon(cx, W * 0.50, artY - artS * 0.30, W * 0.075, '#f7d774');
        confetti(cx, R, W, wall ? H * 0.28 : H * 0.05, H * 0.62, 34, ['#e9c883', '#c9a227', '#f7e7bb']);
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#e9c883', gold: true, textColor: '#d9c48f', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: false });
      }
      else if (tpl === 'ny-fireworks') {
        var gn1 = cx.createLinearGradient(0, 0, 0, H); gn1.addColorStop(0, '#050914'); gn1.addColorStop(1, '#0d1b3e');
        cx.fillStyle = gn1; cx.fillRect(0, 0, W, H);
        for (i = 0; i < 75; i++) { x = R() * W; y = R() * H * 0.6; if (wall && y < H * 0.27) continue; cx.fillStyle = 'rgba(255,255,255,.65)'; cx.beginPath(); cx.arc(x, y, 1.6 + R() * 2, 0, 7); cx.fill(); }
        firework(cx, W * 0.26, artY - artS * 0.18, W * 0.155, '#ffd166', R);
        firework(cx, W * 0.74, artY - artS * 0.26, W * 0.135, '#7dd3fc', R);
        firework(cx, W * 0.52, artY + artS * 0.16, W * 0.10, '#f0abfc', R);
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#ffffff', textColor: '#c7d6f5', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'ny-gold') {
        cx.fillStyle = '#0a0a0c'; cx.fillRect(0, 0, W, H);
        cx.strokeStyle = 'rgba(201,162,39,.9)'; cx.lineWidth = 2.5; cx.strokeRect(W * 0.045, H * (tall ? 0.025 : 0.04), W * 0.91, H * (tall ? 0.95 : 0.92));
        corners(cx, W * 0.045 + 9, H * (tall ? 0.025 : 0.04) + 9, W * 0.91 - 18, H * (tall ? 0.95 : 0.92) - 18, W * 0.045, '#c9a227', 2.5);
        firework(cx, W * 0.5, artY - artS * 0.12, W * 0.17, '#e9c883', R);
        for (i = 0; i < 30; i++) { x = R() * W; y = (wall ? H * 0.28 : H * 0.05) + R() * H * 0.55; sparkle(cx, x, y, 4 + R() * 9, '#f7d774', 0.3 + R() * 0.5); }
        confetti(cx, R, W, H * 0.55, H * 0.68, 18, ['#e9c883', '#c9a227']);
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#e9c883', gold: true, textColor: '#d9c48f', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: false });
      }
      else if (tpl === 'ny-midnight') {
        var gn3 = cx.createLinearGradient(0, 0, 0, H); gn3.addColorStop(0, '#0b1030'); gn3.addColorStop(1, '#1d2a5e');
        cx.fillStyle = gn3; cx.fillRect(0, 0, W, H);
        moon(cx, W * 0.80, wall ? H * 0.33 : H * 0.14, W * 0.05, '#f4f6fb');
        for (i = 0; i < 70; i++) { x = R() * W; y = R() * H * 0.5; if (wall && y < H * 0.27) continue; cx.fillStyle = 'rgba(255,255,255,.6)'; cx.beginPath(); cx.arc(x, y, 1.5 + R() * 2, 0, 7); cx.fill(); }
        firework(cx, W * 0.22, artY - artS * 0.22, W * 0.09, '#ffd166', R);
        /* skyline silhouette along the bottom of the art zone */
        var skyB = artY + artS * 0.52; cx.fillStyle = '#060a1c';
        var bx = 0;
        while (bx < W) { var bw = W * (0.06 + R() * 0.07), bh = artS * (0.18 + R() * 0.3); cx.fillRect(bx, skyB - bh, bw, bh + H * 0.02); bx += bw + W * 0.012; }
        cx.fillStyle = 'rgba(255,209,102,.85)';
        cx.shadowColor = 'rgba(255,209,102,.9)'; cx.shadowBlur = 6;
        for (i = 0; i < 42; i++) { cx.fillRect(R() * W, skyB - artS * 0.34 + R() * artS * 0.3, 4, 5); }
        cx.shadowBlur = 0;
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#dbeafe', textColor: '#b9cdf3', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'ny-bubbles') {
        cx.fillStyle = '#fdf6e9'; cx.fillRect(0, 0, W, H);
        cx.strokeStyle = '#c9a227'; cx.lineWidth = 3; cx.strokeRect(W * 0.035, H * (tall ? 0.02 : 0.035), W * 0.93, H * (tall ? 0.96 : 0.93));
        corners(cx, W * 0.035 + 9, H * (tall ? 0.02 : 0.035) + 9, W * 0.93 - 18, H * (tall ? 0.96 : 0.93) - 18, W * 0.05, '#c9a227', 3);
        for (i = 0; i < 26; i++) {
          x = R() * W; y = (wall ? H * 0.28 : H * 0.05) + R() * H * 0.55; var br = 6 + R() * 20;
          var bbG = cx.createRadialGradient(x - br * 0.3, y - br * 0.35, br * 0.1, x, y, br);
          bbG.addColorStop(0, 'rgba(255,255,255,.55)'); bbG.addColorStop(0.5, 'rgba(255,244,214,.12)'); bbG.addColorStop(1, 'rgba(201,162,39,.12)');
          cx.fillStyle = bbG; cx.beginPath(); cx.arc(x, y, br, 0, 7); cx.fill();
          cx.strokeStyle = 'rgba(160,124,32,.6)'; cx.lineWidth = 2;
          cx.beginPath(); cx.arc(x, y, br, 0, 7); cx.stroke();
          cx.fillStyle = 'rgba(255,255,255,.85)'; cx.beginPath(); cx.arc(x - br * 0.3, y - br * 0.3, br * 0.18, 0, 7); cx.fill();
        }
        confetti(cx, R, W, H * 0.06, H * 0.4, 22, ['#c9a227', '#b01218', '#e9c883']);
        firework(cx, W * 0.5, artY - artS * 0.1, W * 0.11, '#c9a227', R);
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#8a6d1f', textColor: '#6b5a2a', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: false });
      }
      else if (tpl === 'eid-night') {
        var ge1 = cx.createLinearGradient(0, 0, 0, H); ge1.addColorStop(0, '#06231f'); ge1.addColorStop(1, '#0b3d33');
        cx.fillStyle = ge1; cx.fillRect(0, 0, W, H);
        cx.strokeStyle = 'rgba(201,162,39,.8)'; cx.lineWidth = 2.5; cx.strokeRect(W * 0.045, H * (tall ? 0.025 : 0.04), W * 0.91, H * (tall ? 0.95 : 0.92));
        corners(cx, W * 0.045 + 9, H * (tall ? 0.025 : 0.04) + 9, W * 0.91 - 18, H * (tall ? 0.95 : 0.92) - 18, W * 0.045, '#c9a227', 2.5);
        for (i = 0; i < 56; i++) { x = R() * W; y = (wall ? H * 0.28 : H * 0.04) + R() * H * 0.5; sparkle(cx, x, y, 3 + R() * 6, '#f7e7bb', 0.25 + R() * 0.45); }
        moon(cx, W / 2, artY - artS * 0.26, W * 0.062, '#f7d774');
        star(cx, W / 2 + W * 0.085, artY - artS * 0.40, W * 0.020, '#f7d774');
        lantern(cx, W * 0.17, (wall ? H * 0.285 : H * 0.06), artS * 0.34, '#e9c883');
        lantern(cx, W * 0.83, (wall ? H * 0.285 : H * 0.06), artS * 0.34, '#e9c883');
        lantern(cx, W * 0.315, (wall ? H * 0.285 : H * 0.06), artS * 0.24, '#e9c883');
        lantern(cx, W * 0.685, (wall ? H * 0.285 : H * 0.06), artS * 0.24, '#e9c883');
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#f7e7bb', gold: true, textColor: '#e6f2ec', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'eid-geo') {
        cx.fillStyle = '#0e4d3c'; cx.fillRect(0, 0, W, H);
        var gs = W * 0.16;
        for (var gy = 0; gy < H / gs + 1; gy++) for (var gx = 0; gx < W / gs + 1; gx++) {
          geoStar(cx, gx * gs + (gy % 2 ? gs * 0.5 : 0), gy * gs, gs * 0.30, '#e9c883', 0.13);
        }
        cx.strokeStyle = '#e9c883'; cx.lineWidth = 3; cx.strokeRect(W * 0.04, H * (tall ? 0.022 : 0.035), W * 0.92, H * (tall ? 0.956 : 0.93));
        corners(cx, W * 0.04 + 9, H * (tall ? 0.022 : 0.035) + 9, W * 0.92 - 18, H * (tall ? 0.956 : 0.93) - 18, W * 0.05, '#e9c883', 3);
        cx.save();
        glowC(cx, W / 2, artY, artS * 0.66, '233,200,131', 0.20);
        cx.beginPath(); cx.arc(W / 2, artY, artS * 0.46, 0, 7); cx.fillStyle = 'rgba(4,32,25,.55)'; cx.fill();
        cx.strokeStyle = '#e9c883'; cx.lineWidth = 3; cx.stroke();
        cx.beginPath(); cx.arc(W / 2, artY, artS * 0.38, 0, 7); cx.lineWidth = 1.6; cx.stroke();
        geoStar(cx, W / 2, artY, artS * 0.30, '#e9c883', 0.9);
        geoStar(cx, W / 2, artY, artS * 0.17, '#0e4d3c', 1);
        moon(cx, W / 2, artY, W * 0.035, '#f7d774');
        cx.restore();
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#ffe9a8', gold: true, textColor: '#eaf5ee', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'diwali-diyas') {
        var gd1 = cx.createLinearGradient(0, 0, 0, H); gd1.addColorStop(0, '#2b0a12'); gd1.addColorStop(1, '#4a0e18');
        cx.fillStyle = gd1; cx.fillRect(0, 0, W, H);
        for (i = 0; i < 38; i++) { x = R() * W; y = (wall ? H * 0.28 : H * 0.04) + R() * H * 0.5; sparkle(cx, x, y, 3 + R() * 7, '#ffd76a', 0.25 + R() * 0.45); }
        var db = artY + artS * 0.42;
        diya(cx, W * 0.5, db, W * 0.34, '#c1440e');
        diya(cx, W * 0.185, db + artS * 0.05, W * 0.22, '#a83208');
        diya(cx, W * 0.815, db + artS * 0.05, W * 0.22, '#a83208');
        diya(cx, W * 0.335, db - artS * 0.30, W * 0.15, '#8f2a06');
        diya(cx, W * 0.665, db - artS * 0.30, W * 0.15, '#8f2a06');
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#ffd76a', gold: true, textColor: '#ffe9c9', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'diwali-rangoli') {
        cx.fillStyle = '#1d0b2e'; cx.fillRect(0, 0, W, H);
        var rcx = W / 2, rcy = artY, rr = artS * 0.44, ri;
        var ringCols = ['#ff8c42', '#ffd166', '#ff5d8f', '#4ecdc4'];
        cx.save();
        for (ri = 0; ri < 12; ri++) { var ra = ri / 12 * Math.PI * 2, pc9 = ringCols[ri % 4], px9 = rcx + Math.cos(ra) * rr * 0.82, py9 = rcy + Math.sin(ra) * rr * 0.82;
          var rg9 = cx.createRadialGradient(px9, py9, 1, px9, py9, rr * 0.17);
          rg9.addColorStop(0, lighten(pc9, 0.30)); rg9.addColorStop(1, darken(pc9, 0.18));
          cx.fillStyle = rg9; cx.beginPath(); cx.ellipse(px9, py9, rr * 0.16, rr * 0.075, ra, 0, 7); cx.fill(); }
        cx.strokeStyle = '#ffd166'; cx.shadowColor = 'rgba(255,209,102,.55)'; cx.shadowBlur = 8;
        cx.lineWidth = 3; cx.beginPath(); cx.arc(rcx, rcy, rr * 0.62, 0, 7); cx.stroke();
        cx.lineWidth = 1.6; cx.beginPath(); cx.arc(rcx, rcy, rr * 0.52, 0, 7); cx.stroke();
        cx.shadowBlur = 0;
        for (ri = 0; ri < 16; ri++) { var ra2 = ri / 16 * Math.PI * 2; cx.fillStyle = '#ffd166'; cx.beginPath(); cx.arc(rcx + Math.cos(ra2) * rr * 0.40, rcy + Math.sin(ra2) * rr * 0.40, rr * 0.035, 0, 7); cx.fill(); }
        cx.restore();
        diya(cx, W * 0.5, rcy + rr * 0.10, W * 0.20, '#c1440e');
        diya(cx, W * 0.13, artY + artS * 0.44, W * 0.16, '#a83208');
        diya(cx, W * 0.87, artY + artS * 0.44, W * 0.16, '#a83208');
        for (i = 0; i < 16; i++) { x = R() * W; y = (wall ? H * 0.28 : H * 0.03) + R() * H * 0.45; sparkle(cx, x, y, 3 + R() * 6, '#ffd76a', 0.25 + R() * 0.4); }
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#ffd76a', gold: true, textColor: '#f3e2ff', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      else if (tpl === 'gen-floral') {
        cx.fillStyle = '#fdf8ef'; cx.fillRect(0, 0, W, H);
        cx.strokeStyle = '#c9a227'; cx.lineWidth = 2.5; cx.strokeRect(W * 0.04, H * (tall ? 0.022 : 0.035), W * 0.92, H * (tall ? 0.956 : 0.93));
        corners(cx, W * 0.04 + 9, H * (tall ? 0.022 : 0.035) + 9, W * 0.92 - 18, H * (tall ? 0.956 : 0.93) - 18, W * 0.05, '#c9a227', 2.5);
        var fc = [[0.10, 0.10], [0.90, 0.10], [0.10, 0.90], [0.90, 0.90]];
        var fTop = wall ? 0.30 : 0.10;
        fc.forEach(function (p, ix) {
          var fy2 = (ix < 2 ? fTop : 0.90) * (tall ? H : H);
          flower(cx, W * p[0], fy2, W * 0.045, '#e8a2bf', '#c9a227');
          flower(cx, W * (p[0] + (p[0] < 0.5 ? 0.085 : -0.085)), fy2 + (ix < 2 ? H * 0.035 : -H * 0.035), W * 0.030, '#a8d5a2', '#c9a227');
        });
        flower(cx, W / 2, artY - artS * 0.05, W * 0.075, '#e8a2bf', '#c9a227');
        flower(cx, W * 0.36, artY + artS * 0.16, W * 0.045, '#f6c453', '#b01218');
        flower(cx, W * 0.64, artY + artS * 0.16, W * 0.045, '#a8d5a2', '#1e7a46');
        for (i = 0; i < 12; i++) { x = R() * W; y = H * 0.2 + R() * H * 0.4; sparkle(cx, x, y, 4 + R() * 6, '#c9a227', 0.3 + R() * 0.3); }
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.105, greetWeight: '700', greetFont: SERIF, greetColor: '#7b2d5b', textColor: '#6d5c4d', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: false });
      }
      else if (NEWDRAW[tpl]) { /* v2 designs: rich gradient scene until the photo background arrives */
        var nd = NEWDRAW[tpl];
        var ngd = cx.createLinearGradient(0, 0, 0, H); ngd.addColorStop(0, nd[0]); ngd.addColorStop(1, nd[1]);
        cx.fillStyle = ngd; cx.fillRect(0, 0, W, H);
        var ngc = hx(nd[2]); glowC(cx, W / 2, artY, W * 0.55, ngc[0] + ',' + ngc[1] + ',' + ngc[2], 0.22);
        for (i = 0; i < 34; i++) { x = R() * W; y = (wall ? H * 0.27 : 0) + R() * H * (wall ? 0.66 : 0.92); sparkle(cx, x, y, 4 + R() * 8, nd[2], 0.25 + R() * 0.45); }
        drawTexts(cx, W, yG, yW, yF, textOpts(tpl));
      }
      else { /* gen-party and any fallback */
        var gg2 = cx.createLinearGradient(0, 0, 0, H); gg2.addColorStop(0, '#3b0764'); gg2.addColorStop(1, '#7e22ce');
        cx.fillStyle = gg2; cx.fillRect(0, 0, W, H);
        glowC(cx, W / 2, artY, W * 0.58, '190,80,255', 0.22);
        confetti(cx, R, W, wall ? H * 0.28 : H * 0.03, H * 0.64, 60, ['#ffd166', '#ff5d8f', '#4ecdc4', '#ffffff', '#ff8c42']);
        balloon(cx, W * 0.14, artY + artS * 0.05, W * 0.075, '#ff5d8f');
        balloon(cx, W * 0.86, artY + artS * 0.05, W * 0.075, '#4ecdc4');
        for (i = 0; i < 18; i++) { x = R() * W; y = (wall ? H * 0.28 : H * 0.03) + R() * H * 0.5; sparkle(cx, x, y, 4 + R() * 7, '#ffe9a8', 0.3 + R() * 0.4); }
        drawTexts(cx, W, yG, yW, yF, { greetSize: W * 0.11, greetWeight: '800', greetFont: SANS, greetColor: '#ffffff', textColor: '#f3e8ff', wishSize: W * 0.042, fromSize: W * 0.040, textFont: SANS, shadow: true });
      }
      finish(cx, W, H, bgIm ? effBg : tpl, wall);
      if (state.photoImg) drawPhoto(cx, W, H);
      var vctx = cv.getContext('2d');
      vctx.imageSmoothingEnabled = true; vctx.imageSmoothingQuality = 'high';
      vctx.drawImage(oc, 0, 0, W, H);
    }
    function drawPhoto(cx, W, H) {
      var img = state.photoImg; if (!img) return;
      var wall = state.size === 'wallpaper', tall = H > W;
      var r, cy;
      if (!tall) { r = W * 0.105; cy = H * 0.63; }
      else if (wall) { r = W * 0.125; cy = H * 0.685; }
      else { r = W * 0.125; cy = H * 0.585; }
      var px = W / 2;
      var square = state.photoShape === 'square';
      var cr = r * 0.30; /* corner radius of the square frame */
      function shapePath(off) {
        /* outline of the photo frame shape, grown by off px on every side */
        cx.beginPath();
        if (square) roundRect(cx, px - r - off, cy - r - off, 2 * (r + off), 2 * (r + off), Math.max(1, cr + off));
        else cx.arc(px, cy, r + off, 0, 7);
      }
      var FCOL = { 'cream': '#b01218', 'bday-cake': '#d6336c', 'gen-floral': '#7b2d5b', 'ny-rose': '#9c3d54', 'minimal': '#8a6d1f', 'ny-bubbles': '#8a6d1f' };
      var fcol = state.accent || FCOL[state.tpl] || '#e9c883';
      var frgb = hx(fcol);
      cx.save();
      cx.save(); cx.translate(0, r * 0.05); shapePath(5); cx.fillStyle = 'rgba(0,0,0,.28)'; cx.fill(); cx.restore();
      glowC(cx, px, cy, r * 1.65, frgb[0] + ',' + frgb[1] + ',' + frgb[2], 0.28);
      shapePath(0); cx.clip();
      var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      var zoom = state.photoZoom || 1;
      var sc = Math.max((2 * r) / iw, (2 * r) / ih) * zoom, dw = iw * sc, dh = ih * sc;
      cx.drawImage(img, px - dw / 2, cy - dh / 2, dw, dh);
      cx.restore();
      cx.save();
      /* designed frame: metallic gradient band in the design's colour (or the user's accent),
         a bright hairline inside the photo edge, a fine outer ring, and sparkle accents -
         the same treatment follows the round or the square shape */
      var lw2 = Math.max(5, W * 0.009);
      var frg = cx.createLinearGradient(px - r, cy - r, px + r, cy + r);
      frg.addColorStop(0, lighten(fcol, 0.5)); frg.addColorStop(0.38, fcol); frg.addColorStop(0.62, darken(fcol, 0.22)); frg.addColorStop(0.82, lighten(fcol, 0.35)); frg.addColorStop(1, darken(fcol, 0.1));
      shapePath(lw2 / 2 + 1); cx.strokeStyle = frg; cx.lineWidth = lw2; cx.stroke();
      shapePath(-2); cx.strokeStyle = 'rgba(255,255,255,.55)'; cx.lineWidth = 1.6; cx.stroke();
      shapePath(lw2 + 5); cx.strokeStyle = mixc(fcol, '#ffffff', 0.3); cx.globalAlpha = 0.55; cx.lineWidth = 1.6; cx.stroke();
      cx.globalAlpha = 1;
      if (square) {
        var sco = r + lw2 + 11;
        sparkle(cx, px - sco, cy - sco, W * 0.013, lighten(fcol, 0.45), 0.95);
        sparkle(cx, px + sco, cy - sco, W * 0.013, lighten(fcol, 0.45), 0.95);
        sparkle(cx, px - sco, cy + sco, W * 0.010, lighten(fcol, 0.45), 0.8);
        sparkle(cx, px + sco, cy + sco, W * 0.010, lighten(fcol, 0.45), 0.8);
      } else {
        var sdx = (r + lw2 + 12) * 0.7071;
        sparkle(cx, px - sdx, cy - sdx, W * 0.013, lighten(fcol, 0.45), 0.95);
        sparkle(cx, px + sdx, cy - sdx, W * 0.013, lighten(fcol, 0.45), 0.95);
        sparkle(cx, px - sdx, cy + sdx, W * 0.010, lighten(fcol, 0.45), 0.8);
        sparkle(cx, px + sdx, cy + sdx, W * 0.010, lighten(fcol, 0.45), 0.8);
      }
      cx.restore();
    }
    function roundRect(cx, x, y, w, h2, r) {
      cx.beginPath();
      cx.moveTo(x + r, y); cx.lineTo(x + w - r, y); cx.quadraticCurveTo(x + w, y, x + w, y + r);
      cx.lineTo(x + w, y + h2 - r); cx.quadraticCurveTo(x + w, y + h2, x + w - r, y + h2);
      cx.lineTo(x + r, y + h2); cx.quadraticCurveTo(x, y + h2, x, y + h2 - r);
      cx.lineTo(x, y + r); cx.quadraticCurveTo(x, y, x + r, y); cx.closePath();
    }

    /* ---------- Prompt-led occasion detection ---------- */
    /* Style words choose the design (photographic background + layout + colours) inside the
       occasion. This is keyword matching that PICKS one of the built-in designs — nothing is
       generated from the words. */
    var POSTER_STYLE = [
      { w: ['fireworks', 'firework'], fam: 'newyear', tpl: 'ny-fireworks' },
      { w: ['city', 'skyline'], fam: 'newyear', tpl: 'ny-city' },
      { w: ['aurora'], fam: 'newyear', tpl: 'ny-aurora' },
      { w: ['rangoli'], fam: 'diwali', tpl: 'diwali-rangoli' },
      { w: ['diya', 'diyas', 'lamp', 'lamps', 'deepam'], fam: 'diwali', tpl: 'diwali-diyas' },
      { w: ['lantern', 'lanterns', 'crescent'], fam: 'eid', tpl: 'eid-night' },
      { w: ['geometric', 'pattern', 'arabesque'], fam: 'eid', tpl: 'eid-geo' },
      { w: ['arch', 'mosque', 'dome'], fam: 'eid', tpl: 'eid-arch' },
      { w: ['marigold', 'temple'], fam: 'diwali', tpl: 'diwali-marigold' },
      { w: ['santa'], fam: 'christmas', tpl: 'santa' },
      { w: ['snow', 'snowy', 'winter'], fam: 'christmas', tpl: 'snowy' },
      { w: ['village'], fam: 'christmas', tpl: 'village' },
      { w: ['cabin', 'cosy', 'cozy', 'cottage'], fam: 'christmas', tpl: 'xmas-cabin' },
      { w: ['wreath', 'candle', 'candles'], fam: 'christmas', tpl: 'wreath' },
      { w: ['minimal', 'simple', 'clean'], fam: 'christmas', tpl: 'minimal' },
      { w: ['cream', 'ivory'], fam: 'christmas', tpl: 'cream' },
      { w: ['balloon', 'balloons'], fam: 'birthday', tpl: 'bday-balloons' },
      { w: ['cake'], fam: 'birthday', tpl: 'bday-cake' },
      { w: ['neon', 'disco'], fam: 'birthday', tpl: 'bday-neon' },
      { w: ['bunting'], fam: 'birthday', tpl: 'bday-bunting' },
      { w: ['floral', 'flower', 'flowers', 'rose', 'roses'], fam: 'generic', tpl: 'gen-floral' },
      { w: ['confetti'], fam: 'generic', tpl: 'gen-party' },
      { w: ['garden'], fam: 'generic', tpl: 'gen-garden' },
      { w: ['clock', 'countdown'], fam: 'newyear', tpl: 'ny-clock' },
      { w: ['midnight'], fam: 'newyear', tpl: 'ny-midnight' },
      { w: ['bubble', 'bubbles', 'champagne'], fam: 'newyear', tpl: 'ny-bubbles' },
      { w: ['rose'], by: { christmas: 'cream', newyear: 'ny-rose', birthday: 'bday-cake', eid: 'eid-night', diwali: 'diwali-rangoli', generic: 'gen-floral' } },
      { w: ['gold', 'golden', 'luxury', 'royal', 'grand', 'premium', 'elegant'], by: { christmas: 'goldblack', newyear: 'ny-gold', birthday: 'bday-gold', eid: 'eid-geo', diwali: 'diwali-diyas', generic: 'gen-party' } },
      { w: ['red'], by: { christmas: 'classic', newyear: 'ny-fireworks', birthday: 'bday-balloons', eid: 'eid-night', diwali: 'diwali-diyas', generic: 'gen-party' } },
      { w: ['blue'], by: { christmas: 'snowy', newyear: 'ny-midnight', birthday: 'bday-balloons', eid: 'eid-night', diwali: 'diwali-rangoli', generic: 'gen-party' } },
      { w: ['green'], by: { christmas: 'wreath', newyear: 'ny-midnight', birthday: 'bday-bunting', eid: 'eid-geo', diwali: 'diwali-diyas', generic: 'gen-floral' } },
      { w: ['pink'], by: { christmas: 'cream', newyear: 'ny-bubbles', birthday: 'bday-cake', eid: 'eid-night', diwali: 'diwali-rangoli', generic: 'gen-floral' } },
      { w: ['purple', 'violet'], by: { christmas: 'snowy', newyear: 'ny-midnight', birthday: 'bday-balloons', eid: 'eid-night', diwali: 'diwali-rangoli', generic: 'gen-party' } },
      { w: ['cute'], by: { christmas: 'santa', newyear: 'ny-bubbles', birthday: 'bday-cake', eid: 'eid-night', diwali: 'diwali-diyas', generic: 'gen-floral' } },
      { w: ['party'], by: { christmas: 'classic', newyear: 'ny-fireworks', birthday: 'bday-bunting', eid: 'eid-night', diwali: 'diwali-diyas', generic: 'gen-party' } }
    ];
    function famOfTpl(id) { for (var i = 0; i < FAMS.length; i++) for (var j = 0; j < FAMS[i].tpls.length; j++) if (FAMS[i].tpls[j].id === id) return FAMS[i].id; return 'generic'; }
    function styleFor(t, fam) {
      for (var i = 0; i < POSTER_STYLE.length; i++) {
        var e = POSTER_STYLE[i], hit = false;
        for (var j = 0; j < e.w.length; j++) if (t.indexOf(' ' + e.w[j] + ' ') >= 0) { hit = true; break; }
        if (!hit) continue;
        if (fam) { if (e.fam === fam) return e.tpl; if (e.by && e.by[fam]) return e.by[fam]; }
        else if (e.fam) return e.tpl;
      }
      return null;
    }
    function detectPoster(text) {
      var raw = (text || '').trim();
      var t = ' ' + raw.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ') + ' ';
      function has() { for (var i = 0; i < arguments.length; i++) { if (t.indexOf(arguments[i]) >= 0) return true; } return false; }
      /* clear occasion keywords only — never guess a religion */
      var fam = null, greet = null;
      if (has(' christmas ', ' xmas ', ' santa ', ' noel ', ' merry christmas ')) fam = 'christmas';
      else if (has(' eid ', ' ramadan ', ' ramzan ', ' iftar ', ' bakrid ', ' milad ', ' eid mubarak ', ' eid al ')) fam = 'eid';
      else if (has(' diwali ', ' deepavali ', ' deepawali ', ' festival of lights ')) fam = 'diwali';
      else if (has(' new year ', ' newyear ', ' happy new year ')) fam = 'newyear';
      else if (has(' birthday ', ' bday ', ' born day ', ' birthday wishes ')) fam = 'birthday';
      else if (has(' anniversary ')) { fam = 'generic'; greet = 'Happy Anniversary'; }
      else if (has(' wedding ', ' marriage ')) { fam = 'generic'; greet = 'Happy Wedding'; }
      else if (has(' engagement ')) { fam = 'generic'; greet = 'Congratulations'; }
      else if (has(' pongal ')) { fam = 'generic'; greet = 'Happy Pongal'; }
      else if (has(' onam ')) { fam = 'generic'; greet = 'Happy Onam'; }
      else if (has(' congratulations ', ' congrats ', ' well done ', ' good luck ', ' best wishes ', ' thank you ', ' welcome ', ' farewell ', ' get well ')) { fam = 'generic'; greet = 'Congratulations'; }
      if (!fam) {
        var st0 = styleFor(t, null);
        if (st0) return { fam: famOfTpl(st0), tpl: st0 };
        return null;
      }
      var res = { fam: fam };
      if (greet) res.greet = greet;
      var stp = styleFor(t, fam);
      if (stp) res.tpl = stp;
      return res;
    }

    /* ---------- UI ---------- */
    var promptIn = txt({ maxlength: '90', placeholder: 'Happy New Year with gold fireworks · Birthday cake · Eid lanterns · Diwali diyas…' });
    promptIn.style.fontSize = '17px';
    var promptBtn = btn('✨ Create my poster', function () { applyPrompt(true); });
    promptBtn.type = 'button';
    function applyPrompt(loud) {
      var raw = promptIn.value.trim();
      if (!raw) { if (loud) out.textContent = 'Type what your poster is for — for example "Birthday for my daughter" — then tap Create my poster.'; return; }
      var d = detectPoster(raw);
      if (d) {
        state.fam = d.fam;
        state.greet = d.greet || famObj().greet;
        gIn.value = state.greet;
        state.tpl = famObj().tpls[0].id;
        if (d.tpl) { for (var ti = 0; ti < famObj().tpls.length; ti++) if (famObj().tpls[ti].id === d.tpl) state.tpl = d.tpl; }
        buildTplRow(); markFam(); markTpl(); render();
        var tnm = ''; famObj().tpls.forEach(function (tp) { if (tp.id === state.tpl) tnm = tp.name; });
        out.textContent = 'Showing ' + famObj().name + ' designs first — the "' + tnm + '" design was picked for your words, with the greeting set to "' + state.greet + '". Every word below is editable — make it yours.';
      } else {
        state.fam = 'generic';
        state.greet = raw.length > 60 ? raw.slice(0, 60) : raw;
        gIn.value = state.greet;
        state.tpl = famObj().tpls[0].id;
        buildTplRow(); markFam(); markTpl(); render();
        out.textContent = 'No set occasion matched, so here are celebration designs with your own words as the greeting. You can also pick any occasion below.';
      }
    }
    promptIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); applyPrompt(true); } });
    promptIn.addEventListener('input', function () {
      var d = detectPoster(promptIn.value);
      if (d && (d.fam !== state.fam || (d.tpl && d.tpl !== state.tpl))) applyPrompt(false);
    });

    var famRow = h('div', { 'class': 'row', style: 'flex-wrap:wrap;gap:8px' });
    var famBtns = {};
    FAMS.forEach(function (fm) {
      var b = btn(fm.name, function () {
        state.fam = fm.id; state.tpl = fm.tpls[0].id;
        state.greet = fm.greet; gIn.value = fm.greet;
        buildTplRow(); markFam(); markTpl(); render();
      });
      b.type = 'button'; b.style.flex = '1 1 28%';
      famBtns[fm.id] = b; famRow.appendChild(b);
    });
    function markFam() {
      FAMS.forEach(function (fm) {
        var b = famBtns[fm.id], on = state.fam === fm.id;
        b.style.background = on ? 'linear-gradient(180deg,#f7e7bb,#cfa14f)' : '#1a2030';
        b.style.color = on ? '#171106' : '#e8e4da';
        b.style.border = on ? '' : '1px solid #3a4358';
      });
    }
    var tplRow = h('div', { 'class': 'row', style: 'flex-wrap:wrap;gap:8px' });
    var tplBtns = {};
    function buildTplRow() {
      tplRow.innerHTML = ''; tplBtns = {};
      famObj().tpls.forEach(function (tp) {
        var b = btn(tp.name, function () { state.tpl = tp.id; markTpl(); render(); });
        b.type = 'button';
        b.style.flex = '1 1 40%';
        tplBtns[tp.id] = b; tplRow.appendChild(b);
      });
    }
    function markTpl() {
      famObj().tpls.forEach(function (tp) {
        var b = tplBtns[tp.id]; if (!b) return;
        var on = state.tpl === tp.id;
        b.style.background = on ? 'linear-gradient(180deg,#f7e7bb,#cfa14f)' : '#1a2030';
        b.style.color = on ? '#171106' : '#e8e4da';
        b.style.border = on ? '' : '1px solid #3a4358';
      });
    }
    var sizeRow = h('div', { 'class': 'row', style: 'flex-wrap:wrap;gap:8px' });
    var sizeBtns = {};
    [['post', 'Post · 1080×1080'], ['story', 'Story · 1080×1920'], ['wallpaper', 'Story / Wallpaper · 1080×1920']].forEach(function (pr) {
      var b = btn(pr[1], function () { state.size = pr[0]; markSize(); render(); });
      b.type = 'button'; b.style.flex = '1 1 30%';
      sizeBtns[pr[0]] = b; sizeRow.appendChild(b);
    });
    function markSize() {
      Object.keys(sizeBtns).forEach(function (k) {
        var b = sizeBtns[k], on = state.size === k;
        b.style.background = on ? 'linear-gradient(180deg,#f7e7bb,#cfa14f)' : '#1a2030';
        b.style.color = on ? '#171106' : '#e8e4da';
        b.style.border = on ? '' : '1px solid #3a4358';
      });
    }
    /* ---------- Background picker (v2): any photo background with any design ---------- */
    var BGNAMES = {};
    FAMS.forEach(function (fm) { fm.tpls.forEach(function (tp) { BGNAMES[tp.id] = tp.name; }); });
    var bgRow = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 2px' });
    var bgTiles = {};
    function bgTile(id, label) {
      var b = h('button', { type: 'button', 'class': 'btn', title: label, style: 'flex:1 1 29%;padding:5px;background:#1a2030;border:1px solid #3a4358;border-radius:10px;cursor:pointer' });
      if (id) {
        b.appendChild(h('img', { src: (window.POSTER_BG_DATA || {})[id] || '', alt: label, loading: 'lazy', style: 'width:100%;height:58px;object-fit:cover;border-radius:7px;display:block' }));
      } else {
        b.appendChild(h('div', { style: 'height:58px;border-radius:7px;background:linear-gradient(135deg,#8f1220,#27407c 55%,#14532d)' }));
      }
      b.appendChild(h('span', { style: 'display:block;margin-top:4px;font-size:12px;color:#e8e4da;line-height:1.25' }, label));
      b.addEventListener('click', function () {
        state.bg = id;
        markBg(); render();
        out.textContent = id ? 'Background set to "' + label + '" — your design, words and colours stay the same. Pick any other background to swap it, or "Design\u2019s own" to go back.' : 'Back to the design\u2019s own background.';
      });
      return b;
    }
    function buildBgRow() {
      bgRow.innerHTML = ''; bgTiles = {};
      var own = bgTile(null, 'Design\u2019s own'); bgTiles.__own = own; bgRow.appendChild(own);
      var D = window.POSTER_BG_DATA || {};
      BGIDS.forEach(function (id) { if (!D[id]) return; var t = bgTile(id, BGNAMES[id] || id); bgTiles[id] = t; bgRow.appendChild(t); });
      markBg();
    }
    function markBg() {
      Object.keys(bgTiles).forEach(function (k) {
        var b = bgTiles[k], on = (k === '__own') ? !state.bg : state.bg === k;
        b.style.border = on ? '2px solid #f7d774' : '1px solid #3a4358';
        b.style.background = on ? '#2a2410' : '#1a2030';
      });
    }
    /* ---------- Accent colours (v2) ---------- */
    var ACCENTS = [
      [null, 'Design colours', 'conic-gradient(from 40deg,#e63946,#f7d774,#1e9e6a,#2f6fed,#7c4dff,#e63946)'],
      ['#f2c14e', 'Gold', '#f2c14e'], ['#e63946', 'Red', '#e63946'], ['#ff7a1a', 'Orange', '#ff7a1a'],
      ['#ff5d8f', 'Pink', '#ff5d8f'], ['#d6336c', 'Magenta', '#d6336c'], ['#7c4dff', 'Violet', '#7c4dff'],
      ['#2f6fed', 'Royal blue', '#2f6fed'], ['#0ea5a4', 'Teal', '#0ea5a4'], ['#1e9e6a', 'Emerald', '#1e9e6a'],
      ['#f5f0e6', 'Pearl', '#f5f0e6']
    ];
    var acRow = h('div', { style: 'display:flex;flex-wrap:wrap;gap:9px;margin:6px 0 2px;align-items:center' });
    var acBtns = [];
    ACCENTS.forEach(function (pr) {
      var b = h('button', { type: 'button', title: pr[1], 'aria-label': pr[1], style: 'width:36px;height:36px;border-radius:50%;border:2px solid #3a4358;background:' + pr[2] + ';cursor:pointer;padding:0' });
      b.addEventListener('click', function () {
        state.accent = pr[0]; markAccent(); render();
        out.textContent = pr[0] ? 'Poster colours set to ' + pr[1] + ' — the greeting, your words and the photo frame now use it. Tap "Design colours" to go back.' : 'Back to the design\u2019s own colours.';
      });
      acBtns.push({ b: b, v: pr[0] });
      acRow.appendChild(b);
    });
    function markAccent() {
      acBtns.forEach(function (e) {
        var on = state.accent === e.v;
        e.b.style.border = on ? '3px solid #f7d774' : '2px solid #3a4358';
        e.b.style.transform = on ? 'scale(1.12)' : '';
      });
    }
    var gIn = txt({ value: 'Happy New Year', maxlength: '60', placeholder: 'Greeting line' });
    var wIn = txt({ maxlength: '110', placeholder: 'Your wishes line (optional)' });
    var fIn = txt({ maxlength: '48', placeholder: 'Your name (optional)' });
    [gIn, wIn, fIn].forEach(function (inp, ix) {
      inp.addEventListener('input', function () {
        if (ix === 0) state.greet = inp.value; else if (ix === 1) state.wish = inp.value; else state.from = inp.value;
        render();
      });
    });
    /* text font picker (v3): curated system-font stacks, previewed in the select */
    var fontSel = h('select', { 'aria-label': 'Text font' });
    [['', 'Design\u2019s own font'], ['serif', 'Elegant Serif'], ['display', 'Bold Display'], ['hand', 'Handwritten style'], ['sans', 'Clean Sans']].forEach(function (pr) {
      var op = h('option', { value: pr[0] }, pr[1]);
      if (pr[0] && POSTER_FONTS[pr[0]]) op.style.fontFamily = POSTER_FONTS[pr[0]];
      fontSel.appendChild(op);
    });
    fontSel.addEventListener('change', function () {
      state.font = fontSel.value; render();
      out.textContent = state.font ? 'Text font set - your greeting, wishes line and name now use it, on the poster and in the download.' : 'Back to the design\u2019s own font.';
    });
    var pIn = h('input', { type: 'file', accept: 'image/*' });
    pIn.style.display = 'none';
    var pBtn = btn('📷 Add your photo', function () { pIn.click(); });
    pBtn.type = 'button';
    var pRm = btn('Remove photo', function () { state.photoImg = null; pIn.value = ''; pRm.style.display = 'none'; photoCtl.style.display = 'none'; pBtn.textContent = '📷 Add your photo'; render(); out.textContent = 'Photo removed — the poster is back to the artwork-only design.'; });
    pRm.type = 'button'; pRm.style.display = 'none';
    pIn.addEventListener('change', function () {
      var f = pIn.files && pIn.files[0]; if (!f) return;
      var url = URL.createObjectURL(f), im = new Image();
      im.onload = function () { state.photoImg = im; pRm.style.display = ''; photoCtl.style.display = ''; pBtn.textContent = '📷 Change photo'; render(); out.textContent = 'Photo added — it is placed on the poster right here on your device and is never uploaded.'; };
      im.onerror = function () { URL.revokeObjectURL(url); out.textContent = 'That file could not be read as an image — please pick a JPG or PNG photo.'; };
      im.src = url;
    });
    var pRow = h('div', { 'class': 'row', style: 'flex-wrap:wrap;gap:8px' });
    pRow.appendChild(pBtn); pRow.appendChild(pRm); pRow.appendChild(pIn);
    /* photo frame controls (v3): shape (round / square) + zoom inside the frame;
       shown only while a photo is placed */
    var photoCtl = h('div', { style: 'display:none;margin-top:8px' });
    var shapeRow = h('div', { 'class': 'row', style: 'flex-wrap:wrap;gap:8px' });
    var shapeBtns = {};
    [['round', 'Round frame'], ['square', 'Square frame']].forEach(function (pr) {
      var b = btn(pr[1], function () { state.photoShape = pr[0]; markShape(); render(); });
      b.type = 'button'; b.style.flex = '1 1 40%';
      shapeBtns[pr[0]] = b; shapeRow.appendChild(b);
    });
    function markShape() {
      Object.keys(shapeBtns).forEach(function (k) {
        var b = shapeBtns[k], on = state.photoShape === k;
        b.style.background = on ? 'linear-gradient(180deg,#f7e7bb,#cfa14f)' : '#1a2030';
        b.style.color = on ? '#171106' : '#e8e4da';
        b.style.border = on ? '' : '1px solid #3a4358';
      });
    }
    var zoomIn = h('input', { type: 'range', min: '1', max: '2.5', step: '0.05', value: '1', style: 'width:100%' });
    zoomIn.addEventListener('input', function () { state.photoZoom = parseFloat(zoomIn.value) || 1; render(); });
    var zoomRow = h('div', { 'class': 'row' }); zoomRow.appendChild(field('Photo zoom - make the photo bigger in its frame', zoomIn));
    photoCtl.appendChild(shapeRow); photoCtl.appendChild(zoomRow);
    box.appendChild(h('h3', { style: 'margin:10px 0 6px' }, 'What is your poster for?'));
    var pr1 = h('div', { 'class': 'row' }); pr1.appendChild(field('Your occasion', promptIn)); box.appendChild(pr1);
    var pr2 = h('div', { 'class': 'row' }); pr2.appendChild(promptBtn); box.appendChild(pr2);
    box.appendChild(h('h3', { style: 'margin:14px 0 6px' }, '1 · Choose an occasion'));
    box.appendChild(famRow);
    box.appendChild(h('h3', { style: 'margin:14px 0 6px' }, '2 · Choose a design'));
    box.appendChild(tplRow);
    box.appendChild(h('h3', { style: 'margin:14px 0 6px' }, '3 · Choose a background'));
    box.appendChild(h('p', { style: 'margin:2px 0 4px;color:#9aa7ba;font-size:14.5px' }, 'Mix and match: keep your design, but use any background you like.'));
    box.appendChild(bgRow);
    box.appendChild(h('h3', { style: 'margin:14px 0 6px' }, '4 · Poster colours'));
    box.appendChild(h('p', { style: 'margin:2px 0 4px;color:#9aa7ba;font-size:14.5px' }, 'Tap a colour to re-tint your greeting, words and photo frame. The first circle keeps the design\u2019s own colours.'));
    box.appendChild(acRow);
    box.appendChild(h('h3', { style: 'margin:14px 0 6px' }, '5 · Choose a size'));
    box.appendChild(sizeRow);
    box.appendChild(h('h3', { style: 'margin:14px 0 6px' }, '6 · Add your photo (optional)'));
    box.appendChild(pRow);
    box.appendChild(photoCtl);
    box.appendChild(h('p', { style: 'margin:2px 0 4px;color:#9aa7ba;font-size:14.5px' }, 'Your photo stays on your device — it is placed on the poster in your browser and never uploaded.'));
    box.appendChild(h('h3', { style: 'margin:14px 0 6px' }, '7 · Your words'));
    var r1 = h('div', { 'class': 'row' }); r1.appendChild(field('Greeting', gIn)); box.appendChild(r1);
    var r2 = h('div', { 'class': 'row' }); r2.appendChild(field('Your wishes line (optional)', wIn)); box.appendChild(r2);
    var r3 = h('div', { 'class': 'row' }); r3.appendChild(field('From (optional)', fIn)); box.appendChild(r3);
    var r4 = h('div', { 'class': 'row' }); r4.appendChild(field('Text font', fontSel)); box.appendChild(r4);
    box.appendChild(cv);
    box.appendChild(btn('⬇ Download PNG', function () {
      render();
      var dim = SIZES[state.size];
      download(cv.toDataURL('image/png'), 'poster-' + state.tpl + '-' + dim[0] + 'x' + dim[1] + '.png');
      out.textContent = 'Poster saved: ' + dim[0] + ' × ' + dim[1] + ' px PNG. Share it anywhere — WhatsApp, Instagram or as your phone wallpaper.';
    }));
    buildTplRow(); markFam(); markTpl(); markSize(); buildBgRow(); markAccent(); markShape(); render();
    loadBgData();
    out.textContent = 'Start with the prompt: tell us the occasion — add style words like gold, fireworks, floral or minimal and the matching design is picked for you. Your poster updates live as you type.';
  }

  function tPlaceholder(box) {
    var out = res(box);
    var wIn = num({ value: 800, min: 1, max: 4000 }), hIn = num({ value: 450, min: 1, max: 4000 });
    var bg = h('input', { type: 'color', value: '#3a6ea5' }), fg = h('input', { type: 'color', value: '#ffffff' });
    var label = txt({ placeholder: 'Text (leave blank to show the size)' });
    var cv = h('canvas', { style: 'max-width:100%;border-radius:12px;margin-top:10px' });
    function clamp(v) { v = parseInt(v, 10); if (isNaN(v)) v = 100; return Math.max(1, Math.min(4000, v)); }
    function render() {
      var w = clamp(wIn.value), hh = clamp(hIn.value);
      cv.width = w; cv.height = hh;
      var cx = cv.getContext('2d');
      cx.fillStyle = bg.value; cx.fillRect(0, 0, w, hh);
      cx.strokeStyle = fg.value; cx.globalAlpha = 0.35; cx.lineWidth = Math.max(2, Math.min(w, hh) / 60);
      cx.strokeRect(cx.lineWidth, cx.lineWidth, w - 2 * cx.lineWidth, hh - 2 * cx.lineWidth);
      cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(w, hh); cx.moveTo(w, 0); cx.lineTo(0, hh); cx.stroke();
      cx.globalAlpha = 1; cx.fillStyle = fg.value; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      var t = label.value.trim() || (w + ' × ' + hh);
      var fs = Math.max(10, Math.min(w, hh) / 6);
      cx.font = '700 ' + fs + 'px Arial, sans-serif';
      while (cx.measureText(t).width > w * 0.88 && fs > 8) { fs -= 2; cx.font = '700 ' + fs + 'px Arial, sans-serif'; }
      cx.fillText(t, w / 2, hh / 2);
    }
    [wIn, hIn, label].forEach(function (i) { i.addEventListener('input', render); });
    [bg, fg].forEach(function (i) { i.addEventListener('input', render); });
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Width (px)', wIn)); row.appendChild(field('Height (px)', hIn));
    box.appendChild(row);
    var row2 = h('div', { 'class': 'row' }); row2.appendChild(field('Background', bg)); row2.appendChild(field('Text / lines', fg)); row2.appendChild(field('Text', label));
    box.appendChild(row2);
    box.appendChild(cv);
    box.appendChild(btn('Download PNG', function () {
      render();
      download(cv.toDataURL('image/png'), 'placeholder-' + cv.width + 'x' + cv.height + '.png');
      out.textContent = 'Placeholder saved: ' + cv.width + ' × ' + cv.height + ' px PNG.';
    }));
    render();
    out.textContent = 'Design your placeholder, then download it as a PNG at full size.';
  }

  function tImgBase64(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'image/*' });
    var ta = area(6); ta.readOnly = true; ta.placeholder = 'The data URI appears here…';
    var img = h('img', { style: 'max-width:100%;max-height:200px;border-radius:12px;display:none;margin-top:10px' });
    var lastMime = '';
    file.addEventListener('change', function () {
      var f = file.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var uri = String(rd.result || '');
        ta.value = uri; lastMime = f.type || '';
        img.src = uri; img.style.display = 'block';
        out.textContent = f.name + ': file ' + TV.fmtBytes(f.size) + ' → data URI ' + TV.fmtBytes(uri.length) + ' (about a third bigger — that is normal for Base64). Paste it into an <img src>, a CSS background, or an email template.';
      };
      rd.readAsDataURL(f);
    });
    box.appendChild(field('Choose an image', file)); box.appendChild(img);
    box.appendChild(field('Data URI (Base64)', ta));
    var brow = h('div');
    brow.appendChild(btn('Copy data URI', function () { if (!ta.value) { out.textContent = 'Choose an image first.'; return; } copyText(ta.value, out, 'Data URI copied — paste it where you need it.'); }));
    brow.appendChild(btn('Download as .txt', function () { if (!ta.value) { out.textContent = 'Choose an image first.'; return; } download(URL.createObjectURL(new Blob([ta.value], { type: 'text/plain' })), 'image-base64.txt'); }));
    box.appendChild(brow);
    out.textContent = 'Your image is converted on your device only — nothing is uploaded.';
  }

  function tDuotone(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'image/*' });
    var sh = h('input', { type: 'color', value: '#1d3557' }), hi = h('input', { type: 'color', value: '#f4e3b2' });
    var cv = h('canvas', { style: 'max-width:100%;border-radius:12px;margin-top:10px;display:none' });
    var img = new Image(), loaded = false;
    function render() {
      if (!loaded || !img.naturalWidth) return;
      var maxD = 1600, scale = Math.min(1, maxD / Math.max(img.naturalWidth, img.naturalHeight));
      cv.width = Math.max(1, Math.round(img.naturalWidth * scale)); cv.height = Math.max(1, Math.round(img.naturalHeight * scale));
      var cx = cv.getContext('2d');
      cx.drawImage(img, 0, 0, cv.width, cv.height);
      var id;
      try { id = cx.getImageData(0, 0, cv.width, cv.height); } catch (e) { out.textContent = 'That image could not be read.'; return; }
      var d = id.data, s = hexToRgb(sh.value), t2 = hexToRgb(hi.value), i, lum;
      for (i = 0; i < d.length; i += 4) {
        lum = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
        d[i] = s[0] + (t2[0] - s[0]) * lum;
        d[i + 1] = s[1] + (t2[1] - s[1]) * lum;
        d[i + 2] = s[2] + (t2[2] - s[2]) * lum;
      }
      cx.putImageData(id, 0, 0);
      cv.style.display = 'block';
      out.textContent = 'Duotone ready — ' + cv.width + ' × ' + cv.height + ' px. Change the two colours to restyle it, or download the PNG.';
    }
    file.addEventListener('change', function () {
      var f = file.files[0]; if (!f) return;
      if (img.src) URL.revokeObjectURL(img.src);
      loaded = false;
      img.onload = function () { loaded = true; render(); };
      img.src = URL.createObjectURL(f);
    });
    sh.addEventListener('input', render); hi.addEventListener('input', render);
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Shadow colour (dark parts)', sh)); row.appendChild(field('Highlight colour (bright parts)', hi));
    box.appendChild(field('Choose a photo', file)); box.appendChild(row); box.appendChild(cv);
    box.appendChild(btn('Download PNG', function () {
      if (!loaded) { out.textContent = 'Choose a photo first.'; return; }
      render();
      download(cv.toDataURL('image/png'), 'duotone.png');
    }));
    out.textContent = 'Choose a photo — it is restyled on your device only, never uploaded.';
  }

  function tHarmonies(box) {
    var out = res(box);
    var col = h('input', { type: 'color', value: '#d4af37' });
    var hexIn = txt({ value: '#D4AF37' });
    var wrap = h('div');
    function render() {
      var hex = col.value;
      wrap.innerHTML = '';
      var H = TV.harmonies(hex);
      Object.keys(H).forEach(function (name) {
        wrap.appendChild(h('h4', { style: 'margin:14px 0 6px' }, name));
        var row = h('div', { 'class': 'gq-swatches' });
        H[name].forEach(function (hx) {
          var d = swatchEl(hx);
          d.addEventListener('click', function () { copyText(hx.toUpperCase(), out); });
          row.appendChild(d);
        });
        wrap.appendChild(row);
      });
      out.textContent = 'Tap any colour to copy its HEX code.';
    }
    col.addEventListener('input', function () { hexIn.value = col.value.toUpperCase(); render(); });
    hexIn.addEventListener('change', function () {
      var v = hexIn.value.trim().replace(/^#/, '');
      if (/^[0-9a-fA-F]{6}$/.test(v)) { col.value = '#' + v.toLowerCase(); render(); }
    });
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Base colour', col)); row.appendChild(field('HEX', hexIn));
    box.appendChild(row); box.appendChild(wrap);
    render();
  }

  /* ---------- civil engineering tools ---------- */
  function selOf(pairs, def) {
    var s = h('select');
    pairs.forEach(function (o) { s.appendChild(h('option', { value: o[0] }, o[1])); });
    if (def != null) s.value = def;
    return s;
  }
  function tPlaster(box) {
    var out = res(box);
    var L = num({ placeholder: 'Wall length', step: 'any', value: '10' }), H = num({ placeholder: 'Wall height', step: 'any', value: '10' });
    var th = selOf([[10, '10 mm'], [12, '12 mm (walls)'], [15, '15 mm'], [20, '20 mm (rough / ceiling)']], '12');
    var mix = selOf([['1:3', '1 : 3'], ['1:4', '1 : 4'], ['1:5', '1 : 5'], ['1:6', '1 : 6']], '1:4');
    box.appendChild(field('Wall length (ft)', L)); box.appendChild(field('Wall height (ft)', H));
    box.appendChild(field('Plaster thickness', th)); box.appendChild(field('Mortar mix (cement : sand)', mix));
    box.appendChild(btn('Calculate plaster', function () {
      var l = parseFloat(L.value), ht = parseFloat(H.value); if (!(l > 0 && ht > 0)) { out.textContent = 'Please enter wall length and height.'; return; }
      var p = mix.value.split(':').map(Number), r = TV.civil.plaster(l * ht, parseFloat(th.value), p[0], p[1]);
      lines(out, ['Wall area: ' + (l * ht).toFixed(1) + ' ft\u00B2 (' + r.areaM2.toFixed(2) + ' m\u00B2)', 'Wet mortar: ' + r.wetM3.toFixed(3) + ' m\u00B3 \u00B7 Dry mortar: ' + r.dryM3.toFixed(3) + ' m\u00B3 (dry = wet \u00D7 1.30)', 'Cement: ' + r.bags.toFixed(2) + ' bags (' + Math.ceil(r.bags) + ' bags rounded up) \u00B7 ' + r.cementKg.toFixed(0) + ' kg', 'Sand: ' + r.sandM3.toFixed(3) + ' m\u00B3 (' + r.sandFt3.toFixed(1) + ' ft\u00B3)', 'Note: standard estimate for a level wall \u2014 allow extra for very uneven surfaces.']);
    }));
  }
  function tPaint(box) {
    var out = res(box);
    var A = num({ placeholder: 'Total wall & ceiling area', step: 'any', value: '500' });
    var D = num({ placeholder: 'Number of doors', step: '1', value: '2' }), W = num({ placeholder: 'Number of windows', step: '1', value: '2' });
    var coats = selOf([[1, '1 coat'], [2, '2 coats'], [3, '3 coats']], '2');
    var cov = num({ placeholder: 'Paint coverage', step: 'any', value: '120' });
    var prim = selOf([['yes', 'Yes \u2014 one coat of primer'], ['no', 'No primer']], 'yes');
    var pcov = num({ placeholder: 'Primer coverage', step: 'any', value: '100' });
    box.appendChild(field('Total area to paint (ft\u00B2)', A)); box.appendChild(field('Doors (21 ft\u00B2 deducted each)', D)); box.appendChild(field('Windows (12 ft\u00B2 deducted each)', W));
    box.appendChild(field('Paint coats', coats)); box.appendChild(field('Paint coverage (ft\u00B2 per litre, per coat)', cov));
    box.appendChild(field('Primer?', prim)); box.appendChild(field('Primer coverage (ft\u00B2 per litre)', pcov));
    box.appendChild(btn('Calculate paint', function () {
      var a = parseFloat(A.value), cv = parseFloat(cov.value), pc = parseFloat(pcov.value);
      if (!(a > 0 && cv > 0)) { out.textContent = 'Please enter the area and paint coverage.'; return; }
      var r = TV.civil.paint(a, parseInt(D.value) || 0, parseInt(W.value) || 0, parseInt(coats.value), cv, pc > 0 ? pc : 100, prim.value === 'yes');
      var arr = ['Paintable area after doors & windows: ' + r.net.toFixed(0) + ' ft\u00B2', 'Paint needed: ' + r.paintL.toFixed(1) + ' litres for ' + coats.value + ' coat(s)'];
      if (prim.value === 'yes') arr.push('Primer needed: ' + r.primerL.toFixed(1) + ' litres (1 coat)');
      arr.push('Tip: coverage varies by brand and surface \u2014 check the tin and buy 5\u201310% extra.');
      lines(out, arr);
    }));
  }
  function tMortar(box) {
    var out = res(box);
    var V = num({ placeholder: 'Wet mortar volume', step: 'any', value: '1' });
    var unit = selOf([['m3', 'm\u00B3'], ['ft3', 'ft\u00B3']], 'm3');
    var mix = selOf([['1:2', '1 : 2'], ['1:3', '1 : 3'], ['1:4', '1 : 4'], ['1:5', '1 : 5'], ['1:6', '1 : 6']], '1:4');
    box.appendChild(field('Wet mortar volume needed', V)); box.appendChild(field('Volume unit', unit)); box.appendChild(field('Mix (cement : sand)', mix));
    box.appendChild(btn('Calculate mortar materials', function () {
      var v = parseFloat(V.value); if (!(v > 0)) { out.textContent = 'Please enter the mortar volume.'; return; }
      var wet = unit.value === 'ft3' ? v / TV.civil.FT3 : v, p = mix.value.split(':').map(Number), r = TV.civil.mortar(wet, p[0], p[1]);
      lines(out, ['Dry mortar volume: ' + r.dryM3.toFixed(3) + ' m\u00B3 (dry = wet \u00D7 1.30, for voids & shrinkage)', 'Cement: ' + r.bags.toFixed(2) + ' bags (' + Math.ceil(r.bags) + ' bags rounded up) \u00B7 ' + r.cementKg.toFixed(0) + ' kg', 'Sand: ' + r.sandM3.toFixed(3) + ' m\u00B3 (' + r.sandFt3.toFixed(1) + ' ft\u00B3)']);
    }));
  }
  function tSlabEst(box) {
    var out = res(box);
    var L = num({ placeholder: 'Slab length', step: 'any', value: '20' }), W = num({ placeholder: 'Slab width', step: 'any', value: '15' }), T = num({ placeholder: 'Slab thickness', step: 'any', value: '5' });
    var grade = selOf([['1:3:6', 'M10 (1 : 3 : 6)'], ['1:2:4', 'M15 (1 : 2 : 4)'], ['1:1.5:3', 'M20 (1 : 1.5 : 3)'], ['1:1:2', 'M25 (1 : 1 : 2)']], '1:1.5:3');
    var steel = num({ placeholder: 'Steel % of concrete volume', step: 'any', value: '1' });
    box.appendChild(field('Slab length (ft)', L)); box.appendChild(field('Slab width (ft)', W)); box.appendChild(field('Slab thickness (inches)', T));
    box.appendChild(field('Concrete grade', grade)); box.appendChild(field('Steel (% of concrete volume \u2014 slabs are usually 0.8\u20131.2%)', steel));
    box.appendChild(btn('Estimate slab materials', function () {
      var l = parseFloat(L.value), w = parseFloat(W.value), t = parseFloat(T.value), sp = parseFloat(steel.value);
      if (!(l > 0 && w > 0 && t > 0)) { out.textContent = 'Please fill in length, width and thickness.'; return; }
      var p = grade.value.split(':').map(Number), r = TV.civil.slab(l, w, t, p[0], p[1], p[2], sp > 0 ? sp : 0);
      lines(out, ['Wet concrete: ' + r.wetM3.toFixed(2) + ' m\u00B3 (' + (r.wetM3 * TV.civil.FT3).toFixed(1) + ' ft\u00B3) \u00B7 Dry volume: ' + r.dryM3.toFixed(2) + ' m\u00B3 (\u00D7 1.54)', 'Cement: ' + r.bags.toFixed(1) + ' bags (' + Math.ceil(r.bags) + ' bags rounded up)', 'Sand: ' + r.sandM3.toFixed(2) + ' m\u00B3 (' + (r.sandM3 * TV.civil.FT3).toFixed(1) + ' ft\u00B3) \u00B7 Aggregate: ' + r.aggM3.toFixed(2) + ' m\u00B3 (' + (r.aggM3 * TV.civil.FT3).toFixed(1) + ' ft\u00B3)', 'Steel (at ' + (sp > 0 ? sp : 0) + '% of concrete volume): about ' + r.steelKg.toFixed(0) + ' kg (' + (r.steelKg / 1000).toFixed(2) + ' tonnes)', 'Note: estimate only \u2014 your structural engineer\u2019s bar bending schedule is final. M30 and above are design mixes; enter the ratio from your mix design.']);
    }));
  }
  function tFooting(box) {
    var out = res(box);
    var shape = selOf([['rect', 'Rectangular footing'], ['trap', 'Trapezoidal (sloped) footing'], ['column', 'Column']], 'rect');
    var cnt = num({ placeholder: 'How many', step: '1', value: '1' });
    var grade = selOf([[4.44, 'M10'], [6.34, 'M15'], [8.06, 'M20'], [11.09, 'M25']], '8.06');
    var rL = num({ step: 'any', value: '5' }), rW = num({ step: 'any', value: '5' }), rD = num({ step: 'any', value: '1.5' });
    var bL = num({ step: 'any', value: '5' }), bW = num({ step: 'any', value: '5' }), tL = num({ step: 'any', value: '2' }), tW = num({ step: 'any', value: '2' }), baseT = num({ step: 'any', value: '0.5' }), slopeH = num({ step: 'any', value: '1' });
    var cB = num({ step: 'any', value: '12' }), cD = num({ step: 'any', value: '12' }), cH = num({ step: 'any', value: '10' });
    var gRect = [field('Length (ft)', rL), field('Width (ft)', rW), field('Depth (ft)', rD)];
    var gTrap = [field('Bottom length (ft)', bL), field('Bottom width (ft)', bW), field('Top length (ft)', tL), field('Top width (ft)', tW), field('Base slab thickness (ft)', baseT), field('Sloped part height (ft)', slopeH)];
    var gCol = [field('Column width (inches)', cB), field('Column depth (inches)', cD), field('Column height (ft)', cH)];
    function show() {
      var v = shape.value;
      gRect.forEach(function (f) { f.style.display = v === 'rect' ? '' : 'none'; });
      gTrap.forEach(function (f) { f.style.display = v === 'trap' ? '' : 'none'; });
      gCol.forEach(function (f) { f.style.display = v === 'column' ? '' : 'none'; });
    }
    shape.addEventListener('change', show);
    box.appendChild(field('Shape', shape));
    gRect.concat(gTrap, gCol).forEach(function (f) { box.appendChild(f); });
    box.appendChild(field('Number of pieces', cnt)); box.appendChild(field('Concrete grade (for cement bags)', grade));
    show();
    box.appendChild(btn('Calculate concrete', function () {
      var n = parseInt(cnt.value) || 1, one = 0, v = shape.value;
      if (v === 'rect') one = TV.civil.footingRectFt3(parseFloat(rL.value) || 0, parseFloat(rW.value) || 0, parseFloat(rD.value) || 0);
      else if (v === 'trap') one = TV.civil.footingTrapFt3(parseFloat(bL.value) || 0, parseFloat(bW.value) || 0, parseFloat(baseT.value) || 0, parseFloat(tL.value) || 0, parseFloat(tW.value) || 0, parseFloat(slopeH.value) || 0);
      else one = TV.civil.columnFt3(parseFloat(cB.value) || 0, parseFloat(cD.value) || 0, parseFloat(cH.value) || 0);
      if (!(one > 0)) { out.textContent = 'Please fill in the sizes for the chosen shape.'; return; }
      var tot = one * n, m3 = tot / TV.civil.FT3, bags = m3 * parseFloat(grade.value);
      lines(out, ['Concrete per piece: ' + one.toFixed(2) + ' ft\u00B3', 'Total for ' + n + ' piece(s): ' + tot.toFixed(2) + ' ft\u00B3 = ' + m3.toFixed(3) + ' m\u00B3', 'Cement: about ' + bags.toFixed(1) + ' bags (' + Math.ceil(bags) + ' bags rounded up)', 'Tip: add 5\u201310% extra for wastage and uneven excavation.']);
    }));
  }
  function tExcavation(box) {
    var out = res(box);
    var L = num({ placeholder: 'Length', step: 'any', value: '30' }), W = num({ placeholder: 'Width', step: 'any', value: '20' }), D = num({ placeholder: 'Depth', step: 'any', value: '5' });
    var soil = selOf([[1.15, 'Sand (\u00D7 1.15 loose)'], [1.25, 'Ordinary soil (\u00D7 1.25 loose)'], [1.30, 'Clay (\u00D7 1.30 loose)'], [1.50, 'Rock (\u00D7 1.50 loose)']], '1.25');
    var truck = num({ placeholder: 'Truck capacity', step: 'any', value: '10' });
    box.appendChild(field('Pit / trench length (ft)', L)); box.appendChild(field('Width (ft)', W)); box.appendChild(field('Depth (ft)', D));
    box.appendChild(field('Soil type (bulking when dug out)', soil)); box.appendChild(field('Truck capacity (m\u00B3) \u2014 for load count', truck));
    box.appendChild(btn('Calculate excavation', function () {
      var l = parseFloat(L.value), w = parseFloat(W.value), d = parseFloat(D.value);
      if (!(l > 0 && w > 0 && d > 0)) { out.textContent = 'Please fill in length, width and depth.'; return; }
      var r = TV.civil.excavation(l, w, d, parseFloat(soil.value)), tc = parseFloat(truck.value);
      var arr = ['Earth to dig (in ground): ' + r.bankFt3.toFixed(0) + ' ft\u00B3 = ' + r.bankM3.toFixed(2) + ' m\u00B3', 'Loose earth after digging (bulked): ' + r.looseM3.toFixed(2) + ' m\u00B3'];
      if (tc > 0) arr.push('Truck loads to remove it: ' + Math.ceil(r.looseM3 / tc) + ' loads of ' + tc + ' m\u00B3');
      arr.push('Note: dug-out earth always takes more space than it did in the ground \u2014 that is the bulking factor above.');
      lines(out, arr);
    }));
  }
  function tFormwork(box) {
    var out = res(box);
    var el = selOf([['slab', 'Slab'], ['beam', 'Beam'], ['column', 'Column'], ['footing', 'Footing']], 'slab');
    var cnt = num({ placeholder: 'How many', step: '1', value: '1' });
    var sL = num({ step: 'any', value: '20' }), sW = num({ step: 'any', value: '15' }), sT = num({ step: 'any', value: '5' });
    var bLen = num({ step: 'any', value: '20' }), bWid = num({ step: 'any', value: '12' }), bDep = num({ step: 'any', value: '18' });
    var cWid = num({ step: 'any', value: '12' }), cDep = num({ step: 'any', value: '12' }), cH = num({ step: 'any', value: '10' });
    var fL = num({ step: 'any', value: '5' }), fW = num({ step: 'any', value: '5' }), fD = num({ step: 'any', value: '1.5' });
    var gSlab = [field('Slab length (ft)', sL), field('Slab width (ft)', sW), field('Slab thickness (inches)', sT)];
    var gBeam = [field('Beam length (ft)', bLen), field('Beam width (inches)', bWid), field('Beam depth (inches)', bDep)];
    var gCol = [field('Column width (inches)', cWid), field('Column depth (inches)', cDep), field('Column height (ft)', cH)];
    var gFoot = [field('Footing length (ft)', fL), field('Footing width (ft)', fW), field('Footing depth (ft)', fD)];
    function show() {
      var v = el.value;
      gSlab.forEach(function (f) { f.style.display = v === 'slab' ? '' : 'none'; });
      gBeam.forEach(function (f) { f.style.display = v === 'beam' ? '' : 'none'; });
      gCol.forEach(function (f) { f.style.display = v === 'column' ? '' : 'none'; });
      gFoot.forEach(function (f) { f.style.display = v === 'footing' ? '' : 'none'; });
    }
    el.addEventListener('change', show);
    box.appendChild(field('Element', el));
    gSlab.concat(gBeam, gCol, gFoot).forEach(function (f) { box.appendChild(f); });
    box.appendChild(field('Number of pieces', cnt));
    show();
    box.appendChild(btn('Calculate shuttering area', function () {
      var n = parseInt(cnt.value) || 1, v = el.value, one = 0;
      if (v === 'slab') one = TV.civil.formwork('slab', parseFloat(sL.value) || 0, parseFloat(sW.value) || 0, parseFloat(sT.value) || 0);
      else if (v === 'beam') one = TV.civil.formwork('beam', parseFloat(bLen.value) || 0, parseFloat(bWid.value) || 0, parseFloat(bDep.value) || 0);
      else if (v === 'column') one = TV.civil.formwork('column', parseFloat(cWid.value) || 0, parseFloat(cDep.value) || 0, parseFloat(cH.value) || 0);
      else one = TV.civil.formwork('footing', parseFloat(fL.value) || 0, parseFloat(fW.value) || 0, parseFloat(fD.value) || 0);
      if (!(one > 0)) { out.textContent = 'Please fill in the sizes for the chosen element.'; return; }
      var tot = one * n;
      lines(out, ['Shuttering (contact) area per piece: ' + one.toFixed(1) + ' ft\u00B2', 'Total for ' + n + ' piece(s): ' + tot.toFixed(1) + ' ft\u00B2 = ' + (tot * TV.civil.M2).toFixed(2) + ' m\u00B2', 'Plywood sheets (8 \u00D7 4 ft = 32 ft\u00B2): about ' + Math.ceil(tot / 32) + ' sheets if bought new', 'Note: sheets are normally reused several times \u2014 buy for one floor at a time, not the whole building.']);
    }));
  }
  function tTank(box) {
    var out = res(box);
    var shape = selOf([['rect', 'Rectangular tank'], ['cyl', 'Round (cylindrical) tank']], 'rect');
    var unit = selOf([['ft', 'Feet'], ['m', 'Metres']], 'ft');
    var L = num({ step: 'any', value: '6' }), W = num({ step: 'any', value: '4' }), HR = num({ step: 'any', value: '4' }), DIA = num({ step: 'any', value: '4' }), HC = num({ step: 'any', value: '4' });
    var gRect = [field('Length', L), field('Width', W), field('Water depth (height)', HR)];
    var gCyl = [field('Diameter', DIA), field('Water depth (height)', HC)];
    function show() {
      var v = shape.value;
      gRect.forEach(function (f) { f.style.display = v === 'rect' ? '' : 'none'; });
      gCyl.forEach(function (f) { f.style.display = v === 'cyl' ? '' : 'none'; });
    }
    shape.addEventListener('change', show);
    var P = num({ placeholder: 'People (optional)', step: '1' }), PP = num({ placeholder: 'Litres per person per day', step: 'any', value: '135' });
    box.appendChild(field('Tank shape', shape)); box.appendChild(field('Size unit', unit));
    gRect.concat(gCyl).forEach(function (f) { box.appendChild(f); });
    box.appendChild(field('People using it (optional \u2014 for days of storage)', P)); box.appendChild(field('Use per person (litres/day, 135 is the common standard)', PP));
    show();
    box.appendChild(btn('Calculate capacity', function () {
      var lit = shape.value === 'cyl'
        ? TV.civil.tankLitres('cyl', parseFloat(DIA.value) || 0, parseFloat(HC.value) || 0, 0, unit.value)
        : TV.civil.tankLitres('rect', parseFloat(L.value) || 0, parseFloat(W.value) || 0, parseFloat(HR.value) || 0, unit.value);
      if (!(lit > 0)) { out.textContent = 'Please fill in the tank sizes.'; return; }
      var arr = ['Capacity: ' + Math.round(lit).toLocaleString('en-US') + ' litres', 'That is ' + (lit / 3.78541).toFixed(0) + ' US gallons \u00B7 ' + (lit / 4.54609).toFixed(0) + ' UK gallons'];
      var p = parseInt(P.value) || 0, pp = parseFloat(PP.value) || 135;
      if (p > 0) arr.push('For ' + p + ' people at ' + pp + ' L/day: about ' + (lit / (p * pp)).toFixed(1) + ' days of storage');
      arr.push('Tip: measure the inside of the tank, and keep a little freeboard at the top.');
      lines(out, arr);
    }));
  }
  function tAcSize(box) {
    var out = res(box);
    var L = num({ step: 'any', value: '12' }), W = num({ step: 'any', value: '15' }), H = num({ step: 'any', value: '10' });
    var unit = selOf([['ft', 'Feet'], ['m', 'Metres']], 'ft');
    var clim = selOf([['hot', 'Hot \u2014 India / Gulf summer'], ['veryhot', 'Very hot \u2014 desert, west-facing glass'], ['moderate', 'Moderate \u2014 mild climate']], 'hot');
    var sun = selOf([['normal', 'Normal'], ['sunny', 'Sunny \u2014 big windows, afternoon sun'], ['shaded', 'Shaded \u2014 little direct sun']], 'normal');
    var P = num({ step: '1', value: '2' });
    var kit = selOf([['no', 'No'], ['yes', 'Yes \u2014 it is a kitchen']], 'no');
    var top = selOf([['no', 'No'], ['yes', 'Yes \u2014 roof directly above']], 'no');
    box.appendChild(field('Room length', L)); box.appendChild(field('Room width', W)); box.appendChild(field('Ceiling height', H));
    box.appendChild(field('Size unit', unit)); box.appendChild(field('Climate', clim)); box.appendChild(field('Sun on the room', sun));
    box.appendChild(field('People usually in the room', P)); box.appendChild(field('Kitchen?', kit)); box.appendChild(field('Top floor?', top));
    box.appendChild(btn('Calculate AC size', function () {
      var l = parseFloat(L.value), w = parseFloat(W.value), hgt = parseFloat(H.value);
      if (!(l > 0 && w > 0 && hgt > 0)) { out.textContent = 'Please enter the room length, width and ceiling height.'; return; }
      var f = unit.value === 'm' ? 3.28084 : 1;
      var area = l * w * f * f, ceil = hgt * f, people = parseInt(P.value) || 0;
      var btu = TV.mech.acBtu(area, ceil, clim.value, sun.value, people, kit.value === 'yes', top.value === 'yes');
      var tons = btu / 12000, kw = btu / 3412;
      var arr = ['Cooling load: about ' + Math.round(btu).toLocaleString('en-US') + ' BTU/h \u2014 ' + tons.toFixed(2) + ' tons (' + kw.toFixed(1) + ' kW of cooling)',
        'Room area: ' + (unit.value === 'm' ? (l * w).toFixed(1) + ' m\u00B2' : (l * w).toFixed(0) + ' ft\u00B2') + ' \u2014 about ' + Math.round(btu / area) + ' BTU per ft\u00B2 for your answers'];
      var S = TV.mech.AC_SIZES, rec = null;
      for (var i = 0; i < S.length; i++) if (S[i] >= btu) { rec = S[i]; break; }
      if (rec) arr.push('Recommended unit: ' + rec.toLocaleString('en-US') + ' BTU (' + (rec / 12000).toFixed(2).replace(/0$/, '') + ' ton) split AC \u2014 the smallest standard size that covers the load' + (btu < 9000 ? ' (9,000 BTU is the smallest common split size)' : ''));
      else arr.push('Over 60,000 BTU (5 tons) \u2014 this space needs more than one unit or a ducted / VRF system, sized by an HVAC engineer.');
      arr.push('Tip: an inverter AC one size up still sips power at part load, but gross oversizing short-cycles and leaves the room clammy \u2014 stay close to the recommended size.');
      lines(out, arr);
    }));
  }
  function tConduitFill(box) {
    var out = res(box);
    var unit = selOf([['mm', 'mm'], ['in', 'inches']], 'mm');
    var counts = [], ods = [];
    var defs = [[3, '10'], [0, ''], [0, '']];
    for (var g = 0; g < 3; g++) {
      counts.push(num({ step: '1', value: String(defs[g][0]) }));
      ods.push(num({ step: 'any', value: defs[g][1], placeholder: 'e.g. 5.9' }));
    }
    box.appendChild(field('Cable diameter unit', unit));
    for (var k = 0; k < 3; k++) {
      box.appendChild(field('Cables \u2014 group ' + (k + 1) + ': how many', counts[k]));
      box.appendChild(field('Group ' + (k + 1) + ': outside diameter of ONE cable', ods[k]));
    }
    box.appendChild(btn('Calculate conduit size', function () {
      var n = 0, area = 0, u = unit.value === 'in' ? 25.4 : 1;
      for (var i = 0; i < 3; i++) {
        var c = parseInt(counts[i].value) || 0, d = parseFloat(ods[i].value) || 0;
        if (c > 0 && d > 0) { n += c; area += c * Math.PI * Math.pow(d * u, 2) / 4; }
      }
      if (!(n > 0 && area > 0)) { out.textContent = 'Enter at least one group: how many cables and the outside diameter of one cable.'; return; }
      var r = TV.mech.conduitFor(area, n);
      var arr = [n + ' cable' + (n > 1 ? 's' : '') + ', total cable area ' + area.toFixed(1) + ' mm\u00B2 (' + (area / 645.16).toFixed(3) + ' in\u00B2). Fill limit for ' + n + ' cable' + (n > 1 ? 's' : '') + ': ' + Math.round(r.ratio * 100) + '% of the conduit bore',
        'Bore needed: ' + r.reqIdMm.toFixed(1) + ' mm (' + (r.reqIdMm / 25.4).toFixed(2) + ' in)'];
      if (r.label) {
        var fillAt = area / (Math.PI * Math.pow(r.idMm, 2) / 4) * 100;
        arr.push('Recommended conduit: ' + r.label + ' in EMT \u2014 bore ' + r.idMm.toFixed(1) + ' mm (' + (r.idMm / 25.4).toFixed(3) + ' in), actual fill ' + fillAt.toFixed(1) + '%');
      } else arr.push('Bigger than a 4 in EMT bore \u2014 split the cables across two conduits or use cable tray / trunking.');
      arr.push('Leave pulling room: long runs and bends need more space than the bare fill limit \u2014 when in doubt, go one size up.');
      lines(out, arr);
      var rows = [], lo = Math.max(0, r.idx - 1), hi = Math.min(TV.mech.EMT.length - 1, r.idx + 2);
      for (var j = lo; j <= hi; j++) {
        var e = TV.mech.EMT[j], idM = e[1] * 25.4, maxA = Math.PI * Math.pow(idM, 2) / 4 * r.ratio;
        rows.push([(r.label === e[0] ? '\u2605 ' : '') + e[0] + ' in EMT', idM.toFixed(1) + ' mm', maxA.toFixed(0) + ' mm\u00B2', area <= maxA ? '\u2713 fits' : '\u2717 too full']);
      }
      out.appendChild(h('p', null, 'Nearby EMT sizes at the ' + Math.round(r.ratio * 100) + '% fill limit (\u2605 = recommended):'));
      tblRes(out, ['Conduit', 'Bore', 'Max cable area', 'Your cables'], rows);
      out.appendChild(h('p', null, 'Basis: NEC Chapter 9 style fill limits \u2014 53% for 1 cable, 31% for 2, 40% for 3 or more \u2014 and published EMT inside diameters. Cable diameters are the overall outside diameter including insulation.'));
    }));
  }
  function tDuctSize(box) {
    var out = res(box);
    var Q = num({ step: 'any', value: '1000' });
    var qU = selOf([['cfm', 'CFM'], ['m3h', 'm\u00B3/h'], ['ls', 'L/s']], 'cfm');
    var method = selOf([['fric', 'Friction rate \u2014 equal friction'], ['vel', 'Velocity']], 'fric');
    var FR = num({ step: 'any', value: '0.1' }), VE = num({ step: 'any', value: '1200' });
    var frU = selOf([['inwg', 'in. wg / 100 ft'], ['pam', 'Pa / m']], 'inwg');
    var veU = selOf([['fpm', 'FPM (ft/min)'], ['ms', 'm/s']], 'fpm');
    var RS = num({ step: 'any', value: '12' });
    var rsU = selOf([['in', 'inches'], ['mm', 'mm']], 'in');
    var gF = field('Friction rate', FR), gFU = field('Friction unit', frU);
    var gV = field('Design velocity', VE), gVU = field('Velocity unit', veU);
    function show() {
      var f = method.value === 'fric';
      gF.style.display = f ? '' : 'none'; gFU.style.display = f ? '' : 'none';
      gV.style.display = f ? 'none' : ''; gVU.style.display = f ? 'none' : '';
    }
    method.addEventListener('change', show);
    box.appendChild(field('Airflow', Q)); box.appendChild(field('Airflow unit', qU));
    box.appendChild(field('Sizing method', method));
    [gF, gFU, gV, gVU].forEach(function (x) { box.appendChild(x); });
    box.appendChild(field('Rectangular duct \u2014 one side you want to use', RS)); box.appendChild(field('Side unit', rsU));
    show();
    box.appendChild(btn('Calculate duct size', function () {
      var q = parseFloat(Q.value);
      if (!(q > 0)) { out.textContent = 'Please enter the airflow.'; return; }
      var qs = qU.value === 'cfm' ? q * 0.000471947 : qU.value === 'm3h' ? q / 3600 : q / 1000;
      var dEx;
      if (method.value === 'fric') {
        var fr = parseFloat(FR.value);
        if (!(fr > 0)) { out.textContent = 'Please enter the friction rate.'; return; }
        dEx = TV.mech.ductDiaFric(qs, frU.value === 'inwg' ? fr * 8.1722 : fr);
      } else {
        var vv = parseFloat(VE.value);
        if (!(vv > 0)) { out.textContent = 'Please enter the design velocity.'; return; }
        dEx = TV.mech.ductDiaVel(qs, veU.value === 'fpm' ? vv * 0.00508 : vv);
      }
      var IN = 0.0254, dIn = dEx / IN, vEx = TV.mech.ductVel(qs, dEx), pEx = TV.mech.ductPaPerM(qs, dEx);
      var arr = ['Round duct needed: ' + dIn.toFixed(1) + ' in \u00D8 (' + (dEx * 1000).toFixed(0) + ' mm) \u2014 velocity ' + Math.round(vEx / 0.00508) + ' FPM (' + vEx.toFixed(2) + ' m/s), friction ' + (pEx / 8.1722).toFixed(3) + ' in. wg/100 ft (' + pEx.toFixed(2) + ' Pa/m)'];
      var STD = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50, 54, 60], std = null;
      for (var i = 0; i < STD.length; i++) if (STD[i] >= dIn - 1e-9) { std = STD[i]; break; }
      if (std) {
        var dS = std * IN, vS = TV.mech.ductVel(qs, dS), pS = TV.mech.ductPaPerM(qs, dS);
        arr.push('Fit the standard ' + std + ' in round duct: velocity ' + Math.round(vS / 0.00508) + ' FPM (' + vS.toFixed(2) + ' m/s), friction ' + (pS / 8.1722).toFixed(3) + ' in. wg/100 ft (' + pS.toFixed(2) + ' Pa/m)');
      }
      var side = parseFloat(RS.value);
      if (side > 0) {
        var aIn = rsU.value === 'mm' ? side / 25.4 : side, aM = aIn * IN;
        var bIn = TV.mech.rectOther(dEx, aM) / IN, bUp = Math.ceil(bIn - 1e-9);
        var deIn = TV.mech.huebscher(aM, bUp * IN) / IN, vR = qs / (aM * bUp * IN);
        var aTxt = aIn % 1 ? aIn.toFixed(1) : String(aIn);
        arr.push('Rectangular with a ' + aTxt + ' in side: the other side works out to ' + bIn.toFixed(1) + ' in \u2014 use ' + aTxt + ' \u00D7 ' + bUp + ' in (equivalent \u00D8 ' + deIn.toFixed(1) + ' in, velocity ' + Math.round(vR / 0.00508) + ' FPM)');
      }
      lines(out, arr);
      var rows = [], sides = [6, 8, 10, 12, 14, 16, 18, 20, 24];
      for (var k = 0; k < sides.length && rows.length < 6; k++) {
        var sIn = sides[k], bE = TV.mech.rectOther(dEx, sIn * IN) / IN;
        if (bE < sIn * 0.95 || bE > 4 * sIn) continue;
        var bU2 = Math.ceil(bE - 1e-9), de2 = TV.mech.huebscher(sIn * IN, bU2 * IN) / IN, v2 = qs / (sIn * IN * bU2 * IN);
        rows.push([sIn + ' in', bU2 + ' in', de2.toFixed(1) + ' in', Math.round(v2 / 0.00508) + ' FPM']);
      }
      if (rows.length) { out.appendChild(h('p', null, 'Standard rectangular options for the same duty:')); tblRes(out, ['One side', 'Other side', 'Equiv. \u00D8', 'Velocity'], rows); }
      out.appendChild(h('p', null, 'Basis: Darcy\u2013Weisbach friction with the Colebrook factor for galvanised steel (roughness 0.0003 ft) at standard air density; rectangular equivalents by the Huebscher equation.'));
    }));
  }
  function tPipeSize(box) {
    var out = res(box);
    var Q = num({ step: 'any', value: '100' });
    var qU = selOf([['gpm', 'US gallons / minute (GPM)'], ['ls', 'L/s'], ['m3h', 'm\u00B3/h']], 'gpm');
    var VE = num({ step: 'any', value: '5' });
    var veU = selOf([['fts', 'ft/s'], ['ms', 'm/s']], 'fts');
    var C = selOf([['150', '150 \u2014 plastic / copper (smooth)'], ['140', '140 \u2014 new steel'], ['130', '130 \u2014 steel, a few years old'], ['100', '100 \u2014 old / rough pipe']], '140');
    box.appendChild(field('Flow rate', Q)); box.appendChild(field('Flow unit', qU));
    box.appendChild(field('Design velocity', VE)); box.appendChild(field('Velocity unit', veU));
    box.appendChild(field('Pipe roughness \u2014 Hazen-Williams C', C));
    box.appendChild(btn('Calculate pipe size', function () {
      var q = parseFloat(Q.value), vv = parseFloat(VE.value);
      if (!(q > 0)) { out.textContent = 'Please enter the flow rate.'; return; }
      if (!(vv > 0)) { out.textContent = 'Please enter the design velocity.'; return; }
      var qs = qU.value === 'gpm' ? q * 6.30902e-5 : qU.value === 'ls' ? q / 1000 : q / 3600;
      var vD = veU.value === 'fts' ? vv * 0.3048 : vv, c = parseFloat(C.value);
      var IN = 0.0254, dReq = TV.mech.pipeDiaVel(qs, vD), dIn = dReq / IN;
      var arr = ['Bore needed at ' + (vD / 0.3048).toFixed(1) + ' ft/s (' + vD.toFixed(2) + ' m/s): ' + dIn.toFixed(2) + ' in (' + (dReq * 1000).toFixed(0) + ' mm) internal diameter'];
      var S = TV.mech.SCH40, rec = -1;
      for (var i = 0; i < S.length; i++) if (S[i][2] >= dIn - 1e-9) { rec = i; break; }
      if (rec < 0) { arr.push('That is bigger than an 8 in Schedule 40 bore \u2014 the table below shows the largest standard size.'); rec = S.length - 1; }
      function rowFor(idx) {
        var r = S[idx], idM = r[2] * IN;
        return { label: r[0], dn: r[1], idIn: r[2], v: TV.mech.pipeVel(qs, idM), hf: TV.mech.hazen(qs, idM, c) };
      }
      var R = rowFor(rec);
      arr.push('Recommended: ' + R.label + ' in (DN ' + R.dn + ') Schedule 40 \u2014 bore ' + R.idIn + ' in (' + (R.idIn * 25.4).toFixed(1) + ' mm)');
      arr.push('Actual velocity: ' + (R.v / 0.3048).toFixed(2) + ' ft/s (' + R.v.toFixed(2) + ' m/s)');
      arr.push('Pressure drop at C = ' + c + ': ' + (R.hf * 100).toFixed(2) + ' ft of head per 100 ft (' + (R.hf * 100 * 0.43353).toFixed(2) + ' psi/100 ft) \u00B7 ' + (R.hf * 100).toFixed(2) + ' m per 100 m (' + (R.hf * 100 * 9.80665).toFixed(1) + ' kPa/100 m)');
      arr.push('Usual design range is 4\u201310 ft/s (1.2\u20133 m/s): slower is quieter and wastes less pressure; faster saves pipe size but costs pressure and can get noisy.');
      lines(out, arr);
      var rows = [], lo = Math.max(0, rec - 1), hi = Math.min(S.length - 1, rec + 2);
      for (var j = lo; j <= hi; j++) {
        var r2 = rowFor(j);
        rows.push([(j === rec ? '\u2605 ' : '') + r2.label + ' in (DN ' + r2.dn + ')', r2.idIn + ' in (' + (r2.idIn * 25.4).toFixed(1) + ' mm)', (r2.v / 0.3048).toFixed(2) + ' ft/s', (r2.hf * 100).toFixed(2) + ' ft']);
      }
      out.appendChild(h('p', null, 'Nearby Schedule 40 sizes (\u2605 = recommended):'));
      tblRes(out, ['Pipe size', 'Bore (ID)', 'Velocity', 'Head loss / 100 ft'], rows);
    }));
  }
  function tStaircase(box) {
    var out = res(box);
    var H = num({ placeholder: 'Floor to floor height', step: 'any', value: '10' });
    var R = num({ placeholder: 'Riser you want', step: 'any', value: '7' }), T = num({ placeholder: 'Tread (going)', step: 'any', value: '10' });
    box.appendChild(field('Total height, floor to floor (ft)', H)); box.appendChild(field('Wanted riser height (inches) \u2014 6 to 7.5 is comfortable', R)); box.appendChild(field('Tread / going (inches) \u2014 10 to 12 is comfortable', T));
    box.appendChild(btn('Calculate staircase', function () {
      var hft = parseFloat(H.value), ri = parseFloat(R.value), tr = parseFloat(T.value);
      if (!(hft > 0 && ri > 0 && tr > 0)) { out.textContent = 'Please fill in all three values.'; return; }
      var r = TV.civil.staircase(hft * 12, ri, tr);
      lines(out, ['Risers needed: ' + r.risers + ' \u00B7 Actual riser: ' + r.actualRiser.toFixed(2) + ' in (' + (r.actualRiser * 25.4).toFixed(0) + ' mm)', 'Treads (steps you stand on): ' + r.treads, 'Total run (going length): ' + r.runIn.toFixed(0) + ' in = ' + (r.runIn / 12).toFixed(2) + ' ft', 'Stair angle: ' + r.angleDeg.toFixed(1) + '\u00B0 (30\u201337\u00B0 is comfortable)', 'Comfort check 2R + T = ' + r.twoRT.toFixed(1) + ' in (' + (r.twoRT * 25.4).toFixed(0) + ' mm) \u2014 between 23.6 and 25.6 in (600\u2013650 mm) feels best', 'Approx. stringer / waist length: ' + (r.stringerIn / 12).toFixed(2) + ' ft', 'Note: one straight flight \u2014 with a landing, split the height into two flights and apply the same numbers to each.']);
    }));
  }
  function tBlocks(box) {
    var out = res(box);
    var L = num({ placeholder: 'Wall length', step: 'any', value: '10' }), H = num({ placeholder: 'Wall height', step: 'any', value: '10' });
    var bs = selOf([
      ['0.6,0.2,0.1', 'AAC block 600 \u00D7 200 \u00D7 100 mm'], ['0.6,0.2,0.15', 'AAC block 600 \u00D7 200 \u00D7 150 mm'], ['0.6,0.2,0.2', 'AAC block 600 \u00D7 200 \u00D7 200 mm'],
      ['0.4,0.2,0.2', 'Concrete block 400 \u00D7 200 \u00D7 200 mm'], ['0.4,0.2,0.1', 'Concrete block 400 \u00D7 200 \u00D7 100 mm'],
      ['0.4064,0.2032,0.2032', 'Concrete block 16 \u00D7 8 \u00D7 8 in'], ['0.4064,0.2032,0.1524', 'Concrete block 16 \u00D7 8 \u00D7 6 in'], ['0.4064,0.2032,0.1016', 'Concrete block 16 \u00D7 8 \u00D7 4 in']
    ], '0.6,0.2,0.1');
    var joint = selOf([['0.01', '10 mm \u2014 cement mortar joint'], ['0.003', '3 mm \u2014 thin-bed adhesive (AAC)']], '0.01');
    var mix = selOf([['1:4', '1 : 4'], ['1:6', '1 : 6']], '1:4');
    var waste = num({ placeholder: 'Wastage %', step: 'any', value: '5' });
    box.appendChild(field('Wall length (ft)', L)); box.appendChild(field('Wall height (ft)', H)); box.appendChild(field('Block size', bs));
    box.appendChild(field('Joint type', joint)); box.appendChild(field('Mortar mix (cement : sand) \u2014 for 10 mm joints', mix)); box.appendChild(field('Extra for wastage & cuts (%)', waste));
    box.appendChild(btn('Calculate blocks', function () {
      var l = parseFloat(L.value), ht = parseFloat(H.value); if (!(l > 0 && ht > 0)) { out.textContent = 'Please enter wall length and height.'; return; }
      var d = bs.value.split(',').map(Number), p = mix.value.split(':').map(Number), j = parseFloat(joint.value);
      var r = TV.civil.blocks(l * ht, d[0], d[1], d[2], j, p[0], p[1], parseFloat(waste.value) || 0);
      var arr = ['Blocks needed: ' + r.blocks.toLocaleString('en-US') + ' (exact count before wastage: ' + Math.ceil(r.raw) + ')'];
      if (j > 0.005) arr.push('Mortar (wet): ' + r.wetMortarM3.toFixed(3) + ' m\u00B3 \u00B7 Cement: ' + r.bags.toFixed(2) + ' bags \u00B7 Sand: ' + r.sandM3.toFixed(3) + ' m\u00B3 (' + r.sandFt3.toFixed(1) + ' ft\u00B3)');
      else arr.push('Thin-bed adhesive: about ' + (r.wetMortarM3 * 1000).toFixed(0) + ' litres \u2248 ' + r.adhesiveKg.toFixed(0) + ' kg of adhesive (follow the bag\u2019s coverage)');
      arr.push('Tip: deduct door and window openings from the wall area before you start.');
      lines(out, arr);
    }));
  }
  function tRebarSlab(box) {
    var out = res(box);
    var L = num({ placeholder: 'Slab length', step: 'any', value: '12' }), W = num({ placeholder: 'Slab width', step: 'any', value: '10' });
    var spM = num({ placeholder: 'Main bar spacing', step: 'any', value: '6' }), spD = num({ placeholder: 'Distribution bar spacing', step: 'any', value: '8' });
    var dias = [[6, '6 mm'], [8, '8 mm'], [10, '10 mm'], [12, '12 mm'], [16, '16 mm'], [20, '20 mm'], [25, '25 mm']];
    var dM = selOf(dias, '10'), dD = selOf(dias, '8');
    var cov = num({ placeholder: 'Concrete cover', step: 'any', value: '1.5' });
    box.appendChild(field('Slab length (ft)', L)); box.appendChild(field('Slab width (ft)', W));
    box.appendChild(field('Main bars \u2014 spacing (inches)', spM)); box.appendChild(field('Main bar diameter', dM));
    box.appendChild(field('Distribution bars \u2014 spacing (inches)', spD)); box.appendChild(field('Distribution bar diameter', dD));
    box.appendChild(field('Edge cover (inches)', cov));
    box.appendChild(btn('Calculate slab steel', function () {
      var l = parseFloat(L.value), w = parseFloat(W.value), sm = parseFloat(spM.value), sd = parseFloat(spD.value), cv = parseFloat(cov.value);
      if (!(l > 0 && w > 0 && sm > 0 && sd > 0)) { out.textContent = 'Please fill in slab size and both spacings.'; return; }
      var r = TV.civil.rebar(l, w, sm, sd, parseFloat(dM.value), parseFloat(dD.value), cv > 0 ? cv : 0);
      lines(out, ['Main bars: ' + r.nMain + ' bars \u00B7 total ' + r.lenMainM.toFixed(1) + ' m \u00B7 ' + r.kgMain.toFixed(1) + ' kg', 'Distribution bars: ' + r.nDist + ' bars \u00B7 total ' + r.lenDistM.toFixed(1) + ' m \u00B7 ' + r.kgDist.toFixed(1) + ' kg', 'Total steel: ' + r.totalKg.toFixed(1) + ' kg (' + (r.totalKg / 1000).toFixed(3) + ' tonnes)', 'Note: straight bars only \u2014 add extra for laps (about 50 \u00D7 bar diameter per lap), hooks and chairs as your drawing shows.']);
    }));
  }
  function tRoofing(box) {
    var out = res(box);
    var L = num({ placeholder: 'Roof length (along the eaves)', step: 'any', value: '40' }), S = num({ placeholder: 'Slope length (ridge to eaves)', step: 'any', value: '16' });
    var cov = selOf([[3.35, 'Profile sheet \u2014 1.02 m cover width'], [2.75, 'Corrugated sheet \u2014 0.84 m cover width'], [3.28, 'Tile-profile sheet \u2014 1.00 m cover width']], '3.35');
    var sl = selOf([[8, '8 ft'], [10, '10 ft'], [12, '12 ft'], [14, '14 ft'], [16, '16 ft']], '10');
    box.appendChild(field('Roof length (ft)', L)); box.appendChild(field('Slope length, ridge to eaves (ft)', S));
    box.appendChild(field('Sheet type', cov)); box.appendChild(field('Sheet length', sl));
    box.appendChild(btn('Calculate sheets', function () {
      var l = parseFloat(L.value), s = parseFloat(S.value); if (!(l > 0 && s > 0)) { out.textContent = 'Please enter roof length and slope length.'; return; }
      var r = TV.civil.roofing(l, s, parseFloat(cov.value), parseFloat(sl.value), 0.5);
      lines(out, ['Sheets across: ' + r.across + ' \u00B7 Rows up the slope: ' + r.rows, 'Total sheets: ' + r.total + ' sheets of ' + sl.value + ' ft', 'Roof slope area: ' + r.areaFt2.toFixed(0) + ' ft\u00B2 (one side \u2014 double it for a two-side gable roof)', 'Note: includes a 6-inch end overlap between rows and standard side laps in the cover width. Add ridge caps equal to the roof length.']);
    }));
  }

  /* ---------- dispatch ---------- */
  /* ---------- everyday life + homemakers tools ---------- */
  function hSel(pairs, val) {
    var s = h('select');
    pairs.forEach(function (p) { s.appendChild(h('option', { value: p[0] }, p[1])); });
    if (val != null) s.value = val;
    return s;
  }
  function hLoad(key, fb) { try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fb : v; } catch (e) { return fb; } }
  function hSave(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} }
  function hToday() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function hCSV(name, rows) {
    var csv = rows.map(function (r) {
      return r.map(function (c) { c = String(c == null ? '' : c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(',');
    }).join('\n');
    download(URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), name);
  }
  function hCopy(t, b) {
    function done() { var o = b.textContent; b.textContent = 'Copied ✓'; setTimeout(function () { b.textContent = o; }, 1600); }
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t).then(done, done); return; }
    var ta = area(3); ta.value = t; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove(); done();
  }
  function hFmtQ(n) { return (Math.round(n * 100) / 100).toLocaleString('en-US'); }

  function tRecipeScaler(box) {
    var from = num({ value: 4, min: 1, step: 'any' }), to = num({ value: 8, min: 1, step: 'any' });
    var row0 = h('div', { 'class': 'row' });
    row0.appendChild(field('Recipe serves (people)', from)); row0.appendChild(field('I want to serve (people)', to));
    box.appendChild(row0);
    var rowsBox = h('div'); box.appendChild(rowsBox);
    var UNITS = ['cup', 'tbsp', 'tsp', 'g', 'kg', 'ml', 'l', 'piece', 'pinch'];
    function addRow(q, u, n) {
      var r = h('div', { 'class': 'row' });
      var qi = num({ value: q, step: 'any', placeholder: 'Qty', style: 'max-width:110px' });
      var us = hSel(UNITS.map(function (x) { return [x, x]; }), u);
      var ni = txt({ value: n || '', placeholder: 'Ingredient name' });
      var del = btn('✕', function () { r.remove(); upd(); });
      [qi, us, ni].forEach(function (el) { el.addEventListener('input', upd); el.addEventListener('change', upd); });
      r.appendChild(field('Qty', qi)); r.appendChild(field('Unit', us)); r.appendChild(field('Ingredient', ni)); r.appendChild(del);
      rowsBox.appendChild(r);
    }
    addRow(2, 'cup', 'Flour'); addRow(1, 'tsp', 'Baking powder'); addRow(100, 'g', 'Butter');
    box.appendChild(btn('＋ Add ingredient', function () { addRow('', 'g', ''); }));
    var copyBtn = btn('Copy scaled recipe', function () { hCopy(lastText, copyBtn); });
    box.appendChild(copyBtn);
    var r = res(box), lastText = '';
    function upd() {
      var f = parseFloat(from.value), t = parseFloat(to.value);
      r.innerHTML = '';
      if (!(f > 0) || !(t > 0)) { r.textContent = 'Enter how many the recipe serves and how many you want to serve.'; lastText = ''; return; }
      var factor = t / f, out = ['Recipe scaled from ' + f + ' to ' + t + ' servings (×' + hFmtQ(factor) + '):'];
      rowsBox.querySelectorAll('.row').forEach(function (row) {
        var ins = row.querySelectorAll('input,select');
        var q = parseFloat(ins[0].value), name = (ins[2].value || '').trim();
        if (!name && !(q > 0)) return;
        var line = (q > 0 ? hFmtQ(q * factor) + ' ' + ins[1].value + ' ' : '') + name;
        out.push(line);
        r.appendChild(h('p', null, line));
      });
      if (out.length === 1) { r.textContent = 'Add at least one ingredient above.'; lastText = ''; return; }
      lastText = out.join('\n');
    }
    [from, to].forEach(function (el) { el.addEventListener('input', upd); });
    upd();
  }

  function tCookingConverter(box) {
    var ingNames = Object.keys(TV.COOK_G);
    var ing = hSel(ingNames.map(function (n) { return [n, n]; }), ingNames[0]);
    var amt = num({ value: 1, min: 0, step: 'any' });
    var UN = [['cup', 'Cups'], ['tbsp', 'Tablespoons (tbsp)'], ['tsp', 'Teaspoons (tsp)'], ['ml', 'Millilitres (ml)'], ['l', 'Litres (l)'], ['g', 'Grams (g)'], ['kg', 'Kilograms (kg)']];
    var from = hSel(UN, 'cup'), to = hSel(UN, 'g');
    var row = h('div', { 'class': 'row' });
    row.appendChild(field('Ingredient', ing)); row.appendChild(field('Amount', amt));
    var row2 = h('div', { 'class': 'row' });
    row2.appendChild(field('From', from)); row2.appendChild(field('To', to));
    box.appendChild(row); box.appendChild(row2);
    box.appendChild(btn('⇄ Swap units', function () { var v = from.value; from.value = to.value; to.value = v; upd(); }));
    var r = res(box);
    function upd() {
      var v = TV.cookConvert(ing.value, parseFloat(amt.value), from.value, to.value);
      r.innerHTML = '';
      if (v === null) { r.textContent = 'Enter an amount to convert.'; return; }
      var big = h('div', { 'class': 'big' }, hFmtQ(v) + ' ' + to.value); r.appendChild(big);
      r.appendChild(h('p', null, hFmtQ(parseFloat(amt.value) || 0) + ' ' + from.value + ' of ' + ing.value.toLowerCase() + ' ≈ ' + hFmtQ(v) + ' ' + to.value + ' · Reference: 1 cup ' + ing.value.toLowerCase() + ' ≈ ' + TV.COOK_G[ing.value] + ' g. Kitchen measures are standard approximations — close enough for home cooking.'));
    }
    [ing, amt, from, to].forEach(function (el) { el.addEventListener('input', upd); el.addEventListener('change', upd); });
    upd();
  }

  function tBudgetPlanner(box) {
    var inc = num({ placeholder: 'e.g. 60000', min: 0, step: 'any' });
    box.appendChild(field('Monthly household income', inc));
    var CATS = ['Rent / home loan', 'Groceries & kitchen', 'Milk, vegetables & fruits', 'Electricity, water & other bills', 'School & education', 'Transport & fuel', 'Medical', 'Chit fund / savings', 'Clothing & household items', 'Other expenses'];
    var inputs = CATS.map(function (c) {
      var i = num({ placeholder: '0', min: 0, step: 'any' });
      box.appendChild(field(c, i));
      i.addEventListener('input', upd);
      return i;
    });
    var r = res(box);
    function upd() {
      var income = parseFloat(inc.value) || 0;
      var amounts = inputs.map(function (i) { return parseFloat(i.value) || 0; });
      var b = TV.budgetPlan(income, amounts);
      r.innerHTML = '';
      if (!b || income <= 0) { r.textContent = 'Enter the monthly income and your expenses to see the balance.'; return; }
      var big = h('div', { 'class': 'big' }, 'Balance: ' + fmt(b.balance));
      if (b.balance < 0) big.style.color = '#ef4444';
      r.appendChild(big);
      r.appendChild(h('p', null, 'Total expenses: ' + fmt(b.spent) + ' · You keep ' + b.savedPct + '% of the income.'));
      CATS.forEach(function (c, i) {
        if (amounts[i] > 0) r.appendChild(h('p', null, c + ' — ' + fmt(amounts[i]) + ' (' + TV.r2(amounts[i] / income * 100) + '% of income)'));
      });
      if (b.balance < 0) r.appendChild(h('p', null, 'Expenses are more than the income by ' + fmt(-b.balance) + '. The biggest categories above are the first places to trim.'));
    }
    inc.addEventListener('input', upd);
    upd();
  }

  function tDailyExpenses(box) {
    var KEY = 'gearqo-hm-expenses', list = hLoad(KEY, []), seq = list.length;
    var dIn = dateEntry(); dIn.value = hToday();
    var item = txt({ placeholder: 'e.g. Milk 1 litre' });
    var cat = hSel([['Milk', 'Milk'], ['Vegetables', 'Vegetables'], ['Groceries', 'Groceries'], ['Fruits', 'Fruits'], ['Meat & fish', 'Meat & fish'], ['Snacks', 'Snacks'], ['Household', 'Household items'], ['Other', 'Other']], 'Milk');
    var amt = num({ placeholder: 'Amount', min: 0, step: 'any' });
    var row = h('div', { 'class': 'row' });
    row.appendChild(field('Date', dIn)); row.appendChild(field('Item', item)); row.appendChild(field('Category', cat)); row.appendChild(field('Amount', amt));
    box.appendChild(row);
    box.appendChild(btn('＋ Add expense', function () {
      var a = parseFloat(amt.value);
      if (!dIn.value || !(a > 0) || !item.value.trim()) { r.textContent = 'Enter the date, item and amount first.'; return; }
      list.push({ id: Date.now() + '_' + (seq++), d: dIn.value, i: item.value.trim(), c: cat.value, a: a });
      hSave(KEY, list); item.value = ''; amt.value = ''; render();
    }));
    var mon = h('input', { type: 'month', value: hToday().slice(0, 7) });
    box.appendChild(field('View month', mon));
    mon.addEventListener('change', render);
    var listBox = h('div'); box.appendChild(listBox);
    box.appendChild(btn('⬇ Export all as CSV', function () {
      var rows = [['Date', 'Item', 'Category', 'Amount']];
      list.slice().sort(function (a, b) { return a.d < b.d ? -1 : 1; }).forEach(function (e) { rows.push([e.d, e.i, e.c, e.a]); });
      hCSV('household-expenses.csv', rows);
    }));
    var r = res(box);
    function render() {
      var ym = mon.value || hToday().slice(0, 7);
      listBox.innerHTML = '';
      var monthEntries = list.filter(function (e) { return e.d && e.d.slice(0, 7) === ym; })
        .sort(function (a, b) { return a.d < b.d ? 1 : -1; });
      if (!monthEntries.length) listBox.appendChild(h('p', null, 'No expenses recorded for this month yet.'));
      monthEntries.forEach(function (e) {
        var xr = h('div', { 'class': 'xr' });
        xr.appendChild(h('span', { 'class': 'xg' }, e.d.slice(8) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][parseInt(e.d.slice(5, 7), 10) - 1] + ' · ' + e.i + ' · ' + e.c + ' — ' + fmt(e.a)));
        xr.appendChild(btn2('✕', function () { list = list.filter(function (x) { return x.id !== e.id; }); hSave(KEY, list); render(); }));
        listBox.appendChild(xr);
      });
      var t = TV.hmMonthTotal(list, ym);
      r.innerHTML = '';
      r.appendChild(h('div', { 'class': 'big' }, 'Month total: ' + fmt(t.total)));
      r.appendChild(h('p', null, t.n + ' entries this month.'));
      Object.keys(t.byCat).sort(function (a, b) { return t.byCat[b] - t.byCat[a]; }).forEach(function (k) {
        r.appendChild(h('p', null, k + ' — ' + fmt(t.byCat[k])));
      });
    }
    function btn2(label, fn) { var b = h('button', { 'class': 'xdel', type: 'button' }, label); b.addEventListener('click', fn); return b; }
    render();
  }

  function tGroceryList(box) {
    var KEY = 'gearqo-grocery', items = hLoad(KEY, []), seq = items.length;
    var name = txt({ placeholder: 'e.g. Rice' });
    var qty = txt({ placeholder: 'e.g. 5 kg' });
    var price = num({ placeholder: 'Est. price', min: 0, step: 'any' });
    var row = h('div', { 'class': 'row' });
    row.appendChild(field('Item', name)); row.appendChild(field('Quantity', qty)); row.appendChild(field('Estimated price', price));
    box.appendChild(row);
    box.appendChild(btn('＋ Add to list', function () {
      if (!name.value.trim()) { r.textContent = 'Type the item name first.'; return; }
      items.push({ id: Date.now() + '_' + (seq++), n: name.value.trim(), q: qty.value.trim(), p: parseFloat(price.value) || 0, done: false });
      hSave(KEY, items); name.value = ''; qty.value = ''; price.value = ''; render();
    }));
    var listBox = h('div'); box.appendChild(listBox);
    var brow = h('div');
    var copyB = btn('Copy list', function () {
      var t = 'Grocery list:\n' + items.map(function (e) { return (e.done ? '✓ ' : '• ') + e.n + (e.q ? ' — ' + e.q : '') + (e.p ? ' — ' + fmt(e.p) : ''); }).join('\n');
      hCopy(t, copyB);
    });
    brow.appendChild(copyB);
    brow.appendChild(btn('🖨 Print list', function () { window.print(); }));
    brow.appendChild(btn('Clear ticked items', function () { items = items.filter(function (e) { return !e.done; }); hSave(KEY, items); render(); }));
    box.appendChild(brow);
    var r = res(box);
    function render() {
      listBox.innerHTML = '';
      if (!items.length) listBox.appendChild(h('p', null, 'Your list is empty — add the first item above.'));
      items.forEach(function (e) {
        var xr = h('div', { 'class': 'xr' + (e.done ? ' done' : '') });
        var cb = h('input', { type: 'checkbox' }); cb.checked = !!e.done;
        cb.addEventListener('change', function () { e.done = cb.checked; hSave(KEY, items); render(); });
        xr.appendChild(cb);
        xr.appendChild(h('span', { 'class': 'xg' }, e.n + (e.q ? ' — ' + e.q : '') + (e.p ? ' — ' + fmt(e.p) : '')));
        var del = h('button', { 'class': 'xdel', type: 'button' }, '✕');
        del.addEventListener('click', function () { items = items.filter(function (x) { return x.id !== e.id; }); hSave(KEY, items); render(); });
        xr.appendChild(del);
        listBox.appendChild(xr);
      });
      var t = TV.grocTotal(items);
      r.innerHTML = '';
      r.appendChild(h('div', { 'class': 'big' }, 'Estimated total: ' + fmt(t.total)));
      r.appendChild(h('p', null, 'Still to buy: ' + fmt(t.open) + ' · ' + items.length + ' items on the list. Prices are your estimates — the shop bill may differ a little.'));
    }
    render();
  }

  function tElecBill(box) {
    var units = num({ placeholder: 'e.g. 250', min: 0, step: 'any' });
    var fixed = num({ value: 0, min: 0, step: 'any' });
    var row0 = h('div', { 'class': 'row' });
    row0.appendChild(field('Units used (kWh) — from your bill', units)); row0.appendChild(field('Fixed charges (if any)', fixed));
    box.appendChild(row0);
    box.appendChild(h('p', null, 'Tariff slabs — example rates below. Slab rates differ by state and electricity board, so change them to match your own bill.'));
    var slabsBox = h('div'); box.appendChild(slabsBox);
    function addSlab(upTo, rate) {
      var r = h('div', { 'class': 'row' });
      var u = num({ value: upTo, placeholder: 'Up to units (blank = rest)', min: 0, step: 'any' });
      var rt = num({ value: rate, placeholder: 'Rate per unit', min: 0, step: 'any' });
      var del = btn('✕', function () { r.remove(); upd(); });
      [u, rt].forEach(function (el) { el.addEventListener('input', upd); });
      r.appendChild(field('Slab up to', u)); r.appendChild(field('Rate per unit', rt)); r.appendChild(del);
      slabsBox.appendChild(r);
    }
    addSlab(100, 3); addSlab(300, 5); addSlab('', 7);
    box.appendChild(btn('＋ Add slab', function () { addSlab('', ''); }));
    var r = res(box);
    function upd() {
      var slabs = [];
      slabsBox.querySelectorAll('.row').forEach(function (row) {
        var ins = row.querySelectorAll('input');
        var rate = parseFloat(ins[1].value);
        if (!(rate >= 0)) return;
        slabs.push({ upTo: ins[0].value === '' ? 0 : parseFloat(ins[0].value), rate: rate });
      });
      slabs.sort(function (a, b) { return (a.upTo || Infinity) - (b.upTo || Infinity); });
      var b = TV.elecBill(parseFloat(units.value), slabs, parseFloat(fixed.value) || 0);
      r.innerHTML = '';
      if (!b) { r.textContent = 'Enter the units used and at least one slab rate.'; return; }
      var prev = 0;
      b.parts.forEach(function (p, i) {
        var label = slabs[i].upTo > 0 ? ('Units ' + (prev + 1) + '–' + slabs[i].upTo) : ('Units above ' + prev);
        if (p.units > 0) r.appendChild(h('p', null, label + ': ' + hFmtQ(p.units) + ' × ' + p.rate + ' = ' + fmt(p.cost)));
        prev = slabs[i].upTo > 0 ? slabs[i].upTo : prev;
      });
      if (b.fixed > 0) r.appendChild(h('p', null, 'Fixed charges: ' + fmt(b.fixed)));
      r.appendChild(h('div', { 'class': 'big' }, 'Bill estimate: ' + fmt(b.total)));
      r.appendChild(h('p', null, 'Estimate only — duty, surcharge and subsidies on a real bill can change the final amount.'));
    }
    [units, fixed].forEach(function (el) { el.addEventListener('input', upd); });
    upd();
  }

  function tChitFund(box) {
    var val = num({ value: 100000, min: 0, step: 'any' }), months = num({ value: 20, min: 1, step: '1' });
    var comm = num({ value: 5, min: 0, step: 'any' }), div = num({ value: 0, min: 0, step: 'any' }), disc = num({ value: 0, min: 0, step: 'any' });
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Total chit value', val)); row.appendChild(field('Months (= members)', months)); box.appendChild(row);
    var row2 = h('div', { 'class': 'row' }); row2.appendChild(field('Organiser commission % (usually 5)', comm)); row2.appendChild(field('Average monthly dividend you expect (optional)', div)); box.appendChild(row2);
    box.appendChild(field('Expected discount % in the month you take the prize (optional)', disc));
    var r = res(box);
    function upd() {
      var c = TV.chit(parseFloat(val.value), parseFloat(months.value), parseFloat(comm.value), parseFloat(div.value), parseFloat(disc.value));
      r.innerHTML = '';
      if (!c) { r.textContent = 'Enter the chit value and the number of months.'; return; }
      r.appendChild(h('div', { 'class': 'big' }, 'Monthly payment: ' + fmt(c.monthly)));
      r.appendChild(h('p', null, 'Total you pay over the full term: ' + fmt(c.totalPaid)));
      r.appendChild(h('p', null, 'Organiser commission (estimate): ' + fmt(c.commission)));
      if (c.estDividends > 0) r.appendChild(h('p', null, 'Estimated total dividends over the term: ' + fmt(c.estDividends) + ' — dividends change with every auction, so treat this as a rough guide.'));
      if (parseFloat(disc.value) > 0) r.appendChild(h('p', null, 'If you take the prize at that discount, you receive about ' + fmt(c.prizeEst) + ' (estimate).'));
      r.appendChild(h('p', null, 'All figures are estimates. In a real chit fund the monthly dividend and the prize discount depend on each month\u2019s auction. Join only registered chit funds.'));
    }
    [val, months, comm, div, disc].forEach(function (el) { el.addEventListener('input', upd); });
    upd();
  }

  function tMoiRecord(box) {
    var KEY = 'gearqo-moi', list = hLoad(KEY, []), seq = list.length;
    var dIn = dateEntry(); dIn.value = hToday();
    var ev = txt({ placeholder: 'e.g. Housewarming, Wedding' });
    var person = txt({ placeholder: 'e.g. Kumar uncle' });
    var type = hSel([['r', 'Received'], ['g', 'Given']], 'r');
    var amt = num({ placeholder: 'Amount (if cash)', min: 0, step: 'any' });
    var gift = txt({ placeholder: 'Gift (if not cash) — e.g. Silk saree' });
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Date', dIn)); row.appendChild(field('Function / event', ev)); row.appendChild(field('Person', person)); box.appendChild(row);
    var row2 = h('div', { 'class': 'row' }); row2.appendChild(field('Received or given?', type)); row2.appendChild(field('Amount', amt)); row2.appendChild(field('Gift item', gift)); box.appendChild(row2);
    box.appendChild(btn('＋ Add record', function () {
      if (!person.value.trim()) { r.textContent = 'Enter the person\u2019s name first.'; return; }
      list.push({ id: Date.now() + '_' + (seq++), d: dIn.value || hToday(), e: ev.value.trim(), p: person.value.trim(), t: type.value, a: parseFloat(amt.value) || 0, g: gift.value.trim() });
      hSave(KEY, list); person.value = ''; amt.value = ''; gift.value = ''; render();
    }));
    var search = txt({ placeholder: 'Search by name or function…' });
    box.appendChild(field('Search records', search));
    search.addEventListener('input', render);
    var listBox = h('div'); box.appendChild(listBox);
    var r = res(box);
    function render() {
      var q = (search.value || '').trim().toLowerCase();
      listBox.innerHTML = '';
      var shown = list.filter(function (e) { return !q || e.p.toLowerCase().indexOf(q) > -1 || (e.e || '').toLowerCase().indexOf(q) > -1; })
        .sort(function (a, b) { return a.d < b.d ? 1 : -1; });
      if (!shown.length) listBox.appendChild(h('p', null, list.length ? 'No records match your search.' : 'No records yet — add the first one above.'));
      shown.forEach(function (e) {
        var xr = h('div', { 'class': 'xr' });
        var when = e.d ? new Date(e.d + 'T00:00:00').toLocaleDateString('en-GB') : '';
        xr.appendChild(h('span', { 'class': 'xg' }, when + ' · ' + e.p + (e.e ? ' · ' + e.e : '') + ' · ' + (e.t === 'g' ? 'Given' : 'Received') + (e.a ? ' · ' + fmt(e.a) : '') + (e.g ? ' · ' + e.g : '')));
        var del = h('button', { 'class': 'xdel', type: 'button' }, '✕');
        del.addEventListener('click', function () { list = list.filter(function (x) { return x.id !== e.id; }); hSave(KEY, list); render(); });
        xr.appendChild(del);
        listBox.appendChild(xr);
      });
      var t = TV.moiTotals(list);
      r.innerHTML = '';
      r.appendChild(h('div', { 'class': 'big' }, 'Received: ' + fmt(t.received) + ' · Given: ' + fmt(t.given)));
      r.appendChild(h('p', null, 'Net: ' + fmt(t.net) + ' · ' + list.length + ' records saved in this browser only — nothing leaves your phone.'));
    }
    render();
  }

  function tSchoolFees(box) {
    var KEY = 'gearqo-fees', list = hLoad(KEY, []), seq = list.length;
    var title = txt({ placeholder: 'e.g. Term 2 fees — Divya' });
    var amt = num({ placeholder: 'Amount', min: 0, step: 'any' });
    var due = dateEntry();
    var row = h('div', { 'class': 'row' }); row.appendChild(field('What is due', title)); row.appendChild(field('Amount', amt)); row.appendChild(field('Due date', due)); box.appendChild(row);
    box.appendChild(btn('＋ Add reminder', function () {
      if (!title.value.trim() || !due.value) { r.textContent = 'Enter what is due and its date first.'; return; }
      list.push({ id: Date.now() + '_' + (seq++), t: title.value.trim(), a: parseFloat(amt.value) || 0, d: due.value, paid: false });
      hSave(KEY, list); title.value = ''; amt.value = ''; render();
    }));
    var listBox = h('div'); box.appendChild(listBox);
    var r = res(box);
    function render() {
      listBox.innerHTML = '';
      var today = hToday();
      var sorted = list.slice().sort(function (a, b) { return (a.paid - b.paid) || (a.d < b.d ? -1 : 1); });
      if (!sorted.length) listBox.appendChild(h('p', null, 'No reminders yet — add school fees or any bill due date above.'));
      var dueTotal = 0, dueCount = 0;
      sorted.forEach(function (e) {
        if (!e.paid) { dueTotal += e.a; dueCount++; }
        var dl = TV.daysLeft(e.d, today);
        var badge = e.paid ? 'Paid ✓' : dl < 0 ? 'Overdue by ' + (-dl) + 'd' : dl === 0 ? 'Due today' : 'Due in ' + dl + 'd';
        var cls = e.paid ? 'badge ok' : dl < 0 ? 'badge bad' : dl <= 7 ? 'badge warn' : 'badge ok';
        var xr = h('div', { 'class': 'xr' + (e.paid ? ' done' : '') });
        var cb = h('input', { type: 'checkbox' }); cb.checked = !!e.paid;
        cb.addEventListener('change', function () { e.paid = cb.checked; hSave(KEY, list); render(); });
        xr.appendChild(cb);
        xr.appendChild(h('span', { 'class': 'xg' }, e.t + (e.a ? ' — ' + fmt(e.a) : '') + ' · due ' + new Date(e.d + 'T00:00:00').toLocaleDateString('en-GB')));
        xr.appendChild(h('span', { 'class': cls }, badge));
        var del = h('button', { 'class': 'xdel', type: 'button' }, '✕');
        del.addEventListener('click', function () { list = list.filter(function (x) { return x.id !== e.id; }); hSave(KEY, list); render(); });
        xr.appendChild(del);
        listBox.appendChild(xr);
      });
      r.innerHTML = '';
      r.appendChild(h('div', { 'class': 'big' }, 'Still to pay: ' + fmt(dueTotal)));
      r.appendChild(h('p', null, dueCount + ' unpaid item(s). Reminders are saved in this browser only.'));
    }
    render();
  }

  function tLpgTracker(box) {
    var price = num({ value: 950, min: 0, step: 'any' });
    var lastDays = num({ value: 45, min: 1, step: '1' });
    var booked = dateEntry(); booked.value = hToday();
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Cylinder price', price)); row.appendChild(field('Last cylinder lasted (days)', lastDays)); row.appendChild(field('This cylinder booked on', booked)); box.appendChild(row);
    var r = res(box);
    function upd() {
      var daysRunning = booked.value ? TV.daysLeft(hToday(), booked.value) : null;
      var l = TV.lpg(parseFloat(price.value), parseFloat(lastDays.value), Math.max(0, daysRunning || 0));
      r.innerHTML = '';
      if (!l || daysRunning === null || daysRunning < 0) { r.textContent = 'Enter the price, how long the last cylinder lasted, and the booking date.'; return; }
      var finish = new Date(booked.value + 'T00:00:00'); finish.setDate(finish.getDate() + (parseFloat(lastDays.value) || 0));
      r.appendChild(h('div', { 'class': 'big' }, 'Cost per day: ' + fmt(l.perDay)));
      r.appendChild(h('p', null, 'This cylinder has been running ' + daysRunning + ' day(s) — about ' + fmt(l.spent) + ' worth used so far.'));
      r.appendChild(h('p', null, 'If it lasts like the last one, expect to rebook around ' + finish.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) + '.'));
    }
    [price, lastDays, booked].forEach(function (el) { el.addEventListener('input', upd); el.addEventListener('change', upd); });
    upd();
  }

  function tBillSplitter(box) {
    var total = num({ placeholder: 'e.g. 1200', min: 0, step: 'any' });
    var tip = num({ value: 10, min: 0, step: 'any' });
    var people = num({ value: 4, min: 1, step: '1' });
    var row = h('div', { 'class': 'row' });
    row.appendChild(field('Total bill', total)); row.appendChild(field('Tip %', tip)); row.appendChild(field('People sharing', people));
    box.appendChild(row);
    var r = res(box);
    function upd() {
      var b = TV.billSplit(parseFloat(total.value), parseFloat(tip.value), parseInt(people.value, 10));
      r.innerHTML = '';
      if (!b) { r.textContent = 'Enter the bill total and how many people are sharing.'; return; }
      r.appendChild(h('div', { 'class': 'big' }, 'Each pays: ' + fmt(b.per)));
      r.appendChild(h('p', null, 'Bill ' + fmt(parseFloat(total.value) || 0) + ' + tip ' + fmt(b.tip) + ' = ' + fmt(b.grand) + ' split between ' + people.value + ' people.'));
    }
    [total, tip, people].forEach(function (el) { el.addEventListener('input', upd); });
    upd();
  }

  function tFuelCost(box) {
    var sys = hSel([['km', 'Kilometres — mileage in km per litre'], ['mi', 'Miles — mileage in miles per gallon']], 'km');
    var dist = num({ placeholder: 'e.g. 300', min: 0, step: 'any' });
    var eff = num({ placeholder: 'e.g. 15', min: 0, step: 'any' });
    var price = num({ placeholder: 'e.g. 100', min: 0, step: 'any' });
    box.appendChild(field('Units', sys));
    var row = h('div', { 'class': 'row' });
    row.appendChild(field('Trip distance', dist)); row.appendChild(field('Vehicle mileage (distance per fuel unit)', eff)); row.appendChild(field('Fuel price (per litre / gallon)', price));
    box.appendChild(row);
    var r = res(box);
    function upd() {
      var f = TV.fuelTrip(parseFloat(dist.value), parseFloat(eff.value), parseFloat(price.value));
      r.innerHTML = '';
      if (!f) { r.textContent = 'Enter the distance, your vehicle\u2019s mileage and the fuel price.'; return; }
      var fu = sys.value === 'km' ? 'litres' : 'gallons', du = sys.value === 'km' ? 'km' : 'mile';
      r.appendChild(h('div', { 'class': 'big' }, 'Trip cost: ' + fmt(f.cost)));
      r.appendChild(h('p', null, 'Fuel needed: ' + hFmtQ(f.fuel) + ' ' + fu + ' · Running cost: ' + hFmtQ(f.perDist) + ' per ' + du + '.'));
    }
    [sys, dist, eff, price].forEach(function (el) { el.addEventListener('input', upd); el.addEventListener('change', upd); });
    upd();
  }

  function tLandConverter(box) {
    var val = num({ value: 1, min: 0, step: 'any' });
    var unit = hSel([['sqft', 'Square feet'], ['sqm', 'Square metres'], ['sqyd', 'Square yards'], ['cent', 'Cent'], ['gunta', 'Gunta'], ['acre', 'Acre'], ['hectare', 'Hectare']], 'acre');
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Area', val)); row.appendChild(field('Unit', unit)); box.appendChild(row);
    var r = res(box);
    var NAMES = { sqft: 'Square feet', sqm: 'Square metres', sqyd: 'Square yards', cent: 'Cents', gunta: 'Guntas', acre: 'Acres', hectare: 'Hectares' };
    function upd() {
      var o = TV.landConvert(parseFloat(val.value), unit.value);
      r.innerHTML = '';
      if (!o) { r.textContent = 'Enter the area to convert.'; return; }
      Object.keys(NAMES).forEach(function (k) {
        r.appendChild(h('p', null, NAMES[k] + ': ' + (Math.round(o[k] * 10000) / 10000).toLocaleString('en-US')));
      });
      r.appendChild(h('p', null, '1 acre = 100 cents = 43,560 sq ft · 1 cent = 435.6 sq ft · 1 gunta = 1,089 sq ft. Land records can use local variations — verify important deals with official documents.'));
    }
    [val, unit].forEach(function (el) { el.addEventListener('input', upd); el.addEventListener('change', upd); });
    upd();
  }

  function tRentAffordability(box) {
    var inc = num({ placeholder: 'e.g. 50000', min: 0, step: 'any' });
    var rent = num({ placeholder: 'Optional — the rent you are considering', min: 0, step: 'any' });
    box.appendChild(field('Monthly income (after tax)', inc));
    box.appendChild(field('Rent you pay / are considering (optional)', rent));
    var r = res(box);
    function upd() {
      var g = TV.rentGuide(parseFloat(inc.value));
      r.innerHTML = '';
      if (!g) { r.textContent = 'Enter your monthly income.'; return; }
      r.appendChild(h('div', { 'class': 'big' }, 'Comfortable rent: up to ' + fmt(g.p30)));
      r.appendChild(h('p', null, 'Careful budget (25% of income): ' + fmt(g.p25) + ' · Common guideline (30%): ' + fmt(g.p30) + ' · Stretch limit (40%): ' + fmt(g.p40)));
      var rv = parseFloat(rent.value);
      if (rv > 0) {
        var pct = TV.r2(rv / parseFloat(inc.value) * 100);
        var verdict = pct <= 30 ? 'That rent sits inside the comfortable 30% guideline.' : pct <= 40 ? 'That rent is a stretch — possible, but savings will be tight.' : 'That rent is over 40% of income — most budgets find this hard to sustain.';
        r.appendChild(h('p', null, 'Your rent is ' + pct + '% of your income. ' + verdict));
      }
      r.appendChild(h('p', null, 'The 30% figure is a common budgeting guideline, not financial advice — your other costs matter too.'));
    }
    [inc, rent].forEach(function (el) { el.addEventListener('input', upd); });
    upd();
  }

  function tElecCost(box) {
    var APPL = [['1500', 'Air conditioner (about 1.5 ton)'], ['2000', 'Water heater / geyser'], ['1200', 'Microwave oven'], ['1000', 'Iron'], ['500', 'Washing machine'], ['150', 'Refrigerator'], ['100', 'Television'], ['75', 'Ceiling fan'], ['9', 'LED bulb'], ['0', 'Custom — type the watts myself']];
    var appl = hSel(APPL, '1500');
    var watts = num({ value: 1500, min: 0, step: 'any' });
    var hours = num({ value: 8, min: 0, step: 'any' });
    var days = num({ value: 30, min: 0, step: 'any' });
    var rate = num({ value: 6, min: 0, step: 'any' });
    box.appendChild(field('Appliance', appl));
    appl.addEventListener('change', function () { if (appl.value !== '0') { watts.value = appl.value; upd(); } });
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Power (watts)', watts)); row.appendChild(field('Hours used per day', hours)); box.appendChild(row);
    var row2 = h('div', { 'class': 'row' }); row2.appendChild(field('Days per month', days)); row2.appendChild(field('Electricity rate (per unit / kWh)', rate)); box.appendChild(row2);
    var r = res(box);
    function upd() {
      var c = TV.applianceCost(parseFloat(watts.value), parseFloat(hours.value), parseFloat(days.value), parseFloat(rate.value));
      r.innerHTML = '';
      if (!c) { r.textContent = 'Enter the watts, hours and rate.'; return; }
      r.appendChild(h('div', { 'class': 'big' }, 'Cost: ' + fmt(c.cost) + ' / month'));
      r.appendChild(h('p', null, 'Uses ' + hFmtQ(c.units) + ' units (kWh) in ' + days.value + ' days — about ' + fmt(c.perDay) + ' per day. Check the watt rating on the appliance label for a closer figure.'));
    }
    [watts, hours, days, rate].forEach(function (el) { el.addEventListener('input', upd); });
    upd();
  }

  function tMarks(box) {
    var rowsBox = h('div'); box.appendChild(rowsBox);
    function addRow(name, obt, max) {
      var r = h('div', { 'class': 'row' });
      var ni = txt({ value: name || '', placeholder: 'Subject' });
      var oi = num({ value: obt, placeholder: 'Got', min: 0, step: 'any', style: 'max-width:110px' });
      var mi = num({ value: max, placeholder: 'Out of', min: 0, step: 'any', style: 'max-width:110px' });
      var del = btn('✕', function () { r.remove(); upd(); });
      [ni, oi, mi].forEach(function (el) { el.addEventListener('input', upd); });
      r.appendChild(field('Subject', ni)); r.appendChild(field('Marks got', oi)); r.appendChild(field('Out of', mi)); r.appendChild(del);
      rowsBox.appendChild(r);
    }
    addRow('', '', 100); addRow('', '', 100); addRow('', '', 100);
    box.appendChild(btn('＋ Add subject', function () { addRow('', '', 100); }));
    var r = res(box);
    function upd() {
      var obt = 0, tot = 0, n = 0;
      rowsBox.querySelectorAll('.row').forEach(function (row) {
        var ins = row.querySelectorAll('input');
        var o = parseFloat(ins[1].value), m = parseFloat(ins[2].value);
        if (m > 0) { tot += m; obt += Math.min(Math.max(o || 0, 0), m); n++; }
      });
      var mk = TV.marks(obt, tot);
      r.innerHTML = '';
      if (!mk || n === 0) { r.textContent = 'Enter marks for at least one subject.'; return; }
      r.appendChild(h('div', { 'class': 'big' }, hFmtQ(mk.pct) + '%'));
      r.appendChild(h('p', null, 'Total: ' + hFmtQ(obt) + ' out of ' + hFmtQ(tot) + ' across ' + n + ' subject(s) · Grade on the common scale: ' + mk.grade + ' (A+ ≥ 90, A ≥ 80, B+ ≥ 70, B ≥ 60, C ≥ 50, D ≥ 40 — schools and boards vary).'));
    }
    upd();
  }

  function tAttendance(box) {
    var att = num({ placeholder: 'e.g. 45', min: 0, step: '1' });
    var tot = num({ placeholder: 'e.g. 50', min: 0, step: '1' });
    var target = num({ value: 75, min: 1, step: 'any' });
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Classes attended', att)); row.appendChild(field('Classes held so far', tot)); row.appendChild(field('Target %', target)); box.appendChild(row);
    var r = res(box);
    function upd() {
      var a = TV.attendance(parseFloat(att.value), parseFloat(tot.value), parseFloat(target.value));
      r.innerHTML = '';
      if (!a) { r.textContent = 'Enter classes attended and held (attended cannot be more than held).'; return; }
      r.appendChild(h('div', { 'class': 'big' }, 'Attendance: ' + hFmtQ(a.pct) + '%'));
      if (a.need > 0) r.appendChild(h('p', null, 'To reach ' + target.value + '% you must attend the next ' + a.need + ' class(es) without missing any.'));
      else r.appendChild(h('p', null, 'You are at or above ' + target.value + '%. You can miss up to ' + a.canMiss + ' more class(es) and stay at or above the target.'));
    }
    [att, tot, target].forEach(function (el) { el.addEventListener('input', upd); });
    upd();
  }

  function tFreelanceRate(box) {
    var target = num({ placeholder: 'e.g. 80000', min: 0, step: 'any' });
    var days = num({ value: 20, min: 1, step: 'any' });
    var buffer = num({ value: 20, min: 0, step: 'any' });
    box.appendChild(field('Monthly income you want to take home', target));
    var row = h('div', { 'class': 'row' }); row.appendChild(field('Billable days per month', days)); row.appendChild(field('Add % for tax, holidays & gaps', buffer)); box.appendChild(row);
    var r = res(box);
    function upd() {
      var d = TV.dayRate(parseFloat(target.value), parseFloat(days.value), parseFloat(buffer.value));
      r.innerHTML = '';
      if (!d) { r.textContent = 'Enter your target monthly income and billable days.'; return; }
      r.appendChild(h('div', { 'class': 'big' }, 'Day rate: ' + fmt(d.day)));
      r.appendChild(h('p', null, 'Hourly rate (8-hour day): ' + fmt(d.hour) + ' · Weekly rate (5 days): ' + fmt(d.week)));
      r.appendChild(h('p', null, 'You need to bill ' + fmt(d.need) + ' a month (target + buffer) across ' + days.value + ' billable days.'));
    }
    [target, days, buffer].forEach(function (el) { el.addEventListener('input', upd); });
    upd();
  }

  /* ---------- office tools: tax maths + spreadsheet engine (2026-12-24) ---------- */
  TV.taxCalc = function (amount, ratePct, mode, split) {
    if (!(amount > 0) || !(ratePct >= 0)) return null;
    var base, tax, total;
    if (mode === 'remove') { total = amount; base = amount / (1 + ratePct / 100); tax = total - base; }
    else { base = amount; tax = amount * ratePct / 100; total = base + tax; }
    var parts = null;
    if (split === 'intra') { var half = tax / 2; parts = [['CGST', ratePct / 2, half], ['SGST', ratePct / 2, half]]; }
    else if (split === 'inter') { parts = [['IGST', ratePct, tax]]; }
    return { base: TV.r2(base), tax: TV.r2(tax), total: TV.r2(total), parts: parts ? parts.map(function (p) { return [p[0], p[1], TV.r2(p[2])]; }) : null };
  };

  /* Spreadsheet formula engine: numbers, strings, cell refs, ranges, + - * / ^ %,
     comparisons (= <> < > <= >=) and SUM / AVERAGE / MIN / MAX / COUNT / COUNTA / IF / ROUND / ABS. */
  TV.sheetCompute = function (cells) {
    function colNum(col) { var n = 0; for (var i = 0; i < col.length; i++) n = n * 26 + (col.charCodeAt(i) - 64); return n; }
    function colName(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
    function tokenize(src) {
      var toks = [], i = 0, c;
      while (i < src.length) {
        c = src.charAt(i);
        if (c === ' ' || c === '\t') { i++; continue; }
        if (c === '"') { var j = src.indexOf('"', i + 1); if (j < 0) throw { e: '#VALUE!' }; toks.push({ t: 'str', v: src.slice(i + 1, j) }); i = j + 1; continue; }
        if (/[0-9.]/.test(c)) { var m = /^[0-9]*\.?[0-9]+/.exec(src.slice(i)); toks.push({ t: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue; }
        if (/[A-Za-z]/.test(c)) { var m2 = /^[A-Za-z]+[0-9]*/.exec(src.slice(i)); toks.push({ t: 'id', v: m2[0].toUpperCase() }); i += m2[0].length; continue; }
        var two = src.substr(i, 2);
        if (two === '<=' || two === '>=' || two === '<>') { toks.push({ t: 'op', v: two }); i += 2; continue; }
        if ('+-*/^%(),:=<>'.indexOf(c) >= 0) { toks.push({ t: 'op', v: c }); i++; continue; }
        throw { e: '#VALUE!' };
      }
      return toks;
    }
    function parse(src) {
      var toks = tokenize(src), pos = 0;
      function peek() { return toks[pos]; }
      function next() { return toks[pos++]; }
      function expect(op) { var t = next(); if (!t || t.v !== op) throw { e: '#VALUE!' }; }
      function parseExpr() { return parseCmp(); }
      function parseCmp() {
        var l = parseAdd();
        var t = peek();
        if (t && t.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].indexOf(t.v) >= 0) { next(); var r = parseAdd(); return { k: 'cmp', op: t.v, l: l, r: r }; }
        return l;
      }
      function parseAdd() { var l = parseMul(); while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) { var op = next().v; l = { k: 'bin', op: op, l: l, r: parseMul() }; } return l; }
      function parseMul() { var l = parsePow(); while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/' || peek().v === '%')) { var op = next().v; l = { k: 'bin', op: op, l: l, r: parsePow() }; } return l; }
      function parsePow() { var l = parseUnary(); if (peek() && peek().t === 'op' && peek().v === '^') { next(); return { k: 'bin', op: '^', l: l, r: parsePow() }; } return l; }
      function parseUnary() { var t = peek(); if (t && t.t === 'op' && (t.v === '-' || t.v === '+')) { next(); return { k: 'un', op: t.v, x: parseUnary() }; } return parsePrim(); }
      function parsePrim() {
        var t = next(); if (!t) throw { e: '#VALUE!' };
        if (t.t === 'num') return { k: 'num', v: t.v };
        if (t.t === 'str') return { k: 'str', v: t.v };
        if (t.t === 'op' && t.v === '(') { var e = parseExpr(); expect(')'); return e; }
        if (t.t === 'id') {
          var nt = peek();
          if (nt && nt.t === 'op' && nt.v === '(') {
            next(); var args = [];
            if (!(peek() && peek().t === 'op' && peek().v === ')')) { args.push(parseExpr()); while (peek() && peek().t === 'op' && peek().v === ',') { next(); args.push(parseExpr()); } }
            expect(')');
            return { k: 'call', name: t.v, args: args };
          }
          if (!/^[A-Z]+[0-9]+$/.test(t.v)) throw { e: '#NAME?' };
          if (nt && nt.t === 'op' && nt.v === ':') {
            next(); var t2 = next();
            if (!t2 || t2.t !== 'id' || !/^[A-Z]+[0-9]+$/.test(t2.v)) throw { e: '#REF!' };
            return { k: 'range', a: t.v, b: t2.v };
          }
          return { k: 'ref', ref: t.v };
        }
        throw { e: '#VALUE!' };
      }
      var ast = parseExpr();
      if (pos < toks.length) throw { e: '#VALUE!' };
      return ast;
    }
    var cache = {}, visiting = {};
    function numOf(v) {
      if (typeof v === 'number') return v;
      if (v === '' || v == null) return 0;
      var n = Number(v); if (isNaN(n)) throw { e: '#VALUE!' }; return n;
    }
    function rangeRefs(a, b) {
      var ma = /^([A-Z]+)([0-9]+)$/.exec(a), mb = /^([A-Z]+)([0-9]+)$/.exec(b);
      var c1 = colNum(ma[1]), r1 = +ma[2], c2 = colNum(mb[1]), r2 = +mb[2];
      var refs = [], c, r;
      for (c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) for (r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) refs.push(colName(c) + r);
      return refs;
    }
    function getCell(ref) {
      if (Object.prototype.hasOwnProperty.call(cache, ref)) return cache[ref];
      if (visiting[ref]) throw { e: '#CYCLE!' };
      var raw = cells[ref], v;
      if (raw == null || raw === '') { v = ''; }
      else if (typeof raw === 'string' && raw.charAt(0) === '=') {
        visiting[ref] = 1;
        try { v = evalNode(parse(raw.slice(1))); } catch (err) { v = (err && err.e) || '#VALUE!'; }
        delete visiting[ref];
      } else if (typeof raw === 'number') { v = raw; }
      else { var n = Number(raw); v = (String(raw).trim() !== '' && !isNaN(n)) ? n : raw; }
      cache[ref] = v; return v;
    }
    function evalNode(node) {
      var i, v;
      if (node.k === 'num') return node.v;
      if (node.k === 'str') return node.v;
      if (node.k === 'ref') return getCell(node.ref);
      if (node.k === 'range') throw { e: '#VALUE!' };
      if (node.k === 'un') { v = numOf(evalNode(node.x)); return node.op === '-' ? -v : v; }
      if (node.k === 'bin') {
        var l = numOf(evalNode(node.l)), r = numOf(evalNode(node.r));
        if (node.op === '+') return l + r;
        if (node.op === '-') return l - r;
        if (node.op === '*') return l * r;
        if (node.op === '/') { if (r === 0) throw { e: '#DIV/0!' }; return l / r; }
        if (node.op === '%') { if (r === 0) throw { e: '#DIV/0!' }; return l % r; }
        if (node.op === '^') return Math.pow(l, r);
      }
      if (node.k === 'cmp') {
        var a = evalNode(node.l), b = evalNode(node.r);
        if (typeof a === 'string' && typeof b === 'string') { a = a.toLowerCase(); b = b.toLowerCase(); }
        else { a = (a === '' ? 0 : a); b = (b === '' ? 0 : b); if (typeof a !== 'number') a = Number(a); if (typeof b !== 'number') b = Number(b); }
        var res = node.op === '=' ? a === b : node.op === '<>' ? a !== b : node.op === '<' ? a < b : node.op === '>' ? a > b : node.op === '<=' ? a <= b : a >= b;
        return res ? 1 : 0;
      }
      if (node.k === 'call') {
        var name = node.name;
        if (name === 'IF') {
          var cond = evalNode(node.args[0]);
          var truth = (typeof cond === 'number') ? cond !== 0 : (typeof cond === 'string' ? cond !== '' : !!cond);
          if (truth) return node.args.length > 1 ? evalNode(node.args[1]) : 1;
          return node.args.length > 2 ? evalNode(node.args[2]) : 0;
        }
        if (name === 'ROUND') { var x = numOf(evalNode(node.args[0])), d = node.args.length > 1 ? numOf(evalNode(node.args[1])) : 0; var f = Math.pow(10, d); return Math.round(x * f) / f; }
        if (name === 'ABS') return Math.abs(numOf(evalNode(node.args[0])));
        var vals = [], nums = [];
        node.args.forEach(function (arg) {
          if (arg.k === 'range') { rangeRefs(arg.a, arg.b).forEach(function (ref) { vals.push(getCell(ref)); }); }
          else vals.push(evalNode(arg));
        });
        vals.forEach(function (val) { if (typeof val === 'number') nums.push(val); });
        if (name === 'SUM') { var s = 0; nums.forEach(function (n) { s += n; }); return s; }
        if (name === 'COUNT') return nums.length;
        if (name === 'COUNTA') { var c2 = 0; vals.forEach(function (val) { if (val !== '' && val != null) c2++; }); return c2; }
        if (name === 'AVERAGE') { if (!nums.length) throw { e: '#DIV/0!' }; var s2 = 0; nums.forEach(function (n) { s2 += n; }); return s2 / nums.length; }
        if (name === 'MIN') return nums.length ? Math.min.apply(null, nums) : 0;
        if (name === 'MAX') return nums.length ? Math.max.apply(null, nums) : 0;
        throw { e: '#NAME?' };
      }
      throw { e: '#VALUE!' };
    }
    var out = {}, key;
    for (key in cells) { try { out[key] = getCell(key); } catch (err) { out[key] = (err && err.e) || '#VALUE!'; } }
    return out;
  };

  /* ---------- PDF Toolkit (pdf-lib + PDF.js, both loaded by the tool page) ---------- */
  function tPdfToolkit(box) {
    var out = res(box);
    var op = h('select');
    [['merge', 'Merge PDFs — join several PDFs into one'], ['split', 'Split / Extract pages — keep only the pages you choose'], ['rotate', 'Rotate pages'], ['img2pdf', 'Images to PDF'], ['pdf2img', 'PDF to Images'], ['numbers', 'Add page numbers'], ['watermark', 'Add a text watermark']].forEach(function (o) { op.appendChild(h('option', { value: o[0] }, o[1])); });
    box.appendChild(field('What do you want to do?', op));
    var panel = h('div');
    box.appendChild(panel);
    function libFail(name) { out.textContent = 'The ' + name + ' library could not be loaded. Please check your internet connection and reload this page, then try again.'; }
    function saveBytes(bytes, name) {
      var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      download(url, name); setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }
    function parseRanges(text, max) {
      var keep = [], seen = {};
      text.split(',').forEach(function (part) {
        part = part.trim(); if (!part) return;
        var m = /^(\d+)\s*-\s*(\d+)$/.exec(part), a, b, i;
        if (m) { a = +m[1]; b = +m[2]; } else if (/^\d+$/.test(part)) { a = b = +part; } else throw new Error('bad');
        if (a < 1 || b < a || b > max) throw new Error('range');
        for (i = a; i <= b; i++) if (!seen[i]) { seen[i] = 1; keep.push(i - 1); }
      });
      return keep;
    }
    function fileInput(accept, multiple) { var f = h('input', { type: 'file', accept: accept }); if (multiple) f.setAttribute('multiple', 'multiple'); return f; }
    function build() {
      panel.innerHTML = ''; out.innerHTML = '';
      var v = op.value;
      if (v === 'merge') {
        var f = fileInput('application/pdf,.pdf', true);
        var note = h('p', null, 'Files are joined in the order you select them.');
        f.addEventListener('change', function () { note.textContent = f.files.length ? f.files.length + ' PDF(s) selected.' : 'No files selected yet.'; });
        panel.appendChild(field('Choose 2 or more PDF files', f)); panel.appendChild(note);
        panel.appendChild(btn('Merge PDFs', function () {
          if (!window.PDFLib) { libFail('PDF'); return; }
          if (f.files.length < 2) { out.textContent = 'Please choose at least two PDF files to merge.'; return; }
          out.textContent = 'Merging…';
          var merged; var chain = window.PDFLib.PDFDocument.create();
          chain.then(function (doc) {
            merged = doc;
            var seq = Promise.resolve();
            Array.prototype.forEach.call(f.files, function (file) {
              seq = seq.then(function () {
                return file.arrayBuffer().then(function (buf) { return window.PDFLib.PDFDocument.load(buf); }).then(function (src) {
                  return merged.copyPages(src, src.getPageIndices()).then(function (pages) { pages.forEach(function (p) { merged.addPage(p); }); });
                });
              });
            });
            return seq;
          }).then(function () { return merged.save(); }).then(function (bytes) {
            saveBytes(bytes, 'gearqo-merged.pdf');
            out.textContent = 'Done — merged ' + f.files.length + ' files into one PDF with ' + merged.getPageCount() + ' pages.';
          }).catch(function () { out.textContent = 'Sorry — one of those files could not be read as a PDF.'; });
        }));
      }
      if (v === 'split') {
        var f2 = fileInput('application/pdf,.pdf', false);
        var pages = txt({ placeholder: 'e.g. 1-3, 5, 8-10' });
        panel.appendChild(field('Choose a PDF file', f2));
        panel.appendChild(field('Pages to keep (ranges like 1-3, 5, 8-10)', pages));
        panel.appendChild(btn('Extract pages', function () {
          if (!window.PDFLib) { libFail('PDF'); return; }
          if (!f2.files.length) { out.textContent = 'Please choose a PDF file first.'; return; }
          out.textContent = 'Working…';
          f2.files[0].arrayBuffer().then(function (buf) { return window.PDFLib.PDFDocument.load(buf); }).then(function (src) {
            var idx;
            try { idx = parseRanges(pages.value, src.getPageCount()); } catch (e) { out.textContent = 'Those page numbers do not fit this PDF (it has ' + src.getPageCount() + ' pages). Use ranges like 1-3, 5, 8-10.'; return null; }
            if (!idx.length) { out.textContent = 'Please type the pages to keep, like 1-3, 5.'; return null; }
            return window.PDFLib.PDFDocument.create().then(function (doc) {
              return doc.copyPages(src, idx).then(function (ps) { ps.forEach(function (p) { doc.addPage(p); }); return doc.save(); }).then(function (bytes) {
                saveBytes(bytes, 'gearqo-pages.pdf');
                out.textContent = 'Done — extracted ' + idx.length + ' page(s) into a new PDF.';
              });
            });
          }).catch(function () { out.textContent = 'Sorry — that PDF could not be read.'; });
        }));
      }
      if (v === 'rotate') {
        var f3 = fileInput('application/pdf,.pdf', false);
        var ang = h('select'); [['90', '90° clockwise'], ['180', '180°'], ['270', '90° anti-clockwise']].forEach(function (o) { ang.appendChild(h('option', { value: o[0] }, o[1])); });
        var pg = txt({ placeholder: 'Leave empty for all pages, or e.g. 1-2, 4' });
        panel.appendChild(field('Choose a PDF file', f3));
        panel.appendChild(field('Rotation', ang));
        panel.appendChild(field('Pages to rotate', pg));
        panel.appendChild(btn('Rotate pages', function () {
          if (!window.PDFLib) { libFail('PDF'); return; }
          if (!f3.files.length) { out.textContent = 'Please choose a PDF file first.'; return; }
          out.textContent = 'Working…';
          f3.files[0].arrayBuffer().then(function (buf) { return window.PDFLib.PDFDocument.load(buf); }).then(function (doc) {
            var idx;
            if (pg.value.trim()) { try { idx = parseRanges(pg.value, doc.getPageCount()); } catch (e) { out.textContent = 'Those page numbers do not fit this PDF (it has ' + doc.getPageCount() + ' pages).'; return; } }
            else idx = doc.getPageIndices();
            var delta = parseInt(ang.value, 10);
            idx.forEach(function (i) { var page = doc.getPage(i); page.setRotation(window.PDFLib.degrees((page.getRotation().angle + delta) % 360)); });
            doc.save().then(function (bytes) { saveBytes(bytes, 'gearqo-rotated.pdf'); out.textContent = 'Done — rotated ' + idx.length + ' page(s) by ' + delta + '°.'; });
          }).catch(function () { out.textContent = 'Sorry — that PDF could not be read.'; });
        }));
      }
      if (v === 'img2pdf') {
        var f4 = fileInput('image/*', true);
        var size = h('select'); [['fit', 'Page fits each image'], ['a4', 'A4 pages (image fitted inside)']].forEach(function (o) { size.appendChild(h('option', { value: o[0] }, o[1])); });
        panel.appendChild(field('Choose images (JPG / PNG / WEBP…)', f4));
        panel.appendChild(field('Page size', size));
        panel.appendChild(btn('Make PDF', function () {
          if (!window.PDFLib) { libFail('PDF'); return; }
          if (!f4.files.length) { out.textContent = 'Please choose at least one image.'; return; }
          out.textContent = 'Building your PDF…';
          var PDFD = window.PDFLib.PDFDocument, doc;
          PDFD.create().then(function (d) {
            doc = d;
            var seq = Promise.resolve();
            Array.prototype.forEach.call(f4.files, function (file) {
              seq = seq.then(function () {
                return file.arrayBuffer().then(function (buf) {
                  var t = (file.type || '').toLowerCase();
                  if (t.indexOf('png') > -1) return doc.embedPng(buf);
                  if (t.indexOf('jpeg') > -1 || t.indexOf('jpg') > -1) return doc.embedJpg(buf);
                  return new Promise(function (resolve, reject) {
                    var url = URL.createObjectURL(file), img = new Image();
                    img.onload = function () {
                      var cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
                      cv.getContext('2d').drawImage(img, 0, 0);
                      cv.toBlob(function (b) { URL.revokeObjectURL(url); if (!b) { reject(new Error('img')); return; } b.arrayBuffer().then(function (pb) { resolve(doc.embedPng(pb)); }, reject); }, 'image/png');
                    };
                    img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('img')); };
                    img.src = url;
                  });
                }).then(function (emb) {
                  if (size.value === 'a4') {
                    var page = doc.addPage([595.28, 841.89]);
                    var sc = Math.min((595.28 - 72) / emb.width, (841.89 - 72) / emb.height);
                    var w = emb.width * sc, hh = emb.height * sc;
                    page.drawImage(emb, { x: (595.28 - w) / 2, y: (841.89 - hh) / 2, width: w, height: hh });
                  } else {
                    var page2 = doc.addPage([emb.width, emb.height]);
                    page2.drawImage(emb, { x: 0, y: 0, width: emb.width, height: emb.height });
                  }
                });
              });
            });
            return seq;
          }).then(function () { return doc.save(); }).then(function (bytes) {
            saveBytes(bytes, 'gearqo-images.pdf');
            out.textContent = 'Done — your PDF (' + doc.getPageCount() + ' page(s)) has downloaded.';
          }).catch(function () { out.textContent = 'Sorry — one of those images could not be added.'; });
        }));
      }
      if (v === 'pdf2img') {
        var f5 = fileInput('application/pdf,.pdf', false);
        var fmt = h('select'); fmt.appendChild(h('option', { value: 'image/png' }, 'PNG')); fmt.appendChild(h('option', { value: 'image/jpeg' }, 'JPG'));
        panel.appendChild(field('Choose a PDF file', f5));
        panel.appendChild(field('Image format', fmt));
        panel.appendChild(btn('Convert pages to images', function () {
          if (!window.pdfjsLib) { libFail('PDF viewer'); return; }
          if (!f5.files.length) { out.textContent = 'Please choose a PDF file first.'; return; }
          out.textContent = 'Reading your PDF…';
          f5.files[0].arrayBuffer().then(function (buf) { return window.pdfjsLib.getDocument({ data: buf }).promise; }).then(function (pdf) {
            out.innerHTML = '';
            var total = Math.min(pdf.numPages, 50);
            var chain = Promise.resolve();
            function mkPage(p) {
              chain = chain.then(function () {
                return pdf.getPage(p).then(function (page) {
                  var vp = page.getViewport({ scale: 2 });
                  var cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
                  return page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise.then(function () {
                    var type = fmt.value, ext = type === 'image/png' ? 'png' : 'jpg';
                    var url = cv.toDataURL(type, 0.92);
                    var wrap = h('div');
                    wrap.appendChild(h('img', { src: url, style: 'max-width:100%;border:1px solid #333;border-radius:8px' }));
                    var pp = h('p'); pp.appendChild(h('a', { href: url, download: 'page-' + p + '.' + ext, 'class': 'btn' }, 'Download page ' + p)); wrap.appendChild(pp);
                    out.appendChild(wrap);
                  });
                });
              });
            }
            for (var p = 1; p <= total; p++) mkPage(p);
            chain.then(function () {
              var msg = 'Done — ' + total + ' page(s) converted.' + (pdf.numPages > 50 ? ' (Only the first 50 pages were converted.)' : '');
              out.insertBefore(h('p', null, msg), out.firstChild);
            });
          }).catch(function () { out.textContent = 'Sorry — that PDF could not be read.'; });
        }));
      }
      if (v === 'numbers') {
        var f6 = fileInput('application/pdf,.pdf', false);
        var pos = h('select'); [['bc', 'Bottom centre'], ['bl', 'Bottom left'], ['br', 'Bottom right'], ['tc', 'Top centre']].forEach(function (o) { pos.appendChild(h('option', { value: o[0] }, o[1])); });
        var start = num({ value: '1', min: '0', step: '1' });
        panel.appendChild(field('Choose a PDF file', f6));
        panel.appendChild(field('Position', pos));
        panel.appendChild(field('Start numbering from', start));
        panel.appendChild(btn('Add page numbers', function () {
          if (!window.PDFLib) { libFail('PDF'); return; }
          if (!f6.files.length) { out.textContent = 'Please choose a PDF file first.'; return; }
          out.textContent = 'Working…';
          f6.files[0].arrayBuffer().then(function (buf) { return window.PDFLib.PDFDocument.load(buf); }).then(function (doc) {
            return doc.embedFont(window.PDFLib.StandardFonts.Helvetica).then(function (font) {
              var first = parseInt(start.value, 10); if (isNaN(first)) first = 1;
              doc.getPages().forEach(function (page, i) {
                var label = String(first + i), size = 10;
                var w = page.getWidth(), tw = font.widthOfTextAtSize(label, size);
                var x = pos.value === 'bl' ? 36 : pos.value === 'br' ? w - 36 - tw : (w - tw) / 2;
                var y = pos.value === 'tc' ? page.getHeight() - 28 : 22;
                page.drawText(label, { x: x, y: y, size: size, font: font, color: window.PDFLib.rgb(0.35, 0.35, 0.35) });
              });
              return doc.save();
            }).then(function (bytes) { saveBytes(bytes, 'gearqo-numbered.pdf'); out.textContent = 'Done — page numbers added to ' + doc.getPageCount() + ' page(s).'; });
          }).catch(function () { out.textContent = 'Sorry — that PDF could not be read.'; });
        }));
      }
      if (v === 'watermark') {
        var f7 = fileInput('application/pdf,.pdf', false);
        var wm = txt({ value: 'CONFIDENTIAL', placeholder: 'Watermark text' });
        var opa = h('input', { type: 'range', min: '0.05', max: '0.6', step: '0.05', value: '0.18' });
        panel.appendChild(field('Choose a PDF file', f7));
        panel.appendChild(field('Watermark text', wm));
        panel.appendChild(field('How faint? (move right for stronger)', opa));
        panel.appendChild(btn('Add watermark', function () {
          if (!window.PDFLib) { libFail('PDF'); return; }
          if (!f7.files.length) { out.textContent = 'Please choose a PDF file first.'; return; }
          var text = wm.value.trim(); if (!text) { out.textContent = 'Please type the watermark text.'; return; }
          out.textContent = 'Working…';
          f7.files[0].arrayBuffer().then(function (buf) { return window.PDFLib.PDFDocument.load(buf); }).then(function (doc) {
            return doc.embedFont(window.PDFLib.StandardFonts.HelveticaBold).then(function (font) {
              var size = 42, o = parseFloat(opa.value);
              doc.getPages().forEach(function (page) {
                var w = page.getWidth(), hh = page.getHeight();
                var tw = font.widthOfTextAtSize(text, size);
                page.drawText(text, { x: (w - tw) / 2, y: hh / 2, size: size, font: font, color: window.PDFLib.rgb(0.55, 0.1, 0.1), opacity: o, rotate: window.PDFLib.degrees(35) });
              });
              return doc.save();
            }).then(function (bytes) { saveBytes(bytes, 'gearqo-watermarked.pdf'); out.textContent = 'Done — watermark added to ' + doc.getPageCount() + ' page(s).'; });
          }).catch(function () { out.textContent = 'Sorry — that PDF could not be read (or the text uses characters the standard font cannot draw).'; });
        }));
      }
    }
    op.addEventListener('change', build);
    build();
  }

  /* ---------- Spreadsheet (own grid + formula engine, SheetJS for xlsx) ---------- */
  function tSpreadsheet(box) {
    var out = res(box);
    var NC = 14, NR = 40;
    function colName(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
    var raw = {}, inputs = {}, sel = 'A1', computed = {};
    var tpl = h('select');
    [['blank', 'Blank sheet'], ['uae', 'UAE VAT Record template'], ['india', 'India GST Record template'], ['tax', 'Tax Record template (generic)']].forEach(function (o) { tpl.appendChild(h('option', { value: o[0] }, o[1])); });
    var openF = h('input', { type: 'file', accept: '.xlsx,.csv,.xls' });
    var toolbar = h('div', { 'class': 'row' });
    toolbar.appendChild(field('Start from', tpl));
    toolbar.appendChild(field('Open a file (.xlsx / .csv)', openF));
    box.appendChild(toolbar);
    var btnRow = h('div');
    btnRow.appendChild(btn('Export CSV', function () { doExport('csv'); }));
    btnRow.appendChild(btn('Export Excel (.xlsx)', function () { doExport('xlsx'); }));
    btnRow.appendChild(btn('Clear sheet', function () { if (window.confirm('Clear the whole sheet?')) { raw = {}; refreshAll(); out.textContent = 'Sheet cleared.'; } }));
    box.appendChild(btnRow);
    var addr = h('span', { 'class': 'addr' }, 'A1');
    var bar = h('input', { type: 'text', 'class': 'fbarin', placeholder: 'Type a value or a formula like =SUM(A1:A5)' });
    var fbar = h('div', { 'class': 'fbar' }); fbar.appendChild(addr); fbar.appendChild(bar);
    box.appendChild(fbar);
    var wrap = h('div', { 'class': 'sheetwrap' });
    var table = h('table', { 'class': 'sheet' });
    var thead = h('thead'), htr = h('tr'); htr.appendChild(h('th', null, ''));
    var c, r;
    for (c = 1; c <= NC; c++) htr.appendChild(h('th', null, colName(c)));
    thead.appendChild(htr); table.appendChild(thead);
    var tbody = h('tbody');
    for (r = 1; r <= NR; r++) {
      var tr = h('tr'); tr.appendChild(h('th', null, String(r)));
      for (c = 1; c <= NC; c++) {
        (function (ref) {
          var td = h('td');
          var inp = h('input', { 'class': 'scell', 'data-ref': ref });
          inp.addEventListener('focus', function () { sel = ref; addr.textContent = ref; inp.value = raw[ref] != null ? String(raw[ref]) : ''; bar.value = inp.value; });
          inp.addEventListener('input', function () { bar.value = inp.value; });
          inp.addEventListener('change', function () { commit(ref, inp.value); });
          inp.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
              e.preventDefault(); commit(ref, inp.value);
              var mm = /^([A-Z]+)([0-9]+)$/.exec(ref), below = mm[1] + Math.min(NR, (+mm[2]) + 1);
              if (below !== ref && inputs[below]) inputs[below].focus(); else inp.blur();
            }
          });
          inp.addEventListener('blur', function () { commit(ref, inp.value); showComputed(ref); });
          inputs[ref] = inp; td.appendChild(inp); tr.appendChild(td);
        })(colName(c) + r);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody); wrap.appendChild(table); box.appendChild(wrap);
    function commit(ref, val) {
      if (val === '' || val == null) { delete raw[ref]; } else { raw[ref] = val; }
      recompute();
    }
    function disp(v) {
      if (v === '' || v == null) return '';
      if (typeof v === 'number') return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
      return String(v);
    }
    function showComputed(ref) { if (document.activeElement !== inputs[ref]) inputs[ref].value = disp(computed[ref]); }
    function recompute() {
      computed = TV.sheetCompute(raw);
      Object.keys(inputs).forEach(function (ref) { if (ref !== sel || document.activeElement !== inputs[ref]) inputs[ref].value = disp(computed[ref]); });
    }
    function refreshAll() { recompute(); Object.keys(inputs).forEach(function (ref) { inputs[ref].value = disp(computed[ref]); }); addr.textContent = 'A1'; bar.value = ''; }
    bar.addEventListener('change', function () { commit(sel, bar.value); inputs[sel].value = disp(computed[sel]); });
    function aoa() {
      var rows = [], rr, cc, lastR = 0, lastC = 0;
      Object.keys(raw).forEach(function (ref) { var m = /^([A-Z]+)([0-9]+)$/.exec(ref); var cn = 0; for (var i = 0; i < m[1].length; i++) cn = cn * 26 + (m[1].charCodeAt(i) - 64); lastR = Math.max(lastR, +m[2]); lastC = Math.max(lastC, cn); });
      for (rr = 1; rr <= lastR; rr++) { var row = []; for (cc = 1; cc <= lastC; cc++) { var v = computed[colName(cc) + rr]; row.push(v === '' || v == null ? null : v); } rows.push(row); }
      return rows;
    }
    function doExport(kind) {
      var data = aoa();
      if (!data.length) { out.textContent = 'The sheet is empty — type something first.'; return; }
      if (kind === 'csv') {
        var csv = data.map(function (row) {
          return row.map(function (v) { if (v == null) return ''; var s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
        }).join('\r\n');
        var url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        download(url, 'gearqo-sheet.csv'); setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        out.textContent = 'CSV downloaded.';
      } else {
        if (!window.XLSX) { out.textContent = 'The Excel library could not be loaded. Please check your internet connection and reload this page, then try again.'; return; }
        var ws = window.XLSX.utils.aoa_to_sheet(data);
        var wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
        window.XLSX.writeFile(wb, 'gearqo-sheet.xlsx');
        out.textContent = 'Excel file downloaded.';
      }
    }
    openF.addEventListener('change', function () {
      if (!openF.files.length) return;
      if (!window.XLSX) { out.textContent = 'The Excel library could not be loaded. Please check your internet connection and reload this page, then try again.'; return; }
      var file = openF.files[0];
      file.arrayBuffer().then(function (buf) {
        var wb = window.XLSX.read(buf);
        var ws = wb.Sheets[wb.SheetNames[0]];
        var rows = window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true });
        raw = {};
        rows.slice(0, NR).forEach(function (row, ri) {
          (row || []).slice(0, NC).forEach(function (v, ci) { if (v != null && v !== '') raw[colName(ci + 1) + (ri + 1)] = (v instanceof Date) ? v.toISOString().slice(0, 10) : String(v); });
        });
        refreshAll();
        out.textContent = 'Opened ' + file.name + ' — values were imported (formulas from Excel arrive as their last calculated values).';
      }).catch(function () { out.textContent = 'Sorry — that file could not be opened.'; });
    });
    function loadTemplate(name) {
      raw = {};
      function set(ref, v) { raw[ref] = v; }
      var i, rr;
      if (name === 'uae') {
        ['Date', 'Invoice No', 'Description', 'Amount (AED)', 'VAT 5%', 'Total (AED)'].forEach(function (t, ci) { set(colName(ci + 1) + '1', t); });
        set('A2', '2026-01-05'); set('B2', 'INV-001'); set('C2', 'Office supplies'); set('D2', '1000');
        set('A3', '2026-01-12'); set('B3', 'INV-002'); set('C3', 'Delivery service'); set('D3', '2500');
        for (rr = 2; rr <= 8; rr++) { set('E' + rr, '=IF(D' + rr + '="","",ROUND(D' + rr + '*0.05,2))'); set('F' + rr, '=IF(D' + rr + '="","",D' + rr + '+E' + rr + ')'); }
        set('C9', 'TOTALS'); set('D9', '=SUM(D2:D8)'); set('E9', '=SUM(E2:E8)'); set('F9', '=SUM(F2:F8)');
        out.textContent = 'UAE VAT Record loaded. Type an amount in column D and the 5% VAT and total fill themselves. The TOTALS row shows your output VAT (the E column total) for your VAT return.';
      }
      if (name === 'india') {
        ['Date', 'Invoice No', 'Description', 'Taxable Value', 'GST Rate %', 'Supply', 'CGST', 'SGST', 'IGST', 'Total'].forEach(function (t, ci) { set(colName(ci + 1) + '1', t); });
        set('A2', '2026-01-05'); set('B2', 'INV-001'); set('C2', 'Product sale (same state)'); set('D2', '10000'); set('E2', '18'); set('F2', 'Intra');
        set('A3', '2026-01-09'); set('B3', 'INV-002'); set('C3', 'Service (other state)'); set('D3', '5000'); set('E3', '28'); set('F3', 'Inter');
        for (i = 2; i <= 8; i++) {
          set('G' + i, '=IF(D' + i + '="","",IF(F' + i + '="Intra",ROUND(D' + i + '*E' + i + '/200,2),0))');
          set('H' + i, '=IF(D' + i + '="","",IF(F' + i + '="Intra",ROUND(D' + i + '*E' + i + '/200,2),0))');
          set('I' + i, '=IF(D' + i + '="","",IF(F' + i + '="Inter",ROUND(D' + i + '*E' + i + '/100,2),0))');
          set('J' + i, '=IF(D' + i + '="","",D' + i + '+G' + i + '+H' + i + '+I' + i + ')');
          if (i >= 4) { set('E' + i, '18'); set('F' + i, 'Intra'); }
        }
        set('C9', 'TOTALS'); set('D9', '=SUM(D2:D8)'); set('G9', '=SUM(G2:G8)'); set('H9', '=SUM(H2:H8)'); set('I9', '=SUM(I2:I8)'); set('J9', '=SUM(J2:J8)');
        out.textContent = 'India GST Record loaded. For each sale: taxable value in D, GST slab (5, 12, 18 or 28) in E, and Intra (same state → CGST + SGST) or Inter (other state → IGST) in F. Totals for CGST, SGST and IGST are in row 9.';
      }
      if (name === 'tax') {
        ['Date', 'Invoice No', 'Description', 'Amount', 'Tax %', 'Tax', 'Total'].forEach(function (t, ci) { set(colName(ci + 1) + '1', t); });
        set('A2', '2026-01-05'); set('B2', 'INV-001'); set('C2', 'Sample sale'); set('D2', '1000'); set('E2', '10');
        for (i = 2; i <= 8; i++) { set('F' + i, '=IF(D' + i + '="","",ROUND(D' + i + '*E' + i + '/100,2))'); set('G' + i, '=IF(D' + i + '="","",D' + i + '+F' + i + ')'); if (i >= 3) set('E' + i, '10'); }
        set('C9', 'TOTALS'); set('D9', '=SUM(D2:D8)'); set('F9', '=SUM(F2:F8)'); set('G9', '=SUM(G2:G8)');
        out.textContent = 'Generic Tax Record loaded — set any tax rate per row in column E.';
      }
      refreshAll();
    }
    tpl.addEventListener('change', function () { loadTemplate(tpl.value); });
    refreshAll();
    out.textContent = 'Type in any cell. Start with = for a formula: =SUM(A1:A5), =A1*B1, =IF(A1>100,"High","Low"). Nothing is uploaded — the sheet lives in this page.';
  }

  /* ---------- Document Writer (rich text → print/PDF or Word .doc) ---------- */
  function tDocWriter(box) {
    var out = res(box);
    var fname = txt({ value: 'document', placeholder: 'File name' });
    box.appendChild(field('File name (for downloads)', fname));
    var bar = h('div', { 'class': 'tbar' });
    function cmdBtn(label, cmd, val) {
      var b = h('button', { 'class': 'btn', type: 'button' }, label);
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });
      b.addEventListener('click', function () { document.execCommand(cmd, false, val || null); editor.focus(); updCount(); });
      bar.appendChild(b); return b;
    }
    cmdBtn('B', 'bold'); cmdBtn('I', 'italic'); cmdBtn('U', 'underline');
    cmdBtn('H1', 'formatBlock', 'H1'); cmdBtn('H2', 'formatBlock', 'H2'); cmdBtn('Text', 'formatBlock', 'P');
    cmdBtn('• List', 'insertUnorderedList'); cmdBtn('1. List', 'insertOrderedList');
    cmdBtn('Left', 'justifyLeft'); cmdBtn('Centre', 'justifyCenter'); cmdBtn('Right', 'justifyRight');
    cmdBtn('Clear style', 'removeFormat');
    box.appendChild(bar);
    var editor = h('div', { 'class': 'docpaper', contenteditable: 'true' });
    editor.innerHTML = '<h1>Untitled document</h1><p>Start writing here. Use the buttons above to style your text, then print it or save it as a Word file.</p>';
    box.appendChild(editor);
    var count = h('p', null, '');
    box.appendChild(count);
    function updCount() {
      var t = editor.textContent || '';
      count.textContent = 'Words: ' + (t.match(/\S+/g) || []).length + ' · Characters: ' + t.length;
    }
    editor.addEventListener('input', updCount); updCount();
    var row = h('div');
    row.appendChild(btn('Print / Save as PDF', function () {
      var ifr = h('iframe', { style: 'position:fixed;right:0;bottom:0;width:0;height:0;border:0' });
      document.body.appendChild(ifr);
      var d = ifr.contentWindow.document;
      d.open();
      d.write('<!doctype html><html><head><title>' + (fname.value || 'document') + '</title><style>body{font-family:Georgia,serif;color:#000;padding:28px;line-height:1.6}h1{font-size:24px}h2{font-size:19px}</style></head><body>' + editor.innerHTML + '</body></html>');
      d.close();
      setTimeout(function () { try { ifr.contentWindow.focus(); ifr.contentWindow.print(); } catch (e) { out.textContent = 'Printing was blocked — copy your text into a document app to print it.'; } setTimeout(function () { ifr.remove(); }, 1500); }, 250);
      out.textContent = 'In the print window, choose "Save as PDF" to save a PDF, or pick your printer.';
    }));
    row.appendChild(btn('Download Word (.doc)', function () {
      var name = (fname.value || 'document').replace(/[\\/:*?"<>|]/g, '') || 'document';
      var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>' + name + '</title></head><body>' + editor.innerHTML + '</body></html>';
      var url = URL.createObjectURL(new Blob(['\ufeff', html], { type: 'application/msword' }));
      download(url, name + '.doc'); setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      out.textContent = 'Word file downloaded — it opens in Microsoft Word, LibreOffice and Google Docs.';
    }));
    row.appendChild(btn('Clear page', function () { if (window.confirm('Clear the whole page?')) { editor.innerHTML = '<p></p>'; updCount(); editor.focus(); } }));
    box.appendChild(row);
  }

  /* SEO Checker (2026-12-26): reads a public page through the gearqo-seo
     helper Worker (browsers cannot fetch other sites directly), then runs
     every check locally on the returned HTML. Nothing is stored. */
  function tSeoChecker(box) {
    var out = res(box);
    var WORKER = 'https://gearqo-seo.webtechqo.workers.dev/';
    var input = txt({ placeholder: 'example.com or https://your-website.com/', 'aria-label': 'Website address to check', autocomplete: 'off', spellcheck: 'false', inputmode: 'url' });
    var goBtn = btn('Check SEO', run);
    box.appendChild(field('Website address', input));
    box.appendChild(goBtn);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); run(); } });
    lines(out, ['Enter any website address above and tap "Check SEO". You will get a score out of 100 and a plain-English list of what to fix first.']);

    function workerFetch(target, max) {
      var q = WORKER + '?url=' + encodeURIComponent(target) + (max ? '&max=' + max : '');
      return fetch(q).then(function (r) { return r.json(); });
    }
    function say(msg) { out.innerHTML = ''; out.appendChild(h('p', null, msg)); }

    function run() {
      var raw = (input.value || '').trim();
      if (!raw) { say('Please type a website address first.'); return; }
      var addr = raw;
      if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(addr)) addr = 'https://' + addr.replace(/^\/+/, '');
      var u;
      try { u = new URL(addr); } catch (e) { say('That does not look like a web address. Try something like example.com or https://example.com/'); return; }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') { say('Only http:// and https:// pages can be checked.'); return; }
      goBtn.disabled = true; goBtn.textContent = 'Checking…';
      say('Reading ' + u.href + ' — one moment…');
      workerFetch(u.href).then(function (page) {
        if (!page || !page.ok) {
          say('Sorry — ' + ((page && page.error) || 'that page could not be fetched.'));
          return null;
        }
        if (page.status !== 200) {
          say('That address answered with an error (HTTP ' + page.status + '). Check the address and try again.');
          return null;
        }
        if ((page.contentType || '').indexOf('html') === -1) {
          say('That address did not return a web page — it returned "' + (page.contentType || 'unknown type') + '".');
          return null;
        }
        var origin;
        try { origin = new URL(page.finalUrl).origin; } catch (e) { origin = u.origin; }
        return Promise.all([
          workerFetch(origin + '/robots.txt', 30000).catch(function () { return null; }),
          workerFetch(origin + '/sitemap.xml', 30000).catch(function () { return null; })
        ]).then(function (extra) {
          report(page, extra[0], extra[1]);
        });
      }).catch(function () {
        say('Sorry — the check could not be completed. Please try again in a moment.');
      }).then(function () {
        goBtn.disabled = false; goBtn.textContent = 'Check SEO';
      });
    }

    function report(page, robotsRes, sitemapRes) {
      var doc = new DOMParser().parseFromString(page.body || '', 'text/html');
      function meta(sel) { var el = doc.querySelector(sel); return el ? (el.getAttribute('content') || '').trim() : ''; }
      function metaAny(names, attr) {
        for (var i = 0; i < names.length; i++) {
          var el = doc.querySelector('meta[' + attr + '="' + names[i] + '"]');
          if (el && (el.getAttribute('content') || '').trim()) return (el.getAttribute('content') || '').trim();
        }
        return '';
      }
      var items = [];
      function add(group, pts, max, name, note) { items.push({ group: group, pts: pts, max: max, name: name, note: note }); }

      /* Title — 12 */
      var title = (doc.title || '').trim();
      if (!title) add('bad', 0, 12, 'Page title', 'No title found. The title is the big blue link people see in Google results — every page needs one.');
      else if (title.length < 30) add('warn', 6, 12, 'Page title', 'Title found ("' + title + '") but it is short (' + title.length + ' characters). Aim for about 30–60 characters so it describes the page fully.');
      else if (title.length > 60) add('warn', 6, 12, 'Page title', 'Title found but it is long (' + title.length + ' characters). Google usually cuts titles after about 60 characters — shorten it a little.');
      else add('good', 12, 12, 'Page title', '"' + title + '" — a good length (' + title.length + ' characters).');

      /* Meta description — 12 */
      var desc = meta('meta[name="description"]');
      if (!desc) add('bad', 0, 12, 'Meta description', 'No meta description found. This is the short text under your link in Google results — without it, Google guesses.');
      else if (desc.length < 70) add('warn', 6, 12, 'Meta description', 'Description found but it is short (' + desc.length + ' characters). Aim for about 70–160 characters that make people want to click.');
      else if (desc.length > 160) add('warn', 6, 12, 'Meta description', 'Description found but it is long (' + desc.length + ' characters). Google usually shows about 160 — the end may be cut off.');
      else add('good', 12, 12, 'Meta description', 'Present and a good length (' + desc.length + ' characters).');

      /* One H1 — 10 */
      var h1s = doc.querySelectorAll('h1');
      if (h1s.length === 0) add('bad', 0, 10, 'Main heading (H1)', 'No H1 heading found. A page should have one clear main heading that says what the page is about.');
      else if (h1s.length > 1) add('warn', 5, 10, 'Main heading (H1)', h1s.length + ' H1 headings found. One clear main heading is best — keep one H1 and use H2/H3 for the rest.');
      else add('good', 10, 10, 'Main heading (H1)', 'Exactly one H1: "' + (h1s[0].textContent || '').trim().slice(0, 80) + '".');

      /* Image alt text — 10 */
      var imgs = doc.querySelectorAll('img');
      var noAlt = 0;
      imgs.forEach(function (im) { if (!im.hasAttribute('alt')) noAlt++; });
      if (imgs.length === 0) add('good', 10, 10, 'Image alt text', 'No images on this page, so nothing to check here.');
      else if (noAlt === 0) add('good', 10, 10, 'Image alt text', 'All ' + imgs.length + ' images have alt text. Search engines and screen readers can understand them.');
      else if (noAlt * 2 <= imgs.length) add('warn', 5, 10, 'Image alt text', noAlt + ' of ' + imgs.length + ' images have no alt text. Add a short description to each so Google and screen readers know what the picture shows.');
      else add('bad', 0, 10, 'Image alt text', noAlt + ' of ' + imgs.length + ' images have no alt text — most pictures on the page are invisible to Google. Add a short description to each.');

      /* Canonical — 8 */
      var canon = doc.querySelector('link[rel="canonical"]');
      if (canon && canon.getAttribute('href')) add('good', 8, 8, 'Canonical link', 'Present. It tells Google which address is the main one for this page.');
      else add('warn', 4, 8, 'Canonical link', 'No canonical link found. Adding one tells Google the main address of this page and prevents duplicate-page confusion.');

      /* Open Graph — 10 */
      var ogT = metaAny(['og:title'], 'property'), ogD = metaAny(['og:description'], 'property'), ogI = metaAny(['og:image'], 'property');
      var ogCount = (ogT ? 1 : 0) + (ogD ? 1 : 0) + (ogI ? 1 : 0);
      if (ogCount === 3 && /\.svg($|\?)/i.test(ogI)) add('warn', 5, 10, 'Social sharing (Open Graph)', 'Sharing tags are present, but the share image is an SVG file. Many apps will not preview an SVG — use a PNG image, about 1200×630 pixels.');
      else if (ogCount === 3) add('good', 10, 10, 'Social sharing (Open Graph)', 'Title, description and image tags are all present, so links shared on WhatsApp, Facebook and X look proper.');
      else if (ogCount === 0) add('bad', 0, 10, 'Social sharing (Open Graph)', 'No Open Graph tags found. Without them, links shared on WhatsApp, Facebook and X show no proper title, text or picture.');
      else add('warn', 5, 10, 'Social sharing (Open Graph)', 'Some sharing tags are missing (title: ' + (ogT ? 'yes' : 'no') + ', description: ' + (ogD ? 'yes' : 'no') + ', image: ' + (ogI ? 'yes' : 'no') + '). Add all three so shared links look complete.');

      /* Heading order — 6 */
      var heads = doc.querySelectorAll('h1,h2,h3,h4,h5,h6');
      var prev = 0, skip = '';
      heads.forEach(function (el) {
        var lvl = +el.tagName.charAt(1);
        if (prev && lvl > prev + 1 && !skip) skip = 'an H' + prev + ' is followed directly by an H' + lvl;
        prev = lvl;
      });
      if (!heads.length) add('warn', 3, 6, 'Heading order', 'No headings found at all. Headings break the page into clear sections for readers and Google.');
      else if (skip) add('warn', 3, 6, 'Heading order', 'Headings jump levels (' + skip + '). Keep the order tidy: H1, then H2, then H3.');
      else add('good', 6, 6, 'Heading order', heads.length + ' headings in a tidy order.');

      /* JSON-LD — 6 */
      if (doc.querySelector('script[type="application/ld+json"]')) add('good', 6, 6, 'Structured data (JSON-LD)', 'Present. This extra information helps Google understand the page and can earn richer results.');
      else add('warn', 3, 6, 'Structured data (JSON-LD)', 'No structured data found. Adding JSON-LD helps Google understand the page — it is a bonus, not a must.');

      /* Meta robots — 6 */
      var robotsMeta = meta('meta[name="robots"]').toLowerCase();
      if (robotsMeta.indexOf('noindex') !== -1) add('bad', 0, 6, 'Search engine permission', 'This page has a "noindex" tag — it is telling Google NOT to show it in search results. Remove it if you want the page found.');
      else add('good', 6, 6, 'Search engine permission', 'Nothing on the page blocks Google from showing it in search results.');

      /* Viewport — 6 */
      if (doc.querySelector('meta[name="viewport"]')) add('good', 6, 6, 'Mobile-friendly tag', 'The viewport tag is present, so the page can adapt to phone screens.');
      else add('bad', 0, 6, 'Mobile-friendly tag', 'No viewport tag found. Without it the page will not adapt properly to phones — and most visitors use phones.');

      /* Twitter card — 4 */
      if (metaAny(['twitter:card'], 'name')) add('good', 4, 4, 'X (Twitter) card tags', 'Present, so links shared on X can show a proper preview.');
      else add('warn', 2, 4, 'X (Twitter) card tags', 'No twitter:card tag found. Adding one makes links shared on X show a proper preview.');

      /* Lang — 3 */
      var lang = (doc.documentElement.getAttribute('lang') || '').trim();
      if (lang) add('good', 3, 3, 'Page language', 'The page declares its language ("' + lang + '"), which helps Google and screen readers.');
      else add('warn', 0, 3, 'Page language', 'The page does not declare its language. Add a lang attribute to the html tag, e.g. lang="en".');

      /* Page size — 3 */
      var kb = Math.round((page.bytes || 0) / 1024);
      if (page.bytes <= 300 * 1024) add('good', 3, 3, 'Page size', 'The page code is about ' + kb + ' KB — a healthy size that loads fast.');
      else if (page.bytes <= 800 * 1024) add('warn', 1.5, 3, 'Page size', 'The page code is about ' + kb + ' KB — a little heavy. Smaller pages load faster, especially on phones.');
      else add('bad', 0, 3, 'Page size', 'The page code is about ' + kb + ' KB — heavy. Heavy pages load slowly and can push visitors away.');

      /* robots.txt — 2 */
      if (robotsRes && robotsRes.ok && robotsRes.status === 200) add('good', 2, 2, 'robots.txt file', 'Found. This file guides search engines around the site.');
      else add('warn', 0, 2, 'robots.txt file', 'No robots.txt found at the site root. Adding one helps guide search engines around the site.');

      /* sitemap — 2 */
      if (sitemapRes && sitemapRes.ok && sitemapRes.status === 200) add('good', 2, 2, 'Sitemap file', 'Found. A sitemap lists the site\'s pages so Google can find them all.');
      else add('warn', 0, 2, 'Sitemap file', 'No sitemap.xml found at the site root. A sitemap lists your pages so Google can find them all.');

      var total = 0, maxTotal = 0;
      items.forEach(function (it) { total += it.pts; maxTotal += it.max; });
      var score = Math.round(100 * total / maxTotal);

      out.innerHTML = '';
      out.appendChild(h('p', null, 'SEO score for ' + page.finalUrl));
      var big = h('div', { 'class': 'big' }, score + ' / 100');
      out.appendChild(big);
      out.appendChild(h('p', null, 'How the score works: the checks that matter most — the title, the description, one clear main heading and image alt text — carry the most points. Fix the red items first.'));
      var groups = [['bad', '🔴 Fix first'], ['warn', '🟡 Warnings'], ['good', '🟢 Good']];
      groups.forEach(function (g) {
        var list = items.filter(function (it) { return it.group === g[0]; });
        if (!list.length) return;
        out.appendChild(h('h3', null, g[1]));
        list.forEach(function (it) {
          var p = h('p', null);
          p.appendChild(h('b', null, it.name + ' — '));
          p.appendChild(document.createTextNode(it.note));
          out.appendChild(p);
        });
      });
      out.appendChild(h('p', null, 'Checked just now, live. Nothing about this check is stored.'));
    }
  }


  /* Social SEO Checker (2026-12-26): paste a YouTube, Instagram or Facebook
     link; the gearqo-seo Worker's /social endpoint fetches the public page
     (browsers cannot fetch other sites directly) and every check runs
     locally on what actually came back. Nothing is stored. Instagram and
     Facebook expose only Open Graph data publicly — when they answer with
     a login wall there is nothing honest to score, and the tool says so. */
  function tSocialSeoChecker(box) {
    var out = res(box);
    var WORKER = 'https://gearqo-seo.webtechqo.workers.dev/';
    var PLATFORMS = [
      { id: 'youtube', label: 'YouTube', ph: 'https://www.youtube.com/watch?v=… or a Shorts link' },
      { id: 'instagram', label: 'Instagram', ph: 'https://www.instagram.com/reel/…' },
      { id: 'facebook', label: 'Facebook', ph: 'https://www.facebook.com/…' }
    ];
    var current = 'youtube';
    var tabRow = h('div', { 'class': 'social-tabs', role: 'tablist', 'aria-label': 'Choose a platform' });
    tabRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px';
    var tabBtns = {};
    PLATFORMS.forEach(function (pl) {
      var b = btn(pl.label, function () { setPlatform(pl.id, true); });
      b.setAttribute('role', 'tab');
      tabBtns[pl.id] = b;
      tabRow.appendChild(b);
    });
    box.appendChild(tabRow);
    var input = txt({ placeholder: PLATFORMS[0].ph, 'aria-label': 'Video or post link to check', autocomplete: 'off', spellcheck: 'false', inputmode: 'url' });
    var goBtn = btn('Check SEO', run);
    box.appendChild(field('Video or post link', input));
    box.appendChild(goBtn);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); run(); } });
    function setPlatform(id, focusInput) {
      current = id;
      PLATFORMS.forEach(function (pl) {
        var b = tabBtns[pl.id], on = pl.id === id;
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.style.cssText = on ? 'background:linear-gradient(180deg,#f7e7bb,#cfa14f);color:#171106;border-color:#cfa14f;font-weight:700' : '';
        if (on) input.placeholder = pl.ph;
      });
      if (focusInput) input.focus();
    }
    setPlatform('youtube', false);
    lines(out, ['Choose a platform, paste a link above and tap "Check SEO". You will get a score out of 100 and a plain-English list of what to fix first. Checks use only public data from the link — no login needed.']);

    function say(msg) { out.innerHTML = ''; out.appendChild(h('p', null, msg)); }
    function detect(u) {
      var host = (u.hostname || '').toLowerCase();
      if (host === 'youtu.be' || host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com') return 'youtube';
      if (host === 'instagram.com' || host === 'www.instagram.com') return 'instagram';
      if (host === 'facebook.com' || host === 'www.facebook.com' || host === 'fb.watch' || host === 'fb.com') return 'facebook';
      return '';
    }
    function run() {
      var raw = (input.value || '').trim();
      if (!raw) { say('Please paste a YouTube, Instagram or Facebook link first.'); return; }
      var addr = raw;
      if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(addr)) addr = 'https://' + addr.replace(/^\/+/, '');
      var u;
      try { u = new URL(addr); } catch (e) { say('That does not look like a link. Try something like https://www.youtube.com/watch?v=…'); return; }
      var platform = detect(u);
      if (!platform) { say('That link is not from YouTube, Instagram or Facebook. This checker only scores those three — for a normal website, use the SEO Checker tool instead.'); return; }
      var note = '';
      if (platform !== current) { setPlatform(platform, false); var PLABEL = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook' }; note = 'That is a ' + PLABEL[platform] + ' link, so we ran the ' + PLABEL[platform] + ' checks for you.'; }
      goBtn.disabled = true; goBtn.textContent = 'Checking…';
      say('Reading ' + u.href + ' — one moment…');
      fetch(WORKER + 'social?url=' + encodeURIComponent(u.href)).then(function (r) { return r.json(); }).then(function (page) {
        if (!page || !page.ok) { say('Sorry — ' + ((page && page.error) || 'that link could not be fetched.')); return; }
        if (platform === 'youtube') reportYouTube(page, u, note);
        else reportSocial(page, platform, note);
      }).catch(function () {
        say('Sorry — the check could not be completed. Please try again in a moment.');
      }).then(function () {
        goBtn.disabled = false; goBtn.textContent = 'Check SEO';
      });
    }

    function renderScore(page, platformLabel, items, note) {
      var total = 0, maxTotal = 0;
      items.forEach(function (it) { total += it.pts; maxTotal += it.max; });
      var score = maxTotal ? Math.round(100 * total / maxTotal) : 0;
      out.innerHTML = '';
      out.appendChild(h('p', null, platformLabel + ' SEO score for ' + page.finalUrl));
      if (note) out.appendChild(h('p', null, note));
      var C = 2 * Math.PI * 52;
      var col = score >= 80 ? '#8bc34a' : (score >= 50 ? '#e9c883' : '#e57373');
      var ring = h('div');
      ring.style.cssText = 'display:flex;justify-content:center;margin:10px 0 4px';
      ring.innerHTML = '<svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label="Score ' + score + ' out of 100">'
        + '<circle cx="70" cy="70" r="52" fill="none" stroke="#2a3040" stroke-width="11"/>'
        + '<circle cx="70" cy="70" r="52" fill="none" stroke="' + col + '" stroke-width="11" stroke-linecap="round" stroke-dasharray="' + (score / 100 * C).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 70 70)"/>'
        + '<text x="70" y="70" text-anchor="middle" dominant-baseline="central" font-size="34" font-weight="800" fill="#fff">' + score + '</text>'
        + '<text x="70" y="94" text-anchor="middle" font-size="12" fill="#9aa7ba">out of 100</text></svg>';
      out.appendChild(ring);
      out.appendChild(h('p', null, 'How the score works: the checks that matter most for search and sharing carry the most points. Fix the red items first.'));
      var groups = [['bad', '🔴 Fix first'], ['warn', '🟡 Warnings'], ['good', '🟢 Good']];
      groups.forEach(function (g) {
        var list = items.filter(function (it) { return it.group === g[0]; });
        if (!list.length) return;
        out.appendChild(h('h3', null, g[1]));
        list.forEach(function (it) {
          var p = h('p', null);
          p.appendChild(h('b', null, it.name + ' — '));
          p.appendChild(document.createTextNode(it.note));
          out.appendChild(p);
        });
      });
      out.appendChild(h('p', null, 'Checked just now, live, from public data only. Nothing about this check is stored.'));
    }

    function extractPlayer(html) {
      var key = 'ytInitialPlayerResponse';
      var i = html.indexOf(key);
      if (i < 0) return null;
      i = html.indexOf('{', i);
      if (i < 0) return null;
      var depth = 0, inStr = false, esc = false;
      for (var j = i; j < html.length; j++) {
        var c = html.charAt(j);
        if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; }
        else if (c === '"') inStr = true;
        else if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) { try { return JSON.parse(html.slice(i, j + 1)); } catch (e) { return null; } } }
      }
      return null;
    }
    function metaOf(doc, sel) { var el = doc.querySelector(sel); return el ? (el.getAttribute('content') || '').trim() : ''; }
    function hashtagsIn(text) {
      var m = String(text || '').match(/#[\p{L}\p{N}_]+/gu);
      return m || [];
    }

    function reportYouTube(page, u, note) {
      if (page.status !== 200) { say('YouTube answered with an error (HTTP ' + page.status + '). Check the link and try again.'); return; }
      var html = page.body || '';
      var pr = extractPlayer(html);
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var vd = (pr && pr.videoDetails) || {};
      var mf = (pr && pr.microformat && pr.microformat.playerMicroformatRenderer) || {};
      var title = (vd.title || metaOf(doc, 'meta[property="og:title"]') || '').trim();
      var desc = (vd.shortDescription || '').trim();
      if (!title && !desc && !pr) { say('YouTube did not give us this video\u2019s details this time — it sometimes hides them from automated readers. Please try again in a moment.'); return; }
      var keywords = vd.keywords || [];
      var items = [];
      function add(group, pts, max, name, note2) { items.push({ group: group, pts: pts, max: max, name: name, note: note2 }); }

      /* Title — 20 */
      if (!title) add('bad', 0, 20, 'Video title', 'No title could be read. The title is the biggest factor in whether people find and click a video — every video needs a clear one.');
      else if (title.length >= 30 && title.length <= 60) add('good', 20, 20, 'Video title', '"' + title + '" — a good length (' + title.length + ' characters).');
      else if (title.length < 30) add('warn', 12, 20, 'Video title', 'Title found ("' + title + '") but it is short (' + title.length + ' characters). Aim for about 30–60 characters with the words people actually search for.');
      else if (title.length <= 80) add('warn', 12, 20, 'Video title', 'Title found but it is long (' + title.length + ' characters). YouTube and Google cut titles off — aim for about 30–60 characters.');
      else add('warn', 8, 20, 'Video title', 'Title is very long (' + title.length + ' characters). Most of it will be cut off in search results — shorten it to about 30–60 characters.');

      /* Description — 20 */
      if (!desc) add('bad', 0, 20, 'Description', 'No description could be read. The first lines of the description help YouTube and Google understand the video — write at least a few sentences.');
      else if (desc.length >= 200) add('good', 20, 20, 'Description', 'A full description (' + desc.length + ' characters). YouTube and Google can understand what the video is about.');
      else if (desc.length >= 100) add('warn', 12, 20, 'Description', 'Description found but it is short (' + desc.length + ' characters). 200+ characters with your key words and links works better.');
      else add('warn', 6, 20, 'Description', 'Description is very short (' + desc.length + ' characters). Add a few sentences about the video — aim for 200+ characters.');

      /* Tags — 20 */
      var tagChars = keywords.join(',').length;
      if (!keywords.length) add('bad', 0, 20, 'Tags', 'No tags found. Tags help YouTube understand the topic — add 5–15 tags people would search for.');
      else if (keywords.length >= 5 && keywords.length <= 15 && tagChars <= 500) add('good', 20, 20, 'Tags', keywords.length + ' tags (' + tagChars + ' characters) — a healthy set.');
      else if (keywords.length < 5) add('warn', 10, 20, 'Tags', 'Only ' + keywords.length + ' tag(s) found. Add a few more — 5–15 focused tags is the sweet spot.');
      else if (tagChars > 500) add('warn', 10, 20, 'Tags', keywords.length + ' tags using ' + tagChars + ' characters — YouTube\u2019s tag limit is 500 characters, so some may be ignored. Trim the weakest ones.');
      else add('warn', 14, 20, 'Tags', keywords.length + ' tags found — that is a lot. 5–15 focused tags usually beat a long list.');

      /* Links in description — 10 */
      var linkCount = (desc.match(/https?:\/\//g) || []).length;
      if (linkCount > 0) add('good', 10, 10, 'Links in description', linkCount + ' link(s) in the description — good for sending viewers to your site, channel or socials.');
      else add('warn', 4, 10, 'Links in description', 'No links in the description. Adding a useful link (your website, channel or another video) gives viewers somewhere to go next.');

      /* Hashtags — 10 */
      var tags3 = hashtagsIn(title).concat(hashtagsIn(desc));
      if (tags3.length >= 1 && tags3.length <= 3) add('good', 10, 10, 'Hashtags', tags3.length + ' hashtag(s) (' + tags3.slice(0, 3).join(' ') + ') — the right amount; YouTube shows up to 3 above the title.');
      else if (tags3.length === 0) add('warn', 4, 10, 'Hashtags', 'No hashtags in the title or description. Adding 1–3 (like #shorts or your topic) helps YouTube group the video with similar ones.');
      else add('warn', 6, 10, 'Hashtags', tags3.length + ' hashtags found. YouTube only shows the first 3 and may ignore hashtags entirely if there are too many — keep it to 1–3.');

      /* Captions — 10 */
      var tracks = pr && pr.captions && pr.captions.playerCaptionsTracklistRenderer && pr.captions.playerCaptionsTracklistRenderer.captionTracks;
      if (tracks && tracks.length) add('good', 10, 10, 'Captions / subtitles', 'Captions are available (' + tracks.length + ' track(s)). Captions help viewers who watch on mute and help YouTube understand the words in the video.');
      else add('warn', 4, 10, 'Captions / subtitles', 'No captions found on this video. Add captions/subtitles — many people watch on mute, and captions help YouTube understand your content.');

      /* Channel — 5 */
      var author = (vd.author || mf.ownerChannelName || '').trim();
      if (author) add('good', 5, 5, 'Channel name', 'Posted by "' + author + '". A clear channel name builds trust and helps viewers remember you.');
      else add('warn', 0, 5, 'Channel name', 'The channel name could not be read from the public page.');

      /* Upload date — 5 */
      var upDate = mf.uploadDate || mf.publishDate || '';
      if (upDate) add('good', 5, 5, 'Upload date', 'Public upload date found (' + String(upDate).slice(0, 10) + ').');
      else add('warn', 0, 5, 'Upload date', 'The upload date could not be read from the public page.');

      /* Info items (not scored) */
      var isShort = (u.pathname || '').indexOf('/shorts/') !== -1;
      add('good', 0, 0, 'Video format', isShort ? 'This is a Short (vertical, under 3 minutes). Shorts are discovered mainly through the Shorts feed — a strong first 2 seconds and a loop-friendly ending matter most.' : 'This is a regular (long-form) video. Long-form is discovered through search and suggested videos — title, thumbnail and watch time matter most.');
      if (vd.viewCount) add('good', 0, 0, 'View count', 'This video shows ' + Number(vd.viewCount).toLocaleString('en-US') + ' public views. Views are a result, not a setting — the fixes above are what you control.');

      renderScore(page, 'YouTube', items, note);
    }

    function reportSocial(page, platform, note) {
      var label = platform === 'instagram' ? 'Instagram' : 'Facebook';
      var doc = new DOMParser().parseFromString(page.body || '', 'text/html');
      var ogT = metaOf(doc, 'meta[property="og:title"]');
      var ogD = metaOf(doc, 'meta[property="og:description"]');
      var ogI = metaOf(doc, 'meta[property="og:image"]');
      var loginWall = /\/login|\/accounts\/login/.test(page.finalUrl || '');
      var generic = platform === 'instagram' && (ogT === 'Instagram' || ogT === 'Instagram • Photos and videos');
      if (page.status !== 200 || loginWall || !ogT || generic) {
        out.innerHTML = '';
        out.appendChild(h('p', null, label + ' is hiding this post\u2019s public data right now.'));
        out.appendChild(h('p', null, label + ' answered our reader with a login page instead of the post, so there is nothing honest to score — and we will not invent a score. This happens with many ' + label + ' links, especially from phones. The post itself may be fine; ' + label + ' simply does not show its details to anyone who is not logged in.'));
        out.appendChild(h('p', null, 'What you can do: check the caption and hashtags inside the ' + label + ' app itself, or try this checker with a YouTube link, where the public data is open.'));
        return;
      }
      var items = [];
      function add(group, pts, max, name, note2) { items.push({ group: group, pts: pts, max: max, name: name, note: note2 }); }
      add('good', 0, 0, 'Public data', label + ' shared this post\u2019s public title, text and image, so the checks below are based on real data. Note: ' + label + ' only exposes this summary publicly — private analytics like reach cannot be checked by any tool.');
      if (platform === 'instagram') {
        /* og:title — 25 */
        add('good', 25, 25, 'Post title (from public data)', '"' + ogT.slice(0, 90) + '" — ' + label + ' shows this when the post is shared or found in Google.');
        /* og:description / caption — 35 */
        if (!ogD) add('bad', 0, 35, 'Caption', 'No caption text is shared publicly. A caption with your key words in the first two lines helps the post appear in search.');
        else if (ogD.length >= 100) add('good', 35, 35, 'Caption', 'Caption text is shared publicly (' + ogD.length + ' characters). Google and link previews can read what the post is about.');
        else if (ogD.length >= 40) add('warn', 20, 35, 'Caption', 'Caption is short (' + ogD.length + ' characters in the public summary). Longer captions with your key words in the first two lines are easier to find in search.');
        else add('warn', 10, 35, 'Caption', 'Caption is very short (' + ogD.length + ' characters in the public summary). Add a few lines about the post, with the words people search for.');
        /* og:image — 20 */
        if (ogI) add('good', 20, 20, 'Share image', 'A share image is set, so this post shows a proper picture when its link is shared on WhatsApp or other apps.');
        else add('warn', 6, 20, 'Share image', 'No share image is exposed publicly, so links to this post may preview without a picture.');
        /* Hashtags — 20 */
        var ht = hashtagsIn(ogD);
        if (ht.length >= 1 && ht.length <= 30) add('good', 20, 20, 'Hashtags', ht.length + ' hashtag(s) in the caption — a healthy amount for discovery.');
        else if (ht.length === 0) add('warn', 8, 20, 'Hashtags', 'No hashtags found in the public caption text. Adding a few relevant hashtags helps new people discover the post.');
        else add('warn', 12, 20, 'Hashtags', ht.length + ' hashtags found — that is a lot. A focused set of relevant hashtags usually works better than a wall of them.');
      } else {
        /* og:title — 30 */
        add('good', 30, 30, 'Page / post title (from public data)', '"' + ogT.slice(0, 90) + '" — this is what people see when the link is shared or found in Google.');
        /* og:description — 40 */
        if (!ogD) add('bad', 0, 40, 'Description', 'No description is shared publicly. Without one, shared links and Google results show nothing that makes people click.');
        else if (ogD.length >= 70) add('good', 40, 40, 'Description', 'Description is shared publicly (' + ogD.length + ' characters) — shared links and Google results have something inviting to show.');
        else if (ogD.length >= 30) add('warn', 22, 40, 'Description', 'Description is short (' + ogD.length + ' characters). Aim for a full inviting sentence or two — about 70+ characters.');
        else add('warn', 10, 40, 'Description', 'Description is very short (' + ogD.length + ' characters). Add a full sentence about the page or post.');
        /* og:image — 30 */
        if (ogI) add('good', 30, 30, 'Share image', 'A share image is set, so this link shows a proper picture when shared on WhatsApp, Messenger or other apps.');
        else add('warn', 8, 30, 'Share image', 'No share image is exposed publicly, so shared links may preview without a picture.');
      }
      renderScore(page, label, items, note);
    }
  }

  function tTextCompare(box) {
    var st = h('style');
    st.textContent =
      '.tcmp-out{white-space:pre-wrap;word-break:break-word;line-height:1.7;font-size:15px;margin-top:8px}' +
      '.tcmp-del{background:rgba(244,67,54,.32);border-radius:3px;padding:0 2px}' +
      '.tcmp-ins{background:rgba(46,204,113,.28);border-radius:3px;padding:0 2px}' +
      '.tcmp-ok{color:#4ade80;font-weight:700;font-size:1.05rem}' +
      '.tcmp-warn{color:#fbbf24;font-weight:700;font-size:1.05rem}' +
      '.tcmp-legend{font-size:.85rem;opacity:.85;margin:6px 0}' +
      '.tcmp-count{font-size:.85rem;opacity:.8;margin:4px 0 10px}' +
      '.tcmp-opts{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;margin:10px 0}' +
      '.tcmp-opts label{display:flex;gap:6px;align-items:center;font-size:.92rem}' +
      '.tcmp-line{white-space:pre-wrap;word-break:break-word;padding:2px 8px;border-left:3px solid transparent;line-height:1.6}' +
      '.tcmp-line.tcmp-ld{background:rgba(244,67,54,.14);border-left-color:#f44336}' +
      '.tcmp-line.tcmp-li{background:rgba(46,204,113,.13);border-left-color:#2ecc71}' +
      '.tcmp-sign{display:inline-block;width:1.1em;font-weight:700}';
    box.appendChild(st);
    var ta1 = area(7); ta1.placeholder = 'Paste or type the first text…';
    var ta2 = area(7); ta2.placeholder = 'Paste or type the second text…';
    var c1 = h('p', { 'class': 'tcmp-count' }), c2 = h('p', { 'class': 'tcmp-count' });
    var modeSel = h('select');
    [['words', 'Word by word'], ['chars', 'Character by character'], ['lines', 'Line by line']].forEach(function (o) {
      modeSel.appendChild(h('option', { value: o[0] }, o[1]));
    });
    var ic = h('input', { type: 'checkbox' });
    var iw = h('input', { type: 'checkbox' });
    var opts = h('div', { 'class': 'tcmp-opts' });
    var lMode = h('label', null, 'Compare: '); lMode.appendChild(modeSel); opts.appendChild(lMode);
    var lIc = h('label'); lIc.appendChild(ic); lIc.appendChild(document.createTextNode('Ignore UPPER / lower case')); opts.appendChild(lIc);
    var lIw = h('label'); lIw.appendChild(iw); lIw.appendChild(document.createTextNode('Ignore extra spaces')); opts.appendChild(lIw);
    var r = res(box);
    function counts() {
      function cc(t) { return t.length + ' characters · ' + (t.match(/\S+/g) || []).length + ' words'; }
      c1.textContent = cc(ta1.value); c2.textContent = cc(ta2.value);
    }
    function compare() {
      counts();
      r.innerHTML = '';
      if (!ta1.value && !ta2.value) { r.appendChild(h('p', null, 'Type or paste text in both boxes — the differences appear here, marked in red.')); return; }
      var d = TV.textDiff(ta1.value, ta2.value, { mode: modeSel.value, ignoreCase: ic.checked, ignoreSpace: iw.checked });
      if (d.identical) {
        r.appendChild(h('p', { 'class': 'tcmp-ok' }, '✅ Identical — both texts are exactly the same.'));
        r.appendChild(h('p', null, 'Similarity: 100%'));
        return;
      }
      var unit = modeSel.value === 'chars' ? 'characters' : modeSel.value === 'lines' ? 'lines' : 'words';
      r.appendChild(h('p', { 'class': 'tcmp-warn' }, '⚠️ ' + d.groups + (d.groups === 1 ? ' difference' : ' differences') + ' found · ' + d.changedUnits + ' changed ' + unit + ' · Similarity: ' + d.similarity + '%'));
      var leg = h('p', { 'class': 'tcmp-legend' });
      leg.appendChild(h('span', { 'class': 'tcmp-del' }, 'Removed / different (in Text 1)'));
      leg.appendChild(document.createTextNode('   '));
      leg.appendChild(h('span', { 'class': 'tcmp-ins' }, 'Added (in Text 2)'));
      r.appendChild(leg);
      var out = h('div', { 'class': 'tcmp-out' });
      if (d.mode === 'lines') {
        d.lineOps.forEach(function (o) {
          var cls = 'tcmp-line' + (o.type === 'del' ? ' tcmp-ld' : o.type === 'ins' ? ' tcmp-li' : '');
          var row = h('div', { 'class': cls });
          row.appendChild(h('span', { 'class': 'tcmp-sign' }, o.type === 'del' ? '−' : o.type === 'ins' ? '+' : ''));
          row.appendChild(document.createTextNode(o.text === '' ? ' ' : o.text));
          out.appendChild(row);
        });
      } else {
        d.ops.forEach(function (o) {
          if (o.type === 'eq') out.appendChild(document.createTextNode(o.text));
          else out.appendChild(h('span', { 'class': o.type === 'del' ? 'tcmp-del' : 'tcmp-ins' }, o.text));
        });
      }
      r.appendChild(out);
    }
    var timer = null;
    function live() { counts(); clearTimeout(timer); timer = setTimeout(compare, 350); }
    ta1.addEventListener('input', live); ta2.addEventListener('input', live);
    modeSel.addEventListener('change', compare); ic.addEventListener('change', compare); iw.addEventListener('change', compare);
    var row = h('div');
    row.appendChild(btn('Compare', compare));
    row.appendChild(btn('Swap', function () { var t = ta1.value; ta1.value = ta2.value; ta2.value = t; compare(); }));
    row.appendChild(btn('Clear', function () { ta1.value = ''; ta2.value = ''; compare(); }));
    row.appendChild(btn('Sample', function () {
      ta1.value = 'The quick brown fox jumps over the lazy dog.';
      ta2.value = 'The quick red fox jumps over the lazy dog.';
      compare();
    }));
    box.appendChild(field('Text 1', ta1)); box.appendChild(c1);
    box.appendChild(field('Text 2', ta2)); box.appendChild(c2);
    box.appendChild(opts); box.appendChild(row);
    box.appendChild(h('p', { 'class': 'tcmp-count' }, 'Private by design: your text is compared inside your browser — nothing is uploaded or stored.'));
    compare();
  }

  function tEmailSignature(box) {
    function esc(s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function url(u) {
      u = String(u || '').trim();
      if (!u) return '';
      if (!/^(https?:\/\/|mailto:|tel:)/i.test(u)) u = 'https://' + u;
      return u;
    }
    function waUrl(u) {
      u = String(u || '').trim();
      if (!u) return '';
      if (/^\+?[\d\s()\-]+$/.test(u) && u.replace(/\D/g, '').length >= 7) return 'https://wa.me/' + u.replace(/\D/g, '');
      return url(u);
    }
    function telHref(p) { return String(p || '').replace(/[\s()\-]/g, ''); }
    /* preview-window colour combination: derived live from the accent colour so
       the inbox window's band/tints always match the signature's accent. These
       variables style the WINDOW chrome only — buildSig() output (what is
       copied/downloaded) never reads them. */
    function mqRgb(hex) {
      var s = String(hex || '').replace('#', '');
      if (s.length === 3) s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
      var n = parseInt(s, 16);
      if (s.length !== 6 || isNaN(n)) return [13, 148, 136];
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    function mqShade(rgb, f) { return rgb.map(function (v) { return Math.max(0, Math.min(255, Math.round(v * f))); }); }
    function mqLighten(rgb, f) { return rgb.map(function (v) { return Math.round(v + (255 - v) * f); }); }
    function mqCss(rgb) { return 'rgb(' + rgb.join(',') + ')'; }
    function webLabel(w) { return String(w || '').replace(/^https?:\/\//i, '').replace(/\/$/, ''); }
    var photoFile = '';
    var photoShape = 'round';
    var curTpl = 'classic';
    var TPLS = [
      ['classic', 'Classic', 'Photo left, details right'],
      ['modern', 'Modern', 'Colour bar on top'],
      ['compact', 'Compact', 'Text only, no photo'],
      ['bold', 'Bold', 'Big name on a colour block']
    ];
    var FONTS = [
      ['Arial, Helvetica, sans-serif', 'Arial — clean and safe'],
      ['Georgia, "Times New Roman", serif', 'Georgia — classic serif'],
      ['"Trebuchet MS", Arial, sans-serif', 'Trebuchet MS — friendly'],
      ['Verdana, Geneva, sans-serif', 'Verdana — wide and clear'],
      ['"Segoe UI", Arial, sans-serif', 'Segoe UI — modern']
    ];
    /* ---------- inputs (all blank by default) ---------- */
    var nameI = txt({ autocomplete: 'name' });
    var titleI = txt({});
    var compI = txt({});
    var emailI = txt({ autocomplete: 'email' }); emailI.type = 'email';
    var phoneI = txt({ autocomplete: 'tel' }); phoneI.type = 'tel';
    var webI = txt({});
    var addrI = txt({});
    var fileI = h('input', { type: 'file', accept: 'image/*' });
    var photoUrlI = txt({});
    var socNames = ['LinkedIn', 'X', 'Instagram', 'YouTube', 'Facebook', 'WhatsApp'];
    var socKeys = ['linkedin', 'x', 'instagram', 'youtube', 'facebook', 'whatsapp'];
    var socI = {};
    socKeys.forEach(function (k) { socI[k] = txt({}); });
    var colorI = h('input', { type: 'color', value: '#0d9488' });
    var swRow = h('div');
    ['#0d9488', '#0b5cad', '#0e7c61', '#7c3aed', '#c0392b', '#b8860b', '#222222'].forEach(function (c) {
      var b = h('button', { type: 'button', 'aria-label': 'Accent colour ' + c });
      b.style.cssText = 'width:32px;height:32px;border-radius:50%;border:2px solid rgba(255,255,255,.25);margin:6px 8px 0 0;padding:0;cursor:pointer;background:' + c;
      b.addEventListener('click', function () { colorI.value = c; upd(); });
      swRow.appendChild(b);
    });
    var fontSel = h('select');
    FONTS.forEach(function (f) { fontSel.appendChild(h('option', { value: f[0] }, f[1])); });
    var autoBtn = btn('Auto colour from your logo', autoColor);
    autoBtn.classList.add('mq-ghost');
    /* call-to-action + banner */
    var ctaOn = h('input', { type: 'checkbox' });
    var ctaText = txt({});
    var ctaLink = txt({});
    var ctaColorI = h('input', { type: 'color', value: '#0d9488' });
    var ctaFields = h('div'); ctaFields.style.display = 'none';
    ctaFields.appendChild(field('Button text', ctaText));
    ctaFields.appendChild(field('Button link', ctaLink));
    ctaFields.appendChild(field('Button colour', ctaColorI));
    var banOn = h('input', { type: 'checkbox' });
    var banText = txt({});
    var banColorI = h('input', { type: 'color', value: '#0d9488' });
    var banFields = h('div'); banFields.style.display = 'none';
    banFields.appendChild(field('Banner text', banText));
    banFields.appendChild(field('Banner colour', banColorI));
    var msg = h('p', { 'class': 'mq-msg', 'aria-live': 'polite' });
    /* ---------- template sidebar ---------- */
    var thumbs = {}, tplItems = {};
    var tplWrap = h('div', { 'class': 'mq-tpls' });
    TPLS.forEach(function (t) {
      var item = h('button', { type: 'button', 'class': 'mq-tpl' });
      var head = h('span', { 'class': 'mq-tpl-head' });
      head.appendChild(h('span', { 'class': 'mq-tpl-name' }, t[1]));
      head.appendChild(h('span', { 'class': 'mq-tpl-tag' }, t[2]));
      var tv = h('span', { 'class': 'mq-thumb' });
      var tin = h('span', { 'class': 'mq-thumb-in' });
      tv.appendChild(tin);
      item.appendChild(head); item.appendChild(tv);
      item.addEventListener('click', function () { curTpl = t[0]; upd(); });
      thumbs[t[0]] = tin; tplItems[t[0]] = item;
      tplWrap.appendChild(item);
    });
    var side = h('aside', { 'class': 'mq-side' });
    side.appendChild(h('div', { 'class': 'mq-side-h' }, 'TEMPLATES'));
    side.appendChild(tplWrap);
    /* ---------- preview: a realistic email read window ---------- */
    var ava = h('div', { 'class': 'mq-ava' }, '✉');
    var senderName = h('div', { 'class': 'mq-sender' }, 'Your name');
    var senderMail = h('div', { 'class': 'mq-smeta' }, 'to me');
    var sigWrap = h('div', { 'class': 'mq-sig' });
    var win = h('div', { 'class': 'mq-window' });
    var whead = h('div', { 'class': 'mq-win-head' });
    ['#ff5f57', '#febc2e', '#28c840'].forEach(function (c) {
      var s = h('span', { 'class': 'mq-dot' }); s.style.background = c; whead.appendChild(s);
    });
    whead.appendChild(h('span', { 'class': 'mq-win-title' }, 'Inbox — how it lands in an inbox'));
    win.appendChild(whead);
    var mhead = h('div', { 'class': 'mq-mail-head' });
    var mmeta = h('div', { 'class': 'mq-mail-meta' });
    mmeta.appendChild(senderName); mmeta.appendChild(senderMail);
    mhead.appendChild(ava); mhead.appendChild(mmeta);
    win.appendChild(mhead);
    win.appendChild(h('div', { 'class': 'mq-subject' }, 'Following up'));
    var mbody = h('div', { 'class': 'mq-mail-body' });
    mbody.appendChild(h('p', null, 'Hi there,'));
    mbody.appendChild(h('p', null, 'Thanks for getting in touch — I will follow up shortly.'));
    mbody.appendChild(h('p', null, 'Best regards,'));
    win.appendChild(mbody);
    win.appendChild(sigWrap);
    /* ---------- data + signature builders ---------- */
    function data() {
      var d = {
        name: nameI.value.trim(), title: titleI.value.trim(), company: compI.value.trim(),
        email: emailI.value.trim(), phone: phoneI.value.trim(), website: webI.value.trim(),
        address: addrI.value.trim(), photo: photoUrlI.value.trim() || photoFile,
        color: colorI.value || '#0d9488', tpl: curTpl, shape: photoShape,
        font: fontSel.value, socials: [],
        cta: { on: ctaOn.checked, text: ctaText.value.trim(), link: url(ctaLink.value), raw: ctaLink.value.trim(), color: ctaColorI.value || '#0d9488' },
        banner: { on: banOn.checked, text: banText.value.trim(), color: banColorI.value || '#0d9488' }
      };
      socKeys.forEach(function (k, i) {
        var v = socI[k].value.trim();
        if (v) d.socials.push({ name: socNames[i], href: k === 'whatsapp' ? waUrl(v) : url(v) });
      });
      return d;
    }
    function lines(d, linkColor) {
      var L = [];
      if (d.email) L.push('<span style="color:#888888;">E:</span> <a href="mailto:' + esc(d.email) + '" style="color:' + linkColor + ';text-decoration:none;">' + esc(d.email) + '</a>');
      if (d.phone) L.push('<span style="color:#888888;">P:</span> <a href="tel:' + esc(telHref(d.phone)) + '" style="color:' + linkColor + ';text-decoration:none;">' + esc(d.phone) + '</a>');
      if (d.website) L.push('<span style="color:#888888;">W:</span> <a href="' + esc(url(d.website)) + '" style="color:' + linkColor + ';text-decoration:none;">' + esc(webLabel(d.website)) + '</a>');
      if (d.address) L.push(esc(d.address));
      return L.join('<br>');
    }
    function socialPills(d, bg, fg) {
      if (!d.socials.length) return '';
      var out = '<div style="padding-top:10px;">';
      d.socials.forEach(function (s) {
        out += '<a href="' + esc(s.href) + '" style="display:inline-block;background:' + bg + ';color:' + fg + ';text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;padding:4px 10px;border-radius:10px;margin:0 4px 4px 0;">' + esc(s.name) + '</a>';
      });
      return out + '</div>';
    }
    function ctaHtml(d, onDark) {
      if (!d.cta.on || !d.cta.text) return '';
      return '<div style="padding-top:12px;"><a href="' + esc(d.cta.link || '#') + '" style="display:inline-block;background:' + d.cta.color + ';color:#ffffff;text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:12.5px;font-weight:bold;padding:8px 18px;border-radius:999px;' + (onDark ? 'border:2px solid rgba(255,255,255,.85);' : '') + '">' + esc(d.cta.text) + '</a></div>';
    }
    function bannerHtml(d) {
      if (!d.banner.on || !d.banner.text) return '';
      return '<table cellpadding="0" cellspacing="0" border="0" role="presentation" width="100%" style="margin-top:12px;"><tr><td style="background:' + d.banner.color + ';color:#ffffff;text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:bold;padding:9px 14px;border-radius:8px;">' + esc(d.banner.text) + '</td></tr></table>';
    }
    function sigClassic(d) {
      var rad = d.shape === 'round' ? '50%' : '14px';
      var img = d.photo ? '<td valign="top" style="padding-right:16px;"><img src="' + esc(d.photo) + '" width="100" alt="" style="display:block;border-radius:' + rad + ';"></td>' : '';
      var bl = d.photo ? 'border-left:3px solid ' + d.color + ';padding-left:16px;' : '';
      return '<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="font-family:Arial,Helvetica,sans-serif;color:#222222;">'
        + '<tr>' + img + '<td valign="top" style="' + bl + '">'
        + (d.name ? '<div style="font-size:18px;font-weight:bold;color:#111111;font-family:' + d.font + ';">' + esc(d.name) + '</div>' : '')
        + (d.title ? '<div style="font-size:13px;font-weight:bold;color:' + d.color + ';font-family:' + d.font + ';">' + esc(d.title) + '</div>' : '')
        + (d.company ? '<div style="font-size:13px;color:#555555;">' + esc(d.company) + '</div>' : '')
        + '<div style="font-size:12.5px;line-height:1.75;padding-top:6px;">' + lines(d, d.color) + '</div>'
        + socialPills(d, d.color, '#ffffff')
        + ctaHtml(d, false)
        + '</td></tr></table>';
    }
    function sigModern(d) {
      var rad = d.shape === 'round' ? '50%' : '12px';
      var img = d.photo ? '<td valign="top" style="padding:12px 0 0 16px;"><img src="' + esc(d.photo) + '" width="80" alt="" style="display:block;border-radius:' + rad + ';"></td>' : '';
      return '<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="font-family:Arial,Helvetica,sans-serif;color:#222222;">'
        + '<tr><td colspan="2" style="background:' + d.color + ';height:6px;font-size:0;line-height:0;">&nbsp;</td></tr>'
        + '<tr><td valign="top" style="padding-top:12px;">'
        + (d.name ? '<div style="font-size:17px;font-weight:bold;color:#111111;font-family:' + d.font + ';">' + esc(d.name) + '</div>' : '')
        + ((d.title || d.company) ? '<div style="font-size:13px;color:#555555;font-family:' + d.font + ';">' + esc([d.title, d.company].filter(Boolean).join(' · ')) + '</div>' : '')
        + '<div style="font-size:12.5px;line-height:1.75;padding-top:6px;">' + lines(d, d.color) + '</div>'
        + socialPills(d, d.color, '#ffffff')
        + ctaHtml(d, false)
        + '</td>' + img + '</tr></table>';
    }
    function sigCompact(d) {
      var bits = [];
      if (d.email) bits.push('<a href="mailto:' + esc(d.email) + '" style="color:' + d.color + ';text-decoration:none;">' + esc(d.email) + '</a>');
      if (d.phone) bits.push('<a href="tel:' + esc(telHref(d.phone)) + '" style="color:' + d.color + ';text-decoration:none;">' + esc(d.phone) + '</a>');
      if (d.website) bits.push('<a href="' + esc(url(d.website)) + '" style="color:' + d.color + ';text-decoration:none;">' + esc(webLabel(d.website)) + '</a>');
      var soc = '';
      if (d.socials.length) {
        soc = '<div style="padding-top:6px;font-size:12px;">' + d.socials.map(function (s) {
          return '<a href="' + esc(s.href) + '" style="color:' + d.color + ';text-decoration:none;font-weight:bold;">' + esc(s.name) + '</a>';
        }).join(' <span style="color:#999999;">|</span> ') + '</div>';
      }
      var head = [];
      if (d.name) head.push('<span style="font-weight:bold;color:#111111;">' + esc(d.name) + '</span>');
      if (d.title || d.company) head.push('<span style="color:#555555;">' + esc([d.title, d.company].filter(Boolean).join(', ')) + '</span>');
      return '<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="font-family:Arial,Helvetica,sans-serif;color:#222222;"><tr><td>'
        + (head.length ? '<div style="font-size:14px;font-family:' + d.font + ';">' + head.join(' <span style="color:' + d.color + ';font-weight:bold;">|</span> ') + '</div>' : '')
        + (bits.length ? '<div style="font-size:12.5px;padding-top:3px;">' + bits.join(' <span style="color:#999999;">·</span> ') + '</div>' : '')
        + (d.address ? '<div style="font-size:12.5px;color:#555555;padding-top:2px;">' + esc(d.address) + '</div>' : '')
        + soc
        + ctaHtml(d, false)
        + '</td></tr></table>';
    }
    function sigBold(d) {
      var rad = d.shape === 'round' ? '50%' : '14px';
      var img = d.photo ? '<td valign="middle" style="padding-right:16px;"><img src="' + esc(d.photo) + '" width="84" alt="" style="display:block;border-radius:' + rad + ';border:2px solid #ffffff;"></td>' : '';
      var L = [];
      if (d.email) L.push('<a href="mailto:' + esc(d.email) + '" style="color:#ffffff;text-decoration:none;">' + esc(d.email) + '</a>');
      if (d.phone) L.push('<a href="tel:' + esc(telHref(d.phone)) + '" style="color:#ffffff;text-decoration:none;">' + esc(d.phone) + '</a>');
      if (d.website) L.push('<a href="' + esc(url(d.website)) + '" style="color:#ffffff;text-decoration:none;">' + esc(webLabel(d.website)) + '</a>');
      if (d.address) L.push(esc(d.address));
      return '<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="font-family:Arial,Helvetica,sans-serif;"><tr><td style="background:' + d.color + ';border-radius:10px;padding:18px 20px;">'
        + '<table cellpadding="0" cellspacing="0" border="0" role="presentation"><tr>' + img + '<td valign="middle">'
        + (d.name ? '<div style="font-size:20px;font-weight:bold;color:#ffffff;font-family:' + d.font + ';">' + esc(d.name) + '</div>' : '')
        + ((d.title || d.company) ? '<div style="font-size:13px;color:#ffffff;font-family:' + d.font + ';">' + esc([d.title, d.company].filter(Boolean).join(' · ')) + '</div>' : '')
        + (L.length ? '<div style="font-size:12.5px;line-height:1.7;padding-top:6px;color:#ffffff;">' + L.join('<br>') + '</div>' : '')
        + socialPills(d, '#ffffff', d.color)
        + ctaHtml(d, true)
        + '</td></tr></table></td></tr></table>';
    }
    function buildSig(d) {
      var s;
      if (d.tpl === 'modern') s = sigModern(d);
      else if (d.tpl === 'compact') s = sigCompact(d);
      else if (d.tpl === 'bold') s = sigBold(d);
      else s = sigClassic(d);
      return s + bannerHtml(d);
    }
    function buildText(d) {
      var L = [];
      if (d.name) L.push(d.name);
      if (d.title || d.company) L.push([d.title, d.company].filter(Boolean).join(', '));
      if (d.email) L.push('E: ' + d.email);
      if (d.phone) L.push('P: ' + d.phone);
      if (d.website) L.push('W: ' + d.website);
      if (d.address) L.push(d.address);
      d.socials.forEach(function (s) { L.push(s.name + ': ' + s.href); });
      if (d.cta.on && d.cta.text) L.push(d.cta.text + (d.cta.raw ? ': ' + d.cta.raw : ''));
      if (d.banner.on && d.banner.text) L.push(d.banner.text);
      return L.join('\n');
    }
    function say(t) { msg.textContent = t; }
    function updAvatar(d) {
      ava.innerHTML = '';
      if (d.photo) {
        var im = h('img', { alt: '' });
        im.src = d.photo;
        ava.appendChild(im);
      } else if (d.name) {
        var parts = d.name.split(/\s+/).filter(Boolean);
        ava.textContent = (parts.slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '✉');
      } else ava.textContent = '✉';
      ava.style.background = d.color;
    }
    /* ---------- preview-window combinations (owner spec 2026-12-28 21:02):
       every colour as a PREMIUM COMBINATION for the inbox preview window.
       A preset only sets --mqw-* variables on the window element; buildSig()
       never reads them, so the copied / downloaded signature HTML is never
       affected. 'match' (the default) clears the overrides and the window
       follows the signature accent colour, as before. Night Mode darkens the
       window chrome and message area with light text, while the signature
       keeps its own colours on its own white background (--mqw-sigbg). */
    var WIN_PRESETS = [
      ['match', 'Match my colour', 'linear-gradient(90deg,#0a6e63,#0d9488 55%,#35b5a7)', null],
      ['midnight', 'Midnight · Black & White', 'linear-gradient(90deg,#050505,#1b1b1d 55%,#3f3f42)', { bg: '#ffffff', rgb: '17,17,17', head: ['#050505', '#1b1b1d', '#3f3f42'], ink: '#111418', sub: '#6b7280', body: '#333a42', border: 'rgba(0,0,0,.42)', gap: '#ffffff', sigbg: 'transparent' }],
      ['night', 'Night Mode', 'linear-gradient(90deg,#0a0b0e,#171a20 55%,#262a33)', { bg: '#16181d', rgb: '255,255,255', head: ['#0a0b0e', '#171a20', '#262a33'], ink: '#f2f4f7', sub: '#9aa3ad', body: '#c9ced6', border: 'rgba(255,255,255,.16)', gap: '#16181d', sigbg: '#ffffff' }],
      ['navy', 'Navy Premium', 'linear-gradient(90deg,#081c3a,#10294f 55%,#1d4076)', { bg: '#ffffff', rgb: '176,141,62', head: ['#081c3a', '#10294f', '#1d4076'], ink: '#13233f', sub: '#68707c', body: '#39424f', border: 'rgba(176,141,62,.55)', gap: '#ffffff', sigbg: 'transparent' }],
      ['maroon', 'Maroon Premium', 'linear-gradient(90deg,#33060f,#57101f 55%,#7c1d2e)', { bg: '#ffffff', rgb: '146,44,62', head: ['#33060f', '#57101f', '#7c1d2e'], ink: '#2b1116', sub: '#7d6d70', body: '#4c383d', border: 'rgba(146,44,62,.5)', gap: '#ffffff', sigbg: 'transparent' }]
    ];
    var winPreset = 'match';
    function applyWinTheme() {
      var p = null, st = win.style;
      WIN_PRESETS.forEach(function (w) { if (w[0] === winPreset) p = w[3]; });
      if (!p) {
        ['--mqw-bg', '--mqw-rgb', '--mqw-head1', '--mqw-head2', '--mqw-head3', '--mqw-ink', '--mqw-sub', '--mqw-body', '--mqw-border', '--mqw-gap', '--mqw-sigbg'].forEach(function (v) { st.removeProperty(v); });
        return;
      }
      st.setProperty('--mqw-bg', p.bg);
      st.setProperty('--mqw-rgb', p.rgb);
      st.setProperty('--mqw-head1', p.head[0]);
      st.setProperty('--mqw-head2', p.head[1]);
      st.setProperty('--mqw-head3', p.head[2]);
      st.setProperty('--mqw-ink', p.ink);
      st.setProperty('--mqw-sub', p.sub);
      st.setProperty('--mqw-body', p.body);
      st.setProperty('--mqw-border', p.border);
      st.setProperty('--mqw-gap', p.gap);
      st.setProperty('--mqw-sigbg', p.sigbg);
    }
    function upd() {
      var d = data();
      var _rgb = mqRgb(d.color);
      win.style.setProperty('--mqa', d.color);
      win.style.setProperty('--mqa-rgb', _rgb.join(','));
      win.style.setProperty('--mqa-deep', mqCss(mqShade(_rgb, 0.62)));
      win.style.setProperty('--mqa-light', mqCss(mqLighten(_rgb, 0.22)));
      applyWinTheme();
      sigWrap.innerHTML = buildSig(d);
      senderName.textContent = d.name || 'Your name';
      senderMail.textContent = d.email ? d.email + ' · to me' : 'to me';
      updAvatar(d);
      TPLS.forEach(function (t) {
        var dd = {};
        for (var k in d) dd[k] = d[k];
        dd.tpl = t[0];
        thumbs[t[0]].innerHTML = buildSig(dd);
        if (curTpl === t[0]) tplItems[t[0]].classList.add('on'); else tplItems[t[0]].classList.remove('on');
      });
    }
    function autoColor() {
      var src = photoUrlI.value.trim() || photoFile;
      if (!src) { say('Add a photo or logo first — then QoMail can pick an accent colour from it.'); return; }
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () {
        try {
          var n = 28, c = document.createElement('canvas');
          c.width = n; c.height = n;
          var x = c.getContext('2d');
          x.drawImage(img, 0, 0, n, n);
          var px = x.getImageData(0, 0, n, n).data, buckets = {}, i, k;
          for (i = 0; i < px.length; i += 4) {
            var r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3];
            if (a < 200) continue;
            var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
            if (mx > 245 && mn > 238) continue;
            if (mx < 20) continue;
            var key = (r >> 5) + ',' + (g >> 5) + ',' + (b >> 5);
            var bk = buckets[key] || (buckets[key] = { r: 0, g: 0, b: 0, n: 0, sat: 0 });
            bk.r += r; bk.g += g; bk.b += b; bk.n++;
            bk.sat += mx === 0 ? 0 : (mx - mn) / mx;
          }
          var best = null, bs = -1;
          for (k in buckets) {
            var b2 = buckets[k], score = b2.n * (0.35 + b2.sat / b2.n);
            if (score > bs) { bs = score; best = b2; }
          }
          if (!best) { say('No strong colour found in that image — try a different logo.'); return; }
          function hx(v) { return ('0' + Math.round(v).toString(16)).slice(-2); }
          var hex = '#' + hx(best.r / best.n) + hx(best.g / best.n) + hx(best.b / best.n);
          colorI.value = hex;
          upd();
          say('Accent colour picked from your logo: ' + hex);
        } catch (e) {
          say('That image link does not allow colour reading — upload the image file instead.');
        }
      };
      img.onerror = function () { say('Could not load that image.'); };
      img.src = src;
    }
    function copyTextFallback(text, okMsg) {
      var ta = h('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); say(okMsg); } catch (e) { say('Copy failed — your browser blocked it.'); }
      ta.remove();
    }
    function copySig() {
      var d = data(), html = buildSig(d), text = buildText(d);
      function fallback() {
        var div = h('div', { contenteditable: 'true' });
        div.innerHTML = html;
        div.style.cssText = 'position:fixed;left:-9999px;top:0;background:#ffffff;color:#222222;';
        document.body.appendChild(div);
        var range = document.createRange(); range.selectNodeContents(div);
        var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
        try { document.execCommand('copy'); say('Signature copied — now paste it into your email app (steps below).'); }
        catch (e) { say('Copy failed — use “Copy HTML code” instead.'); }
        sel.removeAllRanges(); div.remove();
      }
      if (navigator.clipboard && window.ClipboardItem) {
        try {
          var item = new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([text], { type: 'text/plain' })
          });
          navigator.clipboard.write([item]).then(function () { say('Signature copied — now paste it into your email app (steps below).'); }, fallback);
        } catch (e) { fallback(); }
      } else fallback();
    }
    function copyHtml() {
      var html = buildSig(data());
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(html).then(function () { say('HTML code copied.'); }, function () { copyTextFallback(html, 'HTML code copied.'); });
      } else copyTextFallback(html, 'HTML code copied.');
    }
    function downloadHtml() {
      var doc = '<!doctype html>\n<html><head><meta charset="utf-8"><title>Email Signature</title></head><body>\n' + buildSig(data()) + '\n</body></html>';
      var u = URL.createObjectURL(new Blob([doc], { type: 'text/html' }));
      download(u, 'email-signature.html');
      setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
      say('Signature file downloaded.');
    }
    fileI.addEventListener('change', function () {
      var f = fileI.files && fileI.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var img = new Image();
        img.onload = function () {
          var max = 200, w = img.width || 1, hh = img.height || 1;
          var sc = Math.min(1, max / Math.max(w, hh));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(hh * sc));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          photoFile = c.toDataURL(f.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.92);
          photoUrlI.value = '';
          upd();
        };
        img.src = rd.result;
      };
      rd.readAsDataURL(f);
    });
    /* ---------- form panels ---------- */
    function panel(title, kids) {
      var p = h('section', { 'class': 'mq-panel' });
      p.appendChild(h('h3', null, title));
      kids.forEach(function (k) { p.appendChild(k); });
      return p;
    }
    function rowOf(a, b) {
      var r = h('div', { 'class': 'row' });
      r.appendChild(a);
      if (b) r.appendChild(b);
      return r;
    }
    function checkLine(boxEl, label) {
      var l = h('label', { 'class': 'mq-check' });
      l.appendChild(boxEl);
      l.appendChild(document.createTextNode(label));
      return l;
    }
    var shapeSeg = h('div', { 'class': 'mq-seg' });
    var roundBtn = h('button', { type: 'button', 'class': 'on' }, 'Round');
    var squareBtn = h('button', { type: 'button' }, 'Square');
    roundBtn.addEventListener('click', function () { photoShape = 'round'; roundBtn.classList.add('on'); squareBtn.classList.remove('on'); upd(); });
    squareBtn.addEventListener('click', function () { photoShape = 'square'; squareBtn.classList.add('on'); roundBtn.classList.remove('on'); upd(); });
    shapeSeg.appendChild(roundBtn); shapeSeg.appendChild(squareBtn);
    var shapeRow = h('div', { 'class': 'mq-shaperow' });
    shapeRow.appendChild(h('span', { 'class': 'mq-shapelab' }, 'Photo shape'));
    shapeRow.appendChild(shapeSeg);
    ctaOn.addEventListener('change', function () { ctaFields.style.display = ctaOn.checked ? '' : 'none'; upd(); });
    banOn.addEventListener('change', function () { banFields.style.display = banOn.checked ? '' : 'none'; upd(); });
    /* ---------- wizard (owner UX rule, 2026-12-28): the panels become steps —
       let people in easily and let them complete details step by step inside,
       instead of facing one big form up front. Nothing is mandatory: every
       step can be skipped and the signature builds live from whatever is given. */
    var pDetails = panel('1 · Your details', [
      rowOf(field('Full name', nameI), field('Job title', titleI)),
      rowOf(field('Company', compI), field('Email', emailI)),
      rowOf(field('Phone', phoneI), field('Website', webI)),
      field('Address (optional)', addrI)
    ]);
    var pPhoto = panel('2 · Photo or logo', [
      field('Choose from your device', fileI),
      field('…or paste an image link (URL)', photoUrlI),
      shapeRow,
      h('p', { 'class': 'mq-note' }, 'Your photo is processed inside your browser — it is never uploaded or stored.')
    ]);
    var pSocial = panel('3 · Social links', [
      rowOf(field(socNames[0], socI[socKeys[0]]), field(socNames[1], socI[socKeys[1]])),
      rowOf(field(socNames[2], socI[socKeys[2]]), field(socNames[3], socI[socKeys[3]])),
      rowOf(field(socNames[4], socI[socKeys[4]]), field(socNames[5], socI[socKeys[5]]))
    ]);
    var autoRow = h('div', { 'class': 'mq-autorow' });
    autoRow.appendChild(autoBtn);
    /* window combination presets (window theme only — never the signature) */
    var winRow = h('div', { 'class': 'mq-winrow', 'aria-label': 'Preview window combinations' });
    var winChips = {};
    WIN_PRESETS.forEach(function (w) {
      var c = h('button', { type: 'button', 'class': 'mq-wchip' });
      var sw = h('span', { 'class': 'mq-wsw' }); sw.style.background = w[2];
      c.appendChild(sw);
      c.appendChild(document.createTextNode(w[1]));
      c.addEventListener('click', function () {
        winPreset = w[0];
        for (var k in winChips) winChips[k].classList.toggle('on', k === winPreset);
        upd();
        say(w[0] === 'match' ? 'Preview window now follows your accent colour.' : 'Preview window: ' + w[1] + ' — your signature itself is unchanged.');
      });
      winChips[w[0]] = c;
      winRow.appendChild(c);
    });
    winChips.match.classList.add('on');
    var winThemeBlock = h('div');
    winThemeBlock.appendChild(h('div', { 'class': 'mq-subh' }, 'WINDOW COMBINATIONS'));
    winThemeBlock.appendChild(winRow);
    winThemeBlock.appendChild(h('p', { 'class': 'mq-note' }, 'Premium colour combinations for the preview window — pick one to see your signature in a different inbox mood. Your signature keeps its own colours.'));
    var pDesign = panel('4 · Design', [
      field('Accent colour', colorI),
      swRow,
      autoRow,
      winThemeBlock,
      field('Name & title font', fontSel)
    ]);
    var pExtras = panel('5 · Extras', [
      checkLine(ctaOn, 'Add a call-to-action button'),
      ctaFields,
      checkLine(banOn, 'Add a banner strip'),
      banFields,
      h('p', { 'class': 'mq-note' }, 'The button and banner become part of the signature itself — they copy and download with it.')
    ]);
    /* finish step carries the copy / download actions */
    var actions = h('div', { 'class': 'mq-actions' });
    var copyBtn = btn('Copy signature', copySig); copyBtn.classList.add('mq-primary');
    var htmlBtn = btn('Copy HTML code', copyHtml); htmlBtn.classList.add('mq-ghost');
    var dlBtn = btn('Download HTML file', downloadHtml); dlBtn.classList.add('mq-ghost');
    actions.appendChild(copyBtn); actions.appendChild(htmlBtn); actions.appendChild(dlBtn);
    var pFinish = panel('Get your signature', [
      h('p', { 'class': 'mq-note' }, 'Your signature is ready — it has been building live in the preview as you typed. Copy it and paste it into your email app; the steps for Gmail and Outlook are just below the tool. You can go back to any step and change anything.'),
      actions
    ]);
    var steps = [pDetails, pPhoto, pSocial, pDesign, pExtras, pFinish];
    var stepNames = ['Details', 'Photo', 'Social', 'Design', 'Extras', 'Finish'];
    var SKIPPABLE = { 1: true, 2: true, 4: true };
    var curStep = 0;
    var prog = h('div', { 'class': 'mq-progress', 'aria-label': 'Signature steps' });
    var pSteps = [];
    stepNames.forEach(function (nm, i) {
      var b = h('button', { type: 'button', 'class': 'mq-pstep' });
      var num = h('span', { 'class': 'mq-pn' }, String(i + 1));
      b.appendChild(num);
      b.appendChild(document.createTextNode(nm));
      b.addEventListener('click', function () { showStep(i); });
      pSteps.push({ btn: b, num: num });
      prog.appendChild(b);
    });
    var backBtn = btn('← Back', function () { showStep(curStep - 1); }); backBtn.classList.add('mq-ghost');
    var skipBtn = btn('Skip', function () { showStep(curStep + 1); }); skipBtn.classList.add('mq-ghost');
    var getBtn = btn('Get my signature', function () { showStep(steps.length - 1); }); getBtn.classList.add('mq-ghost');
    var nextBtn = btn('Next →', function () { showStep(curStep + 1); }); nextBtn.classList.add('mq-primary');
    var nav = h('div', { 'class': 'mq-wiznav' });
    nav.appendChild(backBtn);
    nav.appendChild(skipBtn);
    nav.appendChild(h('span', { 'class': 'mq-sp' }));
    nav.appendChild(getBtn);
    nav.appendChild(nextBtn);
    function showStep(i) {
      if (i < 0) i = 0;
      if (i > steps.length - 1) i = steps.length - 1;
      curStep = i;
      steps.forEach(function (p, j) { p.style.display = j === i ? '' : 'none'; });
      pSteps.forEach(function (ps, j) {
        if (j === i) { ps.btn.classList.add('on'); ps.btn.setAttribute('aria-current', 'step'); }
        else { ps.btn.classList.remove('on'); ps.btn.removeAttribute('aria-current'); }
        ps.btn.classList.toggle('done', j < i);
        ps.num.textContent = j < i ? '✓' : String(j + 1);
      });
      backBtn.style.display = i === 0 ? 'none' : '';
      skipBtn.style.display = SKIPPABLE[i] ? '' : 'none';
      nextBtn.style.display = i === steps.length - 1 ? 'none' : '';
      nextBtn.textContent = i === steps.length - 2 ? 'Finish →' : 'Next →';
      getBtn.style.display = i === steps.length - 1 ? 'none' : '';
    }
    var form = h('div', { 'class': 'mq-form' });
    form.appendChild(prog);
    steps.forEach(function (p) { form.appendChild(p); });
    form.appendChild(nav);
    form.appendChild(msg);
    showStep(0);
    /* ---------- preview column (the actions live on the wizard's finish step) ---------- */
    var prevCol = h('div', { 'class': 'mq-prev-col' });
    prevCol.appendChild(win);
    prevCol.appendChild(h('p', { 'class': 'mq-note' }, 'Private by design: your details and photo are processed inside your browser — nothing is uploaded or stored. QoMail builds your signature only; it does not send or receive email.'));
    /* ---------- assemble ---------- */
    var studio = h('div', { 'class': 'mq-studio' });
    studio.appendChild(side);
    studio.appendChild(form);
    studio.appendChild(prevCol);
    box.appendChild(studio);
    [nameI, titleI, compI, emailI, phoneI, webI, addrI, photoUrlI, ctaText, ctaLink, banText].forEach(function (i) { i.addEventListener('input', upd); });
    socKeys.forEach(function (k) { socI[k].addEventListener('input', upd); });
    [colorI, ctaColorI, banColorI].forEach(function (i) { i.addEventListener('input', upd); });
    fontSel.addEventListener('change', upd);
    upd();
  }


  /* ---------- Bill Scanner to Excel (OCR runs locally via Tesseract.js) ---------- */
  function billParseAmount(s) {
    if (s == null) return null;
    var m = String(s).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
    if (!m) return null;
    var v = parseFloat(m[0]);
    return isNaN(v) ? null : v;
  }
  function billParse(text) {
    var lines = String(text || '').split(/\r?\n/);
    var used = {};           // line indexes consumed by header/total detection
    var shop = '', date = '', billNo = '', total = null, subTotal = null;
    var i, line, m;
    function lastAmount(l) {
      var toks = l.match(/-?\d[\d,]*(?:\.\d+)?/g);
      return toks ? billParseAmount(toks[toks.length - 1]) : null;
    }
    // date (first date-shaped string anywhere)
    for (i = 0; i < lines.length && !date; i++) {
      m = lines[i].match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/) ||
          lines[i].match(/\b(\d{1,2})[ -](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[ -](\d{2,4})\b/i);
      if (m) { date = m[0].replace(/\s+/g, ' '); used[i] = 1; }
    }
    // bill / invoice number (token after the keyword must contain a digit)
    for (i = 0; i < lines.length && !billNo; i++) {
      m = lines[i].match(/\b(?:bill|invoice|inv|receipt|order|ref)\s*(?:no\.?|num|#)?\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9\-\/]{1,19})/i);
      if (m && /\d/.test(m[1]) && !/^\d{1,2}[\/\-.]\d{1,2}/.test(m[1])) { billNo = m[1]; used[i] = 1; }
    }
    // totals: grand total wins, then total / net / payable, then subtotal
    for (i = 0; i < lines.length; i++) {
      line = lines[i];
      if (/grand\s*total/i.test(line)) { var g = lastAmount(line); if (g != null) { total = g; used[i] = 1; } }
      else if (/sub\s*-?\s*total/i.test(line)) { var st = lastAmount(line); if (st != null) { subTotal = st; used[i] = 1; } }
      else if (/\b(total|net\s*amount|amount\s*payable|bill\s*amount|payable)\b/i.test(line) && !/qty/i.test(line)) {
        var t = lastAmount(line); if (t != null) { total = t; used[i] = 1; }
      }
    }
    if (total == null) total = subTotal;
    // shop name: first solid text line near the top that is not a form label
    for (i = 0; i < lines.length && i < 6; i++) {
      line = lines[i].trim();
      if (line.replace(/[^A-Za-z]/g, '').length < 3) continue;
      if (/^(tax\s*invoice|cash\s*bill|invoice|bill|receipt|estimate|quotation|memo)$/i.test(line)) continue;
      if (/\d{1,2}[\/\-.]\d{1,2}[\/\-.]/.test(line)) continue;
      shop = line.replace(/\s+/g, ' ');
      used[i] = 1;
      break;
    }
    return { shop: shop, date: date, billNo: billNo, total: total };
  }
  function tBillScanner(box) {
    var out = res(box);
    var file = h('input', { type: 'file', accept: 'image/*', capture: 'environment' });
    box.appendChild(field('Photo of the bill or receipt', file));
    var note = h('p', { style: 'color:#9aa7ba;font-size:.92rem;margin:8px 0 0' },
      'Your photo is read right here in your browser — it is never uploaded anywhere. OCR can misread a digit, so check the four fields before you download.');
    box.appendChild(note);
    var preview = h('img', { alt: 'Your bill photo', style: 'max-width:100%;border-radius:12px;display:none;margin-top:12px' });
    box.appendChild(preview);
    var progWrap = h('div', { style: 'display:none;margin-top:14px' });
    var progTxt = h('p', { style: 'margin:0 0 6px;color:#cfe0ff' }, 'Starting…');
    var progBar = h('progress', { max: '100', value: '0', style: 'width:100%;height:18px' });
    progWrap.appendChild(progTxt); progWrap.appendChild(progBar);
    box.appendChild(progWrap);
    var result = h('div', { style: 'display:none;margin-top:16px' });
    box.appendChild(result);
    var fBill = txt({}), fDate = txt({}), fShop = txt({}), fTotal = txt({});
    var head = h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:10px' });
    head.appendChild(field('Bill no.', fBill));
    head.appendChild(field('Bill date', fDate));
    head.appendChild(field('Shop / business name', fShop));
    head.appendChild(field('Total on the bill', fTotal));
    result.appendChild(head);
    var btnRow = h('div');
    btnRow.appendChild(btn('Download Excel (.xlsx)', dlXlsx));
    btnRow.appendChild(btn('Download CSV', dlCsv));
    btnRow.appendChild(btn('Scan another bill', function () { result.style.display = 'none'; preview.style.display = 'none'; file.value = ''; out.textContent = 'Choose a photo of the next bill.'; }));
    result.appendChild(btnRow);
    var rawWrap = h('details', { style: 'margin-top:12px' });
    var rawSum = h('summary', { style: 'cursor:pointer;color:#9aa7ba' }, 'Text read from the photo (raw)');
    var rawTxt = h('pre', { style: 'white-space:pre-wrap;font-size:.85rem;color:#c8d2e4;background:#0b1120;border:1px solid #22304f;border-radius:10px;padding:12px;max-height:260px;overflow:auto' }, '');
    rawWrap.appendChild(rawSum); rawWrap.appendChild(rawTxt);
    result.appendChild(rawWrap);
    function aoa() {
      return [
        ['Bill No.', 'Bill Date', 'Shop / Business', 'Total'],
        [fBill.value.trim(), fDate.value.trim(), fShop.value.trim(), billParseAmount(fTotal.value) != null ? billParseAmount(fTotal.value) : fTotal.value.trim()]
      ];
    }
    function anyFilled() { return !!(fBill.value.trim() || fDate.value.trim() || fShop.value.trim() || fTotal.value.trim()); }
    function fname(ext) { return 'bill-scan-' + new Date().toISOString().slice(0, 10) + '.' + ext; }
    function saveBlob(blob, name) {
      var a = h('a', { href: URL.createObjectURL(blob), download: name }); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    }
    function dlXlsx() {
      if (!anyFilled()) { out.textContent = 'There is nothing to download yet — scan a bill first, or fill in the fields.'; return; }
      if (!window.XLSX) { out.textContent = 'The Excel library could not be loaded. Please check your internet connection and reload this page, then try again.'; return; }
      var ws = window.XLSX.utils.aoa_to_sheet(aoa());
      var wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, 'Bill');
      window.XLSX.writeFile(wb, fname('xlsx'));
      out.textContent = 'Excel file downloaded: ' + fname('xlsx');
    }
    function dlCsv() {
      if (!anyFilled()) { out.textContent = 'There is nothing to download yet — scan a bill first, or fill in the fields.'; return; }
      var csv = aoa().map(function (r) {
        return r.map(function (c) { c = c == null ? '' : String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(',');
      }).join('\r\n');
      saveBlob(new Blob(['\ufeff' + csv], { type: 'text/csv' }), fname('csv'));
      out.textContent = 'CSV file downloaded: ' + fname('csv');
    }
    function setProg(pct, msg) { progWrap.style.display = 'block'; progBar.value = String(Math.max(0, Math.min(100, Math.round(pct)))); progTxt.textContent = msg; }
    function fail(msg) { progWrap.style.display = 'none'; out.textContent = msg; }
    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      if (!f) return;
      result.style.display = 'none';
      out.textContent = '';
      var url = URL.createObjectURL(f);
      preview.src = url; preview.style.display = 'block';
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 2200 / Math.max(img.width, img.height));
        if (img.width * scale < 1400) scale = Math.min(2, 1400 / Math.max(img.width, 1));
        var cv = h('canvas'); cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
        var ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, cv.width, cv.height);
        try {
          var id = ctx.getImageData(0, 0, cv.width, cv.height), d = id.data;
          for (var i = 0; i < d.length; i += 4) {
            var g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            var v = (g - 128) * 1.18 + 128; v = v < 0 ? 0 : v > 255 ? 255 : v;
            d[i] = d[i + 1] = d[i + 2] = v;
          }
          ctx.putImageData(id, 0, 0);
        } catch (e) { /* preprocessing is best-effort; OCR the photo as-is */ }
        cv.toBlob(function (blob) { runOcr(blob || f); }, 'image/png');
      };
      img.onerror = function () { fail('That file could not be opened as a photo. Please choose a JPG or PNG image of the bill.'); };
      img.src = url;
    });
    function runOcr(blob) {
      if (!window.Tesseract) { fail('The reading engine could not be loaded. Please check your internet connection and reload this page, then try again.'); return; }
      setProg(2, 'Loading the reading engine… (first time can take a little while)');
      window.Tesseract.recognize(blob, 'eng', {
        logger: function (j) {
          if (j.status === 'recognizing text') setProg(15 + j.progress * 85, 'Reading the bill… ' + Math.round(j.progress * 100) + '%');
          else if (/loading|initiali[sz]ing/.test(j.status)) setProg(6, 'Loading the reading engine…');
        }
      }).then(function (r) {
        progWrap.style.display = 'none';
        var text = (r && r.data && r.data.text) || '';
        if (!text.trim()) { fail('No text could be read from that photo. Try again with the bill flat, well lit, and filling the frame.'); return; }
        var p = billParse(text);
        fBill.value = p.billNo; fDate.value = p.date; fShop.value = p.shop;
        fTotal.value = p.total != null ? String(p.total) : '';
        rawTxt.textContent = text;
        result.style.display = 'block';
        out.textContent = 'Done — the bill number, date, shop name and total are in the form. Check and fix anything, then download your Excel file.';
      }).catch(function () {
        fail('Reading that photo failed. Please try again — a flatter, sharper, well-lit photo reads best.');
      });
    }
    out.textContent = 'Take a photo of any bill or receipt and turn it into an Excel sheet — just the bill number, date, shop name and total, in a form you can check.';
  }


  function tQoShare(box) {
    var API = 'https://gearqo-share.webtechqo.workers.dev';
    var LSKEY = 'gearqo-qoshare-albums';
    var MAX_IMAGE = 15 * 1024 * 1024, MAX_VIDEO = 200 * 1024 * 1024;

    if (!document.getElementById('qs-style')) {
      var st = document.createElement('style');
      st.id = 'qs-style';
      st.textContent =
        '.qs-tabs{display:flex;gap:8px;margin:0 0 14px}' +
        '.qs-tab{flex:1;padding:13px 8px;border-radius:12px;border:1px solid #2a3757;background:#0b1120;color:#dbe4f5;font:inherit;font-weight:700;cursor:pointer}' +
        '.qs-tab.on{background:linear-gradient(180deg,#f7e7bb,#cfa14f);color:#171106;border-color:#cfa14f}' +
        '.qs-drop{border:2px dashed #3a4a75;border-radius:14px;padding:26px 14px;text-align:center;background:#0b1120;cursor:pointer}' +
        '.qs-drop.over{border-color:#cfa14f;background:rgba(236,201,135,.06)}' +
        '.qs-big{display:block;width:100%;padding:15px;border:0;border-radius:12px;background:linear-gradient(180deg,#f7e7bb,#cfa14f);color:#171106;font:inherit;font-size:1.05rem;font-weight:800;cursor:pointer}' +
        '.qs-big:disabled{opacity:.55;cursor:wait}' +
        '.qs-ghost{display:inline-block;padding:10px 14px;border-radius:10px;border:1px solid #2a3757;background:#131c33;color:#dbe4f5;font:inherit;font-weight:700;cursor:pointer}' +
        '.qs-code{font-size:2rem;font-weight:800;letter-spacing:.14em;text-align:center;color:#f7e7bb;background:#0b1120;border:1px solid #cfa14f;border-radius:12px;padding:14px 6px;margin:10px 0}' +
        '.qs-queue{margin:12px 0}' +
        '.qs-qrow{display:flex;align-items:center;gap:10px;border:1px solid #2a3757;background:#0b1120;border-radius:10px;padding:8px 10px;margin:7px 0}' +
        '.qs-qrow img{width:46px;height:46px;object-fit:cover;border-radius:7px;background:#131c33}' +
        '.qs-seg{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 4px}' +
        '.qs-seg button{flex:1;min-width:100px;padding:11px 6px;border-radius:10px;border:1px solid #2a3757;background:#0b1120;color:#dbe4f5;font:inherit;font-weight:700;cursor:pointer}' +
        '.qs-seg button.on{border-color:#cfa14f;color:#f7e7bb;background:rgba(236,201,135,.08)}' +
        '.qs-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px;margin-top:12px}' +
        '.qs-tile{position:relative;border:1px solid #2a3757;border-radius:12px;overflow:hidden;background:#0b1120}' +
        '.qs-tile.sel{border-color:#cfa14f;box-shadow:0 0 0 1px #cfa14f}' +
        '.qs-tile .im{width:100%;height:104px;object-fit:cover;display:block;background:#131c33}' +
        '.qs-tile .vid{height:104px;display:flex;align-items:center;justify-content:center;font-size:2rem;color:#ecc987;background:#131c33;position:relative}' +
        '.qs-tile .vid img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}' +
        '.qs-tile .nm{font-size:.72rem;color:#c6d2e8;padding:6px 8px 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
        '.qs-tile .sz{font-size:.7rem;color:#8fa0bd;padding:0 8px 6px}' +
        '.qs-tile .ck{position:absolute;top:6px;left:6px;width:26px;height:26px;accent-color:#cfa14f;z-index:2}' +
        '.qs-tile .dl{position:absolute;top:4px;right:4px;width:34px;height:34px;border-radius:9px;border:1px solid #cfa14f;background:rgba(11,17,32,.85);color:#f7e7bb;font-size:17px;cursor:pointer;z-index:2}' +
        '.qs-bar{position:sticky;bottom:8px;z-index:5;display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:#10182e;border:1px solid #cfa14f;border-radius:12px;padding:10px;margin-top:14px}' +
        '.qs-bar b{color:#f7e7bb}' +
        '.qs-prog{height:10px;background:#131c33;border-radius:6px;overflow:hidden;margin:10px 0}' +
        '.qs-prog i{display:block;height:100%;width:0;background:linear-gradient(90deg,#ecc987,#cfa14f);transition:width .25s}' +
        '.qs-qrow.fail{border-color:#8c3b3b;background:#2a1215}' +
        '.qs-upbox{margin:12px 0;padding:13px 14px;border:1px solid #cfa14f;border-radius:12px;background:#10182e}' +
        '.qs-upbox.done{border-color:#3f7d4e}' +
        '.qs-upbox.part{border-color:#8c3b3b}' +
        '.qs-upcount{font-size:1.12rem;font-weight:800;color:#f7e7bb}' +
        '.qs-upnote{color:#dbe4f5;font-size:.92rem;margin-top:2px}' +
        '.qs-retrybtn{background:linear-gradient(180deg,#f7e7bb,#cfa14f);color:#171106;border:0}' +
        '.qs-msg{margin:10px 0;padding:11px 12px;border-radius:10px;background:#131c33;border:1px solid #2a3757;color:#dbe4f5}' +
        '.qs-err{border-color:#8c3b3b;background:#2a1215;color:#f3c1c1}' +
        '.qs-inp{width:100%;box-sizing:border-box;padding:14px;border-radius:12px;border:1px solid #2a3757;background:#0b1120;color:#fff;font:inherit;font-size:1.15rem;text-align:center;letter-spacing:.12em;text-transform:uppercase}' +
        '.qs-album{display:flex;align-items:center;gap:8px;border:1px solid #2a3757;background:#0b1120;border-radius:10px;padding:10px;margin:7px 0;flex-wrap:wrap}' +
        '.qs-light{position:fixed;inset:0;z-index:9990;background:rgba(2,4,10,.93);display:none;align-items:center;justify-content:center;flex-direction:column;padding:16px}' +
        '.qs-light.open{display:flex}' +
        '.qs-light img,.qs-light video{max-width:100%;max-height:76vh;border-radius:10px}' +
        '@media (max-width:480px){.qs-code{font-size:1.55rem}}';
      document.head.appendChild(st);
    }

    function fmtSize(n) {
      if (n < 1024) return n + ' B';
      if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
      if (n < 1024 * 1024 * 1024) return (n / 1048576).toFixed(1) + ' MB';
      return (n / 1073741824).toFixed(2) + ' GB';
    }
    function fmtDate(ts) {
      if (!ts) return '';
      var d = new Date(ts);
      return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    function myAlbums() {
      try { return JSON.parse(localStorage.getItem(LSKEY)) || []; } catch (e) { return []; }
    }
    function saveMyAlbums(a) {
      try { localStorage.setItem(LSKEY, JSON.stringify(a)); } catch (e) { /* private mode */ }
    }
    function api(path, opts) {
      return fetch(API + path, opts).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) throw new Error(j.error || 'QoShare is not available right now. Please try again later.');
          return j;
        });
      }).catch(function (e) {
        if (e && e.message && /available|album|code|photo|video|full|expired|selected|link/i.test(e.message)) throw e;
        throw new Error('QoShare is not available right now. Please try again later.');
      });
    }
    function triggerDownload(url, name) {
      var a = document.createElement('a');
      a.href = url;
      a.setAttribute('download', name || '');
      a.setAttribute('rel', 'noopener');
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { a.remove(); }, 400);
    }

    // ---------- layout ----------
    box.innerHTML = '';
    var tabs = h('div', { 'class': 'qs-tabs' });
    var tabCreate = h('button', { type: 'button', 'class': 'qs-tab on' }, '📤 Create album');
    var tabOpen = h('button', { type: 'button', 'class': 'qs-tab' }, '📥 Open album');
    tabs.appendChild(tabCreate); tabs.appendChild(tabOpen);
    var paneCreate = h('div', {});
    var paneOpen = h('div', { style: 'display:none' });
    box.appendChild(tabs); box.appendChild(paneCreate); box.appendChild(paneOpen);
    function showTab(which) {
      tabCreate.className = 'qs-tab' + (which === 'create' ? ' on' : '');
      tabOpen.className = 'qs-tab' + (which === 'open' ? ' on' : '');
      paneCreate.style.display = which === 'create' ? '' : 'none';
      paneOpen.style.display = which === 'open' ? '' : 'none';
    }
    tabCreate.addEventListener('click', function () { showTab('create'); });
    tabOpen.addEventListener('click', function () { showTab('open'); });

    // ================= CREATE =================
    var queue = [];           // {file, kind, thumbBlob, url, state, status}
    var expiryHours = 168;
    var targetAlbum = null;   // set when adding photos to an existing album
    var uploadCtx = null;     // {album, total, done, failed} for the current/last batch
    var runActive = false;    // an upload pool (or single retry) is running
    var guardOn = false;
    function qsBeforeUnload(e) { e.preventDefault(); e.returnValue = ''; }
    function setGuard(on) {
      if (on && !guardOn) { guardOn = true; window.addEventListener('beforeunload', qsBeforeUnload); }
      else if (!on && guardOn) { guardOn = false; window.removeEventListener('beforeunload', qsBeforeUnload); }
    }

    var drop = h('div', { 'class': 'qs-drop' });
    drop.appendChild(h('div', { style: 'font-size:2.2rem' }, '🖼️'));
    drop.appendChild(h('b', { style: 'display:block;font-size:1.05rem;margin:6px 0 2px' }, 'Tap to add photos & videos'));
    drop.appendChild(h('span', { style: 'color:#9aa7ba;font-size:.9rem' }, 'Add as many as you like — original quality, nothing is compressed.'));
    var fileInp = h('input', { type: 'file', accept: 'image/*,video/*', multiple: 'multiple', style: 'display:none' });
    drop.addEventListener('click', function () { fileInp.click(); });
    drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', function () { drop.classList.remove('over'); });
    drop.addEventListener('drop', function (e) {
      e.preventDefault(); drop.classList.remove('over');
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    });
    fileInp.addEventListener('change', function () { addFiles(fileInp.files); fileInp.value = ''; });
    paneCreate.appendChild(drop); paneCreate.appendChild(fileInp);

    var queueBox = h('div', { 'class': 'qs-queue' });
    paneCreate.appendChild(queueBox);

    var expWrap = h('div', {});
    expWrap.appendChild(h('b', { style: 'display:block;margin-top:6px' }, 'Keep the album for'));
    var seg = h('div', { 'class': 'qs-seg' });
    [['24 hours', 24], ['7 days', 168], ['Until I delete it', 0]].forEach(function (opt) {
      var b = h('button', { type: 'button', 'class': opt[1] === expiryHours ? 'on' : '' }, opt[0]);
      b.addEventListener('click', function () {
        expiryHours = opt[1];
        for (var i = 0; i < seg.children.length; i++) seg.children[i].className = '';
        b.className = 'on';
      });
      seg.appendChild(b);
    });
    expWrap.appendChild(seg);
    paneCreate.appendChild(expWrap);

    var upBtn = h('button', { type: 'button', 'class': 'qs-big', style: 'margin-top:12px' }, 'Create album & upload');
    paneCreate.appendChild(upBtn);
    var upPanel = h('div', { 'class': 'qs-upbox', style: 'display:none' });
    var upCount = h('div', { 'class': 'qs-upcount' }, '');
    var upProg = h('div', { 'class': 'qs-prog' }); var upBar = h('i', {}); upProg.appendChild(upBar);
    var upNote = h('div', { 'class': 'qs-upnote' }, 'Keep this page open until all photos are uploaded.');
    var upRetryWrap = h('div', { style: 'margin-top:9px' });
    upPanel.appendChild(upCount); upPanel.appendChild(upProg); upPanel.appendChild(upNote); upPanel.appendChild(upRetryWrap);
    paneCreate.appendChild(upPanel);
    var createMsg = h('div', {});
    paneCreate.appendChild(createMsg);
    var resultBox = h('div', {});
    paneCreate.appendChild(resultBox);

    var mineWrap = h('div', { style: 'margin-top:22px' });
    paneCreate.appendChild(mineWrap);

    function makeThumb(entry) {
      return new Promise(function (resolve) {
        if (entry.kind === 'image') {
          var url = URL.createObjectURL(entry.file);
          var img = new Image();
          img.onload = function () {
            try {
              var scale = Math.min(1, 480 / Math.max(img.width, img.height));
              var c = document.createElement('canvas');
              c.width = Math.max(1, Math.round(img.width * scale));
              c.height = Math.max(1, Math.round(img.height * scale));
              c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
              if (c.toBlob) c.toBlob(function (b) { resolve(b); }, 'image/jpeg', 0.72);
              else resolve(null);
            } catch (e) { resolve(null); }
            URL.revokeObjectURL(url);
          };
          img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
          img.src = url;
        } else {
          // Video: try to capture the first frame; a clean tile is the fallback.
          var v = document.createElement('video');
          var done = false;
          var finish = function (b) { if (!done) { done = true; try { URL.revokeObjectURL(v.src); } catch (e) {} resolve(b); } };
          setTimeout(function () { finish(null); }, 3500);
          v.muted = true; v.playsInline = true; v.preload = 'metadata';
          v.addEventListener('loadeddata', function () { try { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); } catch (e) { finish(null); } });
          v.addEventListener('seeked', function () {
            try {
              var sc = Math.min(1, 480 / Math.max(v.videoWidth || 480, v.videoHeight || 480));
              var c = document.createElement('canvas');
              c.width = Math.max(1, Math.round((v.videoWidth || 480) * sc));
              c.height = Math.max(1, Math.round((v.videoHeight || 480) * sc));
              c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
              if (c.toBlob) c.toBlob(function (b) { finish(b); }, 'image/jpeg', 0.72);
              else finish(null);
            } catch (e) { finish(null); }
          });
          v.addEventListener('error', function () { finish(null); });
          v.src = URL.createObjectURL(entry.file);
        }
      });
    }

    function addFiles(list) {
      var skipped = [];
      var pending = [];
      for (var i = 0; i < list.length; i++) {
        (function (f) {
          var kind = f.type.indexOf('image/') === 0 ? 'image' : (f.type.indexOf('video/') === 0 ? 'video' : null);
          if (!kind) { skipped.push(f.name + ' (not a photo or video)'); return; }
          if (kind === 'image' && f.size > MAX_IMAGE) { skipped.push(f.name + ' (photo over 15 MB)'); return; }
          if (kind === 'video' && f.size > MAX_VIDEO) { skipped.push(f.name + ' (video over 200 MB)'); return; }
          var entry = { file: f, kind: kind, thumbBlob: null, url: URL.createObjectURL(f), state: 'queued', status: '' };
          queue.push(entry);
          pending.push(makeThumb(entry).then(function (b) { entry.thumbBlob = b; renderQueue(); }));
        })(list[i]);
      }
      renderQueue();
      if (skipped.length) {
        createMsg.innerHTML = '';
        createMsg.appendChild(h('div', { 'class': 'qs-msg qs-err' }, 'Skipped: ' + skipped.join('; ')));
      }
      Promise.all(pending).then(renderQueue);
    }

    function renderQueue() {
      queueBox.innerHTML = '';
      if (!queue.length) return;
      queueBox.appendChild(h('b', {}, queue.length + (queue.length === 1 ? ' file' : ' files') + ' ready to upload'));
      queue.forEach(function (entry) {
        var row = h('div', { 'class': 'qs-qrow' + (entry.state === 'failed' ? ' fail' : '') });
        if (entry.kind === 'image') {
          row.appendChild(h('img', { src: entry.url, alt: '' }));
        } else {
          var ph = h('div', { style: 'width:46px;height:46px;border-radius:7px;background:#131c33;display:flex;align-items:center;justify-content:center;font-size:20px;flex:none' }, '🎬');
          row.appendChild(ph);
        }
        var mid = h('div', { style: 'flex:1;min-width:0' });
        mid.appendChild(h('b', { style: 'display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:.92rem' }, entry.file.name));
        mid.appendChild(h('span', { style: 'color:#9aa7ba;font-size:.8rem' }, fmtSize(entry.file.size) + (entry.status ? ' · ' + entry.status : '')));
        row.appendChild(mid);
        if (entry.state === 'failed' && !runActive && uploadCtx && uploadCtx.album) {
          var rt = h('button', { type: 'button', 'class': 'qs-ghost qs-retrybtn', style: 'padding:6px 11px' }, 'Retry');
          rt.addEventListener('click', function () {
            runUploads(uploadCtx.album, [entry]).then(finishUpload);
          });
          row.appendChild(rt);
        }
        if (!runActive && entry.state !== 'uploading') {
          var rm = h('button', { type: 'button', 'class': 'qs-ghost', style: 'padding:6px 11px', 'aria-label': 'Remove' }, '✕');
          rm.addEventListener('click', function () {
            URL.revokeObjectURL(entry.url);
            var qi = queue.indexOf(entry);
            if (qi >= 0) queue.splice(qi, 1);
            renderQueue();
          });
          row.appendChild(rm);
        }
        queueBox.appendChild(row);
      });
    }

    function renderMine() {
      mineWrap.innerHTML = '';
      var mine = myAlbums().filter(function (a) { return !a.expiresAt || a.expiresAt > Date.now(); });
      if (!mine.length) return;
      mineWrap.appendChild(h('h3', { style: 'margin:0 0 4px' }, 'Your albums on this device'));
      mine.forEach(function (a) {
        var row = h('div', { 'class': 'qs-album' });
        var info = h('div', { style: 'flex:1;min-width:170px' });
        info.appendChild(h('b', { style: 'letter-spacing:.1em;color:#f7e7bb' }, a.code));
        info.appendChild(h('span', { style: 'display:block;color:#9aa7ba;font-size:.82rem' },
          a.count + ' files · made ' + fmtDate(a.createdAt) + (a.expiresAt ? ' · deletes ' + fmtDate(a.expiresAt) : ' · kept until you delete it')));
        row.appendChild(info);
        var cp = h('button', { type: 'button', 'class': 'qs-ghost' }, 'Copy code');
        cp.addEventListener('click', function () {
          if (navigator.clipboard) navigator.clipboard.writeText(a.code);
          cp.textContent = 'Copied ✓';
          setTimeout(function () { cp.textContent = 'Copy code'; }, 1500);
        });
        row.appendChild(cp);
        var add = h('button', { type: 'button', 'class': 'qs-ghost' }, 'Add photos');
        add.addEventListener('click', function () {
          targetAlbum = a;
          upBtn.textContent = 'Upload to album ' + a.code;
          expWrap.style.display = 'none';
          createMsg.innerHTML = '';
          createMsg.appendChild(h('div', { 'class': 'qs-msg' }, 'Adding photos to album ' + a.code + '. Pick the photos above, then tap the upload button.'));
          window.scrollTo({ top: box.offsetTop - 70, behavior: 'smooth' });
        });
        row.appendChild(add);
        var del = h('button', { type: 'button', 'class': 'qs-ghost', style: 'color:#f3c1c1' }, 'Delete album');
        del.addEventListener('click', function () {
          if (!window.confirm('Delete this album and all its photos? Anyone with the code will no longer be able to open it.')) return;
          del.disabled = true; del.textContent = 'Deleting…';
          api('/api/albums/' + a.albumId, { method: 'DELETE', headers: { 'X-Owner-Token': a.ownerToken } })
            .then(function () {
              saveMyAlbums(myAlbums().filter(function (x) { return x.albumId !== a.albumId; }));
              renderMine();
            })
            .catch(function (e) { del.disabled = false; del.textContent = 'Delete album'; window.alert(e.message); });
        });
        row.appendChild(del);
        mineWrap.appendChild(row);
      });
    }

    function showProgress() {
      if (!uploadCtx) return;
      var settled = uploadCtx.done + uploadCtx.failed;
      upPanel.style.display = '';
      upPanel.className = 'qs-upbox';
      upCount.textContent = 'Uploading ' + settled + ' of ' + uploadCtx.total;
      upBar.style.width = (uploadCtx.total ? Math.round(settled / uploadCtx.total * 100) : 0) + '%';
      upNote.textContent = 'Keep this page open until all photos are uploaded.';
      upRetryWrap.innerHTML = '';
    }

    function uploadOne(album, entry) {
      var fd = new FormData();
      fd.append('file', entry.file, entry.file.name);
      if (entry.thumbBlob) fd.append('thumb', entry.thumbBlob, 'thumb.jpg');
      return api('/api/albums/' + album.albumId + '/items', {
        method: 'POST', headers: { 'X-Owner-Token': album.ownerToken }, body: fd
      }).then(function () { return true; }, function () { return false; });
    }

    // Uploads entries with at most 3 files in flight at once. Successful files
    // leave the queue; failed files stay in the queue, marked failed, for retry.
    function runUploads(album, entries) {
      runActive = true;
      setGuard(true);
      showProgress();
      renderQueue();
      var idx = 0, active = 0;
      return new Promise(function (resolve) {
        function pump() {
          if (idx >= entries.length && active === 0) { runActive = false; resolve(); return; }
          while (active < 3 && idx < entries.length) {
            (function (entry) {
              idx++; active++;
              if (entry.state === 'failed') uploadCtx.failed--;
              entry.state = 'uploading'; entry.status = 'Uploading…';
              renderQueue();
              uploadOne(album, entry).then(function (ok) {
                active--;
                if (ok) {
                  entry.state = 'done'; entry.status = 'Done ✓';
                  uploadCtx.done++;
                  album.count++;
                  var qi = queue.indexOf(entry);
                  if (qi >= 0) queue.splice(qi, 1);
                  URL.revokeObjectURL(entry.url);
                } else {
                  entry.state = 'failed'; entry.status = 'Failed — tap Retry';
                  uploadCtx.failed++;
                }
                showProgress();
                renderQueue();
                pump();
              });
            })(entries[idx]);
          }
        }
        pump();
      });
    }

    function finishUpload() {
      setGuard(false);
      if (!uploadCtx || !uploadCtx.album) return;
      var album = uploadCtx.album;
      var mine = myAlbums();
      mine.forEach(function (x) { if (x.albumId === album.albumId) x.count = album.count; });
      saveMyAlbums(mine);
      var failedEntries = queue.filter(function (e) { return e.state === 'failed'; });
      upPanel.style.display = '';
      upRetryWrap.innerHTML = '';
      upBar.style.width = (uploadCtx.total ? Math.round(uploadCtx.done / uploadCtx.total * 100) : 100) + '%';
      if (failedEntries.length) {
        upPanel.className = 'qs-upbox part';
        upCount.textContent = uploadCtx.done + ' of ' + uploadCtx.total + ' uploaded — ' + failedEntries.length + ' failed';
        upNote.textContent = 'Some photos did not upload. Check your connection, then tap Retry failed.';
        var rb = h('button', { type: 'button', 'class': 'qs-ghost qs-retrybtn' }, 'Retry failed (' + failedEntries.length + ')');
        rb.addEventListener('click', function () {
          runUploads(uploadCtx.album, failedEntries.slice()).then(finishUpload);
        });
        upRetryWrap.appendChild(rb);
      } else {
        upPanel.className = 'qs-upbox done';
        upCount.textContent = 'All ' + uploadCtx.total + (uploadCtx.total === 1 ? ' photo' : ' photos') + ' uploaded ✓';
        upNote.textContent = 'Done — you can close this page now.';
      }
      renderQueue();
      renderMine();
    }

    upBtn.addEventListener('click', function () {
      if (!queue.length) {
        createMsg.innerHTML = '';
        createMsg.appendChild(h('div', { 'class': 'qs-msg qs-err' }, 'Add at least one photo or video first.'));
        return;
      }
      upBtn.disabled = true;
      createMsg.innerHTML = '';
      resultBox.innerHTML = '';
      var entries = queue.slice();
      uploadCtx = { album: null, total: entries.length, done: 0, failed: 0 };
      var albumPromise = targetAlbum
        ? Promise.resolve(targetAlbum)
        : api('/api/albums', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ expiryHours: expiryHours })
          }).then(function (j) {
            var rec = { albumId: j.albumId, code: j.code, ownerToken: j.ownerToken, createdAt: Date.now(), expiresAt: j.expiresAt, count: 0 };
            var mine = myAlbums(); mine.unshift(rec); saveMyAlbums(mine);
            return rec;
          });
      albumPromise.then(function (album) {
        uploadCtx.album = album;
        return runUploads(album, entries).then(function () { return album; });
      }).then(function (album) {
        finishUpload();
        showCodePanel(album);
        targetAlbum = null;
        upBtn.textContent = 'Create album & upload';
        expWrap.style.display = '';
      }).catch(function (e) {
        setGuard(false);
        upPanel.style.display = 'none';
        createMsg.innerHTML = '';
        createMsg.appendChild(h('div', { 'class': 'qs-msg qs-err' }, e.message));
      }).then(function () { upBtn.disabled = false; });
    });

    function showCodePanel(album) {
      resultBox.innerHTML = '';
      var res = { album: album };
        var panel = h('div', { 'class': 'qs-msg', style: 'border-color:#cfa14f' });
        panel.appendChild(h('b', {}, 'Your album code — share this with your friend:'));
        panel.appendChild(h('div', { 'class': 'qs-code' }, res.album.code));
        var cp = h('button', { type: 'button', 'class': 'qs-ghost' }, 'Copy code');
        cp.addEventListener('click', function () {
          if (navigator.clipboard) navigator.clipboard.writeText(res.album.code);
          cp.textContent = 'Copied ✓';
          setTimeout(function () { cp.textContent = 'Copy code'; }, 1500);
        });
        panel.appendChild(cp);
        var wa = h('a', {
          'class': 'qs-ghost', style: 'margin-left:8px;text-decoration:none',
          href: 'https://wa.me/?text=' + encodeURIComponent('I shared photos with you on QoShare. Open Gearqo → QoShare → Open album and type this code: ' + res.album.code),
          target: '_blank', rel: 'noopener'
        }, 'Share on WhatsApp');
        panel.appendChild(wa);
        panel.appendChild(h('p', { style: 'color:#9aa7ba;font-size:.88rem;margin:10px 0 0' },
          'Your friend opens Gearqo → QoShare → Open album and types the code. Anyone with the code can open the album, so send it only to your person. Downloads are the exact original files — same quality you uploaded.'));
      resultBox.appendChild(panel);
    }

    renderMine();

    // ================= OPEN =================
    var codeInp = h('input', { 'class': 'qs-inp', placeholder: 'TYPE THE CODE', maxlength: '12', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    var openBtn = h('button', { type: 'button', 'class': 'qs-big', style: 'margin-top:10px' }, 'Open album');
    var openMsg = h('div', {});
    paneOpen.appendChild(h('b', { style: 'display:block;margin-bottom:8px' }, 'Got a code from a friend?'));
    paneOpen.appendChild(codeInp);
    paneOpen.appendChild(openBtn);
    paneOpen.appendChild(openMsg);
    var gridWrap = h('div', {});
    paneOpen.appendChild(gridWrap);

    var session = null;   // {albumId, viewToken, items:[], expiresAt}
    var selected = {};    // itemId -> true

    var light = h('div', { 'class': 'qs-light' });
    document.body.appendChild(light);
    function closeLight() { light.classList.remove('open'); light.innerHTML = ''; }
    light.addEventListener('click', function (e) { if (e.target === light) closeLight(); });
    function showLight(item) {
      light.innerHTML = '';
      var url = API + '/api/albums/' + session.albumId + '/items/' + item.id + '/download?t=' + encodeURIComponent(session.viewToken);
      if (item.kind === 'image') {
        light.appendChild(h('img', { src: url, alt: item.name }));
      } else {
        var v = h('video', { src: url, controls: 'controls', playsinline: 'playsinline', style: 'background:#000' });
        light.appendChild(v);
      }
      light.appendChild(h('div', { style: 'color:#dbe4f5;margin:10px 0;font-size:.9rem;text-align:center' }, item.name + ' · ' + fmtSize(item.size)));
      var row = h('div', { style: 'display:flex;gap:8px' });
      var dl = h('button', { type: 'button', 'class': 'qs-ghost', style: 'background:linear-gradient(180deg,#f7e7bb,#cfa14f);color:#171106;border:0' }, '⬇ Download original');
      dl.addEventListener('click', function () { triggerDownload(url, item.name); });
      row.appendChild(dl);
      var cl = h('button', { type: 'button', 'class': 'qs-ghost' }, 'Close');
      cl.addEventListener('click', closeLight);
      row.appendChild(cl);
      light.appendChild(row);
      light.classList.add('open');
    }

    function itemUrl(item, part) {
      return API + '/api/albums/' + session.albumId + '/items/' + item.id + '/' + part + '?t=' + encodeURIComponent(session.viewToken);
    }

    function renderGrid() {
      gridWrap.innerHTML = '';
      if (!session) return;
      var items = session.items;
      gridWrap.appendChild(h('b', {}, items.length + (items.length === 1 ? ' file' : ' files') +
        (session.expiresAt ? ' · this album deletes itself ' + fmtDate(session.expiresAt) : '')));
      var grid = h('div', { 'class': 'qs-grid' });
      items.forEach(function (item) {
        var tile = h('div', { 'class': 'qs-tile' + (selected[item.id] ? ' sel' : '') });
        var ck = h('input', { type: 'checkbox', 'class': 'ck', 'aria-label': 'Select ' + item.name });
        ck.checked = !!selected[item.id];
        ck.addEventListener('change', function () {
          if (ck.checked) selected[item.id] = true; else delete selected[item.id];
          tile.className = 'qs-tile' + (ck.checked ? ' sel' : '');
          updateBar();
        });
        tile.appendChild(ck);
        var dl = h('button', { type: 'button', 'class': 'dl', 'aria-label': 'Download ' + item.name }, '⬇');
        dl.addEventListener('click', function (e) { e.stopPropagation(); triggerDownload(itemUrl(item, 'download'), item.name); });
        tile.appendChild(dl);
        if (item.kind === 'image') {
          var im = h('img', { 'class': 'im', loading: 'lazy', alt: item.name, src: item.hasThumb ? itemUrl(item, 'thumb') : itemUrl(item, 'download') });
          im.addEventListener('click', function () { showLight(item); });
          tile.appendChild(im);
        } else {
          var vd = h('div', { 'class': 'vid' });
          if (item.hasThumb) vd.appendChild(h('img', { src: itemUrl(item, 'thumb'), alt: '', loading: 'lazy' }));
          vd.appendChild(h('span', { style: 'position:relative;z-index:1' }, '▶'));
          vd.addEventListener('click', function () { showLight(item); });
          tile.appendChild(vd);
        }
        tile.appendChild(h('div', { 'class': 'nm' }, item.name));
        tile.appendChild(h('div', { 'class': 'sz' }, fmtSize(item.size)));
        grid.appendChild(tile);
      });
      gridWrap.appendChild(grid);
      var barEl = h('div', { 'class': 'qs-bar' });
      barEl.appendChild(h('span', {}, '')); // placeholder replaced by updateBar
      gridWrap.appendChild(barEl);
      gridWrap._bar = barEl;
      updateBar();
    }

    function updateBar() {
      var barEl = gridWrap._bar;
      if (!barEl || !session) return;
      var n = Object.keys(selected).length;
      barEl.innerHTML = '';
      barEl.appendChild(h('b', {}, n + ' selected'));
      var all = h('button', { type: 'button', 'class': 'qs-ghost' }, 'Select all');
      all.addEventListener('click', function () {
        session.items.forEach(function (it) { selected[it.id] = true; });
        renderGrid();
      });
      barEl.appendChild(all);
      var clr = h('button', { type: 'button', 'class': 'qs-ghost' }, 'Clear');
      clr.addEventListener('click', function () { selected = {}; renderGrid(); });
      barEl.appendChild(clr);
      var dlb = h('button', { type: 'button', 'class': 'qs-ghost', style: 'background:linear-gradient(180deg,#f7e7bb,#cfa14f);color:#171106;border:0' }, '⬇ Download selected');
      dlb.disabled = !n;
      dlb.addEventListener('click', downloadSelected);
      barEl.appendChild(dlb);
      var note = h('span', { style: 'color:#9aa7ba;font-size:.8rem' }, 'Downloads are the exact original files.');
      barEl.appendChild(note);
    }

    function downloadSelected() {
      var ids = Object.keys(selected);
      if (!ids.length) return;
      var items = session.items.filter(function (it) { return selected[it.id]; });
      if (ids.length === 1) {
        items.forEach(function (it, i) {
          setTimeout(function () { triggerDownload(itemUrl(it, 'download'), it.name); }, i * 700);
        });
        return;
      }
      openMsg.innerHTML = '';
      var m = h('div', { 'class': 'qs-msg' }, 'Preparing your download…');
      openMsg.appendChild(m);
      api('/api/albums/' + session.albumId + '/zip', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ viewToken: session.viewToken, itemIds: ids })
      }).then(function (j) {
        m.textContent = 'Your download is starting — ' + j.count + ' files in one ZIP, all original quality.';
        triggerDownload(API + '/api/albums/' + session.albumId + '/zip?t=' + encodeURIComponent(j.zipToken), 'QoShare-album.zip');
      }).catch(function (e) {
        m.className = 'qs-msg qs-err';
        m.textContent = e.message;
      });
    }

    function doOpen() {
      var code = codeInp.value.trim();
      if (!code) return;
      openBtn.disabled = true;
      openMsg.innerHTML = '';
      var m = h('div', { 'class': 'qs-msg' }, 'Opening…');
      openMsg.appendChild(m);
      api('/api/albums/open', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code })
      }).then(function (j) {
        session = { albumId: j.albumId, viewToken: j.viewToken, items: j.items, expiresAt: j.expiresAt };
        selected = {};
        m.remove();
        renderGrid();
      }).catch(function (e) {
        m.className = 'qs-msg qs-err';
        m.textContent = e.message;
      }).then(function () { openBtn.disabled = false; });
    }
    openBtn.addEventListener('click', doOpen);
    codeInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') doOpen(); });

    // Arriving with ?code=XXXX-XXXX (from a shared link) opens straight away.
    var q = new URLSearchParams(window.location.search).get('code');
    if (q) { codeInp.value = q; showTab('open'); doOpen(); }
  }

  var BUILDERS = {
    'word-counter': tWordCounter, 'character-counter': tCharCounter, 'text-case-converter': tCase, 'text-compare': tTextCompare,
    'text-reverser': tReverse, 'remove-duplicate-lines': tDedupe, 'lorem-ipsum-generator': tLorem,
    'base64-encoder-decoder': tBase64, 'url-encoder-decoder': tUrl, 'json-formatter': tJson,
    'html-minifier': tHtmlMin, 'age-calculator': tAge, 'bmi-calculator': tBmi, 'loan-calculator': tLoan,
    'percentage-calculator': tPct, 'discount-calculator': tDiscount, 'unit-converter': tUnit,
    'color-code-converter': tColor, 'random-number-generator': tRandomNum, 'random-password-generator': tPassword,
    'image-preview-tool': tImgPreview, 'image-resizer': tImgResize, 'image-compressor': tImgCompress,
    'image-background-color-changer': tImgBg, 'image-cropper': tImgCrop,
    'jpg-to-png-converter': function (b) { tImgConvert(b, 'image/png', 'PNG', false); },
    'png-to-jpg-converter': function (b) { tImgConvert(b, 'image/jpeg', 'JPG', true); },
    'image-to-webp-converter': function (b) { tImgConvert(b, 'image/webp', 'WEBP', false); },
    'qr-code-generator': tQr, 'scientific-calculator': tSciCalc, 'stopwatch-timer': tStopwatch,
    'image-to-pdf': tImgToPdf, 'pdf-to-image': tPdfToImg,
    'calendar': tCalendar, 'translator': tTranslator, 'currency-converter': tCurrency, 'country-capital-finder': tCapital,
    'concrete-mix-calculator': tConcreteMix, 'brick-calculator': tBrick, 'concrete-volume-calculator': tConcreteVol, 'steel-weight-calculator': tSteelWeight, 'tile-calculator': tTiles, 'ohms-law-calculator': tOhmsLaw, 'voltage-drop-calculator': tVoltageDrop, 'power-converter': tPowerConvert, 'torque-converter': tTorque, 'plaster-calculator': tPlaster, 'paint-calculator': tPaint, 'mortar-calculator': tMortar, 'rcc-slab-calculator': tSlabEst, 'footing-calculator': tFooting, 'excavation-calculator': tExcavation, 'formwork-calculator': tFormwork, 'water-tank-calculator': tTank, 'duct-size-calculator': tDuctSize, 'pipe-size-calculator': tPipeSize, 'ac-size-calculator': tAcSize, 'conduit-fill-calculator': tConduitFill, 'staircase-calculator': tStaircase, 'block-calculator': tBlocks, 'rebar-calculator': tRebarSlab, 'roofing-sheet-calculator': tRoofing,
    'color-palette-generator': tPalette, 'gradient-generator': tGradient, 'contrast-checker': tContrast, 'aspect-ratio-calculator': tAspect, 'image-color-picker': tImgColorPicker, 'lorem-ipsum-generator': tLorem, 'px-to-rem-converter': tPxRem, 'box-shadow-generator': tShadow, 'file-transfer': tFileTransfer, 'photo-palette': tPhotoPalette, 'svg-optimizer': tSvgOptimizer, 'favicon-generator': tFavicon, 'pattern-generator': tPattern, 'type-scale-calculator': tTypeScale, 'tints-and-shades': tTintsShades, 'border-radius-generator': tRadius, 'svg-to-png': tSvgToPng, 'cmyk-converter': tCmyk, 'paper-sizes': tPaper, 'placeholder-image': tPlaceholder, 'image-to-base64': tImgBase64, 'duotone-maker': tDuotone, 'color-harmonies': tHarmonies, 'christmas-poster': tChristmasPoster,
    'uuid-generator': tUuid, 'timestamp-converter': tTimestamp, 'resume-builder': tResume, 'cover-letter-generator': tCoverLetter, 'salary-converter': tSalary, 'date-calculator': tDateCalc,
    'attendance-register': tAttendanceRegister, 'payslip-generator': tPayslip, 'offer-letter-generator': tOfferLetter, 'working-days-calculator': tWorkingDays, 'notice-period-calculator': tNoticePeriod, 'leave-balance-calculator': tLeaveBalance, 'leave-days-planner': tLeavePlanner, 'overtime-calculator': tOvertime, 'shift-hours-calculator': tShiftHours, 'salary-breakdown': tSalaryBreakdown,
    'gpa-calculator': tGpa, 'study-timer': tStudyTimer, 'quadratic-solver': tQuadratic, 'roman-numeral-converter': tRoman, 'gst-vat-calculator': tGst, 'profit-margin-calculator': tMargin, 'break-even-calculator': tBreakeven, 'invoice-generator': tInvoice, 'quotation-maker': tQuotation, 'receipt-maker': tReceipt, 'business-loan-calculator': tBizLoan, 'uae-gratuity-calculator': tGratuity, 'late-payment-calculator': tLatePay, 'expense-tracker': tExpenses, 'discount-tax-calculator': tDiscountTax, 'roi-calculator': tRoi, 'day-rate-calculator': tDayRate, 'seo-checker': tSeoChecker, 'social-seo-checker': tSocialSeoChecker, 'golden-hour-calculator': tGoldenHour, 'depth-of-field-calculator': tDof, 'print-size-calculator': tPrintSize, 'rule-500-calculator': t500Rule,
    'youtube-money-calculator': tYtMoney, 'hashtag-generator': tHashtags, 'video-file-size-calculator': tVideoSize, 'upload-time-calculator': tUploadTime, 'slow-motion-calculator': tSlowMo, 'film-storage-calculator': tFilmStorage, 'call-sheet-generator': tCallSheet, 'shot-list-generator': tShotList,
    'document-scanner': tScanner, 'notes': tNotes, 'code-snippets': tSnippets, 'document-redaction': tRedact,
    'vocal-remover': tVocalRemover, 'audio-trimmer': tAudioTrimmer, 'audio-speed-changer': tSpeedChanger, 'audio-enhancer': tAudioEnhancer, 'mp3-noise-cleaner': tMp3NoiseCleaner, 'metronome': tMetronome,
    'image-upscaler': tImageUpscaler, 'video-enhancer': tVideoEnhancer, 'status-photo-maker': tStatusMaker,
    'recipe-scaler': tRecipeScaler, 'cooking-converter': tCookingConverter, 'household-budget-planner': tBudgetPlanner, 'daily-expense-tracker': tDailyExpenses, 'grocery-list-maker': tGroceryList, 'electricity-bill-estimator': tElecBill, 'chit-fund-calculator': tChitFund, 'moi-gift-record': tMoiRecord, 'school-fee-reminder': tSchoolFees, 'lpg-tracker': tLpgTracker,
    'bill-splitter': tBillSplitter, 'fuel-cost-calculator': tFuelCost, 'land-area-converter': tLandConverter, 'rent-affordability-calculator': tRentAffordability, 'electricity-cost-calculator': tElecCost, 'marks-percentage-calculator': tMarks, 'attendance-calculator': tAttendance, 'freelance-rate-calculator': tFreelanceRate,
    'pdf-toolkit': tPdfToolkit, 'spreadsheet': tSpreadsheet, 'document-writer': tDocWriter,
    'email-signature-generator': tEmailSignature, 'bill-scanner': tBillScanner, 'qoshare': tQoShare
  };
  function init() {
    var box = document.getElementById('tool');
    if (!box) return;
    var fn = BUILDERS[box.getAttribute('data-t')];
    if (fn) {
      box.innerHTML = ''; fn(box);
      /* results always sit BELOW the inputs (owner's rule) */
      box.querySelectorAll('.res').forEach(function (r) { box.appendChild(r); });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
/* ext-newtab (2026-12-25, owner rule): any link that leaves this site opens in a
   new tab (target=_blank, rel="noopener noreferrer"); on-site links stay same-tab.
   "This site" = same origin AND same top-level path segment (/gearqo/ or
   /toolverse/), so our other sites (hub, Gold, Scanqo, Worldqo) count as external.
   Download/blob anchors and non-http(s) links are never touched. */
(function () {
  function seg(p) { var s = String(p || '').split('/'); for (var i = 0; i < s.length; i++) { if (s[i]) return s[i]; } return ''; }
  function upgrade(a) {
    if (!a || a.tagName !== 'A' || a.hasAttribute('download')) return;
    var href = a.getAttribute('href');
    if (!href) return;
    var u;
    try { u = new URL(href, window.location.href); } catch (e) { return; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
    var external = u.origin !== window.location.origin || seg(u.pathname) !== seg(window.location.pathname);
    if (!external) return;
    if (a.target !== '_blank') a.target = '_blank';
    var parts = (a.getAttribute('rel') || '').split(/\s+/), out = [], i;
    for (i = 0; i < parts.length; i++) { if (parts[i] && out.indexOf(parts[i]) === -1) out.push(parts[i]); }
    if (out.indexOf('noopener') === -1) out.push('noopener');
    if (out.indexOf('noreferrer') === -1) out.push('noreferrer');
    a.setAttribute('rel', out.join(' '));
  }
  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    var list = root.querySelectorAll('a[href]');
    for (var i = 0; i < list.length; i++) upgrade(list[i]);
  }
  function start() {
    scan(document);
    if (!window.MutationObserver || !document.documentElement) return;
    var mo = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i], j, n;
        if (m.type === 'attributes') { upgrade(m.target); continue; }
        for (j = 0; j < m.addedNodes.length; j++) {
          n = m.addedNodes[j];
          if (n.nodeType !== 1) continue;
          if (n.tagName === 'A') upgrade(n);
          scan(n);
        }
      }
    });
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

/* pwa-track: GA4 PWA install/launch events */
(function(){function t(n){if(window.gtag){try{gtag('event',n);}catch(e){}}}window.addEventListener('appinstalled',function(){t('pwa_install');try{var _qb=JSON.stringify({s:'gearqo'});if(navigator.sendBeacon){navigator.sendBeacon('https://qo-stats.webtechqo.workers.dev/i',_qb);}else if(window.fetch){fetch('https://qo-stats.webtechqo.workers.dev/i',{method:'POST',body:_qb,headers:{'Content-Type':'text/plain'},keepalive:true}).catch(function(){});}}catch(e){}});try{var s=(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)||window.navigator.standalone===true;if(s&&!sessionStorage.getItem('pwa_launch')){sessionStorage.setItem('pwa_launch','1');t('pwa_launch');}}catch(e){}})();
