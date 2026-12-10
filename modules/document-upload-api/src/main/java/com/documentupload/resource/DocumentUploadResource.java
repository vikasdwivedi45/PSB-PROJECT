
package com.documentupload.resource;

import com.liferay.document.library.kernel.model.DLFolderConstants;
import com.liferay.document.library.kernel.model.DLVersionNumberIncrease;
import com.liferay.document.library.kernel.service.DLAppService;
import com.liferay.petra.string.StringPool;
import com.liferay.portal.kernel.exception.PortalException;
import com.liferay.portal.kernel.json.JSONArray;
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
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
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

    private static final Pattern ANNEXURE_FOLDER_PATTERN =
        Pattern.compile("^Annexure\\s*(\\d+)$", Pattern.CASE_INSENSITIVE);

    @Reference
    private DLAppService _dlAppService;

    @Reference
    private GroupLocalService _groupLocalService;

    @Reference
    private UserLocalService _userLocalService;

    @GET
    @Path("/current-user")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getCurrentUser(@Context HttpServletRequest request) {

        try {
            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return error(
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to update this circular."
                );
            }

            User user = _userLocalService.getUser(userId);
            JSONObject json = JSONFactoryUtil.createJSONObject();

            json.put("success", true);
            json.put("screenName", user.getScreenName());
            json.put(
                "updatedAt",
                DateTimeFormatter.ofPattern(
                    "yyyy-MM-dd'T'HH:mm:ss.SSS",
                    Locale.ROOT
                ).format(
                    LocalDateTime.now(ZoneId.of("Asia/Kolkata"))
                )
            );

            return Response.ok(json.toString()).build();
        }
        catch (Exception exception) {
            _log.error("Unable to retrieve circular update audit details.", exception);

            return error(
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to retrieve circular update audit details."
            );
        }
    }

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

    @GET
    @Path("/annexure-folders")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getAnnexureFolders(
        @QueryParam("department") String department,
        @QueryParam("year") String year,
        @Context HttpServletRequest request) {

        try {
            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return error(
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to retrieve Annexure folders."
                );
            }

            department = normalizeDepartment(department);
            year = year == null ? "" : year.trim();

            if (!isValidDepartment(department) ||
                !YEAR_PATTERN.matcher(year).matches()) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "A valid department and financial year are required."
                );
            }

            long globalGroupId = getGlobalGroupId(request);
            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                CIRCULARS_FOLDER
            );

            Folder departmentFolder = circularsFolder == null ? null :
                findFolder(
                    globalGroupId,
                    circularsFolder.getFolderId(),
                    department
                );
            Folder yearFolder = departmentFolder == null ? null :
                findFolder(
                    globalGroupId,
                    departmentFolder.getFolderId(),
                    year
                );

            if (yearFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "The department's financial-year folder was not found."
                );
            }

            JSONArray foldersJSON =
                JSONFactoryUtil.createJSONArray();

            for (Folder folder : getAnnexureFolders(
                    globalGroupId, yearFolder.getFolderId())) {

                JSONObject folderJSON =
                    JSONFactoryUtil.createJSONObject();

                folderJSON.put("name", folder.getName());
                folderJSON.put("folderId", folder.getFolderId());
                foldersJSON.put(folderJSON);
            }

            JSONObject json =
                JSONFactoryUtil.createJSONObject();

            json.put("success", true);
            json.put("department", department);
            json.put("year", year);
            json.put("folders", foldersJSON);

            return Response.ok(json.toString()).build();
        }
        catch (Exception exception) {
            _log.error("Unable to retrieve Annexure folders.", exception);

            return error(
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to retrieve Annexure folders."
            );
        }
    }

    @POST
    @Path("/annexure-upload")
    @Consumes(MediaType.APPLICATION_OCTET_STREAM)
    @Produces(MediaType.APPLICATION_JSON)
    public Response uploadAnnexure(
        @QueryParam("department") String department,
        @QueryParam("year") String year,
        @QueryParam("circularNo") String circularNo,
        @QueryParam("folderName") String folderName,
        @QueryParam("replaceFileEntryId") long replaceFileEntryId,
        @QueryParam("sourceDepartment") String sourceDepartment,
        @QueryParam("sourceYear") String sourceYear,
        @HeaderParam("X-File-Name") String encodedFileName,
        @Context HttpServletRequest request,
        InputStream inputStream) {

        try {
            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return error(
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to upload Annexure files."
                );
            }

            department = normalizeDepartment(department);
            year = year == null ? "" : year.trim();
            circularNo = circularNo == null ? "" : circularNo.trim();
            folderName = folderName == null ? "" : folderName.trim();
            sourceDepartment = normalizeDepartment(sourceDepartment);
            sourceYear = sourceYear == null ? "" : sourceYear.trim();

            if (!isValidDepartment(department) ||
                !YEAR_PATTERN.matcher(year).matches()) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "A valid department and financial year are required."
                );
            }

            if (circularNo.isEmpty() || circularNo.length() > 50 ||
                containsControlCharacters(circularNo)) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid circular number."
                );
            }

            String fileName = decodeHeaderValue(encodedFileName);

            if (fileName == null || fileName.trim().isEmpty()) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Annexure PDF file name is required."
                );
            }

            fileName = fileName.trim();

            if (fileName.length() > 255 ||
                fileName.contains("/") || fileName.contains("\\") ||
                containsControlCharacters(fileName) ||
                !"pdf".equals(getExtension(fileName))) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Annexure files must be PDF files with a valid file name."
                );
            }

            if (inputStream == null) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Annexure file content is missing."
                );
            }

            byte[] fileBytes = inputStream.readNBytes(
                (int)MAX_FILE_SIZE + 1
            );

            if (fileBytes.length == 0) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Please select an Annexure PDF."
                );
            }

            if (fileBytes.length > MAX_FILE_SIZE) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "Annexure PDF files must not exceed 10 MB."
                );
            }

            if (!hasPDFSignature(fileBytes)) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "The selected Annexure file is not a valid PDF."
                );
            }

            long globalGroupId = getGlobalGroupId(request);
            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                CIRCULARS_FOLDER
            );
            Folder departmentFolder = circularsFolder == null ? null :
                findFolder(
                    globalGroupId,
                    circularsFolder.getFolderId(),
                    department
                );
            Folder yearFolder = departmentFolder == null ? null :
                findFolder(
                    globalGroupId,
                    departmentFolder.getFolderId(),
                    year
                );

            if (yearFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "The department's financial-year folder was not found."
                );
            }

            Folder annexureFolder = null;

            for (Folder candidate : getAnnexureFolders(
                    globalGroupId, yearFolder.getFolderId())) {

                if (candidate.getName().equals(folderName)) {
                    annexureFolder = candidate;
                    break;
                }
            }

            if (annexureFolder == null) {
                return error(
                    Response.Status.BAD_REQUEST,
                    "The requested Annexure folder is not configured for this department and financial year."
                );
            }

            synchronized (_UPLOAD_LOCK) {
                FileEntry replacedFile = null;

                if (replaceFileEntryId > 0) {
                    replacedFile = _dlAppService.getFileEntry(
                        replaceFileEntryId
                    );

                    if (!isValidDepartment(sourceDepartment) ||
                        !YEAR_PATTERN.matcher(sourceYear).matches()) {

                        return error(
                            Response.Status.BAD_REQUEST,
                            "A valid source department and financial year are required for replacement."
                        );
                    }

                    Folder sourceDepartmentFolder = findFolder(
                        globalGroupId,
                        circularsFolder.getFolderId(),
                        sourceDepartment
                    );
                    Folder sourceYearFolder =
                        sourceDepartmentFolder == null ? null :
                            findFolder(
                                globalGroupId,
                                sourceDepartmentFolder.getFolderId(),
                                sourceYear
                            );
                    Folder sourceAnnexureFolder =
                        sourceYearFolder == null ? null :
                            findFolder(
                                globalGroupId,
                                sourceYearFolder.getFolderId(),
                                folderName
                            );

                    if (replacedFile.getRepositoryId() != globalGroupId ||
                        sourceAnnexureFolder == null ||
                        replacedFile.getFolderId() !=
                            sourceAnnexureFolder.getFolderId() ||
                        !containsFileEntry(
                            globalGroupId,
                            circularsFolder.getFolderId(),
                            replaceFileEntryId
                        ) ||
                        !circularNo.equals(
                            getDescriptionValue(
                                replacedFile.getDescription(),
                                "Circular Number"
                            )
                        ) ||
                        !annexureFolder.getName().equals(
                            getDescriptionValue(
                                replacedFile.getDescription(),
                                "Annexure Folder"
                            )
                        )) {

                        return error(
                            Response.Status.FORBIDDEN,
                            "The replacement file does not belong to this circular and Annexure folder."
                        );
                    }
                }

                if (hasCircularAnnexure(
                        globalGroupId,
                        annexureFolder.getFolderId(),
                        circularNo,
                        replaceFileEntryId)) {

                    return error(
                        Response.Status.CONFLICT,
                        "This circular already has a file in " +
                            annexureFolder.getName() + "."
                    );
                }

                String safeCircularNumber = circularNo.replaceAll(
                    "[^\\p{L}\\p{N}._-]",
                    "-"
                );
                String storedFileName =
                    safeCircularNumber + "-" + fileName;

                if (storedFileName.length() > 255) {
                    return error(
                        Response.Status.BAD_REQUEST,
                        "The circular-number prefix makes the Annexure file name exceed 255 characters."
                    );
                }

                ServiceContext serviceContext =
                    new ServiceContext();

                serviceContext.setScopeGroupId(globalGroupId);
                serviceContext.setCompanyId(
                    PortalUtil.getCompanyId(request)
                );
                serviceContext.setUserId(userId);
                serviceContext.setAddGroupPermissions(true);
                serviceContext.setAddGuestPermissions(false);

                File tempFile = File.createTempFile(
                    "psb-annexure-",
                    ".pdf"
                );

                FileEntry fileEntry;

                try {
                    try (
                        FileOutputStream outputStream =
                            new FileOutputStream(tempFile)
                    ) {
                        outputStream.write(fileBytes);
                        outputStream.flush();
                    }

                    String description =
                        "Circular Annexure" +
                        " | Department: " + department +
                        " | Financial Year: " + year +
                        " | Circular Number: " + circularNo +
                        " | Annexure Folder: " +
                            annexureFolder.getName();

                    if (replacedFile != null) {
                        fileEntry = _dlAppService.updateFileEntry(
                            replaceFileEntryId,
                            storedFileName,
                            "application/pdf",
                            storedFileName,
                            StringPool.BLANK,
                            description,
                            "Updated circular Annexure",
                            DLVersionNumberIncrease.MAJOR,
                            tempFile,
                            null,
                            null,
                            null,
                            serviceContext
                        );

                        if (fileEntry.getFolderId() !=
                            annexureFolder.getFolderId()) {

                            fileEntry = _dlAppService.moveFileEntry(
                                fileEntry.getFileEntryId(),
                                annexureFolder.getFolderId(),
                                serviceContext
                            );
                        }
                    }
                    else {
                        fileEntry = _dlAppService.addFileEntry(
                            globalGroupId,
                            annexureFolder.getFolderId(),
                            storedFileName,
                            "application/pdf",
                            storedFileName,
                            description,
                            StringPool.BLANK,
                            tempFile,
                            serviceContext
                        );
                    }
                }
                finally {
                    if (tempFile.exists() && !tempFile.delete()) {
                        _log.warn(
                            "Unable to delete temporary Annexure file: " +
                                tempFile.getAbsolutePath()
                        );
                    }
                }

                String filePath =
                    CIRCULARS_FOLDER + "/" +
                    department + "/" + year + "/" +
                    annexureFolder.getName() + "/" +
                    fileEntry.getFileName();

                JSONObject json =
                    JSONFactoryUtil.createJSONObject();

                json.put("success", true);
                json.put("name", annexureFolder.getName());
                json.put("url", filePath);
                json.put("fileEntryId", fileEntry.getFileEntryId());
                json.put("fileUuid", fileEntry.getUuid());
                json.put("fileName", fileEntry.getFileName());
                json.put("filePath", filePath);
                json.put("folderName", annexureFolder.getName());
                json.put("circularNo", circularNo);

                return Response.ok(json.toString()).build();
            }
        }
        catch (Exception exception) {
            _log.error("Unable to upload Annexure PDF.", exception);

            return error(
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to upload Annexure PDF."
            );
        }
    }

    /*
     * Move a saved draft file to its current Drafts folder or its submitted
     * language folder. The source and destination are restricted to the
     * Circulars folder tree, and repeating a successful move is safe.
     */
    @POST
    @Path("/move-file")
    @Produces(MediaType.APPLICATION_JSON)
    public Response moveCircularFile(
        @QueryParam("fileEntryId") long fileEntryId,
        @QueryParam("language") String language,
        @QueryParam("circularNo") String circularNo,
        @QueryParam("sourceDepartment") String sourceDepartment,
        @QueryParam("sourceYear") String sourceYear,
        @QueryParam("targetDepartment") String targetDepartment,
        @QueryParam("targetYear") String targetYear,
        @QueryParam("targetIsDraft") boolean targetIsDraft,
        @Context HttpServletRequest request) {

        try {
            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return error(
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to move circular files."
                );
            }

            language = normalizeLanguage(language);
            sourceDepartment = normalizeDepartment(sourceDepartment);
            targetDepartment = normalizeDepartment(targetDepartment);
            circularNo = circularNo == null ? "" : circularNo.trim();

            if (fileEntryId <= 0 ||
                (!"English".equals(language) &&
                    !"Hindi".equals(language)) ||
                circularNo.isEmpty() || circularNo.length() > 50 ||
                !isValidDepartment(sourceDepartment) ||
                !isValidDepartment(targetDepartment) ||
                sourceYear == null ||
                !YEAR_PATTERN.matcher(sourceYear).matches() ||
                targetYear == null ||
                !YEAR_PATTERN.matcher(targetYear).matches()) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid circular file move details."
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

            Folder sourceDepartmentFolder = findFolder(
                globalGroupId,
                circularsFolder.getFolderId(),
                sourceDepartment
            );
            Folder targetDepartmentFolder = findFolder(
                globalGroupId,
                circularsFolder.getFolderId(),
                targetDepartment
            );

            if (sourceDepartmentFolder == null ||
                targetDepartmentFolder == null) {

                return error(
                    Response.Status.NOT_FOUND,
                    "The source or target department folder was not found."
                );
            }

            Folder sourceYearFolder = findFolder(
                globalGroupId,
                sourceDepartmentFolder.getFolderId(),
                sourceYear
            );
            Folder targetYearFolder = findFolder(
                globalGroupId,
                targetDepartmentFolder.getFolderId(),
                targetYear
            );

            if (sourceYearFolder == null || targetYearFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "The source or target financial-year folder was not found."
                );
            }

            Folder targetDraftsFolder = findFolder(
                globalGroupId,
                targetYearFolder.getFolderId(),
                "Drafts"
            );
            Folder targetDraftLanguageFolder =
                targetDraftsFolder == null ? null :
                    findFolder(
                        globalGroupId,
                        targetDraftsFolder.getFolderId(),
                        language
                    );
            Folder targetFinalLanguageFolder = findFolder(
                globalGroupId,
                targetYearFolder.getFolderId(),
                language
            );

            Folder targetFolder = targetIsDraft ?
                targetDraftLanguageFolder : targetFinalLanguageFolder;

            if (targetFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    targetIsDraft ?
                        "The target Drafts language folder was not found." :
                        "The target submitted language folder was not found."
                );
            }

            FileEntry fileEntry =
                _dlAppService.getFileEntry(fileEntryId);
            boolean belongsToCirculars = containsFileEntry(
                globalGroupId,
                circularsFolder.getFolderId(),
                fileEntryId
            );
            boolean belongsToCircular = circularNo.equals(
                getDescriptionValue(
                    fileEntry.getDescription(),
                    "Circular Number"
                )
            ) && language.equals(
                getDescriptionValue(
                    fileEntry.getDescription(),
                    "Language"
                )
            );

            if (fileEntry.getRepositoryId() != globalGroupId ||
                !belongsToCirculars || !belongsToCircular) {

                return error(
                    Response.Status.FORBIDDEN,
                    "The file does not belong to this circular and language."
                );
            }

            if (fileEntry.getFolderId() != targetFolder.getFolderId()) {
                ServiceContext serviceContext =
                    new ServiceContext();

                serviceContext.setScopeGroupId(globalGroupId);
                serviceContext.setCompanyId(
                    PortalUtil.getCompanyId(request)
                );
                serviceContext.setUserId(userId);

                fileEntry = _dlAppService.moveFileEntry(
                    fileEntryId,
                    targetFolder.getFolderId(),
                    serviceContext
                );
            }

            JSONObject json =
                JSONFactoryUtil.createJSONObject();

            json.put("success", true);
            json.put("fileEntryId", fileEntry.getFileEntryId());
            json.put(
                "filePath",
                CIRCULARS_FOLDER + "/" +
                    targetDepartment + "/" + targetYear + "/" +
                    (targetIsDraft ? "Drafts/" : "") +
                    language + "/" + fileEntry.getFileName()
            );

            return Response.ok(json.toString()).build();
        }
        catch (Exception exception) {
            _log.error("Unable to move circular document.", exception);

            return error(
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to move circular document."
            );
        }
    }

    @POST
    @Path("/update-file-title")
    @Produces(MediaType.APPLICATION_JSON)
    public Response updateCircularFileTitle(
        @QueryParam("fileEntryId") long fileEntryId,
        @QueryParam("language") String language,
        @QueryParam("circularNo") String circularNo,
        @QueryParam("department") String department,
        @QueryParam("year") String year,
        @QueryParam("title") String title,
        @Context HttpServletRequest request) {

        try {
            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return error(
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to update circular document titles."
                );
            }

            language = normalizeLanguage(language);
            department = normalizeDepartment(department);
            circularNo = circularNo == null ? "" : circularNo.trim();
            title = title == null ? "" : title.trim();

            if (fileEntryId <= 0 ||
                (!"English".equals(language) &&
                    !"Hindi".equals(language)) ||
                circularNo.isEmpty() || circularNo.length() > 50 ||
                !isValidDepartment(department) ||
                year == null || !YEAR_PATTERN.matcher(year).matches() ||
                title.isEmpty() || title.length() > 255 ||
                containsControlCharacters(title)) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid circular document title details."
                );
            }

            long globalGroupId = getGlobalGroupId(request);
            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                CIRCULARS_FOLDER
            );
            Folder departmentFolder = circularsFolder == null ? null :
                findFolder(
                    globalGroupId,
                    circularsFolder.getFolderId(),
                    department
                );
            Folder yearFolder = departmentFolder == null ? null :
                findFolder(
                    globalGroupId,
                    departmentFolder.getFolderId(),
                    year
                );

            if (yearFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "The circular department or financial-year folder was not found."
                );
            }

            synchronized (_UPLOAD_LOCK) {
                FileEntry fileEntry =
                    _dlAppService.getFileEntry(fileEntryId);

                if (fileEntry.getRepositoryId() != globalGroupId ||
                    !containsFileEntry(
                        globalGroupId,
                        circularsFolder.getFolderId(),
                        fileEntryId
                    ) ||
                    !containsFileEntry(
                        globalGroupId,
                        yearFolder.getFolderId(),
                        fileEntryId
                    ) ||
                    !circularNo.equals(
                        getDescriptionValue(
                            fileEntry.getDescription(),
                            "Circular Number"
                        )
                    ) ||
                    !language.equals(
                        getDescriptionValue(
                            fileEntry.getDescription(),
                            "Language"
                        )
                    )) {

                    return error(
                        Response.Status.FORBIDDEN,
                        "The file does not belong to this circular, department, and year."
                    );
                }

                if (!title.equals(fileEntry.getTitle()) &&
                    hasDuplicateTitle(
                        globalGroupId,
                        yearFolder.getFolderId(),
                        title,
                        fileEntryId
                    )) {

                    return error(
                        Response.Status.CONFLICT,
                        "A document with this title already exists in this department for the selected financial year."
                    );
                }

                if (!title.equals(fileEntry.getTitle())) {
                    String fileName = fileEntry.getFileName();
                    String mimeType = fileEntry.getMimeType();
                    ServiceContext serviceContext =
                        new ServiceContext();

                    serviceContext.setScopeGroupId(globalGroupId);
                    serviceContext.setCompanyId(
                        PortalUtil.getCompanyId(request)
                    );
                    serviceContext.setUserId(userId);

                    fileEntry = _dlAppService.updateFileEntry(
                        fileEntryId,
                        fileName,
                        mimeType,
                        title,
                        StringPool.BLANK,
                        fileEntry.getDescription(),
                        "Updated circular document title",
                        DLVersionNumberIncrease.NONE,
                        (byte[])null,
                        null,
                        null,
                        null,
                        serviceContext
                    );

                    fileEntry = _dlAppService.getFileEntry(fileEntryId);

                    if (!title.equals(fileEntry.getTitle()) ||
                        !fileName.equals(fileEntry.getFileName())) {
                        throw new IllegalStateException(
                            "Documents and Media did not retain the title or original file name."
                        );
                    }
                }

                JSONObject json =
                    JSONFactoryUtil.createJSONObject();

                json.put("success", true);
                json.put("fileEntryId", fileEntry.getFileEntryId());
                json.put("fileName", fileEntry.getFileName());
                json.put("title", fileEntry.getTitle());

                return Response.ok(json.toString()).build();
            }
        }
        catch (Exception exception) {
            _log.error("Unable to update circular document title.", exception);

            return error(
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to update circular document title."
            );
        }
    }

    @POST
    @Path("/delete-draft-file")
    @Produces(MediaType.APPLICATION_JSON)
    public Response deleteDraftFile(
        @QueryParam("fileEntryId") long fileEntryId,
        @QueryParam("language") String language,
        @QueryParam("circularNo") String circularNo,
        @QueryParam("department") String department,
        @QueryParam("year") String year,
        @Context HttpServletRequest request) {

        try {
            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return error(
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to remove draft files."
                );
            }

            language = normalizeLanguage(language);
            department = normalizeDepartment(department);
            circularNo = circularNo == null ? "" : circularNo.trim();

            if (fileEntryId <= 0 ||
                (!"English".equals(language) &&
                    !"Hindi".equals(language)) ||
                circularNo.isEmpty() || circularNo.length() > 50 ||
                !isValidDepartment(department) ||
                year == null || !YEAR_PATTERN.matcher(year).matches()) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid draft file details."
                );
            }

            long globalGroupId = getGlobalGroupId(request);
            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                CIRCULARS_FOLDER
            );
            Folder departmentFolder = circularsFolder == null ? null :
                findFolder(
                    globalGroupId,
                    circularsFolder.getFolderId(),
                    department
                );
            Folder yearFolder = departmentFolder == null ? null :
                findFolder(
                    globalGroupId,
                    departmentFolder.getFolderId(),
                    year
                );
            Folder draftsFolder = yearFolder == null ? null :
                findFolder(
                    globalGroupId,
                    yearFolder.getFolderId(),
                    "Drafts"
                );
            Folder languageFolder = draftsFolder == null ? null :
                findFolder(
                    globalGroupId,
                    draftsFolder.getFolderId(),
                    language
                );

            if (languageFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "Draft language folder not found."
                );
            }

            FileEntry fileEntry =
                _dlAppService.getFileEntry(fileEntryId);

            if (fileEntry.getRepositoryId() != globalGroupId ||
                fileEntry.getFolderId() != languageFolder.getFolderId() ||
                !circularNo.equals(
                    getDescriptionValue(
                        fileEntry.getDescription(),
                        "Circular Number"
                    )
                )) {

                return error(
                    Response.Status.FORBIDDEN,
                    "Only this circular's files in its Drafts folder can be removed."
                );
            }

            _dlAppService.deleteFileEntry(fileEntryId);

            JSONObject json =
                JSONFactoryUtil.createJSONObject();

            json.put("success", true);

            return Response.ok(json.toString()).build();
        }
        catch (Exception exception) {
            _log.error("Unable to remove replaced draft document.", exception);

            return error(
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to remove replaced draft document."
            );
        }
    }

    @POST
    @Path("/delete-file")
    @Produces(MediaType.APPLICATION_JSON)
    public Response deleteCircularFile(
        @QueryParam("fileEntryId") long fileEntryId,
        @QueryParam("circularNo") String circularNo,
        @QueryParam("department") String department,
        @QueryParam("year") String year,
        @QueryParam("fileType") String fileType,
        @QueryParam("language") String language,
        @QueryParam("folderName") String folderName,
        @Context HttpServletRequest request) {

        try {
            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return error(
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to remove circular files."
                );
            }

            department = normalizeDepartment(department);
            circularNo = circularNo == null ? "" : circularNo.trim();
            year = year == null ? "" : year.trim();
            fileType = fileType == null ? "" : fileType.trim();
            language = normalizeLanguage(language);
            folderName = folderName == null ? "" : folderName.trim();

            if (fileEntryId <= 0 ||
                circularNo.isEmpty() || circularNo.length() > 50 ||
                !isValidDepartment(department) ||
                !YEAR_PATTERN.matcher(year).matches()) {

                return error(
                    Response.Status.BAD_REQUEST,
                    "Invalid circular file details."
                );
            }

            long globalGroupId = getGlobalGroupId(request);
            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                CIRCULARS_FOLDER
            );
            Folder departmentFolder = circularsFolder == null ? null :
                findFolder(
                    globalGroupId,
                    circularsFolder.getFolderId(),
                    department
                );
            Folder yearFolder = departmentFolder == null ? null :
                findFolder(
                    globalGroupId,
                    departmentFolder.getFolderId(),
                    year
                );

            if (yearFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "Circular financial-year folder not found."
                );
            }

            FileEntry fileEntry =
                _dlAppService.getFileEntry(fileEntryId);
            boolean belongsToCircular = circularNo.equals(
                getDescriptionValue(
                    fileEntry.getDescription(),
                    "Circular Number"
                )
            );
            boolean allowedFolder = false;

            if ("Annexure".equals(fileType)) {
                Folder annexureFolder = findFolder(
                    globalGroupId,
                    yearFolder.getFolderId(),
                    folderName
                );

                allowedFolder =
                    annexureFolder != null &&
                    ANNEXURE_FOLDER_PATTERN.matcher(folderName).matches() &&
                    fileEntry.getFolderId() ==
                        annexureFolder.getFolderId() &&
                    folderName.equals(
                        getDescriptionValue(
                            fileEntry.getDescription(),
                            "Annexure Folder"
                        )
                    );
            }
            else if ("English".equals(language) ||
                "Hindi".equals(language)) {

                Folder languageFolder = findFolder(
                    globalGroupId,
                    yearFolder.getFolderId(),
                    language
                );
                Folder draftsFolder = findFolder(
                    globalGroupId,
                    yearFolder.getFolderId(),
                    "Drafts"
                );
                Folder draftLanguageFolder =
                    draftsFolder == null ? null :
                        findFolder(
                            globalGroupId,
                            draftsFolder.getFolderId(),
                            language
                        );

                allowedFolder =
                    (languageFolder != null &&
                        fileEntry.getFolderId() ==
                            languageFolder.getFolderId()) ||
                    (draftLanguageFolder != null &&
                        fileEntry.getFolderId() ==
                            draftLanguageFolder.getFolderId());
                allowedFolder = allowedFolder &&
                    language.equals(
                        getDescriptionValue(
                            fileEntry.getDescription(),
                            "Language"
                        )
                    ) &&
                    language.equals(fileType);
            }

            if (fileEntry.getRepositoryId() != globalGroupId ||
                !containsFileEntry(
                    globalGroupId,
                    circularsFolder.getFolderId(),
                    fileEntryId
                ) ||
                !belongsToCircular || !allowedFolder) {

                return error(
                    Response.Status.FORBIDDEN,
                    "The file does not belong to this circular and file type."
                );
            }

            _dlAppService.deleteFileEntry(fileEntryId);

            JSONObject json =
                JSONFactoryUtil.createJSONObject();

            json.put("success", true);

            return Response.ok(json.toString()).build();
        }
        catch (Exception exception) {
            _log.error("Unable to remove circular file.", exception);

            return error(
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to remove circular file."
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
     * isDraft
     * replaceFileEntryId (optional, when replacing a draft file)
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

        @QueryParam("isDraft")
        boolean isDraft,

        @QueryParam("replaceFileEntryId")
        long replaceFileEntryId,

        @QueryParam("sourceDepartment")
        String sourceDepartment,

        @QueryParam("sourceYear")
        String sourceYear,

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

            sourceDepartment = normalizeDepartment(sourceDepartment);
            sourceYear = sourceYear == null ? "" : sourceYear.trim();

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
                year
            );

            if (yearFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    "Financial year folder not found: " + year
                );
            }

            // Language folder

            Folder languageFolder = findFolder(
                globalGroupId,
                yearFolder.getFolderId(),
                language
            );

            if (isDraft) {
                Folder draftsFolder = findFolder(
                    globalGroupId,
                    yearFolder.getFolderId(),
                    "Drafts"
                );

                if (draftsFolder == null) {
                    return error(
                        Response.Status.NOT_FOUND,
                        "Drafts folder not found for " + year + "."
                    );
                }

                languageFolder = findFolder(
                    globalGroupId,
                    draftsFolder.getFolderId(),
                    language
                );
            }

            if (languageFolder == null) {
                return error(
                    Response.Status.NOT_FOUND,
                    language + " folder not found."
                );
            }

            if (replaceFileEntryId > 0) {
                FileEntry replacedFile =
                    _dlAppService.getFileEntry(replaceFileEntryId);

                if (!isValidDepartment(sourceDepartment) ||
                    !YEAR_PATTERN.matcher(sourceYear).matches()) {

                    return error(
                        Response.Status.BAD_REQUEST,
                        "A valid source department and financial year are required for replacement."
                    );
                }

                Folder sourceDepartmentFolder = findFolder(
                    globalGroupId,
                    circularsFolder.getFolderId(),
                    sourceDepartment
                );
                Folder sourceYearFolder =
                    sourceDepartmentFolder == null ? null :
                        findFolder(
                            globalGroupId,
                            sourceDepartmentFolder.getFolderId(),
                            sourceYear
                        );
                Folder sourceLanguageFolder =
                    sourceYearFolder == null ? null :
                        findFolder(
                            globalGroupId,
                            sourceYearFolder.getFolderId(),
                            language
                        );
                Folder sourceDraftsFolder =
                    sourceYearFolder == null ? null :
                        findFolder(
                            globalGroupId,
                            sourceYearFolder.getFolderId(),
                            "Drafts"
                        );
                Folder sourceDraftLanguageFolder =
                    sourceDraftsFolder == null ? null :
                        findFolder(
                            globalGroupId,
                            sourceDraftsFolder.getFolderId(),
                            language
                        );
                boolean inSourceFolder =
                    (sourceLanguageFolder != null &&
                        replacedFile.getFolderId() ==
                            sourceLanguageFolder.getFolderId()) ||
                    (sourceDraftLanguageFolder != null &&
                        replacedFile.getFolderId() ==
                            sourceDraftLanguageFolder.getFolderId());

                if (replacedFile.getRepositoryId() != globalGroupId ||
                    !inSourceFolder ||
                    !containsFileEntry(
                        globalGroupId,
                        circularsFolder.getFolderId(),
                        replaceFileEntryId
                    ) ||
                    !circularNo.equals(
                        getDescriptionValue(
                            replacedFile.getDescription(),
                            "Circular Number"
                        )
                    ) ||
                    !language.equals(
                        getDescriptionValue(
                            replacedFile.getDescription(),
                            "Language"
                        )
                    )) {

                    return error(
                        Response.Status.BAD_REQUEST,
                        "The replacement file does not belong to this circular and language."
                    );
                }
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
                " | Circular Status: " +
                    (isDraft ? "Draft" : "Submitted") +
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
                        documentTitle,
                        replaceFileEntryId)) {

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
                        language,
                        replaceFileEntryId)) {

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

                    if (replaceFileEntryId > 0) {
                        FileEntry replacedFile =
                            _dlAppService.getFileEntry(
                                replaceFileEntryId
                            );

                        fileEntry = _dlAppService.updateFileEntry(
                            replaceFileEntryId,
                            fileName,
                            mimeType,
                            documentTitle,
                            StringPool.BLANK,
                            description,
                            "Updated circular document",
                            DLVersionNumberIncrease.MAJOR,
                            tempFile,
                            null,
                            null,
                            null,
                            serviceContext
                        );

                        if (fileEntry.getFolderId() !=
                            languageFolder.getFolderId()) {

                            fileEntry = _dlAppService.moveFileEntry(
                                fileEntry.getFileEntryId(),
                                languageFolder.getFolderId(),
                                serviceContext
                            );
                        }
                    }
                    else {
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
                yearFolder.getName() + "/" +
                (isDraft ? "Drafts/" : "") +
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

    private boolean containsFileEntry(
        long repositoryId,
        long folderId,
        long fileEntryId)
        throws PortalException {

        for (FileEntry fileEntry :
                _dlAppService.getFileEntries(repositoryId, folderId)) {

            if (fileEntry.getFileEntryId() == fileEntryId) {
                return true;
            }
        }

        for (Folder folder :
                _dlAppService.getFolders(repositoryId, folderId)) {

            if (containsFileEntry(
                    repositoryId,
                    folder.getFolderId(),
                    fileEntryId)) {

                return true;
            }
        }

        return false;
    }

    /*
     * Check duplicate title.
     */
    private boolean hasDuplicateTitle(
        long repositoryId,
        long folderId,
        String title,
        long excludedFileEntryId)
        throws PortalException {

        String normalizedTitle = normalizeForUniqueness(title);

        for (FileEntry fileEntry :
                _dlAppService.getFileEntries(repositoryId, folderId)) {

            if (fileEntry.getFileEntryId() == excludedFileEntryId) {
                continue;
            }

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
                    title,
                    excludedFileEntryId)) {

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
        String language,
        long excludedFileEntryId)
        throws PortalException {

        List<FileEntry> matchingCounterparts =
            new ArrayList<>();

        return hasConflictingDepartmentReferenceNumber(
                repositoryId,
                departmentFolderId,
                departmentReferenceNumber,
                circularNo,
                language,
                matchingCounterparts,
                excludedFileEntryId) ||
            matchingCounterparts.size() > 1;
    }

    private boolean hasConflictingDepartmentReferenceNumber(
        long repositoryId,
        long folderId,
        String departmentReferenceNumber,
        String circularNo,
        String language,
        List<FileEntry> matchingCounterparts,
        long excludedFileEntryId)
        throws PortalException {

        String normalizedReferenceNumber =
            normalizeForUniqueness(departmentReferenceNumber);

        for (FileEntry fileEntry :
                _dlAppService.getFileEntries(repositoryId, folderId)) {

            if (fileEntry.getFileEntryId() == excludedFileEntryId) {
                continue;
            }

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
                    matchingCounterparts,
                    excludedFileEntryId)) {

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

    private List<Folder> getAnnexureFolders(
        long repositoryId,
        long yearFolderId) throws PortalException {

        List<Folder> annexureFolders = new ArrayList<>();

        for (Folder folder :
                _dlAppService.getFolders(repositoryId, yearFolderId)) {

            if (ANNEXURE_FOLDER_PATTERN.matcher(
                    folder.getName()
                ).matches()) {

                annexureFolders.add(folder);
            }
        }

        annexureFolders.sort(
            Comparator.comparingInt(
                (Folder folder) -> {
                    java.util.regex.Matcher matcher =
                        ANNEXURE_FOLDER_PATTERN.matcher(
                            folder.getName()
                        );

                    if (!matcher.matches()) {
                        return Integer.MAX_VALUE;
                    }

                    return Integer.parseInt(matcher.group(1));
                }
            )
        );

        return annexureFolders;
    }

    private boolean hasCircularAnnexure(
        long repositoryId,
        long folderId,
        String circularNo,
        long excludedFileEntryId) throws PortalException {

        for (FileEntry fileEntry :
                _dlAppService.getFileEntries(repositoryId, folderId)) {

            if (fileEntry.getFileEntryId() == excludedFileEntryId) {
                continue;
            }

            if (circularNo.equals(
                    getDescriptionValue(
                        fileEntry.getDescription(),
                        "Circular Number"
                    )
                )) {

                return true;
            }
        }

        return false;
    }

    private boolean hasPDFSignature(byte[] fileBytes) {
        byte[] signature = "%PDF-".getBytes(StandardCharsets.US_ASCII);
        int searchLimit = Math.min(fileBytes.length, 1024);

        for (int offset = 0;
            offset <= searchLimit - signature.length;
            offset++) {

            boolean matches = true;

            for (int index = 0; index < signature.length; index++) {
                if (fileBytes[offset + index] != signature[index]) {
                    matches = false;
                    break;
                }
            }

            if (matches) {
                return true;
            }
        }

        return false;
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
