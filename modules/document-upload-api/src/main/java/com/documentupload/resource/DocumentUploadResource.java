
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

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import java.nio.charset.StandardCharsets;

import java.text.Normalizer;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

import java.util.regex.Pattern;

import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import jakarta.servlet.http.HttpServletRequest;

import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.PATCH;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.UriInfo;

import org.osgi.service.component.annotations.Component;
import org.osgi.service.component.annotations.Reference;

@Component(
    property = {
        "osgi.jaxrs.resource=true",
        "osgi.jaxrs.application.select=(osgi.jaxrs.name=DocumentUpload.Rest)"
    },
    service = DocumentUploadResource.class
)
@Path("/{contentType}")
public class DocumentUploadResource {

    private static final Log _log =
        LogFactoryUtil.getLog(DocumentUploadResource.class);

    private static final long MAX_FILE_SIZE =
        10L * 1024L * 1024L;

    private static final int MAX_OBJECT_REQUEST_SIZE =
        5 * 1024 * 1024;
    private static final int MAX_OBJECT_RESPONSE_SIZE =
        10 * 1024 * 1024;
    private static final int MAX_DOCUMENT_METADATA_RESPONSE_SIZE =
        256 * 1024;
    private static final int MAX_DOCUMENT_METADATA_BATCH_SIZE = 50;
    private static final int MAX_ZIP_ENTRIES = 10000;
    private static final long MAX_UNCOMPRESSED_OFFICE_SIZE =
        100L * 1024L * 1024L;
    private static final HttpClient _OBJECT_HTTP_CLIENT =
        HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    private static final Object _UPLOAD_LOCK = new Object();
    private final ConcurrentMap<String, Long>
        _departmentAssetLibraryGroupIds = new ConcurrentHashMap<>();

    private static final String CIRCULARS_FOLDER = "Circulars";
    private static final String POLICIES_FOLDER = "Policies";
    private static final String MANUAL_SOP_FOLDER = "Manual Sop";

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

    private static final String ANNEXURE_FOLDER_NAME = "Annexure Files";

    private static final Pattern LEGACY_ANNEXURE_FOLDER_PATTERN =
        Pattern.compile("^Annexure\\s*(\\d+)$", Pattern.CASE_INSENSITIVE);

    @Reference
    private DLAppService _dlAppService;

    @Reference
    private GroupLocalService _groupLocalService;

    @Reference
    private UserLocalService _userLocalService;

    @GET
    @Path("/objects/{objectType}")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getObjectEntries(
        @PathParam("contentType") String contentType,
        @PathParam("objectType") String objectType,
        @Context HttpServletRequest request,
        @Context UriInfo uriInfo) {

        return proxyObjectRequest(
            contentType, objectType, "GET", null, null, request, uriInfo
        );
    }

    @POST
    @Path("/objects/{objectType}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    public Response createObjectEntry(
        @PathParam("contentType") String contentType,
        @PathParam("objectType") String objectType,
        @Context HttpServletRequest request,
        @Context UriInfo uriInfo,
        InputStream inputStream) {

        return proxyObjectRequest(
            contentType, objectType, "POST", null, inputStream,
            request, uriInfo
        );
    }

    @PUT
    @Path("/objects/{objectType}/{entryId}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    public Response replaceObjectEntry(
        @PathParam("contentType") String contentType,
        @PathParam("objectType") String objectType,
        @PathParam("entryId") String entryId,
        @Context HttpServletRequest request,
        @Context UriInfo uriInfo,
        InputStream inputStream) {

        return proxyObjectRequest(
            contentType, objectType, "PUT", entryId, inputStream,
            request, uriInfo
        );
    }

    @PATCH
    @Path("/objects/{objectType}/{entryId}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    public Response updateObjectEntry(
        @PathParam("contentType") String contentType,
        @PathParam("objectType") String objectType,
        @PathParam("entryId") String entryId,
        @Context HttpServletRequest request,
        @Context UriInfo uriInfo,
        InputStream inputStream) {

        return proxyObjectRequest(
            contentType, objectType, "PATCH", entryId, inputStream,
            request, uriInfo
        );
    }

    @GET
    @Path("/objects/{objectType}/{entryId}")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getObjectEntry(
        @PathParam("contentType") String contentType,
        @PathParam("objectType") String objectType,
        @PathParam("entryId") String entryId,
        @Context HttpServletRequest request,
        @Context UriInfo uriInfo) {

        return proxyObjectRequest(
            contentType, objectType, "GET", entryId, null, request, uriInfo
        );
    }

    @GET
    @Path("/documents/{fileEntryId}")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getHeadlessDocument(
        @PathParam("contentType") String contentType,
        @PathParam("fileEntryId") String fileEntryId,
        @Context HttpServletRequest request,
        @Context UriInfo uriInfo) {

        return proxyObjectRequest(
            contentType, "documents", "GET", fileEntryId, null,
            request, uriInfo
        );
    }

