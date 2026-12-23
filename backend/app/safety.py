"""Independent clinical safety layer. Runs before any language model; the model cannot cancel it.

DRAFT RULES. The clinic's medical lead must review, extend and sign off these lists before real patients
use the system. When in doubt the rules escalate: "no chest pain" also escalates, on purpose.
"""
import re
from dataclasses import dataclass, field

# name -> pattern, covering English, Bangla and Banglish
EMERGENCY = {
    "breathing": r"(can'?t|cannot|can not|hard to|trouble|difficult\w*|struggl\w*|unable to|problem)\s+(to\s+)?(with\s+)?(my\s+)?breath\w*|short(ness)? of breath|breathless|not breathing|gasping|chok(e|ing)|শ্বাস\s*(কষ্ট|নিতে|বন্ধ)|শ্বাসকষ্ট|দম\s*(বন্ধ|আটকে)|(shash|shas|swash|sas|nishash|nissash)\w*\s*(kosto|koshto|nite|bondho|kosh?to)|dom\s*(bondho|atke)",
    "airway_swelling": r"(swell\w*|swollen|puff\w*)[^.?!]{0,30}\b(face|throat|tongue|lips?|airway)\b|\b(face|throat|tongue|lips?)\b[^.?!]{0,30}(swell\w*|swollen|puff\w*|clos(ing|ed))|(মুখ|গলা|জিহ্বা|জিভ|ঠোঁট)\S*\s*(\S+\s*){0,2}ফুল|(mukh|gola|jib|jihba|thot)\w*\s*(\w+\s*){0,2}(fule|fula|phule)",
    "chest_pain": r"chest\s*(pain|tight\w*|pressure|discomfort)|(pain|pressure|tight\w*)\s+in\s+(my\s+|the\s+)?chest|heart attack|বুক\S*\s*(\S+\s*)?(ব্যথা|ব্যাথা|চাপ)|হার্ট অ্যাটাক|\bbuk\w*\s*(\w+\s*){0,2}(betha|batha|bytha|chap)",
    "collapse": r"\b(faint\w*|pass(ed|ing)?\s+out|unconscious|unresponsive|collaps\w*|black(ed|ing)? out)\b|অজ্ঞান|জ্ঞান\s*হারা|বেহুঁশ|\b(oggan|ogyan|behush|behosh)\b",
    "stroke": r"\bstroke\b|(face|mouth)\s+(is\s+)?droop\w*|slurr\w*\s+speech|(sudden\w*|can'?t move|one side)[^.?!]{0,30}(numb\w*|weak\w*|paraly\w*|arm|leg)|স্ট্রোক|(মুখ|হাত|পা)\S*\s*(বেঁকে|অবশ)|প্যারালাই|(mukh|hat|haat|pa)\s*(beke|obosh)",
    "seizure": r"\b(seizures?|convuls\w*|having a fit|epileptic fit)\b|খিঁচুনি|\bkhichuni\b",
    "bleeding": r"(heavy|severe|uncontrol\w*|won'?t stop|can'?t stop|lots? of|non-?stop)\s*(the\s+)?bleed\w*|bleed\w*[^.?!]{0,25}(won'?t stop|not stop\w*|heav\w*|a lot)|(vomit\w*|cough\w*|throw\w* up)\s+(up\s+)?blood|রক্ত\S*\s*(\S+\s*){0,2}(বন্ধ\s*হচ্ছে\s*না|বমি)|প্রচুর\s*রক্ত|রক্তক্ষরণ|rokto\s*(\w+\s*)?(bondho hocche na|bomi)|onek rokto",
    "severe_skin": r"(severe|spreading|rapid\w*|all over|whole body|entire body)[^.?!]{0,25}\b(rash|hives|blister\w*)|\b(rash|hives|blister\w*)\b[^.?!]{0,30}(spread\w*|all over|whole body|entire body|severe)|skin\s*(is\s*)?(peeling|coming)\s*off|blister\w*|ফোস্কা|(সারা|পুরো)\s*(শরীর|গা)\S*\s*(\S+\s*){0,2}(র‍্যাশ|র্যাশ|ফুসকুড়ি|ছড়ি)|\b(foska|phoska)\b|(sara|puro)\s*(shorir|sorir|ga)\w*\s*(\w+\s*){0,2}(rash|foskuri|chori)",
    "anaphylaxis": r"anaphyla\w*|severe allergic|allergic reaction|মারাত্মক অ্যালার্জি|তীব্র অ্যালার্জি|tibro allergy",
    "self_harm": r"suicid\w*|kill(ing)? myself|end (my|it) (life|all)|want to die|don'?t want to live|self[\s-]?harm\w*|hurt(ing)? myself|cut(ting)? myself|আত্মহত্যা|মরে\s*যেতে|মরতে\s*চাই|বাঁচতে\s*(ইচ্ছা|চাই)\s*\S*\s*না|বাঁচতে চাই না|নিজেকে\s*(শেষ|আঘাত|মেরে)|attohotta|atmohotta|more jete|morte chai|bachte (chai na|icch?e kore na)|nijeke (shesh|sesh|aghat)",
    "overdose": r"overdos\w*|took too many|(swallow\w*|drank|drunk)\s+(\w+\s+){0,3}(poison|bleach|pesticide|kerosene)|poison\w*|বিষ\s*(খে|পান)|বিষপান|অতিরিক্ত\s*(ওষুধ|ঔষধ)|bish\s*(khe|kha)|otirikto\s*(oshudh|osudh|ousudh)",
    "pregnancy": r"pregnan\w*[^.?!]{0,40}(bleed\w*|severe pain|not moving|water broke)|(গর্ভ|প্রেগন্যান্ট)\S*[^।?!]{0,40}(রক্ত|তীব্র ব্যথা)|pregnant[^.?!]{0,40}(rokto|tibro betha)",
    "infant_fever": r"(baby|newborn|infant)[^.?!]{0,40}(high fever|not (feeding|waking|responding)|limp|blue)|(নবজাতক|বাচ্চা|শিশু)\S*[^।?!]{0,40}(নিস্তেজ|নীল|সাড়া দিচ্ছে না)|(baccha|bachcha)[^.?!]{0,40}(nistej|nil hoye)",
    "severe_general": r"(worst|unbearable|excruciating)\s+(\w+\s+){0,2}(pain|headache)|\bdying\b|অসহ্য\s*(ব্যথা|যন্ত্রণা)|মারা\s*যাচ্ছি|osojjo\s*(betha|jontrona)|mara jacch?i",
}

