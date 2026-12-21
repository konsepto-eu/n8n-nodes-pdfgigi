import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodeProperties,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { PATHS, requestOperations, runRequestOperation } from './requests';
import { apiRequest } from './transport';

/*
 * Programmatic style: with "Download the PDF" on, one item needs two dependent requests (the
 * render, then its signed link) and a binary output, which the declarative style cannot express.
 */

const PDF_OPERATIONS = ['template', 'html', 'url'];

const show = (operation: string[]) => ({ show: { resource: ['pdf'], operation } });

/** Options of `POST /v1/render` (https://pdfgigi.com/en/api), per input as the API accepts them. */
const renderOptions: INodeProperties = {
	displayName: 'Options',
	name: 'options',
	type: 'collection',
	placeholder: 'Add Option',
	default: {},
	displayOptions: show(PDF_OPERATIONS),
	options: [
		{
			displayName: 'Compression',
			name: 'compression',
			type: 'options',
			options: [
				{ name: 'Balanced', value: 'balanced', description: 'Pictures scaled to the page' },
				{ name: 'Lossless', value: 'lossless', description: 'Pictures kept as they are' },
				{ name: 'Small', value: 'small', description: 'Smallest file' },
			],
			default: 'balanced',
			description: 'How pictures are stored in the PDF',
		},
		{
			displayName: 'Delay (Ms)',
			name: 'delay',
			type: 'number',
			typeOptions: { minValue: 0, maxValue: 10000 },
			default: 0,
			description: 'Milliseconds to wait after the page is ready, before it is printed',
			displayOptions: { show: { '/operation': ['html', 'url'] } },
		},
		{
			displayName: 'E-Invoice',
			name: 'einvoice',
			type: 'options',
			options: [
				{
					name: 'E-Invoice PDF (Factur-X)',
					value: 'facturx',
					description: 'A PDF/A-3 with the EN 16931 invoice XML inside (Factur-X / ZUGFeRD)',
				},
				{
					name: 'XML (EN 16931)',
					value: 'xml',
					description: 'The invoice data on its own, in the CII syntax, for your e-invoice provider',
				},
				{
					name: 'XRechnung',
					value: 'xrechnung',
					description:
						'XRechnung 3.0 for German public bodies: needs the Leitweg-ID as buyerReference, issuer.contact, issuer.phone, issuer.email, customer.email and payment.iban',
				},
				{
					name: 'Off: a Plain PDF',
					value: 'none',
					description: 'A plain PDF, even when the saved invoice has an e-invoice chosen',
				},
			],
			default: 'facturx',
			description:
				'What the invoice comes back as. Only for the invoice template or a saved invoice, on paid plans. XML and XRechnung come back as an XML file.',
			displayOptions: { show: { '/operation': ['template'] } },
		},
		{
			displayName: 'Factur-X (Older Option)',
			name: 'facturx',
			type: 'boolean',
			default: false,
			description:
				'Whether to make a Factur-X / ZUGFeRD e-invoice. The older name of E-Invoice: E-Invoice PDF; use E-Invoice instead. When both are set, E-Invoice counts.',
			displayOptions: { show: { '/operation': ['template'] } },
		},
		{
			displayName: 'File Name',
			name: 'filename',
			type: 'string',
			default: '',
			placeholder: 'invoice-2026-001.pdf',
			description: 'Name of the PDF file',
		},
		{
			displayName: 'Footer',
			name: 'footer',
			type: 'string',
			typeOptions: { rows: 3 },
			default: '',
			placeholder: '<div style="font-size:9px">Page {page} of {pages}</div>',
			description: 'HTML printed at the bottom of every page; {page} and {pages} are filled in',
			displayOptions: { show: { '/operation': ['html', 'url'] } },
		},
		{
			displayName: 'Format',
			name: 'format',
			type: 'options',
			options: [
				{ name: 'A4', value: 'A4' },
				{ name: 'Letter', value: 'Letter' },
			],
			default: 'A4',
		},
		{
			displayName: 'Header',
			name: 'header',
			type: 'string',
			typeOptions: { rows: 3 },
			default: '',
			description: 'HTML printed at the top of every page; {page} and {pages} are filled in',
			displayOptions: { show: { '/operation': ['html', 'url'] } },
		},
		{
			displayName: 'JavaScript',
			name: 'javascript',
			type: 'boolean',
			default: true,
			description:
				'Whether to run the page’s scripts. Off by default for HTML, on for a web address; set it to choose.',
			displayOptions: { show: { '/operation': ['html', 'url'] } },
		},
		{
			displayName: 'Landscape',
			name: 'landscape',
			type: 'boolean',
			default: false,
			description: 'Whether to print the page sideways',
		},
		{
			displayName: 'Margin',
			name: 'margin',
			type: 'fixedCollection',
			default: {},
			description: 'Page margins, for example 20mm, 2cm, 1in or 0',
			options: [
				{
					displayName: 'Sides',
					name: 'sides',
					values: [
						{ displayName: 'Top', name: 'top', type: 'string', default: '' },
						{ displayName: 'Right', name: 'right', type: 'string', default: '' },
						{ displayName: 'Bottom', name: 'bottom', type: 'string', default: '' },
						{ displayName: 'Left', name: 'left', type: 'string', default: '' },
					],
				},
			],
		},
		{
			displayName: 'Password',
			name: 'password',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description:
				'The PDF opens only with this password (6 to 128 characters). Not with an e-invoice.',
		},
		{
			displayName: 'Raw HTML Fields',
			name: 'rawHtml',
			type: 'string',
			default: '',
			placeholder: 'notes, items[].note',
			description:
				'Template fields (comma-separated) whose value is HTML to print as HTML. All other values are printed as text.',
			displayOptions: { show: { '/operation': ['template'] } },
		},
		{
			displayName: 'Wait For',
			name: 'waitFor',
			type: 'string',
			default: '',
			placeholder: '#chart.ready',
			description: 'CSS selector to wait for before the page is printed',
			displayOptions: { show: { '/operation': ['html', 'url'] } },
		},
	],
};

