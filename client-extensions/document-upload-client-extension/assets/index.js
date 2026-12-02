
class DocumentUpload extends HTMLElement {

    constructor() {
        super();

        this.attachShadow({ mode: "open" });

        this.details = null;
        this.departments = [];
        this.circularMenus = [];
        this.selectedCircularMenu = null;
        this.requestSequence = 0;
        this.messageTimeout = null;

        this.apiBaseURL = "/o/document-upload";

        // PSB Circular Data Object REST endpoint
        this.circularObjectURL = "/o/c/psbcirculardatas/";
    }

    connectedCallback() {
        this.render();
        this.attachEvents();
        this.loadDepartments().then(() => this.loadCircularMenus());
    }

    getCurrentDate() {

        const date = new Date();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");

        return `${day}-${month}-${date.getFullYear()}`;
    }

    render() {

        const currentDate = this.getCurrentDate();

        this.shadowRoot.innerHTML = `
            <style>
                :host {
                    display: block;
                    width: 100%;
                    color: #21352d;
                    font-family: Arial, Helvetica, sans-serif;
                    --psb-green: #075b43;
                    --psb-green-dark: #064432;
                    --psb-gold: #d6ae42;
                    --psb-border: #dce5df;
                }

                :host, :host * {
                    box-sizing: border-box;
                }

                .document-upload {
                    max-width: 1160px;
                    margin: 22px auto;
                    background: #fff;
                    border: 1px solid var(--psb-border);
                    border-radius: 12px;
                    box-shadow: 0 14px 36px rgba(20, 54, 39, 0.1);
                    overflow: hidden;
                }

                .card-header {
                    position: relative;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 20px;
                    padding: 26px 32px;
                    border-bottom: 4px solid var(--psb-gold);
                    color: #fff;
                    background: linear-gradient(120deg, var(--psb-green-dark), #117653);
                }

                .header-copy {
                    min-width: 0;
                }

                .eyebrow {
                    margin: 0 0 7px;
                    color: #f0d98f;
                    font-size: 11px;
                    font-weight: 700;
                    letter-spacing: 1.5px;
                    text-transform: uppercase;
                }

                h1 {
                    margin: 0;
                    color: #fff;
                    font-size: 23px;
                    font-weight: 700;
                    line-height: 1.3;
                }

                .header-description {
                    margin: 7px 0 0;
                    color: #dbece4;
                    font-size: 13px;
                    line-height: 1.5;
                }

                .secure-note {
                    display: inline-flex;
                    align-items: center;
                    gap: 8px;
                    flex: 0 0 auto;
                    padding: 9px 13px;
                    border: 1px solid rgba(255, 255, 255, 0.25);
                    border-radius: 20px;
                    color: #f2f8f4;
                    background: rgba(255, 255, 255, 0.09);
                    font-size: 12px;
                    font-weight: 600;
                }

                .secure-dot {
                    width: 8px;
                    height: 8px;
                    border-radius: 50%;
                    background: #e8c85b;
                    box-shadow: 0 0 0 3px rgba(232, 200, 91, 0.18);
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
                    color: var(--psb-green);
                    background: #eaf3ed;
                    font-size: 12px;
                    font-weight: 700;
                }

                .section-heading h2 {
                    margin: 0 0 3px;
                    color: #183c2d;
                    font-size: 16px;
                    font-weight: 700;
                }

                .section-heading p {
                    margin: 0;
                    color: #75867d;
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
                    color: #34483e;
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
                    border: 1px solid #cbd8d0;
                    border-radius: 6px;
                    box-sizing: border-box;
                    font-size: 14px;
                    background: #fff;
                    color: #263b31;
                    font-family: inherit;
                    transition: border-color 0.18s, box-shadow 0.18s, background 0.18s;
                }

                input[readonly] {
                    border-color: #d9e7dc;
                    color: #315343;
                    background: #f1f7f2;
                    cursor: not-allowed;
                }

                input:focus, select:focus {
                    outline: none;
                    border-color: #17815b;
                    box-shadow: 0 0 0 3px rgba(23, 129, 91, 0.13);
                }

                input[type="file"] {
                    padding: 7px;
                    color: #52645a;
                    font-size: 12px;
                }

                input[type="hidden"] {
                    display: none;
                }

                input[type="file"]::file-selector-button {
                    margin-right: 10px;
                    padding: 7px 11px;
                    border: 0;
                    border-radius: 4px;
                    color: #fff;
                    background: var(--psb-green);
                    font-family: inherit;
                    font-size: 12px;
                    font-weight: 600;
                    cursor: pointer;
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
                    background: #f7faf7;
                }

                .flags-heading {
                    margin: 0 0 3px;
                    color: #315343;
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
                    accent-color: var(--psb-green);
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
                    background: var(--psb-green);
                    box-shadow: 0 4px 10px rgba(7, 91, 67, 0.16);
                }

                #submitButton:hover {
                    background: #064432;
                    transform: translateY(-1px);
                }

                #resetButton {
                    color: #42564a;
                    background: #fff;
                    border-color: #cbd8d0;
                }

                #resetButton:hover {
                    border-color: #9eb4a4;
                    background: #f4f8f4;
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
                    background: #eff8f0;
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
                    background: #f0f7f2;
                    color: #245c42;
                }

                .submission-progress {
                    display: flex;
                    grid-column: 1 / -1;
                    align-items: center;
                    gap: 12px;
                    padding: 14px 16px;
                    border: 1px solid #c4d9ce;
                    border-radius: 7px;
                    color: #245c42;
                    background: #f0f7f2;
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
                    border-top-color: var(--psb-green);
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
                    color: #183c2d;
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
                    background: var(--psb-green);
                }

                #result-ok:hover {
                    background: #064432;
                }

                @media (max-width: 640px) {
                    .document-upload {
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

                    .secure-note {
                        display: none;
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

                    .form-flags, .form-actions, .message {
                        grid-column: 1;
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

            <div class="document-upload">
                <header class="card-header">
                    <div class="header-copy">
                        <p class="eyebrow">PSB · Document Services</p>
                        <h1>Circular Document Submission</h1>
                        <p class="header-description">Submit the English version and optionally add a Hindi translation.</p>
                    </div>
                    <div class="secure-note"><span class="secure-dot"></span> Secure document upload</div>
                </header>

                <div class="card-content">
                    <div class="section-heading">
                        <span class="section-number">01</span>
                        <div>
                            <h2>Document details</h2>
                            <p>Upload an English document, a Hindi document, or both. Enter a title for each file.</p>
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
                            <input type="file" id="englishFile" accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg" />
                            <small class="field-hint">PDF, DOC, DOCX, XLS, XLSX or JPG · Max 10 MB</small>
                        </div>

                        <div class="form-group">
                            <label for="hindiTitle">Hindi Title</label>
                            <input type="text" id="hindiTitle" maxlength="255" placeholder="Enter document title" />
                        </div>

                        <div class="form-group">
                            <label for="hindiFile">Hindi File</label>
                            <input type="file" id="hindiFile" accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg" />
                            <small class="field-hint">PDF, DOC, DOCX, XLS, XLSX or JPG · Max 10 MB</small>
                        </div>

                        <div class="form-group">
                            <label for="circularNo">Circular No</label>
                            <input type="text" id="circularNo" readonly placeholder="Generated after department selection" />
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
                            <label for="circularMenu">Circular Menu</label>
                            <select id="circularMenu">
                                <option value="">Loading circular menus...</option>
                            </select>
                        </div>

                        <div class="form-group">
                            <label for="documentDate">
                                <span class="label-text">Date <span class="required">*</span></span>
                            </label>
                            <input type="text" id="documentDate" inputmode="numeric" placeholder="DD-MM-YYYY" value="${currentDate}" required />
                            <small class="field-hint">Enter date as DD-MM-YYYY</small>
                        </div>

                        <div class="form-group" aria-hidden="true"></div>

                        <div class="form-flags">
                            <div>
                                <p class="flags-heading">Distribution options</p>
                                <p class="flags-description">Choose any additional handling required for this circular.</p>
                            </div>
                            <div class="flags-list">
                                <label class="flag-option"><input type="checkbox" id="sendSms" /> SMS</label>
                                <label class="flag-option"><input type="checkbox" id="isNew" /> New</label>
                                <label class="flag-option"><input type="checkbox" id="important" /> Important</label>
                            </div>
                        </div>

                        <div class="form-actions">
                            <button type="reset" id="resetButton">Reset</button>
                            <button type="submit" id="submitButton">Submit</button>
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
                this.loadCircularDetails();
            });

        this.getElement("#circularMenu")
            .addEventListener("change", () => {
                this.selectedCircularMenu =
                    this.getSelectedCircularMenu();
            });

        this.getElement("#documentForm")
            .addEventListener("submit", (event) => {
                event.preventDefault();
                this.uploadDocuments();
            });

        this.getElement("#result-ok")
            .addEventListener("click", () => {
                this.closeResultDialog();
            });

        this.getElement("#documentForm")
            .addEventListener("reset", () => {
                this.requestSequence++;
                this.details = null;
                this.selectedCircularMenu = null;
                this.clearMessage();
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

    getSelectedCircularMenu() {

        const entryId =
            this.getElement("#circularMenu").value;

        return this.circularMenus.find(
            (circularMenu) => circularMenu.entryId === entryId
        ) || null;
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
                    "/o/c/psbdepartmentsmasters/",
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

    async loadCircularMenus() {

        const select = this.getElement("#circularMenu");

        select.disabled = true;
        select.innerHTML =
            "<option value=\"\">Loading circular menus...</option>";

        try {

            const circularMenus = [];
            let page = 1;
            let lastPage = 1;

            do {

                const url = new URL(
                    "/o/c/psbcircularmenus/",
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
                        "Circular menu API returned an invalid response."
                    );
                }

                if (!response.ok) {
                    throw new Error(
                        result.message ||
                        "Unable to retrieve circular menus."
                    );
                }

                if (!Array.isArray(result.items)) {
                    throw new Error(
                        "Circular menu API response is missing its items list."
                    );
                }

                for (const entry of result.items) {

                    const entryId = entry && entry.id != null ?
                        String(entry.id).trim() : "";

                    const circularId =
                        entry && entry.circularId != null ?
                            String(entry.circularId).trim() : "";

                    const name = entry &&
                        typeof entry.circularName === "string" ?
                        entry.circularName.trim() : "";

                    if (!/^\d+$/.test(entryId) ||
                        !/^\d+$/.test(circularId) ||
                        Number(circularId) <= 0 ||
                        !name) {

                        throw new Error(
                            "A circular menu entry is missing its id, circularId, or circularName."
                        );
                    }

                    circularMenus.push({
                        entryId,
                        circularId,
                        name
                    });
                }

                lastPage = Number(result.lastPage);

                if (!Number.isInteger(lastPage) || lastPage < 0) {
                    throw new Error(
                        "Circular menu API response has an invalid lastPage value."
                    );
                }

                page++;

            } while (page <= lastPage);

            if (circularMenus.length === 0) {
                throw new Error(
                    "No circular menus were found in the circular menu master."
                );
            }

            circularMenus.sort(
                (left, right) =>
                    left.name.localeCompare(right.name)
            );

            this.circularMenus = circularMenus;

            select.innerHTML =
                "<option value=\"\">Select menu</option>";

            for (const circularMenu of circularMenus) {

                const option = document.createElement("option");

                option.value = circularMenu.entryId;
                option.dataset.circularId = circularMenu.circularId;
                option.textContent = circularMenu.name;

                select.appendChild(option);
            }

            select.disabled = false;

        } catch (error) {

            this.circularMenus = [];
            this.selectedCircularMenu = null;

            select.innerHTML =
                "<option value=\"\">Circular menus unavailable</option>";

            select.disabled = true;

            this.showMessage(
                "Unable to load circular menus: " + error.message,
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
            isSuccess ? "Circular Added Successfully" : "Unable to Add Circular";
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

    async getNextCircularNumber(year) {

        const entries = [];
        let page = 1;
        let lastPage = 1;

        do {
            const url = new URL(
                this.circularObjectURL,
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
                    "Circular Data Object API returned invalid JSON."
                );
            }

            if (!response.ok) {
                throw new Error(
                    result.title ||
                    result.message ||
                    result.detail ||
                    "Unable to load existing circular entries."
                );
            }

            if (!Array.isArray(result.items)) {
                throw new Error(
                    "Circular Data Object response has no items list."
                );
            }

            entries.push(...result.items);
            lastPage = Number(result.lastPage);

            if (!Number.isInteger(lastPage) || lastPage < 0) {
                throw new Error(
                    "Circular Data Object response has an invalid lastPage."
                );
            }

            page++;
        }
        while (page <= lastPage);

        const highestNumber = entries.reduce((highest, entry) => {
            const match = String(
                entry && entry.circularNumber != null ?
                    entry.circularNumber : ""
            ).trim().match(/^(\d+)\s*\/\s*(\d{4}-\d{2})$/);

            if (!match || match[2] !== year) {
                return highest;
            }

            return Math.max(highest, Number(match[1]));
        }, 0);

        return `${highestNumber + 1}/${year}`;
    }

    // GET /o/document-upload/circular/details
    async loadCircularDetails(quiet = false) {

        const selectedDepartment = this.getSelectedDepartment();

        const department = selectedDepartment ?
            selectedDepartment.name : "";

        const sequence = ++this.requestSequence;

        this.details = null;

        this.getElement("#year").value = "";
        this.getElement("#circularNo").value = "";

        this.clearMessage();

        if (!department) {
            return false;
        }

        try {

            if (!quiet) {
                this.showMessage(
                    "Loading circular details...",
                    "info"
                );
            }

            const url = new URL(
                `${this.apiBaseURL}/circular/details`,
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

            const circularNo = await this.getNextCircularNumber(result.year);

            if (sequence !== this.requestSequence) {
                return false;
            }

            this.details = {
                ...result,
                circularNo
            };

            this.getElement("#year").value =
                result.year || "";

            this.getElement("#circularNo").value =
                circularNo;

            if (quiet) {
                this.clearMessage();
            } else {
                this.showMessage(
                    "Circular details loaded successfully.",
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
                    "Unable to refresh the next circular number.",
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

    // POST /o/document-upload/circular/upload
    // One raw binary file per request.
    async uploadSingleDocument(language, file, title) {

        const selectedDepartment = this.getSelectedDepartment();

        if (!selectedDepartment) {
            throw new Error("Select a valid department.");
        }

        const department = selectedDepartment.name;

        const year =
            this.getElement("#year").value;

        const circularNo =
            this.getElement("#circularNo").value;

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

        params.set("circularNo", circularNo);
        params.set("sendSms", String(flags.sendSms));
        params.set("isNew", String(flags.isNew));
        params.set("important", String(flags.important));

        const url =
            `${this.apiBaseURL}/circular/upload?${params.toString()}`;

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

    /*
     * Creates the PSB Circular Data Object record.
     *
     * English and Hindi file uploads are completed before this method
     * is called. Both file details are stored in the same object entry.
     */
    async createCircularObject(data) {

        const response = await this.fetchWithAuth(
            this.circularObjectURL,
            {
                method: "POST",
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
                        responseText || "Unable to save Circular Data Object."
                    );
                }

                throw new Error(
                    "Circular Data Object API returned an invalid response."
                );
            }
        }

        if (!response.ok) {

            const errorMessage =
                result.title ||
                result.message ||
                result.detail ||
                result.exception ||
                "Unable to save Circular Data Object. Check Object API permissions and field names.";

            throw new Error(errorMessage);
        }

        return result;
    }

    /*
     * Builds the exact payload for PSB Circular Data Object.
     *
     * Object endpoint:
     * /o/c/psbcirculardatas/
     *
     * Field names below match the configured Object fields.
     */
    buildCircularObjectPayload(
        englishMetadata,
        hindiMetadata
    ) {

        const selectedDepartment =
            this.getSelectedDepartment();

        const selectedCircularMenu =
            this.getSelectedCircularMenu();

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

        /*
         * The Object fields are integer fields.
         * Department entry ID and Circular Menu entry ID are
         * the Liferay Object entry IDs, not their business IDs.
         */
        const departmentEntryID =
            Number(selectedDepartment.id);

        const circularMenuEntryID =
            selectedCircularMenu ?
                Number(selectedCircularMenu.entryId) : null;

        if (!Number.isSafeInteger(departmentEntryID) ||
            departmentEntryID <= 0) {

            throw new Error(
                "The selected department has an invalid Object entry ID."
            );
        }

        if (selectedCircularMenu &&
            (!Number.isSafeInteger(circularMenuEntryID) ||
                circularMenuEntryID <= 0)) {

            throw new Error(
                "The selected Circular Menu has an invalid Object entry ID."
            );
        }

        const payload = {

            // Circular information
            circularDate: this.formatDateForApi(documentDate),

            circularMenuEntryID: circularMenuEntryID,

            circularName: selectedCircularMenu ?
                selectedCircularMenu.name : null,

            circularNumber:
                this.getElement("#circularNo").value.trim(),

            // Department information
            departmentEntryID: departmentEntryID,

            departmentID:
                selectedDepartment.departmentId,

            departmentName:
                selectedDepartment.name,

            // Exact configured field spelling:
            // departmentReferenceNumbe (without final "r")
            departmentReferenceNumbe:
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

    async uploadDocuments() {

        const button =
            this.getElement("#submitButton");

        const resetButton =
            this.getElement("#resetButton");

        if (button.disabled) {
            return;
        }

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

        if (!englishFile && !hindiFile) {
            this.showResultDialog(
                "Please select an English or Hindi document.",
                "error"
            );
            return;
        }

        const departmentReferenceNumber =
            this.getElement("#departmentReferenceNumber")
                .value.trim();

        const documentDate =
            this.getElement("#documentDate").value;

        const circularNo =
            this.getElement("#circularNo").value;

        const year =
            this.getElement("#year").value;

        if (!department || !this.details ||
            !circularNo || !year) {

            this.showResultDialog(
                "Please select a department and load circular details.",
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

        const hasEnglishTitle = Boolean(englishTitle);
        const hasEnglishFile = Boolean(englishFile);

        const hasHindiTitle = Boolean(hindiTitle);
        const hasHindiFile = Boolean(hindiFile);

        if (hasEnglishTitle !== hasEnglishFile) {
            this.showResultDialog(
                "For an English document, provide both the title and file, or leave both blank.",
                "error"
            );
            return;
        }

        if (hasHindiTitle !== hasHindiFile) {
            this.showResultDialog(
                "To add a Hindi version, provide both its title and file, or leave both blank.",
                "error"
            );
            return;
        }

        if ((hasEnglishTitle && englishTitle.length > 255) ||
            (hasHindiTitle && hindiTitle.length > 255)) {

            this.showResultDialog(
                "Document titles cannot exceed 255 characters.",
                "error"
            );
            return;
        }

        try {

            if (hasEnglishFile) {
                this.validateFile(englishFile, "English");
            }

            if (hasHindiFile) {
                this.validateFile(hindiFile, "Hindi");
            }

        } catch (error) {

            this.showResultDialog(error.message, "error");
            return;
        }

        button.disabled = true;
        resetButton.disabled = true;
        this.setSubmissionProgress("Submitting circular documents...");

        let englishMetadata = null;
        let hindiMetadata = null;

        let englishUploaded = false;
        let hindiUploaded = false;

        try {

            // Step 1: Upload English document if selected.
            if (hasEnglishFile) {

                this.setSubmissionProgress(
                    "Uploading English document..."
                );

                const englishResult =
                    await this.uploadSingleDocument(
                        "English",
                        englishFile,
                        englishTitle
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
            if (hasHindiFile) {

                this.setSubmissionProgress(
                    englishUploaded ?
                        "English uploaded. Uploading Hindi document..." :
                        "Uploading Hindi document..."
                );

                const hindiResult =
                    await this.uploadSingleDocument(
                        "Hindi",
                        hindiFile,
                        hindiTitle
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

            // Step 3: Build one Object record containing both languages.
            this.setSubmissionProgress(
                "Documents uploaded. Saving circular details..."
            );

            const circularObjectPayload =
                this.buildCircularObjectPayload(
                    englishMetadata,
                    hindiMetadata
                );

            console.log(
                "PSB Circular Data Object payload:",
                circularObjectPayload
            );

            // Step 4: Save the Object record.
            const objectResult =
                await this.createCircularObject(
                    circularObjectPayload
                );

            console.log(
                "PSB Circular Data Object saved successfully:",
                objectResult
            );

            // Step 5: Show success only after Object creation succeeds.
            let successMessage =
                hasEnglishFile && hasHindiFile ?
                    "English and Hindi documents were uploaded and the circular was saved successfully." :
                    hasEnglishFile ?
                        "The English document was uploaded and the circular was saved successfully." :
                        "The Hindi document was uploaded and the circular was saved successfully.";

            // Clear the form after the complete process succeeds.
            this.getElement("#englishTitle").value = "";
            this.getElement("#hindiTitle").value = "";

            this.getElement("#englishFile").value = "";
            this.getElement("#hindiFile").value = "";

            this.getElement("#departmentReferenceNumber").value = "";

            this.getElement("#documentDate").value =
                this.getCurrentDate();

            this.getElement("#sendSms").checked = false;
            this.getElement("#isNew").checked = false;
            this.getElement("#important").checked = false;

            // Refresh the circular number after successful submission.
            this.setSubmissionProgress("Refreshing the next circular number...");
            const detailsRefreshed =
                await this.loadCircularDetails(true);

            if (!detailsRefreshed) {
                successMessage +=
                    " The circular was saved, but the next number could not be refreshed. Please reopen the form before adding another circular.";
            }

            this.dispatchEvent(
                new CustomEvent("circular-upload-success", {
                    bubbles: true,
                    composed: true
                })
            );

            this.clearSubmissionProgress();
            this.showResultDialog(successMessage, "success");

        } catch (error) {

            console.error(
                "Circular document submission error:",
                error
            );

            if ((englishUploaded || hindiUploaded) &&
                !englishMetadata && !hindiMetadata) {

                this.showResultDialog(
                    "A document was uploaded, but its file details could not be read from the upload API response. Check the Java API response before retrying.",
                    "error"
                );

            } else if (englishUploaded || hindiUploaded) {

                const uploadedLanguages = [];

                if (englishUploaded) {
                    uploadedLanguages.push("English");
                }

                if (hindiUploaded) {
                    uploadedLanguages.push("Hindi");
                }

                /*
                 * If the Object API fails, the files may already
                 * exist in Documents and Media. Do not automatically
                 * upload them again when retrying the Object save.
                 */
                this.showResultDialog(
                    uploadedLanguages.join(" and ") +
                    " document upload completed, but the Circular Data Object could not be saved: " +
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
            button.disabled = false;
            resetButton.disabled = false;
        }
    }
}

if (!customElements.get("document-upload")) {
    customElements.define("document-upload", DocumentUpload);
}
