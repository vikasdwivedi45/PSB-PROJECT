
package com.documentupload.resource;

import com.liferay.document.library.kernel.model.DLFolderConstants;
import com.liferay.document.library.kernel.service.DLAppService;
import com.liferay.petra.string.StringPool;
import com.liferay.portal.kernel.exception.PortalException;
import com.liferay.portal.kernel.json.JSONFactoryUtil;
import com.liferay.portal.kernel.json.JSONObject;
import com.liferay.portal.kernel.log.Log;
import com.liferay.portal.kernel.log.LogFactoryUtil;
import com.liferay.portal.kernel.model.Group;
import com.liferay.portal.kernel.model.User;
import com.liferay.portal.kernel.repository.model.FileEntry;
import com.liferay.portal.kernel.repository.model.Folder;
import com.liferay.portal.kernel.service.GroupLocalService;
import com.liferay.portal.kernel.service.ServiceContext;
import com.liferay.portal.kernel.service.UserLocalService;
import com.liferay.portal.kernel.util.MimeTypesUtil;
import com.liferay.portal.kernel.util.PortalUtil;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.PDPageContentStream.AppendMode;
import org.apache.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.util.Matrix;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

import java.net.URLDecoder;

import java.nio.charset.StandardCharsets;

import java.text.Normalizer;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

import java.util.regex.Pattern;

import jakarta.servlet.http.HttpServletRequest;

import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import org.osgi.service.component.annotations.Component;
import org.osgi.service.component.annotations.Reference;

@Component(
    property = {
        "osgi.jaxrs.resource=true",
        "osgi.jaxrs.application.select=(osgi.jaxrs.name=DocumentUpload.Rest)"
    },
    service = DocumentUploadResource.class
)
@Path("/circular")
public class DocumentUploadResource {

    private static final Log _log =
        LogFactoryUtil.getLog(DocumentUploadResource.class);

    private static final long MAX_FILE_SIZE =
        10L * 1024L * 1024L;

    private static final Object _UPLOAD_LOCK = new Object();

    private static final String CIRCULARS_FOLDER = "Circulars";

    private static final Set<String> ALLOWED_EXTENSIONS =
        new HashSet<>(
            Arrays.asList(
                "pdf", "doc", "docx",
                "xls", "xlsx", "jpg", "jpeg"
            )
        );

    private static final Pattern YEAR_PATTERN =
        Pattern.compile("^\\d{4}-\\d{2}$");

    private static final Pattern REFERENCE_PATTERN =
        Pattern.compile("^[\\p{L}\\p{N}/._-]{1,100}$");

    @Reference
    private DLAppService _dlAppService;

    @Reference
    private GroupLocalService _groupLocalService;

    @Reference
    private UserLocalService _userLocalService;