export class PdfGigi implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'PDFGigi',
		name: 'pdfGigi',
		icon: { light: 'file:pdfgigi.svg', dark: 'file:pdfgigi.svg' },
		group: ['output'],
		version: [1],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Create PDFs from a template and JSON, from HTML or from a web address; send PDFs by link or for approval; request documents',
		defaults: { name: 'PDFGigi' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'pdfGigiApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Approval', value: 'approval' },
					{ name: 'Document Request', value: 'documentRequest' },
					{ name: 'PDF', value: 'pdf' },
					{ name: 'PDF Link', value: 'pdfLink' },
					{ name: 'Template', value: 'template' },
				],
				default: 'pdf',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['pdf'] } },
				options: [
					{
						name: 'Create From Template',
						value: 'template',
						description: 'A ready-made or saved template and your JSON',
						action: 'Create PDF from a template',
					},
					{
						name: 'Create From HTML',
						value: 'html',
						description: 'Your own HTML and CSS',
						action: 'Create PDF from HTML',
					},
					{
						name: 'Create From Web Address',
						value: 'url',
						description: 'The address of a public web page',
						action: 'Create PDF from a web address',
					},
				],
				default: 'template',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['template'] } },
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Every ready-made and saved template your key can print',
						action: 'Get many templates',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Template',
				name: 'template',
				type: 'resourceLocator',
				default: { mode: 'list', value: '' },
				required: true,
				displayOptions: show(['template']),
				modes: [
					{
						displayName: 'From List',
						name: 'list',
						type: 'list',
						typeOptions: { searchListMethod: 'searchTemplates', searchable: true },
					},
					{
						displayName: 'ID',
						name: 'id',
						type: 'string',
						placeholder: 'invoice or tpl_…',
					},
				],
				description: 'A ready-made template or one saved in your account',
			},
			{
				displayName: 'Data (JSON)',
				name: 'data',
				type: 'json',
				default: '{}',
				required: true,
				displayOptions: show(['template']),
				description:
					'The template’s fields. Each template page on pdfgigi.com lists its fields and a sample.',
			},
			{
				displayName: 'HTML',
				name: 'html',
				type: 'string',
				typeOptions: { rows: 8 },
				default: '',
				required: true,
				displayOptions: show(['html']),
				description: 'A full HTML document or a fragment, with its CSS',
			},
			{
				displayName: 'URL',
				name: 'url',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'https://example.com/report',
				displayOptions: show(['url']),
				description: 'A public https web page',
			},
			{
				displayName: 'Download the PDF',
				name: 'download',
				type: 'boolean',
				default: false,
				displayOptions: show(PDF_OPERATIONS),
				description:
					'Whether to add the file (the PDF, or the XML of an e-invoice made as XML) to the output, to send by email or upload. The link is always in the output.',
			},
			{
				displayName: 'Put Output File in Field',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				required: true,
				displayOptions: {
					show: { resource: ['pdf'], operation: PDF_OPERATIONS, download: [true] },
				},
				hint: 'The name of the output binary field to put the file in',
			},
			renderOptions,
			...requestOperations,
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: true,
				displayOptions: { show: { resource: ['template'], operation: ['getAll'] } },
				description: 'Whether to return all results or only up to a given limit',
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 50,
				displayOptions: {
					show: { resource: ['template'], operation: ['getAll'], returnAll: [false] },
				},
				description: 'Max number of results to return',
			},
		],
	};

	methods = {
		listSearch: {
			async searchTemplates(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const { templates } = (await apiRequest.call(this, 'GET', '/v1/templates')) as {
					templates: Array<{ id: string; name: string; kind: string }>;
				};
				const q = (filter ?? '').toLowerCase();
				return {
					results: templates
						.filter((t) => !q || t.name.toLowerCase().includes(q) || t.id.toLowerCase().includes(q))
						.map((t) => ({
							name: t.kind === 'saved' ? `${t.name} (saved)` : t.name,
							value: t.id,
						})),
				};
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				if (resource in PATHS) {
					const result = await runRequestOperation.call(this, resource, operation, i);
					out.push({ json: result, pairedItem: { item: i } });
					continue;
				}
				if (resource === 'template') {
					const { templates } = (await apiRequest.call(
						this,
						'GET',
						'/v1/templates',
						undefined,
						undefined,
						i,
					)) as {
						templates: IDataObject[];
					};
					const returnAll = this.getNodeParameter('returnAll', i) as boolean;
					const list = returnAll
						? templates
						: templates.slice(0, this.getNodeParameter('limit', i) as number);
					for (const t of list) out.push({ json: t, pairedItem: { item: i } });
					continue;
				}
				const body = renderBody.call(this, operation, i);
				const result = await apiRequest.call(this, 'POST', '/v1/render', body, undefined, i);
				const item: INodeExecutionData = { json: result, pairedItem: { item: i } };
				if (this.getNodeParameter('download', i) as boolean) {
					// The signed link needs no key: it is fetched without the credential.
					const file = (await this.helpers.httpRequest({
						method: 'GET',
						url: result.url as string,
						encoding: 'arraybuffer',
					})) as ArrayBuffer;
					const field = this.getNodeParameter('binaryPropertyName', i) as string;
					// An e-invoice made as XML (einvoice xml or xrechnung) is an XML file, named as the API names it.
					const xml = result.type === 'xml';
					const ext = xml ? '.xml' : '.pdf';
					const given = String((body.options as IDataObject | undefined)?.filename ?? result.id);
					const stem = xml ? given.replace(/\.pdf$/i, '') : given;
					item.binary = {
						[field]: await this.helpers.prepareBinaryData(
							Buffer.from(file),
							stem.toLowerCase().endsWith(ext) ? stem : `${stem}${ext}`,
							xml ? 'application/xml' : 'application/pdf',
						),
					};
				}
				out.push(item);
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				// Keep the API's code, message and field path (set in transport.ts).
				if (error instanceof NodeApiError)
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, {
						itemIndex: i,
						message: error.message,
						description: error.description ?? undefined,
						httpCode: error.httpCode ?? undefined,
					});
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}
		return [out];
	}
}

