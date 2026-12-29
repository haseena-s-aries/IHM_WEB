(function () {
    "use strict";

    const page = document.getElementById("summaryPage");
    if (!page) return;

    const $ = (id) => document.getElementById(id);
    const urls = {
        data: page.dataset.dataUrl,
        generate: page.dataset.generateUrl,
        save: page.dataset.saveUrl,
        pdf: page.dataset.pdfUrl
    };
    const fields = ["keyFindings", "recommendations", "pendingActions"];
    const btnGenerate = $("sumGenerate");
    const btnSave = $("sumSave");
    const linkView = $("sumView");
    const linkDownload = $("sumDownload");
    const banner = $("sumBanner");
    const status = $("sumStatus");
    const empty = $("sumEmpty");

    let canEdit = false;
    let saved = null;       // last saved summary
    let generated = null;   // draft from "Generate", until saved
    let dirty = false;

    function section(field) { return page.querySelector('.sum-section[data-field="' + field + '"]'); }
    function textarea(field) { return section(field).querySelector(".sum-edit"); }

    function showBanner(text, kind) {
        banner.hidden = !text;
        banner.className = "sum-banner" + (kind ? " " + kind : "");
        banner.textContent = text || "";
    }

    function formatDate(value) {
        if (!value) return "";
        const d = new Date(value);
        return isNaN(d) ? "" : d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
    }

    // Plain text to safe HTML: "• " lines become a list, other lines paragraphs.
    function render(container, text) {
        container.textContent = "";
        const lines = String(text || "").replace(/\r/g, "").split("\n");
        let list = null;
        lines.forEach(function (raw) {
            const line = raw.trim();
            if (!line) { list = null; return; }
            if (/^(•|-)\s*/.test(line)) {
                if (!list) { list = document.createElement("ul"); container.appendChild(list); }
                const li = document.createElement("li");
                li.textContent = line.replace(/^(•|-)\s*/, "");
                list.appendChild(li);
            } else {
                list = null;
                const p = document.createElement("p");
                p.textContent = line;
                container.appendChild(p);
            }
        });
    }

    function fill(values, editing) {
        fields.forEach(function (f) {
            const sec = section(f);
            const value = values ? values[f] : null;
            const show = f === "pendingActions" ? canEdit : true;
            sec.hidden = !values || !show;
            if (!values) return;
            render(sec.querySelector(".sum-read"), value);
            textarea(f).value = value || "";
        });
        page.classList.toggle("editing", !!editing && canEdit);
        empty.hidden = !!values;
    }

    function setPdfLinks(enabled) {
        linkView.hidden = linkDownload.hidden = !enabled;
        linkView.href = urls.pdf + (urls.pdf.indexOf("?") < 0 ? "?" : "&") + "t=" + Date.now();
        linkDownload.href = urls.pdf + (urls.pdf.indexOf("?") < 0 ? "?" : "&") + "download=true";
    }

    function setStatus(summary) {
        status.textContent = "";
        if (!summary) { status.hidden = true; return; }
        if (summary.isAiAssisted || summary.IsAiAssisted) {
            const tag = document.createElement("span");
            tag.className = "sum-ai-tag";
            tag.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> AI-assisted';
            status.appendChild(tag);
        }
        const by = summary.updatedBy || summary.UpdatedBy;
        status.appendChild(document.createTextNode(
            "Last saved " + formatDate(summary.updatedAt || summary.UpdatedAt) + (by ? " by " + by : "") + "."));
        status.hidden = false;
    }

    function imoLabel(v) {
        const n = String(v || "").trim().replace(/^IMO[\s:.\-]*/i, "");
        return n ? "IMO " + n : "";
    }

    function norm(s) {
        // backend may send PascalCase or camelCase
        if (!s) return null;
        return {
            keyFindings: s.keyFindings ?? s.KeyFindings ?? "",
            recommendations: s.recommendations ?? s.Recommendations ?? "",
            pendingActions: s.pendingActions ?? s.PendingActions ?? "",
            isAiAssisted: s.isAiAssisted ?? s.IsAiAssisted ?? false,
            updatedAt: s.updatedAt ?? s.UpdatedAt,
            updatedBy: s.updatedBy ?? s.UpdatedBy,
            source: s.source ?? s.Source,
            model: s.model ?? s.Model,
            note: s.note ?? s.Note
        };
    }

    async function readError(res, fallback) {
        try {
            const text = (await res.text()).trim();
            if (!text) return fallback;
            if (text.charAt(0) === "{") {
                const j = JSON.parse(text);
                return j.message || j.title || fallback;
            }
            return text.length > 300 ? fallback : text;
        } catch (e) { return fallback; }
    }

    async function load() {
        try {
            const res = await fetch(urls.data, { headers: { "X-Requested-With": "XMLHttpRequest", "Accept": "application/json" } });
            if (!res.ok) {
                $("sumJob").textContent = "";
                showBanner(await readError(res, "The summary could not be loaded right now."), "error");
                return;
            }
            const data = await res.json();
            const job = data.job || {};
            canEdit = !!data.canEdit;
            const bits = [job.vesselName, imoLabel(job.imoNumber), job.jobNumber ? "Job " + job.jobNumber : "", formatDate(job.surveyDate)].filter(Boolean);
            $("sumJob").textContent = bits.join("  ·  ");
            document.title = "IHM Survey Summary" + (job.vesselName ? " – " + job.vesselName : "");

            saved = norm(data.summary);
            btnGenerate.hidden = !canEdit;
            btnSave.hidden = !canEdit;
            if (saved) {
                fill(saved, canEdit);
                setStatus(saved);
                setPdfLinks(true);
            } else {
                fill(null);
                empty.textContent = canEdit
                    ? "No summary yet. Click “Generate summary” to prepare a draft from the survey data, check it, then Save."
                    : "The survey team has not published a summary for this report yet.";
                setPdfLinks(false);
            }
        } catch (e) {
            showBanner("The summary could not be loaded right now.", "error");
        }
    }

    async function generate() {
        if (dirty && !confirm("Replace your unsaved changes with a new draft?")) return;
        if (saved && !dirty && !confirm("Generate a new draft? The saved summary stays until you click Save.")) return;
        const label = btnGenerate.querySelector("span");
        const icon = btnGenerate.querySelector("i");
        btnGenerate.disabled = true;
        btnGenerate.classList.add("busy");
        icon.className = "fa-solid fa-spinner";
        label.textContent = "Preparing… (up to 1–2 min)";
        showBanner("Reading the survey data and preparing a draft. This can take a minute.", "info");
        try {
            const res = await fetch(urls.generate, { method: "POST", headers: { "X-Requested-With": "XMLHttpRequest", "Accept": "application/json" } });
            if (!res.ok) {
                showBanner(await readError(res, "The summary could not be generated right now. Please try again."), "error");
                return;
            }
            generated = norm(await res.json());
            fill(generated, true);
            dirty = true;
            btnSave.disabled = false;
            const ai = generated.source === "ai";
            showBanner((ai ? "Draft prepared with AI from the survey data. " : "") +
                (generated.note ? generated.note + " " : "") +
                "Check and edit the text, then click Save. Nothing is saved yet.", ai && !generated.note ? "info" : "");
        } catch (e) {
            showBanner("The summary could not be generated right now. Please try again.", "error");
        } finally {
            btnGenerate.disabled = false;
            btnGenerate.classList.remove("busy");
            icon.className = "fa-solid fa-wand-magic-sparkles";
            label.textContent = "Generate summary";
        }
    }

    async function save() {
        const body = {
            keyFindings: textarea("keyFindings").value,
            recommendations: textarea("recommendations").value,
            pendingActions: textarea("pendingActions").value,
            generated: generated ? {
                keyFindings: generated.keyFindings,
                recommendations: generated.recommendations,
                pendingActions: generated.pendingActions,
                source: generated.source || "facts",
                model: generated.model || null,
                note: generated.note || null
            } : null
        };
        if (!body.keyFindings.trim() && !body.recommendations.trim()) {
            showBanner("Write the key findings or recommendations first.", "error");
            return;
        }
        btnSave.disabled = true;
        try {
            const res = await fetch(urls.save, {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", "Accept": "application/json" },
                body: JSON.stringify(body)
            });
            if (!res.ok) {
                btnSave.disabled = false;
                showBanner(await readError(res, "The summary could not be saved right now."), "error");
                return;
            }
            generated = null;
            dirty = false;
            await load();
            showBanner("Summary saved. Everyone with access to this report can now view it and download the PDF.", "ok");
        } catch (e) {
            btnSave.disabled = false;
            showBanner("The summary could not be saved right now.", "error");
        }
    }

    fields.forEach(function (f) {
        textarea(f).addEventListener("input", function () {
            dirty = true;
            btnSave.disabled = false;
            render(section(f).querySelector(".sum-read"), textarea(f).value);
        });
    });
    btnGenerate.addEventListener("click", generate);
    btnSave.addEventListener("click", save);
    window.addEventListener("beforeunload", function (e) {
        if (dirty) { e.preventDefault(); e.returnValue = ""; }
    });

    load();
})();
