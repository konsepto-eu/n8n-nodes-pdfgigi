import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { apiRequest } from './transport';

/** The API's page size limit for `GET /v1/files`. */
const PAGE = 100;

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
		description: 'Starts the workflow for each new PDF on your PDFGigi account',
		subtitle: 'New PDF',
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
