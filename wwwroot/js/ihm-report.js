(() => {

    "use strict";

    const config = window.ihmReportConfig ?? {};

    const form = document.getElementById("reportForm");

    const companyNameInput = document.getElementById("CompanyName");

    const companyIdInput = document.getElementById("CompanyId");

    const companyResults = document.getElementById("companySearchResults");

    let companySearchTimer;
    let autosaveTimer = null;
    let autosaveInProgress = false;
    let autosaveQueued = false;
    let reportHasUnsavedChanges = false;
    let reportSubmitInProgress = false;
    let companySavePending = false;

    // ---------------------------------------------------------------
    // Static Aries office directory (wwwroot/data/aries-offices.json).
    // Loaded once and cached in memory; merged with the live
    // companyOptionsUrl search results so known Aries offices always
    // show up as suggestions even if the API has no matching record.
    // ---------------------------------------------------------------
    //let ariesOfficesPromise = null;

    //function loadAriesOffices() {

    //    if (!ariesOfficesPromise) {

    //        ariesOfficesPromise = fetch("/data/aries-offices.json")

    //            .then(response => response.ok ? response.json() : [])

    //            .catch(() => []);

    //    }

    //    return ariesOfficesPromise;

    //}

    function filterAriesOffices(offices, term) {

        const needle = term.trim().toLowerCase();

        if (!needle) return [];

        return offices.filter(office => {

            const haystack = `${office.companyName} ${office.cityLocation} ${office.country}`.toLowerCase();

            return haystack.includes(needle);

        });

    }

    function mergeCompanyResults(ariesMatches, apiMatches) {

        const seen = new Set();

        const merged = [];

        [...ariesMatches, ...apiMatches].forEach(company => {

            const key = `${company.companyName || ""}|${company.displayName || ""}|${company.companyEmail || ""}`.trim().toLowerCase();

            if (!key || seen.has(key)) return;

            seen.add(key);

            merged.push(company);

        });

        return merged;

    }

    function setCompanyValue(id, value) {

        const input = document.getElementById(id);

        if (input) input.value = value ?? "";

    }

    function selectCompany(company) {

        setCompanyValue("CompanyId", company.id);

        setCompanyValue("CompanyName", company.companyName);
        setCompanyValue("CompanyDisplayName", company.displayName || company.companyName);
        setCompanyValue("CompanyAddress", company.companyAddress);

        setCompanyValue("CompanyTel", company.companyTel);

        setCompanyValue("CompanyFax", company.companyFax);

        setCompanyValue("CompanyWebsite", company.companyWebsite);

        setCompanyValue(
            "CompanyEmail",
            (company.companyEmail || "")
                .split(",")
                .map(email => email.trim())
                .filter(Boolean)
                .join("\n")
        );

        setCompanyValue("CompanyLogoPath", company.companyLogoPath);

        const logoLabel = document.getElementById("CompanyLogoPath-label");

        if (logoLabel) {

            logoLabel.textContent =

                company.companyLogoPath || "No image uploaded";

        }

        companyResults.hidden = true;

        ["CompanyId", "CompanyName", "CompanyDisplayName", "CompanyAddress", "CompanyTel", "CompanyFax", "CompanyWebsite", "CompanyEmail", "CompanyLogoPath"].forEach(id => {
            document.getElementById(id)?.dispatchEvent(new Event("change", { bubbles: true }));
        });

        companySavePending = true;
        reportHasUnsavedChanges = true;
        clearTimeout(autosaveTimer);

        autosaveReportNow()
            .then(() => {
                companySavePending = false;
            })
            .catch(error => {
                companySavePending = true;
                console.warn("IHM report company autosave failed", error);
                alert("Company details are not saved yet. Please wait and try again.");
            });

    }

    companyNameInput?.addEventListener("input", () => {

        if (companyIdInput) companyIdInput.value = "";

        clearTimeout(companySearchTimer);

        companySearchTimer = setTimeout(async () => {

            const term = companyNameInput.value.trim();

            if (!term) {

                companyResults.hidden = true;

                return;

            }

            const companies = await fetch(`${config.companyOptionsUrl}?search=${encodeURIComponent(term)}`)
                .then(response => response.ok ? response.json() : [])
                .catch(() => []);

            companyResults.innerHTML = "";

            companies.forEach(company => {

                const option = document.createElement("button");

                option.type = "button";

                option.className = "company-search-option";

                option.innerHTML = `
<strong>${company.displayName || company.companyName}</strong>
<small>${company.companyEmail || ""}</small>

            `;

                option.addEventListener("click", () => selectCompany(company));

                companyResults.appendChild(option);

            });

            companyResults.hidden = companies.length === 0;

        }, 300);

    });

    document.addEventListener("click", event => {

        if (!event.target.closest(".company-search-field")) {

            companyResults?.setAttribute("hidden", "");

        }

    });

    const token = form?.querySelector('input[name="__RequestVerificationToken"]')?.value ?? "";

    document.querySelectorAll(".section-heading").forEach(button => {

        button.addEventListener("click", () => {

            const body = button.nextElementSibling;

            const expanded = button.getAttribute("aria-expanded") === "true";

            button.setAttribute("aria-expanded", String(!expanded));

            body.classList.toggle("collapsed", expanded);

        });

    });

    const collections = {

        revisions: document.querySelector('[data-collection="revisions"][data-prefix]'),

        paint: document.querySelector('[data-collection="paint"][data-prefix]'),

        equipment: document.querySelector('[data-collection="equipment"][data-prefix]'),

        structure: document.querySelector('[data-collection="structure"][data-prefix]'),

        risk: document.querySelector('[data-collection="risk"][data-prefix]'),

        appendixPoints: document.querySelector('[data-collection="appendixPoints"][data-prefix]')

    };

    function reindexCollection(name) {

        const root = collections[name];

        if (!root) return;

        const prefix = root.dataset.prefix;

        [...root.children].forEach((row, index) => {

            row.querySelectorAll("[data-field]").forEach(input => {

                input.name = `${prefix}[${index}].${input.dataset.field}`;

                input.id = `${prefix}_${index}__${input.dataset.field}`;

                if (input.dataset.field === "SortOrder") input.value = String(index + 1);

            });

            const number = row.querySelector(".row-number");

            if (number) {

                const textNode = [...number.childNodes].find(node => node.nodeType === Node.TEXT_NODE);

                if (textNode) textNode.nodeValue = String(index + 1);

                else number.prepend(document.createTextNode(String(index + 1)));

            }

        });

    }

    function addRow(name) {

        const template = document.getElementById(`${name}-template`);

        const root = collections[name];

        if (!template || !root) return;

        root.append(template.content.cloneNode(true));

        const newRow = root.lastElementChild;

        if (name === "revisions" && newRow) {

            setRevisionDefaults(newRow);

        }

        reindexCollection(name);

        newRow?.querySelector(

            name === "revisions"

                ? '[data-field="Description"]'

                : "input, textarea"

        )?.focus();

    }

    document.addEventListener("click", event => {

        const add = event.target.closest(".add-row");

        if (add) {

            addRow(add.dataset.collection);

            return;

        }

        const remove = event.target.closest(".remove-row");

        if (remove) {

            const root = remove.closest("[data-collection][data-prefix]");

            if (!root) return;

            if (root.children.length === 1) {

                root.querySelectorAll("input:not([type=hidden]), textarea").forEach(input => input.value = "");

                return;

            }

            const name = root.dataset.collection;

            remove.closest("tr, .appendix-point")?.remove();

            reindexCollection(name);

        }

    });

    Object.keys(collections).forEach(reindexCollection);

    const revisionSourceMap = {

        Uid: "Uid",

        RevisionNo: "RevisionNo",

        RevisionDate: "DocumentDate",

        PreparedBy: "PreparedBy",

        CheckedBy: "CheckedBy",

        ApprovedBy: "ApprovedBy"

    };

    function getDocumentControlValue(fieldName) {

        return form?.elements.namedItem(fieldName)?.value ?? "";

    }

    function initialiseRevisionAutoSync() {

        collections.revisions?.querySelectorAll("tr").forEach(row => {

            Object.entries(revisionSourceMap).forEach(([revisionField, sourceField]) => {

                const input = row.querySelector(`[data-field="${revisionField}"]`);

                if (!input) return;

                // Only values currently matching document control remain automatic.

                input.dataset.autoSync =

                    input.value === getDocumentControlValue(sourceField)

                        ? "true"

                        : "false";

            });

        });

    }

    function setRevisionDefaults(row) {

        Object.entries(revisionSourceMap).forEach(([revisionField, sourceField]) => {

            const input = row.querySelector(`[data-field="${revisionField}"]`);

            if (!input) return;

            input.value = getDocumentControlValue(sourceField);

            input.dataset.autoSync = "true";

        });

    }

    function syncRevisionDefaults(sourceField) {

        const revisionField = Object.keys(revisionSourceMap)

            .find(key => revisionSourceMap[key] === sourceField);

        if (!revisionField) return;

        const value = getDocumentControlValue(sourceField);

        collections.revisions

            ?.querySelectorAll(`[data-field="${revisionField}"]`)

            .forEach(input => {

                if (input.dataset.autoSync === "true")

                    input.value = value;

            });

    }

    initialiseRevisionAutoSync();

    Object.values(revisionSourceMap).forEach(sourceField => {

        form?.elements.namedItem(sourceField)?.addEventListener("input", () => {

            syncRevisionDefaults(sourceField);

        });

        form?.elements.namedItem(sourceField)?.addEventListener("change", () => {

            syncRevisionDefaults(sourceField);

        });

    });

    collections.revisions?.addEventListener("input", event => {

        const input = event.target.closest("[data-field]");

        if (!input || !(input.dataset.field in revisionSourceMap)) return;

        // User manually edited this cell; stop automatic updates for this cell.

        input.dataset.autoSync = "false";

    });

    function reindexPeople() {

        let index = 0;

        document.querySelectorAll(".people-list .person-row").forEach(row => {

            row.querySelectorAll("[data-field]").forEach(input => {

                input.name = `OhsPeople[${index}].${input.dataset.field}`;

                if (input.dataset.field === "SortOrder") input.value = String(index + 1);

            });

            index++;

        });

    }

    document.querySelectorAll(".add-person").forEach(button => {

        button.addEventListener("click", () => {

            const list = document.querySelector(`.people-list[data-role="${button.dataset.role}"]`);

            if (!list || list.children.length >= Number(button.dataset.max)) return;

            const row = document.createElement("div");

            row.className = "person-row";

            row.innerHTML = `
<input data-field="RoleType" type="hidden" value="${button.dataset.role}">
<input data-field="SortOrder" type="hidden">
<input data-field="Name" placeholder="Full name">
<button type="button" class="remove-person"><i class="fa-solid fa-xmark"></i></button>`;

            list.append(row);

            reindexPeople();

            row.querySelector('[data-field="Name"]').focus();

        });

    });

    document.addEventListener("click", event => {

        const remove = event.target.closest(".remove-person");

        if (!remove) return;

        const list = remove.closest(".people-list");

        if (list.children.length === 1) {

            list.querySelector('[data-field="Name"]').value = "";

            return;

        }

        remove.closest(".person-row").remove();

        reindexPeople();

    });

    reindexPeople();

    async function uploadAssetFile(file, target, fileInput = null) {

        if (!file || !target) return;

        if (!file.type.startsWith("image/")) {

            alert("Please choose or paste an image file.");

            return;

        }

        const data = new FormData();

        data.append("__RequestVerificationToken", token);

        data.append("jobId", String(config.jobId));

        data.append("targetField", target);

        const extension = file.type === "image/png"

            ? ".png"

            : file.type === "image/webp"

                ? ".webp"

                : ".jpg";

        const uploadFile = file.name

            ? file

            : new File(

                [file],

                `pasted-${target}-${Date.now()}${extension}`,

                { type: file.type }

            );

        data.append("file", uploadFile);

        const label = document.getElementById(`${target}-label`);

        const zone = document.querySelector(

            `.paste-upload-zone[data-target="${target}"]`

        );

        if (label) label.textContent = "Uploading...";

        if (fileInput) fileInput.disabled = true;

        zone?.classList.add("uploading");

        try {

            const response = await fetch(config.uploadAssetUrl, {

                method: "POST",

                body: data

            });

            if (!response.ok)

                throw new Error(await response.text());

            const result = await response.json();

            const hiddenInput = document.getElementById(target);

            if (hiddenInput)

                hiddenInput.value = result.filePath ?? "";

            if (label)

                label.textContent = result.filePath ?? "Uploaded";

        } catch (error) {

            if (label)

                label.textContent = error.message || "Upload failed";

        } finally {

            if (fileInput) {

                fileInput.disabled = false;

                fileInput.value = "";

            }

            zone?.classList.remove("uploading");

        }

    }

    document.querySelectorAll(".asset-input").forEach(input => {

        input.addEventListener("change", async () => {

            if (!input.files?.length) return;

            await uploadAssetFile(

                input.files[0],

                input.dataset.target,

                input

            );

        });

    });

    document.querySelectorAll(".paste-upload-zone").forEach(zone => {

        zone.addEventListener("click", event => {

            if (!event.target.closest("input"))

                zone.focus();

        });

        zone.addEventListener("paste", async event => {

            const items = [...(event.clipboardData?.items ?? [])];

            const imageItem = items.find(item =>

                item.kind === "file" &&

                item.type.startsWith("image/")

            );

            const imageFile =

                imageItem?.getAsFile() ??

                [...(event.clipboardData?.files ?? [])]

                    .find(file => file.type.startsWith("image/"));

            if (!imageFile) {

                alert("Clipboard does not contain an image.");

                return;

            }

            event.preventDefault();

            await uploadAssetFile(

                imageFile,

                zone.dataset.target

            );

        });

    });

    function actionData(container) {

        const data = new FormData();

        data.append("__RequestVerificationToken", token);

        container.querySelectorAll("input, textarea, select").forEach(field => {

            if (!field.name || field.disabled) return;

            if (field.type === "file") {

                [...field.files].forEach(file => data.append(field.name, file));

            } else if ((field.type !== "checkbox" && field.type !== "radio") || field.checked) {

                data.append(field.name, field.value);

            }

        });

        return data;

    }
    function buildReportSaveFormData() {
        Object.keys(collections).forEach(reindexCollection);
        reindexPeople();

        const data = new FormData(form);

        data.delete("files");
        data.delete("appendixType");
        data.delete("appendixName");
        data.delete("appendixNo");
        data.delete("appendixTitle");

        return data;
    }

    function flushAutosaveBeforeLeaving() {
        if (!form || !reportHasUnsavedChanges || reportSubmitInProgress || !config.saveUrl) return;

        try {
            const data = buildReportSaveFormData();

            fetch(config.saveUrl, {
                method: "POST",
                body: data,
                headers: {
                    "X-Requested-With": "XMLHttpRequest"
                },
                keepalive: true
            }).catch(() => { });
        } catch {
        }
    }
    function scheduleReportAutosave() {
        if (!form || reportSubmitInProgress) return;

        reportHasUnsavedChanges = true;
        autosaveQueued = true;

        clearTimeout(autosaveTimer);
        autosaveTimer = setTimeout(() => {
            autosaveReportNow().catch(error => {
                console.warn("IHM report autosave failed", error);
            });
        }, 1200);
    }

    async function autosaveReportNow() {
        if (!form || reportSubmitInProgress || !reportHasUnsavedChanges) return;

        if (autosaveInProgress) {
            autosaveQueued = true;
            return;
        }

        autosaveInProgress = true;
        autosaveQueued = false;

        try {
            await saveCurrentReportBeforeReload();
            reportHasUnsavedChanges = false;
        } finally {
            autosaveInProgress = false;

            if (autosaveQueued && reportHasUnsavedChanges && !reportSubmitInProgress) {
                clearTimeout(autosaveTimer);
                autosaveTimer = setTimeout(() => {
                    autosaveReportNow().catch(error => {
                        console.warn("IHM report autosave failed", error);
                    });
                }, 600);
            }
        }
    }

    async function saveCurrentReportBeforeReload() {

        const data = buildReportSaveFormData();

        const response = await fetch(config.saveUrl, {

            method: "POST",

            body: data,

            headers: {

                "X-Requested-With": "XMLHttpRequest"

            }

        });

        if (!response.ok) {

            const message = await response.text();

            throw new Error(message || "Unable to save the current report.");

        }

    }

    async function submitAppendixUpload(uploadPanel) {

        const fileInput = uploadPanel.querySelector('input[type="file"]');

        const nameInput = uploadPanel.querySelector('input[name="appendixName"]');

        if (!fileInput?.files.length) {

            alert("Please choose at least one file.");

            return;

        }

        if (uploadPanel.dataset.requireName === "true" && !nameInput?.value.trim()) {

            nameInput.focus();

            return;

        }

        const submit = uploadPanel.querySelector(".upload-submit");

        if (submit) submit.disabled = true;

        uploadPanel.classList.add("dragging");

        try {

            const response = await fetch(uploadPanel.dataset.action, {

                method: "POST",

                body: actionData(uploadPanel)

            });

            if (!response.ok) throw new Error(await response.text());

            await saveCurrentReportBeforeReload();

            window.location.reload();

        } catch (error) {

            alert(error.message || "Upload failed.");

            uploadPanel.classList.remove("dragging");

            if (submit) submit.disabled = false;

        }

    }

    document.querySelectorAll(".appendix-upload-form").forEach(uploadPanel => {

        uploadPanel.querySelector(".upload-submit")?.addEventListener("click", () => submitAppendixUpload(uploadPanel));

        const fileInput = uploadPanel.querySelector('input[type="file"]');

        if (fileInput && uploadPanel.classList.contains("upload-zone")) {

            fileInput.addEventListener("change", () => {

                if (fileInput.files.length) submitAppendixUpload(uploadPanel);

            });

        }

    });

    document.querySelectorAll(".appendix-rename").forEach(button => {

        button.addEventListener("click", async () => {

            const panel = button.closest(".appendix-title-form");

            button.disabled = true;

            try {

                const response = await fetch(panel.dataset.action, {

                    method: "POST",

                    body: actionData(panel)

                });

                if (!response.ok) throw new Error(await response.text());

                await saveCurrentReportBeforeReload();

                window.location.reload();

            } catch (error) {

                alert(error.message || "Unable to rename appendix.");

                button.disabled = false;

            }

        });

    });

    document.querySelectorAll(".attachment-delete").forEach(button => {

        button.addEventListener("click", async () => {

            if (!confirm("Delete this attachment?")) return;

            const data = new FormData();

            data.append("__RequestVerificationToken", token);

            data.append("jobId", button.dataset.jobId);

            data.append("attachmentId", button.dataset.attachmentId);

            button.disabled = true;

            try {

                const response = await fetch(button.dataset.action, { method: "POST", body: data });

                if (!response.ok) throw new Error(await response.text());

                const item = button.closest(".attachment-item");
                item?.remove();

                const list = button.closest(".attachment-list");
                if (list && !list.querySelector(".attachment-item")) {
                    list.remove();
                }

            } catch (error) {

                alert(error.message || "Unable to delete attachment.");

                button.disabled = false;

            }

        });

    });

    const showAppendixForm =

        document.getElementById("showAppendixForm");

    const newAppendixForm =

        document.getElementById("newAppendixForm");

    showAppendixForm?.addEventListener("click", () => {

        showAppendixForm.hidden = true;

        newAppendixForm.hidden = false;

        newAppendixForm

            .querySelector('input[name="appendixName"]')

            ?.focus();

    });

    document

        .getElementById("cancelAppendixForm")

        ?.addEventListener("click", () => {

            newAppendixForm

                .querySelectorAll('input:not([type="hidden"])')

                .forEach(input => input.value = "");

            newAppendixForm.hidden = true;

            showAppendixForm.hidden = false;

        });

    let pdfGenerationStarted = false;

    function lockPageForPdfGeneration() {

        if (pdfGenerationStarted) return false;

        pdfGenerationStarted = true;

        document.activeElement?.blur();

        const overlay = document.createElement("div");

        overlay.id = "pdfGenerationOverlay";

        overlay.innerHTML = `
<div class="pdf-generation-message">
<i class="fa-solid fa-spinner fa-spin"></i>
<strong>Generating PDF...</strong>
<span>Please wait. Do not close or refresh this page.</span>
</div>

    `;

        document.body.appendChild(overlay);
        const existingOverlay = document.getElementById("pdfOverlay");
        if (existingOverlay) {
            existingOverlay.hidden = false;
        }

        // Prevent keyboard input and pointer interaction.

        form?.querySelectorAll("input, textarea, select, button")

            .forEach(element => {

                element.readOnly = true;

                element.tabIndex = -1;

            });

        return true;

    }

    function unlockPageForPdfGeneration() {

        pdfGenerationStarted = false;

        document.getElementById("pdfGenerationOverlay")?.remove();

        const existingOverlay = document.getElementById("pdfOverlay");
        if (existingOverlay) {
            existingOverlay.hidden = true;
        }

        form?.querySelectorAll("input, textarea, select, button")

            .forEach(element => {

                element.readOnly = false;

                element.removeAttribute("tabindex");

            });

    }
    function markedItemName(item) {
        return String(
            item.sectionTypeText ||
            item.SectionTypeText ||
            item.sectionType ||
            item.SectionType ||
            ""
        ).toLowerCase();
    }

    function markedItemStatus(item) {
        const textStatus = item.statusText || item.StatusText;
        if (textStatus) return String(textStatus).toLowerCase();

        const status = item.status ?? item.Status ?? "";
        if (String(status) === "2") return "completed";
        if (String(status) === "1") return "processing";
        if (String(status) === "3") return "failed";

        return String(status).toLowerCase();
    }
    function normalizeMarkedSectionName(value) {
        return String(value || "").replaceAll(" ", "").toLowerCase();
    }

    function getMarkedSectionLabel(item) {
        const raw = item.sectionTypeText || item.SectionTypeText || item.sectionType || item.SectionType || "";
        const clean = normalizeMarkedSectionName(raw);

        if (clean.includes("appendix4")) return "Appendix 4";
        if (clean.includes("hazardous")) return "Hazardous";
        return raw || "Marked image";
    }

    function getMarkedStatusClass(status, hasPath) {
        const clean = String(status || "").toLowerCase();

        if (clean === "completed" && hasPath) return "ready";
        if (clean === "processing" || clean === "pending" || clean === "queued") return "processing";
        if (clean === "failed") return "failed";
        return "missing";
    }

    let markedImageStatusPollTimer = null;

    function scheduleMarkedImageStatusPoll(items) {
        const hasProcessingItem = (items || []).some(item => {
            const status = markedItemStatus(item);
            return status === "processing" || status === "pending" || status === "queued";
        });

        if (!hasProcessingItem) {
            if (markedImageStatusPollTimer) {
                clearTimeout(markedImageStatusPollTimer);
                markedImageStatusPollTimer = null;
            }
            return;
        }

        if (!markedImageStatusPollTimer) {
            markedImageStatusPollTimer = setTimeout(async () => {
                markedImageStatusPollTimer = null;
                await refreshMarkedImageStatus();
            }, 5000);
        }
    }

    function renderMarkedImageStatus(items) {
        const container = document.getElementById("markedImageStatusItems");
        if (!container) return;

        const progressFill = document.getElementById("markedImageProgressFill");
        const progressText = document.getElementById("markedImageProgressText");

        const requiredSections = [
            { key: "appendix4", label: "Appendix 4" },
            { key: "hazardous", label: "Hazardous" }
        ];

        const progressValues = [];
        const parts = requiredSections.map(section => {
            const item = (items || []).find(x => {
                const name = normalizeMarkedSectionName(
                    x.sectionTypeText || x.SectionTypeText || x.sectionType || x.SectionType
                );
                return name.includes(section.key);
            });

            if (!item) {
                progressValues.push(0);
                return `${section.label}: missing`;
            }

            const status = markedItemStatus(item);
            const path = item.generatedImagePath || item.GeneratedImagePath || "";
            const ready = status === "completed" && path;

            const percent = Number(item.progressPercent ?? item.ProgressPercent ?? (ready ? 100 : (status === "processing" ? 50 : 0)));
            progressValues.push(Math.max(0, Math.min(100, percent)));
            return `${section.label}: ${ready ? "ready" : (status || "not ready")}`;
        });

        container.textContent = `Layout images - ${parts.join(" | ")}`;
        const overall = Math.round(progressValues.reduce((sum, value) => sum + value, 0) / progressValues.length);
        if (progressFill) progressFill.style.width = `${overall}%`;
        if (progressText) progressText.textContent = `${overall}%`;
        scheduleMarkedImageStatusPoll(items);
    }
    let markedImageStatusRequestInFlight = false;

    async function refreshMarkedImageStatus() {
        const container = document.getElementById("markedImageStatusItems");
        if (!config.markedImageStatusUrl) return [];
        if (markedImageStatusRequestInFlight) return [];

        const refreshButton = document.getElementById("refreshMarkedImageStatus");
        markedImageStatusRequestInFlight = true;
        refreshButton?.classList.add("is-refreshing");
        if (refreshButton) {
            refreshButton.disabled = true;
            refreshButton.title = "Updating layout image status...";
        }

        if (container && !container.textContent.trim()) {
            container.textContent = "Layout images: checking...";
        }

        try {
            const separator = config.markedImageStatusUrl.includes("?") ? "&" : "?";
            const response = await fetch(`${config.markedImageStatusUrl}${separator}_ts=${Date.now()}`, {
                cache: "no-store",
                headers: {
                    "Accept": "application/json",
                    "X-Requested-With": "XMLHttpRequest"
                }
            });

            if (!response.ok) {
                if (container) container.textContent = "Unable to check marked image status.";
                return [];
            }

            const data = await response.json();
            const items = data.items || data.Items || [];
            renderMarkedImageStatus(items);
            return items;
        } catch (error) {
            if (container) container.textContent = "Unable to check marked image status.";
            return [];
        } finally {
            markedImageStatusRequestInFlight = false;
            refreshButton?.classList.remove("is-refreshing");
            if (refreshButton) {
                refreshButton.disabled = false;
                refreshButton.title = "Refresh layout image status";
            }
        }
    }

    async function ensureMarkedImagesReadyBeforePdf() {
        const items = await refreshMarkedImageStatus();

        const required = ["appendix4", "hazardous"];
        const notReady = required.filter(section => {
            const item = items.find(x => {
                const name = normalizeMarkedSectionName(
                    x.sectionTypeText || x.SectionTypeText || x.sectionType || x.SectionType
                );
                return name.includes(section);
            });

            if (!item) return true;

            const status = markedItemStatus(item);
            const generatedPath = item.generatedImagePath || item.GeneratedImagePath;

            return status !== "completed" || !generatedPath;
        });

        if (notReady.length) {
            alert("Marked images for Appendix 4 and Hazardous sections are not ready. Check the marked image status at the top, then refresh and try again.");
            return false;
        }

        return true;
    }
    async function readFetchError(response, fallback) {

        const text = await response.text();

        if (!text) return fallback;

        try {
            const json = JSON.parse(text);
            return json.message || json.error || fallback;
        } catch {
            return text;
        }

    }

    function updateCompletion() {

        const fields = [...document.querySelectorAll(".core-field")];

        const complete = fields.filter(field => field.value.trim().length > 0).length;

        const percent = fields.length ? Math.round((complete / fields.length) * 100) : 0;

        document.getElementById("completionValue").textContent = `${percent}%`;

        document.getElementById("formProgress").style.width = `${percent}%`;

        document.getElementById("completionRing").style.setProperty("--progress", `${percent * 3.6}deg`);

        document.getElementById("completionText").textContent =

            percent === 100 ? "Core report fields are complete" : `${fields.length - complete} core fields remaining`;

    }

    document.addEventListener("input", event => {

        if (event.target.classList.contains("core-field")) updateCompletion();

    });

    updateCompletion();

    refreshMarkedImageStatus();

    document.getElementById("refreshMarkedImageStatus")?.addEventListener("click", () => {
        refreshMarkedImageStatus();
    });

    document.getElementById("generatePdfButton")?.addEventListener("click", async event => {

        event.preventDefault();

        if (!form || pdfGenerationStarted) return;
        if (autosaveInProgress) {
            alert("Report autosave is still running. Please wait a few seconds and generate again.");
            return;
        }

        const generateUrl =
            config.generatePdfUrl ||
            event.currentTarget.dataset.generateUrl;

        if (!generateUrl) {
            alert("The PDF generation route is unavailable. Refresh the page and try again.");
            return;
        }
        const markedImagesReady = await ensureMarkedImagesReadyBeforePdf();
        if (!markedImagesReady) {
            pdfGenerationStarted = false;
            return;
        }

        let pdfWindow = window.open("about:blank", "_blank");
        if (pdfWindow) {
            pdfWindow.opener = null;
            pdfWindow.document.title = "Generating IHM Report";
            pdfWindow.document.body.innerHTML = `
    <style>
        body {
            margin: 0;
            min-height: 100vh;
            display: grid;
            place-items: center;
            background: #f4f7fb;
            font-family: "Segoe UI", Arial, sans-serif;
            color: #102033;
        }

        .pdf-loading-card {
            width: min(420px, calc(100vw - 40px));
            padding: 34px 30px;
            border-radius: 18px;
            background: #ffffff;
            box-shadow: 0 20px 60px rgba(15, 35, 65, .18);
            text-align: center;
            border: 1px solid #dbe5f2;
        }

        .pdf-spinner {
            width: 64px;
            height: 64px;
            margin: 0 auto 18px;
            border-radius: 50%;
            border: 5px solid #dbeafe;
            border-top-color: #2563eb;
            animation: pdfSpin .85s linear infinite;
        }

        .pdf-loading-card h1 {
            margin: 0 0 8px;
            font-size: 22px;
            font-weight: 700;
        }

        .pdf-loading-card p {
            margin: 0;
            color: #667085;
            font-size: 14px;
            line-height: 1.5;
        }

        .pdf-loading-bar {
            height: 6px;
            margin-top: 22px;
            overflow: hidden;
            border-radius: 999px;
            background: #e5edf8;
        }

        .pdf-loading-bar span {
            display: block;
            width: 42%;
            height: 100%;
            border-radius: inherit;
            background: linear-gradient(90deg, #2563eb, #38bdf8);
            animation: pdfBar 1.2s ease-in-out infinite;
        }

        @keyframes pdfSpin {
            to { transform: rotate(360deg); }
        }

        @keyframes pdfBar {
            0% { transform: translateX(-110%); }
            100% { transform: translateX(260%); }
        }
    </style>

    <main class="pdf-loading-card">
        <div class="pdf-spinner"></div>
        <h1>Generating IHM Report</h1>
        <p>Please keep this tab open. The PDF will appear here automatically when it is ready.</p>
        <div class="pdf-loading-bar"><span></span></div>
    </main>
`;
        }

        Object.keys(collections).forEach(reindexCollection);
        reindexPeople();

        if (!lockPageForPdfGeneration()) return;

        const stageLabel = document.getElementById("pdfStageLabel");
        const progressFill = document.getElementById("pdfProgressFill");
        const pct = document.getElementById("pdfPct");

        const setProgress = (label, percent) => {
            if (stageLabel) stageLabel.textContent = label;
            if (progressFill) progressFill.style.width = `${percent}%`;
            if (pct) pct.textContent = `${percent}%`;
        };

        const handlePdfError = (error) => {
            setProgress("PDF generation failed.", 100);
            unlockPageForPdfGeneration();
            pdfGenerationStarted = false;
            if (pdfWindow && !pdfWindow.closed) pdfWindow.close();
            alert(error.message || "PDF generation failed.");
        };

        try {
            setProgress("Saving report and starting PDF generation...", 20);

            const data = new FormData(form);

            const response = await fetch(generateUrl, {
                method: "POST",
                body: data,
                headers: {
                    "X-Requested-With": "XMLHttpRequest"
                }
            });

            if (!response.ok) {
                throw new Error(await readFetchError(response, "Unable to start PDF generation."));
            }

            const startResult = await response.json();

            const statusUrl = startResult.statusUrl || config.pdfStatusUrl;
            const pdfUrl = startResult.pdfUrl || config.viewPdfUrl;

            if (!statusUrl || !pdfUrl) {
                throw new Error("PDF status route is unavailable.");
            }

            setProgress("PDF generation is running in background...", 45);

            let attempts = 0;

            const poll = async () => {
                attempts += 1;

                const statusResponse = await fetch(statusUrl, {
                    headers: {
                        "X-Requested-With": "XMLHttpRequest"
                    }
                });

                if (!statusResponse.ok) {
                    throw new Error(await readFetchError(statusResponse, "Unable to check PDF status."));
                }

                const statusResult = await statusResponse.json();
                const status = (statusResult.status || "").toLowerCase();

                if (status === "completed") {
                    setProgress("PDF completed. Opening report...", 100);
                    if (pdfWindow && !pdfWindow.closed) {
                        pdfWindow.location.href = pdfUrl;
                    } else {
                        window.open(pdfUrl, "_blank", "noopener,noreferrer");
                    }
                    unlockPageForPdfGeneration();
                    pdfGenerationStarted = false;
                    return;
                }

                if (status === "failed") {
                    throw new Error(statusResult.error || "PDF generation failed.");
                }

                const progress = Math.min(90, 45 + attempts * 3);
                setProgress("PDF generation is still processing...", progress);

                setTimeout(() => poll().catch(handlePdfError), 3000);
            };

            setTimeout(() => poll().catch(handlePdfError), 3000);
        } catch (error) {
            handlePdfError(error);
        }

    });
    form?.addEventListener("input", event => {
        const field = event.target;
        if (!field || field.type === "file") return;
        if (!field.name && !field.dataset.field) return;

        scheduleReportAutosave();
    });

    form?.addEventListener("change", event => {
        const field = event.target;
        if (!field || field.type === "file") return;
        if (!field.name && !field.dataset.field) return;

        scheduleReportAutosave();
    });

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
            clearTimeout(autosaveTimer);
            flushAutosaveBeforeLeaving();
        }
    });

    window.addEventListener("pagehide", () => {
        clearTimeout(autosaveTimer);
        flushAutosaveBeforeLeaving();
    });
    window.addEventListener("beforeunload", event => {
        if (!companySavePending) return;

        event.preventDefault();
        event.returnValue = "";
    });
  

    form?.addEventListener("submit", () => {
        reportSubmitInProgress = true;
        clearTimeout(autosaveTimer);

        Object.keys(collections).forEach(reindexCollection);

        reindexPeople();

        document.querySelectorAll(".submit-action").forEach(button => {

            button.disabled = true;

            button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Working...';

        });

    });

    const navLinks = [...document.querySelectorAll(".section-nav a")];

    const sections = [...document.querySelectorAll(".report-section")];

    const observer = new IntersectionObserver(entries => {

        const visible = entries

            .filter(entry => entry.isIntersecting)

            .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];

        if (!visible) return;

        navLinks.forEach(link => link.classList.toggle("active", link.hash === `#${visible.target.id}`));

    }, { rootMargin: "-110px 0px -65% 0px", threshold: [0.05, 0.2] });

    sections.forEach(section => observer.observe(section));

    const search = document.getElementById("reportSearch");

    const results = document.getElementById("reportResults");

    let searchTimer;

    async function loadReportOptions() {

        results.innerHTML = '<div class="result-loading"><i class="fa-solid fa-spinner fa-spin"></i> Loading reports...</div>';

        try {

            const response = await fetch(`${config.jobOptionsUrl}?search=${encodeURIComponent(search.value)}`);

            if (!response.ok) throw new Error();

            const items = await response.json();
            const filteredItems = items.filter(item => String(item.jobId) !== String(config.currentJobId));
            results.innerHTML = filteredItems.length

                ? filteredItems.map(item => `
<button class="report-result template-option"

                                    type="button"

                                    data-job-id="${item.jobId}">
<i class="fa-solid fa-ship"></i>
<span><strong>${escapeHtml(item.vesselName || "Unnamed vessel")}</strong><small>${escapeHtml(item.jobNumber || "")}${item.imoNumber ? ` | IMO ${escapeHtml(item.imoNumber)}` : ""}</small></span>
<i class="fa-solid fa-chevron-right result-arrow"></i>
</button>`).join("")

                : '<div class="result-loading">No matching reports found.</div>';

        } catch {

            results.innerHTML = '<div class="result-loading">Unable to load report options.</div>';

        }

    }

    search?.addEventListener("input", () => {

        clearTimeout(searchTimer);

        searchTimer = setTimeout(loadReportOptions, 250);

    });

    document.getElementById("reportFinderModal")?.addEventListener("shown.bs.modal", () => {

        search.focus();

        loadReportOptions();

    });

    results?.addEventListener("click", async event => {

        const option = event.target.closest(".template-option");

        if (!option) return;

        if (option.dataset.jobId === String(config.currentJobId)) {

            alert("Please select another vessel - job number.");

            return;

        }

        option.disabled = true;

        try {

            const sourceJobId = option.dataset.jobId;

            const response = await fetch(

                `${config.templateFromJobUrl}?sourceJobId=${encodeURIComponent(sourceJobId)}`

            );

            if (!response.ok)

                throw new Error(await response.text());

            const templateData = await response.json();

            sessionStorage.setItem(

                `ihm-template-${config.currentJobId}`,

                JSON.stringify(templateData)

            );

            const copyData = new FormData();

            copyData.append("__RequestVerificationToken", token);

            copyData.append("jobId", String(config.currentJobId));

            copyData.append("sourceJobId", String(sourceJobId));

            const copyResponse = await fetch(config.copyAppendicesUrl, {

                method: "POST",

                body: copyData

            });

            if (!copyResponse.ok)

                throw new Error(await copyResponse.text());

            await saveCurrentReportBeforeReload();

            window.location.reload();

        } catch (error) {

            alert(error.message || "Unable to load report information.");

            option.disabled = false;

        }

    });

    const pendingTemplateKey =

        `ihm-template-${config.currentJobId}`;

    const pendingTemplate =

        sessionStorage.getItem(pendingTemplateKey);

    if (pendingTemplate) {

        sessionStorage.removeItem(pendingTemplateKey);

        try {

            applyReportTemplate(

                JSON.parse(pendingTemplate)

            );

            updateCompletion();

        } catch (error) {

            console.error(

                "Unable to restore report template.",

                error

            );

        }

    }

    function updateAssetLabels() {

        const assets = {

            CompanyLogoPath: "No image uploaded",

            ClientLogoPath: "No image uploaded",

            OhsPreparedBySignPath: "Upload signature",

            OhsApprovedBySignPath: "Upload signature"

        };

        Object.entries(assets).forEach(([fieldId, emptyText]) => {

            const field = document.getElementById(fieldId);

            const label = document.getElementById(`${fieldId}-label`);

            if (label)

                label.textContent = field?.value || emptyText;

        });

    }

    function applyReportTemplate(source) {

        // These fields belong to the current job/vessel and must not change.

        const preservedFields = new Set([

            "JobId",

            "VesselId",
            "ClientName",

            "VesselName",

            "ImoNumber",

            "OfficialNumber",

            "VesselType",

            "Flag",

            "PortOfRegistry",

            "ClassSociety",

            "CallSign",

            "Builder",

            "DateOfBuild",

            "LengthOverall",

            "LengthBetweenPerpendiculars",

            "Breadth",

            "Depth",

            "DraughtMoulded",

            "GrossTonnage",

            "NetTonnage",

            "ShipManager",

            "JobNumber",

            "ProjectName",

            "SiteOfCheck",

            "DateOfSurvey",
            "HazardousMaterialNoFindings",

        ]);

        const collectionFields = new Set([

            "Revisions",

            "PaintAndCoatingSystems",

            "EquipmentAndMachinery",

            "StructureAndHull",

            "OhsPeople",

            "OhsRiskAssessmentRows",

            "AppendixOneResultPoints",

            "AppendixTwoAttachments",

            "AppendixFiveAttachments",

            "AppendixSevenAttachments",

            "CustomAppendices"

        ]);
        const forcedTemplateFields = {

           
            OhsClient: getProperty(source, "ohsClient")
        };

        Object.entries(forcedTemplateFields).forEach(([fieldName, value]) => {
            const field = form.elements.namedItem(fieldName);
            if (field && !(field instanceof RadioNodeList)) {
                field.value = value ?? "";
                field.dispatchEvent(new Event("input", { bubbles: true }));
                field.dispatchEvent(new Event("change", { bubbles: true }));
            }
        });

        Object.entries(source).forEach(([jsonName, value]) => {

            const fieldName =

                jsonName.charAt(0).toUpperCase() + jsonName.slice(1);

            if (preservedFields.has(fieldName) ||

                collectionFields.has(fieldName)) {

                return;

            }

            const field = form.elements.namedItem(fieldName);

            if (!field || field instanceof RadioNodeList) return;

            if (field.type === "date" && typeof value === "string")

                field.value = value.substring(0, 10);

            else

                field.value = value ?? "";

        });

        updateAssetLabels();

        fillCollection("revisions", getProperty(source, "revisions"));

        fillCollection("paint", getProperty(source, "paintAndCoatingSystems"));

        fillCollection("structure", getProperty(source, "structureAndHull"));

        fillCollection("risk", getProperty(source, "ohsRiskAssessmentRows"));

        fillPeople(getProperty(source, "ohsPeople"));

        fillCollection("appendixPoints", getProperty(source, "appendixOneResultPoints"));

        updateCompletion();

    }

    function createPersonRow(role, name) {

        const row = document.createElement("div");

        row.className = "person-row";

        row.innerHTML = `
<input data-field="RoleType" type="hidden">
<input data-field="SortOrder" type="hidden">
<input data-field="Name" placeholder="Full name">
<button type="button" class="remove-person">
<i class="fa-solid fa-xmark"></i>
</button>`;

        row.querySelector('[data-field="RoleType"]').value = role ?? "";

        row.querySelector('[data-field="Name"]').value = name ?? "";

        return row;

    }

    function fillPeople(items) {

        document.querySelectorAll(".people-list")

            .forEach(list => list.replaceChildren());

        (items ?? []).forEach(item => {

            const role = item.roleType ?? item.RoleType;

            const name = item.name ?? item.Name ?? "";

            const list = [...document.querySelectorAll(".people-list")]

                .find(element => element.dataset.role === role);

            if (list)

                list.append(createPersonRow(role, name));

        });

        document.querySelectorAll(".people-list:empty").forEach(list => {

            list.append(createPersonRow(list.dataset.role, ""));

        });

        reindexPeople();

    }

    function fillCollection(name, items) {

        const root = collections[name];

        const template = document.getElementById(`${name}-template`);

        if (!root || !template) return;

        root.replaceChildren();

        const rows = items?.length ? items : [{}];

        rows.forEach(item => {

            root.append(template.content.cloneNode(true));

            const row = root.lastElementChild;

            row.querySelectorAll("[data-field]").forEach(field => {

                const propertyName = field.dataset.field;

                const camelName =

                    propertyName.charAt(0).toLowerCase() +

                    propertyName.slice(1);

                const value =

                    item[camelName] ??

                    item[propertyName];

                if (value === undefined || value === null) return;

                field.value =

                    field.type === "date" && typeof value === "string"

                        ? value.substring(0, 10)

                        : value;

            });

        });

        reindexCollection(name);

        if (name === "revisions") {

            initialiseRevisionAutoSync();

        }

    }

    function getProperty(object, propertyName) {

        const pascalName =

            propertyName.charAt(0).toUpperCase() +

            propertyName.slice(1);

        return object?.[propertyName] ?? object?.[pascalName];

    }

    function escapeHtml(value) {

        const div = document.createElement("div");

        div.textContent = value ?? "";

        return div.innerHTML;

    }

})();   
