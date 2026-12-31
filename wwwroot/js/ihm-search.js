(function () {
    "use strict";
    const page = document.getElementById("searchPage");
    if (!page) return;
    const queryUrl = page.dataset.queryUrl;
    const isClient = page.dataset.isClient === "true";
    const form = document.getElementById("searchForm");
    const input = document.getElementById("searchInput");
    const go = document.getElementById("searchGo");
    const mic = document.getElementById("searchMic");
    const filtersBox = document.getElementById("searchFilters");
    const targetSel = document.getElementById("searchTarget");
    const chipsBox = document.getElementById("searchChips");
    const byBox = document.getElementById("searchBy");
    const notice = document.getElementById("searchNotice");
    const status = document.getElementById("searchStatus");
    const results = document.getElementById("searchResults");

    let lastQuestion = "";
    let lastFilters = null;
    let busy = false;

    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const statusText = (s) => String(s || "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^Qc /, "QC ");

    function setStatus(text, error) {
        status.hidden = !text;
        status.textContent = text || "";
        status.classList.toggle("error", !!error);
    }

    async function run(body) {
        if (busy) return;
        busy = true;
        go.disabled = true;
        go.classList.add("busy");
        go.querySelector("i").className = "fa-solid fa-spinner";
        setStatus(body.filters ? "Searching…" : "Reading your question and searching…");
        notice.hidden = true;
        try {
            const res = await fetch(queryUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            const text = await res.text();
            if (!res.ok) throw new Error(text && text.length < 300 ? text : "The search is not available right now. Please try again.");
            render(JSON.parse(text));
            setStatus("");
        } catch (e) {
            results.innerHTML = "";
            setStatus(e.message || "The search is not available right now. Please try again.", true);
        } finally {
            busy = false;
            go.disabled = false;
            go.classList.remove("busy");
            go.querySelector("i").className = "fa-solid fa-magnifying-glass";
        }
    }

    function search(question) {
        lastQuestion = question.trim();
        if (!lastQuestion) { input.focus(); return; }
        const url = new URL(window.location.href);
        url.searchParams.set("q", lastQuestion);
        history.replaceState(null, "", url);
        run({ question: lastQuestion });
    }

    function rerun() {
        if (lastFilters) run({ question: lastQuestion, filters: lastFilters });
    }

    // ---------------------------------------------------------------- filters
    const PENDING = {
        notMarked: "Not marked on layout", noLayout: "Layout not uploaded", noPhoto: "Missing photo",
        noQuantity: "Missing quantity", sampleNumber: "Sample/visual number", notDecided: "S/V not decided",
        noResult: "Result missing", remarks: "Remarks missing or vague",
    };
    function chipList(f) {
        const list = [];
        (f.keywords || []).forEach((k, i) => list.push({ text: `“${k}”`, remove: () => f.keywords.splice(i, 1) }));
        const add = (value, text, field) => { if (value !== null && value !== undefined && value !== "") list.push({ text, remove: () => { f[field] = null; } }); };
        add(f.material, `Material: ${f.material}`, "material");
        add(f.result, { found: "Result: found", notFound: "Result: not found", below: "Result: below threshold", empty: "Result: empty" }[f.result], "result");
        add(f.priority, `Priority: ${f.priority}`, "priority");
        if (f.followUp === true) list.push({ text: "Open (follow-up needed)", remove: () => { f.followUp = null; } });
        if (f.followUp === false) list.push({ text: "No follow-up", remove: () => { f.followUp = null; } });
        add(f.vessel, `Vessel: ${f.vessel}`, "vessel");
        add(f.jobNumber, `Job: ${f.jobNumber}`, "jobNumber");
        add(f.area, `Area: ${f.area}`, "area");
        add(f.sampleType, f.sampleType === "S" ? "Samples" : "Visual", "sampleType");
        add(f.pendingType, PENDING[f.pendingType] || f.pendingType, "pendingType");
        add(f.emptyField, f.emptyField === "remarks" ? "Remarks empty" : "Location remarks empty", "emptyField");
        if (f.from || f.to) list.push({ text: `Date: ${f.from || "…"} to ${f.to || "…"}`, remove: () => { f.from = null; f.to = null; } });
        return list;
    }

    function renderFilters(data) {
        const f = data.filters || {};
        lastFilters = JSON.parse(JSON.stringify(f));
        filtersBox.hidden = false;
        if ([...targetSel.options].some((o) => o.value === f.target)) targetSel.value = f.target;
        chipsBox.innerHTML = "";
        chipList(lastFilters).forEach((c) => {
            const chip = document.createElement("span");
            chip.className = "srch-chip";
            chip.innerHTML = `<span>${esc(c.text)}</span><button type="button" aria-label="Remove ${esc(c.text)}"><i class="fa-solid fa-xmark"></i></button>`;
            chip.querySelector("button").addEventListener("click", () => { c.remove(); rerun(); });
            chipsBox.appendChild(chip);
        });
        byBox.innerHTML = data.interpretedBy === "ai"
            ? `<span class="ai"><i class="fa-solid fa-wand-magic-sparkles"></i> Filters by AI</span> Remove a filter to widen the search.`
            : data.interpretedBy === "rules" ? "Simple word search" : "";
    }

    targetSel.addEventListener("change", () => {
        if (!lastFilters) return;
        lastFilters.target = targetSel.value;
        if (targetSel.value !== "pending") lastFilters.pendingType = null;
        rerun();
    });

    // ---------------------------------------------------------------- results
    function itemLink(job, item) {
        if (isClient) return `/IhmReportSummary/Index?jobId=${job.jobId}`;
        if (item.checkpointId && item.areaId)
            return `/SurveyJobs/CheckpointDetail?jobId=${job.jobId}&areaId=${item.areaId}&checkpointId=${item.checkpointId}`;
        if (item.areaId) return `/SurveyJobs/AreaCheckpoints?jobId=${job.jobId}&areaId=${item.areaId}`;
        return `/IhmReportInfo/Index?jobId=${job.jobId}`;
    }

    function reportLink(job) {
        return isClient ? `/IhmReportSummary/Index?jobId=${job.jobId}` : `/IhmReportInfo/Index?jobId=${job.jobId}`;
    }

    function itemHtml(job, item) {
        const tags = [];
        if (item.material) tags.push(`<span class="srch-tag">${esc(item.material)}</span>`);
        if (item.result) tags.push(`<span class="srch-tag">Result: ${esc(item.result)}</span>`);
        if (item.priority) tags.push(`<span class="srch-tag ${esc(item.priority)}">${esc(item.priority)} priority</span>`);
        if (item.followUp === true) tags.push(`<span class="srch-tag open">Follow-up needed</span>`);
        const labelClass = item.level ? ` ${esc(item.level)}` : "";
        const title = item.title ? `<span class="srch-title">${esc(item.title)}</span>` : "";
        const place = item.place ? `<span class="srch-place"><i class="fa-solid fa-location-dot"></i> ${esc(item.place)}</span>` : "";
        const text = item.text ? `<div class="srch-text">${item.kind === "recommendation" ? "<b>Recommendation:</b> " : ""}${esc(item.text)}</div>` : "";
        const open = isClient ? "View summary" : "Open";
        return `<li class="srch-item">
            <span class="srch-label${labelClass}">${esc(item.label)}</span>
            <div class="srch-body"><div>${title}${place}</div>${text}${tags.length ? `<div class="srch-tags">${tags.join("")}</div>` : ""}</div>
            <a class="srch-open" href="${itemLink(job, item)}" target="_blank" rel="noopener">${open} <i class="fa-solid fa-arrow-up-right-from-square"></i></a>
        </li>`;
    }

    function render(data) {
        renderFilters(data);
        if (data.notice) { notice.hidden = false; notice.textContent = data.notice; }
        const target = (data.filters || {}).target;
        const noun = { recommendations: ["recommendation", "recommendations"], pending: ["pending action", "pending actions"], reports: ["report", "reports"] }[target]
            || ["checkpoint", "checkpoints"];
        if (!data.results || data.results.length === 0) {
            results.innerHTML = `<div class="srch-empty"><i class="fa-regular fa-folder-open"></i> No matching ${noun[1]} found. Try removing a filter or asking in a different way.</div>`;
            return;
        }
        const parts = [plural(data.vessels, "vessel", "vessels")];
        if (target !== "reports") parts.push(plural(data.jobs, "report", "reports"));
        parts.push(plural(data.matches, noun[0], noun[1]));
        let html = `<div class="srch-summary">${parts.join(" · ")}${data.truncated ? " (first results shown)" : ""}</div>`;
        data.results.forEach((v) => {
            html += `<section class="srch-vessel"><div class="srch-vessel-head"><i class="fa-solid fa-ship"></i>${esc(v.name)}${v.imo ? `<span class="srch-imo">IMO : ${esc(String(v.imo).replace(/^IMO\s*/i, ""))}</span>` : ""}</div>`;
            v.jobs.forEach((j) => {
                html += `<div class="srch-job"><div class="srch-job-head"><span>Job : <b>${esc(j.jobNumber)}</b></span>`
                    + (j.surveyDate ? `<span><i class="fa-regular fa-calendar"></i> ${esc(j.surveyDate)}</span>` : "")
                    + (j.status ? `<span>${esc(statusText(j.status))}</span>` : "")
                    + (target !== "reports" ? `<span>${plural(j.matchCount, noun[0], noun[1])}</span>` : "")
                    + `<a href="${reportLink(j)}" target="_blank" rel="noopener">${isClient ? "View summary" : "Open report"} <i class="fa-solid fa-arrow-up-right-from-square"></i></a></div>`;
                if (j.items && j.items.length) {
                    html += `<ul class="srch-items">${j.items.map((i) => itemHtml(j, i)).join("")}</ul>`;
                    if (j.matchCount > j.items.length) html += `<div class="srch-more">${j.matchCount - j.items.length} more not shown. Narrow the search to see them.</div>`;
                }
                html += `</div>`;
            });
            html += `</section>`;
        });
        results.innerHTML = html;
    }

    // ---------------------------------------------------------------- input
    form.addEventListener("submit", (e) => { e.preventDefault(); search(input.value); });
    document.querySelectorAll("#searchExamples button").forEach((b) =>
        b.addEventListener("click", () => { input.value = b.textContent.trim(); search(input.value); }));

    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (Recognition) {
        mic.hidden = false;
        let rec = null;
        mic.addEventListener("click", () => {
            if (rec) { rec.stop(); return; }
            rec = new Recognition();
            rec.lang = localStorage.getItem("ihmVoiceLang") || "en-IN";
            rec.interimResults = true;
            rec.onresult = (ev) => { input.value = Array.from(ev.results).map((r) => r[0].transcript).join(" "); };
            rec.onend = () => { mic.classList.remove("listening"); rec = null; if (input.value.trim()) search(input.value); };
            rec.onerror = () => { mic.classList.remove("listening"); };
            mic.classList.add("listening");
            rec.start();
        });
    }

    if (page.dataset.initial) { input.value = page.dataset.initial; search(input.value); }
})();
