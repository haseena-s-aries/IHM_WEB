// Report quality check: read-only list of problems and warnings shown above
// "Save & generate PDF". It never changes data and never blocks the report.
// The Problems / Warnings / Info badges filter the list. Before generating,
// a window lists the problems and warnings; "Generate anyway" continues.
(function () {
    const box = document.getElementById("qualityCheck");
    if (!box) return;

    const summaryEl = document.getElementById("qualityCheckSummary");
    const listEl = document.getElementById("qualityCheckList");
    const runBtn = document.getElementById("qualityCheckRun");
    const jobId = box.dataset.jobId;
    const SHOW = 10;
    const icons = { problem: "fa-circle-xmark", warning: "fa-triangle-exclamation", info: "fa-circle-info" };
    const rank = { problem: 0, warning: 1, info: 2 };
    let last = null;
    let panelFilter = "all";

    function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function chip(label, value, cls) {
        const c = el("span", "qc-chip" + (cls ? " " + cls : ""));
        c.append(label + " ");
        c.appendChild(el("b", "", String(value)));
        return c;
    }

    // One row per checkpoint, with all its messages; the worst level decides the colour.
    function group(issues) {
        const groups = [];
        const byKey = new Map();
        issues.forEach(issue => {
            const key = issue.checkpointId ? "cp" + issue.checkpointId : "x" + groups.length;
            let g = byKey.get(key);
            if (!g) {
                g = { level: issue.level, checkpointId: issue.checkpointId, areaId: issue.areaId, label: issue.label, items: [] };
                byKey.set(key, g);
                groups.push(g);
            }
            if (rank[issue.level] < rank[g.level]) g.level = issue.level;
            g.items.push(issue);
        });
        return groups.sort((a, b) => rank[a.level] - rank[b.level]);
    }

    function groupNode(g) {
        const li = el("li", "qc-item " + g.level);
        li.appendChild(el("i", "fa-solid " + (icons[g.level] || icons.info)));
        const body = el("div");
        if (g.label) body.appendChild(el("div", "qc-label", g.label));
        if (g.items.length === 1 && !g.label) {
            body.append(g.items[0].message);
        } else {
            const ul = el("ul", "qc-msgs");
            g.items.forEach(i => ul.appendChild(el("li", i.level, i.message)));
            body.appendChild(ul);
        }
        li.appendChild(body);
        if (g.checkpointId && g.areaId) {
            const a = el("a", "qc-open", "Open");
            a.href = `/SurveyJobs/CheckpointDetail?jobId=${encodeURIComponent(jobId)}&areaId=${g.areaId}&checkpointId=${g.checkpointId}`;
            a.target = "_blank";
            a.rel = "noopener";
            a.title = "Open this checkpoint in a new tab";
            li.appendChild(a);
        } else {
            li.appendChild(el("span"));
        }
        return li;
    }

    // Badges that filter the list: All / Problems / Warnings / Info.
    // Clicking the selected badge again shows everything.
    function renderFiltered(summary, list, data, filter, onFilter, limit) {
        const total = (data.problems || 0) + (data.warnings || 0) + (data.infos || 0);
        summary.replaceChildren();

        if (!data.problems && !data.warnings)
            summary.appendChild(chip("All good", "✓", "ok"));

        function filterChip(key, label, value, cls) {
            const b = el("button", "qc-chip qc-filter" + (cls ? " " + cls : "") + (filter === key ? " active" : ""));
            b.type = "button";
            b.setAttribute("aria-pressed", filter === key ? "true" : "false");
            b.title = key === "all" ? "Show everything" : `Show only ${label.toLowerCase()}`;
            b.append(label + " ");
            b.appendChild(el("b", "", String(value)));
            b.addEventListener("click", () => onFilter(filter === key && key !== "all" ? "all" : key));
            summary.appendChild(b);
        }

        if (total > 0 && (data.problems || data.warnings)) filterChip("all", "All", total, "");
        if (data.problems) filterChip("problem", "Problems", data.problems, "problem");
        if (data.warnings) filterChip("warning", "Warnings", data.warnings, "warning");
        if (data.infos) filterChip("info", "Info", data.infos, "info");
        summary.appendChild(chip("Checkpoints checked", data.checkpoints || 0));

        const issues = (data.issues || []).filter(i => filter === "all" || i.level === filter);
        const groups = group(issues);
        list.replaceChildren();
        const first = limit ? groups.slice(0, limit) : groups;
        first.forEach(g => list.appendChild(groupNode(g)));
        if (limit && groups.length > limit) {
            const more = el("button", "qc-more", `Show ${groups.length - limit} more checkpoints`);
            more.type = "button";
            more.addEventListener("click", () => {
                more.remove();
                groups.slice(limit).forEach(g => list.appendChild(groupNode(g)));
            });
            list.appendChild(more);
        }
    }

    function render(data) {
        last = data;
        const has = { all: true, problem: !!data.problems, warning: !!data.warnings, info: !!data.infos };
        if (!has[panelFilter]) panelFilter = "all";
        renderFiltered(summaryEl, listEl, data, panelFilter, f => { panelFilter = f; render(data); }, SHOW);
    }

    async function run() {
        runBtn.disabled = true;
        summaryEl.replaceChildren(el("span", "qc-muted", "Checking..."));
        try {
            const response = await fetch(box.dataset.url, { headers: { "X-Requested-With": "XMLHttpRequest" } });
            if (!response.ok) throw new Error();
            render(await response.json());
        } catch {
            last = null;
            listEl.replaceChildren();
            summaryEl.replaceChildren(el("span", "qc-muted", "The report check is not available right now. You can still generate the report."));
        } finally {
            runBtn.disabled = false;
        }
    }

    runBtn.addEventListener("click", run);

    // Before generating: when problems or warnings remain, show them in a
    // window on the page. "Generate anyway" continues exactly as before; with
    // nothing to show, or if the check is unavailable, nothing is shown.
    const generateBtn = document.getElementById("generatePdfButton");
    let bypass = false;
    let modal = null;

    function closeModal() {
        if (!modal) return;
        modal.remove();
        modal = null;
        document.body.classList.remove("qc-modal-open");
        document.removeEventListener("keydown", onKey);
    }

    function onKey(event) {
        if (event.key === "Escape") closeModal();
    }

    function openModal(data) {
        closeModal();
        modal = el("div", "qc-modal-backdrop");
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        modal.setAttribute("aria-labelledby", "qcModalTitle");

        const dialog = el("div", "qc-modal");
        const head = el("div", "qc-modal-head");
        const title = el("h2", "", "Check before generating the report");
        title.id = "qcModalTitle";
        const x = el("button", "qc-modal-x");
        x.type = "button";
        x.setAttribute("aria-label", "Close");
        x.appendChild(el("i", "fa-solid fa-xmark"));
        x.addEventListener("click", closeModal);
        head.append(title, x);

        const intro = el("p", "qc-modal-intro", data.problems
            ? "These checkpoints have problems that will show in the report. Open a checkpoint to fix it (it opens in a new tab), or generate the report anyway."
            : "No problems found, but please check these warnings. Open a checkpoint to fix it (it opens in a new tab), or generate the report anyway.");

        const chips = el("div", "qc-summary");
        const list = el("ul", "qc-list qc-modal-list");
        let filter = "all";
        const draw = () => renderFiltered(chips, list, data, filter, f => { filter = f; draw(); list.scrollTop = 0; }, 0);
        draw();

        const foot = el("div", "qc-modal-foot");
        const close = el("button", "button secondary", "Close and fix");
        close.type = "button";
        close.addEventListener("click", closeModal);
        const go = el("button", "button primary");
        go.type = "button";
        go.append(el("i", "fa-regular fa-file-pdf"), " Generate anyway");
        go.addEventListener("click", () => {
            closeModal();
            bypass = true;
            try { generateBtn.click(); } finally { bypass = false; }
        });
        foot.append(close, go);

        dialog.append(head, intro, chips, list, foot);
        modal.appendChild(dialog);
        modal.addEventListener("click", event => { if (event.target === modal) closeModal(); });
        document.body.appendChild(modal);
        document.body.classList.add("qc-modal-open");
        document.addEventListener("keydown", onKey);
        go.focus();
    }

    generateBtn?.addEventListener("click", event => {
        if (bypass || !last || (!last.problems && !last.warnings)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        openModal(last);
    }, true);

    // Coming back to this tab (e.g. after fixing a checkpoint opened with
    // "Open"): check again so the list shows the latest saved data.
    let hiddenAt = 0;
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) { hiddenAt = Date.now(); return; }
        if (hiddenAt && Date.now() - hiddenAt > 3000) run();
    });

    run();
})();