/** The request body for one item: exactly one input, the options the user set, the link answer. */
function renderBody(this: IExecuteFunctions, operation: string, i: number): IDataObject {
	const body: IDataObject = {};
	if (operation === 'template') {
		body.template = this.getNodeParameter('template', i, '', { extractValue: true }) as string;
		const raw = this.getNodeParameter('data', i);
		let data: unknown = raw;
		if (typeof raw === 'string') {
			try {
				data = JSON.parse(raw);
			} catch {
				throw new NodeOperationError(this.getNode(), 'Data (JSON) is not valid JSON', {
					itemIndex: i,
				});
			}
		}
		if (!data || typeof data !== 'object' || Array.isArray(data))
			throw new NodeOperationError(this.getNode(), 'Data (JSON) must be a JSON object', {
				itemIndex: i,
			});
		body.data = data as IDataObject;
	} else if (operation === 'html') {
		body.html = this.getNodeParameter('html', i) as string;
	} else if (operation === 'url') {
		body.url = this.getNodeParameter('url', i) as string;
	} else {
		throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, {
			itemIndex: i,
		});
	}
	const set = this.getNodeParameter('options', i, {}) as IDataObject;
	const options: IDataObject = { response: 'url' };
	for (const [key, value] of Object.entries(set)) {
		if (value === '' || value === undefined) continue;
		if (key === 'margin') {
			const sides = ((value as IDataObject).sides ?? {}) as IDataObject;
			const margin = Object.fromEntries(Object.entries(sides).filter(([, v]) => v !== ''));
			if (Object.keys(margin).length) options.margin = margin;
		} else if (key === 'rawHtml') {
			const paths = String(value)
				.split(',')
				.map((p) => p.trim())
				.filter(Boolean);
			if (paths.length) options.rawHtml = paths;
		} else if (key === 'einvoice') {
			// "Off" is false: a plain PDF even when the saved invoice has an e-invoice chosen.
			options.einvoice = value === 'none' ? false : value;
		} else {
			options[key] = value;
		}
	}
	// The newer option counts: the API refuses the two when they disagree.
	if (options.einvoice !== undefined) delete options.facturx;
	body.options = options;
	return body;
}
