import type {
  DigestMode,
  IEventChannelPrefs,
  INotificationPreferences,
  IPushSubscription,
  NotificationEventType,
  NotificationLocale,
} from "../../models";

export type OutboundChannel = "In-App" | "Email" | "SMS" | "WhatsApp" | "WebPush";
export type ChannelPrefKey = keyof IEventChannelPrefs;

export const NOTIFICATION_EVENT_TYPES: NotificationEventType[] = [
  "complaint_created",
  "status_updated",
  "assigned",
  "comment_added",
  "sla_warning",
  "sla_escalated",
  "sos_alert",
  "digest",
];

export const NOTIFICATION_LOCALES: NotificationLocale[] = ["en", "kn", "hi", "ta"];

export const CHANNEL_TO_PREF_KEY: Record<OutboundChannel, ChannelPrefKey> = {
  "In-App": "inApp",
  Email: "email",
  SMS: "sms",
  WhatsApp: "whatsapp",
  WebPush: "webPush",
};

export interface NotificationJobPayload {
  deliveryId: string;
  channel: OutboundChannel;
  eventType: NotificationEventType | string;
  templateKey: string;
  language: NotificationLocale;
  ticketId: string;
  recipientId?: string;
  recipientName?: string;
  recipientEmail: string;
  recipientPhone: string;
  recipientRole: string;
  subject: string;
  htmlBody: string;
  textBody: string;
  smsBody: string;
  pushTitle: string;
  pushBody: string;
  pushSubscriptions?: IPushSubscription[];
  trackingPixelUrl?: string;
  metadata?: Record<string, unknown>;
}

export interface ProviderDeliveryResult {
  provider: string;
  providerMessageId: string;
  status: "sent" | "delivered";
  sandbox?: boolean;
  raw?: Record<string, unknown>;
}

export interface RenderedTemplateResult {
  templateKey: string;
  locale: NotificationLocale;
  subject: string;
  htmlBody: string;
  textBody: string;
  smsBody: string;
  pushTitle: string;
  pushBody: string;
  missingVariables: string[];
}

export interface DigestPreviewItem {
  complaint_id: string;
  category: string;
  location: string;
  priority: string;
  status: string;
  sla_due_at?: string;
  breachProbability?: number;
  updatedAt?: string;
}

export interface DigestSummary {
  audience: "officer" | "student";
  frequency: Exclude<DigestMode, "instant">;
  recipientName: string;
  recipientEmail: string;
  recipientRole: string;
  language: NotificationLocale;
  generatedAt: string;
  counts: {
    pending: number;
    atRisk: number;
    overdue: number;
    updated: number;
  };
  pendingItems: DigestPreviewItem[];
  atRiskItems: DigestPreviewItem[];
  overdueItems: DigestPreviewItem[];
  recentUpdates: DigestPreviewItem[];
  rendered: RenderedTemplateResult;
}

export type PartialNotificationPreferences = {
  language?: NotificationLocale;
  digestMode?: DigestMode;
  quietHours?: Partial<INotificationPreferences["quietHours"]>;
  channels?: Partial<Record<NotificationEventType, Partial<IEventChannelPrefs>>>;
};
