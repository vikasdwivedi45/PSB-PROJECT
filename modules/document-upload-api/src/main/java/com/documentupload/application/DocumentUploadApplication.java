
package com.documentupload.application;

import jakarta.ws.rs.core.Application;

import org.osgi.service.component.annotations.Component;

@Component(
    property = {
        "osgi.jaxrs.application.base=/document-upload",
        "osgi.jaxrs.name=DocumentUpload.Rest",
        "auth.verifier.guest.allowed=false"
    },
    service = Application.class
)
public class DocumentUploadApplication extends Application {
}