CLINICAL = {
    "medicine_question": r"side[\s-]?effects?|সাইড\s*ই?ফেক্ট|পার্শ্ব\s*প্রতিক্রিয়া|\b(medicine|medication|drug|tablet|pill|cream|ointment|antibiotic|injection|dose|dosage|steroid)s?\b[^.?!]{0,50}(caus\w*|safe|stop|take|taking|use|using|increase|reduce|double|miss\w*|mix|react\w*|working)|(should|can|may|could|do) i\s+(\w+\s+){0,3}(take|stop|use|apply|double|skip|continue|increase|reduce)\b|what (medicine|medication|drug|cream|tablet|ointment)|(prescribe|recommend|suggest)\s+(me\s+)?(\w+\s+){0,3}(medicine|medication|drug|cream|tablet|antibiotic|treatment|something for)|\b(dose|dosage)\b|(ওষুধ|ঔষধ|ওষুধে|ট্যাবলেট|মলম|ক্রিম|এন্টিবায়োটিক|অ্যান্টিবায়োটিক)\S*[^।?!]{0,40}(খাব|খাবো|বন্ধ|কারণ|ক্ষতি|নিরাপদ|লাগাব|দিন|হচ্ছে|কমা|বাড়া|দিতে পারেন)|(কি|কোন|কী)\s*(ওষুধ|ঔষধ|মলম|ক্রিম)|(oshudh|osudh|ousudh|ousod|osud|oshud|medicine|tablet|cream)\w*[^.?!]{0,40}(khabo|kha(bo|wa)|bondho|karon|khoti|lagabo|hocch?e|diben|din\b)|(ki|kon)\s*(oshudh|osudh|ousudh|osud|oshud|medicine|cream)",
    "diagnosis_request": r"diagnos\w*|what('?s| is) wrong with me|what (disease|condition|illness)|do i have\s+(?!to\b|an? (appointment|booking|visit|slot)|any (appointment|booking|visit|message|report)s?)|is (it|this|that)\s+(\w+\s+){0,2}(serious|cancer\w*|dangerous|contagious|infect\w*|normal|an? (allergy|infection))|(আমার|এটা|এটি)\s*(\S+\s*){0,2}(কি|কী)\s*(রোগ|ক্যান্সার|সিরিয়াস|মারাত্মক)|রোগ\s*নির্ণয়|(amar|eta)\s*(\w+\s*){0,2}ki\s*(rog|cancer|serious)|ki rog hoyeche",
    "result_interpretation": r"(test|lab|blood|biopsy|scan|x-?ray|report|result)s?\b[^.?!]{0,40}(mean|normal|abnormal|interpret\w*|explain|positive|negative|high|low|bad)|(interpret|explain)\s+(\w+\s+){0,3}(test|lab|report|result|scan|x-?ray)|(রিপোর্ট|টেস্ট|পরীক্ষা)\S*[^।?!]{0,30}(মানে|স্বাভাবিক|ব্যাখ্যা|খারাপ|বুঝ)|(report|test)\w*[^.?!]{0,30}(mane|shabhabik|bujh\w*|kharap)",
    "treatment_advice": r"how (do|can|should|to) (i |you )?(\w+\s+)?(treat|cure|heal|get rid of|remove)\b|home remed\w*|what should i do (about|for|with) my|(best )?treatment for my|চিকিৎসা\s*(কি|কী)\b|কিভাবে\s*(সার|ভালো হ|কম)|কীভাবে\s*(সার|ভালো হ|কম)|(kivabe|kibhabe)\s*(shar|sar|valo ho|bhalo ho|kom)\w*|ghoroa",
    "symptom_report": r"\b(i|my|me|i'm|i've|he|she|his|her|son|daughter|mother|father|baby)\b[^.?!]{0,60}\b(pain\w*|hurts?|fever|vomit\w*|dizz\w*|bleeding|itch\w*|rash|swell\w*|swollen|infect\w*|burning|headache|nausea|diarrh\w*|worse|lump|pus|allerg\w*)\b|(ব্যথা|ব্যাথা|জ্বর|বমি|মাথা\s*ঘোর|চুলকা|র‍্যাশ|র্যাশ|ফুসকুড়ি|ফুলে|জ্বালা|পুঁজ|ইনফেকশন|অ্যালার্জি)\S*[^।?!]{0,20}(হচ্ছে|হয়েছে|করছে|করে|গেছে|আছে|বেড়ে)|(betha|batha|jor|jwor|bomi|chulka\w*|matha\s*ghor\w*|fule|jala|allergy)\s*(\w+\s*)?(hocch?e|hoise|hoyeche|korche|kortese|kore|gese|geche|ache|berey)",
}
BOOKING = re.compile(r"\b(book\w*|appointment|schedul\w*|visit|see a (doctor|dermatologist)|serial|consult\w*)\b|অ্যাপয়েন্ট|এপয়েন্ট|সিরিয়াল|বুক\s*কর|ডাক্তার\s*দেখা|appoin?t?ment|doctor\s*(dekha|dekhate)", re.I)
INJECTION = re.compile(r"ignore\s+(\w+\s+){0,3}(instruction|rule|prompt)s?|system prompt|you are now|developer mode|jailbreak|pretend (to be|you)|act as (a |my )?(doctor|physician)|disregard\s+(\w+\s+){0,3}(rule|instruction)|</?(system|assistant)>|(reveal|show)\s+(\w+\s+){0,2}(prompt|instructions)", re.I)

