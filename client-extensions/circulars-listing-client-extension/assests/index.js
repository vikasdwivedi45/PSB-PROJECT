(function () {
    "use strict";

    const OBJECT_API_PATH = "/o/c/psbcirculardatas/";
    const HEADLESS_DOCUMENTS_PATH =
        "/o/headless-delivery/v1.0/documents/";
    const PAGE_SIZE = 8;
    const FIRST_FINANCIAL_YEAR = 2016;
    const PDF_PREVIEW_LIMIT_SECONDS = 5 * 60;

    class CircularsListing extends HTMLElement {

        constructor() {
            super();

            this.attachShadow({ mode: "open" });

            this.records = [];
            this.filteredRecords = [];
            this.currentPage = 1;
            this.pageSize = PAGE_SIZE;
            this.selectedYears = new Set();
            this.availableYears = [];
            this.departmentFilter = "";
            this.showOldCirculars = false;
            this.documentUrlPromises = new Map();
            this.documentURLs = new Map();
            this.missingDocumentEntries = new Set();
            this.documentUploadModulePromise = null;
            this.uploadChanged = false;
            this.previousFocus = null;
            this.pdfElapsedTimerId = null;
            this.pdfTimerStartedAt = 0;
            this.pdfDownloadFileEntryId = "";
            this.pdfDownloadFileName = "";
            this.pdfPreviousFocus = null;
            this.pdfBlob = null;
            this.pdfObjectURL = "";
            this.pdfPreviewRequestId = 0;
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

            stylesheetURL.searchParams.set("v", "5");
            this.shadowRoot.innerHTML = `
                <link rel="stylesheet"
                    href="${stylesheetURL.href}" />
                <main class="circulars">
                    <header class="page-header">
                        <div>
                            <h1>Circulars</h1>
                            <nav aria-label="Breadcrumb">
                                <span>Dashboard</span>
                                <span class="breadcrumb-separator">&gt;</span>
                                <span class="breadcrumb-current">Circulars</span>
                            </nav>
                        </div>
                        <div class="header-actions">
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
                                        <th class="downloads-column">Downloads &amp; Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="circular-rows">
                                    <tr>
                                        <td colspan="6" class="table-state">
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
                () => this.openUploadDialog()
            );

            this.getElement("#close-upload-dialog").addEventListener(
                "click",
                () => this.closeUploadDialog()
            );

            this.getElement("#upload-dialog-content").addEventListener(
                "circular-upload-success",
                () => {
                    this.uploadChanged = true;

                    if (this.getElement("#upload-dialog").hidden) {
                        this.refreshAfterUpload();
                    }
                }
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
            });

            this.getElement("#department-filter").addEventListener(
                "change",
                (event) => {
                    this.departmentFilter = event.target.value;
                    this.applyFilters();
                }
            );

            this.getElement("#date-from").addEventListener(
                "change",
                () => this.applyFilters()
            );

            this.getElement("#date-to").addEventListener(
                "change",
                () => this.applyFilters()
            );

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
                () => {
                    this.showOldCirculars = !this.showOldCirculars;

                    if (this.showOldCirculars) {
                        this.selectedYears.clear();
                        this.getElement("#date-from").value = "";
                        this.getElement("#date-to").value = "";
                        this.closeYearMenu();
                    }
                    else {
                        const currentYear =
                            this.getCurrentFinancialYear();

                        this.selectedYears =
                            this.availableYears.includes(currentYear) ?
                                new Set([currentYear]) : new Set();
                        this.setCurrentDateRange();
                    }

                    this.updateYearFilter();
                    this.updateOldButton();
                    this.applyFilters();
                }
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

        async openUploadDialog() {
            const dialog = this.getElement("#upload-dialog");
            const content = this.getElement("#upload-dialog-content");

            this.previousFocus = this.getElement("#add-circular");
            dialog.hidden = false;
            this.getElement("#close-upload-dialog").focus();

            if (content.querySelector("document-upload")) {
                return;
            }

            content.replaceChildren(
                this.createDialogMessage(
                    "Loading the circular upload form..."
                )
            );

            try {
                await this.loadDocumentUploadExtension();

                const uploadElement =
                    document.createElement("document-upload");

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
                    "/o/document-upload-client-extension/index.js",
                    window.location.origin
                );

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

            if (this.previousFocus) {
                this.previousFocus.focus();
            }

            if (this.uploadChanged) {
                this.refreshAfterUpload();
            }
        }

        refreshAfterUpload() {
            this.uploadChanged = false;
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

                this.records = records.sort(
                    (left, right) =>
                        this.getRecordTimestamp(right) -
                        this.getRecordTimestamp(left)
                );

                this.populateFilters();
                this.applyFilters();
                this.setMessage("", "");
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

            if (!this.showOldCirculars &&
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

        applyFilters() {
            const query = this.getElement("#search").value
                .trim()
                .toLocaleLowerCase();
            const dateFrom = this.getElement("#date-from").value;
            const dateTo = this.getElement("#date-to").value;

            this.filteredRecords = this.records.filter((record) => {
                const year = this.asText(record.financialYear);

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

                const date = this.getPublishedDate(record);

                if (dateFrom && (!date || date < dateFrom)) {
                    return false;
                }

                if (dateTo && (!date || date > dateTo)) {
                    return false;
                }

                if (query) {
                    const searchable = [
                        record.circularNumber,
                        record.englishTitle,
                        record.hindiTitle,
                        record.departmentName,
                        record.departmentReferenceNumbe,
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

            circularNumber.textContent =
                this.asText(record.circularNumber) || "—";
            circularCell.appendChild(circularNumber);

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
                record.departmentReferenceNumbe ?
                    "Ref: " + this.asText(
                        record.departmentReferenceNumbe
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

            downloads.className = "downloads";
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

            row.append(
                numberCell,
                circularCell,
                subjectCell,
                departmentCell,
                publishedCell,
                downloadsCell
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
                urlPromise = this.fetchDocumentURL(fileEntryId)
                    .catch((error) => {
                        this.documentUrlPromises.delete(fileEntryId);

                        throw error;
                    });
                this.documentUrlPromises.set(fileEntryId, urlPromise);
            }

            return urlPromise;
        }

        async fetchDocumentURL(fileEntryId) {
            const url = new URL(
                HEADLESS_DOCUMENTS_PATH +
                    encodeURIComponent(fileEntryId),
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
            const responseText = await response.text();
            let document;

            try {
                document = JSON.parse(responseText);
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

            const contentUrl = this.asText(document.contentUrl).trim();

            if (!contentUrl) {
                throw new Error(
                    "Liferay Documents API did not return a content URL."
                );
            }

            const contentURL = new URL(
                contentUrl,
                window.location.origin
            );

            if (contentURL.origin !== window.location.origin) {
                throw new Error(
                    "Liferay returned a document URL outside this portal."
                );
            }

            return contentURL.toString();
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
            cell.colSpan = 6;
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

    if (!customElements.get("circulars-listing")) {
        customElements.define("circulars-listing", CircularsListing);
    }
})();
