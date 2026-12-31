
class PolicyUpload extends HTMLElement {

    constructor() {
        super();

        this.attachShadow({ mode: "open" });

        this.details = null;
        this.departments = [];
        this.policyMenus = [];
        this.selectedPolicyMenu = null;
        this.annexureFolders = [];
        this.annexureFiles = [];
        this.existingAnnexureFiles = [];
        this.removedAnnexureFiles = [];
        this.draftRecord = null;
        this.saveCompleted = false;
        this.lastSavedStatus = "";
        this.requestSequence = 0;
        this.messageTimeout = null;

        this.apiBaseURL = "/o/document-upload";

        // PSB Policies Data Object REST endpoint
        this.policyObjectURL =
            "/o/document-upload/policy/objects/data";
    }

    connectedCallback() {
        this.render();
        this.attachEvents();
        this.toggleImportantDates(false);
        this.initializeForm();
    }

    async initializeForm() {
        const importantCheckbox = this.getElement("#important");

        if (this.draftRecord) {
            importantCheckbox.disabled = true;
        }

        try {
            await this.loadDepartments();
            await this.loadPolicyMenus();

            if (this.draftRecord) {
                await this.populateDraftRecord();
            }
        }
        finally {
            if (this.isConnected) {
                importantCheckbox.disabled = false;
                this.toggleImportantDates(
                    importantCheckbox.checked,
                    true
                );
            }
        }
    }

    getCurrentDate() {

        const date = new Date();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");

        return `${day}-${month}-${date.getFullYear()}`;
    }

    getCurrentISODate() {
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: "Asia/Kolkata",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).formatToParts(new Date());
        const part = (type) =>
            parts.find((item) => item.type === type).value;