    /*
     * GET:
     * /o/document-upload/circular/details
     */
    @GET
    @Path("/details")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getCircularDetails(
        @QueryParam("department") String department,
        @Context HttpServletRequest request) {

        try {

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return error(
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to continue."
                );
            }

            department = normalizeDepartment(department);

            if (!isValidDepartment(department)) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid department selected."
                );
            }

            long globalGroupId = getGlobalGroupId(request);

            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                CIRCULARS_FOLDER
            );

            if (circularsFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "Circulars folder not found."
                );
            }

            Folder departmentFolder = findFolder(
                globalGroupId,
                circularsFolder.getFolderId(),
                department
            );

            if (departmentFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "The department folder does not exist in Documents and Media. " +
                        "Please create it under Circulars before uploading."
                );
            }

            String currentFinancialYear =
                getCurrentFinancialYear();

            Folder currentYearFolder = findFolder(
                globalGroupId,
                departmentFolder.getFolderId(),
                currentFinancialYear
            );

            if (currentYearFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "Current financial year folder not found: " +
                        currentFinancialYear
                );
            }

            Folder englishFolder = findFolder(
                globalGroupId,
                currentYearFolder.getFolderId(),
                "English"
            );

            Folder hindiFolder = findFolder(
                globalGroupId,
                currentYearFolder.getFolderId(),
                "Hindi"
            );

            if (englishFolder == null || hindiFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "English or Hindi folder is missing."
                );
            }

            JSONObject json =
                JSONFactoryUtil.createJSONObject();

            json.put("success", true);
            json.put("department", department);
            json.put("year", currentYearFolder.getName());

            return Response.ok(json.toString()).build();

        }
        catch (Exception exception) {

            _log.error(
                "Unable to retrieve circular details.",
                exception
            );

            return error(
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to retrieve circular details."
            );
        }
    }

    /*
     * GET:
     * /o/document-upload/circular/download?fileEntryId={id}
     */
    @GET
    @Path("/download")
    @Produces("application/pdf")
    public Response downloadWatermarkedCircular(
        @QueryParam("fileEntryId") long fileEntryId,
        @Context HttpServletRequest request) {

        try {
            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return error(
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to download this circular."
                );
            }

            if (fileEntryId <= 0) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "A valid document ID is required."
                );
            }

            FileEntry fileEntry =
                _dlAppService.getFileEntry(fileEntryId);

            if (!"pdf".equals(getExtension(fileEntry.getFileName()))) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Only PDF circulars can be downloaded from this endpoint."
                );
            }

            User user = _userLocalService.getUser(userId);
            String screenName = user.getScreenName();

            if (screenName == null || screenName.trim().isEmpty()) {
                return error(
                    Response.Status.INTERNAL_SERVER_ERROR,
                    "Unable to identify the signed-in user for the watermark."
                );
            }

            String downloadDate = LocalDate.now(
                    ZoneId.of("Asia/Kolkata")
                ).format(
                    DateTimeFormatter.ofPattern(
                        "dd-MM-yyyy",
                        Locale.ROOT
                    )
                );

            try (
                InputStream inputStream = fileEntry.getContentStream();
                PDDocument document =
                    Loader.loadPDF(inputStream.readAllBytes());
                ByteArrayOutputStream outputStream =
                    new ByteArrayOutputStream()
            ) {
                addDownloadWatermark(
                    document,
                    screenName,
                    downloadDate
                );

                document.save(outputStream);

                return Response.ok(outputStream.toByteArray())
                    .type("application/pdf")
                    .header("Content-Disposition", "attachment")
                    .header("Cache-Control", "private, no-store")
                    .header("X-Content-Type-Options", "nosniff")
                    .build();
            }
        }
        catch (Exception exception) {
            _log.error(
                "Unable to create a watermarked circular download.",
                exception
            );

            return error(
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to prepare the watermarked PDF. Please contact an administrator."
            );
        }
    }

    private void addDownloadWatermark(
        PDDocument document,
        String screenName,
        String downloadDate)
        throws java.io.IOException {

        PDFont font = new PDType1Font(
            Standard14Fonts.FontName.HELVETICA_BOLD
        );
        String userLine = "Downloaded by: " + screenName;
        String dateLine = "Downloaded on: " + downloadDate;

        for (PDPage page : document.getPages()) {
            float pageWidth = page.getMediaBox().getWidth();
            float pageHeight = page.getMediaBox().getHeight();
            float fontSize = Math.min(
                20f,
                Math.max(12f, pageWidth / 40f)
            );
            float textWidth = Math.max(
                font.getStringWidth(userLine),
                font.getStringWidth(dateLine)
            ) / 1000f * fontSize;
            float maxTextWidth = pageWidth * 0.9f;

            if (textWidth > maxTextWidth) {
                fontSize *= maxTextWidth / textWidth;
                textWidth = maxTextWidth;
            }

            PDExtendedGraphicsState graphicsState =
                new PDExtendedGraphicsState();

            graphicsState.setNonStrokingAlphaConstant(0.2f);

            try (PDPageContentStream contentStream =
                    new PDPageContentStream(
                        document,
                        page,
                        AppendMode.APPEND,
                        true,
                        true
                    )) {

                contentStream.saveGraphicsState();
                contentStream.setGraphicsStateParameters(graphicsState);
                contentStream.setNonStrokingColor(0.41f, 0.41f, 0.41f);
                contentStream.beginText();
                contentStream.setFont(font, fontSize);
                contentStream.setTextMatrix(
                    Matrix.getRotateInstance(
                        Math.toRadians(35),
                        pageWidth / 2,
                        pageHeight / 2
                    )
                );
                contentStream.newLineAtOffset(
                    -textWidth / 2,
                    fontSize * 0.75f
                );
                contentStream.showText(userLine);
                contentStream.newLineAtOffset(
                    0,
                    -fontSize * 1.5f
                );
                contentStream.showText(dateLine);
                contentStream.endText();
                contentStream.restoreGraphicsState();
            }
        }
    }

    /*
     * POST:
     * /o/document-upload/circular/upload
     *
     * Query parameters:
     * department
     * year
     * language
     * departmentReferenceNumber
     * documentDate
     * circularNo
     * sendSms
     * isNew
     * important
     *
     * Headers:
     * X-File-Name
     * X-Document-Title
     *
     * Body:
     * Binary file content
     */
    @POST
    @Path("/upload")
    @Consumes(MediaType.APPLICATION_OCTET_STREAM)
    @Produces(MediaType.APPLICATION_JSON)
    public Response uploadCircularFile(

        @QueryParam("department") String department,

        @QueryParam("year") String year,

        @QueryParam("language") String language,

        @QueryParam("departmentReferenceNumber")
        String departmentReferenceNumber,

        @QueryParam("documentDate")
        String documentDate,

        @QueryParam("circularNo")
        String circularNo,

        @QueryParam("sendSms")
        boolean sendSms,

        @QueryParam("isNew")
        boolean isNew,

        @QueryParam("important")
        boolean important,

        @HeaderParam("X-File-Name")
        String encodedFileName,

        @HeaderParam("X-Document-Title")
        String encodedDocumentTitle,

        @Context HttpServletRequest request,

        InputStream inputStream) {

        try {

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return error(
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to upload."
                );
            }

            // Department validation

            department = normalizeDepartment(department);

            if (!isValidDepartment(department)) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid department."
                );
            }

            // Language validation

            language = normalizeLanguage(language);

            if (!"English".equals(language) &&
                !"Hindi".equals(language)) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Language must be English or Hindi."
                );
            }

            // Reference number validation

            if (departmentReferenceNumber == null) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Department reference number is required."
                );
            }

            departmentReferenceNumber =
                departmentReferenceNumber.trim();

            if (!REFERENCE_PATTERN.matcher(
                departmentReferenceNumber
            ).matches()) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid department reference number."
                );
            }

            // Date validation

            if (documentDate == null) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Document date is required."
                );
            }

            try {

                LocalDate.parse(documentDate);

            }
            catch (DateTimeParseException exception) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid document date."
                );
            }

            // Circular number validation

            if (circularNo == null ||
                circularNo.trim().isEmpty() ||
                circularNo.length() > 50) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid circular number."
                );
            }

            circularNo = circularNo.trim();

            // Year validation

            if (year == null) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Year is required."
                );
            }

            year = year.trim();

            if (!YEAR_PATTERN.matcher(year).matches()) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid financial year."
                );
            }

            String currentFinancialYear =
                getCurrentFinancialYear();

            if (!currentFinancialYear.equals(year)) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "The current financial year is " +
                        currentFinancialYear +
                        ". Please refresh."
                );
            }

            // Decode headers

            String fileName =
                decodeHeaderValue(encodedFileName);

            String documentTitle =
                decodeHeaderValue(encodedDocumentTitle);

            if (fileName == null ||
                fileName.trim().isEmpty()) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "File name is required."
                );
            }

            fileName = fileName.trim();

            if (fileName.length() > 255 ||
                fileName.contains("/") ||
                fileName.contains("\\") ||
                containsControlCharacters(fileName)) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid file name."
                );
            }

            if (documentTitle == null ||
                documentTitle.trim().isEmpty()) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Document title is required."
                );
            }

            documentTitle = documentTitle.trim();

            if (documentTitle.length() > 255 ||
                containsControlCharacters(documentTitle)) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid document title."
                );
            }

            // Extension validation

            String extension = getExtension(fileName);

            if (!ALLOWED_EXTENSIONS.contains(extension)) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Unsupported file format."
                );
            }

            if (inputStream == null) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "File content is missing."
                );
            }

            // Read maximum 10 MB + 1 byte

            byte[] fileBytes = inputStream.readNBytes(
                (int) MAX_FILE_SIZE + 1
            );

            if (fileBytes.length == 0) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Please select a file."
                );
            }

            if (fileBytes.length > MAX_FILE_SIZE) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Maximum file size is 10 MB."
                );
            }

            // Global group

            long globalGroupId = getGlobalGroupId(request);

            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                CIRCULARS_FOLDER
            );

            if (circularsFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "Circulars folder not found."
                );
            }

            // Department folder

            Folder departmentFolder = findFolder(
                globalGroupId,
                circularsFolder.getFolderId(),
                department
            );

            if (departmentFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "The department folder does not exist in Documents and Media. " +
                        "Please create it under Circulars before uploading."
                );
            }

            // Year folder

            Folder yearFolder = findFolder(
                globalGroupId,
                departmentFolder.getFolderId(),
                currentFinancialYear
            );

            if (yearFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "Current financial year folder not found: " +
                        currentFinancialYear
                );
            }

            // Language folder

            Folder languageFolder = findFolder(
                globalGroupId,
                yearFolder.getFolderId(),
                language
            );

            if (languageFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    language + " folder not found."
                );
            }

            // Service context

            ServiceContext serviceContext =
                new ServiceContext();

            serviceContext.setScopeGroupId(globalGroupId);

            serviceContext.setCompanyId(
                PortalUtil.getCompanyId(request)
            );

            serviceContext.setUserId(userId);

            serviceContext.setAddGroupPermissions(true);

            serviceContext.setAddGuestPermissions(false);

            // MIME type

            String mimeType =
                MimeTypesUtil.getContentType(fileName);

            if (mimeType == null ||
                mimeType.trim().isEmpty()) {

                mimeType = "application/octet-stream";
            }

            // Save additional circular information in description

            String description =
                "Circular document" +
                " | Department: " + department +
                " | Department Reference Number: " +
                    departmentReferenceNumber +
                " | Circular Number: " + circularNo +
                " | Document Date: " + documentDate +
                " | Language: " + language +
                " | SMS: " + sendSms +
                " | New: " + isNew +
                " | Important: " + important;

            // Upload file

            FileEntry fileEntry;

            synchronized (_UPLOAD_LOCK) {

                if (hasDuplicateTitle(
                        globalGroupId,
                        yearFolder.getFolderId(),
                        documentTitle)) {

                    return error(
                        Response.Status.CONFLICT,
                        "A document with this title already exists in this " +
                            "department for the current financial year."
                    );
                }

                if (hasDuplicateDepartmentReferenceNumber(
                        globalGroupId,
                        departmentFolder.getFolderId(),
                        departmentReferenceNumber,
                        circularNo,
                        language)) {

                    return error(
                        Response.Status.CONFLICT,
                        "Department reference number is already in use."
                    );
                }

                /*
                 * Create temporary file because the DLAppService
                 * overload available in your compiler requires File.
                 */
                File tempFile = File.createTempFile(
                    "psb-circular-",
                    "." + extension
                );

                try {

                    try (
                        FileOutputStream outputStream =
                            new FileOutputStream(tempFile)
                    ) {

                        outputStream.write(fileBytes);
                        outputStream.flush();
                    }

                    /*
                     * Correct DXP API method signature:
                     *
                     * addFileEntry(
                     *     long repositoryId,
                     *     long folderId,
                     *     String sourceFileName,
                     *     String mimeType,
                     *     String title,
                     *     String description,
                     *     String changeLog,
                     *     File file,
                     *     ServiceContext serviceContext
                     * )
                     */
                    fileEntry = _dlAppService.addFileEntry(
                        globalGroupId,
                        languageFolder.getFolderId(),
                        fileName,
                        mimeType,
                        documentTitle,
                        description,
                        StringPool.BLANK,
                        tempFile,
                        serviceContext
                    );

                }
                finally {

                    if (tempFile.exists() && !tempFile.delete()) {
                        _log.warn(
                            "Unable to delete temporary upload file: " +
                                tempFile.getAbsolutePath()
                        );
                    }
                }
            }

            // File path

            String filePath =
                CIRCULARS_FOLDER + "/" +
                department + "/" +
                year + "/" +
                language + "/" +
                fileEntry.getFileName();

            // Success response

            JSONObject json =
                JSONFactoryUtil.createJSONObject();

            json.put("success", true);

            json.put(
                "message",
                language + " document uploaded successfully."
            );

            json.put(
                "fileEntryId",
                fileEntry.getFileEntryId()
            );

            json.put(
                "fileUuid",
                fileEntry.getUuid()
            );

            json.put(
                "fileName",
                fileEntry.getFileName()
            );

            json.put(
                "title",
                fileEntry.getTitle()
            );

            json.put("filePath", filePath);

            json.put("department", department);

            json.put("year", year);

            json.put("language", language);

            json.put(
                "departmentReferenceNumber",
                departmentReferenceNumber
            );

            json.put("documentDate", documentDate);

            json.put("circularNo", circularNo);

            json.put("sendSms", sendSms);

            json.put("isNew", isNew);

            json.put("important", important);

            return Response.ok(json.toString()).build();

        }
        catch (Exception exception) {

            _log.error(
                "Circular document upload failed.",
                exception
            );

            return error(
                Response.Status.INTERNAL_SERVER_ERROR,
                "Document upload failed. Please contact administrator."
            );
        }
    }

    /*
     * Decode frontend headers.
     */
    private String decodeHeaderValue(String value) {

        if (value == null) {
            return null;
        }

        try {

            return URLDecoder.decode(
                value,
                StandardCharsets.UTF_8
            );

        }
        catch (IllegalArgumentException exception) {

            _log.warn("Invalid encoded header value.");

            return null;
        }
    }

    /*
     * Normalize department.
     */
    private String normalizeDepartment(String department) {

        if (department == null) {
            return null;
        }

        return department.trim();
    }

    /*
     * Normalize language.
     */
    private String normalizeLanguage(String language) {

        if (language == null) {
            return null;
        }

        language = language.trim();

        if ("English".equalsIgnoreCase(language)) {
            return "English";
        }

        if ("Hindi".equalsIgnoreCase(language)) {
            return "Hindi";
        }

        return language;
    }

    /*
     * Check control characters.
     */
    private boolean containsControlCharacters(String value) {

        if (value == null) {
            return false;
        }

        for (int i = 0; i < value.length(); i++) {

            if (Character.isISOControl(value.charAt(i))) {
                return true;
            }
        }

        return false;
    }

    /*
     * Get global group ID.
     */
    private long getGlobalGroupId(
        HttpServletRequest request) throws PortalException {

        long companyId = PortalUtil.getCompanyId(request);

        Group globalGroup =
            _groupLocalService.getCompanyGroup(companyId);

        return globalGroup.getGroupId();
    }

    /*
     * Validate department.
     */
    private boolean isValidDepartment(String department) {

        return department != null &&
            !department.isEmpty() &&
            department.length() <= 255 &&
            !containsControlCharacters(department);
    }

    /*
     * Check duplicate title.
     */
    private boolean hasDuplicateTitle(
        long repositoryId,
        long folderId,
        String title)
        throws PortalException {

        String normalizedTitle = normalizeForUniqueness(title);

        for (FileEntry fileEntry :
                _dlAppService.getFileEntries(repositoryId, folderId)) {

            if (normalizedTitle.equals(
                    normalizeForUniqueness(fileEntry.getTitle()))) {

                return true;
            }
        }

        for (Folder folder :
                _dlAppService.getFolders(repositoryId, folderId)) {

            if (hasDuplicateTitle(
                    repositoryId,
                    folder.getFolderId(),
                    title)) {

                return true;
            }
        }

        return false;
    }

    /*
     * Check duplicate department reference number.
     */
    private boolean hasDuplicateDepartmentReferenceNumber(
        long repositoryId,
        long departmentFolderId,
        String departmentReferenceNumber,
        String circularNo,
        String language)
        throws PortalException {

        List<FileEntry> matchingCounterparts =
            new ArrayList<>();

        return hasConflictingDepartmentReferenceNumber(
                repositoryId,
                departmentFolderId,
                departmentReferenceNumber,
                circularNo,
                language,
                matchingCounterparts) ||
            matchingCounterparts.size() > 1;
    }

    private boolean hasConflictingDepartmentReferenceNumber(
        long repositoryId,
        long folderId,
        String departmentReferenceNumber,
        String circularNo,
        String language,
        List<FileEntry> matchingCounterparts)
        throws PortalException {

        String normalizedReferenceNumber =
            normalizeForUniqueness(departmentReferenceNumber);

        for (FileEntry fileEntry :
                _dlAppService.getFileEntries(repositoryId, folderId)) {

            String description = fileEntry.getDescription();

            String existingReferenceNumber =
                getDescriptionValue(
                    description,
                    "Department Reference Number"
                );

            if (!normalizedReferenceNumber.equals(
                    normalizeForUniqueness(existingReferenceNumber))) {

                continue;
            }

            String existingCircularNo =
                getDescriptionValue(
                    description,
                    "Circular Number"
                );

            String existingLanguage =
                getDescriptionValue(
                    description,
                    "Language"
                );

            if (circularNo.equals(existingCircularNo) &&
                isOppositeLanguage(language, existingLanguage)) {

                matchingCounterparts.add(fileEntry);

                if (matchingCounterparts.size() > 1) {
                    return true;
                }

                continue;
            }

            return true;
        }

        for (Folder folder :
                _dlAppService.getFolders(repositoryId, folderId)) {

            if (hasConflictingDepartmentReferenceNumber(
                    repositoryId,
                    folder.getFolderId(),
                    departmentReferenceNumber,
                    circularNo,
                    language,
                    matchingCounterparts)) {

                return true;
            }
        }

        return false;
    }

    /*
     * Extract a value from the file description.
     */
    private String getDescriptionValue(
        String description,
        String fieldName) {

        if (description == null) {
            return "";
        }

        String marker = " | " + fieldName + ": ";

        int start = description.indexOf(marker);

        if (start < 0) {
            return "";
        }

        start += marker.length();

        int end = description.indexOf(" | ", start);

        if (end < 0) {
            end = description.length();
        }

        return description.substring(start, end).trim();
    }

    /*
     * Check English/Hindi counterpart.
     */
    private boolean isOppositeLanguage(
        String language,
        String existingLanguage) {

        return ("English".equals(language) &&
                "Hindi".equals(existingLanguage)) ||
            ("Hindi".equals(language) &&
                "English".equals(existingLanguage));
    }

    /*
     * Normalize values for duplicate checks.
     */
    private String normalizeForUniqueness(String value) {

        if (value == null) {
            return "";
        }

        return Normalizer.normalize(
                value,
                Normalizer.Form.NFKC
            )
            .trim()
            .replaceAll("\\s+", " ")
            .toLowerCase(Locale.ROOT);
    }

    /*
     * Calculate current financial year.
     */
    private String getCurrentFinancialYear() {

        LocalDate currentDate =
            LocalDate.now(ZoneId.of("Asia/Kolkata"));

        int startYear = currentDate.getYear();

        if (currentDate.getMonthValue() < 4) {
            startYear--;
        }

        return String.format(
            Locale.ROOT,
            "%d-%02d",
            startYear,
            (startYear + 1) % 100
        );
    }

    /*
     * Find an existing folder.
     */
    private Folder findFolder(
        long repositoryId,
        long parentFolderId,
        String folderName) throws PortalException {

        List<Folder> folders = _dlAppService.getFolders(
            repositoryId,
            parentFolderId
        );

        for (Folder folder : folders) {

            if (folderName.equals(folder.getName())) {
                return folder;
            }
        }

        return null;
    }

    /*
     * Get file extension.
     */
    private String getExtension(String fileName) {

        int index = fileName.lastIndexOf('.');

        if (index < 0 || index == fileName.length() - 1) {
            return "";
        }

        return fileName.substring(index + 1)
            .toLowerCase(Locale.ROOT);
    }

    /*
     * JSON error response.
     */
    private Response error(
        Response.Status status,
        String message) {

        JSONObject json =
            JSONFactoryUtil.createJSONObject();

        json.put("success", false);

        json.put("message", message);

        return Response.status(status)
            .entity(json.toString())
            .type(MediaType.APPLICATION_JSON)
            .build();
    }

}
