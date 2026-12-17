import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { apiRequest } from './transport';

/** The API's page size limit for its lists (`GET /v1/files`, `/v1/approvals`, `/v1/requests`). */
const PAGE = 100;

/**
 * The approval and document request events: one page of the list (newest created first), the items
 * the event keeps, each once, by the time it happened (decided or answered).
 */
const EVENTS: Record<
	string,
	{ path: string; key: string; keep: (o: IDataObject) => boolean; at: string }
> = {
	approvalDecided: {
		path: '/v1/approvals',
		key: 'approvals',
		keep: (o) => o.state === 'approved' || o.state === 'declined',
		at: 'decidedAt',
	},
	documentArrived: {
		path: '/v1/requests',
		key: 'requests',
		keep: (o) => o.state === 'arrived' && o.pdf === 'ready',
		at: 'answeredAt',
	},
	documentUnable: {
		path: '/v1/requests',
		key: 'requests',
		keep: (o) => o.state === 'unable',
		at: 'answeredAt',
	},
};

/** Where the last poll of an event stopped: the newest time seen and the IDs seen at that time. */
interface EventCursor extends IDataObject {
	event?: string;
	at?: string;
	ids?: string[];
}

interface StoredPdf extends IDataObject {
	id: string;
	createdAt: string;
}

/**
 * Where the last poll stopped: the newest creation time seen and the IDs seen at that time
 * (two PDFs can share a millisecond, so the time alone is not enough).
 */
interface Cursor extends IDataObject {
	createdAt?: string;
	ids?: string[];
	started?: boolean;
}

export class PdfGigiTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'PDFGigi Trigger',
		name: 'pdfGigiTrigger',
		icon: { light: 'file:pdfgigi.svg', dark: 'file:pdfgigi.svg' },
		group: ['trigger'],
		version: [1],
		description:
			'Starts the workflow for each new PDF, decided approval or answered document request on your PDFGigi account',
		subtitle: '={{$parameter["event"]}}',
		defaults: { name: 'PDFGigi Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'pdfGigiApi', required: true }],
		polling: true,
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Approval Decided',
						value: 'approvalDecided',
						description: 'A recipient approved or declined a PDF you sent for approval',
					},
					{
						name: 'Document Arrived',
						value: 'documentArrived',
						description: 'A document you asked for has arrived and its PDF is ready',
					},
					{
						name: 'Document Cannot Be Sent',
						value: 'documentUnable',
						description: 'The person you asked for a document says they cannot send it',
					},
					{
						name: 'New PDF',
						value: 'newPdf',
						description: 'Each new PDF on your account, with its link',
					},
				],
				default: 'newPdf',
			},
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const event = this.getNodeParameter('event', 'newPdf') as string;
		if (event in EVENTS) return pollEvent.call(this, event);
		const list = async (before?: string) =>
			(
				(await apiRequest.call(this, 'GET', '/v1/files', undefined, {
					limit: PAGE,
					...(before ? { before } : {}),
				})) as { files: StoredPdf[] }
			).files;

		// "Fetch Test Event": the newest PDF, so the next steps can be mapped.
		if (this.getMode() === 'manual') {
			const [newest] = await list();
			return newest ? [[{ json: newest }]] : null;
		}

		const cursor = this.getWorkflowStaticData('node') as Cursor;
		const fresh: StoredPdf[] = [];
		let before: string | undefined;
		for (;;) {
			const page = await list(before);
			let reached = false;
			for (const pdf of page) {
				if (cursor.createdAt !== undefined && pdf.createdAt < cursor.createdAt) {
					reached = true;
					break;
				}
				const seen =
					cursor.createdAt !== undefined &&
					pdf.createdAt === cursor.createdAt &&
					(cursor.ids ?? []).includes(pdf.id);
				if (!seen) fresh.push(pdf);
			}
			// The first poll after activation only marks where to start: older PDFs are not sent.
			if (!cursor.started || reached || page.length < PAGE) break;
			before = page[page.length - 1].id;
		}

		const newest = fresh.length ? fresh[0].createdAt : undefined;
		if (newest !== undefined && (cursor.createdAt === undefined || newest > cursor.createdAt)) {
			cursor.ids = fresh.filter((p) => p.createdAt === newest).map((p) => p.id);
			cursor.createdAt = newest;
		} else if (newest !== undefined) {
			cursor.ids = [
				...(cursor.ids ?? []),
				...fresh.filter((p) => p.createdAt === newest).map((p) => p.id),
			];
		}
		if (!cursor.started) {
			cursor.started = true;
			return null;
		}
		if (!fresh.length) return null;
		// Oldest first, so the workflow runs in the order the PDFs were made.
		return [fresh.reverse().map((pdf) => ({ json: pdf }))];
	}
}

/** An approval or document request event: the matching items not seen yet, oldest first. */
async function pollEvent(
	this: IPollFunctions,
	event: string,
): Promise<INodeExecutionData[][] | null> {
	const e = EVENTS[event];
	const body = await apiRequest.call(this, 'GET', e.path, undefined, { limit: PAGE });
	const items = ((body[e.key] as IDataObject[] | undefined) ?? []).filter(e.keep);
	const when = (o: IDataObject) => String(o[e.at] ?? '');

	// "Fetch Test Event": the newest matching item, so the next steps can be mapped.
	if (this.getMode() === 'manual') {
		const [newest] = [...items].sort((a, b) => when(b).localeCompare(when(a)));
		return newest ? [[{ json: newest }]] : null;
	}

	const cursor = this.getWorkflowStaticData('node') as EventCursor;
	// A cursor of another event (the event was changed) starts again.
	const started = cursor.event === event;
	const fresh = started
		? items.filter(
				(o) =>
					cursor.at === undefined ||
					when(o) > cursor.at ||
					(when(o) === cursor.at && !(cursor.ids ?? []).includes(String(o.id))),
			)
		: [];
	const all = started ? fresh : items;
	const newest = all.reduce(
		(m, o) => (when(o) > m ? when(o) : m),
		cursor.event === event ? (cursor.at ?? '') : '',
	);
	const atNewest = all.filter((o) => when(o) === newest).map((o) => String(o.id));
	cursor.ids = started && newest === cursor.at ? [...(cursor.ids ?? []), ...atNewest] : atNewest;
	cursor.at = newest || undefined;
	cursor.event = event;
	// The first poll after activation only marks where to start: earlier answers are not sent.
	if (!started || !fresh.length) return null;
	return [fresh.sort((a, b) => when(a).localeCompare(when(b))).map((json) => ({ json }))];
}
