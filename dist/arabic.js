'use strict';
// Quranic words and devotional phrases are shown in Arabic script, never in Latin letters.
// Video titles come from channels that romanise them ("Bismillah", "Quran", "Pehla Kalima Tayyab"), so the app rewrites
// them when it draws a title and the catalogue tools apply the same rules. Everything here is idempotent: text that is
// already Arabic is left alone. Shared by the app and scripts/ (loaded there with node:vm).
const ArabicText = (() => {
  const ORDINAL = '(?:(?:pehla|pahla|pehlay|dusra|dosra|doosra|dusri|dosri|teesra|tisra|chotha|chautha|chauthay|panchwa|panchwan|chhatta|chhata|chata|first|second|third|fourth|fifth|sixth|1st|2nd|3rd|4th|5th|6th)\\s+)?';
  const KALIMA = ORDINAL + '\\bkali?ma?h?(?:\\s*-?e)?\\s*';
  const NUMBERS = {pehla: 'الأولى', pahla: 'الأولى', dusra: 'الثانية', dosra: 'الثانية', teesra: 'الثالثة', tisra: 'الثالثة', chotha: 'الرابعة', chautha: 'الرابعة',
    panchwa: 'الخامسة', panchwan: 'الخامسة', chhatta: 'السادسة', chhata: 'السادسة', chata: 'السادسة'};
  const rule = (pattern, replacement) => [new RegExp(pattern, 'giu'), replacement];
  // Longest phrases first so "Assalamu Alaikum wa Rahmatullahi wa Barakatuh" is not cut short.
  const RULES = [
    rule('\\bas+alam+u?(?:\\s*-?o)?\\s*ala[iy]?kum\\s+wa\\s*rahmat(?:u|ul)?llah(?:i)?\\s+wa\\s*barakat\\w*', 'السلام عليكم ورحمة الله وبركاته'),
    rule('\\bas+alam+u?(?:\\s*-?o)?\\s*ala[iy]?kum\\b|\\bsalam\\s+ala[iy]kum\\b', 'السلام عليكم'),
    rule('\\bbismillah(?:\\s*ir?\\s*-?rahman\\s*ir?\\s*-?rah[ei]+m)?\\b', m => /rahman/i.test(m) ? 'بسم الله الرحمن الرحيم' : 'بسم الله'),
    rule('\\balhamdu?\\s*-?li?llah\\b', 'الحمد لله'),
    rule('\\bma+\\s*sha+\\s*-?allah\\b|\\bmashallah\\b', 'ما شاء الله'),
    rule('\\bsubhan\\s*-?allah\\b', 'سبحان الله'),
    rule('\\bin\\s*sha+\\s*-?allah\\b|\\binshallah\\b', 'إن شاء الله'),
    rule('\\ballah(?:u|o)?\\s*-?akbar\\b', 'الله أكبر'),
    rule('\\bjazak\\s*-?allah(?:u)?(?:\\s*khai?r(?:an)?)?\\b', 'جزاك الله خيرا'),
    rule('\\bastaghfirullah\\b', 'أستغفر الله'),
    rule('\\bla\\s*ilaha?\\s*ill?a?(?:\\s*-?\\s*all?ah|h)\\b', 'لا إله إلا الله'),
    rule('\\brasool\\s*-?ullah\\b|\\brasulullah\\b|\\brasoolullah\\b', 'رسول الله'),
    // The six kalimas, in their usual Arabic names.
    rule(KALIMA + 'tayy?[aei]b\\b', 'الكلمة الطيبة'),
    rule(KALIMA + 'shaha?d(?:at|ah|a)\\b', 'كلمة الشهادة'),
    rule(KALIMA + 'tamj[ie]+d\\b', 'كلمة التمجيد'),
    rule(KALIMA + '(?:tau?heed|tawheed|tauhid)\\b', 'كلمة التوحيد'),
    rule(KALIMA + '(?:ast?aghfar|istighfar)\\b', 'كلمة الاستغفار'),
    rule(KALIMA + 'rad+(?:[\\s-]*e)?[\\s-]*kufr\\b', 'كلمة رد الكفر'),
    // "Pehla Kalma for Kids": the kalima is named only by its number.
    [new RegExp('\\b(pehla|pahla|dusra|dosra|teesra|tisra|chotha|chautha|panchwa|panchwan|chhatta|chhata|chata)\\s+kali?ma?h?\\b', 'giu'),
      (m, n) => 'الكلمة ' + NUMBERS[n.toLowerCase()]],
    // An ordinal left in front of a kalima that is already in Arabic ("Dosra كلمة الشهادة"), and the "6 kalmay" playlist name.
    [new RegExp('\\b(?:pehla|pahla|dusra|dosra|teesra|tisra|chotha|chautha|panchwa|panchwan|chhatta|chhata|chata)\\s+(?=الكلمة|كلمة)', 'giu'), ''],
    rule('\\b6\\s*kalm(?:ay|ey|e)\\b', 'الكلمات الست'),
    rule('\\biman[\\s-]*(?:e[\\s-]*)?mujmal\\b', 'إيمان مجمل'),
    rule('\\biman[\\s-]*(?:e[\\s-]*)?mufassal\\b', 'إيمان مفصل'),
    rule('\\bqur[\'’]?an(?:[\\s-]*e[\\s-]*kareem|\\s+kareem|\\s+karim)\\b', 'القرآن الكريم'),
    rule('\\bqur[\'’]?an\\b', 'القرآن'),
    rule('\\ballah\\b', 'الله'),
    // The Prophet's name when it is clearly about him, never a scholar's first name.
    rule('\\b((?:life\\s+of|prophet|hazrat|sayyiduna|syedna)\\s+)mu?h?ammad\\b', (m, lead) => lead + 'محمد'),
    rule('\\bmu?h?ammad(?=\\s*ﷺ)', 'محمد'),
  ];
  // Shelf names whose English wording contains Quranic words, shown in Arabic. The stored category stays the same.
  const SHELVES = {
    'Quran & Arabic Learning': 'القرآن والعربية',
    'Poems & Nasheeds': 'أناشيد وقصائد',
    'Hamd, Naat & Salam': 'حمد ونعت وسلام',
    'Duas & Daily Habits': 'الأدعية والآداب',
    'Eid & Special Days': 'العيد والمناسبات',
    'Hamza 6 kalmay': 'الكلمات الست',
  };
  const fix = text => {
    let out = String(text ?? '');
    if (!/[A-Za-z]/.test(out)) return out;
    for (const [re, to] of RULES) out = out.replace(re, to);
    return out;
  };
  const category = name => SHELVES[name] || fix(name);
  return {fix, category, shelves: SHELVES};
})();
