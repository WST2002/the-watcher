export type Channel = 'email' | 'sms' | 'whatsapp' | 'instagram' | 'web' | 'document' | 'transcript';

export interface Party {
  name?: string;
  address?: string;
  domain?: string;
}

export interface Link {
  text?: string;
  href: string;
  host: string;
}

export interface Attachment {
  filename?: string;
  contentType: string;
  content: string;
}

export interface InboxMessage {
  id: string;
  source: string;
  channel: Channel;
  from?: Party;
  replyTo?: Party;
  subject?: string;
  date?: string;
  /** What a person reading the message would see. */
  text: string;
  /** Text a person would not see: html comments, display:none, invisible styling. */
  hiddenText: string;
  links: Link[];
  attachments: Attachment[];
}
