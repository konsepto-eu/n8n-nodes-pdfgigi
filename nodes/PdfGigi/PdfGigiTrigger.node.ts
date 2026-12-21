import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { apiRequest } from './transport';

/** The API's page size limit for its lists (`GET /v1/files`, `/v1/approvals`, `/v1/requests`, `/v1/shares`). */
const PAGE = 100;

/** A PDF link's access report; null on the free plan, which has none. */
const report = (o: IDataObject) => o.report as IDataObject | null;

/**
 * The approval, document request and PDF link events: one page of the list (newest created first),
 * the items the event keeps, each once, by the time it happened (decided, answered or first opened).
 * Without `at` (the API gives no time of the first download), by the IDs seen.
 */
const EVENTS: Record<
	string,
	{
		path: string;
		key: string;
		keep: (o: IDataObject) => boolean;
		at?: (o: IDataObject) => unknown;
	}
> = {
	approvalDecided: {
		path: '/v1/approvals',
		key: 'approvals',
		keep: (o) => o.state === 'approved' || o.state === 'declined',
		at: (o) => o.decidedAt,
	},
	documentArrived: {
		path: '/v1/requests',
		key: 'requests',
		keep: (o) => o.state === 'arrived' && o.pdf === 'ready',
		at: (o) => o.answeredAt,
	},
	documentUnable: {
		path: '/v1/requests',
		key: 'requests',
		keep: (o) => o.state === 'unable',
		at: (o) => o.answeredAt,
	},
	pdfDownloaded: {
		path: '/v1/shares',
		key: 'shares',
		keep: (o) => Number(report(o)?.downloads ?? 0) > 0,
	},
	pdfOpened: {
		path: '/v1/shares',
		key: 'shares',
		keep: (o) => Number(report(o)?.openings ?? 0) > 0,
		at: (o) => report(o)?.firstOpenedAt,
	},
};

/**
 * Where the last poll of an event stopped: the newest time seen and the IDs seen at that time, or,
 * for an event without a time, every ID on the page it has happened to.
 */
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
			'Starts the workflow for each new PDF, decided approval, answered document request, or opened or downloaded PDF link on your PDFGigi account',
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
					{
						name: 'PDF Downloaded',
						value: 'pdfDownloaded',
						description:
							'A PDF you sent by link was downloaded for the first time. Reads the access report, which is on paid plans.',
					},
					{
						name: 'PDF Opened',
						value: 'pdfOpened',
						description:
							'A PDF you sent by link was opened for the first time. Reads the access report, which is on paid plans.',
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

/** An approval, document request or PDF link event: the matching items not seen yet, oldest first. */
async function pollEvent(
	this: IPollFunctions,
	event: string,
): Promise<INodeExecutionData[][] | null> {
	const e = EVENTS[event];
	const body = await apiRequest.call(this, 'GET', e.path, undefined, { limit: PAGE });
	const page = (body[e.key] as IDataObject[] | undefined) ?? [];
	const items = page.filter(e.keep);
	const when = (o: IDataObject) => String(e.at?.(o) ?? '');

	// "Fetch Test Event": the newest matching item, so the next steps can be mapped.
	if (this.getMode() === 'manual') {
		const [newest] = [...items].sort((a, b) => when(b).localeCompare(when(a)));
		return newest ? [[{ json: newest }]] : null;
	}

	const cursor = this.getWorkflowStaticData('node') as EventCursor;
	// Without the access report nothing can be seen: the first poll that has it marks where to start,
	// so openings from before a plan change are not all sent at once.
	if (page.some((o) => o.report === null)) {
		delete cursor.event;
		return null;
	}
	// A cursor of another event (the event was changed) starts again.
	const started = cursor.event === event;
	if (!e.at) {
		const seen = started ? (cursor.ids ?? []) : [];
		const unseen = items.filter((o) => !seen.includes(String(o.id)));
		cursor.ids = items.map((o) => String(o.id));
		cursor.at = undefined;
		cursor.event = event;
		if (!started || !unseen.length) return null;
		// The list is newest first.
		return [unseen.reverse().map((json) => ({ json }))];
	}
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
