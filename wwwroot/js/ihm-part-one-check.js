// Part I listing check: read-only review shown above tables I-1 / I-2 / I-3.
// It never changes the report. Before "Save & generate PDF" it asks for
// confirmation only when problems were found.
(function () {
    const box = document.getElementById("partOneCheck");
    if (!box) return;

    const summaryEl = document.getElementById("partOneCheckSummary");
    const listEl = document.getElementById("partOneCheckIssues");
    const runBtn = document.getElementById("partOneCheckRun");
    const SHOW = 8;
    let last = null;

    const icons = { problem: "fa-circle-xmark", warning: "fa-triangle-exclamation", info: "fa-circle-info" };

    function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function chip(label, value, cls) {
        const c = el("span", "p1-chip" + (cls ? " " + cls : ""));
        c.append(label + " ");
        c.appendChild(el("b", "", String(value)));
        return c;
    }

    function issueNode(issue) {
        const li = el("li", "p1-issue " + issue.level);
        const icon = el("i", "fa-solid " + (icons[issue.level] || icons.info));
        const body = el("div");
        if (issue.table && issue.table !== "-") body.appendChild(el("span", "p1-tag", issue.table));
        const who = [issue.sampleNo, issue.item].filter(Boolean).join(" · ");
        if (who) { body.appendChild(el("span", "p1-item", who)); body.append(" - "); }
        body.append(issue.message);
        li.append(icon, body);
        return li;
    }

    function render(data) {
        last = data;
        const s = data.summary || {};
        summaryEl.replaceChildren();
        if (data.problems === 0 && data.warnings === 0)
            summaryEl.appendChild(chip("All good", "✓", "ok"));
        if (data.problems) summaryEl.appendChild(chip("Problems", data.problems, "problem"));
        if (data.warnings) summaryEl.appendChild(chip("Warnings", data.warnings, "warning"));
        summaryEl.appendChild(chip("In table I-2", (s.listedInI2 || 0) + (s.manualI2Rows || 0)));
        summaryEl.appendChild(chip("Not contained", s.notContained || 0));
        summaryEl.appendChild(chip("Below threshold (not listed)", s.belowThreshold || 0));
        if (s.resultMissing) summaryEl.appendChild(chip("No result", s.resultMissing, "warning"));

        listEl.replaceChildren();
        const issues = data.issues || [];
        issues.slice(0, SHOW).forEach(i => listEl.appendChild(issueNode(i)));
        if (issues.length > SHOW) {
            const more = el("button", "p1-more", `Show ${issues.length - SHOW} more`);
            more.type = "button";
            more.addEventListener("click", () => {
                more.remove();
                issues.slice(SHOW).forEach(i => listEl.appendChild(issueNode(i)));
            });
            listEl.appendChild(more);
        }
    }

    async function run() {
        runBtn.disabled = true;
        summaryEl.replaceChildren(el("span", "p1-muted", "Checking..."));
        try {
            const response = await fetch(box.dataset.url, { headers: { "X-Requested-With": "XMLHttpRequest" } });
            if (!response.ok) throw new Error();
            render(await response.json());
        } catch {
            last = null;
            listEl.replaceChildren();
            summaryEl.replaceChildren(el("span", "p1-muted", "The Part I check is not available right now. You can still generate the report."));
        } finally {
            runBtn.disabled = false;
        }
    }

    runBtn.addEventListener("click", run);

    // Capture phase: runs before the existing generate handler and only
    // stops it if the user cancels.
    document.getElementById("generatePdfButton")?.addEventListener("click", event => {
        if (!last || !last.problems) return;
        const ok = window.confirm(
            `Part I check found ${last.problems} problem(s) in the hazardous materials tables.\n\n` +
            "Generate the report anyway?");
        if (!ok) {
            event.preventDefault();
            event.stopImmediatePropagation();
            box.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }, true);

    run();
})();
