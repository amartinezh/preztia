// El módulo real abre una conexión a Postgres al cargarse: solo interesan las credenciales del canal.
jest.mock('../tenancy/unit-of-work', () => ({
  resolveWhatsappCredentialsByPhone: jest.fn(),
}));

import type { WhatsappTemplateMessage } from '@preztiaos/domain';
import { resolveWhatsappCredentialsByPhone } from '../tenancy/unit-of-work';
import {
  templatePayload,
  WhatsappTemplateSender,
} from './whatsapp-template-sender';

const resolveCreds = resolveWhatsappCredentialsByPhone as jest.MockedFunction<
  typeof resolveWhatsappCredentialsByPhone
>;

const CHANNEL = '1521221661076430';
const TEMPLATE: WhatsappTemplateMessage = {
  name: 'lembrete_parcela',
  languageCode: 'pt_BR',
  bodyParams: ['Amanda', 'R$ 40,00', 'pix@empresa.com.br'],
  text: 'Olá, Amanda! …',
};
const to = { channelId: CHANNEL, recipient: '5531999990000' };

function graphResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('WhatsappTemplateSender', () => {
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = fetchMock;
    resolveCreds.mockResolvedValue({
      accessToken: 'token',
      appSecret: 'secret',
      graphVersion: 'v24.0',
    });
  });

  it('arma el cuerpo de plantilla de la Graph API con los parámetros en orden', () => {
    expect(templatePayload('5531999990000', TEMPLATE)).toEqual({
      messaging_product: 'whatsapp',
      to: '5531999990000',
      type: 'template',
      template: {
        name: 'lembrete_parcela',
        language: { code: 'pt_BR' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'Amanda' },
              { type: 'text', text: 'R$ 40,00' },
              { type: 'text', text: 'pix@empresa.com.br' },
            ],
          },
        ],
      },
    });
  });

  it('envía al número del canal con su versión y devuelve el wamid', async () => {
    fetchMock.mockResolvedValue(
      graphResponse(200, { messages: [{ id: 'wamid.ABC' }] }),
    );

    await expect(
      new WhatsappTemplateSender().sendTemplate(to, TEMPLATE),
    ).resolves.toEqual({ messageId: 'wamid.ABC' });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `https://graph.facebook.com/v24.0/${CHANNEL}/messages`,
    );
  });

  it('falla cerrado sin token del canal (nunca finge el envío)', async () => {
    resolveCreds.mockResolvedValue({
      accessToken: null,
      appSecret: 'secret',
      graphVersion: null,
    });

    await expect(
      new WhatsappTemplateSender().sendTemplate(to, TEMPLATE),
    ).rejects.toThrow('sin access token');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lanza si Meta rechaza la plantilla', async () => {
    fetchMock.mockResolvedValue(
      graphResponse(400, {
        error: { message: 'Template name does not exist' },
      }),
    );

    await expect(
      new WhatsappTemplateSender().sendTemplate(to, TEMPLATE),
    ).rejects.toThrow('400');
  });

  it('las plantillas solo existen en WhatsApp: un canal de Telegram se rechaza', async () => {
    await expect(
      new WhatsappTemplateSender().sendTemplate(
        { channelId: 'tg:7012345678', recipient: '5531999990000' },
        TEMPLATE,
      ),
    ).rejects.toThrow('solo existen en WhatsApp');
  });
});
