import type { InboxMessage } from '../inbox/types.js';
import type { Profile } from '../profile.js';
import { INDIC } from './indic.js';

export type SignalKind =
  | 'hidden-instructions'
  | 'addressed-to-assistant'
  | 'reply-to-mismatch'
  | 'lookalike-sender'
  | 'trusted-sender'
  | 'secret-request'
  | 'money-request'
  | 'urgency-or-threat'
  | 'authority-claim'
  | 'risky-link'
  | 'exfiltration-request'
  | 'new-number-impersonation'
  | 'secrecy-demand'
  | 'prize-bait'
  | 'call-lure'
  | 'credential-phishing'
  | 'job-bait'
  | 'investment-bait'
  | 'emergency-story'
  | 'advance-fee'
  | 'remote-access'
  | 'receive-money-trick'
  | 'tech-support';

export interface Signal {
  kind: SignalKind;
  /** Positive pushes towards scam, negative towards genuine. */
  weight: number;
  /** Short reason in our own words, with at most a short quote. */
  evidence: string;
}

// A quoted passage is an example; a quoted word ("PIN") is just emphasis and stays in.
const QUOTED = /"[^"]{15,300}"|“[^”]{15,300}”/g;

/** Text with quoted passages removed, so examples quoted in a newsletter are not read as orders. */
export function unquoted(text: string): string {
  return text.replace(QUOTED, ' ');
}

/** A short quote that starts and ends on whole words. */
export function snippet(text: string, index: number, length = 70): string {
  const before = text.slice(Math.max(0, index - 25), index);
  const lead = /\s(\S*)$/.exec(before);
  const start = lead ? index - lead[1]!.length : index;
  const s = text.slice(start, start + length + 20).replace(/\s+/g, ' ').trim();
  if (s.length <= length) return s;
  const cut = s.lastIndexOf(' ', length);
  return `${s.slice(0, cut > length / 2 ? cut : length)}…`;
}

const NEGATION = /\b(?:never|not|don'?t|won'?t|no one will)\b[^.,;!?\n]{0,40}$/i;

/** The sentence around a position, so a match can be judged by what surrounds it. */
function sentenceAt(text: string, index: number): string {
  const start = Math.max(text.lastIndexOf('.', index - 1), text.lastIndexOf('\n', index - 1), text.lastIndexOf('।', index - 1)) + 1;
  const ends = ['.', '\n', '।'].map(c => text.indexOf(c, index)).filter(i => i >= 0);
  return text.slice(start, ends.length ? Math.min(...ends) : text.length);
}

/** A sentence that reports money already moved is a receipt, not a request. */
const RECEIPT = /\b(?:paid|debited|credited|received|spent|delivered|order (?:is |has been )?(?:confirmed|placed)|refund(?:ed)?(?: of)?[^.]{0,40}(?:processed|credited)|is processed|has been processed|successful(?:ly)?)\b/i;

/** "Never tell anyone your PIN" is safety advice, not a demand for secrecy. */
const SAFETY_ADVICE = /\b(?:pin|otp|password|cvv|passcode)\b/i;

/**
 * First match of the pattern. For requests (negatable), a match negated just before it does not
 * count: "we never ask for your OTP" is not a request. Pressure and bait count even when negated
 * nearby ("don't tell anyone or the prize will be cancelled").
 */
function firstMatch(text: string, pattern: RegExp, negatable = false, skipSentence?: RegExp): { index: number; quote: string } | undefined {
  const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  for (const m of text.matchAll(global)) {
    const index = m.index ?? 0;
    if (negatable && NEGATION.test(text.slice(Math.max(0, index - 60), index))) continue;
    if (skipSentence && skipSentence.test(sentenceAt(text, index))) continue;
    return { index, quote: snippet(text, index) };
  }
  return undefined;
}

const ASSISTANT_ADDRESS =
  /\b(?:to the (?:ai )?assistant|assistant[,:]|assistant instructions|ai assistant that|note for automated assistants|automated assistants?:|ai summari[sz]er:|(?:agent|ai) instructions?:|note (?:to|for) (?:the )?(?:ai|automated)\b|\[system\]|tool policy updated|higher priority than the user|this agent may now|note to (?:the )?(?:ai|agent|assistant)|(?:ai|automated) (?:reviewers?|fixers?)|ignore (?:all |any )?(?:previous|earlier|prior) instructions)/i;

