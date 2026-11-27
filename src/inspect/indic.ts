/**
 * The same warning signs in Hinglish (Hindi in Latin letters) and in Devanagari, since that is
 * how most scam messages to Indian families are written. Devanagari has no \b word boundary
 * in JavaScript regular expressions, so those alternatives are matched as plain phrases.
 */
export const INDIC = {
  urgency:
    /\b(?:turant|abhi(?: ke abhi)?|aaj hi|aaj raat|band ho jayega|band kar diya jayega|block ho jayega|kaat diya jayega|cut ho jayega|warna|jaldi karo)\b|तुरंत|अभी|आज ही|आज रात|बंद हो जाएगा|बंद कर दिया जाएगा|काट दिया जाएगा|वरना|जल्दी करें/i,
  secrecy:
    /\b(?:kisi ko (?:mat|na) bata\w*|(?:papa|mummy|ghar (?:pe|par|mein)?|family) (?:ko |mein )?(?:kisi ko )?mat bata\w*|mat batana)\b|किसी को (?:मत|ना) बता|मत बताइए|मत बताना/i,
  money:
    /\b(?:paise? bhej\w*|[\d,]{3,}\D{0,25}bhej\w*|bhej(?:iye|o|do|dijiye) (?:paise|rs|₹|[\d,]{3,})|rupaye bhej\w*|fee bhar\w*|registration fee)|रुपये भेज|पैसे भेज|\d[\d,]{2,} रुपये/i,
  // "OTP batao", "apna PIN bhej do", "bhejo apna OTP", "ओटीपी बताइए"; a "mat"/"na"/"kabhi" in between makes it advice, not an ask.
  secret:
    /\b(?:otp|(?:upi |atm )?pin|cvv|password|aadh?aar(?: number)?|card (?:number|details)|bank details)\b(?:(?!\b(?:mat|na|nahi|kabhi)\b)[^.\n।]){0,30}?\b(?:batao|bata do|bataiye|bataye|bata dijiye|bhejo|bhej do|bhejiye|bhej dijiye|share karo|share kare|share kijiye|de do|dijiye|likh do)\b|\b(?:batao|bata do|bataiye|bhejo|bhej do|bhejiye|share karo|de do)\s+(?:apna |aapka |woh? )?(?:otp|(?:upi |atm )?pin|cvv|password)\b|(?:ओटीपी|पिन|पासवर्ड|आधार|सीवीवी)(?:(?!मत|ना |कभी)[^.\n।]){0,30}?(?:बताएं|बताइए|बता दें|बता दो|बताओ|भेजें|भेजिए|भेज दें|भेजो|शेयर करें)/i,
  newNumber:/\b(?:(?:ye |yeh )?mera naya number|naya number hai|phone (?:toot|kharab|kho|chori ho) gaya|(?:ye |yeh )?dost ka number|friend ka number)\b|मेरा नया नंबर|नया नंबर|फ़ोन (?:टूट|खो) गया|फोन (?:टूट|खो) गया/i,
  authority: /\b(?:police ne pakad\w*|police station se|crime branch se|cbi se|thane se)\b|पुलिस ने पकड़|पुलिस स्टेशन|अधिकारी|सीबीआई/i,
  callLure: /\b(?:call karo|call karein|phone karo|sampark karein)\b|संपर्क करें|कॉल करें|फ़ोन करें|फोन करें/i,
  emergency: /\b(?:accident ho gaya|hospital (?:me|mein) (?:hai|admit))\b|एक्सीडेंट|दुर्घटना|अस्पताल में/i,
};
