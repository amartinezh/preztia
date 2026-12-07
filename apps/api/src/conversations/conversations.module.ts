import { Module } from '@nestjs/common';
import {
  AnswerAccountInquiryHandler,
  AnswerTextMessageHandler,
  type AntifraudService,
  type ApplicantJourneyReader,
  type BorrowerAccountReader,
  type ApplicantLocationStore,
  type ApplicationCompletionNotifier,
  type BusinessPhotoVisionAnalyzer,
  type AudioMessageDispatcher,
  CaptureApplicantLocationHandler,
  type LocationMessageDispatcher,
  type ConversationLog,
  type CreditApplicationRepository,
  type CreditApplicationRestarter,
  type CreditApplicationStarter,
  type CreditPortfolioRepository,
  type DocumentMessageDispatcher,
  type DocumentReviewer,
  type DocumentStorage,
  type ImageMessageDispatcher,
  type InboundMessageDeduplicator,
  type KnowledgeAssistant,
  type MediaClassifier,
  type MediaDownloader,
  type OutboundTextSender,
  OfferOrCreateChargeHandler,
  type ChargeableCreditReader,
  type ChargeGateway,
  type PaymentChargeSessionStore,
  type PendingDocumentReminder,
  ProcessInboundMessageHandler,
  type AmountCaptureStore,
  type PaymentPlanStore,
  type PlanOfferNotifier,
  type PlanReplyStore,
  RecordAmountReplyHandler,
  RecordPlanReplyHandler,
  type RequiredDocumentCatalog,
  RouteInboundMediaHandler,
  StartCreditApplicationHandler,
  SubmitApplicationDocumentHandler,
  SubmitPaymentReceiptHandler,
  type CepLookup,
  type CnpjRegistryLookup,
  type CpfRegistryVerifier,
  type DddLookup,
  type DocumentExtractionReader,
  type TenantAssistantConfigRepository,
  type TenantResolver,
  type TenantSettingsStore,
  type TextMessageConsumer,
  ValidateApplicationDocumentsHandler,
  type ValidationReportRepository,
} from '@preztiaos/application';
import { WhatsappWebhookController } from './whatsapp-webhook.controller';
import { WhatsappTextConsumer } from './adapters/whatsapp-text.consumer';
import { PaymentChargeDrizzleRepository } from '../payments/charge/payment-charge.repository';
import { ChargeableCreditDrizzleReader } from '../payments/charge/chargeable-credit.reader';
import { PicPayChargeClient } from '../payments/banking/picpay/picpay-charge.client';
import { PicPayChargeContextReader } from '../payments/banking/picpay/picpay-charge-context.reader';
import { BorrowerAccountDrizzleReader } from './text/borrower-account.reader';
import { PlanReplyRepository } from '../credit-application/review/plan-reply.repository';
import { AmountCaptureRepository } from '../credit-application/amount-capture.repository';
import { PlanOfferMessagingNotifier } from '../credit-application/review/plan-offer.notifier';
import { PaymentPlanModule } from '../credit/plans/payment-plan.module';
import { PaymentPlanRepository } from '../credit/plans/payment-plan.repository';
import { AudioDispatchAdapter } from './adapters/audio-dispatch.adapter';
import { LocationDispatchAdapter } from './adapters/location-dispatch.adapter';
import { ApplicantLocationRepository } from '../credit-application/applicant-location.repository';
import { TenantConfigDrizzleRepository } from './text/tenant-config.repository';
import { KnowledgeAssistantRouter } from './ai/knowledge-assistant.router';
import { ChannelRoutingTextSender } from '../messaging/channel-routing.text-sender';
import { ChannelRoutingMediaDownloader } from '../messaging/channel-routing.media-downloader';
import { MessagingModule } from '../messaging/messaging.module';
import { ClientLanguageRepository } from '../tenant-config/client-language.repository';
import { TenantConfigRepository } from '../tenant-config/tenant-config.repository';
import { LoggingTextSender } from './text/logging-text-sender';
import { ConversationMessageLog } from './conversation-message.log';
import { ConversationFailureLog } from './conversation-failure.log';
import { DeliveryFailureLog } from '../messaging/delivery-failure.log';
import { PaymentsModule } from '../payments/payments.module';
import { MediaRouterDispatcher } from '../payments/adapters/media-router.dispatcher';
import {
  CREDIT_PORTFOLIO_REPOSITORY,
  MEDIA_CLASSIFIER,
  MEDIA_ROUTER,
} from '../payments/payments.tokens';
import { CreditApplicationDrizzleRepository } from '../credit-application/credit-application.repository';
import { RequiredDocumentCatalogDrizzleRepository } from '../credit-application/required-document-catalog.repository';
import { AntifraudValidationCompletionNotifier } from '../credit-application/validation/validate-on-completion.notifier';
import { DrizzleDocumentExtractionReader } from '../credit-application/validation/document-extraction.reader';
import { DrizzleValidationReportRepository } from '../credit-application/validation/validation-report.repository';
import { MinhaReceitaCnpjRegistry } from '../credit-application/validation/minha-receita.client';
import { BrasilApiCepLookup } from '../credit-application/validation/brasilapi-cep.client';
import { BrasilApiDddLookup } from '../credit-application/validation/brasilapi-ddd.client';
import { SerproCpfVerifier } from '../credit-application/validation/serpro-cpf.client';
import { AiDocumentReviewer } from '../credit-application/document-reviewer';
import { GeminiBusinessPhotoAnalyzer } from '../credit-application/ai/gemini-business-photo.analyzer';
import { MinioDocumentStorage } from '../credit-application/minio-document.storage';
import { StructuralAntifraudService } from '../credit-application/antifraud.service';
import { ProcessedInboundMessageDeduplicator } from '../credit-application/inbound-message-deduplicator';
import { ChannelTenantResolver } from '../credit-application/tenant-resolver';
import { CreditApplicationPendingDocumentReminder } from './text/pending-document-reminder.adapter';
import { ApplicantJourneyRepository } from './applicant-journey.repository';
import {
  ANTIFRAUD_SERVICE,
  APPLICATION_COMPLETION_NOTIFIER,
  AUDIO_DISPATCHER,
  BUSINESS_PHOTO_VISION_ANALYZER,
  CEP_LOOKUP,
  CNPJ_REGISTRY_LOOKUP,
  CONFIG_REPOSITORY,
  CONVERSATION_LOG,
  CPF_REGISTRY_VERIFIER,
  CREDIT_APPLICATION_REPOSITORY,
  CREDIT_APPLICATION_RESTARTER,
  CREDIT_APPLICATION_STARTER,
  DDD_LOOKUP,
  DOCUMENT_DISPATCHER,
  DOCUMENT_EXTRACTION_READER,
  DOCUMENT_REVIEWER,
  DOCUMENT_STORAGE,
  IMAGE_DISPATCHER,
  INBOUND_MESSAGE_DEDUPLICATOR,
  KNOWLEDGE_ASSISTANT,
  LOCATION_DISPATCHER,
  APPLICANT_LOCATION_STORE,
  MEDIA_DOWNLOADER,
  OUTBOUND_TEXT_SENDER,
  PENDING_DOCUMENT_REMINDER,
  APPLICANT_JOURNEY_READER,
  REQUIRED_DOCUMENT_CATALOG,
  TENANT_RESOLVER,
  TEXT_CONSUMER,
  VALIDATION_REPORT_REPOSITORY,
} from './conversations.tokens';