    @GET
    @Path("/documents")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getHeadlessDocuments(
        @PathParam("contentType") String contentType,
        @QueryParam("fileEntryIds") List<String> fileEntryIds,
        @Context HttpServletRequest request) {

        if (getDocumentRootFolder(contentType) == null) {
            return recordError(contentType,
                Response.Status.BAD_REQUEST,
                "Unsupported document type."
            );
        }

        if (PortalUtil.getUserId(request) <= 0) {
            return recordError(contentType,
                Response.Status.UNAUTHORIZED,
                "Please sign in to access these documents."
            );
        }

        if (fileEntryIds == null || fileEntryIds.isEmpty() ||
            fileEntryIds.size() > MAX_DOCUMENT_METADATA_BATCH_SIZE) {

            return recordError(contentType,
                Response.Status.BAD_REQUEST,
                "Provide between 1 and " +
                    MAX_DOCUMENT_METADATA_BATCH_SIZE +
                    " document IDs."
            );
        }

        Set<String> uniqueFileEntryIds =
            new HashSet<>(fileEntryIds);

        if (uniqueFileEntryIds.size() != fileEntryIds.size()) {
            return recordError(contentType,
                Response.Status.BAD_REQUEST,
                "Document IDs must be unique."
            );
        }

        for (String fileEntryId : uniqueFileEntryIds) {
            if (fileEntryId == null ||
                !fileEntryId.matches("\\d{1,19}")) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "A document ID is invalid."
                );
            }
        }

        try {
            String portalURL = PortalUtil.getPortalURL(request);
            URI portalURI = URI.create(portalURL);

            if (!("http".equalsIgnoreCase(portalURI.getScheme()) ||
                    "https".equalsIgnoreCase(portalURI.getScheme())) ||
                portalURI.getHost() == null ||
                portalURI.getUserInfo() != null) {

                throw new IOException(
                    "The configured portal URL is invalid."
                );
            }

            String cookie = request.getHeader("Cookie");
            String csrfToken = request.getHeader("X-CSRF-Token");
            List<CompletableFuture<Map.Entry<String, String>>> requests =
                new ArrayList<>();

            for (String fileEntryId : uniqueFileEntryIds) {
                URI documentURI = URI.create(
                    portalURL.replaceAll("/+$", "") +
                        "/o/headless-delivery/v1.0/documents/" +
                        fileEntryId
                );
                HttpRequest.Builder requestBuilder =
                    HttpRequest.newBuilder(documentURI)
                        .timeout(Duration.ofSeconds(20))
                        .header("Accept", MediaType.APPLICATION_JSON);

                if (cookie != null && !cookie.isBlank()) {
                    requestBuilder.header("Cookie", cookie);
                }

                if (csrfToken != null && !csrfToken.isBlank()) {
                    requestBuilder.header("X-CSRF-Token", csrfToken);
                }

                CompletableFuture<Map.Entry<String, String>> metadata =
                    _OBJECT_HTTP_CLIENT.sendAsync(
                        requestBuilder.GET().build(),
                        HttpResponse.BodyHandlers.ofInputStream()
                    ).thenApply(
                        upstreamResponse -> {
                            try (InputStream responseStream =
                                    upstreamResponse.body()) {

                                if (upstreamResponse.statusCode() < 200 ||
                                    upstreamResponse.statusCode() >= 300 ||
                                    !upstreamResponse.headers()
                                        .firstValue("Content-Type")
                                        .orElse("")
                                        .toLowerCase(Locale.ROOT)
                                        .contains("json")) {

                                    return Map.entry(fileEntryId, "");
                                }

                                byte[] responseBody =
                                    responseStream.readNBytes(
                                        MAX_DOCUMENT_METADATA_RESPONSE_SIZE +
                                            1
                                    );

                                if (responseBody.length >
                                    MAX_DOCUMENT_METADATA_RESPONSE_SIZE) {

                                    return Map.entry(fileEntryId, "");
                                }

                                JSONObject document =
                                    JSONFactoryUtil.createJSONObject(
                                        new String(
                                            responseBody,
                                            StandardCharsets.UTF_8
                                        )
                                    );
                                String contentURL =
                                    document.getString("contentUrl");

                                if (contentURL == null ||
                                    contentURL.isBlank()) {

                                    return Map.entry(fileEntryId, "");
                                }

                                return Map.entry(
                                    fileEntryId, contentURL
                                );
                            }
                            catch (Exception exception) {
                                throw new java.util.concurrent
                                    .CompletionException(exception);
                            }
                        }
                    );

                requests.add(metadata);
            }

            CompletableFuture.allOf(
                requests.toArray(new CompletableFuture[0])
            ).join();

            JSONArray items = JSONFactoryUtil.createJSONArray();

            for (CompletableFuture<Map.Entry<String, String>> future :
                    requests) {

                Map.Entry<String, String> metadata = future.join();

                if (metadata.getValue().isBlank()) {
                    continue;
                }

                JSONObject item = JSONFactoryUtil.createJSONObject();

                item.put("fileEntryId", metadata.getKey());
                item.put("contentUrl", metadata.getValue());
                items.put(item);
            }

            JSONObject result = JSONFactoryUtil.createJSONObject();

            result.put("items", items);

            return Response.ok(result.toString())
                .header("Cache-Control", "private, no-store")
                .build();
        }
        catch (Exception exception) {
            _log.error(
                "Unable to resolve document metadata for the current user.",
                exception
            );

            return recordError(contentType,
                Response.Status.BAD_GATEWAY,
                "Unable to resolve document metadata."
            );
        }
    }

    private Response proxyObjectRequest(
        String contentType,
        String objectType,
        String method,
        String entryId,
        InputStream inputStream,
        HttpServletRequest request,
        UriInfo uriInfo) {

        String objectPath = getHeadlessObjectPath(
            contentType, objectType, method, entryId
        );

        if (objectPath == null) {
            return recordError(contentType,
                Response.Status.BAD_REQUEST,
                "Unsupported Object API request."
            );
        }

        if (PortalUtil.getUserId(request) <= 0) {
            return recordError(contentType,
                Response.Status.UNAUTHORIZED,
                "Please sign in to access these records."
            );
        }

        try {
            String portalURL = PortalUtil.getPortalURL(request);
            URI portalURI = URI.create(portalURL);

            if (!("http".equalsIgnoreCase(portalURI.getScheme()) ||
                    "https".equalsIgnoreCase(portalURI.getScheme())) ||
                portalURI.getHost() == null ||
                portalURI.getUserInfo() != null) {

                throw new IOException(
                    "The configured portal URL is invalid."
                );
            }

            String query = encodeQuery(uriInfo);
            URI upstreamURI = URI.create(
                portalURL.replaceAll("/+$", "") + objectPath + query
            );
            HttpRequest.Builder requestBuilder =
                HttpRequest.newBuilder(upstreamURI)
                    .timeout(Duration.ofSeconds(20))
                    .header("Accept", MediaType.APPLICATION_JSON);

            String cookie = request.getHeader("Cookie");

            if (cookie != null && !cookie.isBlank()) {
                requestBuilder.header("Cookie", cookie);
            }

            String csrfToken = request.getHeader("X-CSRF-Token");

            if (csrfToken != null && !csrfToken.isBlank()) {
                requestBuilder.header("X-CSRF-Token", csrfToken);
            }

            HttpRequest.BodyPublisher bodyPublisher =
                HttpRequest.BodyPublishers.noBody();

            if (inputStream != null) {
                byte[] requestBody = inputStream.readNBytes(
                    MAX_OBJECT_REQUEST_SIZE + 1
                );

                if (requestBody.length > MAX_OBJECT_REQUEST_SIZE) {
                    return recordError(contentType,
                        Response.Status.REQUEST_ENTITY_TOO_LARGE,
                        "Object request is too large."
                    );
                }

                requestBuilder.header(
                    "Content-Type", MediaType.APPLICATION_JSON
                );
                bodyPublisher =
                    HttpRequest.BodyPublishers.ofByteArray(requestBody);
            }

            HttpRequest upstreamRequest = requestBuilder
                .method(method, bodyPublisher)
                .build();
            HttpResponse<InputStream> upstreamResponse =
                _OBJECT_HTTP_CLIENT.send(
                    upstreamRequest,
                    HttpResponse.BodyHandlers.ofInputStream()
                );
            int status = upstreamResponse.statusCode();
            byte[] responseBody;

            try (InputStream responseStream = upstreamResponse.body()) {
                responseBody = responseStream.readNBytes(
                    MAX_OBJECT_RESPONSE_SIZE + 1
                );
            }

            if (responseBody.length > MAX_OBJECT_RESPONSE_SIZE) {
                return recordError(contentType,
                    Response.Status.BAD_GATEWAY,
                    "Object service response exceeded the allowed size."
                );
            }

            if (responseBody.length == 0) {
                return Response.status(status)
                    .header("Cache-Control", "no-store")
                    .build();
            }

            String responseContentType = upstreamResponse.headers()
                .firstValue("Content-Type")
                .orElse(null);

            if (responseContentType == null ||
                !responseContentType.toLowerCase(Locale.ROOT)
                    .contains("json")) {

                return recordError(contentType,
                    Response.Status.BAD_GATEWAY,
                    "The Object service returned an unsupported response."
                );
            }

            responseBody = removeObjectActionLinks(responseBody);

            return Response.status(status)
                .type(MediaType.APPLICATION_JSON)
                .header("Cache-Control", "no-store")
                .entity(responseBody)
                .build();
        }
        catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            _log.error("Object API proxy request was interrupted.", exception);

            return recordError(contentType,
                Response.Status.GATEWAY_TIMEOUT,
                "The Object service request was interrupted."
            );
        }
        catch (Exception exception) {
            _log.error("Unable to proxy an authenticated Object API request.",
                exception);

            return recordError(contentType,
                Response.Status.BAD_GATEWAY,
                "Unable to access the Object service."
            );
        }
    }

    private String getHeadlessObjectPath(
        String contentType,
        String objectType,
        String method,
        String entryId) {

        if (!"circular".equalsIgnoreCase(contentType) &&
            !"policy".equalsIgnoreCase(contentType) &&
            !"sop".equalsIgnoreCase(contentType)) {

            return null;
        }

        if ("documents".equals(objectType) &&
            "GET".equals(method) && entryId != null &&
            entryId.matches("\\d{1,19}")) {

            return "/o/headless-delivery/v1.0/documents/" + entryId;
        }

        String collectionPath;

        if ("departments".equals(objectType) &&
            "GET".equals(method) && entryId == null) {

            collectionPath = "/o/c/psbdepartmentsmasters/";
        }
        else if ("menus".equals(objectType) &&
            "GET".equals(method) && entryId == null) {

            if ("sop".equalsIgnoreCase(contentType)) {
                collectionPath = "/o/c/psbmanualsopmenus/";
            }
            else if ("circular".equalsIgnoreCase(contentType) ||
                "policy".equalsIgnoreCase(contentType)) {

                collectionPath = "/o/c/psbcircularmenus/";
            }
            else {
                return null;
            }
        }
        else if ("data".equals(objectType) &&
            ("circular".equalsIgnoreCase(contentType) ||
                "policy".equalsIgnoreCase(contentType) ||
                "sop".equalsIgnoreCase(contentType))) {

            if ("circular".equalsIgnoreCase(contentType)) {
                collectionPath = "/o/c/psbcirculardatas/";
            }
            else if ("policy".equalsIgnoreCase(contentType)) {
                collectionPath = "/o/c/psbpoliciesdatas/";
            }
            else {
                collectionPath = "/o/c/psbmanualsopdatas/";
            }
        }
        else {
            return null;
        }

        if (entryId == null) {
            if (!"GET".equals(method) && !"POST".equals(method)) {
                return null;
            }

            return collectionPath;
        }

        if (!entryId.matches("\\d{1,19}") ||
            !("GET".equals(method) || "PUT".equals(method) ||
                "PATCH".equals(method))) {

            return null;
        }

        return collectionPath + entryId;
    }

    private String encodeQuery(UriInfo uriInfo) {
        StringBuilder query = new StringBuilder();

        for (String name : uriInfo.getQueryParameters().keySet()) {
            List<String> values =
                uriInfo.getQueryParameters().get(name);

            for (String value : values) {
                query.append(query.length() == 0 ? '?' : '&');
                query.append(
                    URLEncoder.encode(name, StandardCharsets.UTF_8)
                );
                query.append('=');
                query.append(
                    URLEncoder.encode(value, StandardCharsets.UTF_8)
                );
            }
        }

        return query.toString();
    }

    private byte[] removeObjectActionLinks(byte[] responseBody)
        throws Exception {

        String jsonString = new String(
            responseBody, StandardCharsets.UTF_8
        );
        JSONObject jsonObject =
            JSONFactoryUtil.createJSONObject(jsonString);

        removeObjectActionLinks(jsonObject);

        return jsonObject.toString().getBytes(
            StandardCharsets.UTF_8
        );
    }

    private void removeObjectActionLinks(JSONObject jsonObject) {
        List<String> keys = new ArrayList<>();
        Iterator<String> iterator = jsonObject.keys();

        while (iterator.hasNext()) {
            keys.add(iterator.next());
        }

        for (String key : keys) {
            if ("actions".equals(key)) {
                jsonObject.remove(key);
                continue;
            }

            Object value = jsonObject.get(key);

            if (value instanceof JSONObject) {
                removeObjectActionLinks((JSONObject)value);
            }
            else if (value instanceof JSONArray) {
                JSONArray jsonArray = (JSONArray)value;

                for (int index = 0; index < jsonArray.length(); index++) {
                    Object item = jsonArray.get(index);

                    if (item instanceof JSONObject) {
                        removeObjectActionLinks((JSONObject)item);
                    }
                }
            }
        }
    }

    @GET
    @Path("/current-user")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getCurrentUser(
        @PathParam("contentType") String contentType,
        @Context HttpServletRequest request) {

        try {
            if (getDocumentRootFolder(contentType) == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Unsupported document type."
                );
            }

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return recordError(contentType,
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to update this record."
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
            _log.error("Unable to retrieve update audit details.", exception);

            return recordError(contentType,
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to retrieve update audit details."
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
        @PathParam("contentType") String contentType,
        @QueryParam("department") String department,
        @Context HttpServletRequest request) {

        try {
            String documentRootFolder =
                getDocumentRootFolder(contentType);

            if (documentRootFolder == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Unsupported document type."
                );
            }

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return recordError(contentType,
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to continue."
                );
            }

            department = normalizeDepartment(department);

            if (!isValidDepartment(department)) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid department selected."
                );
            }

            long globalGroupId =
                getDepartmentAssetLibraryGroupId(request, department);

            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                documentRootFolder
            );

            if (circularsFolder == null) {
                return recordError(contentType,
                    Response.Status.NOT_FOUND,
                    "The department Asset Library or " +
                        documentRootFolder + " folder was not found."
                );
            }

            Folder departmentFolder = circularsFolder;

            String currentFinancialYear =
                getCurrentFinancialYear();

            Folder currentYearFolder = findFolder(
                globalGroupId,
                departmentFolder.getFolderId(),
                currentFinancialYear
            );

            if (currentYearFolder == null) {
                return recordError(contentType,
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
                return recordError(contentType,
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
                "Unable to retrieve document details.",
                exception
            );

            return recordError(contentType,
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to retrieve document details."
            );
        }
    }

    @GET
    @Path("/annexure-folders")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getAnnexureFolders(
        @PathParam("contentType") String contentType,
        @QueryParam("department") String department,
        @QueryParam("year") String year,
        @Context HttpServletRequest request) {

        try {
            String documentRootFolder =
                getDocumentRootFolder(contentType);

            if (documentRootFolder == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Unsupported document type."
                );
            }

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return recordError(contentType,
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to retrieve Annexure folders."
                );
            }

            department = normalizeDepartment(department);
            year = year == null ? "" : year.trim();

            if (!isValidDepartment(department) ||
                !YEAR_PATTERN.matcher(year).matches()) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "A valid department and financial year are required."
                );
            }

            long globalGroupId =
                getDepartmentAssetLibraryGroupId(request, department);
            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                documentRootFolder
            );

            Folder departmentFolder = circularsFolder;
            Folder yearFolder = departmentFolder == null ? null :
                findFolder(
                    globalGroupId,
                    departmentFolder.getFolderId(),
                    year
                );

            if (yearFolder == null) {
                return recordError(contentType,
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

            return recordError(contentType,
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
        @PathParam("contentType") String contentType,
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
            String documentRootFolder =
                getDocumentRootFolder(contentType);

            if (documentRootFolder == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Unsupported document type."
                );
            }

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return recordError(contentType,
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

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "A valid department and financial year are required."
                );
            }

            if (!isValidRecordNumber(circularNo)) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid record number."
                );
            }

            String fileName = decodeHeaderValue(encodedFileName);

            if (fileName == null || fileName.trim().isEmpty()) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Annexure PDF file name is required."
                );
            }

            fileName = fileName.trim();

            if (fileName.length() > 255 ||
                fileName.contains("/") || fileName.contains("\\") ||
                containsControlCharacters(fileName) ||
                !"pdf".equals(getExtension(fileName))) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Annexure files must be PDF files with a valid file name."
                );
            }

            if (inputStream == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Annexure file content is missing."
                );
            }

            byte[] fileBytes = inputStream.readNBytes(
                (int)MAX_FILE_SIZE + 1
            );

            if (fileBytes.length == 0) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Please select an Annexure PDF."
                );
            }

            if (fileBytes.length > MAX_FILE_SIZE) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Annexure PDF files must not exceed 10 MB."
                );
            }

            if (!hasPDFSignature(fileBytes)) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "The selected Annexure file is not a valid PDF."
                );
            }

            if (!hasValidPDFContent(fileBytes)) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "The selected Annexure file is not a valid PDF."
                );
            }

            long globalGroupId =
                getDepartmentAssetLibraryGroupId(request, department);
            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                documentRootFolder
            );
            Folder departmentFolder = circularsFolder;
            Folder yearFolder = departmentFolder == null ? null :
                findFolder(
                    globalGroupId,
                    departmentFolder.getFolderId(),
                    year
                );

            if (yearFolder == null) {
                return recordError(contentType,
                    Response.Status.NOT_FOUND,
                    "The department's financial-year folder was not found."
                );
            }

            Folder annexureFolder = findFolder(
                globalGroupId,
                yearFolder.getFolderId(),
                ANNEXURE_FOLDER_NAME
            );

            if (annexureFolder == null ||
                !ANNEXURE_FOLDER_NAME.equals(folderName)) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "The Annexure Files folder is not configured for this department and financial year."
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

                        return recordError(contentType,
                            Response.Status.BAD_REQUEST,
                            "A valid source department and financial year are required for replacement."
                        );
                    }

                    long sourceRepositoryId =
                        getDepartmentAssetLibraryGroupId(
                            request, sourceDepartment);
                    Folder sourceCircularsFolder = findFolder(
                        sourceRepositoryId,
                        DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                        documentRootFolder
                    );
                    Folder sourceDepartmentFolder =
                        sourceCircularsFolder;
                    Folder sourceYearFolder =
                        sourceDepartmentFolder == null ? null :
                            findFolder(
                                sourceRepositoryId,
                                sourceDepartmentFolder.getFolderId(),
                                sourceYear
                            );
                    Folder sourceAnnexureFolder =
                        sourceYearFolder == null ? null :
                            findFolderById(
                                sourceRepositoryId,
                                sourceYearFolder.getFolderId(),
                                replacedFile.getFolderId()
                            );
                    String sourceFolderName =
                        sourceAnnexureFolder == null ? "" :
                            sourceAnnexureFolder.getName();
                    boolean validSourceFolder =
                        ANNEXURE_FOLDER_NAME.equals(sourceFolderName) ||
                        LEGACY_ANNEXURE_FOLDER_PATTERN.matcher(
                            sourceFolderName
                        ).matches();

                    if (replacedFile.getRepositoryId() !=
                            sourceRepositoryId ||
                        sourceAnnexureFolder == null ||
                        !validSourceFolder ||
                        replacedFile.getFolderId() !=
                            sourceAnnexureFolder.getFolderId() ||
                        !containsFileEntry(
                            sourceRepositoryId,
                            sourceCircularsFolder.getFolderId(),
                            replaceFileEntryId
                        ) ||
                        !circularNo.equals(
                            getDescriptionValue(
                                replacedFile.getDescription(),
                                getRecordNumberField(contentType)
                            )
                        ) ||
                        !sourceFolderName.equals(
                            getDescriptionValue(
                                replacedFile.getDescription(),
                                "Annexure Folder"
                            )
                        )) {

                        return recordError(contentType,
                            Response.Status.FORBIDDEN,
                            "The replacement file does not belong to this record's Annexure files."
                        );
                    }
                }

                String safeCircularNumber = circularNo.replaceAll(
                    "[^\\p{L}\\p{N}._-]",
                    "-"
                );
                String storedFileName =
                    safeCircularNumber + "-" + fileName;

                if (storedFileName.length() > 255) {
                    return recordError(contentType,
                        Response.Status.BAD_REQUEST,
                        "The record-number prefix makes the Annexure file name exceed 255 characters."
                    );
                }

                if (hasCircularAnnexureFileName(
                        globalGroupId,
                        annexureFolder.getFolderId(),
                        contentType,
                        circularNo,
                        storedFileName,
                        replaceFileEntryId)) {

                    return recordError(contentType,
                        Response.Status.CONFLICT,
                        "This record already has an Annexure file with the same file name."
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
                        getRecordTypeName(contentType) + " Annexure" +
                        " | Department: " + department +
                        " | Financial Year: " + year +
                        " | " + getRecordNumberField(contentType) +
                            ": " + circularNo +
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
                            "Updated " +
                                getRecordTypeName(contentType)
                                    .toLowerCase(Locale.ROOT) +
                                " Annexure",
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
                    documentRootFolder + "/" +
                    year + "/" +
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
                json.put(
                    "policy".equalsIgnoreCase(contentType) ?
                        "policyNo" : "circularNo",
                    circularNo
                );

                return Response.ok(json.toString()).build();
            }
        }
        catch (Exception exception) {
            _log.error("Unable to upload Annexure PDF.", exception);

            return recordError(contentType,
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
        @PathParam("contentType") String contentType,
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
            String documentRootFolder =
                getDocumentRootFolder(contentType);

            if (documentRootFolder == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Unsupported document type."
                );
            }

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return recordError(contentType,
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to move document files."
                );
            }

            language = normalizeLanguage(language);
            sourceDepartment = normalizeDepartment(sourceDepartment);
            targetDepartment = normalizeDepartment(targetDepartment);
            circularNo = circularNo == null ? "" : circularNo.trim();

            if (fileEntryId <= 0 ||
                (!"English".equals(language) &&
                    !"Hindi".equals(language)) ||
                !isValidRecordNumber(circularNo) ||
                !isValidDepartment(sourceDepartment) ||
                !isValidDepartment(targetDepartment) ||
                sourceYear == null ||
                !YEAR_PATTERN.matcher(sourceYear).matches() ||
                targetYear == null ||
                !YEAR_PATTERN.matcher(targetYear).matches()) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid document file move details."
                );
            }

            long sourceRepositoryId =
                getDepartmentAssetLibraryGroupId(
                    request, sourceDepartment);
            long targetRepositoryId =
                getDepartmentAssetLibraryGroupId(
                    request, targetDepartment);
            Folder sourceCircularsFolder = findFolder(
                sourceRepositoryId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                documentRootFolder
            );
            Folder targetCircularsFolder = findFolder(
                targetRepositoryId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                documentRootFolder
            );

            if (sourceCircularsFolder == null ||
                targetCircularsFolder == null) {
                return recordError(contentType,
                    Response.Status.NOT_FOUND,
                    "The source or target department Asset Library or " +
                        documentRootFolder + " folder was not found."
                );
            }

            Folder sourceDepartmentFolder = sourceCircularsFolder;
            Folder targetDepartmentFolder = targetCircularsFolder;

            Folder sourceYearFolder = findFolder(
                sourceRepositoryId,
                sourceDepartmentFolder.getFolderId(),
                sourceYear
            );
            Folder targetYearFolder = findFolder(
                targetRepositoryId,
                targetDepartmentFolder.getFolderId(),
                targetYear
            );

            if (sourceYearFolder == null || targetYearFolder == null) {
                return recordError(contentType,
                    Response.Status.NOT_FOUND,
                    "The source or target financial-year folder was not found."
                );
            }

            Folder targetDraftsFolder = findFolder(
                targetRepositoryId,
                targetYearFolder.getFolderId(),
                "Drafts"
            );
            Folder targetDraftLanguageFolder =
                targetDraftsFolder == null ? null :
                    findFolder(
                        targetRepositoryId,
                        targetDraftsFolder.getFolderId(),
                        language
                    );
            Folder targetFinalLanguageFolder = findFolder(
                targetRepositoryId,
                targetYearFolder.getFolderId(),
                language
            );

            Folder targetFolder = targetIsDraft ?
                targetDraftLanguageFolder : targetFinalLanguageFolder;

            if (targetFolder == null) {
                return recordError(contentType,
                    Response.Status.NOT_FOUND,
                    targetIsDraft ?
                        "The target Drafts language folder was not found." :
                        "The target submitted language folder was not found."
                );
            }

            FileEntry fileEntry =
                _dlAppService.getFileEntry(fileEntryId);
            boolean belongsToCirculars = containsFileEntry(
                sourceRepositoryId,
                sourceCircularsFolder.getFolderId(),
                fileEntryId
            );
            boolean belongsToCircular = circularNo.equals(
                getDescriptionValue(
                    fileEntry.getDescription(),
                    getRecordNumberField(contentType)
                )
            ) && language.equals(
                getDescriptionValue(
                    fileEntry.getDescription(),
                    "Language"
                )
            );

            if (fileEntry.getRepositoryId() != sourceRepositoryId ||
                !belongsToCirculars || !belongsToCircular) {

                return recordError(contentType,
                    Response.Status.FORBIDDEN,
                    "The file does not belong to this record and language."
                );
            }

            if (fileEntry.getFolderId() != targetFolder.getFolderId()) {
                ServiceContext serviceContext =
                    new ServiceContext();

                serviceContext.setScopeGroupId(targetRepositoryId);
                serviceContext.setCompanyId(
                    PortalUtil.getCompanyId(request)
                );
                serviceContext.setUserId(userId);

                fileEntry = _dlAppService.moveFileEntry(
                    fileEntryId,
                    targetFolder.getFolderId(),
                    serviceContext
                );

                if (fileEntry.getRepositoryId() != targetRepositoryId) {
                    throw new IllegalStateException(
                        "The document was not moved to the target Asset Library."
                    );
                }

                if (!sourceDepartment.equals(targetDepartment)) {
                    fileEntry = _dlAppService.updateFileEntry(
                        fileEntryId,
                        fileEntry.getFileName(),
                        fileEntry.getMimeType(),
                        fileEntry.getTitle(),
                        StringPool.BLANK,
                        replaceDescriptionValue(
                            fileEntry.getDescription(),
                            "Department",
                            targetDepartment
                        ),
                        "Updated document department",
                        DLVersionNumberIncrease.NONE,
                        (byte[])null,
                        null,
                        null,
                        null,
                        serviceContext
                    );
                }
            }

            JSONObject json =
                JSONFactoryUtil.createJSONObject();

            json.put("success", true);
            json.put("fileEntryId", fileEntry.getFileEntryId());
            json.put(
                "filePath",
                documentRootFolder + "/" + targetYear + "/" +
                    (targetIsDraft ? "Drafts/" : "") +
                    language + "/" + fileEntry.getFileName()
            );

            return Response.ok(json.toString()).build();
        }
        catch (Exception exception) {
            _log.error("Unable to move document.", exception);

            return recordError(contentType,
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to move document."
            );
        }
    }

    @POST
    @Path("/update-file-title")
    @Produces(MediaType.APPLICATION_JSON)
    public Response updateCircularFileTitle(
        @PathParam("contentType") String contentType,
        @QueryParam("fileEntryId") long fileEntryId,
        @QueryParam("language") String language,
        @QueryParam("circularNo") String circularNo,
        @QueryParam("department") String department,
        @QueryParam("year") String year,
        @QueryParam("title") String title,
        @Context HttpServletRequest request) {

        try {
            String documentRootFolder =
                getDocumentRootFolder(contentType);

            if (documentRootFolder == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Unsupported document type."
                );
            }

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return recordError(contentType,
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to update document titles."
                );
            }

            language = normalizeLanguage(language);
            department = normalizeDepartment(department);
            circularNo = circularNo == null ? "" : circularNo.trim();
            title = title == null ? "" : title.trim();

            if (fileEntryId <= 0 ||
                (!"English".equals(language) &&
                    !"Hindi".equals(language)) ||
                !isValidRecordNumber(circularNo) ||
                !isValidDepartment(department) ||
                year == null || !YEAR_PATTERN.matcher(year).matches() ||
                title.isEmpty() || title.length() > 255 ||
                containsControlCharacters(title)) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid document title details."
                );
            }

            long globalGroupId =
                getDepartmentAssetLibraryGroupId(request, department);
            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                documentRootFolder
            );
            Folder departmentFolder = circularsFolder;
            Folder yearFolder = departmentFolder == null ? null :
                findFolder(
                    globalGroupId,
                    departmentFolder.getFolderId(),
                    year
                );

            if (yearFolder == null) {
                return recordError(contentType,
                    Response.Status.NOT_FOUND,
                    "The department or financial-year folder was not found."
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
                            getRecordNumberField(contentType)
                        )
                    ) ||
                    !language.equals(
                        getDescriptionValue(
                            fileEntry.getDescription(),
                            "Language"
                        )
                    )) {

                    return recordError(contentType,
                        Response.Status.FORBIDDEN,
                        "The file does not belong to this record, department, and year."
                    );
                }

                if (!title.equals(fileEntry.getTitle()) &&
                    hasDuplicateTitle(
                        globalGroupId,
                        yearFolder.getFolderId(),
                        title,
                        fileEntryId
                    )) {

                    return recordError(contentType,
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
                        "Updated document title",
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
            _log.error("Unable to update document title.", exception);

            return recordError(contentType,
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to update document title."
            );
        }
    }

    @POST
    @Path("/delete-draft-file")
    @Produces(MediaType.APPLICATION_JSON)
    public Response deleteDraftFile(
        @PathParam("contentType") String contentType,
        @QueryParam("fileEntryId") long fileEntryId,
        @QueryParam("language") String language,
        @QueryParam("circularNo") String circularNo,
        @QueryParam("department") String department,
        @QueryParam("year") String year,
        @Context HttpServletRequest request) {

        try {
            String documentRootFolder =
                getDocumentRootFolder(contentType);

            if (documentRootFolder == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Unsupported document type."
                );
            }

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return recordError(contentType,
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
                !isValidRecordNumber(circularNo) ||
                !isValidDepartment(department) ||
                year == null || !YEAR_PATTERN.matcher(year).matches()) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid draft file details."
                );
            }

            long globalGroupId =
                getDepartmentAssetLibraryGroupId(request, department);
            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                documentRootFolder
            );
            Folder departmentFolder = circularsFolder;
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
                return recordError(contentType,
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
                        getRecordNumberField(contentType)
                    )
                )) {

                return recordError(contentType,
                    Response.Status.FORBIDDEN,
                    "Only this record's files in its Drafts folder can be removed."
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

            return recordError(contentType,
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to remove replaced draft document."
            );
        }
    }

    @POST
    @Path("/delete-file")
    @Produces(MediaType.APPLICATION_JSON)
    public Response deleteCircularFile(
        @PathParam("contentType") String contentType,
        @QueryParam("fileEntryId") long fileEntryId,
        @QueryParam("circularNo") String circularNo,
        @QueryParam("department") String department,
        @QueryParam("year") String year,
        @QueryParam("fileType") String fileType,
        @QueryParam("language") String language,
        @QueryParam("folderName") String folderName,
        @Context HttpServletRequest request) {

        try {
            String documentRootFolder =
                getDocumentRootFolder(contentType);

            if (documentRootFolder == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Unsupported document type."
                );
            }

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return recordError(contentType,
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to remove document files."
                );
            }

            department = normalizeDepartment(department);
            circularNo = circularNo == null ? "" : circularNo.trim();
            year = year == null ? "" : year.trim();
            fileType = fileType == null ? "" : fileType.trim();
            language = normalizeLanguage(language);
            folderName = folderName == null ? "" : folderName.trim();

            if (fileEntryId <= 0 ||
                !isValidRecordNumber(circularNo) ||
                !isValidDepartment(department) ||
                !YEAR_PATTERN.matcher(year).matches()) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid document file details."
                );
            }

            long globalGroupId =
                getDepartmentAssetLibraryGroupId(request, department);
            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                documentRootFolder
            );
            Folder departmentFolder = circularsFolder;
            Folder yearFolder = departmentFolder == null ? null :
                findFolder(
                    globalGroupId,
                    departmentFolder.getFolderId(),
                    year
                );

            if (yearFolder == null) {
                return recordError(contentType,
                    Response.Status.NOT_FOUND,
                    "Financial-year folder not found."
                );
            }

            FileEntry fileEntry =
                _dlAppService.getFileEntry(fileEntryId);
            boolean belongsToCircular = circularNo.equals(
                getDescriptionValue(
                    fileEntry.getDescription(),
                    getRecordNumberField(contentType)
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
                    (ANNEXURE_FOLDER_NAME.equals(folderName) ||
                        LEGACY_ANNEXURE_FOLDER_PATTERN.matcher(
                            folderName
                        ).matches()) &&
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

                return recordError(contentType,
                    Response.Status.FORBIDDEN,
                    "The file does not belong to this record and file type."
                );
            }

            _dlAppService.deleteFileEntry(fileEntryId);

            JSONObject json =
                JSONFactoryUtil.createJSONObject();

            json.put("success", true);

            return Response.ok(json.toString()).build();
        }
        catch (Exception exception) {
            _log.error("Unable to remove document file.", exception);

            return recordError(contentType,
                Response.Status.INTERNAL_SERVER_ERROR,
                "Unable to remove document file."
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
        @PathParam("contentType") String contentType,
        @QueryParam("fileEntryId") long fileEntryId,
        @Context HttpServletRequest request) {

        try {
            String documentRootFolder =
                getDocumentRootFolder(contentType);

            if (documentRootFolder == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Unsupported document type."
                );
            }

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return recordError(contentType,
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to download this document."
                );
            }

            if (fileEntryId <= 0) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "A valid document ID is required."
                );
            }

            FileEntry fileEntry =
                _dlAppService.getFileEntry(fileEntryId);

            long globalGroupId =
                getDepartmentAssetLibraryGroupId(
                    request,
                    normalizeDepartment(
                        getDescriptionValue(
                            fileEntry.getDescription(), "Department"
                        )
                    )
                );
            Folder rootFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                documentRootFolder
            );

            if (rootFolder == null ||
                fileEntry.getRepositoryId() != globalGroupId ||
                !containsFileEntry(
                    globalGroupId,
                    rootFolder.getFolderId(),
                    fileEntryId
                )) {

                return recordError(contentType,
                    Response.Status.FORBIDDEN,
                    "The document does not belong to this " +
                        getRecordTypeName(contentType).toLowerCase(
                            Locale.ROOT
                        ) + " library."
                );
            }

            if (!"pdf".equals(getExtension(fileEntry.getFileName()))) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Only PDF documents can be downloaded from this endpoint."
                );
            }

            User user = _userLocalService.getUser(userId);
            String screenName = user.getScreenName();

            if (screenName == null || screenName.trim().isEmpty()) {
                return recordError(contentType,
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
                "Unable to create a watermarked document download.",
                exception
            );

            return recordError(contentType,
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

        @PathParam("contentType") String contentType,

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
            String documentRootFolder =
                getDocumentRootFolder(contentType);

            if (documentRootFolder == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Unsupported document type."
                );
            }

            long userId = PortalUtil.getUserId(request);

            if (userId <= 0) {
                return recordError(contentType,
                    Response.Status.UNAUTHORIZED,
                    "Please sign in to upload."
                );
            }

            // Department validation

            department = normalizeDepartment(department);

            if (!isValidDepartment(department)) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid department."
                );
            }

            // Language validation

            language = normalizeLanguage(language);

            if (!"English".equals(language) &&
                !"Hindi".equals(language)) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Language must be English or Hindi."
                );
            }

            // Reference number validation

            if (departmentReferenceNumber == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Department reference number is required."
                );
            }

            departmentReferenceNumber =
                departmentReferenceNumber.trim();

            if (!REFERENCE_PATTERN.matcher(
                departmentReferenceNumber
            ).matches()) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid department reference number."
                );
            }

            // Date validation

            if (documentDate == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Document date is required."
                );
            }

            try {

                LocalDate.parse(documentDate);

            }
            catch (DateTimeParseException exception) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid document date."
                );
            }

            // Circular number validation

            if (circularNo == null) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid record number."
                );
            }

            circularNo = circularNo.trim();

            if (!isValidRecordNumber(circularNo)) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid record number."
                );
            }

            // Year validation

            if (year == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Year is required."
                );
            }

            year = year.trim();

            if (!YEAR_PATTERN.matcher(year).matches()) {
                return recordError(contentType,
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

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "File name is required."
                );
            }

            fileName = fileName.trim();

            if (fileName.length() > 255 ||
                fileName.contains("/") ||
                fileName.contains("\\") ||
                containsControlCharacters(fileName)) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid file name."
                );
            }

            if (documentTitle == null ||
                documentTitle.trim().isEmpty()) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Document title is required."
                );
            }

            documentTitle = documentTitle.trim();

            if (documentTitle.length() > 255 ||
                containsControlCharacters(documentTitle)) {

                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Invalid document title."
                );
            }

            // Extension validation

            String extension = getExtension(fileName);

            if (!ALLOWED_EXTENSIONS.contains(extension)) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Unsupported file format."
                );
            }

            if (inputStream == null) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "File content is missing."
                );
            }

            // Read maximum 10 MB + 1 byte

            byte[] fileBytes = inputStream.readNBytes(
                (int) MAX_FILE_SIZE + 1
            );

            if (fileBytes.length == 0) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Please select a file."
                );
            }

            if (fileBytes.length > MAX_FILE_SIZE) {
                return recordError(contentType,
                    Response.Status.BAD_REQUEST,
                    "Maximum file size is 10 MB."
                );
            }

            if (!hasValidUploadedContent(extension, fileBytes)) {
                return recordError(contentType,
                    Response.Status.UNSUPPORTED_MEDIA_TYPE,
                    "The file content does not match a supported file format."
                );
            }

            // Department Asset Library

            long globalGroupId =
                getDepartmentAssetLibraryGroupId(request, department);

            Folder circularsFolder = findFolder(
                globalGroupId,
                DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                documentRootFolder
            );

            if (circularsFolder == null) {
                return recordError(contentType,
                    Response.Status.NOT_FOUND,
                    "The department Asset Library or " +
                        documentRootFolder + " folder was not found."
                );
            }

            Folder departmentFolder = circularsFolder;

            // Year folder

            Folder yearFolder = findFolder(
                globalGroupId,
                departmentFolder.getFolderId(),
                year
            );

            if (yearFolder == null) {
                return recordError(contentType,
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
                    return recordError(contentType,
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
                return recordError(contentType,
                    Response.Status.NOT_FOUND,
                    language + " folder not found."
                );
            }

            if (replaceFileEntryId > 0) {
                FileEntry replacedFile =
                    _dlAppService.getFileEntry(replaceFileEntryId);

                if (!isValidDepartment(sourceDepartment) ||
                    !YEAR_PATTERN.matcher(sourceYear).matches()) {

                    return recordError(contentType,
                        Response.Status.BAD_REQUEST,
                        "A valid source department and financial year are required for replacement."
                    );
                }

                long sourceRepositoryId =
                    getDepartmentAssetLibraryGroupId(
                        request, sourceDepartment);
                Folder sourceCircularsFolder = findFolder(
                    sourceRepositoryId,
                    DLFolderConstants.DEFAULT_PARENT_FOLDER_ID,
                    documentRootFolder
                );
                Folder sourceDepartmentFolder = sourceCircularsFolder;
                Folder sourceYearFolder =
                    sourceDepartmentFolder == null ? null :
                        findFolder(
                            sourceRepositoryId,
                            sourceDepartmentFolder.getFolderId(),
                            sourceYear
                        );
                Folder sourceLanguageFolder =
                    sourceYearFolder == null ? null :
                        findFolder(
                            sourceRepositoryId,
                            sourceYearFolder.getFolderId(),
                            language
                        );
                Folder sourceDraftsFolder =
                    sourceYearFolder == null ? null :
                        findFolder(
                            sourceRepositoryId,
                            sourceYearFolder.getFolderId(),
                            "Drafts"
                        );
                Folder sourceDraftLanguageFolder =
                    sourceDraftsFolder == null ? null :
                        findFolder(
                            sourceRepositoryId,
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

                if (replacedFile.getRepositoryId() !=
                        sourceRepositoryId ||
                    !inSourceFolder ||
                    !containsFileEntry(
                        sourceRepositoryId,
                        sourceCircularsFolder.getFolderId(),
                        replaceFileEntryId
                    ) ||
                    !circularNo.equals(
                        getDescriptionValue(
                            replacedFile.getDescription(),
                            getRecordNumberField(contentType)
                        )
                    ) ||
                    !language.equals(
                        getDescriptionValue(
                            replacedFile.getDescription(),
                            "Language"
                        )
                    )) {

                    return recordError(contentType,
                        Response.Status.BAD_REQUEST,
                        "The replacement file does not belong to this record and language."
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
                getRecordTypeName(contentType) + " document" +
                " | Department: " + department +
                " | Department Reference Number: " +
                    departmentReferenceNumber +
                " | " + getRecordNumberField(contentType) +
                    ": " + circularNo +
                " | " + getRecordTypeName(contentType) + " Status: " +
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

                    return recordError(contentType,
                        Response.Status.CONFLICT,
                        "A document with this title already exists in this " +
                            "department for the current financial year."
                    );
                }

                if (hasDuplicateDepartmentReferenceNumber(
                        globalGroupId,
                        departmentFolder.getFolderId(),
                        contentType,
                        departmentReferenceNumber,
                        circularNo,
                        language,
                        replaceFileEntryId)) {

                    return recordError(contentType,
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
                            "Updated document",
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
                documentRootFolder + "/" +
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
                language + " " +
                    getRecordTypeName(contentType).toLowerCase(
                        Locale.ROOT
                    ) + " document uploaded successfully."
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
                "Document upload failed.",
                exception
            );

            return recordError(contentType,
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

    private long getDepartmentAssetLibraryGroupId(
        HttpServletRequest request,
        String department) {

        if (!isValidDepartment(department)) {
            return 0;
        }

        long companyId = PortalUtil.getCompanyId(request);
        Locale locale = PortalUtil.getLocale(request);
        String normalizedDepartment =
            normalizeForUniqueness(department);
        String cacheKey =
            companyId + ":" + locale.toLanguageTag() + ":" +
                normalizedDepartment;
        Long cachedGroupId =
            _departmentAssetLibraryGroupIds.get(cacheKey);

        if (cachedGroupId != null) {
            Group cachedGroup =
                _groupLocalService.fetchGroup(cachedGroupId);

            if (isMatchingDepartmentAssetLibrary(
                cachedGroup, companyId, locale, normalizedDepartment)) {

                return cachedGroupId;
            }

            _departmentAssetLibraryGroupIds.remove(
                cacheKey, cachedGroupId
            );
        }

        Group departmentAssetLibrary = null;

        for (Group group : _groupLocalService.getGroups(
                0, Integer.MAX_VALUE)) {

            if (!isMatchingDepartmentAssetLibrary(
                group, companyId, locale, normalizedDepartment)) {

                continue;
            }

            if (departmentAssetLibrary != null) {
                throw new IllegalStateException(
                    "Multiple Asset Libraries match department: " +
                        department
                );
            }

            departmentAssetLibrary = group;
        }

        if (departmentAssetLibrary == null) {
            return 0;
        }

        long groupId = departmentAssetLibrary.getGroupId();

        _departmentAssetLibraryGroupIds.put(cacheKey, groupId);

        return groupId;
    }

    private boolean isMatchingDepartmentAssetLibrary(
        Group group,
        long companyId,
        Locale locale,
        String normalizedDepartment) {

        return group != null && group.getCompanyId() == companyId &&
            group.isDepot() &&
            normalizedDepartment.equals(
                normalizeForUniqueness(group.getName(locale))
            );
    }

    private String getDocumentRootFolder(String contentType) {
        if ("circular".equalsIgnoreCase(contentType)) {
            return CIRCULARS_FOLDER;
        }

        if ("policy".equalsIgnoreCase(contentType)) {
            return POLICIES_FOLDER;
        }

        if ("sop".equalsIgnoreCase(contentType)) {
            return MANUAL_SOP_FOLDER;
        }

        return null;
    }

    private String getRecordTypeName(String contentType) {
        if ("policy".equalsIgnoreCase(contentType)) {
            return "Policy";
        }

        if ("sop".equalsIgnoreCase(contentType)) {
            return "SOP";
        }

        return "Circular";
    }

    private String getRecordNumberField(String contentType) {
        return getRecordTypeName(contentType) + " Number";
    }

    /*
     * Validate department.
     */
    private boolean isValidDepartment(String department) {

        return department != null &&
            !department.isEmpty() &&
            department.length() <= 255 &&
            !containsControlCharacters(department) &&
            !department.contains(" | ");
    }

    private boolean isValidRecordNumber(String recordNumber) {

        return recordNumber != null && !recordNumber.isBlank() &&
            recordNumber.length() <= 50 &&
            !containsControlCharacters(recordNumber) &&
            !recordNumber.contains(" | ");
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
        String contentType,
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
                contentType,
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
        String contentType,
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
                    getRecordNumberField(contentType)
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
                    contentType,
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

    private String replaceDescriptionValue(
        String description,
        String fieldName,
        String value) {

        String marker = " | " + fieldName + ": ";
        int start = description.indexOf(marker);

        if (start < 0) {
            throw new IllegalStateException(
                "The document description does not contain " + fieldName + "."
            );
        }

        int valueStart = start + marker.length();
        int end = description.indexOf(" | ", valueStart);

        if (end < 0) {
            end = description.length();
        }

        return description.substring(0, valueStart) + value +
            description.substring(end);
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

        if (repositoryId <= 0) {
            return null;
        }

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

    private Folder findFolderById(
        long repositoryId,
        long parentFolderId,
        long folderId) throws PortalException {

        if (repositoryId <= 0) {
            return null;
        }

        for (Folder folder :
                _dlAppService.getFolders(repositoryId, parentFolderId)) {

            if (folder.getFolderId() == folderId) {
                return folder;
            }
        }

        return null;
    }

    private List<Folder> getAnnexureFolders(
        long repositoryId,
        long yearFolderId) throws PortalException {

        List<Folder> annexureFolders = new ArrayList<>();
        Folder annexureFolder = findFolder(
            repositoryId,
            yearFolderId,
            ANNEXURE_FOLDER_NAME
        );

        if (annexureFolder != null) {
            annexureFolders.add(annexureFolder);
        }

        return annexureFolders;
    }

    private boolean hasCircularAnnexureFileName(
        long repositoryId,
        long folderId,
        String contentType,
        String circularNo,
        String fileName,
        long excludedFileEntryId) throws PortalException {

        for (FileEntry fileEntry :
                _dlAppService.getFileEntries(repositoryId, folderId)) {

            if (fileEntry.getFileEntryId() == excludedFileEntryId) {
                continue;
            }

            if (fileName.equals(fileEntry.getFileName()) &&
                circularNo.equals(
                    getDescriptionValue(
                        fileEntry.getDescription(),
                        getRecordNumberField(contentType)
                    )
                )) {

                return true;
            }
        }

        return false;
    }

    private boolean hasValidUploadedContent(
        String extension, byte[] fileBytes) {

        if ("pdf".equals(extension)) {
            return hasValidPDFContent(fileBytes);
        }

        if ("jpg".equals(extension) || "jpeg".equals(extension)) {
            return fileBytes.length >= 5 &&
                (fileBytes[0] & 0xFF) == 0xFF &&
                (fileBytes[1] & 0xFF) == 0xD8 &&
                (fileBytes[2] & 0xFF) == 0xFF &&
                (fileBytes[fileBytes.length - 2] & 0xFF) == 0xFF &&
                (fileBytes[fileBytes.length - 1] & 0xFF) == 0xD9;
        }

        if ("doc".equals(extension) || "xls".equals(extension)) {
            byte[] oleSignature = {
                (byte)0xD0, (byte)0xCF, 0x11, (byte)0xE0,
                (byte)0xA1, (byte)0xB1, 0x1A, (byte)0xE1
            };

            if (fileBytes.length < oleSignature.length) {
                return false;
            }

            for (int index = 0; index < oleSignature.length; index++) {
                if (fileBytes[index] != oleSignature[index]) {
                    return false;
                }
            }

            return true;
        }

        if ("docx".equals(extension) || "xlsx".equals(extension)) {
            return hasValidOfficeZipContent(extension, fileBytes);
        }

        return false;
    }

    private boolean hasValidOfficeZipContent(
        String extension, byte[] fileBytes) {

        boolean hasContentTypes = false;
        boolean hasExpectedDocument = false;
        int entryCount = 0;
        long uncompressedSize = 0;
        String contentTypes = null;
        byte[] buffer = new byte[8192];

        try (
            ZipInputStream zipInputStream =
                new ZipInputStream(
                    new ByteArrayInputStream(fileBytes),
                    StandardCharsets.UTF_8
                )
        ) {
            ZipEntry zipEntry;

            while ((zipEntry = zipInputStream.getNextEntry()) != null) {
                entryCount++;

                if (entryCount > MAX_ZIP_ENTRIES) {
                    return false;
                }

                String entryName = zipEntry.getName();
                String normalizedEntryName =
                    entryName.toLowerCase(Locale.ROOT);

                if (entryName.startsWith("/") ||
                    entryName.contains("\\") ||
                    Arrays.asList(entryName.split("/")).contains("..")) {

                    return false;
                }

                boolean isContentTypes =
                    "[Content_Types].xml".equals(entryName);
                ByteArrayOutputStream contentTypesOutput =
                    isContentTypes ? new ByteArrayOutputStream() : null;

                while (true) {
                    int bytesRead = zipInputStream.read(buffer);

                    if (bytesRead < 0) {
                        break;
                    }

                    uncompressedSize += bytesRead;

                    if (uncompressedSize >
                        MAX_UNCOMPRESSED_OFFICE_SIZE) {

                        return false;
                    }

                    if (contentTypesOutput != null) {
                        if (contentTypesOutput.size() + bytesRead >
                            1024 * 1024) {

                            return false;
                        }

                        contentTypesOutput.write(
                            buffer, 0, bytesRead
                        );
                    }
                }

                if (isContentTypes) {
                    if (hasContentTypes) {
                        return false;
                    }

                    hasContentTypes = true;
                    contentTypes = contentTypesOutput.toString(
                        StandardCharsets.UTF_8
                    ).toLowerCase(Locale.ROOT);
                }

                if ("docx".equals(extension) &&
                    "word/document.xml".equals(normalizedEntryName)) {

                    hasExpectedDocument = true;
                }

                if ("xlsx".equals(extension) &&
                    "xl/workbook.xml".equals(normalizedEntryName)) {

                    hasExpectedDocument = true;
                }
            }
        }
        catch (IOException exception) {
            return false;
        }

        return hasContentTypes && hasExpectedDocument &&
            contentTypes != null && !contentTypes.isBlank();
    }

    private boolean hasValidPDFContent(byte[] fileBytes) {
        if (!hasPDFSignature(fileBytes)) {
            return false;
        }

        try (PDDocument document = Loader.loadPDF(fileBytes)) {
            return document.getNumberOfPages() > 0;
        }
        catch (IOException exception) {
            return false;
        }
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
    private Response recordError(
        String contentType,
        Response.Status status,
        String message) {

        String recordType =
            getDocumentRootFolder(contentType) == null ?
                "Document request" :
                getRecordTypeName(contentType);

        return error(
            status,
            recordType + ": " + message
        );
    }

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
