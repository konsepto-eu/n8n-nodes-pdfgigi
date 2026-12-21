# n8n-nodes-pdfgigi

This is an n8n community node for [PDFGigi](https://pdfgigi.com), a PDF generation API. It makes a PDF in one step from any of the three inputs PDFGigi takes: a template and your JSON, your own HTML, or the address of a web page. A trigger starts a workflow for each new PDF on your account.

Every request is processed in the EU, under the GDPR.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

- [Installation](#installation)
- [Operations](#operations)
- [Credentials](#credentials)
- [Usage](#usage)
- [Compatibility](#compatibility)
- [Resources](#resources)
- [Version history](#version-history)

## Installation

On your own n8n: **Settings › Community Nodes › Install**, and enter `n8n-nodes-pdfgigi`. See the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n documentation.

## Operations

**PDFGigi** node

| Resource         | Operation               | What it does                                                                                                                                         |
| ---------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDF              | Create From Template    | A ready-made template (invoice, quote, receipt, certificate, …) or one saved in your account, filled with your JSON                                  |
| PDF              | Create From HTML        | Your own HTML and CSS                                                                                                                                |
| PDF              | Create From Web Address | The address of a public https web page                                                                                                               |
| Template         | Get Many                | Every ready-made and saved template your key can print                                                                                               |
| PDF Link         | Send                    | A PDF made with PDFGigi goes to someone by link: the link to pass on, or emailed to them too                                                         |
| PDF Link         | Get                     | The link's state, its settings and, on paid plans, its access report: when it was first and last opened, how many times it was opened and downloaded |
| Approval         | Send                    | A PDF made with PDFGigi goes to someone to approve or decline: the link to pass on, or the request emailed to them                                   |
| Approval         | Get                     | The request's state and, once decided, the decision, who decided and the copy with the record page                                                   |
| Document Request | Request                 | Ask someone for a document: they photograph it or pick a file on their phone, and you get one PDF                                                    |
| Document Request | Get                     | The request's state and, once the document has arrived, the PDF's download link                                                                      |

Each Create operation returns the PDF's `id`, a signed download `url` (it works for one hour), `expiresAt`, `pages` and `bytes`. Turn on **Download the PDF** to also get the file itself as binary data, ready for an Email, Google Drive or S3 node.

Options: page format (A4, Letter), landscape, margins, file name, password, compression; for HTML and web addresses also header, footer, JavaScript, wait for a CSS selector and a delay; for templates also e-invoices (E-Invoice: a Factur-X / ZUGFeRD PDF, the invoice data as XML in EN 16931, or XRechnung for German public bodies; XML and XRechnung come back as an XML file) and fields printed as raw HTML.

**PDFGigi Trigger** node

| Event                   | What it does                                                                                                                                                                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Approval Decided        | Starts the workflow once for each approval request the recipient approved or declined.                                                                                                                                                  |
| Document Arrived        | Starts the workflow once for each document you asked for that has arrived, when its PDF is ready (`pdfUrl`).                                                                                                                            |
| Document Cannot Be Sent | Starts the workflow once for each document request the other person said they cannot answer, with their note.                                                                                                                           |
| New PDF                 | Starts the workflow once for each new PDF on your account, oldest first, with its `id`, `filename`, `createdAt`, a fresh download `url`, `expiresAt`, `pages` and `bytes`. n8n checks for new PDFs on the schedule you set in the node. |
| PDF Downloaded          | Starts the workflow once for each PDF link, at its first download. On paid plans.                                                                                                                                                       |
| PDF Opened              | Starts the workflow once for each PDF link, at its first opening. On paid plans.                                                                                                                                                        |

The first check after you activate the workflow only marks where to start: PDFs made before it do not start the workflow.

PDF Opened and PDF Downloaded read the access report of your 100 newest links. The free plan has no access report: there they do not start the workflow. If you open a link yourself while logged in to your PDFGigi dashboard, it is not counted.

**Last Day** and **No Download Button** (PDF Link: Send, Additional Fields) are on paid plans too; on the free plan the node stops with the API's error `paid_only`. A new link takes credits from your plan, as in the dashboard.

## Credentials

1. Sign up at [pdfgigi.com](https://pdfgigi.com). The free plan includes 50 credits a month: a PDF made with this node takes 1 credit there, a new PDF link takes 10.
2. Create an API key. It is shown once.
3. In n8n, create **PDFGigi API** credentials and paste the key. n8n checks it against your account.

The key is sent as `Authorization: Bearer <key>` to `https://api.pdfgigi.com` only.

## Usage

**An invoice for each new order**

1. Webhook (or your shop's trigger): a new order arrives.
2. PDFGigi: **Create From Template**, template _Invoice_, **Data (JSON)** mapped from the order, **Download the PDF** on.
3. Send Email: attach the binary field `data`.

The fields each template takes, with a sample, are listed on its page at [pdfgigi.com/en/templates](https://pdfgigi.com/en/templates). A wrong or missing field stops the node with the API's error code and the field's path, for example `invalid_data` at `data.customer.name`.

**A web page archived as PDF every morning**

1. Schedule Trigger: every day at 07:00.
2. PDFGigi: **Create From Web Address**, `https://example.com/report`, landscape.
3. Google Drive: upload the binary field.

Errors from the API (too few credits left, a page that could not be loaded, a render that took too long) show their code and message; with **On Error › Continue** the workflow goes on with the error in the item.

## Compatibility

Built with `@n8n/node-cli` 1.4 and tested with n8n 2.50.8 on Node.js 24.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- [PDFGigi API guide](https://pdfgigi.com/en/api)
- [PDFGigi and n8n](https://pdfgigi.com/en/integrations/n8n)

## Version history

See [CHANGELOG.md](CHANGELOG.md).
