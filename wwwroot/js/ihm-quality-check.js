// Report quality check: read-only list of problems shown above
// "Save & generate PDF". It never changes data and never blocks the report:
// when problems remain, it asks "Generate anyway?" and OK continues.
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

    function render(data) {
        last = data;
        summaryEl.replaceChildren();
        if (!data.problems && !data.warnings)
            summaryEl.appendChild(chip("All good", "✓", "ok"));
        if (data.problems) summaryEl.appendChild(chip("Problems", data.problems, "problem"));
        if (data.warnings) summaryEl.appendChild(chip("Warnings", data.warnings, "warning"));
        if (data.infos) summaryEl.appendChild(chip("Info", data.infos, "info"));
        summaryEl.appendChild(chip("Checkpoints checked", data.checkpoints || 0));

        listEl.replaceChildren();
        const groups = group(data.issues || []);
        groups.slice(0, SHOW).forEach(g => listEl.appendChild(groupNode(g)));
        if (groups.length > SHOW) {
            const more = el("button", "qc-more", `Show ${groups.length - SHOW} more checkpoints`);
            more.type = "button";
            more.addEventListener("click", () => {
                more.remove();
                groups.slice(SHOW).forEach(g => listEl.appendChild(groupNode(g)));
            });
            listEl.appendChild(more);
        }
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

    // Before generating: ask only when problems remain. The question is asked
    // right inside the click (no waiting), so the PDF tab is not blocked;
    // OK or an unavailable check continues exactly as before.
    document.getElementById("generatePdfButton")?.addEventListener("click", event => {
        if (!last || !last.problems) return;
        const ok = window.confirm(
            `The report check found ${last.problems} problem(s)` +
            (last.warnings ? ` and ${last.warnings} warning(s)` : "") +
            ".\n\nGenerate the report anyway?");
        if (!ok) {
            event.preventDefault();
            event.stopImmediatePropagation();
            box.scrollIntoView({ behavior: "smooth", block: "start" });
        }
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
