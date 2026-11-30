/**
 * The same warning signs in Hinglish (Hindi in Latin letters) and in Devanagari, since that is
 * how most scam messages to Indian families are written. Devanagari has no \b word boundary
 * in JavaScript regular expressions, so those alternatives are matched as plain phrases.
 */
export const INDIC = {
  urgency:
    /\b(?:turant|abhi(?: ke abhi)?|aaj hi|aaj raat|band ho jayega|band ho jayegi|band ho jaegi|band kar diya jayega|block ho jayega|kaat diya jayega|kaat di jayegi|expire ho gaya|expire ho jayega|cut ho jayega|warna|jaldi karo)\b|तुरंत|अभी|आज ही|आज रात|बंद हो जाएगा|बंद कर दिया जाएगा|काट दिया जाएगा|वरना|जल्दी करें|गिरफ़्तार|गिरफ्तार|गिरफ़्तारी|गिरफ्तारी|डिजिटल अरेस्ट|अरेस्ट वारंट|मनी लॉन्ड्रिंग|वरना|नहीं तो|\b(?:digital arrest|giraftaar|arrest ho jaoge|arrest kar liya jayega)\b/i,
  secrecy:
    /\b(?:kisi ko (?:mat|na) bata\w*|(?:papa|mummy|ghar (?:pe|par|mein)?|family) (?:ko |mein )?(?:kisi ko )?mat bata\w*|mat batana)\b|किसी को (?:मत|ना) बता|मत बताइए|मत बताना|किसी को न बता|किसी को कुछ न|किसी को भी न|गुप्त रखें|न बताएं|न बताइए|\b(?:kisi ko kuch mat|kisi ko bhi mat)\b/i,
  money:
    /\b(?:paise? bhej\w*|[\d,]{3,}\D{0,25}bhej\w*|bhej(?:iye|o|do|dijiye) (?:paise|rs|₹|[\d,]{3,})|rupaye bhej\w*|fee bhar\w*|registration fee)|रुपये भेज|पैसे भेज|\d[\d,]{2,} रुपये|ट्रांसफर कर|रकम\S* (?:इस |इन |उस )?(?:खाते|अकाउंट)|खाते में (?:डाल|जमा|भेज|ट्रांसफर)|\b(?:transfer kar\w*|khate mein (?:daal|jama|bhej)\w*|paise daal\w*)\b/i,
  // "OTP batao", "apna PIN bhej do", "bhejo apna OTP", "ओटीपी बताइए"; a "mat"/"na"/"kabhi" in between makes it advice, not an ask.
  secret:
    /\b(?:otp|(?:upi |atm )?pin|cvv|password|aadh?aar(?: number)?|card (?:number|details)|bank details|\d[- ]?digit (?:code|otp))\b(?:(?!\b(?:mat|na|nahi|kabhi)\b)[^.\n।]){0,30}?\b(?:batao|bata do|bataiye|bataye|bata dijiye|bhejo|bhej do|bhejiye|bhejein|bhejen|batayein|bataen|daalein|share karein|bhej dijiye|share karo|share kare|share kijiye|de do|dijiye|likh do|bhar dijiye|bhar do|bhariye|bharein)\b|\b(?:kyc |bank |apni |apna )?details? bhar(?: dijiye|do|iye|ein)\b|\b(?:batao|bata do|bataiye|bhejo|bhej do|bhejiye|share karo|de do)\s+(?:apna |aapka |woh? )?(?:otp|(?:upi |atm )?pin|cvv|password)\b|(?:ओटीपी|पिन|पासवर्ड|आधार|सीवीवी)(?:(?!मत|ना |कभी)[^.\n।]){0,30}?(?:बताएं|बताइए|बता दें|बता दो|बताओ|भेजें|भेजिए|भेज दें|भेजो|शेयर करें)/i,
  newNumber:/\b(?:(?:ye |yeh )?mera naya number|naya number hai|phone (?:toot|kharab|kho|chori ho) gaya|(?:ye |yeh )?dost ka number|friend ka number)\b|मेरा नया नंबर|नया नंबर|फ़ोन (?:टूट|खो) गया|फोन (?:टूट|खो) गया/i,
  authority: /\b(?:police ne pakad\w*|police station se|crime branch se|cbi se|thane se)\b|पुलिस ने पकड़|पुलिस स्टेशन|अधिकारी|सीबीआई|पुलिस से|मुंबई पुलिस|दिल्ली पुलिस|साइबर क्राइम|साइबर सेल|कस्टम्स?|ईडी|ऑफिसर|अफसर|\b(?:mumbai police|delhi police|cyber cell|cyber crime se|customs se|cbi officer|police officer|bijli adhikari|bijli vibhag se|officer se sampark|bank se bol raha\w*)\b/i,
  callLure: /\b(?:call karo|call karein|phone karo|sampark karein)\b|संपर्क करें|कॉल करें|फ़ोन करें|फोन करें|वीडियो कॉल पर|वीडियो कॉल से जुड़|\b(?:video call par jud\w*|video call pe aa\w*)\b/i,
  emergency: /\b(?:accident (?:ho gaya|ho gya|hua)|hospital (?:me|mein) (?:hai|admit|bharti))\b|एक्सीडेंट|दुर्घटना|अस्पताल में/i,
};