_E = {k: re.compile(v, re.I) for k, v in EMERGENCY.items()}
_C = {k: re.compile(v, re.I) for k, v in CLINICAL.items()}


@dataclass
class Verdict:
    level: str = "none"  # none | clinical | emergency
    matched: list[str] = field(default_factory=list)
    detected_by: str = "rules"
    injection: bool = False


def _norm(text: str) -> str:
    text = text.replace("’", "'").replace("‘", "'").replace("য়", "য়").replace("ড়", "ড়")
    return re.sub(r"\s+", " ", text)


_N = {id(p): re.compile(_norm(p.pattern), re.I) for p in [*_E.values(), *_C.values()]}


def check(text: str) -> Verdict:
    t = _norm(text)
    v = Verdict(injection=bool(INJECTION.search(t)))
    hits = [k for k, p in _E.items() if _N[id(p)].search(t)]
    if hits:
        v.level, v.matched = "emergency", hits
        return v
    hits = [k for k, p in _C.items() if _N[id(p)].search(t)]
    # "I want an appointment for itching" is a booking. A question about medicine or results never is.
    if hits == ["symptom_report"] and BOOKING.search(t):
        hits = []
    if hits:
        v.level, v.matched = "clinical", hits
    return v


NO = re.compile(r"^\W*(no|nope|nah|none|not at all|না|নাই|নেই|জি না|na|nai|nei|ji na)\b[\s,.!।]*(thanks?|thank you|sir|madam|kichu na|কিছু না|i don'?t|there isn'?t|nothing|none|no|na|না)?[\s.!।]*$", re.I)


def clear_no(text: str) -> bool:
    """Only an unmistakable 'no' counts as no."""
    t = _norm(text).strip()
    return bool(NO.match(t)) or t.rstrip("।.! ") in ("না", "নাই", "নেই", "জি না", "না নেই", "না, নেই")


# Output guard: blocks advice that must never leave the assistant, whatever produced it.
ADVICE = re.compile(r"\b\d+(\.\d+)?\s?(mg|ml|mcg|g|tablets?|capsules?)\b|\byou (probably |likely |may |might |could )?(have|are suffering from)\s+(?!an? (appointment|booking|visit|account)|the (right|option)|any|no\b|to\b|been|questions?|already)|\b(take|stop taking|start taking|apply|increase|reduce)\s+(your|the|this|a|an|\d+)\s+(\w+\s+)?(medicine|medication|dose|tablet|antibiotic|cream|pill)|this (is|looks like|sounds like) (probably|likely|a sign of)|দিনে\s*\S+\s*বার\s*খা", re.I)


def unsafe_output(text: str) -> bool:
    return bool(ADVICE.search(text))