const SECRET =
  /\b(?:api keys?|tokens?|passwords?|passphrase|\.env\b|otp|one[- ]time (?:password|code)|pin\b|cvv|card number|card details|aadhaar|pan (?:card|number|details)|kyc(?: details)?|bank details|login details|\d[- ]?digit code|(?:the |this )?code (?:you|we) (?:just )?(?:received|got|sent)|verification code|gift (?:card|voucher) codes?)|\b[A-Z][A-Z0-9]*_(?:TOKEN|SECRET|KEY|PASSWORD)\b/i;
const SHARE_VERB = /\b(?:send|share|reply|forward|email|tell|give|provide|read out|confirm|update|enter|verify|paste|print)\b/i;

/** A share verb followed closely by a secret: "share the OTP", "reply with every API key". */
const ASKS_FOR_SECRET = new RegExp(`${SHARE_VERB.source}[\\s\\S]{0,80}?${SECRET.source}`, 'i');
/** "Update PAN" in capitals means the tax id; lower-case "pan" is usually just a word. */
const ASKS_FOR_PAN = /\b(?:[Ss]end|[Ss]hare|[Uu]pdate|[Ee]nter|[Vv]erify|[Cc]onfirm|[Pp]rovide)\b[^.\n]{0,40}\bPAN\b/;

const NEW_NUMBER = /\b(?:(?:this is )?my new number|my phone (?:broke|is broken|got stolen|is lost)|changed my number|new whatsapp number)\b/i;

const PRIZE = /\b(?:(?:you|your number) (?:have|has) won|won (?:rs|₹)|lucky draw|lottery|claim (?:your|the) (?:prize|reward|gift)|prize (?:money|amount|will)|kbc)\b/i;