        return `${part("year")}-${part("month")}-${part("day")}`;
    }

    normalizeObjectDate(value) {
        const date = String(value || "").trim();
        const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(date);

        if (isoMatch) {
            return isoMatch[1];
        }

        const displayMatch = /^(\d{2})-(\d{2})-(\d{4})$/.exec(date);

        return displayMatch ?
            `${displayMatch[3]}-${displayMatch[2]}-${displayMatch[1]}` :
            "";
    }

    isEnabled(value) {
        return value === true ||
            ["true", "yes", "1"].includes(
                String(value).toLowerCase()
            );
    }

    getRecordStatus(record) {
        const status = record && record.policyStatus;

        if (status && typeof status === "object") {
            return String(status.key || status.name || "")
                .trim()
                .toLowerCase();
        }

        return String(status || "").trim().toLowerCase();
    }

    toggleImportantDates(isImportant, preserveExisting = false) {
        const fields = this.getElement("#important-date-fields");
        const fromDate = this.getElement("#importantFromDate");
        const toDate = this.getElement("#importantToDate");

        fields.hidden = !isImportant;
        fields.setAttribute("aria-hidden", String(!isImportant));
        fromDate.disabled = true;
        toDate.disabled = !isImportant;
        toDate.required = isImportant;
        toDate.min = this.getCurrentISODate();

        if (!isImportant) {
            fromDate.value = "";
            toDate.value = "";

            return;
        }

        if (!preserveExisting || !fromDate.value) {
            fromDate.value = this.getCurrentISODate();
        }
    }

    render() {

        const currentDate = this.getCurrentDate();

        this.shadowRoot.innerHTML = `
            <style>
                :host {
                    display: block;
                    width: 100%;
                    color: #25304a;
                    font-family: Arial, Helvetica, sans-serif;
                    --policy-blue: #3949ab;
                    --policy-blue-dark: #242f7e;
                    --policy-cyan: #62c7e8;
                    --policy-border: #d8ddf5;
                }

                :host, :host * {
                    box-sizing: border-box;
                }

                .policy-upload {
                    max-width: 1160px;
                    margin: 22px auto;
                    background: #fff;
                    border: 1px solid var(--psb-border);
                    border-radius: 12px;
                    box-shadow: 0 14px 36px rgba(36, 47, 126, 0.1);
                    overflow: hidden;
                }

                .card-header {
                    position: relative;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 20px;
                    padding: 26px 32px;
                    border-bottom: 4px solid var(--policy-cyan);
                    color: #fff;
                    background: linear-gradient(120deg, var(--policy-blue-dark), #3949ab);
                }

                .header-copy {
                    min-width: 0;
                }

                h1 {
                    margin: 0;
                    color: #fff;
                    font-size: 23px;
                    font-weight: 700;
                    line-height: 1.3;
                }

                .card-content {
                    padding: 28px 32px 30px;
                }

                .section-heading {
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    margin: 0 0 23px;
                }

                .section-number {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    width: 34px;
                    height: 34px;
                    flex: 0 0 auto;
                    border-radius: 9px;
                    color: var(--policy-blue);
                    background: #edf0ff;
                    font-size: 12px;
                    font-weight: 700;
                }

                .section-heading h2 {
                    margin: 0 0 3px;
                    color: #26327e;
                    font-size: 16px;
                    font-weight: 700;
                }

                .section-heading p {
                    margin: 0;
                    color: #737f9c;
                    font-size: 12px;
                }

                form {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 20px 26px;
                }

                .form-group {
                    display: flex;
                    flex-direction: column;
                    min-width: 0;
                }

                .form-group label {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                    margin-bottom: 8px;
                    font-weight: 600;
                    color: #34405e;
                    font-size: 13px;
                    line-height: 1.4;
                }

                .label-text {
                    min-width: 0;
                }

                input, select {
                    display: block;
                    width: 100%;
                    min-height: 46px;
                    padding: 11px 13px;
                    border: 1px solid #cbd1e7;
                    border-radius: 6px;
                    box-sizing: border-box;
                    font-size: 14px;
                    background: #fff;
                    color: #26324a;
                    font-family: inherit;
                    transition: border-color 0.18s, box-shadow 0.18s, background 0.18s;
                }

                input[readonly] {
                    border-color: #d9e0f8;
                    color: #33408a;
                    background: #f1f3ff;
                    cursor: not-allowed;
                }

                input:focus, select:focus {
                    outline: none;
                    border-color: #5165d6;
                    box-shadow: 0 0 0 3px rgba(81, 101, 214, 0.13);
                }

                input[type="hidden"] {
                    display: none;
                }

                .file-picker {
                    position: relative;
                    display: flex;
                    align-items: center;
                    min-height: 46px;
                    padding: 7px;
                    border: 1px solid #d5d9ee;
                    border-radius: 6px;
                    background: #fff;
                }

                .file-picker:focus-within {
                    border-color: #5165d6;
                    box-shadow: 0 0 0 3px rgba(81, 101, 214, 0.13);
                }

                .file-picker input[type="file"] {
                    position: absolute;
                    width: 1px;
                    height: 1px;
                    min-height: 0;
                    padding: 0;
                    margin: -1px;
                    border: 0;
                    background: transparent;
                    overflow: hidden;
                    clip: rect(0, 0, 0, 0);
                    clip-path: inset(50%);
                    white-space: nowrap;
                }

                .file-picker-name,
                .existing-file {
                    flex: 1;
                    min-width: 0;
                    overflow: hidden;
                    font-size: 12px;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }

                .file-picker-name {
                    color: #52607e;
                }

                .file-picker .file-picker-button {
                    display: inline-flex;
                    flex: 0 0 auto;
                    align-items: center;
                    justify-content: center;
                    min-height: 0;
                    margin: 0;
                    margin-right: 10px;
                    padding: 7px 11px;
                    border-radius: 4px;
                    color: #fff;
                    background: var(--policy-blue);
                    font-size: 12px;
                    font-weight: 600;
                    line-height: normal;
                    cursor: pointer;
                }

                .file-picker .file-picker-button:hover {
                    background: #26358c;
                }

                .existing-file {
                    margin: 0;
                }

                .existing-file a {
                    display: block;
                    overflow: hidden;
                    color: #52607e;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }

                .existing-file a[aria-disabled="true"] {
                    cursor: default;
                    text-decoration: none;
                }

                .file-picker-name[hidden],
                .existing-file[hidden] {
                    display: none;
                }

                .field-hint {
                    margin: 6px 0 0;
                    color: #78877e;
                    font-size: 11px;
                    line-height: 1.45;
                }

                .required {
                    color: #b33a32;
                }

                .form-flags {
                    display: grid;
                    grid-column: 1 / -1;
                    grid-template-columns: 1fr auto;
                    align-items: center;
                    gap: 14px;
                    padding: 16px 18px;
                    border: 1px solid #e0e9e2;
                    border-radius: 8px;
                    background: #f8f9ff;
                }

                .important-date-fields {
                    display: grid;
                    grid-column: 1 / -1;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 20px 26px;
                }

                .important-date-fields[hidden] {
                    display: none;
                }

                .annexure-group {
                    grid-column: 1 / -1;
                }

                .annexure-folder-message {
                    margin: 6px 0 0;
                    color: #78877e;
                    font-size: 11px;
                }

                .annexure-folder-message-error {
                    color: #9e3028;
                }

                .annexure-files-list {
                    display: grid;
                    gap: 7px;
                    margin-top: 9px;
                }

                .annexure-file-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 12px;
                    min-width: 0;
                    padding: 8px 10px;
                    border: 1px solid #dce5df;
                    border-radius: 6px;
                    background: #fff;
                    color: #385446;
                    font-size: 12px;
                }

                .annexure-file-info {
                    min-width: 0;
                    overflow-wrap: anywhere;
                }

                .annexure-file-folder {
                    margin-right: 7px;
                    color: #3949ab;
                    font-weight: 700;
                }

                .annexure-remove {
                    display: inline-flex;
                    flex: 0 0 auto;
                    align-items: center;
                    justify-content: center;
                    width: 28px;
                    min-width: 28px;
                    min-height: 28px;
                    padding: 0;
                    border: 1px solid #e6c6c3;
                    border-radius: 50%;
                    color: #9e3028;
                    background: #fff;
                    font-size: 18px;
                    line-height: 1;
                }

                .annexure-remove:hover {
                    background: #fff3f1;
                }

                .flags-heading {
                    margin: 0 0 3px;
                    color: #33408a;
                    font-size: 13px;
                    font-weight: 700;
                }

                .flags-description {
                    margin: 0;
                    color: #7a8980;
                    font-size: 11px;
                }

                .flags-list {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 10px;
                }

                .flag-option {
                    display: inline-flex;
                    align-items: center;
                    gap: 7px;
                    padding: 8px 11px;
                    border: 1px solid #dce6de;
                    border-radius: 6px;
                    color: #385446;
                    background: #fff;
                    font-size: 12px;
                    font-weight: 600;
                    cursor: pointer;
                }

                .flag-option input {
                    width: 15px;
                    min-height: 15px;
                    height: 15px;
                    margin: 0;
                    padding: 0;
                    border: 0;
                    background: transparent;
                    accent-color: var(--policy-blue);
                }

                .form-actions {
                    display: flex;
                    grid-column: 1 / -1;
                    justify-content: flex-end;
                    gap: 12px;
                    padding-top: 19px;
                    border-top: 1px solid #e6ece7;
                }

                button {
                    min-width: 116px;
                    min-height: 44px;
                    padding: 10px 22px;
                    border: 1px solid transparent;
                    border-radius: 6px;
                    cursor: pointer;
                    font-size: 14px;
                    font-weight: 600;
                    transition: background 0.18s, border-color 0.18s, transform 0.18s;
                }

                #submitButton {
                    color: #fff;
                    background: var(--policy-blue);
                    box-shadow: 0 4px 10px rgba(7, 91, 67, 0.16);
                }

                #saveDraftButton {
                    color: var(--policy-blue);
                    background: #fff;
                    border-color: var(--policy-blue);
                }

                #saveDraftButton:hover {
                    background: #f1f3ff;
                }

                #submitButton:hover {
                    background: #26358c;
                    transform: translateY(-1px);
                }

                #resetButton {
                    color: #42564a;
                    background: #fff;
                    border-color: #cbd1e7;
                }

                #resetButton:hover {
                    border-color: #9eb4a4;
                    background: #f1f3ff;
                }

                .existing-file {
                    margin: 6px 0 0;
                    color: #587064;
                    font-size: 11px;
                }

                .existing-file a {
                    color: var(--policy-blue);
                    font-weight: 600;
                    text-decoration: underline;
                }

                .existing-file a[aria-disabled="true"] {
                    cursor: wait;
                    text-decoration: none;
                }

                button:disabled {
                    opacity: 0.6;
                    cursor: not-allowed;
                }

                .message {
                    display: none;
                    grid-column: 1 / -1;
                    margin: 0;
                    padding: 13px 15px;
                    border: 1px solid transparent;
                    border-radius: 6px;
                    font-size: 14px;
                    line-height: 1.5;
                }

                .success {
                    display: block;
                    border-color: #b9ddc0;
                    background: #eef0ff;
                    color: #246037;
                }

                .error {
                    display: block;
                    border-color: #f0c2bc;
                    background: #fff3f1;
                    color: #9e3028;
                }

                .info {
                    display: block;
                    border-color: #c4d9ce;
                    background: #edf0ff;
                    color: #33408a;
                }

                .submission-progress {
                    display: flex;
                    grid-column: 1 / -1;
                    align-items: center;
                    gap: 12px;
                    padding: 14px 16px;
                    border: 1px solid #c4d9ce;
                    border-radius: 7px;
                    color: #33408a;
                    background: #edf0ff;
                    font-size: 14px;
                    font-weight: 600;
                }

                .submission-progress[hidden] {
                    display: none;
                }

                .submission-spinner {
                    width: 20px;
                    height: 20px;
                    flex: 0 0 auto;
                    border: 3px solid #c7dfd1;
                    border-top-color: var(--policy-blue);
                    border-radius: 50%;
                    animation: submission-spin 0.8s linear infinite;
                }

                @keyframes submission-spin {
                    to {
                        transform: rotate(360deg);
                    }
                }

                .result-dialog-backdrop {
                    position: fixed;
                    z-index: 10000;
                    inset: 0;
                    display: grid;
                    place-items: center;
                    padding: 20px;
                    background: rgba(15, 27, 21, 0.55);
                }

                .result-dialog-backdrop[hidden] {
                    display: none;
                }

                .result-dialog {
                    width: min(440px, 100%);
                    padding: 30px;
                    border: 1px solid #dce5df;
                    border-radius: 12px;
                    background: #fff;
                    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.24);
                    text-align: center;
                }

                .result-icon {
                    display: grid;
                    width: 48px;
                    height: 48px;
                    margin: 0 auto 14px;
                    place-items: center;
                    border-radius: 50%;
                    color: #166534;
                    background: #dcfce7;
                    font-size: 25px;
                    font-weight: 700;
                }

                .result-dialog.result-error .result-icon {
                    color: #991b1b;
                    background: #fee2e2;
                }

                .result-dialog h2 {
                    margin: 0 0 9px;
                    color: #26327e;
                    font-size: 20px;
                }

                .result-dialog p {
                    margin: 0 0 22px;
                    color: #52645a;
                    font-size: 14px;
                    line-height: 1.55;
                    overflow-wrap: anywhere;
                }

                #result-ok {
                    min-width: 120px;
                    color: #fff;
                    background: var(--policy-blue);
                }

                #result-ok:hover {
                    background: #26358c;
                }

                @media (max-width: 640px) {
                    .policy-upload {
                        margin: 10px auto;
                        border-radius: 9px;
                    }

                    .card-header {
                        align-items: flex-start;
                        padding: 22px 18px;
                    }

                    h1 {
                        font-size: 20px;
                    }

                    .card-content {
                        padding: 22px 18px;
                    }

                    .section-heading {
                        margin-bottom: 19px;
                    }

                    form {
                        grid-template-columns: 1fr;
                        gap: 15px;
                    }

                    .form-flags, .important-date-fields,
                    .annexure-group, .form-actions, .message {
                        grid-column: 1;
                    }

                    .important-date-fields {
                        grid-template-columns: 1fr;
                        gap: 15px;
                    }

                    .form-flags {
                        grid-template-columns: 1fr;
                    }

                    .flags-list {
                        gap: 8px;
                    }

                    .form-actions {
                        flex-direction: column-reverse;
                    }

                    .form-actions button {
                        width: 100%;
                    }
                }
            </style>

            <div class="policy-upload">
                <header class="card-header">
                    <div class="header-copy">
                        <h1>ADD POLICY</h1>
                    </div>
                </header>

                <div class="card-content">
                    <div class="section-heading">
                        <span class="section-number">01</span>
                        <div>
                            <h2>Policy details</h2>
                            <p>Upload the English policy, a Hindi translation, or both. Enter a title for each file.</p>
                        </div>
                    </div>

                    <form id="documentForm" novalidate>
                        <div class="form-group">
                            <label for="englishTitle">
                                <span class="label-text">Title</span>
                            </label>
                            <input type="text" id="englishTitle" maxlength="255" placeholder="Enter document title" />
                        </div>

                        <div class="form-group">
                            <label for="englishFile">
                                <span class="label-text">English File</span>
                            </label>
                            <div class="file-picker">
                                <input type="file" id="englishFile"
                                    aria-label="English file"
                                    accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg" />
                                <label class="file-picker-button"
                                    for="englishFile">Choose File</label>
                                <span id="englishFileName"
                                    class="file-picker-name"
                                    aria-live="polite">No file chosen</span>
                                <div id="englishExistingFile"
                                    class="existing-file" hidden></div>
                            </div>
                            <small class="field-hint">PDF, DOC, DOCX, XLS, XLSX or JPG · Max 10 MB</small>
                        </div>

                        <div class="form-group">
                            <label for="hindiTitle">Hindi Title</label>
                            <input type="text" id="hindiTitle" maxlength="255" placeholder="Enter document title" />
                        </div>

                        <div class="form-group">
                            <label for="hindiFile">Hindi File</label>
                            <div class="file-picker">
                                <input type="file" id="hindiFile"
                                    aria-label="Hindi file"
                                    accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg" />
                                <label class="file-picker-button"
                                    for="hindiFile">Choose File</label>
                                <span id="hindiFileName"
                                    class="file-picker-name"
                                    aria-live="polite">No file chosen</span>
                                <div id="hindiExistingFile"
                                    class="existing-file" hidden></div>
                            </div>
                            <small class="field-hint">PDF, DOC, DOCX, XLS, XLSX or JPG · Max 10 MB</small>
                        </div>

                        <div class="form-group">
                            <label for="policyNo">Policy No</label>
                            <input type="text" id="policyNo" readonly placeholder="Generated after department selection" />
                            <input type="hidden" id="year" />
                        </div>

                        <div class="form-group">
                            <label for="department">
                                <span class="label-text">Department <span class="required">*</span></span>
                            </label>
                            <select id="department" required>
                                <option value="">Loading departments...</option>
                            </select>
                        </div>

                        <div class="form-group">
                            <label for="departmentReferenceNumber">
                                <span class="label-text">Department Reference No <span class="required">*</span></span>
                            </label>
                            <input type="text" id="departmentReferenceNumber" maxlength="100" placeholder="Enter reference number" required />
                        </div>

                        <div class="form-group">
                            <label for="policyMenu">Policy Menu</label>
                            <select id="policyMenu">
                                <option value="">Loading policy menus...</option>
                            </select>
                        </div>

                        <div class="form-group">
                            <label for="documentDate">
                                <span class="label-text">Date <span class="required">*</span></span>
                            </label>
                            <input type="text" id="documentDate" inputmode="numeric" placeholder="DD-MM-YYYY" value="${currentDate}" required />
                            <small class="field-hint">Enter date as DD-MM-YYYY</small>
                        </div>

                        <div class="form-group annexure-group">
                            <label for="annexureFiles">
                                Annexure Files (Optional)
                            </label>
                            <input type="file" id="annexureFiles"
                                accept=".pdf,application/pdf" multiple disabled />
                            <small class="annexure-folder-message"
                                id="annexure-folder-message" aria-live="polite">
                                Select a department to load its Annexure Files folder.
                            </small>
                            <div class="annexure-files-list"
                                id="annexure-existing-list"></div>
                            <div class="annexure-files-list"
                                id="annexure-selected-list" aria-live="polite"></div>
                        </div>

                        <div class="form-flags">
                            <div>
                                <p class="flags-heading">Distribution options</p>
                                <p class="flags-description">Choose any additional handling required for this policy.</p>
                            </div>
                            <div class="flags-list">
                                <label class="flag-option"><input type="checkbox" id="sendSms" checked /> SMS</label>
                                <label class="flag-option"><input type="checkbox" id="isNew" /> New</label>
                                <label class="flag-option"><input type="checkbox" id="important" /> Important</label>
                            </div>
                        </div>

                        <div class="important-date-fields" id="important-date-fields"
                            hidden>
                            <div class="form-group">
                                <label for="importantFromDate">
                                    Important From Date
                                </label>
                                <input type="date" id="importantFromDate"
                                    disabled aria-describedby="important-from-hint" />
                                <small class="field-hint" id="important-from-hint">
                                    Set automatically to today.
                                </small>
                            </div>
                            <div class="form-group">
                                <label for="importantToDate">
                                    Important To Date <span class="required">*</span>
                                </label>
                                <input type="date" id="importantToDate"
                                    aria-describedby="important-to-hint" />
                                <small class="field-hint" id="important-to-hint">
                                    Choose today or a future date.
                                </small>
                            </div>
                        </div>

                        <div class="form-actions">
                            <button type="reset" id="resetButton">Reset</button>
                            <button type="button" id="saveDraftButton">
                                Save and Draft
                            </button>
                            <button type="submit" id="submitButton">
                                Submit
                            </button>
                        </div>

                        <div id="submission-progress" class="submission-progress"
                            role="status" aria-live="polite" hidden>
                            <span class="submission-spinner" aria-hidden="true"></span>
                            <span id="submission-progress-text"></span>
                        </div>

                        <div id="message" class="message" role="status" aria-live="polite"></div>
                    </form>
                </div>
            </div>

            <div id="result-dialog-backdrop" class="result-dialog-backdrop"
                hidden>
                <section id="result-dialog" class="result-dialog"
                    role="alertdialog" aria-modal="true"
                    aria-labelledby="result-title"
                    aria-describedby="result-message">
                    <div id="result-icon" class="result-icon"
                        aria-hidden="true">✓</div>
                    <h2 id="result-title"></h2>
                    <p id="result-message"></p>
                    <button id="result-ok" type="button">OK</button>
                </section>
            </div>
        `;
    }

    // Helper to access elements inside Shadow DOM
    getElement(selector) {
        return this.shadowRoot.querySelector(selector);
    }

    attachEvents() {

        this.getElement("#department")
            .addEventListener("change", () => {
                this.handleDepartmentChange();
            });

        this.getElement("#policyMenu")
            .addEventListener("change", () => {
                this.selectedPolicyMenu =
                    this.getSelectedPolicyMenu();
            });

        for (const language of ["English", "Hindi"]) {
            const prefix = language.toLowerCase();

            this.getElement(`#${prefix}File`)
                .addEventListener("change", () => {
                    this.updateFilePicker(language);
                });
        }

        this.getElement("#annexureFiles")
            .addEventListener("change", (event) => {
                this.handleAnnexureSelection(event.target.files);
            });

        this.getElement("#annexure-selected-list")
            .addEventListener("click", (event) => {
                const button = event.target.closest(
                    "button[data-remove-annexure-index]"
                );

                if (!button) {
                    return;
                }

                this.annexureFiles.splice(
                    Number(button.dataset.removeAnnexureIndex),
                    1
                );
                this.renderAnnexureSelection();
            });

        this.getElement("#annexure-existing-list")
            .addEventListener("click", (event) => {
                const button = event.target.closest(
                    "button[data-remove-existing-annexure-index]"
                );

                if (!button) {
                    return;
                }

                const [removed] = this.existingAnnexureFiles.splice(
                    Number(button.dataset.removeExistingAnnexureIndex),
                    1
                );

                if (removed) {
                    this.removedAnnexureFiles.push(removed);
                }

                this.renderAnnexureSelection();
            });

        this.getElement("#documentForm")
            .addEventListener("submit", (event) => {
                event.preventDefault();
                this.uploadDocuments("Submitted");
            });

        this.getElement("#saveDraftButton")
            .addEventListener("click", () => {
                this.uploadDocuments("Draft");
            });

        this.getElement("#documentForm").addEventListener(
            "change",
            (event) => {
                if (event.target.id === "important") {
                    this.toggleImportantDates(event.target.checked);
                }
            }
        );

        this.getElement("#result-ok")
            .addEventListener("click", () => {
                this.closeResultDialog();
            });

        this.getElement("#documentForm")
            .addEventListener("reset", () => {
                this.requestSequence++;
                this.details = null;
                this.selectedPolicyMenu = null;
                this.clearMessage();

                window.setTimeout(() => {
                    if (!this.isConnected) {
                        return;
                    }

                    for (const language of ["English", "Hindi"]) {
                        this.updateFilePicker(language);
                    }

                    this.getElement("#annexureFiles").value = "";
                    this.annexureFiles = [];
                    this.removedAnnexureFiles = [];
                    this.renderAnnexureSelection();

                    this.toggleImportantDates(
                        this.getElement("#important").checked,
                        true
                    );
                }, 0);
            });
    }

    getAuthHeaders() {

        const headers = {};

        if (window.Liferay && Liferay.authToken) {
            headers["x-csrf-token"] = Liferay.authToken;
        }

        return headers;
    }

    fetchWithAuth(url, options) {

        const liferay = window.Liferay;

        if (liferay && liferay.Util &&
            typeof liferay.Util.fetch === "function") {

            return liferay.Util.fetch(url, options);
        }

        return window.fetch(url, options);
    }

    getSelectedDepartment() {

        const departmentId =
            this.getElement("#department").value;

        return this.departments.find(
            (department) => department.id === departmentId
        ) || null;
    }

    getSelectedPolicyMenu() {

        const entryId =
            this.getElement("#policyMenu").value;

        return this.policyMenus.find(
            (policyMenu) => policyMenu.entryId === entryId
        ) || null;
    }

    async handleDepartmentChange() {
        if (this.draftRecord) {
            const department = this.getSelectedDepartment();

            this.details = department ? {
                success: true,
                department: department.name,
                year: this.draftRecord.financialYear,
                policyNo: this.draftRecord.policyNumber
            } : null;

            if (department) {
                this.getElement("#policyNo").value =
                    String(this.draftRecord.policyNumber || "");
                this.getElement("#year").value =
                    String(this.draftRecord.financialYear || "");
                this.annexureFiles = [];
                await this.loadAnnexureFolders();
            }
            else {
                this.annexureFolders = [];
                this.renderAnnexureSelection(
                    'Select a department to load its "Annexure Files" folder.'
                );
            }

            return;
        }

        const detailsLoaded = await this.loadPolicyDetails();

        this.annexureFiles = [];

        if (detailsLoaded) {
            await this.loadAnnexureFolders();
        }
        else {
            this.annexureFolders = [];
            this.renderAnnexureSelection(
                'Select a department to load its "Annexure Files" folder.'
            );
        }
    }

    getExistingFileMetadata(language) {
        if (!this.draftRecord) {
            return null;
        }

        const prefix = language.toLowerCase();
        const fileEntryId = Number(
            this.draftRecord[`${prefix}FileEntryID`]
        );

        if (!Number.isSafeInteger(fileEntryId) || fileEntryId <= 0) {
            return null;
        }

        return {
            fileEntryId,
            fileUuid: String(
                this.draftRecord[`${prefix}FileUUID`] || ""
            ),
            filePath: String(
                this.draftRecord[`${prefix}FilePath`] || ""
            )
        };
    }

    async getExistingFileURL(fileEntryId) {
        const url = new URL(
            `/o/document-upload/policy/documents/${encodeURIComponent(fileEntryId)}`,
            window.location.origin
        );
        const response = await this.fetchWithAuth(
            url.toString(),
            {
                method: "GET",
                credentials: "same-origin",
                headers: {
                    ...this.getAuthHeaders(),
                    "Accept": "application/json"
                }
            }
        );
        let document;

        try {
            document = await response.json();
        }
        catch (error) {
            throw new Error(
                "Liferay Documents API returned invalid JSON."
            );
        }

        if (!response.ok) {
            throw new Error(
                document.message ||
                `Liferay Documents API returned HTTP ${response.status}.`
            );
        }

        const contentURL = new URL(
            String(document.contentUrl || ""),
            window.location.origin
        );

        if (!document.contentUrl ||
            contentURL.origin !== window.location.origin) {

            throw new Error(
                "Liferay did not return a valid same-portal document URL."
            );
        }

        return contentURL.toString();
    }

    showExistingFile(language, metadata, fileName) {
        const prefix = language.toLowerCase();
        const fileInfo = this.getElement(
            `#${prefix}ExistingFile`
        );

        fileInfo.replaceChildren();
        fileInfo.dataset.hasFile = "true";

        if (metadata) {
            const link = document.createElement("a");
            const existingFileName =
                fileName || `Open ${language} file`;

            link.textContent = existingFileName;
            link.setAttribute("aria-disabled", "true");
            link.title = "Loading saved document link";
            fileInfo.appendChild(link);

            this.getExistingFileURL(metadata.fileEntryId)
                .then((url) => {
                    link.href = url;
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                    link.removeAttribute("aria-disabled");
                    link.title = `Open current ${language} document`;
                })
                .catch((error) => {
                    link.textContent =
                        `${existingFileName} (link unavailable)`;
                    link.title =
                        "The existing file is retained but its preview link could not be loaded.";
                    console.error(
                        `Unable to load current ${language} policy document.`,
                        error
                    );
                });
        }
        else {
            fileInfo.textContent = fileName || "Saved document";
        }

        fileInfo.hidden = false;
        this.updateFilePicker(language);
    }

    updateFilePicker(language) {
        const prefix = language.toLowerCase();
        const input = this.getElement(`#${prefix}File`);
        const fileName = this.getElement(`#${prefix}FileName`);
        const existingFile = this.getElement(
            `#${prefix}ExistingFile`
        );
        const selectedFile = input.files[0];

        if (selectedFile) {
            fileName.textContent = selectedFile.name;
            fileName.hidden = false;
            existingFile.hidden = true;
        }
        else if (existingFile.dataset.hasFile === "true") {
            fileName.hidden = true;
            existingFile.hidden = false;
        }
        else {
            fileName.textContent = "No file chosen";
            fileName.hidden = false;
            existingFile.hidden = true;
        }
    }

    getPolicyFileLocation(filePath, fallbackDepartment, fallbackYear) {
        const segments = String(filePath || "")
            .split("/")
            .filter(Boolean);
        const policiesIndex = segments.indexOf("Policies");
        const pathYear = policiesIndex >= 0 ?
            segments[policiesIndex + 1] : "";

        return {
            department: fallbackDepartment,
            year: /^\d{4}-\d{2}$/.test(pathYear) ?
                pathYear : fallbackYear
        };
    }

    async populateDraftRecord() {
        const record = this.draftRecord;
        this.removedAnnexureFiles = [];
        const departmentId = String(record.departmentEntryID || "");

        if (!departmentId ||
            !this.departments.some(
                (department) => department.id === departmentId
            )) {

            this.showMessage(
                "This policy's department is no longer available. Contact your administrator.",
                "error"
            );
            return;
        }

        this.getElement("#department").value = departmentId;

        this.details = {
            success: true,
            department: this.departments.find(
                (department) => department.id === departmentId
            ).name,
            year: String(record.financialYear || ""),
            policyNo: String(record.policyNumber || "")
        };

        this.getElement("#policyNo").value =
            String(record.policyNumber || "");
        this.getElement("#year").value =
            String(record.financialYear || "");

        let annexureParseError = "";

        try {
            this.existingAnnexureFiles =
                this.parseAnnexureDetails(record.annexureDetails);
        }
        catch (error) {
            this.existingAnnexureFiles = [];
            annexureParseError =
                `Unable to read this policy's Annexure Details: ${error.message}`;
        }

        await this.loadAnnexureFolders();

        if (annexureParseError) {
            this.renderAnnexureSelection(
                annexureParseError,
                true
            );
        }

        this.getElement("#departmentReferenceNumber").value =
            String(record.departmentReferenceNumber || "");
        this.getElement("#policyMenu").value =
            String(record.policyMenuEntryID || "");
        this.selectedPolicyMenu =
            this.getSelectedPolicyMenu();
        this.getElement("#englishTitle").value =
            String(record.englishTitle || "");
        this.getElement("#hindiTitle").value =
            String(record.hindiTitle || "");
        this.getElement("#sendSms").checked =
            this.isEnabled(record.sendSMS);
        this.getElement("#isNew").checked =
            this.isEnabled(record.new);
        const isImportant = this.isEnabled(record.important);

        this.getElement("#important").checked = isImportant;
        this.getElement("#importantFromDate").value =
            this.normalizeObjectDate(record.importantFromDate);
        this.getElement("#importantToDate").value =
            this.normalizeObjectDate(record.importantToDate);
        this.toggleImportantDates(
            isImportant,
            true
        );

        const dateMatch = String(record.policyDate || "")
            .match(/^(\d{4})-(\d{2})-(\d{2})/);

        if (dateMatch) {
            this.getElement("#documentDate").value =
                `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;
        }

        for (const language of ["English", "Hindi"]) {
            const metadata = this.getExistingFileMetadata(language);
            const prefix = language.toLowerCase();
            const fileName = String(
                record[`${prefix}FilePath`] || ""
            ).split("/").pop();

            if (!metadata && !fileName) {
                continue;
            }

            this.showExistingFile(language, metadata, fileName);
        }

        const isDraft =
            this.getRecordStatus(record) === "draft";

        this.shadowRoot.querySelector(".card-header h1").textContent =
            isDraft ? "Edit Draft Policy" : "Edit Policy";
        this.getElement("#saveDraftButton").textContent =
            isDraft ? "Update Draft" : "Save as Draft";
        this.getElement("#resetButton").hidden = true;
    }

    async loadDepartments() {

        const select = this.getElement("#department");

        select.disabled = true;
        select.innerHTML = "<option value=\"\">Loading departments...</option>";
        this.showMessage("Loading departments...", "info");

        try {

            const departments = [];
            let page = 1;
            let lastPage = 1;

            do {

                const url = new URL(
                    "/o/document-upload/policy/objects/departments",
                    window.location.origin
                );

                url.searchParams.set("page", String(page));
                url.searchParams.set("pageSize", "100");

                const response = await this.fetchWithAuth(
                    url.toString(),
                    {
                        method: "GET",
                        credentials: "same-origin",
                        headers: {
                            ...this.getAuthHeaders(),
                            "Accept": "application/json"
                        }
                    }
                );

                const responseText = await response.text();
                let result;

                try {
                    result = JSON.parse(responseText);
                } catch (error) {
                    throw new Error(
                        "Department API returned an invalid response."
                    );
                }

                if (!response.ok) {
                    throw new Error(
                        result.message ||
                        "Unable to retrieve departments."
                    );
                }

                if (!Array.isArray(result.items)) {
                    throw new Error(
                        "Department API response is missing its items list."
                    );
                }

                for (const entry of result.items) {

                    const id = entry && entry.id != null ?
                        String(entry.id).trim() : "";

                    const departmentId = entry &&
                        entry.departmentID != null ?
                        String(entry.departmentID).trim() : "";

                    const name = entry &&
                        typeof entry.departmentName === "string" ?
                        entry.departmentName.trim() : "";

                    if (!/^\d+$/.test(id) ||
                        !/^\d+$/.test(departmentId) ||
                        Number(departmentId) <= 0 ||
                        !name) {

                        throw new Error(
                            "A department entry is missing its id, departmentID, or departmentName."
                        );
                    }

                    departments.push({
                        id,
                        departmentId,
                        name
                    });
                }

                lastPage = Number(result.lastPage);

                if (!Number.isInteger(lastPage) || lastPage < 0) {
                    throw new Error(
                        "Department API response has an invalid lastPage value."
                    );
                }

                page++;

            } while (page <= lastPage);

            if (departments.length === 0) {
                throw new Error(
                    "No departments were found in the department master."
                );
            }

            departments.sort(
                (left, right) =>
                    left.name.localeCompare(right.name)
            );

            this.departments = departments;

            select.innerHTML =
                "<option value=\"\">Select department</option>";

            for (const department of departments) {

                const option = document.createElement("option");

                option.value = department.id;
                option.textContent = department.name;

                select.appendChild(option);
            }

            select.disabled = false;
            this.clearMessage();

        } catch (error) {

            this.departments = [];

            select.innerHTML =
                "<option value=\"\">Departments unavailable</option>";

            select.disabled = true;

            this.showMessage(
                "Unable to load departments: " + error.message,
                "error"
            );
        }
    }

    async loadPolicyMenus() {

        const select = this.getElement("#policyMenu");

        select.disabled = true;
        select.innerHTML =
            "<option value=\"\">Loading policy menus...</option>";

        try {

            const policyMenus = [];
            let page = 1;
            let lastPage = 1;

            do {

                const url = new URL(
                    "/o/document-upload/policy/objects/menus",
                    window.location.origin
                );

                url.searchParams.set("page", String(page));
                url.searchParams.set("pageSize", "100");

                const response = await this.fetchWithAuth(
                    url.toString(),
                    {
                        method: "GET",
                        credentials: "same-origin",
                        headers: {
                            ...this.getAuthHeaders(),
                            "Accept": "application/json"
                        }
                    }
                );

                const responseText = await response.text();
                let result;

                try {
                    result = JSON.parse(responseText);
                } catch (error) {
                    throw new Error(
                        "Policy menu API returned an invalid response."
                    );
                }

                if (!response.ok) {
                    throw new Error(
                        result.message ||
                        "Unable to retrieve policy menus."
                    );
                }

                if (!Array.isArray(result.items)) {
                    throw new Error(
                        "Policy menu API response is missing its items list."
                    );
                }

                for (const entry of result.items) {

                    const entryId = entry && entry.id != null ?
                        String(entry.id).trim() : "";

                    const policyIdValue = entry &&
                        (entry.policyId ?? entry.circularId);
                    const policyId = policyIdValue != null ?
                        String(policyIdValue).trim() : "";

                    const policyNameValue = entry &&
                        (entry.policyName || entry.circularName);
                    const name = typeof policyNameValue === "string" ?
                        policyNameValue.trim() : "";

                    if (!/^\d+$/.test(entryId) ||
                        !/^\d+$/.test(policyId) ||
                        Number(policyId) <= 0 ||
                        !name) {

                        throw new Error(
                            "A policy menu entry is missing its id, policyId, or policyName."
                        );
                    }

                    policyMenus.push({
                        entryId,
                        policyId,
                        name
                    });
                }

                lastPage = Number(result.lastPage);

                if (!Number.isInteger(lastPage) || lastPage < 0) {
                    throw new Error(
                        "Policy menu API response has an invalid lastPage value."
                    );
                }

                page++;

            } while (page <= lastPage);

            if (policyMenus.length === 0) {
                throw new Error(
                    "No policy menus were found in the policy menu master."
                );
            }

            policyMenus.sort(
                (left, right) =>
                    left.name.localeCompare(right.name)
            );

            this.policyMenus = policyMenus;

            select.innerHTML =
                "<option value=\"\">Select menu</option>";

            for (const policyMenu of policyMenus) {

                const option = document.createElement("option");

                option.value = policyMenu.entryId;
                option.dataset.policyId = policyMenu.policyId;
                option.textContent = policyMenu.name;

                select.appendChild(option);
            }

            select.disabled = false;

        } catch (error) {

            this.policyMenus = [];
            this.selectedPolicyMenu = null;

            select.innerHTML =
                "<option value=\"\">Policy menus unavailable</option>";

            select.disabled = true;

            this.showMessage(
                "Unable to load policy menus: " + error.message,
                "error"
            );
        }
    }

    showMessage(message, type) {

        if (this.messageTimeout) {
            window.clearTimeout(this.messageTimeout);
            this.messageTimeout = null;
        }

        const messageElement = this.getElement("#message");

        messageElement.textContent = message;
        messageElement.className = "message " + type;

        if (type === "success") {
            this.messageTimeout = window.setTimeout(() => {
                this.clearMessage();
            }, 3500);
        }
    }

    clearMessage() {

        if (this.messageTimeout) {
            window.clearTimeout(this.messageTimeout);
            this.messageTimeout = null;
        }

        const messageElement = this.getElement("#message");

        messageElement.textContent = "";
        messageElement.className = "message";
    }

    setSubmissionProgress(message) {

        this.getElement("#submission-progress-text").textContent = message;
        this.getElement("#submission-progress").hidden = false;
        this.clearMessage();
    }

    clearSubmissionProgress() {

        this.getElement("#submission-progress").hidden = true;
        this.getElement("#submission-progress-text").textContent = "";
    }

    showResultDialog(message, type) {

        const dialog = this.getElement("#result-dialog");
        const isSuccess = type === "success";

        dialog.className = "result-dialog result-" + type;
        this.getElement("#result-icon").textContent =
            isSuccess ? "✓" : "!";
        this.getElement("#result-title").textContent =
            isSuccess ?
                this.draftRecord ?
                    "Policy Updated Successfully" :
                this.lastSavedStatus === "Draft" ?
                    "Draft Saved Successfully" :
                    "Policy Added Successfully" :
                this.draftRecord ?
                    "Unable to Update Policy" :
                    "Unable to Add Policy";
        this.getElement("#result-message").textContent = message;
        this.getElement("#result-dialog-backdrop").hidden = false;
        this.getElement("#result-ok").focus();
    }

    closeResultDialog() {

        this.getElement("#result-dialog-backdrop").hidden = true;
        this.getElement("#submitButton").focus();
    }

    async parseResponse(response) {

        const responseText = await response.text();

        let result;

        try {
            result = JSON.parse(responseText);
        } catch (error) {
            throw new Error(
                "Server returned an invalid response. Check the API URL and server logs."
            );
        }

        if (!response.ok || !result.success) {
            throw new Error(
                result.message || "Request failed."
            );
        }

        return result;
    }

    async getNextPolicyNumber(year) {

        const entries = [];
        let page = 1;
        let lastPage = 1;

        do {
            const url = new URL(
                this.policyObjectURL,
                window.location.origin
            );

            url.searchParams.set("page", String(page));
            url.searchParams.set("pageSize", "100");

            const response = await this.fetchWithAuth(
                url.toString(),
                {
                    method: "GET",
                    credentials: "same-origin",
                    headers: {
                        ...this.getAuthHeaders(),
                        "Accept": "application/json"
                    }
                }
            );

            const responseText = await response.text();
            let result;

            try {
                result = JSON.parse(responseText);
            } catch (error) {
                throw new Error(
                    "Policy Data Object API returned invalid JSON."
                );
            }

            if (!response.ok) {
                throw new Error(
                    result.title ||
                    result.message ||
                    result.detail ||
                    "Unable to load existing policy entries."
                );
            }

            if (!Array.isArray(result.items)) {
                throw new Error(
                    "Policy Data Object response has no items list."
                );
            }

            entries.push(...result.items);
            lastPage = Number(result.lastPage);

            if (!Number.isInteger(lastPage) || lastPage < 0) {
                throw new Error(
                    "Policy Data Object response has an invalid lastPage."
                );
            }

            page++;
        }
        while (page <= lastPage);

        const highestNumber = entries.reduce((highest, entry) => {
            const match = String(
                entry && entry.policyNumber != null ?
                    entry.policyNumber : ""
            ).trim().match(/^(\d+)\s*\/\s*(\d{4}-\d{2})$/);

            if (!match || match[2] !== year) {
                return highest;
            }

            return Math.max(highest, Number(match[1]));
        }, 0);

        return `${highestNumber + 1}/${year}`;
    }

    async loadAnnexureFolders() {
        const department = this.getSelectedDepartment();

        if (!department) {
            this.annexureFolders = [];
            this.renderAnnexureSelection(
                'Select a department to load its "Annexure Files" folder.'
            );
            return;
        }

        const url = new URL(
            `${this.apiBaseURL}/policy/annexure-folders`,
            window.location.origin
        );

        url.searchParams.set("department", department.name);
        url.searchParams.set(
            "year",
            this.getElement("#year").value
        );

        try {
            const response = await this.fetchWithAuth(
                url.toString(),
                {
                    method: "GET",
                    credentials: "same-origin",
                    headers: {
                        ...this.getAuthHeaders(),
                        "Accept": "application/json"
                    }
                }
            );
            const result = await this.parseResponse(response);

            if (!Array.isArray(result.folders)) {
                throw new Error(
                    'Annexure folder API response has no "Annexure Files" folder list.'
                );
            }

            this.annexureFolders = result.folders.filter(
                (folder) =>
                    folder && typeof folder.name === "string" &&
                    folder.name.trim() === "Annexure Files"
            );
            this.renderAnnexureSelection();
        }
        catch (error) {
            this.annexureFolders = [];
            this.renderAnnexureSelection(
                `Unable to load the Annexure Files folder: ${error.message}`,
                true
            );
        }
    }

    getAnnexureReplacement(index) {
        return this.removedAnnexureFiles[index] || null;
    }

    getNextAnnexureLabel(annexureDetails) {
        const existingLabels = new Set(
            annexureDetails.map((annexure) => annexure.name)
        );
        let index = 1;

        while (existingLabels.has(`Annexure ${index}`)) {
            index++;
        }

        return `Annexure ${index}`;
    }

    renderAnnexureSelection(message = null, isError = false) {
        const fileInput = this.getElement("#annexureFiles");
        const existingList =
            this.getElement("#annexure-existing-list");
        const selectedList =
            this.getElement("#annexure-selected-list");
        const messageElement =
            this.getElement("#annexure-folder-message");

        fileInput.disabled =
            this.annexureFolders.length === 0;
        existingList.replaceChildren();
        selectedList.replaceChildren();

        if (message) {
            messageElement.textContent = message;
        }
        else if (!this.annexureFolders.length) {
            messageElement.textContent =
                'The "Annexure Files" folder is not configured for this department and financial year. Annexure files are optional.';
        }
        else {
            messageElement.textContent =
                'Files will be saved in the "Annexure Files" folder. You can select multiple PDF files (up to 10 MB each).';
        }

        messageElement.classList.toggle(
            "annexure-folder-message-error",
            Boolean(isError)
        );

        this.existingAnnexureFiles.forEach((annexure, index) => {
            existingList.appendChild(
                this.createAnnexureFileRow(
                    annexure.name,
                    annexure.fileName || annexure.url,
                    null,
                    annexure,
                    index
                )
            );
        });

        this.annexureFiles.forEach((file, index) => {
            selectedList.appendChild(
                this.createAnnexureFileRow(
                    this.annexureFolders[0] ?
                        this.annexureFolders[0].name :
                        "Annexure Files",
                    file.name,
                    index
                )
            );
        });
    }

    createAnnexureFileRow(
        folderName,
        fileName,
        removeIndex,
        annexure = null,
        existingIndex = null
    ) {
        const row = document.createElement("div");
        const info = document.createElement("span");
        const folder = document.createElement("span");

        row.className = "annexure-file-row";
        info.className = "annexure-file-info";
        folder.className = "annexure-file-folder";
        folder.textContent = `${folderName}:`;
        info.appendChild(folder);

        if (annexure && annexure.fileEntryId) {
            const link = document.createElement("a");

            link.textContent = fileName || "Open Annexure PDF";
            link.setAttribute("aria-disabled", "true");
            info.appendChild(link);

            this.getExistingFileURL(annexure.fileEntryId)
                .then((url) => {
                    link.href = url;
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                    link.removeAttribute("aria-disabled");
                })
                .catch((error) => {
                    link.textContent =
                        `${fileName || "Annexure PDF"} (link unavailable)`;
                    console.error(
                        `Unable to load ${folderName} file link.`,
                        error
                    );
                });
        }
        else {
            info.appendChild(document.createTextNode(fileName || ""));
        }

        row.appendChild(info);

        if (removeIndex !== null || existingIndex !== null) {
            const removeButton = document.createElement("button");

            removeButton.className = "annexure-remove";
            removeButton.type = "button";
            if (existingIndex !== null) {
                removeButton.dataset.removeExistingAnnexureIndex =
                    String(existingIndex);
            }
            else {
                removeButton.dataset.removeAnnexureIndex =
                    String(removeIndex);
            }
            removeButton.setAttribute(
                "aria-label",
                `Remove ${folderName} ${fileName}`
            );
            removeButton.textContent = "×";
            row.appendChild(removeButton);
        }

        return row;
    }

    handleAnnexureSelection(fileList) {
        const selectedFiles = Array.from(fileList || []);
        const mergedFiles = [...this.annexureFiles];

        for (const file of selectedFiles) {
            if (!this.isValidAnnexureFile(file)) {
                this.getElement("#annexureFiles").value = "";
                this.renderAnnexureSelection(
                    "Select PDF files only. Each annexure must be 10 MB or smaller.",
                    true
                );
                return;
            }

            const alreadySelected = mergedFiles.some(
                (selected) =>
                    selected.name === file.name &&
                    selected.size === file.size &&
                    selected.lastModified === file.lastModified
            );

            if (!alreadySelected) {
                mergedFiles.push(file);
            }
        }

        this.getElement("#annexureFiles").value = "";

        this.annexureFiles = mergedFiles;
        this.renderAnnexureSelection();
    }

    isValidAnnexureFile(file) {
        return file.name.toLowerCase().endsWith(".pdf") &&
            file.size > 0 &&
            file.size <= 10 * 1024 * 1024;
    }

    parseAnnexureDetails(value) {
        if (value == null || value === "") {
            return [];
        }

        const details = typeof value === "string" ?
            JSON.parse(value) : value;

        if (!Array.isArray(details)) {
            throw new Error(
                "Annexure Details must contain a JSON array."
            );
        }

        return details.filter(
            (annexure) =>
                annexure && typeof annexure.name === "string" &&
                annexure.fileEntryId
        );
    }

    // GET /o/document-upload/policy/details
    async loadPolicyDetails(quiet = false) {

        const selectedDepartment = this.getSelectedDepartment();

        const department = selectedDepartment ?
            selectedDepartment.name : "";

        const sequence = ++this.requestSequence;

        this.details = null;

        this.getElement("#year").value = "";
        this.getElement("#policyNo").value = "";

        this.clearMessage();

        if (!department) {
            return false;
        }

        try {

            if (!quiet) {
                this.showMessage(
                    "Loading policy details...",
                    "info"
                );
            }

            const url = new URL(
                `${this.apiBaseURL}/policy/details`,
                window.location.origin
            );

            url.searchParams.set("department", department);

            const response = await this.fetchWithAuth(url.toString(), {
                method: "GET",
                credentials: "same-origin",
                headers: {
                    ...this.getAuthHeaders(),
                    "Accept": "application/json"
                }
            });

            const result = await this.parseResponse(response);

            if (sequence !== this.requestSequence) {
                return false;
            }

            const policyNo = await this.getNextPolicyNumber(result.year);

            if (sequence !== this.requestSequence) {
                return false;
            }

            this.details = {
                ...result,
                policyNo
            };

            this.getElement("#year").value =
                result.year || "";

            this.getElement("#policyNo").value =
                policyNo;

            if (quiet) {
                this.clearMessage();
            } else {
                this.showMessage(
                    "Policy details loaded successfully.",
                    "success"
                );
            }

            return true;

        } catch (error) {

            if (sequence !== this.requestSequence) {
                return false;
            }

            this.details = null;

            if (quiet) {
                console.error(
                    "Unable to refresh the next policy number.",
                    error
                );
            } else {
                this.showMessage(
                    error.message,
                    "error"
                );
            }

            return false;
        }
    }

    validateFile(file, language) {

        if (!file) {
            throw new Error(
                `Please select the ${language} document.`
            );
        }

        const allowedExtensions = [
            "pdf", "doc", "docx", "xls", "xlsx", "jpg", "jpeg"
        ];

        const extension = file.name
            .split(".")
            .pop()
            .toLowerCase();

        if (!allowedExtensions.includes(extension)) {
            throw new Error(
                `${language}: Unsupported file format.`
            );
        }

        const maxSize = 10 * 1024 * 1024;

        if (file.size === 0) {
            throw new Error(
                `${language}: The selected file is empty.`
            );
        }

        if (file.size > maxSize) {
            throw new Error(
                `${language}: File size must not exceed 10 MB.`
            );
        }

        if (file.name.length > 255 ||
            file.name.includes("/") ||
            file.name.includes("\\")) {

            throw new Error(
                `${language}: Invalid file name.`
            );
        }
    }

    isValidDate(value) {

        const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value);

        if (!match) {
            return false;
        }

        const day = Number(match[1]);
        const month = Number(match[2]);
        const year = Number(match[3]);

        const leapYear = year % 4 === 0 &&
            (year % 100 !== 0 || year % 400 === 0);

        const daysInMonth = [
            31, leapYear ? 29 : 28, 31, 30, 31, 30,
            31, 31, 30, 31, 30, 31
        ][month - 1];

        return month >= 1 && month <= 12 &&
            day >= 1 && day <= daysInMonth;
    }

    formatDateForApi(value) {

        const [day, month, year] = value.split("-");

        return `${year}-${month}-${day}`;
    }

    isValidISODate(value) {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

        if (!match) {
            return false;
        }

        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const date = new Date(Date.UTC(year, month - 1, day));

        return date.getUTCFullYear() === year &&
            date.getUTCMonth() === month - 1 &&
            date.getUTCDate() === day;
    }

    // Extract uploaded file details from the Java upload API response.
    getUploadedFileMetadata(result, language) {

        if (!result || typeof result !== "object") {
            throw new Error(
                `${language}: Upload API did not return file details.`
            );
        }

        const fileEntryId =
            result.fileEntryId ??
            result.fileEntryID ??
            result.fileId ??
            result.fileEntry?.fileEntryId ??
            result.fileEntry?.id;

        const fileUuid =
            result.fileUuid ??
            result.fileUUID ??
            result.uuid ??
            result.fileEntry?.uuid ??
            "";

        const filePath =
            result.filePath ??
            result.path ??
            result.fileEntry?.filePath ??
            result.fileEntry?.url ??
            "";

        const numericFileEntryId = Number(fileEntryId);

        if (!Number.isSafeInteger(numericFileEntryId) ||
            numericFileEntryId <= 0) {

            throw new Error(
                `${language}: Upload succeeded, but the response did not contain a valid fileEntryId. Check the Java upload API response.`
            );
        }

        return {
            fileEntryId: numericFileEntryId,
            fileUuid: String(fileUuid),
            filePath: String(filePath)
        };
    }

    // POST /o/document-upload/policy/upload
    // One raw binary file per request.
    async uploadSingleDocument(
        language,
        file,
        title,
        isDraft,
        replaceFileEntryId
    ) {

        const selectedDepartment = this.getSelectedDepartment();

        if (!selectedDepartment) {
            throw new Error("Select a valid department.");
        }

        const department = selectedDepartment.name;

        const year =
            this.getElement("#year").value;

        const policyNo =
            this.getElement("#policyNo").value;

        const departmentReferenceNumber =
            this.getElement("#departmentReferenceNumber")
                .value.trim();

        const documentDate =
            this.getElement("#documentDate").value;

        const flags = {
            sendSms: this.getElement("#sendSms").checked,
            isNew: this.getElement("#isNew").checked,
            important: this.getElement("#important").checked
        };

        const params = new URLSearchParams();

        params.set("department", department);
        params.set("year", year);
        params.set("language", language);

        params.set(
            "departmentReferenceNumber",
            departmentReferenceNumber
        );

        params.set(
            "documentDate",
            this.formatDateForApi(documentDate)
        );

        params.set("circularNo", policyNo);
        params.set("sendSms", String(flags.sendSms));
        params.set("isNew", String(flags.isNew));
        params.set("important", String(flags.important));
        params.set("isDraft", String(isDraft));

        if (replaceFileEntryId) {
            params.set(
                "replaceFileEntryId",
                String(replaceFileEntryId)
            );

            const existing = this.getExistingFileMetadata(language);
            const sourceLocation = this.getPolicyFileLocation(
                existing ? existing.filePath : "",
                department,
                year
            );

            params.set(
                "sourceDepartment",
                String(sourceLocation.department || department)
            );
            params.set(
                "sourceYear",
                String(sourceLocation.year || year)
            );
        }

        const url =
            `${this.apiBaseURL}/policy/upload?${params.toString()}`;

        const response = await this.fetchWithAuth(url, {
            method: "POST",
            credentials: "same-origin",
            headers: {
                ...this.getAuthHeaders(),
                "Content-Type": "application/octet-stream",
                "Accept": "application/json",
                "X-File-Name": encodeURIComponent(file.name),
                "X-Document-Title": encodeURIComponent(title.trim())
            },
            body: file
        });

        return await this.parseResponse(response);
    }

    async uploadSingleAnnexure(
        file,
        folderName,
        replacement = null
    ) {
        const department = this.getSelectedDepartment();

        if (!department) {
            throw new Error(
                "Select a department before uploading annexures."
            );
        }

        const url = new URL(
            `${this.apiBaseURL}/policy/annexure-upload`,
            window.location.origin
        );

        url.searchParams.set("department", department.name);
        url.searchParams.set("year", this.getElement("#year").value);
        url.searchParams.set(
            "circularNo",
            this.getElement("#policyNo").value
        );
        url.searchParams.set("folderName", folderName);
        if (replacement) {
            url.searchParams.set(
                "replaceFileEntryId",
                String(replacement.fileEntryId)
            );
            const sourceLocation = this.getPolicyFileLocation(
                replacement.url || replacement.filePath,
                department.name,
                this.getElement("#year").value
            );

            url.searchParams.set(
                "sourceDepartment",
                String(sourceLocation.department || department.name)
            );
            url.searchParams.set(
                "sourceYear",
                String(sourceLocation.year || this.getElement("#year").value)
            );
        }

        const response = await this.fetchWithAuth(
            url.toString(),
            {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    ...this.getAuthHeaders(),
                    "Content-Type": "application/octet-stream",
                    "Accept": "application/json",
                    "X-File-Name": encodeURIComponent(file.name)
                },
                body: file
            }
        );

        return await this.parseResponse(response);
    }

    /*
     * Creates or updates the PSB Policy Data Object record.
     *
     * English and Hindi file uploads are completed before this method
     * is called. Both file details are stored in the same object entry.
     */
    async savePolicyObject(data, entryId = null) {
        const url = entryId ?
            `${this.policyObjectURL}/${encodeURIComponent(entryId)}` :
            this.policyObjectURL;

        const response = await this.fetchWithAuth(
            url,
            {
                method: entryId ? "PUT" : "POST",
                credentials: "same-origin",
                headers: {
                    ...this.getAuthHeaders(),
                    "Content-Type": "application/json",
                    "Accept": "application/json"
                },
                body: JSON.stringify(data)
            }
        );

        const responseText = await response.text();

        let result = {};

        if (responseText) {
            try {
                result = JSON.parse(responseText);
            } catch (error) {
                if (!response.ok) {
                    throw new Error(
                        responseText || "Unable to save Policy Data Object."
                    );
                }

                throw new Error(
                    "Policy Data Object API returned an invalid response."
                );
            }
        }

        if (!response.ok) {

            const errorMessage =
                result.title ||
                result.message ||
                result.detail ||
                result.exception ||
                "Unable to save Policy Data Object. Check Object API permissions and field names.";

            throw new Error(errorMessage);
        }

        return result;
    }

    async moveDraftFile(
        metadata,
        language,
        isDraft,
        targetDepartment
    ) {
        if (!metadata || !metadata.fileEntryId) {
            return metadata;
        }

        const sourceLocation = this.getPolicyFileLocation(
            metadata.filePath,
            this.draftRecord ? this.draftRecord.departmentName :
                targetDepartment,
            this.draftRecord ? this.draftRecord.financialYear :
                this.getElement("#year").value
        );
        const params = new URLSearchParams({
            fileEntryId: String(metadata.fileEntryId),
            language,
            circularNo: String(
                this.draftRecord ?
                    this.draftRecord.policyNumber :
                    this.getElement("#policyNo").value
            ),
            sourceDepartment: String(
                sourceLocation.department || targetDepartment
            ),
            sourceYear: String(sourceLocation.year || ""),
            targetDepartment,
            targetYear: this.getElement("#year").value,
            targetIsDraft: String(isDraft)
        });
        const response = await this.fetchWithAuth(
            `${this.apiBaseURL}/policy/move-file?${params.toString()}`,
            {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    ...this.getAuthHeaders(),
                    "Accept": "application/json"
                }
            }
        );
        const result = await this.parseResponse(response);

        return {
            ...metadata,
            filePath: String(result.filePath || metadata.filePath)
        };
    }

    async updatePolicyDocumentTitle(metadata, language, title) {
        if (!metadata || !metadata.fileEntryId) {
            return;
        }

        const department = this.getSelectedDepartment();

        if (!department) {
            throw new Error(
                "Select a valid department before updating document titles."
            );
        }

        const params = new URLSearchParams({
            fileEntryId: String(metadata.fileEntryId),
            language,
            circularNo: String(
                this.getElement("#policyNo").value
            ),
            department: department.name,
            year: String(this.getElement("#year").value),
            title: String(title).trim()
        });
        const response = await this.fetchWithAuth(
            `${this.apiBaseURL}/policy/update-file-title?${params.toString()}`,
            {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    ...this.getAuthHeaders(),
                    "Accept": "application/json"
                }
            }
        );

        const result = await this.parseResponse(response);

        if (String(result.title || "") !== String(title).trim()) {
            throw new Error(
                `${language} document title was not updated in Documents and Media.`
            );
        }

        return result;
    }

    async deleteDraftFile(metadata, language, sourceDepartment) {
        if (!metadata || !metadata.fileEntryId) {
            return;
        }

        const sourceLocation = this.getPolicyFileLocation(
            metadata.filePath,
            sourceDepartment,
            this.draftRecord ? this.draftRecord.financialYear :
                this.getElement("#year").value
        );
        const params = new URLSearchParams({
            fileEntryId: String(metadata.fileEntryId),
            language,
            circularNo: String(
                this.draftRecord ?
                    this.draftRecord.policyNumber :
                    this.getElement("#policyNo").value
            ),
            department: String(sourceLocation.department || ""),
            year: String(sourceLocation.year || "")
        });
        const response = await this.fetchWithAuth(
            `${this.apiBaseURL}/policy/delete-draft-file?${params.toString()}`,
            {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    ...this.getAuthHeaders(),
                    "Accept": "application/json"
                }
            }
        );

        await this.parseResponse(response);
    }

    async deletePolicyFile(metadata, fileType) {
        if (!metadata || !metadata.fileEntryId) {
            return;
        }

        const department = this.getSelectedDepartment();
        const sourceLocation = this.getPolicyFileLocation(
            metadata.url || metadata.filePath,
            department ? department.name : "",
            this.getElement("#year").value
        );
        const params = new URLSearchParams({
            fileEntryId: String(metadata.fileEntryId),
            circularNo: String(
                this.getElement("#policyNo").value
            ),
            department: String(sourceLocation.department || ""),
            year: String(sourceLocation.year || ""),
            fileType
        });

        if (fileType === "Annexure") {
            const folderName = String(
                metadata.folderName ||
                this.getAnnexureStorageFolder(metadata)
            );

            if (!folderName) {
                throw new Error(
                    "The Annexure storage folder could not be determined."
                );
            }

            params.set("folderName", folderName);
        }
        else {
            params.set("language", fileType);
        }

        const response = await this.fetchWithAuth(
            `${this.apiBaseURL}/policy/delete-file?${params.toString()}`,
            {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    ...this.getAuthHeaders(),
                    "Accept": "application/json"
                }
            }
        );

        await this.parseResponse(response);
    }

    getAnnexureStorageFolder(metadata) {
        const path = String(
            metadata && (metadata.url || metadata.filePath) || ""
        ).split(/[?#]/)[0].replace(/\\/g, "/");
        const segments = path.split("/").filter(Boolean);

        return segments.length > 1 ?
            segments[segments.length - 2] : "";
    }

    async getCurrentUserDetails() {
        const response = await this.fetchWithAuth(
            `${this.apiBaseURL}/policy/current-user`,
            {
                method: "GET",
                credentials: "same-origin",
                headers: {
                    ...this.getAuthHeaders(),
                    "Accept": "application/json"
                }
            }
        );
        const result = await this.parseResponse(response);

        if (!result.screenName) {
            throw new Error(
                "The current user's screen name could not be determined."
            );
        }

        return result;
    }

    async getCurrentUserAuditData() {
        const result = await this.getCurrentUserDetails();

        if (!result.updatedAt) {
            throw new Error(
                "The current user's update time could not be determined."
            );
        }

        return {
            policyUpdatedBy: String(result.screenName),
            policyUpdateDateAndTime: String(result.updatedAt)
        };
    }

    /*
     * Builds the exact payload for PSB Policy Data Object.
     *
     * Object endpoint:
     * /o/document-upload/policy/objects/data
     *
     * Field names below match the configured Object fields.
     */
    buildPolicyObjectPayload(
        englishMetadata,
        hindiMetadata,
        status,
        annexureDetails
    ) {

        const selectedDepartment =
            this.getSelectedDepartment();

        const selectedPolicyMenu =
            this.getSelectedPolicyMenu();

        if (!selectedDepartment) {
            throw new Error("Please select a valid department.");
        }

        const documentDate =
            this.getElement("#documentDate").value;

        const departmentReferenceNumber =
            this.getElement("#departmentReferenceNumber")
                .value.trim();

        const flags = {
            sendSMS: this.getElement("#sendSms").checked,
            isNew: this.getElement("#isNew").checked,
            important: this.getElement("#important").checked
        };
        const importantFromDate = flags.important ?
            this.getElement("#importantFromDate").value : null;
        const importantToDate = flags.important ?
            this.getElement("#importantToDate").value : null;

        /*
         * The Object fields are integer fields.
         * Department entry ID and Policy Menu entry ID are
         * the Liferay Object entry IDs, not their business IDs.
         */
        const departmentEntryID =
            Number(selectedDepartment.id);

        const policyMenuEntryID =
            selectedPolicyMenu ?
                Number(selectedPolicyMenu.entryId) : null;

        if (!Number.isSafeInteger(departmentEntryID) ||
            departmentEntryID <= 0) {

            throw new Error(
                "The selected department has an invalid Object entry ID."
            );
        }

        if (selectedPolicyMenu &&
            (!Number.isSafeInteger(policyMenuEntryID) ||
                policyMenuEntryID <= 0)) {

            throw new Error(
                "The selected Policy Menu has an invalid Object entry ID."
            );
        }

        const payload = {

            // Policy information
            policyDate: this.formatDateForApi(documentDate),

            policyMenuEntryID: policyMenuEntryID,

            policyName: selectedPolicyMenu ?
                selectedPolicyMenu.name : null,

            policyNumber:
                this.getElement("#policyNo").value.trim(),

            policyStatus: status,
            policyAddedBy: this.draftRecord ?
                this.draftRecord.policyAddedBy || null : null,
            importantFromDate: importantFromDate,
            importantToDate: importantToDate,
            annexureDetails: JSON.stringify(annexureDetails),

            // Department information
            departmentEntryID: departmentEntryID,

            departmentID:
                selectedDepartment.departmentId,

            departmentName:
                selectedDepartment.name,

            departmentReferenceNumber:
                departmentReferenceNumber,

            // Financial year returned by the Java details API
            financialYear:
                this.getElement("#year").value,

            // English file details
            englishTitle: englishMetadata ?
                this.getElement("#englishTitle").value.trim() : null,

            englishFileEntryID: englishMetadata ?
                englishMetadata.fileEntryId : null,

            englishFilePath: englishMetadata ?
                englishMetadata.filePath : null,

            englishFileUUID: englishMetadata ?
                englishMetadata.fileUuid : null,

            // Hindi file details
            hindiTitle: hindiMetadata ?
                this.getElement("#hindiTitle").value.trim() : null,

            hindiFileEntryID: hindiMetadata ?
                hindiMetadata.fileEntryId : null,

            hindiFilePath: hindiMetadata ?
                hindiMetadata.filePath : null,

            hindiFileUUID: hindiMetadata ?
                hindiMetadata.fileUuid : null,

            // Distribution flags
            // Unchecked options are explicitly stored as false.
            sendSMS: flags.sendSMS,
            new: flags.isNew,
            important: flags.important
        };

        return payload;
    }

    async uploadDocuments(status) {

        const submitButton =
            this.getElement("#submitButton");

        const saveDraftButton =
            this.getElement("#saveDraftButton");

        const resetButton =
            this.getElement("#resetButton");

        if (submitButton.disabled || saveDraftButton.disabled) {
            return;
        }

        if (this.saveCompleted && !this.draftRecord) {
            this.showResultDialog(
                "This policy has already been saved. Close this form before adding another policy.",
                "success"
            );
            return;
        }

        if (status !== "Draft" && status !== "Submitted") {
            this.showResultDialog(
                "Invalid policy status.",
                "error"
            );
            return;
        }

        const previousStatus = this.draftRecord ?
            this.getRecordStatus(this.draftRecord) : "";

        const department =
            this.getElement("#department").value;

        const englishTitle =
            this.getElement("#englishTitle").value.trim();

        const hindiTitle =
            this.getElement("#hindiTitle").value.trim();

        const englishFile =
            this.getElement("#englishFile").files[0];

        const hindiFile =
            this.getElement("#hindiFile").files[0];

        const existingEnglish =
            this.getExistingFileMetadata("English");

        const existingHindi =
            this.getExistingFileMetadata("Hindi");
        const hasEnglishDocument =
            Boolean(englishFile || existingEnglish);
        const hasHindiDocument =
            Boolean(hindiFile || existingHindi);

        const departmentReferenceNumber =
            this.getElement("#departmentReferenceNumber")
                .value.trim();

        const documentDate =
            this.getElement("#documentDate").value;

        const policyNo =
            this.getElement("#policyNo").value;

        const year =
            this.getElement("#year").value;

        if (!department || !this.details ||
            !policyNo || !year) {

            this.showResultDialog(
                "Please select a department and load policy details.",
                "error"
            );

            return;
        }

        if (!departmentReferenceNumber) {
            this.showResultDialog(
                "Please enter the department reference number.",
                "error"
            );
            return;
        }

        if (!this.isValidDate(documentDate)) {
            this.showResultDialog(
                "Enter a valid date in DD-MM-YYYY format.",
                "error"
            );
            return;
        }

        if (this.getElement("#important").checked) {
            const importantFromDate =
                this.getElement("#importantFromDate").value;
            const importantToDate =
                this.getElement("#importantToDate").value;
            const today = this.getCurrentISODate();

            if (!this.isValidISODate(importantFromDate) ||
                !this.isValidISODate(importantToDate)) {

                this.showResultDialog(
                    "Choose a valid Important To Date.",
                    "error"
                );
                return;
            }

            if (importantFromDate > today ||
                importantToDate < today ||
                importantToDate < importantFromDate) {

                this.showResultDialog(
                    "Important To Date must be today or a future date.",
                    "error"
                );
                return;
            }
        }

        if (!hasEnglishDocument && !hasHindiDocument) {
            this.showResultDialog(
                "Please provide an English or Hindi document.",
                "error"
            );
            return;
        }

        if (hasEnglishDocument && !englishTitle) {
            this.showResultDialog(
                "Enter a title for the English document.",
                "error"
            );
            return;
        }

        if (hasHindiDocument && !hindiTitle) {
            this.showResultDialog(
                "Enter a title for the Hindi document.",
                "error"
            );
            return;
        }

        if ((englishTitle && englishTitle.length > 255) ||
            (hindiTitle && hindiTitle.length > 255)) {

            this.showResultDialog(
                "Document titles cannot exceed 255 characters.",
                "error"
            );
            return;
        }

        try {

            if (englishFile) {
                this.validateFile(englishFile, "English");
            }

            if (hindiFile) {
                this.validateFile(hindiFile, "Hindi");
            }

            for (const file of this.annexureFiles) {
                if (!this.isValidAnnexureFile(file)) {
                    throw new Error(
                        "Select PDF annexure files only; each file must be 10 MB or smaller."
                    );
                }
            }

            if (this.annexureFiles.length &&
                !this.annexureFolders.length) {

                throw new Error(
                    'Create an "Annexure Files" folder for this department and financial year before uploading annexures.'
                );
            }

        } catch (error) {

            this.showResultDialog(error.message, "error");
            return;
        }

        if (!this.draftRecord) {
            try {
                const latestPolicyNumber =
                    await this.getNextPolicyNumber(year);

                this.getElement("#policyNo").value =
                    latestPolicyNumber;
            }
            catch (error) {
                this.showResultDialog(
                    "Unable to refresh the policy number before saving: " +
                        error.message,
                    "error"
                );
                return;
            }
        }

        submitButton.disabled = true;
        saveDraftButton.disabled = true;
        resetButton.disabled = true;
        this.setSubmissionProgress(
            status === "Draft" ?
                "Saving policy as a draft..." :
                "Submitting policy documents..."
        );

        let englishMetadata = existingEnglish;
        let hindiMetadata = existingHindi;

        let englishUploaded = false;
        let hindiUploaded = false;
        let annexureUploadCount = 0;

        try {
            const policyAddedBy = this.draftRecord ? null :
                String((await this.getCurrentUserDetails()).screenName);
            const uploadToDraftFolder =
                status === "Draft" ||
                (this.draftRecord &&
                    this.getRecordStatus(this.draftRecord) === "draft");

            // Step 1: Upload English document if selected.
            if (englishFile) {

                this.setSubmissionProgress(
                    "Uploading English document..."
                );

                const englishResult =
                    await this.uploadSingleDocument(
                        "English",
                        englishFile,
                        englishTitle,
                        uploadToDraftFolder,
                        existingEnglish ?
                            existingEnglish.fileEntryId : null
                    );

                englishMetadata =
                    this.getUploadedFileMetadata(
                        englishResult,
                        "English"
                    );

                englishUploaded = true;

                console.log(
                    "English document upload response:",
                    englishResult
                );
            }

            // Step 2: Upload Hindi document if selected.
            if (hindiFile) {

                this.setSubmissionProgress(
                    englishUploaded ?
                        "English uploaded. Uploading Hindi document..." :
                        "Uploading Hindi document..."
                );

                const hindiResult =
                    await this.uploadSingleDocument(
                        "Hindi",
                        hindiFile,
                        hindiTitle,
                        uploadToDraftFolder,
                        existingHindi ?
                            existingHindi.fileEntryId : null
                    );

                hindiMetadata =
                    this.getUploadedFileMetadata(
                        hindiResult,
                        "Hindi"
                    );

                hindiUploaded = true;

                console.log(
                    "Hindi document upload response:",
                    hindiResult
                );
            }

            if (this.draftRecord) {
                const targetDepartment =
                    this.getSelectedDepartment().name;

                this.setSubmissionProgress(
                    status === "Draft" ?
                        "Updating draft file locations..." :
                        "Moving files into policy folders..."
                );

                if (englishMetadata) {
                    englishMetadata = await this.moveDraftFile(
                        englishMetadata,
                        "English",
                        status === "Draft",
                        targetDepartment
                    );
                }

                if (hindiMetadata) {
                    hindiMetadata = await this.moveDraftFile(
                        hindiMetadata,
                        "Hindi",
                        status === "Draft",
                        targetDepartment
                    );
                }
            }

            const annexureDetails = [
                ...this.existingAnnexureFiles
            ];
            const annexureFolder = this.annexureFolders[0];

            for (let index = 0;
                index < this.annexureFiles.length;
                index++) {

                const file = this.annexureFiles[index];
                const replacement =
                    this.getAnnexureReplacement(index);

                if (!annexureFolder) {
                    throw new Error(
                        'The "Annexure Files" folder is no longer available. Refresh the department selection and try again.'
                    );
                }

                this.setSubmissionProgress(
                    `Uploading Annexure file ${index + 1}...`
                );

                const result = await this.uploadSingleAnnexure(
                    file,
                    annexureFolder.name,
                    replacement
                );
                annexureUploadCount++;

                if (!result.fileEntryId || !result.filePath) {
                    throw new Error(
                        `Annexure file ${index + 1} uploaded, but the API did not return its file entry ID or path.`
                    );
                }

                const annexure = {
                    name: replacement ? replacement.name :
                        this.getNextAnnexureLabel(annexureDetails),
                    folderName: annexureFolder.name,
                    url: String(result.filePath),
                    fileEntryId: Number(result.fileEntryId),
                    fileUuid: String(result.fileUuid || ""),
                    fileName: String(result.fileName || "")
                };

                annexureDetails.push(annexure);
            }

            // Step 3: Build one Object record containing both languages.
            this.setSubmissionProgress(
                "Documents uploaded. Saving policy details..."
            );

            const policyObjectPayload =
                this.buildPolicyObjectPayload(
                    englishMetadata,
                    hindiMetadata,
                    status,
                    annexureDetails
                );

            const isEditing = Boolean(this.draftRecord);

            if (isEditing) {
                Object.assign(
                    policyObjectPayload,
                    await this.getCurrentUserAuditData()
                );
            }
            else {
                policyObjectPayload.policyAddedBy =
                    policyAddedBy;
            }

            console.log(
                "PSB Policy Data Object payload:",
                policyObjectPayload
            );

            // Step 4: Save the Object record.
            await this.savePolicyObject(
                policyObjectPayload,
                this.draftRecord ? this.draftRecord.id : null
            );

            if (isEditing) {
                if (existingEnglish && englishMetadata && !englishUploaded) {
                    await this.updatePolicyDocumentTitle(
                        englishMetadata,
                        "English",
                        this.getElement("#englishTitle").value
                    );
                }

                if (existingHindi && hindiMetadata && !hindiUploaded) {
                    await this.updatePolicyDocumentTitle(
                        hindiMetadata,
                        "Hindi",
                        this.getElement("#hindiTitle").value
                    );
                }
            }

            if (this.draftRecord) {
                Object.assign(
                    this.draftRecord,
                    policyObjectPayload
                );
                this.existingAnnexureFiles = annexureDetails;
                this.annexureFiles = [];
                this.getElement("#annexureFiles").value = "";
                this.renderAnnexureSelection();
            }

            const cleanupWarnings = [];

            if (isEditing) {
                const retainedAnnexureIds = new Set(
                    annexureDetails.map(
                        (annexure) =>
                            String(annexure.fileEntryId)
                    )
                );

                for (const annexure of this.removedAnnexureFiles) {
                    if (retainedAnnexureIds.has(
                        String(annexure.fileEntryId)
                    )) {
                        continue;
                    }

                    try {
                        await this.deletePolicyFile(
                            annexure,
                            "Annexure"
                        );
                    }
                    catch (error) {
                        cleanupWarnings.push(annexure.name);
                        console.error(
                            `Unable to remove ${annexure.name} from Documents and Media.`,
                            error
                        );
                    }
                }

                this.removedAnnexureFiles = [];
            }

            if (this.draftRecord) {
                for (const [language, previous, current] of [
                    ["English", existingEnglish, englishMetadata],
                    ["Hindi", existingHindi, hindiMetadata]
                ]) {
                    if (previous && (!current ||
                        previous.fileEntryId !== current.fileEntryId)) {

                        try {
                            await this.deleteDraftFile(
                                previous,
                                language,
                                this.draftRecord.departmentName
                            );
                        }
                        catch (error) {
                            cleanupWarnings.push(language);
                            console.error(
                                `Unable to remove the replaced ${language} draft file.`,
                                error
                            );
                        }
                    }
                }
            }

            let successMessage = isEditing ?
                status === "Draft" ?
                    "Policy draft updated successfully." :
                    "Policy updated successfully." :
                status === "Draft" ?
                    "Policy draft saved successfully." :
                    "Policy submitted successfully.";

            if (cleanupWarnings.length) {
                successMessage +=
                    ` Cleanup failed for ${cleanupWarnings.join(", ")} file(s) in Documents and Media; please ask an administrator to remove them.`;
            }

            if (!this.draftRecord) {
                this.getElement("#englishTitle").value = "";
                this.getElement("#hindiTitle").value = "";
                this.getElement("#englishFile").value = "";
                this.getElement("#hindiFile").value = "";
                this.updateFilePicker("English");
                this.updateFilePicker("Hindi");
                this.getElement("#departmentReferenceNumber").value = "";
                this.getElement("#documentDate").value =
                    this.getCurrentDate();
                this.getElement("#sendSms").checked = true;
                this.getElement("#isNew").checked = false;
                this.getElement("#important").checked = false;
                this.toggleImportantDates(false);
                this.getElement("#annexureFiles").value = "";
                this.annexureFiles = [];
                this.existingAnnexureFiles = [];
                this.removedAnnexureFiles = [];
                this.renderAnnexureSelection();

                this.setSubmissionProgress(
                    "Refreshing the next policy number..."
                );

                const detailsRefreshed =
                    await this.loadPolicyDetails(true);

                if (!detailsRefreshed) {
                    successMessage +=
                        " The next number could not be refreshed. Reopen the form before adding another policy.";
                }
            }

            this.saveCompleted = !this.draftRecord;
            this.lastSavedStatus = status;

            this.dispatchEvent(
                new CustomEvent("policy-upload-success", {
                    bubbles: true,
                    composed: true,
                    detail: {
                        status,
                        previousStatus,
                        isEditing: Boolean(this.draftRecord)
                    }
                })
            );

            this.clearSubmissionProgress();
            this.showResultDialog(successMessage, "success");

        } catch (error) {

            console.error(
                "Policy document submission error:",
                error
            );

            if ((englishUploaded || hindiUploaded ||
                annexureUploadCount) &&
                !englishMetadata && !hindiMetadata) {

                this.showResultDialog(
                    "A document was uploaded, but its file details could not be read from the upload API response. Check the Java API response before retrying.",
                    "error"
                );

            } else if (englishUploaded || hindiUploaded ||
                annexureUploadCount) {

                const uploadedFiles = [];

                if (englishUploaded) {
                    uploadedFiles.push("English");
                }

                if (hindiUploaded) {
                    uploadedFiles.push("Hindi");
                }

                if (annexureUploadCount) {
                    uploadedFiles.push(
                        `${annexureUploadCount} Annexure file(s)`
                    );
                }

                /*
                 * The files may already exist in Documents and Media.
                 * Check before retrying to avoid duplicate uploads.
                 */
                this.showResultDialog(
                    uploadedFiles.join(" and ") +
                    " upload completed, but the Policy Data Object could not be saved: " +
                    error.message +
                    " Please check Documents and Media and the Object API before retrying, to avoid duplicate files.",
                    "error"
                );

            } else {

                this.showResultDialog(
                    error.message,
                    "error"
                );
            }

        } finally {

            this.clearSubmissionProgress();
            submitButton.disabled = false;
            saveDraftButton.disabled = false;
            resetButton.disabled = false;
        }
    }
}

if (!customElements.get("policy-upload")) {
    customElements.define("policy-upload", PolicyUpload);
}
