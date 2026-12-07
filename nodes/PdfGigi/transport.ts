import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	ILoadOptionsFunctions,
	IN8nHttpFullResponse,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

/** The PDFGigi API. Every request is processed in the EU, under the GDPR. */
export const API_URL = 'https://api.pdfgigi.com';

export const CREDENTIAL = 'pdfGigiApi';

type Context = IExecuteFunctions | ILoadOptionsFunctions | IPollFunctions;

interface ApiErrorBody {
	error?: { code?: string; message?: string; path?: string | null; requestId?: string };
}

/**
 * One request to the API with the stored key. An answer outside 2xx becomes a NodeApiError that
 * shows the API's own error code and message (for example `invalid_data` and the field's path).
 */
export async function apiRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
	itemIndex?: number,
): Promise<IDataObject> {
	const response = (await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL, {
		method,
		url: `${API_URL}${path}`,
		body,
		qs,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	})) as IN8nHttpFullResponse;
	if (response.statusCode >= 200 && response.statusCode < 300) return response.body as IDataObject;
	const error = (response.body as ApiErrorBody | undefined)?.error ?? {};
	const details = [
		error.path ? `Field: ${error.path}` : '',
		error.requestId ? `Request ID: ${error.requestId}` : '',
		response.headers['retry-after'] ? `Retry after: ${response.headers['retry-after']} s` : '',
	].filter(Boolean);
	throw new NodeApiError(this.getNode(), (response.body ?? {}) as JsonObject, {
		httpCode: String(response.statusCode),
		message: error.code ? `${error.code}: ${error.message ?? ''}` : `HTTP ${response.statusCode}`,
		description: details.join(' · ') || undefined,
		itemIndex,
	});
}
