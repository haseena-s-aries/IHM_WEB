/* Photo quality check for checkpoint images (warning only).
   Same rules and limits as the mobile app (lib/service/photo_quality.dart). */
(function () {
    "use strict";
    var L = {
        size: 512, darkMean: 35, dimMean: 50, dimP95: 90,
        clippedShare: 0.5, brightMean: 235,
        blurSharpness: 100, blurMinContrast: 10, minSide: 600
    };

    function evaluate(gray, w, h, ow, oh) {
        var n = gray.length, hist = new Array(256).fill(0), sum = 0, clipped = 0, i;
        for (i = 0; i < n; i++) {
            var v = Math.max(0, Math.min(255, Math.round(gray[i])));
            sum += gray[i]; hist[v]++; if (v >= 250) clipped++;
        }
        var mean = sum / n, sq = 0;
        for (i = 0; i < n; i++) sq += (gray[i] - mean) * (gray[i] - mean);
        var contrast = Math.sqrt(sq / n), acc = 0, p95 = 255;
        for (i = 0; i < 256; i++) { acc += hist[i]; if (acc >= n * 0.95) { p95 = i; break; } }

        var sharp = 0;
        if (w >= 8 && h >= 8) {
            for (var ty = 0; ty < 4; ty++) for (var tx = 0; tx < 4; tx++) {
                var x0 = Math.max(1, Math.floor(tx * w / 4)), x1 = Math.min(w - 1, Math.floor((tx + 1) * w / 4));
                var y0 = Math.max(1, Math.floor(ty * h / 4)), y1 = Math.min(h - 1, Math.floor((ty + 1) * h / 4));
                var s = 0, s2 = 0, c = 0;
                for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) {
                    var k = y * w + x;
                    var lap = 4 * gray[k] - gray[k - 1] - gray[k + 1] - gray[k - w] - gray[k + w];
                    s += lap; s2 += lap * lap; c++;
                }
                if (c) { var m = s / c; sharp = Math.max(sharp, s2 / c - m * m); }
            }
        }
        var issues = [];
        if (mean < L.darkMean || (mean < L.dimMean && p95 < L.dimP95)) issues.push("dark");
        if (clipped / n > L.clippedShare || mean > L.brightMean) issues.push("bright");
        if (w >= 8 && h >= 8 && sharp < L.blurSharpness && contrast >= L.blurMinContrast) issues.push("blurry");
        if (Math.min(ow, oh) < L.minSide) issues.push("small");
        return { issues: issues, brightness: mean, sharpness: sharp };
    }

    // Area average resize: same formula as the app (PhotoQuality.boxResize).
    function boxResize(src, sw, sh, w, h) {
        if (sw === w && sh === h) return src;
        var out = new Float64Array(w * h);
        for (var y = 0; y < h; y++) {
            var y0 = Math.floor(y * sh / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sh / h));
            for (var x = 0; x < w; x++) {
                var x0 = Math.floor(x * sw / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sw / w)), sum = 0;
                for (var yy = y0; yy < y1; yy++) { var row = yy * sw; for (var xx = x0; xx < x1; xx++) sum += src[row + xx]; }
                out[y * w + x] = sum / ((y1 - y0) * (x1 - x0));
            }
        }
        return out;
    }

    function analyzeFile(file) {
        if (!file || !/^image\//.test(file.type || "") || typeof createImageBitmap !== "function")
            return Promise.resolve({ issues: [] });
        return createImageBitmap(file, { imageOrientation: "from-image" }).then(function (bmp) {
            var ow = bmp.width, oh = bmp.height;
            // Work on the full photo (camera photos up to 2400 px); larger
            // uploads are first drawn at 2400 px to keep memory low.
            var pre = Math.min(1, 2400 / Math.max(ow, oh));
            var sw = Math.max(1, Math.round(ow * pre)), sh = Math.max(1, Math.round(oh * pre));
            var canvas = document.createElement("canvas");
            canvas.width = sw; canvas.height = sh;
            var ctx = canvas.getContext("2d", { willReadFrequently: true });
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(bmp, 0, 0, sw, sh);
            if (bmp.close) bmp.close();
            var d = ctx.getImageData(0, 0, sw, sh).data, full = new Float64Array(sw * sh);
            for (var i = 0, j = 0; i < full.length; i++, j += 4) full[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
            var scale = Math.min(1, L.size / Math.max(ow, oh));
            var w = Math.max(1, Math.round(ow * scale)), h = Math.max(1, Math.round(oh * scale));
            return evaluate(boxResize(full, sw, sh, w, h), w, h, ow, oh);
        }).catch(function () { return { issues: [] }; });
    }

    var PART = { dark: "too dark", bright: "too bright (washed out)", blurry: "blurry or out of focus", small: "very small, so details may not be visible" };
    var TIP = { dark: "turn on the flash or use a torch", bright: "avoid pointing at a light or strong sunlight", blurry: "hold the camera steady and tap to focus", small: "use the original photo, not a small or cropped copy" };

    function message(issues) {
        var p = ["dark", "bright", "blurry", "small"].filter(function (k) { return issues.indexOf(k) >= 0; }).map(function (k) { return PART[k]; });
        if (!p.length) return "";
        return "This photo is " + (p.length === 1 ? p[0] : p.slice(0, -1).join(", ") + " and " + p[p.length - 1]) + ".";
    }
    function tip(issues) {
        var t = ["dark", "bright", "blurry", "small"].filter(function (k) { return issues.indexOf(k) >= 0; }).map(function (k) { return TIP[k]; });
        if (!t.length) return "";
        var s = t.join(", ") + ", and move closer to the affected area.";
        return s.charAt(0).toUpperCase() + s.slice(1);
    }

    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

    /* Resolves "use" or "retry". Closing with Esc / outside keeps the photos ("use"). */
    function showWarning(bad, total) {
        return new Promise(function (resolve) {
            var single = total === 1, urls = [];
            var back = el("div", "pq-backdrop"); back.setAttribute("role", "dialog"); back.setAttribute("aria-modal", "true");
            var box = el("div", "pq-modal");
            var head = el("div", "pq-head");
            head.appendChild(el("span", "pq-icon", "\u26A0"));
            head.appendChild(el("span", "pq-title", single ? "Photo quality warning" : bad.length + " of " + total + " photos may not be clear"));
            box.appendChild(head);
            var list = el("div", "pq-list");
            bad.forEach(function (b) {
                var row = el("div", "pq-row"), im = el("img", "pq-thumb"), url = URL.createObjectURL(b.file);
                urls.push(url); im.src = url; im.alt = "";
                row.appendChild(im);
                var txt = el("div", "pq-text");
                if (!single) txt.appendChild(el("div", "pq-name", b.file.name));
                txt.appendChild(el("div", "pq-msg", message(b.result.issues)));
                row.appendChild(txt); list.appendChild(row);
            });
            box.appendChild(list);
            var all = [];
            bad.forEach(function (b) { b.result.issues.forEach(function (k) { if (all.indexOf(k) < 0) all.push(k); }); });
            box.appendChild(el("p", "pq-tip", tip(all)));
            box.appendChild(el("p", "pq-tip", single ? "You can still use this photo." : "You can still upload all the photos."));
            var foot = el("div", "pq-foot");
            var retry = el("button", "pq-btn pq-secondary", "Choose again"); retry.type = "button";
            var use = el("button", "pq-btn pq-primary", single ? "Use this photo" : "Upload all"); use.type = "button";
            foot.appendChild(retry); foot.appendChild(use); box.appendChild(foot);
            back.appendChild(box); document.body.appendChild(back);
            var prevOverflow = document.body.style.overflow; document.body.style.overflow = "hidden";
            var closed = false;
            function done(v) {
                if (closed) return;
                closed = true;
                resolve(v);
                document.removeEventListener("keydown", onKey);
                document.body.style.overflow = prevOverflow;
                if (back.parentNode) back.parentNode.removeChild(back);
                urls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) { } });
            }
            function onKey(e) { if (e.key === "Escape") done("use"); }
            document.addEventListener("keydown", onKey);
            back.addEventListener("click", function (e) { if (e.target === back) done("use"); });
            retry.addEventListener("click", function () { done("retry"); });
            use.addEventListener("click", function () { done("use"); });
            use.focus();
        });
    }

    /* files: File[] -> "use" | "retry". Never throws; problems in the check itself mean "use". */
    function review(files) {
        return Promise.all(files.map(function (f) { return analyzeFile(f).then(function (r) { return { file: f, result: r }; }); }))
            .then(function (all) {
                var bad = all.filter(function (x) { return x.result.issues && x.result.issues.length; });
                return bad.length ? showWarning(bad, files.length) : "use";
            })
            .catch(function () { return "use"; });
    }

    window.IhmPhotoQuality = { review: review, analyzeFile: analyzeFile, evaluate: evaluate, message: message, tip: tip, limits: L };
})();