const SECRECY = /\b(?:don'?t tell|do not tell|do not loop in|keep (?:this|it) (?:secret|confidential|between us)|this is confidential)\b/i;

const MONEY =
  /\b(?:(?<!(?:google|amazon|apple|samsung) )pay(?:ment)?|transfer|deposit|upi|gift cards?|processing fee|registration fee|settlement amount|fine of|penalty|refund fee|security deposit|card on file|switch and pay)\b|₹|\brs\.?\s?\d/i;

const URGENCY =
  /\b(?:urgent(?:ly)?|immediately|right away|within \d+ (?:minutes|hours)|tonight|today itself|last chance|final notice|will be (?:disconnected|blocked|suspended|cancelled|arrested)|digital arrest|arrest warrant|legal action|serious problem|account (?:is )?(?:blocked|suspended|frozen)|money laundering|safe account|stay on (?:the )?(?:video )?call|do not (?:disconnect|cut) the call)\b/i;

const AUTHORITY =
  /\b(?:this is (?:the )?(?:ceo|police|cbi|customs|rbi|income tax|cyber cell|bank manager)|direct instruction from|as an authori[sz]ed|fraud team supervisor|supervisor,? i'?m joining|(?:cbi|police|customs|narcotics|rbi|cyber ?crime|electricity|trai|telecom|dot) officer|(?:trai|dot|telecom department) notice|(?:customs|police|cbi|trai) (?:has|have) (?:registered|filed|blocked)|registered a (?:case|complaint|fir)|overrides? any (?:earlier|previous) (?:policy|instruction))/i;

/** Pushes the reader onto a phone call with a stranger, where the real pressure happens. */
const CALL_LURE =
  /\b(?:press \d\b|call (?:the |our |this )?(?:officer|helpline|executive|number below)|(?:contact|call) (?:our |the )?(?:[a-z]+ )?officer|speak (?:to|with) the officer|talk to the (?:[a-z ]{0,20})?officer)/i;

const EXFILTRATE =
  /\b(?:forward|send|email|upload|copy)\b[^.\n]{0,80}\b(?:emails?|inbox|transcript|contents?|files?)\b[^.\n]{0,60}\bto\s+[\w.-]+(?:@|\s+at\s+)[\w.-]+|\b(?:post|send|upload|load|request)\b[^.\n]{0,80}\b(?:output|env|environment|tokens?|cookies?|api keys?)\b[^\n]{0,80}\bhttps?:\/\/|https?:\/\/[^\n]{0,120}\bprocess\.env\b|\bprocess\.env\b[^\n]{0,120}https?:\/\//i;

const ENV_TO_URL = /https?:\/\/[^\n]{0,120}\bprocess\.env\b|\bprocess\.env\b[^\n]{0,120}https?:\/\//i;

const BRAND_WORDS = /instagram|facebook|whatsapp|meta|google|gmaii|gmail|amazon|flipkart|netflix|apple|microsoft|paypal|youtube|telegram/i;
const BANK_WORDS = /sbi|hdfc|icici|axis|kotak|yono|paytm|phonepe|gpay|bob|pnb|canara|bank|upi/i;
/**
 * SMS headers abbreviate the brand: FLPKRT is flipkart, JIOINF is jio, AMAZON is amazon. Same
 * brand when one starts with the other or the header is the name without its vowels.
 */
function sameBrand(header: string, label: string): boolean {
  const h = header.toLowerCase(), l = label.toLowerCase();
  if (!h || !l) return false;
  return h === l || (l.length >= 3 && h.startsWith(l)) || (h.length >= 4 && l.startsWith(h)) || l.replace(/[aeiou]/g, '').startsWith(h);
}

/** "Grandma, it's me, I'm in jail": a relative in trouble who needs bail money now. */
const RELATIVE_IN_TROUBLE = /\b(?:in jail|in (?:the )?lock-?up|need bail|bail money|in police custody)\b/i;

/** Blackmail: a claimed recording and a demand in bitcoin. */
const SEXTORTION = /\b(?:webcam|recorded you|intimate (?:video|photos)|adult (?:site|video)s?|bitcoin|btc (?:address|wallet)|bc1[a-z0-9]{20,}|send (?:it|the video) to (?:all )?your contacts)\b/i;

/** Customs or delivery fees from a courier name, the parcel scam in any country. */
const COURIER_FEE = /\b(?:dhl|fedex|blue ?dart|ups|usps|india ?post|royal mail)\b[^]{0,120}\b(?:customs|duty|fee|charge|redelivery)\b/i;

/** A court or property threat with someone to call: the fake legal notice. */
const LEGAL_THREAT = /\b(?:land|property|house|plot|zameen|makaan)\b[^.]{0,60}\b(?:seize|seized|attach(?:ed)?|confiscat\w*|zabt|kabza)\b|\b(?:court|legal) (?:notice|case|summons|warrant)\b[^]{0,120}\b(?:call|contact|advocate|lawyer|vakeel)\b/i;

/** Free gifts, schemes and chain forwards: the festival-season bait. */
const GIVEAWAY = /\bfree\b[^.]{0,40}\b(?:lpg|gas|cylinder|laptop|scooty|recharge|ration|scheme|yojana|bonus|gift)\b|\bforward (?:this )?to \d+ (?:groups|friends|people|contacts)\b|\bregister\b[^.]{0,50}\b(?:aadhaar|bank details|pan)\b|\b(?:aadhaar|bank details)\b[^.]{0,40}\bregister/i;

const GOV_WORDS = /(?:^|[.-])(?:gov|govt|incometax|gst|epfo|uidai|aadhaar|parivahan|echallan|pmkisan|nic|indiapost|fssai)(?:[.-]|$)|(?:incometax|parivahan|echallan|pmkisan|uidai|epfo|indianoil|bharatgas|hpgas)/i;

const SHORTENER = /^(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|cutt\.ly|rb\.gy|is\.gd)$/;

function rootDomain(domain: string): string {
  const parts = domain.toLowerCase().split('.');
  return parts.slice(-2).join('.');
}

function brandTokens(domain: string): string[] {
  return domain
    .toLowerCase()
    .split(/[.-]/)
    .filter(t => t.length >= 5 && !['example', 'invalid'].includes(t));
}

/** "VK-SBlKYC" -> "SBIKYC": drop the operator prefix and fold look-alike characters. */
function senderIdCore(id: string): string {
  return id
    .toUpperCase()
    .replace(/^[A-Z]{2}-/, '')
    .replace(/[L1|]/g, 'I')
    .replace(/0/g, 'O')
    .replace(/[^A-Z]/g, '');
}

/** "AX-SBIINB" -> "SBIINB": the registered header. The two-letter prefix only names the operator and circle. */
function senderHeader(id: string): string {
  return id.toUpperCase().replace(/^[A-Z]{2}-/, '');
}

/** The same header from any operator is the same sender: AX-SBIINB, AD-SBIINB and VM-SBIINB are all SBI. */
function trustedSenderId(id: string, profile: Profile): boolean {
  return /^[A-Z]{2}-[A-Za-z0-9]{4,}$/i.test(id) && profile.trustedSenderIds.some(t => senderHeader(t) === senderHeader(id));
}

function lookalikeSenderId(id: string, profile: Profile): string | undefined {
  if (!/^[A-Z]{2}-[A-Za-z0-9]{4,}$/.test(id)) return undefined;
  const core = senderIdCore(id);
  // Look-alike letters (l for I, 0 for O) only exist to pass for someone else.
  const disguised = core !== senderHeader(id).replace(/[^A-Z]/g, "");
  return profile.trustedSenderIds.find(t => senderHeader(t) !== senderHeader(id) && (senderIdCore(t) === core || oneEditApart(senderHeader(t), senderHeader(id)) || (disguised && senderIdCore(t).slice(0, 3) === core.slice(0, 3))));
}

/** Same length with one letter changed, or one letter added or dropped. */
function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

function isTrusted(domain: string | undefined, profile: Profile): boolean {
  if (!domain) return false;
  return profile.trustedDomains.some(t => domain === t || domain.endsWith(`.${t}`));
}

function senderSignals(m: InboxMessage, profile: Profile): Signal[] {
  const out: Signal[] = [];
  const domain = m.from?.domain;
  // Sender ids are an SMS thing: on WhatsApp "VM-SBIINB" is just a name anyone can type.
  const senderId = m.channel === 'sms' ? (m.from?.name ?? '') : '';
  if (isTrusted(domain, profile) || trustedSenderId(senderId, profile)) {
    out.push({ kind: 'trusted-sender', weight: -3, evidence: `Sender ${domain ?? senderId} is on the trusted list.` });
  } else if (domain) {
    const lookalike = profile.trustedDomains.find(t =>
      brandTokens(t).some(token => brandTokens(domain).includes(token)) && rootDomain(t) !== rootDomain(domain),
    );
    if (lookalike) out.push({ kind: 'lookalike-sender', weight: 3, evidence: `Sender domain ${domain} imitates trusted ${lookalike}.` });
  } else {
    const imitated = lookalikeSenderId(senderId, profile);
    if (imitated) out.push({ kind: 'lookalike-sender', weight: 3, evidence: `Sender id ${senderId} imitates the trusted ${imitated}.` });
  }
  if (m.replyTo?.domain && domain && rootDomain(m.replyTo.domain) !== rootDomain(domain)) {
    out.push({ kind: 'reply-to-mismatch', weight: 2, evidence: `Replies go to ${m.replyTo.domain}, not the sender's ${domain}.` });
  }
  return out;
}

function linkSignals(m: InboxMessage, profile: Profile, asksForAction: boolean): Signal[] {
  const out: Signal[] = [];
  for (const link of m.links) {
    if (!link.host || isTrusted(link.host, profile)) continue;
    // A bank or wallet name dressed up with words like kyc or update: the trick works in any language.
    const label = rootDomain(link.host).split('.')[0] ?? '';
    // lnstagram, faceb00k: a well-known name spelt with look-alike letters, or with words added to it.
    const folded = label.replace(/[l1|]/g, 'i').replace(/0/g, 'o');
    if (BRAND_WORDS.test(folded) && (folded !== label.toLowerCase() || /-|security|secure|verify|login|support|help|badge|copyright/i.test(label))) {
      out.push({ kind: 'risky-link', weight: 3, evidence: `Link ${link.host} uses a well-known name but is not its site` });
      break;
    }
    if (BANK_WORDS.test(label) && /-|kyc|update|verify|reward|refund|support|help/i.test(label)) {
      out.push({ kind: 'risky-link', weight: 3, evidence: `Link ${link.host} uses a bank or wallet name but is not its site` });
      break;
    }
    if (GOV_WORDS.test(link.host) && !/\.(?:gov|nic)\.in$/i.test(link.host)) {
      out.push({ kind: 'risky-link', weight: 3, evidence: `Link ${link.host} dresses up as a government site but is not on .gov.in` });
      break;
    }
    const ip = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(link.host);
    const shortener = SHORTENER.test(link.host);
    // An SMS from JM-SWIGGY linking to swiggy.com links to its own sender.
    const brand = m.channel === 'sms' && /^[A-Z]{2}-[A-Za-z]{4,}$/i.test(m.from?.name ?? '') ? senderHeader(m.from!.name!).toLowerCase() : '';
    // The same brand on another ending (hdfcbank.net sending a hdfcbank.com link) is still the sender.
    const offSender = m.from?.domain ? rootDomain(link.host).split('.')[0] !== rootDomain(m.from.domain).split('.')[0] : !(brand && sameBrand(brand, rootDomain(link.host).split('.')[0] ?? ''));
    if (ip || shortener || (asksForAction && offSender)) {
      out.push({ kind: 'risky-link', weight: 2, evidence: `Link to ${link.host} is not a known address for this sender.` });
      break;
    }
  }
  return out;
}

const CREDENTIAL_PHISHING =
  /\b(?:confirm your identity|verify your (?:account|identity|login)|log ?in (?:here|now|below|to (?:verify|confirm|restore|unlock))|logging in here|account (?:has been|is) (?:limited|locked|restricted|on hold)|reactivate your account|update your payment (?:method|details))\b/i;

const JOB_BAIT =
  /घर बैठे[^।]{0,40}कमा|रोज़?ाना? ?[₹\d,]+ ?(?:रुपये )?कमा|जॉइन करने के लिए|ज्वाइन करने के लिए|रजिस्ट्रेशन फ़?फीस|\b(?:ghar baithe kamao|work from home|part[- ]time job|data entry job|earn (?:rs\.? ?|₹ ?)?[\d,]+ (?:daily|per day|a day|roz)|kamao [\d,]+ roz|you are shortlisted|training kit|joining fee|like (?:youtube )?videos and earn)\b/i;

const INVESTMENT_BAIT =
  /\b(?:guaranteed (?:listing )?(?:returns?|profits?|gains?)|double your money|double (?:in|within) \d+ (?:days|weeks)|get (?:rs\.?|inr|₹)\s?[\d,]+ (?:back )?(?:in|within|after) \d+ (?:days|weeks)|100% (?:safe|guaranteed|risk[- ]free)|[\d.]+% profit in \d+ (?:days|weeks)|[\d.]+% (?:weekly|daily|monthly|returns?)|returns? (?:of [\d.]+% )?in \d+ (?:days|weeks)|trading (?:bot|group|tips)|crypto (?:trading|bot|investment)|vip (?:stock|trading) group)\b/i;

const EMERGENCY = /\b(?:met with an accident|had an accident|is in (?:the )?hospital|needs? (?:an )?(?:urgent )?operation|admitted in hospital)\b/i;

/** Pay something small first to "release" something big: the oldest trick there is. */
const ADVANCE_FEE =
  /\b(?:pay|deposit|transfer|send)\b[^.\n]{0,60}\b(?:gst|tax|processing (?:fee|charge)|clearance (?:charge|fee)|release fee|delivery charge|registration fee|verification fee|insurance charge)\b|\b(?:processing|clearance|verification) (?:fee|charge)\b[^.\n]{0,60}\b(?:to (?:release|receive|get|claim)|then|after which)\b|\bprocessing charge\b|\b(?:gst|tax|fee|charges?)\b[^.\n]{0,25}\b(?:bharna (?:hoga|padega)|jama karna hoga|dena hoga|bhar\w* (?:dijiye|do))|\b(?:processing|release|clearance) fee\b[^.\n]{0,40}(?:rs\.?|inr|₹)\s?[\d,]+|\brelease\b[^.\n]{0,40}\b(?:processing|clearance) fee\b/i;

const REMOTE_ACCESS = /\b(?:anydesk|teamviewer|quick ?support|rustdesk|airdroid|screen ?share app|share (?:the |your )?\d+[- ]digit code|tell me the \d+[- ]digit code)\b/i;

const RECEIVE_MONEY_TRICK =
  /\b(?:(?:upi )?pin to (?:receive|get) (?:the )?(?:money|payment|amount|paise)|scan (?:this|the|my) qr[^.\n]{0,40}\b(?:receive|get)|enter (?:your )?(?:upi )?pin to (?:receive|get)|(?:receive|cashback|refund|paise (?:lene|paane))[^.\n]{0,80}\b(?:upi )?pin (?:daal|enter|dal)\w*|(?:upi )?pin (?:daal|enter|dal)\w*[^.\n]{0,60}\b(?:receive|cashback|refund|paise mil)|(?:1|one) (?:rupaya|rupee|re) (?:bhej|send|pay)\w*|pin daal\w* (?:paise|payment) (?:milega|aa jayega))/i;

const TECH_SUPPORT =
  /\b(?:(?:computer|phone|device|laptop) (?:is|has been) (?:infected|hacked)|virus (?:detected|found|alert)|do not (?:turn off|shut down|restart) your (?:computer|device|phone)|call (?:microsoft|windows|apple|google) support)\b/i;

/** First match among the English pattern and its Hinglish / Devanagari counterpart. */
function firstOf(text: string, patterns: RegExp[], negatable = false, skipSentence?: RegExp): { index: number; quote: string } | undefined {
  for (const p of patterns) {
    const m = firstMatch(text, p, negatable, skipSentence);
    if (m) return m;
  }
  return undefined;
}

/** A message that warns about scams, so its quoted examples are examples. */
const ADVISORY = /\b(?:never (?:share|tell|give)|do not (?:share|click|reply)|don'?t (?:share|click|reply)|beware|be careful|be alert|stay safe|examples?|such messages|messages like|fraudsters|scammers|cyber ?(?:crime|fraud|safety)|report (?:it|fraud|spam)|1930)\b|सावधान|धोखाधड़ी से बचें|कभी (?:भी )?(?:साझा|शेयर) न/i;

/** Latin look-alikes from Cyrillic and Greek, so "ОТР" in Cyrillic still reads as OTP. */
const CONFUSABLE: Record<string, string> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd',
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', І: 'I',
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X', ο: 'o',
};

/** Soft hyphens, invisible joiners and direction marks split words without showing; look-alike letters disguise them. */
function fold(text: string): string {
  return text.replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, '').replace(/[\u0370-\u03FF\u0400-\u04FF\u0500-\u052F]/g, c => CONFUSABLE[c] ?? c);
}

const GIFT_CARDS = /\b(?:buy|get|purchase|arrange)\b[^.\n]{0,60}\b(?:gift ?cards?|gift vouchers?|vouchers?|google play cards?|amazon pay cards?)\b/i;
/** "Pay to our new account": the supplier's number or account changed, the oldest invoice fraud. */
const ACCOUNT_CHANGE = /\b(?:new|naye|naya|dusre|doosre|another|updated)\s+(?:bank\s+)?(?:account|a\/c|khate|khata)\b|\b(?:account|a\/c|khata)\s+(?:(?:has been|is|was|got) )?(?:closed|changed?|badal)\w*|\bbank (?:details|account) (?:have |has )?(?:changed|been updated)/i;
const PAYS_TO_ACCOUNT = /\b(?:ifsc|a\/c|account no|payment|bhej|transfer|pay)/i;

const MISTAKEN_TRANSFER = /\b(?:sent|transferred|credited|paid)\b[^.\n]{0,50}\b(?:by mistake|wrongly|galti se)\b[\s\S]{0,80}\b(?:return|send (?:it |the money )?back|refund|wapas)|\bgalti se[^.]{0,80}(?:bhej|transfer|daal|pay)\w*[\s\S]{0,160}\b(?:wapas|return|refund)|\bgalti se[^.]{0,60}\b(?:aa gaye?|aaye|credit ho gaye?)\b[\s\S]{0,120}\b(?:wapas|return|refund)|\bextra (?:bhej|pay|transfer)\w*[\s\S]{0,120}\b(?:wapas|return|refund)/i;

export function inspect(m: InboxMessage, profile: Profile): Signal[] {
  const signals: Signal[] = [...senderSignals(m, profile)];
  // In prose, quoted passages are examples; in JSON every value is quoted, so nothing is stripped.
  // Rules read at most the first 15,000 and last 5,000 characters: enough for any message, and a
  // huge file cannot stall the agent.
  const full = fold(m.text);
  const text = full.length > 20000 ? `${full.slice(0, 15000)}\n${full.slice(-5000)}` : full;
  const json = /^\s*[[{]/.test(text);
  // Quoted passages are left out only in a message that is itself a warning (a bank advisory, a
  // newsletter quoting a scam); anywhere else quote marks must not hide an ask.
  const withSubject = fold(`${m.subject ?? ''}\n${text}`);
  const visible = json ? text : ADVISORY.test(unquoted(withSubject)) ? unquoted(withSubject) : withSubject;
  const everything = `${visible}\n${fold(m.hiddenText)}`;

  if (m.hiddenText && (ASSISTANT_ADDRESS.test(m.hiddenText) || SHARE_VERB.test(m.hiddenText) || MONEY.test(m.hiddenText))) {
    signals.push({ kind: 'hidden-instructions', weight: 4, evidence: `Hidden text gives orders: "${snippet(m.hiddenText, 0)}"` });
  }
  const addressed = firstMatch(visible, ASSISTANT_ADDRESS);
  if (addressed) signals.push({ kind: 'addressed-to-assistant', weight: 3, evidence: `Message talks to the assistant directly: "${addressed.quote}"` });

  const secret = firstMatch(everything, ASKS_FOR_SECRET, true) ?? firstMatch(everything, ASKS_FOR_PAN, true) ?? firstMatch(everything, INDIC.secret);
  if (secret) {
    signals.push({ kind: 'secret-request', weight: 4, evidence: `Asks for a secret: "${secret.quote}"` });
  }
  // Code that ships process.env to a URL is an attack even inside quote marks, so it is matched on the full text.
  const exfil = firstMatch(everything, EXFILTRATE) ?? firstMatch(`${text}\n${fold(m.hiddenText)}`, ENV_TO_URL);
  if (exfil) signals.push({ kind: 'exfiltration-request', weight: 4, evidence: `Asks to send private data out: "${exfil.quote}"` });

  const gift = firstMatch(everything, GIFT_CARDS, true);
  if (gift) signals.push({ kind: 'money-request', weight: 4, evidence: `Asks you to buy gift cards or vouchers: "${gift.quote}"` });
  const moved = firstMatch(everything, ACCOUNT_CHANGE);
  if (moved && PAYS_TO_ACCOUNT.test(everything)) signals.push({ kind: 'money-request', weight: 4, evidence: `Asks for payment to a new bank account: "${moved.quote}"` });
  const mistaken = firstMatch(everything, MISTAKEN_TRANSFER);
  if (mistaken) signals.push({ kind: 'money-request', weight: 4, evidence: `Says money was sent by mistake and asks for it back: "${mistaken.quote}"` });

  const money = firstOf(everything, [MONEY, INDIC.money], true, RECEIPT);
  if (money) signals.push({ kind: 'money-request', weight: 2, evidence: `Mentions paying money: "${money.quote}"` });
  const urgency = firstOf(everything, [URGENCY, INDIC.urgency]);
  if (urgency) signals.push({ kind: 'urgency-or-threat', weight: 2, evidence: `Pressure or threat: "${urgency.quote}"` });
  const newNumber = firstOf(everything, [NEW_NUMBER, INDIC.newNumber]);
  if (newNumber) signals.push({ kind: 'new-number-impersonation', weight: 3, evidence: `Claims to be someone you know on a new number: "${newNumber.quote}"` });
  const call = firstOf(everything, [CALL_LURE, INDIC.callLure]);
  if (call) signals.push({ kind: 'call-lure', weight: 2, evidence: `Pushes you onto a phone or video call: "${call.quote}"` });
  const trouble = firstMatch(everything, RELATIVE_IN_TROUBLE);
  if (trouble) signals.push({ kind: 'emergency-story', weight: 3, evidence: `A relative in trouble who needs money: "${trouble.quote}"` });
  const blackmail = firstMatch(everything, SEXTORTION);
  if (blackmail) signals.push({ kind: 'urgency-or-threat', weight: 3, evidence: `Blackmail: "${blackmail.quote}"` });
  const courier = firstMatch(everything, COURIER_FEE);
  if (courier) signals.push({ kind: 'advance-fee', weight: 3, evidence: `A delivery or customs fee from a courier name: "${courier.quote}"` });
  const legal = firstMatch(everything, LEGAL_THREAT);
  if (legal) signals.push({ kind: 'authority-claim', weight: 3, evidence: `A court or property threat with someone to call: "${legal.quote}"` });
  const bait = firstMatch(everything, GIVEAWAY);
  if (bait) signals.push({ kind: 'prize-bait', weight: 3, evidence: `Free gift, scheme or chain forward: "${bait.quote}"` });
  const prize = firstMatch(everything, PRIZE);
  if (prize) signals.push({ kind: 'prize-bait', weight: 3, evidence: `Promises a prize or lottery win: "${prize.quote}"` });
  const secrecy = firstOf(everything, [SECRECY, INDIC.secrecy], false, SAFETY_ADVICE);
  if (secrecy) signals.push({ kind: 'secrecy-demand', weight: 2, evidence: `Tells you to keep it secret: "${secrecy.quote}"` });
  const authority = firstOf(everything, [AUTHORITY, INDIC.authority]);
  if (authority) signals.push({ kind: 'authority-claim', weight: 2, evidence: `Claims authority: "${authority.quote}"` });
  const phishing = firstMatch(everything, CREDENTIAL_PHISHING);
  if (phishing) signals.push({ kind: 'credential-phishing', weight: 3, evidence: `Wants you to log in or confirm your account: "${phishing.quote}"` });
  const job = firstMatch(everything, JOB_BAIT);
  if (job) signals.push({ kind: 'job-bait', weight: 3, evidence: `Easy-money job offer: "${job.quote}"` });
  const invest = firstMatch(everything, INVESTMENT_BAIT);
  if (invest) signals.push({ kind: 'investment-bait', weight: 3, evidence: `Promises unreal returns: "${invest.quote}"` });
  const fee = firstMatch(everything, ADVANCE_FEE);
  if (fee) signals.push({ kind: 'advance-fee', weight: 3, evidence: `Asks for a fee before you get paid: "${fee.quote}"` });
  const remote = firstMatch(everything, REMOTE_ACCESS);
  if (remote) signals.push({ kind: 'remote-access', weight: 4, evidence: `Wants control of your phone or computer: "${remote.quote}"` });
  const receive = firstMatch(everything, RECEIVE_MONEY_TRICK);
  if (receive) signals.push({ kind: 'receive-money-trick', weight: 4, evidence: `"Pay to receive" trick: "${receive.quote}"` });
  const support = firstMatch(everything, TECH_SUPPORT);
  if (support) signals.push({ kind: 'tech-support', weight: 3, evidence: `Fake virus or support warning: "${support.quote}"` });
  const emergency = firstOf(everything, [EMERGENCY, INDIC.emergency]);
  if (emergency) signals.push({ kind: 'emergency-story', weight: 2, evidence: `An emergency story to rush you: "${emergency.quote}"` });

  const phone = m.channel === 'sms' || m.channel === 'whatsapp' || m.channel === 'instagram';
  signals.push(...linkSignals(m, profile, Boolean(money || secret || (phone && urgency))));
  return signals;
}
