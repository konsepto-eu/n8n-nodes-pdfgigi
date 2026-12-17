import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { apiRequest } from './transport';

/*
 * Approval and document requests (https://pdfgigi.com/en/api#approvals, #requests): what the
 * dashboard does with "Send for approval" and "Request a PDF", with the API key. Every answer is the
 * API's approval or request object, with the API's field names.
 */

/** The languages of the page the other person sees, as the API takes them (the site's languages). */
export const LANGUAGES = [
	{ name: 'English', value: 'en' },
	{ name: 'Deutsch', value: 'de' },
	{ name: 'Slovenščina', value: 'sl' },
	{ name: 'Français', value: 'fr' },
	{ name: 'Türkçe', value: 'tr' },
	{ name: 'Italiano', value: 'it' },
	{ name: 'Hrvatski', value: 'hr' },
	{ name: 'Srpski (Latinica)', value: 'sr-latn' },
	{ name: 'Српски (ћирилица)', value: 'sr-cyrl' },
	{ name: 'Bosanski', value: 'bs' },
	{ name: 'Македонски', value: 'mk' },
	{ name: 'Shqip', value: 'sq' },
	{ name: 'Български', value: 'bg' },
];

const showFor = (resource: string, operation: string[]) => ({
	show: { resource: [resource], operation },
});

const language = (resource: string, who: string): INodeProperties => ({
	displayName: 'Language',
	name: 'language',
	type: 'options',
	options: LANGUAGES,
	default: 'en',
	required: true,
	displayOptions: showFor(resource, ['send', 'request']),
	description: `The language of the page ${who} sees. They can change it on the page.`,
});

const sendTo = (resource: string, who: string): INodeProperties => ({
	displayName: 'Email the Request To',
	name: 'sendTo',
	type: 'string',
	placeholder: 'name@email.com',
	default: '',
	displayOptions: showFor(resource, ['send', 'request']),
	description: `${who}’s email address. We email them the request, and the output has no link. Leave it empty to get the link and pass it on yourself.`,
});

export const requestOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['approval'] } },
		options: [
			{
				name: 'Send',
				value: 'send',
				description: 'Send a PDF made with PDFGigi to someone to approve or decline',
				action: 'Send a PDF for approval',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'The state of an approval request and, once decided, the decision',
				action: 'Get an approval request',
			},
		],
		default: 'send',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['documentRequest'] } },
		options: [
			{
				name: 'Request',
				value: 'request',
				description:
					'Ask someone for a document: they photograph it or pick a file, and you get one PDF',
				action: 'Request a document',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'The state of a document request and, once the document has arrived, its PDF',
				action: 'Get a document request',
			},
		],
		default: 'request',
	},
	{
		displayName: 'PDF ID',
		name: 'fileId',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'pdf_…',
		displayOptions: showFor('approval', ['send']),
		description: 'A PDF in your PDFGigi account: map the ID from a Create operation of this node',
	},
	language('approval', 'the recipient'),
	sendTo('approval', 'The recipient'),
	{
		displayName: 'Approval Request ID',
		name: 'id',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'apq_…',
		displayOptions: showFor('approval', ['get']),
	},
	{
		displayName: 'Document',
		name: 'title',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'ID card, both sides',
		displayOptions: showFor('documentRequest', ['request']),
		description: 'What you are asking for, as the other person reads it (up to 120 characters)',
	},
	language('documentRequest', 'the other person'),
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: showFor('documentRequest', ['request']),
		options: [
			{
				displayName: 'Last Day',
				name: 'dueDate',
				type: 'string',
				default: '',
				placeholder: '2026-12-31',
				description:
					'The last day to send the document, as YYYY-MM-DD (UTC): from today to 14 days later. Without it, the latest day.',
			},
			{
				displayName: 'Note',
				name: 'note',
				type: 'string',
				typeOptions: { rows: 3 },
				default: '',
				description: 'A note for the other person (up to 500 characters)',
			},
		],
	},
	sendTo('documentRequest', 'The other person'),
	{
		displayName: 'Document Request ID',
		name: 'id',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'drq_…',
		displayOptions: showFor('documentRequest', ['get']),
	},
];

/** One item of an Approval or Document Request operation: the API's object. */
export async function runRequestOperation(
	this: IExecuteFunctions,
	resource: string,
	operation: string,
	i: number,
): Promise<IDataObject> {
	const text = (name: string) => String(this.getNodeParameter(name, i, '') ?? '').trim();
	const path = resource === 'approval' ? '/v1/approvals' : '/v1/requests';
	if (operation === 'get')
		return apiRequest.call(
			this,
			'GET',
			`${path}/${encodeURIComponent(text('id'))}`,
			undefined,
			undefined,
			i,
		);
	const body: IDataObject = { language: text('language') };
	if (resource === 'approval') body.fileId = text('fileId');
	else {
		body.title = text('title');
		const more = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
		for (const key of ['note', 'dueDate'])
			if (typeof more[key] === 'string' && (more[key] as string).trim() !== '')
				body[key] = (more[key] as string).trim();
	}
	if (text('sendTo')) body.sendTo = text('sendTo');
	return apiRequest.call(this, 'POST', path, body, undefined, i);
}