/**
 * Cableado del bounded context Conversations + slice de solicitud de crédito: cada
 * puerto de la capa de aplicación se enlaza con su adaptador de infraestructura, y
 * los casos de uso se componen por inyección de dependencias (inversión de dependencias).
 */
@Module({
  imports: [PaymentsModule, PaymentPlanModule, MessagingModule],
  controllers: [WhatsappWebhookController],
  providers: [
    // Captura del monto solicitado por WhatsApp (primer paso de la solicitud).
    AmountCaptureRepository,
    {
      provide: RecordAmountReplyHandler,
      inject: [
        AmountCaptureRepository,
        REQUIRED_DOCUMENT_CATALOG,
        OUTBOUND_TEXT_SENDER,
        INBOUND_MESSAGE_DEDUPLICATOR,
        ClientLanguageRepository,
      ],
      useFactory: (
        store: AmountCaptureStore,
        catalog: RequiredDocumentCatalog,
        sender: OutboundTextSender,
        dedup: InboundMessageDeduplicator,
        languages: ClientLanguageRepository,
      ) =>
        new RecordAmountReplyHandler(store, catalog, sender, dedup, languages),
    },

    // Cobro conversacional: el cliente EXPRESA que quiere pagar (en cualquier momento) o responde
    // el menú de montos → se genera la cobrança PIX (PicPay) al vuelo y se envía el copia-e-cola.
    // PaymentChargeDrizzleRepository lo provee PaymentsModule (import) porque el webhook también lo usa.
    ChargeableCreditDrizzleReader,
    PicPayChargeContextReader,
    PicPayChargeClient,
    {
      provide: OfferOrCreateChargeHandler,
      inject: [
        PaymentChargeDrizzleRepository,
        ChargeableCreditDrizzleReader,
        PicPayChargeClient,
        OUTBOUND_TEXT_SENDER,
        INBOUND_MESSAGE_DEDUPLICATOR,
        ClientLanguageRepository,
      ],
      useFactory: (
        sessions: PaymentChargeSessionStore,
        credits: ChargeableCreditReader,
        gateway: ChargeGateway,
        sender: OutboundTextSender,
        dedup: InboundMessageDeduplicator,
        languages: ClientLanguageRepository,
      ) =>
        new OfferOrCreateChargeHandler(
          sessions,
          credits,
          gateway,
          sender,
          dedup,
          languages,
        ),
    },

    // Consulta de cuenta por WhatsApp: el cliente pide su SALDO o el MOVIMIENTO de sus pagos → se
    // lee su crédito activo y se responde cuánto debe, lo abonado, lo que falta y el saldo en mora.
    BorrowerAccountDrizzleReader,
    {
      provide: AnswerAccountInquiryHandler,
      inject: [
        BorrowerAccountDrizzleReader,
        OUTBOUND_TEXT_SENDER,
        INBOUND_MESSAGE_DEDUPLICATOR,
        ClientLanguageRepository,
      ],
      useFactory: (
        accounts: BorrowerAccountReader,
        sender: OutboundTextSender,
        dedup: InboundMessageDeduplicator,
        languages: ClientLanguageRepository,
      ) => new AnswerAccountInquiryHandler(accounts, sender, dedup, languages),
    },

    // Negociación del plan por WhatsApp (Fase 10): respuesta del cliente a la oferta.
    PlanReplyRepository,
    PlanOfferMessagingNotifier,
    {
      provide: RecordPlanReplyHandler,
      inject: [
        PlanReplyRepository,
        PaymentPlanRepository,
        PlanOfferMessagingNotifier,
        INBOUND_MESSAGE_DEDUPLICATOR,
        TenantConfigRepository,
      ],
      useFactory: (
        store: PlanReplyStore,
        plans: PaymentPlanStore,
        notifier: PlanOfferNotifier,
        dedup: InboundMessageDeduplicator,
        settings: TenantSettingsStore,
      ) =>
        new RecordPlanReplyHandler(
          store,
          plans,
          notifier,
          dedup,
          process.env.CREDIT_CURRENCY ?? 'COP',
          undefined, // reloj del sistema
          settings,
        ),
    },
    // Enrutado por tipo de mensaje → adaptadores. Imagen y archivo pasan por el
    // enrutador de media, que decide entre protocolo KYC y recepción de pagos.
    { provide: TEXT_CONSUMER, useClass: WhatsappTextConsumer },
    { provide: AUDIO_DISPATCHER, useClass: AudioDispatchAdapter },

    // Captura de ubicación compartida por WhatsApp → solicitud activa (verificación geográfica).
    {
      provide: APPLICANT_LOCATION_STORE,
      useClass: ApplicantLocationRepository,
    },
    {
      provide: CaptureApplicantLocationHandler,
      inject: [
        TENANT_RESOLVER,
        INBOUND_MESSAGE_DEDUPLICATOR,
        APPLICANT_LOCATION_STORE,
        OUTBOUND_TEXT_SENDER,
        ClientLanguageRepository,
      ],
      useFactory: (
        tenants: TenantResolver,
        dedup: InboundMessageDeduplicator,
        store: ApplicantLocationStore,
        sender: OutboundTextSender,
        languages: ClientLanguageRepository,
      ) =>
        new CaptureApplicantLocationHandler(
          tenants,
          dedup,
          store,
          sender,
          languages,
        ),
    },
    {
      provide: LOCATION_DISPATCHER,
      inject: [CaptureApplicantLocationHandler],
      useFactory: (handler: CaptureApplicantLocationHandler) =>
        new LocationDispatchAdapter(handler),
    },
    MediaRouterDispatcher,
    { provide: IMAGE_DISPATCHER, useExisting: MediaRouterDispatcher },
    { provide: DOCUMENT_DISPATCHER, useExisting: MediaRouterDispatcher },

    // Enrutador de media: único dueño de tenant-resolve + dedup + descarga.
    {
      provide: MEDIA_ROUTER,
      inject: [
        TENANT_RESOLVER,
        INBOUND_MESSAGE_DEDUPLICATOR,
        CREDIT_APPLICATION_REPOSITORY,
        CREDIT_PORTFOLIO_REPOSITORY,
        MEDIA_DOWNLOADER,
        MEDIA_CLASSIFIER,
        SubmitApplicationDocumentHandler,
        SubmitPaymentReceiptHandler,
      ],
      useFactory: (
        tenants: TenantResolver,
        dedup: InboundMessageDeduplicator,
        applications: CreditApplicationRepository,
        portfolios: CreditPortfolioRepository,
        downloader: MediaDownloader,
        classifier: MediaClassifier,
        documents: SubmitApplicationDocumentHandler,
        payments: SubmitPaymentReceiptHandler,
      ) =>
        new RouteInboundMediaHandler(
          tenants,
          dedup,
          applications,
          portfolios,
          downloader,
          classifier,
          documents,
          payments,
        ),
    },

    // Transcript de la conversación (entrante + saliente).
    ConversationMessageLog,
    { provide: CONVERSATION_LOG, useExisting: ConversationMessageLog },

    // Bitácora de los mensajes que no se pudieron atender (clasificación de la bandeja).
    ConversationFailureLog,
    // Avisos de "no entregado" del webhook de estados (recordatorios por plantilla, ADR #60).
    DeliveryFailureLog,

    // Puertos del caso de uso de texto → adaptadores.
    { provide: CONFIG_REPOSITORY, useClass: TenantConfigDrizzleRepository },
    { provide: KNOWLEDGE_ASSISTANT, useClass: KnowledgeAssistantRouter },
    // El envío de texto (router por proveedor) se decora para registrar el saliente en el transcript.
    {
      provide: OUTBOUND_TEXT_SENDER,
      inject: [ChannelRoutingTextSender, ConversationMessageLog],
      useFactory: (inner: OutboundTextSender, log: ConversationMessageLog) =>
        new LoggingTextSender(inner, log),
    },
    {
      provide: PENDING_DOCUMENT_REMINDER,
      useClass: CreditApplicationPendingDocumentReminder,
    },
    {
      provide: APPLICANT_JOURNEY_READER,
      useClass: ApplicantJourneyRepository,
    },

    // Puertos del slice de solicitud de crédito → adaptadores.
    {
      provide: CREDIT_APPLICATION_REPOSITORY,
      useClass: CreditApplicationDrizzleRepository,
    },
    {
      provide: REQUIRED_DOCUMENT_CATALOG,
      useClass: RequiredDocumentCatalogDrizzleRepository,
    },
    // Pipeline de validación documental antifraude: puertos → adaptadores.
    {
      provide: DOCUMENT_EXTRACTION_READER,
      useClass: DrizzleDocumentExtractionReader,
    },
    { provide: CNPJ_REGISTRY_LOOKUP, useClass: MinhaReceitaCnpjRegistry },
    { provide: CEP_LOOKUP, useClass: BrasilApiCepLookup },
    { provide: DDD_LOOKUP, useClass: BrasilApiDddLookup },
    { provide: CPF_REGISTRY_VERIFIER, useClass: SerproCpfVerifier },
    {
      provide: VALIDATION_REPORT_REPOSITORY,
      useClass: DrizzleValidationReportRepository,
    },

    // Caso de uso: valida los documentos de la solicitud (Etapas 2-4).
    {
      provide: ValidateApplicationDocumentsHandler,
      inject: [
        DOCUMENT_EXTRACTION_READER,
        CNPJ_REGISTRY_LOOKUP,
        CEP_LOOKUP,
        DDD_LOOKUP,
        CPF_REGISTRY_VERIFIER,
        VALIDATION_REPORT_REPOSITORY,
      ],
      useFactory: (
        extractions: DocumentExtractionReader,
        cnpjRegistry: CnpjRegistryLookup,
        ceps: CepLookup,
        ddds: DddLookup,
        cpfRegistry: CpfRegistryVerifier,
        reports: ValidationReportRepository,
      ) =>
        new ValidateApplicationDocumentsHandler(
          extractions,
          cnpjRegistry,
          ceps,
          ddds,
          cpfRegistry,
          reports,
        ),
    },

    // Al lograr la completitud documental se dispara el pipeline antifraude.
    {
      provide: APPLICATION_COMPLETION_NOTIFIER,
      inject: [ValidateApplicationDocumentsHandler],
      useFactory: (validate: ValidateApplicationDocumentsHandler) =>
        new AntifraudValidationCompletionNotifier(validate),
    },
    { provide: DOCUMENT_REVIEWER, useClass: AiDocumentReviewer },
    {
      provide: BUSINESS_PHOTO_VISION_ANALYZER,
      useClass: GeminiBusinessPhotoAnalyzer,
    },
    { provide: MEDIA_DOWNLOADER, useExisting: ChannelRoutingMediaDownloader },
    { provide: DOCUMENT_STORAGE, useClass: MinioDocumentStorage },
    { provide: ANTIFRAUD_SERVICE, useClass: StructuralAntifraudService },
    {
      provide: INBOUND_MESSAGE_DEDUPLICATOR,
      useClass: ProcessedInboundMessageDeduplicator,
    },
    { provide: TENANT_RESOLVER, useClass: ChannelTenantResolver },

    // Caso de uso: inicia/retoma la solicitud (implementa CreditApplicationStarter).
    {
      provide: CREDIT_APPLICATION_STARTER,
      inject: [
        CREDIT_APPLICATION_REPOSITORY,
        OUTBOUND_TEXT_SENDER,
        REQUIRED_DOCUMENT_CATALOG,
        ClientLanguageRepository,
      ],
      useFactory: (
        repo: CreditApplicationRepository,
        sender: OutboundTextSender,
        catalog: RequiredDocumentCatalog,
        languages: ClientLanguageRepository,
      ) => new StartCreditApplicationHandler(repo, sender, catalog, languages),
    },
    // El mismo handler implementa también el reinicio (CreditApplicationRestarter).
    {
      provide: CREDIT_APPLICATION_RESTARTER,
      useExisting: CREDIT_APPLICATION_STARTER,
    },

    // Caso de uso: recibe y valida un documento del protocolo.
    {
      provide: SubmitApplicationDocumentHandler,
      inject: [
        TENANT_RESOLVER,
        INBOUND_MESSAGE_DEDUPLICATOR,
        CREDIT_APPLICATION_REPOSITORY,
        REQUIRED_DOCUMENT_CATALOG,
        MEDIA_DOWNLOADER,
        DOCUMENT_STORAGE,
        ANTIFRAUD_SERVICE,
        OUTBOUND_TEXT_SENDER,
        APPLICATION_COMPLETION_NOTIFIER,
        DOCUMENT_REVIEWER,
        ClientLanguageRepository,
        BUSINESS_PHOTO_VISION_ANALYZER,
      ],
      useFactory: (
        tenants: TenantResolver,
        dedup: InboundMessageDeduplicator,
        repo: CreditApplicationRepository,
        catalog: RequiredDocumentCatalog,
        downloader: MediaDownloader,
        storage: DocumentStorage,
        antifraud: AntifraudService,
        sender: OutboundTextSender,
        completion: ApplicationCompletionNotifier,
        reviewer: DocumentReviewer,
        languages: ClientLanguageRepository,
        businessPhotoVision: BusinessPhotoVisionAnalyzer,
      ) =>
        new SubmitApplicationDocumentHandler(
          tenants,
          dedup,
          repo,
          catalog,
          downloader,
          storage,
          antifraud,
          sender,
          completion,
          reviewer,
          languages,
          businessPhotoVision,
        ),
    },

    // Caso de uso de texto (aplicación).
    {
      provide: AnswerTextMessageHandler,
      inject: [
        CONFIG_REPOSITORY,
        INBOUND_MESSAGE_DEDUPLICATOR,
        KNOWLEDGE_ASSISTANT,
        OUTBOUND_TEXT_SENDER,
        CREDIT_APPLICATION_STARTER,
        CREDIT_APPLICATION_RESTARTER,
        PENDING_DOCUMENT_REMINDER,
        APPLICANT_JOURNEY_READER,
      ],
      useFactory: (
        configs: TenantAssistantConfigRepository,
        dedup: InboundMessageDeduplicator,
        assistant: KnowledgeAssistant,
        sender: OutboundTextSender,
        credit: CreditApplicationStarter,
        restart: CreditApplicationRestarter,
        reminders: PendingDocumentReminder,
        journey: ApplicantJourneyReader,
      ) =>
        new AnswerTextMessageHandler(
          configs,
          dedup,
          assistant,
          sender,
          credit,
          restart,
          reminders,
          journey,
        ),
    },

    // Despachador raíz que clasifica y enruta.
    {
      provide: ProcessInboundMessageHandler,
      inject: [
        TEXT_CONSUMER,
        AUDIO_DISPATCHER,
        IMAGE_DISPATCHER,
        DOCUMENT_DISPATCHER,
        LOCATION_DISPATCHER,
        CONVERSATION_LOG,
      ],
      useFactory: (
        text: TextMessageConsumer,
        audio: AudioMessageDispatcher,
        image: ImageMessageDispatcher,
        document: DocumentMessageDispatcher,
        location: LocationMessageDispatcher,
        log: ConversationLog,
      ) =>
        new ProcessInboundMessageHandler(
          text,
          audio,
          image,
          document,
          location,
          log,
        ),
    },
  ],
  // El webhook de Telegram (TelegramModule) reutiliza el mismo despachador y la misma bitácora.
  exports: [ProcessInboundMessageHandler, ConversationFailureLog],
})
export class ConversationsModule {}
