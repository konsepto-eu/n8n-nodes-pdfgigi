# Changelog

## 0.4.0

- PDF Link: Send (a PDF made with PDFGigi goes to someone by link: the link to pass on, or emailed to them with Email the Link To; on paid plans with a last day or without a download button) and Get (its state, its settings and, on paid plans, its access report).
- PDFGigi Trigger: PDF Opened and PDF Downloaded, each link once, at its first opening and first download. They read the access report, which is on paid plans; on the free plan they do not start the workflow.

## 0.3.0

- Approval: Send (a PDF made with PDFGigi goes to someone to approve or decline; the link to pass on, or the request emailed with Email the Request To) and Get (its state and, once decided, the decision and the copy with the record page).
- Document Request: Request (ask someone for a document; they photograph it or pick a file, and you get one PDF) and Get (its state and, once the document has arrived, the PDF's link).
- PDFGigi Trigger: Approval Decided, Document Arrived (the PDF is ready) and Document Cannot Be Sent, each item once.

## 0.2.0

- E-Invoice option for the invoice template: an e-invoice PDF (Factur-X / ZUGFeRD), the invoice data as XML (EN 16931, CII), or XRechnung 3.0 for German public bodies; "Off" turns a saved invoice's e-invoice off for one request. Paid plans only, as in the API.
- With "Download the PDF" on, an e-invoice made as XML is added as an XML file (`.xml`, `application/xml`).
- The Factur-X option stays for existing workflows; when both are set, E-Invoice counts.

## 0.1.1

- The package no longer ships the TypeScript build cache (dist/tsconfig.tsbuildinfo).
- First release published through npm trusted publishing.

## 0.1.0

- PDFGigi node: create a PDF from a template and JSON, from HTML or from a web address; list templates; optional download of the PDF as binary data.
- PDFGigi Trigger: New PDF (polling).
- PDFGigi API credentials (API key).
