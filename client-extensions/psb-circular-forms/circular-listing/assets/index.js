import { matchesMasterCircular } from "./master.js";
import { matchesMonthlyCircular } from "./monthly.js";
import { matchesWeekCircular } from "./week.js";

(function () {
    "use strict";

    const OBJECT_API_PATH =
        "/o/document-upload/circular/objects/data";
    const HEADLESS_DOCUMENTS_PATH =
        "/o/document-upload/circular/documents";
    const DRAFT_STATUS = "draft";
    const SUBMITTED_STATUS = "submitted";
    const PAGE_SIZE = 8;
    const FIRST_FINANCIAL_YEAR = 2016;
    const PDF_PREVIEW_LIMIT_SECONDS = 5 * 60;

    class CircularsListing extends HTMLElement {

        constructor() {
            super();

            this.attachShadow({ mode: "open" });

            this.records = [];
            this.filteredRecords = [];
            this.viewMode = "submitted";
            this.circularType = "all";
            this.currentPage = 1;
            this.pageSize = PAGE_SIZE;
            this.selectedYears = new Set();
            this.availableYears = [];
            this.departmentFilter = "";
            this.showOldCirculars = false;
            this.documentUrlPromises = new Map();
            this.documentURLs = new Map();
            this.pendingDocumentURLRequests = new Map();
            this.documentURLBatchScheduled = false;
            this.missingDocumentEntries = new Set();
            this.documentUploadModulePromise = null;
            this.uploadChanged = false;
            this.pendingViewMode = null;
            this.previousFocus = null;
            this.pdfElapsedTimerId = null;
            this.pdfTimerStartedAt = 0;
            this.pdfDownloadFileEntryId = "";
            this.pdfDownloadFileName = "";
            this.pdfPreviousFocus = null;
            this.pdfBlob = null;
            this.pdfObjectURL = "";
            this.pdfPreviewRequestId = 0;
            this.pendingDeleteRecord = null;
            this.deleteDialogPreviousFocus = null;
            this.deleteSubmitting = false;
        }

        connectedCallback() {
            this.render();
            this.attachEvents();
            this.loadCirculars();
        }

        disconnectedCallback() {
            this.stopPdfTimer();
        }

        render() {
            const stylesheetURL = new URL(
                "./style.css",
                import.meta.url
            );

            stylesheetURL.searchParams.set("v", "19");
            this.shadowRoot.innerHTML = `
                <link rel="stylesheet"
                    href="${stylesheetURL.href}" />
                <main class="circulars">
                    <header class="page-header">
                        <div class="header-actions">
                            <div class="circular-type-control"
                                id="circular-type-control">
                                <button class="view-button"
                                    id="show-submitted"
                                    type="button" aria-pressed="true">
                                    <span id="circular-type-label">
                                        All Circulars
                                    </span>
                                </button>
                                <button class="view-button circular-type-trigger"
                                    id="circular-type-trigger"
                                    type="button" aria-haspopup="true"
                                    aria-expanded="false"
                                    aria-controls="circular-type-menu"
                                    aria-label="Choose circular category">
                                    <span class="circular-type-chevron"
                                        aria-hidden="true"></span>
                                </button>
                                <div class="circular-type-menu"
                                    id="circular-type-menu" role="menu"
                                    aria-label="Circular category" hidden>
                                    <button type="button" role="menuitemradio"
                                        aria-checked="true"
                                        data-circular-type="all">
                                        All Circulars
                                    </button>
                                    <button type="button" role="menuitemradio"
                                        aria-checked="false"
                                        data-circular-type="master">
                                        Master Circular
                                    </button>
                                    <button type="button" role="menuitemradio"
                                        aria-checked="false"
                                        data-circular-type="monthly">
                                        Month Circular
                                    </button>
                                    <button type="button" role="menuitemradio"
                                        aria-checked="false"
                                        data-circular-type="week">
                                        Week Circular
                                    </button>
                                </div>
                            </div>
                            <button class="view-button" id="show-drafts"
                                type="button" aria-pressed="false">
                                Draft Circular
                            </button>
                            <button class="old-button" id="old-circulars"
                                type="button" aria-pressed="false">
                                Old Circulars
                            </button>
                            <button class="add-button" id="add-circular"
                                type="button">
                                <span aria-hidden="true">+</span>
                                Add Circular
                            </button>
                            <div class="year-control" id="year-control">
                                <button class="year-trigger" id="year-trigger"
                                    type="button" aria-haspopup="true"
                                    aria-expanded="false"
                                    aria-controls="year-menu">
                                    <span>Financial Year:</span>
                                    <strong id="year-summary">All years</strong>
                                    <span class="year-chevron"
                                        aria-hidden="true"></span>
                                </button>
                                <div class="year-menu" id="year-menu"
                                    role="group" aria-label="Financial years"
                                    hidden></div>
                            </div>
                        </div>
                    </header>

                    <div class="upload-dialog-backdrop" id="upload-dialog"
                        hidden>
                        <section class="upload-dialog" role="dialog"
                            aria-modal="true"
                            aria-labelledby="upload-dialog-title"
                            tabindex="-1">
                            <header class="upload-dialog-header">
                                <h2 id="upload-dialog-title">Add Circular</h2>
                                <button class="upload-dialog-close"
                                    id="close-upload-dialog" type="button"
                                    aria-label="Close Add Circular form">
                                    &times;
                                </button>
                            </header>
                            <div class="upload-dialog-content"
                                id="upload-dialog-content">
                                <p class="upload-dialog-loading">
                                    Loading the circular upload form...
                                </p>
                            </div>
                        </section>
                    </div>

                    <div class="delete-dialog-backdrop" id="delete-dialog"
                        hidden>
                        <section class="delete-dialog" role="dialog"
                            aria-modal="true"
                            aria-labelledby="delete-dialog-title"
                            tabindex="-1">
                            <header class="delete-dialog-header">
                                <h2 id="delete-dialog-title">
                                    Delete Circular
                                </h2>
                            </header>
                            <div class="delete-dialog-content">
                                <p>
                                    Delete the circular number:
                                    <strong id="delete-circular-number"></strong>
                                </p>
                                <label for="delete-reason">
                                    Reason for deletion
                                    <textarea id="delete-reason"
                                        maxlength="2000" rows="4"
                                        required></textarea>
                                </label>
                                <p>Are you sure you want to delete this circular?</p>
                                <p id="delete-error" class="delete-error"
                                    role="alert" hidden></p>
                                <div class="delete-dialog-actions">
                                    <button id="cancel-delete" type="button">
                                        No
                                    </button>
                                    <button id="confirm-delete"
                                        class="confirm-delete-button"
                                        type="button">
                                        Yes
                                    </button>
                                </div>
                            </div>
                        </section>
                    </div>

                    <div class="pdf-preview-backdrop" id="pdf-preview-backdrop"
                        hidden>
                        <section class="pdf-preview-dialog" role="dialog"
                            aria-modal="true"
                            aria-labelledby="pdf-preview-title"
                            tabindex="-1">
                            <header class="pdf-preview-header">
                                <h2 id="pdf-preview-title">Circular PDF</h2>
                                <span class="pdf-reading-timer"
                                    id="pdf-reading-timer">00:00</span>
                                <button class="pdf-preview-close"
                                    id="pdf-preview-close" type="button"
                                    aria-label="Close PDF preview">
                                    &times;
                                </button>
                            </header>
                            <iframe class="pdf-preview-frame"
                                id="pdf-preview-frame"
                                title="Circular PDF preview"
                                src="about:blank"></iframe>
                            <div class="pdf-preview-loading"
                                id="pdf-preview-loading"
                                role="status" aria-live="polite">
                                Loading PDF preview...
                            </div>
                        </section>
                        <footer class="pdf-preview-footer">
                            <label class="pdf-read-confirmation">
                                <input id="pdf-read-confirmation"
                                    type="checkbox" />
                                <span>
                                    I hereby confirm that I have read the content
                                    of the circular.
                                </span>
                            </label>
                            <p class="pdf-download-error"
                                id="pdf-download-error" role="alert"></p>
                            <button class="pdf-download-button"
                                id="pdf-download-button" type="button"
                                disabled>
                                <span id="pdf-download-label">Download</span>
                                <span aria-hidden="true">&#8595;</span>
                            </button>
                        </footer>
                    </div>

                    <section class="filter-bar" aria-label="Circular filters">
                        <label class="search-control">
                            <span aria-hidden="true">&#8981;</span>
                            <input id="search" type="search" placeholder="Search"
                                aria-label="Search circulars" />
                        </label>

                        <div class="date-range">
                            <label>
                                <span>From:</span>
                                <input id="date-from" type="date"
                                    aria-label="Published from date" />
                            </label>
                            <span class="date-arrow" aria-hidden="true">&rarr;</span>
                            <label>
                                <span>To:</span>
                                <input id="date-to" type="date"
                                    aria-label="Published to date" />
                            </label>
                        </div>

                        <select id="department-filter"
                            aria-label="Filter by department">
                            <option value="">All Departments (Consolidated)</option>
                        </select>

                        <button class="refresh-button" id="refresh" type="button"
                            aria-label="Refresh circulars" title="Refresh">
                            &#8635;
                        </button>
                    </section>

                    <section class="table-card" aria-label="Circular listing">
                        <div class="table-controls">
                            <label>
                                <span>Rows:</span>
                                <select id="rows-per-page" aria-label="Rows per page">
                                    <option value="8">8</option>
                                    <option value="20">20</option>
                                    <option value="50">50</option>
                                </select>
                            </label>
                        </div>

                        <div class="table-scroll">
                            <table>
                                <thead>
                                    <tr>
                                        <th class="number-column">#</th>
                                        <th class="circular-column">Circular No.</th>
                                        <th class="subject-column">Subject &amp; Key Directives</th>
                                        <th class="department-column">Department</th>
                                        <th class="published-column">Published</th>
                                        <th class="annexures-column">Annexure Files</th>
                                        <th class="downloads-column">Downloads &amp; Actions</th>
                                        <th class="actions-column">Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="circular-rows">
                                    <tr>
                                        <td colspan="8" class="table-state">
                                            Loading circulars...
                                        </td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>

                        <footer class="table-footer">
                            <p id="page-summary" aria-live="polite"></p>
                            <nav id="pagination" aria-label="Circular pages"></nav>
                        </footer>
                    </section>

                    <p id="message" class="message" role="status"
                        aria-live="polite"></p>
                </main>
            `;
        }

        attachEvents() {
            this.getElement("#search").addEventListener(
                "input",
                () => this.applyFilters()
            );

            this.getElement("#add-circular").addEventListener(
                "click",
                (event) => this.openUploadDialog(null, event.currentTarget)
            );

            this.getElement("#show-submitted").addEventListener(
                "click",
                () => this.setCircularType("all")
            );

            this.getElement("#circular-type-trigger").addEventListener(
                "click",
                () => this.toggleCircularTypeMenu()
            );

            this.getElement("#circular-type-menu").addEventListener(
                "click",
                (event) => {
                    const option = event.target.closest(
                        "button[data-circular-type]"
                    );

                    if (option) {
                        this.setCircularType(
                            option.dataset.circularType
                        );
                        this.getElement("#circular-type-trigger").focus();
                    }
                }
            );

            this.getElement("#show-drafts").addEventListener(
                "click",
                () => this.setViewMode("drafts")
            );

            this.getElement("#circular-rows").addEventListener(
                "click",
                (event) => {
                    const deleteButton = event.target.closest(
                        "button[data-delete-circular-id]"
                    );

                    if (deleteButton) {
                        const record = this.records.find(
                            (candidate) =>
                                String(candidate.id) ===
                                    deleteButton.dataset.deleteCircularId
                        );

                        if (record) {
                            this.openDeleteDialog(
                                record,
                                deleteButton
                            );
                        }

                        return;
                    }

                    const editButton = event.target.closest(
                        "button[data-edit-circular-id]"
                    );

                    if (!editButton) {
                        return;
                    }

                    const record = this.records.find(
                        (candidate) =>
                            String(candidate.id) ===
                                editButton.dataset.editCircularId
                    );

                    if (record) {
                        this.openUploadDialog(record, editButton);
                    }
                }
            );

            this.getElement("#cancel-delete").addEventListener(
                "click",
                () => this.closeDeleteDialog()
            );

            this.getElement("#confirm-delete").addEventListener(
                "click",
                () => this.confirmDeleteCircular()
            );

            this.getElement("#delete-dialog").addEventListener(
                "click",
                (event) => {
                    if (event.target === this.getElement("#delete-dialog")) {
                        this.closeDeleteDialog();
                    }
                }
            );

            this.getElement("#delete-dialog").addEventListener(
                "keydown",
                (event) => {
                    if (event.key === "Escape") {
                        this.closeDeleteDialog();
                    }
                }
            );

            this.getElement("#close-upload-dialog").addEventListener(
                "click",
                () => this.closeUploadDialog()
            );

            this.getElement("#upload-dialog-content").addEventListener(
                "circular-upload-success",
                (event) => {
                    this.uploadChanged = true;
                    const status =
                        event.detail && event.detail.status ?
                            String(event.detail.status).toLowerCase() : "";
                    const previousStatus =
                        event.detail && event.detail.previousStatus ?
                            String(event.detail.previousStatus)
                                .toLowerCase() : "";
                    const isEditing =
                        Boolean(event.detail && event.detail.isEditing);

                    if (isEditing && status === previousStatus) {
                        this.pendingViewMode = null;
                    }
                    else if (status === DRAFT_STATUS) {
                        this.pendingViewMode = "drafts";
                    }
                    else if (status === SUBMITTED_STATUS) {
                        this.pendingViewMode = "submitted";
                    }
                }
            );

            this.getElement("#upload-dialog-content").addEventListener(
                "circular-upload-close",
                () => this.closeUploadDialog()
            );

            this.getElement("#upload-dialog").addEventListener(
                "click",
                (event) => {
                    if (event.target === this.getElement("#upload-dialog")) {
                        this.closeUploadDialog();
                    }
                }
            );

            this.getElement("#upload-dialog").addEventListener(
                "keydown",
                (event) => {
                    if (event.key === "Escape") {
                        this.closeUploadDialog();
                    }
                }
            );

            this.getElement("#pdf-preview-close").addEventListener(
                "click",
                () => this.closePdfPreview()
            );

            this.getElement("#pdf-preview-backdrop").addEventListener(
                "click",
                (event) => {
                    if (event.target ===
                        this.getElement("#pdf-preview-backdrop")) {

                        this.closePdfPreview();
                    }
                }
            );

            this.getElement("#pdf-preview-backdrop").addEventListener(
                "keydown",
                (event) => {
                    if (event.key === "Escape") {
                        this.closePdfPreview();
                    }
                }
            );

            this.getElement("#pdf-read-confirmation").addEventListener(
                "change",
                (event) => {
                    this.getElement("#pdf-download-button").disabled =
                        !event.target.checked || !this.pdfBlob;
                    this.getElement("#pdf-download-error").textContent = "";
                }
            );

            this.getElement("#pdf-download-button").addEventListener(
                "click",
                () => this.downloadPreviewPDF()
            );

            this.getElement("#year-trigger").addEventListener(
                "click",
                () => this.toggleYearMenu()
            );

            this.getElement("#year-menu").addEventListener(
                "change",
                (event) => {
                    const checkbox = event.target.closest(
                        "input[data-year]"
                    );

                    if (!checkbox) {
                        return;
                    }

                    this.showOldCirculars = false;
                    this.updateOldButton();
                    if (checkbox.checked) {
                        this.selectedYears.add(checkbox.dataset.year);
                    }
                    else {
                        this.selectedYears.delete(checkbox.dataset.year);
                    }
                    this.updateYearFilter();
                    this.applyFilters();
                }
            );

            this.getElement("#year-control").addEventListener(
                "keydown",
                (event) => {
                    if (event.key === "Escape") {
                        this.closeYearMenu();
                        this.getElement("#year-trigger").focus();
                    }
                }
            );

            this.shadowRoot.addEventListener("click", (event) => {
                if (!this.getElement("#year-control").contains(event.target)) {
                    this.closeYearMenu();
                }

                if (!this.getElement(
                    "#circular-type-control"
                ).contains(event.target)) {

                    this.closeCircularTypeMenu();
                }
            });

            this.getElement("#circular-type-control")
                .addEventListener("keydown", (event) => {
                    if (event.key === "Escape") {
                        this.closeCircularTypeMenu();
                        this.getElement("#circular-type-trigger").focus();
                    }
                });

            this.getElement("#department-filter").addEventListener(
                "change",
                (event) => {
                    this.departmentFilter = event.target.value;
                    this.applyFilters();
                }
            );

            for (const selector of ["#date-from", "#date-to"]) {
                const dateInput = this.getElement(selector);

                dateInput.addEventListener(
                    "input",
                    () => this.applyFilters()
                );
                dateInput.addEventListener(
                    "change",
                    () => this.applyFilters()
                );
            }

            this.getElement("#rows-per-page").addEventListener(
                "change",
                (event) => {
                    this.pageSize = Number(event.target.value);
                    this.currentPage = 1;
                    this.renderTable();
                }
            );

            this.getElement("#old-circulars").addEventListener(
                "click",
                () => this.toggleOldCircularView()
            );

            this.getElement("#refresh").addEventListener(
                "click",
                () => this.loadCirculars()
            );

            this.getElement("#pagination").addEventListener(
                "click",
                (event) => {
                    const button = event.target.closest("button[data-page]");

                    if (!button || button.disabled) {
                        return;
                    }

                    this.currentPage = Number(button.dataset.page);
                    this.renderTable();
                }
            );
        }

        getElement(selector) {
            return this.shadowRoot.querySelector(selector);
        }

        getCircularTypeLabel(type = this.circularType) {
            const labels = {
                all: "All Circulars",
                master: "Master Circular",
                monthly: "Month Circular",
                week: "Week Circular"
            };

            return labels[type] || labels.all;
        }

        setCircularType(type) {
            const validTypes = new Set([
                "all", "master", "monthly", "week"
            ]);

            this.circularType = validTypes.has(type) ? type : "all";
            this.getElement("#circular-type-label").textContent =
                this.getCircularTypeLabel();
            this.getElement("#circular-type-trigger").setAttribute(
                "aria-expanded",
                "false"
            );

            for (const option of this.getElement(
                "#circular-type-menu"
            ).querySelectorAll("[data-circular-type]")) {

                option.setAttribute(
                    "aria-checked",
                    String(option.dataset.circularType === this.circularType)
                );
            }

            this.closeCircularTypeMenu();

            if (this.viewMode !== "submitted" ||
                this.showOldCirculars) {

                this.setViewMode("submitted");
            }

            this.applyFilters();
        }

        toggleCircularTypeMenu() {
            const menu = this.getElement("#circular-type-menu");
            const isExpanded =
                this.getElement("#circular-type-trigger")
                    .getAttribute("aria-expanded") === "true";

            menu.hidden = isExpanded;
            this.getElement("#circular-type-trigger").setAttribute(
                "aria-expanded",
                String(!isExpanded)
            );
        }

        closeCircularTypeMenu() {
            this.getElement("#circular-type-menu").hidden = true;
            this.getElement("#circular-type-trigger").setAttribute(
                "aria-expanded",
                "false"
            );
        }

        setViewMode(mode) {
            this.viewMode = mode === "drafts" ? "drafts" : "submitted";

            this.closeCircularTypeMenu();
            this.showOldCirculars = false;
            this.updateOldButton();
            this.getElement("#show-submitted").setAttribute(
                "aria-pressed",
                String(this.viewMode === "submitted")
            );
            this.getElement("#show-drafts").setAttribute(
                "aria-pressed",
                String(this.viewMode === "drafts")
            );
            if (this.viewMode === "drafts") {
                this.selectedYears = new Set();
                this.getElement("#date-from").value = "";
                this.getElement("#date-to").value = "";
            }
            else {
                const currentYear = this.getCurrentFinancialYear();

                this.selectedYears =
                    this.availableYears.includes(currentYear) ?
                        new Set([currentYear]) : new Set();

                this.setCurrentDateRange();
            }

            this.populateYearMenu();
            this.updateYearFilter();
            this.applyFilters();
        }

        toggleOldCircularView() {
            this.closeCircularTypeMenu();
            this.viewMode = "submitted";
            this.circularType = "all";
            this.getElement("#circular-type-label").textContent =
                this.getCircularTypeLabel();
            this.getElement("#show-drafts").setAttribute(
                "aria-pressed",
                "false"
            );

            for (const option of this.getElement(
                "#circular-type-menu"
            ).querySelectorAll("[data-circular-type]")) {

                option.setAttribute(
                    "aria-checked",
                    String(option.dataset.circularType === "all")
                );
            }

            this.showOldCirculars = !this.showOldCirculars;

            if (this.showOldCirculars) {
                this.selectedYears.clear();
                this.getElement("#date-from").value = "";
                this.getElement("#date-to").value = "";
                this.closeYearMenu();
            }
            else {
                const currentYear = this.getCurrentFinancialYear();

                this.selectedYears =
                    this.availableYears.includes(currentYear) ?
                        new Set([currentYear]) : new Set();
                this.setCurrentDateRange();
            }

            this.getElement("#show-submitted").setAttribute(
                "aria-pressed",
                String(!this.showOldCirculars)
            );
            this.updateYearFilter();
            this.updateOldButton();
            this.applyFilters();
        }

        async openUploadDialog(draftRecord = null, trigger = null) {
            const dialog = this.getElement("#upload-dialog");
            const content = this.getElement("#upload-dialog-content");

            this.previousFocus =
                trigger || this.getElement("#add-circular");
            dialog.hidden = false;
            this.getElement("#upload-dialog-title").textContent =
                draftRecord ? "Edit Circular" : "Add Circular";
            this.getElement("#close-upload-dialog").focus();

            content.replaceChildren(
                this.createDialogMessage(
                    "Loading the circular upload form..."
                )
            );

            try {
                await this.loadDocumentUploadExtension();

                const uploadElement =
                    document.createElement("document-upload");

                uploadElement.draftRecord = draftRecord;
                content.replaceChildren(uploadElement);
            }
            catch (error) {
                console.error(
                    "Unable to load the document upload extension.",
                    error
                );
                content.replaceChildren(
                    this.createDialogMessage(
                        "Unable to load the circular upload form. " +
                            "Please try again or contact your administrator.",
                        true
                    )
                );
                this.documentUploadModulePromise = null;
            }
        }

        loadDocumentUploadExtension() {
            if (!this.documentUploadModulePromise) {
                const moduleURL = new URL(
                    "/o/psb-circular-forms/circular-upload/index.js",
                    window.location.origin
                );

                moduleURL.searchParams.set("v", "15");

                this.documentUploadModulePromise = import(moduleURL.href)
                    .then(() => {
                        if (!customElements.get("document-upload")) {
                            throw new Error(
                                "The document upload custom element was not registered."
                            );
                        }
                    })
                    .catch((error) => {
                        this.documentUploadModulePromise = null;

                        throw error;
                    });
            }

            return this.documentUploadModulePromise;
        }

        createDialogMessage(message, isError) {
            const paragraph = document.createElement("p");

            paragraph.className = isError ?
                "upload-dialog-error" : "upload-dialog-loading";
            paragraph.textContent = message;

            return paragraph;
        }

        closeUploadDialog() {
            this.getElement("#upload-dialog").hidden = true;

            if (this.previousFocus && this.previousFocus.isConnected) {
                this.previousFocus.focus();
            }
            else {
                this.getElement("#add-circular").focus();
            }

            this.previousFocus = null;

            if (this.uploadChanged) {
                this.refreshAfterUpload();
            }
        }

        refreshAfterUpload() {
            this.uploadChanged = false;
            if (this.pendingViewMode) {
                this.setViewMode(this.pendingViewMode);
                this.pendingViewMode = null;
            }
            this.loadCirculars();
        }

        async openPdfPreview(url, language, filePath, fileEntryId) {
            this.clearPdfPreviewContent();
            const requestId = ++this.pdfPreviewRequestId;

            this.pdfDownloadFileEntryId = fileEntryId;
            this.pdfDownloadFileName =
                this.asText(filePath).split("/").pop() ||
                `${language.toLowerCase()}-circular.pdf`;
            this.pdfPreviousFocus = this.shadowRoot.activeElement;
            this.getElement("#pdf-preview-title").textContent =
                `${language} Circular`;
            this.getElement("#pdf-preview-frame").src = "about:blank";
            this.getElement("#pdf-read-confirmation").checked = false;
            this.getElement("#pdf-download-button").disabled = true;
            this.getElement("#pdf-download-error").textContent = "";
            this.getElement("#pdf-preview-loading").hidden = false;
            this.getElement("#pdf-preview-loading").textContent =
                "Loading PDF preview...";
            this.getElement("#pdf-preview-loading").classList.remove("error");
            this.getElement("#pdf-reading-timer").textContent = "00:00";
            this.getElement("#pdf-preview-backdrop").hidden = false;
            this.getElement("#pdf-preview-close").focus();
            this.startPdfTimer();

            try {
                const response = await this.fetchWithAuth(
                    url,
                    {
                        method: "GET",
                        credentials: "same-origin",
                        headers: this.getAuthHeaders()
                    }
                );

                if (!response.ok) {
                    throw new Error(
                        `PDF preview failed with HTTP ${response.status}.`
                    );
                }

                const responseBlob = await response.blob();
                const contentType = this.asText(
                    response.headers.get("content-type")
                ).split(";")[0].trim().toLowerCase();

                if (contentType &&
                    contentType !== "application/pdf" &&
                    contentType !== "application/octet-stream" &&
                    contentType !== "binary/octet-stream") {

                    throw new Error(
                        "The document endpoint did not return PDF content."
                    );
                }

                const pdfHeader =
                    await responseBlob.slice(0, 1024).text();

                if (!pdfHeader.includes("%PDF-")) {
                    throw new Error(
                        "The document response is not a valid PDF file."
                    );
                }

                if (requestId !== this.pdfPreviewRequestId) {
                    return;
                }

                this.pdfBlob =
                    responseBlob.type.toLowerCase() === "application/pdf" ?
                        responseBlob :
                        new Blob(
                            [responseBlob],
                            { type: "application/pdf" }
                        );
                this.pdfObjectURL = URL.createObjectURL(this.pdfBlob);

                const previewURL = new URL(this.pdfObjectURL);

                previewURL.hash = "toolbar=0&navpanes=0";
                this.getElement("#pdf-preview-frame").src =
                    previewURL.toString();
                this.getElement("#pdf-preview-loading").hidden = true;
                this.getElement("#pdf-download-button").disabled =
                    !this.getElement("#pdf-read-confirmation").checked;
            }
            catch (error) {
                if (requestId !== this.pdfPreviewRequestId) {
                    return;
                }

                console.error("Could not display circular PDF.", error);
                const loading = this.getElement("#pdf-preview-loading");

                loading.textContent =
                    "Unable to display this PDF: " + error.message;
                loading.classList.add("error");
            }
        }

        clearPdfPreviewContent() {
            if (this.pdfObjectURL) {
                URL.revokeObjectURL(this.pdfObjectURL);
                this.pdfObjectURL = "";
            }

            this.pdfBlob = null;
        }

        startPdfTimer() {
            this.stopPdfTimer();
            this.pdfTimerStartedAt = performance.now();
            this.updatePdfTimer();
            this.pdfElapsedTimerId = window.setInterval(
                () => this.updatePdfTimer(),
                1000
            );
        }

        updatePdfTimer() {
            const elapsedSeconds = Math.floor(
                (performance.now() - this.pdfTimerStartedAt) / 1000
            );

            if (elapsedSeconds >= PDF_PREVIEW_LIMIT_SECONDS) {
                this.closePdfPreview();

                return;
            }

            const minutes = String(
                Math.floor(elapsedSeconds / 60)
            ).padStart(2, "0");
            const seconds = String(elapsedSeconds % 60).padStart(2, "0");

            this.getElement("#pdf-reading-timer").textContent =
                `${minutes}:${seconds}`;
        }

        stopPdfTimer() {
            if (this.pdfElapsedTimerId !== null) {
                window.clearInterval(this.pdfElapsedTimerId);
                this.pdfElapsedTimerId = null;
            }
        }

        closePdfPreview() {
            this.stopPdfTimer();
            this.pdfPreviewRequestId++;
            this.clearPdfPreviewContent();
            this.pdfDownloadFileEntryId = "";
            this.getElement("#pdf-preview-frame").src = "about:blank";
            this.getElement("#pdf-preview-backdrop").hidden = true;

            if (this.pdfPreviousFocus) {
                this.pdfPreviousFocus.focus();
            }
        }

        async downloadPreviewPDF() {
            const button = this.getElement("#pdf-download-button");
            const label = this.getElement("#pdf-download-label");

            if (!this.getElement("#pdf-read-confirmation").checked ||
                !this.pdfBlob || !this.pdfDownloadFileEntryId) {

                return;
            }

            button.disabled = true;
            label.textContent = "Preparing PDF...";

            try {
                const url = new URL(
                    "/o/document-upload/circular/download",
                    window.location.origin
                );

                url.searchParams.set(
                    "fileEntryId",
                    this.pdfDownloadFileEntryId
                );

                const response = await this.fetchWithAuth(
                    url.toString(),
                    {
                        method: "GET",
                        credentials: "same-origin",
                        headers: {
                            ...this.getAuthHeaders(),
                            "Accept": "application/pdf"
                        }
                    }
                );

                if (!response.ok) {
                    const responseText = await response.text();
                    let errorMessage =
                        `Watermarked PDF download failed with HTTP ${response.status}.`;

                    try {
                        const result = JSON.parse(responseText);

                        errorMessage =
                            result.message || errorMessage;
                    }
                    catch (error) {
                        if (responseText) {
                            console.error(
                                "Watermarked PDF endpoint returned a non-JSON error.",
                                error
                            );
                        }
                    }

                    throw new Error(errorMessage);
                }

                const downloadBlob = await response.blob();
                const pdfHeader =
                    await downloadBlob.slice(0, 1024).text();

                if (!pdfHeader.includes("%PDF-")) {
                    throw new Error(
                        "The watermarked download response is not a valid PDF."
                    );
                }

                const fileURL = URL.createObjectURL(
                    downloadBlob
                );
                const downloadLink = document.createElement("a");

                downloadLink.href = fileURL;
                downloadLink.download = this.pdfDownloadFileName;
                document.body.appendChild(downloadLink);
                downloadLink.click();
                downloadLink.remove();
                window.setTimeout(
                    () => URL.revokeObjectURL(fileURL),
                    1000
                );
                this.closePdfPreview();
            }
            catch (error) {
                console.error("Could not download circular PDF.", error);
                this.getElement("#pdf-download-error").textContent =
                    error.message;
            }
            finally {
                label.textContent = "Download";
                button.disabled =
                    !this.getElement("#pdf-read-confirmation").checked ||
                    !this.pdfBlob ||
                    !this.pdfDownloadFileEntryId;
            }
        }

        openDeleteDialog(record, trigger) {
            this.pendingDeleteRecord = record;
            this.deleteDialogPreviousFocus = trigger;
            this.getElement("#delete-circular-number").textContent =
                this.asText(record.circularNumber) || "—";
            this.getElement("#delete-reason").value = "";
            this.getElement("#delete-error").textContent = "";
            this.getElement("#delete-error").hidden = true;
            this.getElement("#delete-dialog").hidden = false;
            this.getElement("#delete-reason").focus();
        }

        closeDeleteDialog() {
            if (this.deleteSubmitting) {
                return;
            }

            this.getElement("#delete-dialog").hidden = true;
            this.pendingDeleteRecord = null;
            this.getElement("#delete-reason").value = "";
            this.getElement("#delete-error").textContent = "";
            this.getElement("#delete-error").hidden = true;

            if (this.deleteDialogPreviousFocus &&
                this.deleteDialogPreviousFocus.isConnected) {

                this.deleteDialogPreviousFocus.focus();
            }

            this.deleteDialogPreviousFocus = null;
        }

        async readJsonResponse(response, operation) {
            const responseText = await response.text();
            let result = {};

            if (responseText) {
                try {
                    result = JSON.parse(responseText);
                }
                catch (error) {
                    if (response.ok) {
                        throw new Error(
                            `${operation} returned invalid JSON.`
                        );
                    }
                }
            }

            if (!result || typeof result !== "object") {
                result = {};
            }

            if (!response.ok) {
                throw new Error(
                    result.message ||
                    result.detail ||
                    result.title ||
                    responseText ||
                    `${operation} failed with HTTP ${response.status}.`
                );
            }

            return result;
        }

        async confirmDeleteCircular() {
            const record = this.pendingDeleteRecord;
            const reason =
                this.getElement("#delete-reason").value.trim();
            const errorElement = this.getElement("#delete-error");
            const confirmButton = this.getElement("#confirm-delete");
            const cancelButton = this.getElement("#cancel-delete");
            const reasonInput = this.getElement("#delete-reason");

            if (!record || this.deleteSubmitting) {
                return;
            }

            if (!reason) {
                errorElement.textContent =
                    "Enter a reason for deleting this circular.";
                errorElement.hidden = false;
                reasonInput.focus();
                return;
            }

            this.deleteSubmitting = true;
            confirmButton.disabled = true;
            cancelButton.disabled = true;
            reasonInput.disabled = true;
            errorElement.textContent = "";
            errorElement.hidden = true;

            try {
                const auditResponse = await this.fetchWithAuth(
                    "/o/document-upload/circular/current-user",
                    {
                        method: "GET",
                        credentials: "same-origin",
                        headers: {
                            ...this.getAuthHeaders(),
                            "Accept": "application/json"
                        }
                    }
                );
                const auditData = await this.readJsonResponse(
                    auditResponse,
                    "Unable to get deletion audit details"
                );

                if (!auditData.screenName || !auditData.updatedAt) {
                    throw new Error(
                        "The current user or deletion time could not be determined."
                    );
                }

                const response = await this.fetchWithAuth(
                    `${OBJECT_API_PATH}/${encodeURIComponent(record.id)}`,
                    {
                        method: "PATCH",
                        credentials: "same-origin",
                        headers: {
                            ...this.getAuthHeaders(),
                            "Content-Type": "application/json",
                            "Accept": "application/json"
                        },
                        body: JSON.stringify({
                            circularStatus: "Deleted",
                            circularDeletedBy: String(auditData.screenName),
                            circularDeleteDateAndTime:
                                String(auditData.updatedAt),
                            circularDeleteReason: reason
                        })
                    }
                );

                await this.readJsonResponse(
                    response,
                    "Unable to mark the circular as deleted"
                );

                const circularNumber =
                    this.asText(record.circularNumber);

                this.deleteSubmitting = false;
                this.closeDeleteDialog();
                const refreshed = await this.loadCirculars();

                if (!refreshed) {
                    return;
                }

                if (this.records.some(
                    (candidate) =>
                        String(candidate.id) === String(record.id)
                )) {
                    this.setMessage(
                        "The circular update completed, but the record is still visible. Check that the Object status value is Deleted.",
                        "error"
                    );
                    return;
                }

                this.setMessage(
                    `Circular ${circularNumber} was marked as deleted.`,
                    "success"
                );
            }
            catch (error) {
                console.error(
                    "Could not mark circular as deleted.",
                    error
                );
                errorElement.textContent = error.message;
                errorElement.hidden = false;
            }
            finally {
                this.deleteSubmitting = false;
                confirmButton.disabled = false;
                cancelButton.disabled = false;
                reasonInput.disabled = false;
            }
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

        async loadCirculars() {
            const body = this.getElement("#circular-rows");

            this.cancelPendingDocumentURLRequests();
            this.documentUrlPromises.clear();
            this.documentURLs.clear();
            this.missingDocumentEntries.clear();
            this.setMessage("", "");
            body.replaceChildren(this.createStateRow("Loading circulars..."));
            this.getElement("#refresh").disabled = true;

            try {
                const records = [];
                let page = 1;
                let lastPage = 1;

                do {
                    const url = new URL(
                        OBJECT_API_PATH,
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
                    }
                    catch (error) {
                        throw new Error(
                            "Circular Data Object API returned invalid JSON."
                        );
                    }

                    if (!response.ok) {
                        throw new Error(
                            result.message ||
                            "Unable to load circular records."
                        );
                    }

                    if (!Array.isArray(result.items)) {
                        throw new Error(
                            "Circular Data Object response has no items list."
                        );
                    }

                    records.push(...result.items);

                    lastPage = Number(result.lastPage);

                    if (!Number.isInteger(lastPage) || lastPage < 1) {
                        throw new Error(
                            "Circular Data Object response has an invalid lastPage."
                        );
                    }

                    page++;
                }
                while (page <= lastPage);

                this.records = records.filter(
                    (record) =>
                        this.getRecordStatus(record) !== "deleted"
                ).sort(
                    (left, right) =>
                        this.getRecordTimestamp(right) -
                        this.getRecordTimestamp(left)
                );

                this.populateFilters();
                this.applyFilters();
                this.setMessage("", "");
                return true;
            }
            catch (error) {
                this.records = [];
                this.filteredRecords = [];
                body.replaceChildren(
                    this.createStateRow(error.message)
                );
                this.getElement("#page-summary").textContent = "";
                this.getElement("#pagination").replaceChildren();
                this.setMessage(
                    "Unable to load circulars: " + error.message,
                    "error"
                );
                return false;
            }
            finally {
                this.getElement("#refresh").disabled = false;
            }
        }

        populateFilters() {
            const departmentSelect =
                this.getElement("#department-filter");
            const recordYears = Array.from(
                new Set(
                    this.records
                        .map((record) => this.asText(record.financialYear))
                        .filter(Boolean)
                )
            ).sort((left, right) => right.localeCompare(left));
            const currentYear = this.getCurrentFinancialYear();
            const currentStartYear = Number(currentYear.slice(0, 4));
            const financialYears = [];

            for (let year = currentStartYear;
                year >= FIRST_FINANCIAL_YEAR; year--) {

                financialYears.push(
                    `${year}-${String(year + 1).slice(-2)}`
                );
            }

            this.availableYears = Array.from(
                new Set([...financialYears, ...recordYears])
            ).sort((left, right) => right.localeCompare(left));

            const departments = Array.from(
                new Set(
                    this.records
                        .map((record) => this.asText(record.departmentName))
                        .filter(Boolean)
                )
            ).sort((left, right) => left.localeCompare(right));

            this.selectedYears =
                this.viewMode === "drafts" ? new Set() :
                !this.showOldCirculars &&
                    this.availableYears.includes(currentYear) ?
                    new Set([currentYear]) : new Set();
            this.populateYearMenu();
            this.updateYearFilter();

            if (!departments.includes(this.departmentFilter)) {
                this.departmentFilter = "";
            }

            departmentSelect.replaceChildren(
                this.createOption("", "All Departments (Consolidated)")
            );

            for (const department of departments) {
                departmentSelect.appendChild(
                    this.createOption(department, department)
                );
            }

            departmentSelect.value = this.departmentFilter;

            if (this.viewMode === "submitted" &&
                !this.showOldCirculars &&
                !this.getElement("#date-from").value &&
                !this.getElement("#date-to").value) {

                this.setCurrentDateRange();
            }
        }

        createOption(value, label) {
            const option = document.createElement("option");

            option.value = value;
            option.textContent = label;

            return option;
        }

        getRecordStatus(record) {
            const value = record && record.circularStatus;

            if (value && typeof value === "object") {
                return String(value.key || value.name || "")
                    .trim()
                    .toLowerCase();
            }

            return String(value || "").trim().toLowerCase();
        }

        isTrue(value) {
            return value === true ||
                ["true", "yes", "1"].includes(
                    this.asText(value).toLowerCase()
                );
        }

        getAnnexureDetails(record) {
            const value = record && record.annexureDetails;

            if (value == null || value === "") {
                return [];
            }

            try {
                const details = typeof value === "string" ?
                    JSON.parse(value) : value;

                if (!Array.isArray(details)) {
                    throw new Error(
                        "Annexure Details must be a JSON array."
                    );
                }

                return details.filter(
                    (annexure) =>
                        annexure &&
                        this.asText(annexure.name) &&
                        this.asText(annexure.fileEntryId)
                );
            }
            catch (error) {
                console.error(
                    "Could not read Annexure Details for circular.",
                    { circularNumber: record.circularNumber, error }
                );

                return null;
            }
        }

        getDateOnly(value) {
            const date = this.asText(value).trim();
            const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(date);

            if (isoMatch) {
                return isoMatch[1];
            }

            const displayMatch = /^(\d{2})-(\d{2})-(\d{4})$/.exec(date);

            return displayMatch ?
                `${displayMatch[3]}-${displayMatch[2]}-${displayMatch[1]}` :
                "";
        }

        isImportantActive(record) {
            if (!this.isTrue(record.important)) {
                return false;
            }

            const importantFromDate =
                this.getDateOnly(record.importantFromDate);
            const importantToDate =
                this.getDateOnly(record.importantToDate);
            const parts = new Intl.DateTimeFormat("en-US", {
                timeZone: "Asia/Kolkata",
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }).formatToParts(new Date());
            const part = (type) =>
                parts.find((item) => item.type === type).value;
            const today =
                `${part("year")}-${part("month")}-${part("day")}`;

            return Boolean(importantFromDate && importantToDate) &&
                importantFromDate <= today &&
                today <= importantToDate;
        }

        applyFilters() {
            const query = this.getElement("#search").value
                .trim()
                .toLocaleLowerCase();
            const dateFrom = this.parseDateFilter(
                this.getElement("#date-from").value
            );
            const dateTo = this.parseDateFilter(
                this.getElement("#date-to").value
            );

            this.filteredRecords = this.records.filter((record) => {
                const year = this.asText(record.financialYear);
                const status = this.getRecordStatus(record);

                if (status === "deleted") {
                    return false;
                }

                if (this.viewMode === "drafts" &&
                    status !== DRAFT_STATUS) {

                    return false;
                }

                if (this.viewMode === "submitted" &&
                    status === DRAFT_STATUS) {

                    return false;
                }

                if (this.circularType === "master" &&
                    !matchesMasterCircular(record)) {

                    return false;
                }

                if (this.circularType === "monthly" &&
                    !matchesMonthlyCircular(record)) {

                    return false;
                }

                if (this.circularType === "week" &&
                    !matchesWeekCircular(record)) {

                    return false;
                }

                if (this.showOldCirculars) {
                    if (!year || year === this.getCurrentFinancialYear()) {
                        return false;
                    }
                }
                else if (this.selectedYears.size &&
                    !this.selectedYears.has(year)) {
                    return false;
                }

                if (this.departmentFilter &&
                    this.asText(record.departmentName) !==
                        this.departmentFilter) {

                    return false;
                }

                const date = this.parseDateFilter(
                    this.getPublishedDate(record)
                );

                if (dateFrom !== null &&
                    (date === null || date < dateFrom)) {
                    return false;
                }

                if (dateTo !== null &&
                    (date === null || date > dateTo)) {
                    return false;
                }

                if (query) {
                    const searchable = [
                        record.circularNumber,
                        record.englishTitle,
                        record.hindiTitle,
                        record.departmentName,
                        record.departmentReferenceNumber,
                        record.financialYear
                    ].map((value) => this.asText(value))
                        .join(" ")
                        .toLocaleLowerCase();

                    if (!searchable.includes(query)) {
                        return false;
                    }
                }

                return true;
            });

            this.currentPage = 1;
            this.renderTable();
        }

        renderTable() {
            const body = this.getElement("#circular-rows");
            const total = this.filteredRecords.length;
            const totalPages = Math.max(
                1,
                Math.ceil(total / this.pageSize)
            );

            this.currentPage = Math.min(this.currentPage, totalPages);

            if (!total) {
                body.replaceChildren(
                    this.createStateRow(
                        this.viewMode === "drafts" ?
                            "No saved drafts match your filters." :
                        this.records.length ?
                            "No circulars match your filters." :
                            "No circulars are available."
                    )
                );
            }
            else {
                const start = (this.currentPage - 1) * this.pageSize;
                const pageRecords = this.filteredRecords.slice(
                    start,
                    start + this.pageSize
                );
                const fragment = document.createDocumentFragment();

                pageRecords.forEach((record, index) => {
                    fragment.appendChild(
                        this.createRecordRow(record, start + index + 1)
                    );
                });

                body.replaceChildren(fragment);
            }

            const first = total ? (this.currentPage - 1) *
                this.pageSize + 1 : 0;
            const last = Math.min(
                this.currentPage * this.pageSize,
                total
            );

            this.getElement("#page-summary").textContent =
                `Showing ${first} to ${last} of ${total} entries.`;

            this.renderPagination(totalPages);
        }

        createRecordRow(record, number) {
            const row = document.createElement("tr");
            const numberCell = this.createCell("row-number", String(number));
            const circularCell = document.createElement("td");
            const circularNumber = document.createElement("strong");
            const circularNumberLine = document.createElement("div");

            circularNumberLine.className = "circular-number-line";
            circularNumber.textContent =
                this.asText(record.circularNumber) || "—";
            circularNumberLine.appendChild(circularNumber);

            if (this.isImportantActive(record)) {

                const importantIndicator =
                    document.createElement("span");

                importantIndicator.className = "important-indicator";
                importantIndicator.setAttribute("role", "img");
                importantIndicator.setAttribute(
                    "aria-label",
                    "Important circular"
                );
                importantIndicator.title = "Important circular";
                importantIndicator.textContent = "★";
                circularNumberLine.appendChild(importantIndicator);
            }

            circularCell.appendChild(circularNumberLine);

            const subjectCell = this.createCell(
                "subject-cell",
                this.asText(record.englishTitle) ||
                    this.asText(record.hindiTitle) ||
                    "—"
            );

            const departmentCell = document.createElement("td");
            const departmentName = document.createElement("strong");
            const reference = document.createElement("small");

            departmentName.textContent =
                this.asText(record.departmentName) || "—";
            reference.textContent =
                record.departmentReferenceNumber ?
                    "Ref: " + this.asText(
                        record.departmentReferenceNumber
                    ) : "";
            departmentCell.append(departmentName, reference);

            const publishedCell = document.createElement("td");
            const publishedDate = document.createElement("strong");
            const publishedTime = document.createElement("small");
            const dateInfo = this.getPublishedDisplay(record);

            publishedDate.textContent = dateInfo.date;
            publishedTime.textContent = dateInfo.time;
            publishedCell.append(publishedDate, publishedTime);

            const downloadsCell = document.createElement("td");
            const downloads = document.createElement("div");
            const annexuresCell = document.createElement("td");
            const annexures = document.createElement("div");

            downloads.className = "downloads";
            annexures.className = "downloads annexure-downloads";

            const annexureDetails =
                this.getAnnexureDetails(record);

            if (annexureDetails === null) {
                annexures.textContent = "Annexure data unavailable";
            }
            else if (annexureDetails.length) {
                for (const annexure of annexureDetails) {
                    this.appendFileLink(
                        annexures,
                        annexure.fileEntryId,
                        annexure.url || annexure.filePath ||
                            annexure.fileName,
                        annexure.name,
                        annexure.name
                    );
                }
            }
            else {
                annexures.textContent = "—";
            }

            annexuresCell.appendChild(annexures);

            this.appendFileLink(
                downloads,
                record.englishFileEntryID,
                record.englishFilePath,
                "Eng",
                "English"
            );
            this.appendFileLink(
                downloads,
                record.hindiFileEntryID,
                record.hindiFilePath,
                "हिंदी",
                "Hindi"
            );

            if (!downloads.childElementCount) {
                downloads.textContent = "—";
            }

            downloadsCell.appendChild(downloads);

            const actionsCell = document.createElement("td");

            if (record.id != null) {
                const editButton = document.createElement("button");
                const deleteButton = document.createElement("button");
                const actions = document.createElement("div");

                actions.className = "row-actions";
                editButton.className = "edit-draft-button";
                editButton.type = "button";
                editButton.dataset.editCircularId = String(record.id);
                editButton.textContent = "Edit";
                deleteButton.className = "delete-circular-button";
                deleteButton.type = "button";
                deleteButton.dataset.deleteCircularId =
                    String(record.id);
                deleteButton.textContent = "Delete";
                actions.append(editButton, deleteButton);
                actionsCell.appendChild(actions);
            }
            else {
                actionsCell.textContent = "—";
            }

            row.append(
                numberCell,
                circularCell,
                subjectCell,
                departmentCell,
                publishedCell,
                annexuresCell,
                downloadsCell,
                actionsCell
            );

            return row;
        }

        appendFileLink(
            container,
            fileEntryIdValue,
            filePath,
            label,
            language
        ) {
            const fileEntryId = this.asText(fileEntryIdValue).trim();

            if (!fileEntryId ||
                this.missingDocumentEntries.has(fileEntryId)) {

                return;
            }

            const link = document.createElement("a");

            link.className = "file-link";
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.setAttribute(
                "aria-label",
                `Open ${language} circular document`
            );

            const cachedURL = this.documentURLs.get(fileEntryId);

            if (cachedURL) {
                link.href = cachedURL;
                link.dataset.ready = "true";
            }
            else {
                link.classList.add("file-link-pending");
                link.setAttribute("aria-disabled", "true");
            }

            const badge = document.createElement("span");

            badge.className = "file-badge";
            badge.textContent = this.getFileType(filePath);

            const languageLabel = document.createElement("span");

            languageLabel.textContent = label;
            link.append(badge, languageLabel);
            container.appendChild(link);

            link.addEventListener("click", (event) => {
                if (!link.dataset.ready) {
                    event.preventDefault();

                    return;
                }

                if (this.getFileType(filePath) === "PDF") {
                    event.preventDefault();
                    this.openPdfPreview(
                        link.href,
                        language,
                        filePath,
                        fileEntryId
                    );
                }
            });

            if (cachedURL) {
                return;
            }

            this.resolveDocumentURL(fileEntryId)
                .then((url) => {
                    this.documentURLs.set(fileEntryId, url);
                    link.href = url;
                    link.dataset.ready = "true";
                    link.removeAttribute("aria-disabled");
                    link.classList.remove("file-link-pending");
                })
                .catch((error) => {
                    this.missingDocumentEntries.add(fileEntryId);
                    console.warn(
                        "Could not resolve circular document download URL.",
                        { fileEntryId, error }
                    );
                    link.remove();

                    if (!container.querySelector(".file-link")) {
                        container.textContent = "—";
                    }
                });
        }

        resolveDocumentURL(fileEntryId) {
            let urlPromise =
                this.documentUrlPromises.get(fileEntryId);

            if (!urlPromise) {
                urlPromise = new Promise((resolve, reject) => {
                    this.pendingDocumentURLRequests.set(fileEntryId, {
                        resolve,
                        reject
                    });
                })
                    .catch((error) => {
                        if (this.documentUrlPromises.get(fileEntryId) ===
                            urlPromise) {

                            this.documentUrlPromises.delete(fileEntryId);
                        }

                        throw error;
                    });
                this.documentUrlPromises.set(fileEntryId, urlPromise);

                if (!this.documentURLBatchScheduled) {
                    this.documentURLBatchScheduled = true;
                    queueMicrotask(
                        () => this.flushDocumentURLRequests()
                    );
                }
            }

            return urlPromise;
        }

        cancelPendingDocumentURLRequests() {
            for (const request of
                    this.pendingDocumentURLRequests.values()) {

                request.reject(
                    new Error("Document URL lookup was cancelled.")
                );
            }

            this.pendingDocumentURLRequests.clear();
        }

        async flushDocumentURLRequests() {
            this.documentURLBatchScheduled = false;

            const batch = Array.from(
                this.pendingDocumentURLRequests.entries()
            ).slice(0, 50);

            for (const [fileEntryId] of batch) {
                this.pendingDocumentURLRequests.delete(fileEntryId);
            }

            if (!batch.length) {
                return;
            }

            try {
                const urlByFileEntryId =
                    await this.fetchDocumentURLs(
                        batch.map(([fileEntryId]) => fileEntryId)
                    );

                for (const [fileEntryId, request] of batch) {
                    const contentURL =
                        urlByFileEntryId.get(fileEntryId);

                    if (!contentURL) {
                        request.reject(
                            new Error(
                                "The document is unavailable to this user."
                            )
                        );
                    }
                    else {
                        request.resolve(contentURL);
                    }
                }
            }
            catch (error) {
                for (const [, request] of batch) {
                    request.reject(error);
                }
            }

            if (this.pendingDocumentURLRequests.size &&
                !this.documentURLBatchScheduled) {

                this.documentURLBatchScheduled = true;
                queueMicrotask(
                    () => this.flushDocumentURLRequests()
                );
            }
        }

        async fetchDocumentURLs(fileEntryIds) {
            const url = new URL(
                HEADLESS_DOCUMENTS_PATH,
                window.location.origin
            );

            for (const fileEntryId of fileEntryIds) {
                url.searchParams.append("fileEntryIds", fileEntryId);
            }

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
            let document;

            try {
                document = JSON.parse(responseText);
            }
            catch (error) {
                throw new Error(
                    "Document metadata API returned invalid JSON."
                );
            }

            if (!response.ok) {
                throw new Error(
                    document.message ||
                    `Document metadata API returned HTTP ${response.status}.`
                );
            }

            if (!Array.isArray(document.items)) {
                throw new Error(
                    "Document metadata API response has no items list."
                );
            }

            const requestedFileEntryIds =
                new Set(fileEntryIds);
            const urlByFileEntryId = new Map();

            for (const item of document.items) {
                const fileEntryId =
                    this.asText(item && item.fileEntryId).trim();
                const contentUrl =
                    this.asText(item && item.contentUrl).trim();

                if (!requestedFileEntryIds.has(fileEntryId) ||
                    !contentUrl) {
                    continue;
                }

                const contentURL = new URL(
                    contentUrl,
                    window.location.origin
                );

                if (contentURL.origin === window.location.origin) {
                    urlByFileEntryId.set(
                        fileEntryId, contentURL.toString()
                    );
                }
            }

            return urlByFileEntryId;
        }

        getFileType(filePath) {
            const fileName = this.asText(filePath).split("/").pop();
            const extension = fileName.includes(".") ?
                fileName.split(".").pop().toUpperCase() : "";

            return extension.slice(0, 4) || "FILE";
        }

        createCell(className, value) {
            const cell = document.createElement("td");

            cell.className = className;
            cell.textContent = value;

            return cell;
        }

        createStateRow(message) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");

            cell.className = "table-state";
            cell.colSpan = 8;
            cell.textContent = message;
            row.appendChild(cell);

            return row;
        }

        renderPagination(totalPages) {
            const pagination = this.getElement("#pagination");
            const fragment = document.createDocumentFragment();
            const addButton = (label, page, disabled, current) => {
                const button = document.createElement("button");

                button.type = "button";
                button.textContent = label;
                button.dataset.page = String(page);
                button.disabled = disabled;

                if (current) {
                    button.classList.add("current");
                    button.setAttribute("aria-current", "page");
                }

                fragment.appendChild(button);
            };

            addButton(
                "Prev",
                Math.max(1, this.currentPage - 1),
                this.currentPage <= 1,
                false
            );

            const pages = new Set([1, totalPages]);

            for (let page = this.currentPage - 1;
                page <= this.currentPage + 1; page++) {

                if (page >= 1 && page <= totalPages) {
                    pages.add(page);
                }
            }

            let previousPage = 0;

            for (const page of Array.from(pages).sort((a, b) => a - b)) {
                if (previousPage && page - previousPage > 1) {
                    const ellipsis = document.createElement("span");

                    ellipsis.className = "pagination-ellipsis";
                    ellipsis.textContent = "...";
                    fragment.appendChild(ellipsis);
                }

                addButton(
                    String(page),
                    page,
                    false,
                    page === this.currentPage
                );

                previousPage = page;
            }

            addButton(
                "Next",
                Math.min(totalPages, this.currentPage + 1),
                this.currentPage >= totalPages,
                false
            );

            pagination.replaceChildren(fragment);
        }

        getPublishedDate(record) {
            const value = this.asText(record.circularDate).slice(0, 10);

            if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
                return value;
            }

            const createdDate = this.asText(record.dateCreated).slice(0, 10);

            return /^\d{4}-\d{2}-\d{2}$/.test(createdDate) ?
                createdDate : "";
        }

        parseDateFilter(value) {
            const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(
                this.asText(value)
            );

            if (!match) {
                return null;
            }

            const year = Number(match[1]);
            const month = Number(match[2]);
            const day = Number(match[3]);
            const timestamp = Date.UTC(year, month - 1, day);
            const parsedDate = new Date(timestamp);

            if (parsedDate.getUTCFullYear() !== year ||
                parsedDate.getUTCMonth() !== month - 1 ||
                parsedDate.getUTCDate() !== day) {

                return null;
            }

            return timestamp;
        }

        getPublishedDisplay(record) {
            const date = this.getPublishedDate(record);
            let dateText = "—";

            if (date) {
                const [year, month, day] = date.split("-");

                dateText = `${day}-${month}-${year}`;
            }

            // Liferay Object dateCreated provides the displayed time; format it in India time.
            const createdDate = this.asText(record.dateCreated);
            let timeText = "";

            if (createdDate) {
                const parsed = new Date(createdDate);

                if (!Number.isNaN(parsed.getTime())) {
                    timeText = new Intl.DateTimeFormat("en-US", {
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: true,
                        timeZone: "Asia/Kolkata"
                    }).format(parsed);
                }
            }

            return { date: dateText, time: timeText };
        }

        getRecordTimestamp(record) {
            const value = this.asText(record.dateCreated) ||
                this.getPublishedDate(record);
            const timestamp = new Date(value).getTime();

            return Number.isNaN(timestamp) ? 0 : timestamp;
        }

        getCurrentFinancialYear() {
            const parts = new Intl.DateTimeFormat("en-US", {
                timeZone: "Asia/Kolkata",
                year: "numeric",
                month: "numeric"
            }).formatToParts(new Date());
            const year = Number(
                parts.find((part) => part.type === "year").value
            );
            const month = Number(
                parts.find((part) => part.type === "month").value
            );
            const startYear = month >= 4 ? year : year - 1;

            return `${startYear}-${String(startYear + 1).slice(-2)}`;
        }

        setCurrentDateRange() {
            const startYear = this.getCurrentFinancialYear().slice(0, 4);
            const todayParts = new Intl.DateTimeFormat("en-US", {
                timeZone: "Asia/Kolkata",
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }).formatToParts(new Date());
            const today = [
                todayParts.find((part) => part.type === "year").value,
                todayParts.find((part) => part.type === "month").value,
                todayParts.find((part) => part.type === "day").value
            ].join("-");

            this.getElement("#date-from").value =
                `${startYear}-04-01`;
            this.getElement("#date-to").value = today;
        }

        formatFinancialYear(value) {
            const match = /^(\d{4})-(\d{2})$/.exec(value);

            return match ?
                `${match[1]} - 20${match[2]}` : value;
        }

        populateYearMenu() {
            const menu = this.getElement("#year-menu");
            const fragment = document.createDocumentFragment();

            for (const year of this.availableYears) {
                const option = document.createElement("label");
                const checkbox = document.createElement("input");
                const label = document.createElement("span");

                option.className = "year-option";
                checkbox.type = "checkbox";
                checkbox.dataset.year = year;
                checkbox.checked = this.selectedYears.has(year);
                checkbox.disabled = this.showOldCirculars;
                label.textContent = this.formatFinancialYear(year);
                option.append(checkbox, label);
                fragment.appendChild(option);
            }

            menu.replaceChildren(fragment);
        }

        updateYearFilter() {
            const button = this.getElement("#year-trigger");
            const summary = this.getElement("#year-summary");
            const selectedYears = this.availableYears.filter(
                (year) => this.selectedYears.has(year)
            );

            button.disabled = this.showOldCirculars;

            if (!selectedYears.length) {
                summary.textContent = "All years";
            }
            else if (selectedYears.length === 1) {
                summary.textContent =
                    this.formatFinancialYear(selectedYears[0]);
            }
            else {
                summary.textContent =
                    `${selectedYears.length} years selected`;
            }

            for (const checkbox of
                this.getElement("#year-menu").querySelectorAll(
                    "input[data-year]"
                )) {

                checkbox.checked =
                    this.selectedYears.has(checkbox.dataset.year);
                checkbox.disabled = this.showOldCirculars;
            }
        }

        toggleYearMenu() {
            if (this.showOldCirculars) {
                return;
            }

            const menu = this.getElement("#year-menu");

            menu.hidden = !menu.hidden;
            this.getElement("#year-trigger").setAttribute(
                "aria-expanded",
                String(!menu.hidden)
            );
        }

        closeYearMenu() {
            this.getElement("#year-menu").hidden = true;
            this.getElement("#year-trigger").setAttribute(
                "aria-expanded",
                "false"
            );
        }

        asText(value) {
            return value == null ? "" : String(value);
        }

        updateOldButton() {
            const button = this.getElement("#old-circulars");

            button.textContent = this.showOldCirculars ?
                "Current Circulars" : "Old Circulars";
            button.setAttribute(
                "aria-pressed",
                String(this.showOldCirculars)
            );
        }

        setMessage(message, type) {
            const element = this.getElement("#message");

            element.textContent = message;
            element.className = type ?
                `message ${type}` : "message";
        }
    }

    if (!customElements.get("psb-circular-forms")) {
        customElements.define("psb-circular-forms", CircularsListing);
    }
})();
