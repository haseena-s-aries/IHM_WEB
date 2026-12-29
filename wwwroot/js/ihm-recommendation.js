// Checkpoint recommendation: AI draft -> surveyor reviews/edits -> Approve saves.
(function () {
    "use strict";

    const card = document.getElementById("recCard");
    if (!card) return;

    const $ = (id) => document.getElementById(id);
    const urls = { get: card.dataset.getUrl, suggest: card.dataset.suggestUrl, save: card.dataset.saveUrl, del: card.dataset.deleteUrl };
    const suggestBtn = $("recSuggestBtn"), writeBtn = $("recWriteBtn");
    const msg = $("recMsg"), view = $("recView"), form = $("recForm"), draftTag = $("recDraftTag");
    const actionBox = $("recAction"), stepsList = $("recSteps"), priorityBox = $("recPriority"), followBox = $("recFollow");
    const approveBtn = $("recApprove"), cancelBtn = $("recCancel");
    const ajax = { "X-Requested-With": "XMLHttpRequest", "Accept": "application/json" };

    let saved = null;    // approved recommendation
    let aiDraft = null;  // { draft, model } while an AI draft is being reviewed

    const pick = (o, a, b) => (o == null ? undefined : (o[a] !== undefined ? o[a] : o[b]));

    function showMsg(text, kind) {
        msg.hidden = !text;
        msg.className = "rec-msg" + (kind ? " " + kind : "");
        msg.textContent = text || "";
    }

    async function errorText(res, fallback) {
        try {
            const t = (await res.text()).trim();
            if (!t || t.length > 300 || t.charAt(0) === "<") return fallback;
            if (t.charAt(0) === "{") { const j = JSON.parse(t); return j.message || j.title || fallback; }
            return t.replace(/^"|"$/g, "");
        } catch (e) { return fallback; }
    }

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    function normalize(r) {
        if (!r) return null;
        return {
            action: pick(r, "action", "Action") || "",
            steps: pick(r, "steps", "Steps") || [],
            priority: pick(r, "priority", "Priority") || "Medium",
            requiresFollowUp: !!pick(r, "requiresFollowUp", "RequiresFollowUp"),
            isAiAssisted: !!pick(r, "isAiAssisted", "IsAiAssisted"),
            approvedBy: pick(r, "approvedBy", "ApprovedBy"),
            approvedAt: pick(r, "approvedAt", "ApprovedAt"),
            remarksChanged: !!pick(r, "remarksChanged", "RemarksChanged")
        };
    }

    function renderView() {
        view.textContent = "";
        view.hidden = !saved || !form.hidden;
        // When a recommendation is saved, Edit / Remove are shown under it.
        writeBtn.hidden = !!saved;
        if (!saved) return;

        if (saved.remarksChanged) {
            view.appendChild(el("div", "rec-msg warn", "The remarks changed after this recommendation was approved. Please review it again."));
        }
        view.appendChild(el("div", "rec-action", saved.action));
        if (saved.steps.length) {
            const ol = el("ol");
            saved.steps.forEach((s) => ol.appendChild(el("li", null, s)));
            view.appendChild(ol);
        }
        const chips = el("div", "rec-chips");
        chips.appendChild(el("span", "rec-chip " + saved.priority.toLowerCase(), saved.priority + " priority"));
        chips.appendChild(el("span", "rec-chip" + (saved.requiresFollowUp ? " follow" : ""), saved.requiresFollowUp ? "Follow-up needed" : "No follow-up"));
        if (saved.isAiAssisted) chips.appendChild(el("span", "rec-chip ai", "AI-assisted"));
        view.appendChild(chips);

        const when = saved.approvedAt ? new Date(saved.approvedAt) : null;
        view.appendChild(el("div", "rec-meta",
            "Approved" + (saved.approvedBy ? " by " + saved.approvedBy : "") +
            (when && !isNaN(when) ? ", " + when.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "") + "."));

        const actions = el("div", "rec-view-actions");
        const edit = el("button", "rec-link", "Edit"); edit.type = "button";
        edit.addEventListener("click", () => openForm(saved, null));
        const remove = el("button", "rec-link", "Remove"); remove.type = "button";
        remove.style.color = "#b42318";
        remove.addEventListener("click", removeRecommendation);
        actions.append(edit, remove);
        view.appendChild(actions);
    }

    function addStep(value) {
        const li = el("li");
        const row = el("div", "rec-step-row");
        const input = el("input");
        input.type = "text";
        input.value = value || "";
        input.placeholder = "Step";
        input.setAttribute("aria-label", "Step");
        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") { e.preventDefault(); addStep("").querySelector("input").focus(); }
        });
        const del = el("button", "rec-step-del"); del.type = "button";
        del.title = "Remove step"; del.setAttribute("aria-label", "Remove step");
        del.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        del.addEventListener("click", () => li.remove());
        row.append(input, del);
        li.appendChild(row);
        stepsList.appendChild(li);
        return li;
    }

    function openForm(values, draft) {
        aiDraft = draft;
        draftTag.hidden = !draft;
        actionBox.value = (values && values.action) || "";
        stepsList.textContent = "";
        const steps = (values && values.steps) || [];
        (steps.length ? steps : [""]).forEach(addStep);
        priorityBox.value = (values && values.priority) || "Medium";
        followBox.value = values && values.requiresFollowUp ? "true" : "false";
        form.hidden = false;
        renderView();
        actionBox.focus();
    }

    function closeForm() {
        form.hidden = true;
        aiDraft = null;
        renderView();
    }

    function remarksValue(id) {
        const box = document.getElementById(id);
        return box ? box.value : null;
    }

    async function load() {
        try {
            const res = await fetch(urls.get, { headers: ajax });
            if (!res.ok) return;
            const data = await res.json();
            saved = normalize(pick(data, "recommendation", "Recommendation"));
            renderView();
        } catch (e) { /* the card still works for new recommendations */ }
    }

    async function suggest() {
        if (!form.hidden && !confirm("Replace what you are writing with a new AI draft?")) return;
        const label = suggestBtn.querySelector("span");
        suggestBtn.disabled = true;
        label.textContent = "Preparing\u2026 (up to 1 min)";
        showMsg("", "");
        try {
            const res = await fetch(urls.suggest, {
                method: "POST",
                headers: Object.assign({ "Content-Type": "application/json" }, ajax),
                body: JSON.stringify({ remarks: remarksValue("remarks"), locationRemarks: remarksValue("locationRemarks") })
            });
            if (!res.ok) {
                showMsg(await errorText(res, "AI suggestions are not available right now. You can still write the recommendation yourself."), "error");
                return;
            }
            const data = await res.json();
            const needed = pick(data, "needed", "Needed");
            const message = pick(data, "message", "Message");
            const draft = normalize(pick(data, "draft", "Draft"));
            if (!needed) { showMsg(message || "No recommendation is needed.", ""); return; }
            if (!draft) {
                showMsg(message || "A safe suggestion could not be prepared. Please write the recommendation yourself.", "warn");
                openForm(saved, null);
                return;
            }
            openForm(draft, { draft: { action: draft.action, steps: draft.steps, priority: draft.priority, requiresFollowUp: draft.requiresFollowUp }, model: pick(data, "model", "Model") });
            showMsg("Check the AI draft, change anything that is not right, then click Approve. Nothing is saved yet.", "");
        } catch (e) {
            showMsg("AI suggestions are not available right now. You can still write the recommendation yourself.", "error");
        } finally {
            suggestBtn.disabled = false;
            label.textContent = "Suggest recommendation";
        }
    }

    async function approve() {
        const action = actionBox.value.trim();
        if (!action) { showMsg("Write the required action first.", "error"); actionBox.focus(); return; }
        const steps = Array.from(stepsList.querySelectorAll("input")).map((i) => i.value.trim()).filter(Boolean);
        approveBtn.disabled = true;
        try {
            const res = await fetch(urls.save, {
                method: "POST",
                headers: Object.assign({ "Content-Type": "application/json" }, ajax),
                body: JSON.stringify({
                    action: action,
                    steps: steps,
                    priority: priorityBox.value,
                    requiresFollowUp: followBox.value === "true",
                    // A new AI draft is AI-assisted; editing a saved one keeps its label.
                    isAiAssisted: aiDraft ? true : (!!saved && saved.isAiAssisted),
                    model: aiDraft ? aiDraft.model : null,
                    aiDraft: aiDraft ? aiDraft.draft : null,
                    remarks: remarksValue("remarks")
                })
            });
            if (!res.ok) { showMsg(await errorText(res, "The recommendation could not be saved right now."), "error"); return; }
            saved = normalize(await res.json());
            closeForm();
            showMsg("Recommendation approved and saved.", "ok");
        } catch (e) {
            showMsg("The recommendation could not be saved right now.", "error");
        } finally {
            approveBtn.disabled = false;
        }
    }

    async function removeRecommendation() {
        if (!confirm("Remove the approved recommendation for this checkpoint?")) return;
        try {
            const res = await fetch(urls.del, { method: "POST", headers: ajax });
            if (!res.ok) { showMsg(await errorText(res, "The recommendation could not be removed right now."), "error"); return; }
            saved = null;
            closeForm();
            showMsg("Recommendation removed.", "");
        } catch (e) {
            showMsg("The recommendation could not be removed right now.", "error");
        }
    }

    suggestBtn.addEventListener("click", suggest);
    writeBtn.addEventListener("click", () => openForm(saved, null));
    $("recAddStep").addEventListener("click", () => addStep("").querySelector("input").focus());
    approveBtn.addEventListener("click", approve);
    cancelBtn.addEventListener("click", () => { closeForm(); showMsg("", ""); });

    load();
})();
