import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class PdfGigiApi implements ICredentialType {
	name = 'pdfGigiApi';

	displayName = 'PDFGigi API';

	icon: Icon = { light: 'file:pdfgigi.svg', dark: 'file:pdfgigi.svg' };

	documentationUrl =
		'https://github.com/konsepto-eu/n8n-nodes-pdfgigi?tab=readme-ov-file#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Your PDFGigi API key. It is shown once, when you create it.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.pdfgigi.com',
			url: '/v1/account',
			method: 'GET',
		},
	};
}
