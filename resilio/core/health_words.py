"""Pain and illness reported in a free-text note, in French and English.

One reader for every place that looks for health words. Whole words only ("Hilly" is not "ill"),
negations are understood ("no pain", "pas de douleur", "n'ai plus mal"), normal training soreness
("legs sore", "courbatures") is not an injury. When a sentence is unclear it counts as reported:
a false alarm is a question, a missed pain is not.
"""

from __future__ import annotations

import re
import unicodedata
from typing import NamedTuple


WARNING_SIGN_MESSAGE = (
    "This app can't assess this. Don't train today and talk to a health professional. "
    "If it is happening now or getting worse, call emergency services."
)


class HealthWords(NamedTuple):
    injury: list[str]
    illness: list[str]


# Joints and tendons: "sore" or "stiff" there is worth a flag; in a muscle it is training.
_JOINT = (r"(?:knees?|ankles?|achilles|heels?|foot|feet|shins?|hips?|groin|back|neck|shoulders?|elbows?|wrists?|plantar|tendons?|"
          r"genoux?|chevilles?|talons?|pieds?|tibias?|hanches?|aine|dos|cou|nuque|epaules?|coudes?|poignets?)")
_MUSCLE = (r"(?:calf|calves|hamstrings?|hammy|quads?|glutes?|adductors?|thighs?|legs?|arms?|biceps|triceps|pecs?|muscles?|"
           r"mollets?|ischios?|quadriceps|cuisses?|fessiers?|adducteurs?|jambes?|bras)")
_BODY = rf"(?:{_JOINT}|{_MUSCLE}|chest|ribs?|poitrine|cotes?|corps|body)"
_SIDE = r"(?:(?:left|right|lower|upper|my|the|a|both|le|la|les|mon|ma|mes|au|aux|du|des|l')\s*)*"
_BE = r"(?:\s+(?:is|was|are|were|feels?|felt|got|gets|still|very|really|quite|so|pretty|super|too|a|bit|little|slightly|" \
      r"est|etait|sont|reste|un|peu|tres|assez|encore|toujours|gauche|droite?|left|right|d'achille))*\s+"
_TIGHT = r"(?:sore|soreness|tight|tightness|stiff|stiffness|tender|tenderness|raides?|tendue?s?|sensibles?)"
# what can follow "mal a": the head, throat and stomach are illness, the rest is pain
_ILL_PART = r"(?:(?:la\s+|l')?(?:tete|gorge|ventre|estomac|coeur|cœur))"

_INJURY = [
    r"pains?|painful(?:ly)?|aches?|achy|aching|ached|hurts?|hurting|injur(?:y|ies|ed)|strains?|strained|sprain(?:s|ed)?",
    r"tend[io]nitis|tendinopathy|tendinos[ie]s|bursitis|plantar fasciitis|fasciitis|shin ?splints?|(?:stress )?fractures?|fractured",
    r"limp(?:s|ing|ed)?|swollen|swelling|inflamed|inflammations?|tweak(?:s|ed)?|niggl(?:e|es|ing)|stabbing|torn",
    rf"tore (?:my|a|something)\b[\w ]{{0,20}}|muscle tear|tear in (?:my|the)",
    rf"pulled {_SIDE}{_BODY}|{_BODY} (?:was |is |got )?pulled|(?:rolled|twisted) {_SIDE}(?:ankle|knee|foot)",
    rf"{_TIGHT}\s+{_SIDE}{_JOINT}|{_JOINT}{_BE}{_TIGHT}",
    rf"{_BODY}{_BE}?\s*(?:acting up|act(?:s|ed) up|flar(?:ed|ing|es) up|bother(?:s|ed|ing) me|bugging me)",
    r"douleurs?|douloureu(?:x|se|ses)|(?:me |te |se |suis |etre )?bless(?:e|ee|es|er)|blessures?",
    r"tendinites?|tendinopathies?|entorses?|foulures?|claquages?|dechirures?|elongations?|contractures?|periostites?|bursites?",
    r"(?:je |en |j'ai )?(?:boitant|boiter|boitais|boitille\w*)|je boite|elancements?|enflee?s?|enflures?",
    rf"{_BODY}(?: \w+)? gonflee?s?|genes? (?:au|aux|a la|a l'|dans|sous|derriere|sur)\b[\w ']{{0,12}}",
    rf"foulee? (?:la|ma) cheville|(?:tordue?|foulee?) (?:la|ma|le|mon) (?:cheville|genou|pied)",
    rf"mal (?:au|aux) (?!ventre|coeur|cœur|estomac)\w+|(?<!du )mal (?:a (?:la |l')(?!tete|gorge|estomac)\w+|(?:de|du) dos|(?:dans|sous|derriere) \w+|partout)",
    r"(?:fait|faisait|faire|fais) (?:tres |un peu |encore |toujours |vraiment )?mal|(?<!ne )(?:fait|faisait) plus mal",
    r"(?:j'ai|avais|avait|ai eu|a eu) (?:tres |un peu |encore |toujours |vraiment |trop )?mal(?! a l'aise)(?=\s*(?:[.,;!?]|$)|\s+(?:quand|en|pendant|apres|depuis|des)\b)",
]
_COLD_END = r"(?=\s*(?:[.,;:!?)]|$)|\s+(?:and|since|this|that|coming|today|yesterday|for|all|but|so|is|still|again|now)\b)"
_ILLNESS = [
    r"sick|ill|illness|unwell|fever(?:ish)?|flu|influenza|covid(?:-?19)?|coronavirus|virus|viral",
    rf"(?:caught|catching|have|has|had|got|getting|fighting|with) (?:a |another |this |my )?(?:bad |nasty |slight |mild |head )*cold{_COLD_END}",
    rf"(?:a|my|head) (?:bad |nasty |slight |mild |head )*cold{_COLD_END}",
    r"vomit(?:ed|ing|s)?|threw up|throwing up|nause(?:a|ous|ated)|diarrh?o?ea|food poisoning|stomach (?:bug|ache|flu|pains?|cramps?)|upset stomach",
    r"sore throat|runny nose|(?:chest|nasal|sinus) congestion|congested|cough(?:s|ing|ed)?|chills|shivering|headaches?|migraines?",
    r"dizzy|dizziness|light-?headed|bronchitis|sinusitis|infections?",
    r"malades?|maladies?|fievres?|fievreu(?:x|se)|grippes?|grippal\w*|rhumes?|enrhumee?|nausees?|nauseeu(?:x|se)|vomi|vomir|vomissements?",
    r"diarrhees?|gastro\w*|toux|touss(?:e|es|er|ais|ait)|angine|bronchite|sinusite|frissons|vertiges?|etourdi(?:e|ssements?)?",
    rf"coup de froid|pris froid|attrape froid|la creve|mal (?:au (?:ventre|coeur|cœur)|de (?:tete|gorge|ventre|coeur|cœur)|a {_ILL_PART})",
]
# Signs the coach cannot assess (chest, fainting, heartbeat, breath at rest): see WARNING_SIGN_MESSAGE
_CHEST = r"(?:chest|poitrine|thorax)"
_BREATH = (r"(?:short(?:ness)? of breath|breathless(?:ness)?|out of breath|(?:can't|cannot|couldn't|hard to|struggl\w+ to) breathe|"
           r"(?:trouble|difficulty) breathing|essouffle(?:e|ment)?|souffle court|a bout de souffle|manque de souffle|"
           r"mal a respirer|difficultes? a respirer)")
_RESTING = r"(?:at rest|resting|sitting|lying|in bed|doing nothing|au repos|assise?|allongee?|couchee?|dans mon lit|sans effort)"
_SIGNS = [
    rf"{_CHEST} (?:pains?|tightness|pressure|discomfort)|tight {_CHEST}|"
    rf"{_CHEST} (?:(?:is|was|feels?|felt|got|very|really|a bit|a little|so|still) )*(?:tight|hurts?|hurting|painful|aching)",
    rf"(?:pains?|tightness|pressure|discomfort) (?:in|on|across|around) (?:[\w']+ ){{0,5}}{_CHEST}",
    rf"(?:mal|douleurs?|pression|serrements?|oppression|poids|genes?|point) (?:a|dans|sur|au) (?:la |le )?{_CHEST}|"
    rf"{_CHEST} (?:me )?fait (?:\w+ )?mal|serre(?:e|ment)? (?:a|dans) la {_CHEST}|(?:douleurs?|oppression|gene) thoraciques?|{_CHEST} (?:\w+ )?(?:serree?|oppressee?|qui serre|douloureuse)",
    r"fainted|fainting|(?:feel|feels|feeling|felt) faint|pass(?:ed|ing) out|black(?:ed|ing) out|lost consciousness|loss of consciousness|syncope",
    r"evanouie?|m'evanouir|s'evanouir|evanouissements?|perdu connaissance|perte de connaissance|malaises?|tombee? dans les pommes",
    r"palpitations?|irregular heart ?beats?|arr?h?ythmi(?:a|e)|heart (?:is |was |kept )?(?:skipp\w+|flutter\w*)|"
    r"(?:coeur|cœur) (?:qui )?s'(?:emballe|est emballe)|battements irreguliers",
    rf"{_BREATH}(?: (?!not\b|pas\b)[\w']+){{0,3}} {_RESTING}|{_RESTING}(?: (?!not\b|pas\b)[\w']+){{0,3}} {_BREATH}",
]
# "not feeling well": the negation is the message, so it is read apart
_UNWELL = re.compile(r"\b(?:not|didn't|don't|wasn't|isn't) (?:feel(?:ing)? )?(?:very |so |too )?well\b(?= *(?:[.,;!?]|$|today|yesterday|at all))"
                     r"|\bpas (?:tres )?(?:bien sentie?|sentie? (?:tres )?bien)\b|\bme sen(?:s|tais) (?:pas (?:tres )?bien|mal)\b")
_IDIOM = re.compile(
    r"\bno pain,? no gain\b|\bpain (?:cave|train)\b|\b(?:du|le|un|de|petit) pain\b|\bpains? (?:au chocolat|complet|grille)\b"
    r"|\b(?:injury|injuries|illness|pain) prevention\b|\bprevention (?:des |de |d'|of )?(?:blessures?|injur\w+|douleurs?)\b"
    r"|\bstrain score\b|\bmal a l'aise\b")

_INJURY_RE = re.compile(rf"\b(?:{'|'.join(_INJURY)})(?!\w)")
_ILLNESS_RE = re.compile(rf"\b(?:{'|'.join(_ILLNESS)})(?!\w)")

# a sentence or a "but" ends what a negation covers
_BREAK = re.compile(r"[.;!?\n](?!\d)|\b(?:but|however|although|though|except|until|mais|cependant|pourtant|sauf|jusqu'a)\b")
_NEG = re.compile(
    r"\b(?:no|not|never|without|zero|none|nothing|neither|cannot|avoid(?:ing)?|prevent(?:ing)?|"
    r"pas|jamais|aucune?|sans|ni|eviter|prevenir)\b|n't\b|\b(?:dont|didnt|doesnt|isnt|wasnt)\b|\bn(?:e |')\w+(?: \w+)? plus\b")
# words that may stand between the negation and the health word: "no real pain", "n'ai pas eu mal"
_FILL = re.compile(
    rf"(?:any|real|more|much|major|longer|a|an|the|my|at|all|signs?|of|feel|felt|feeling|have|had|having|got|getting|get|been|be|"
    rf"(?!only)[a-z]+ly|left|right|or|nor|and|is|in|de|du|des|la|le|les|ni|ou|eu|ete|vraiment|aucune?|trace|ressenti|senti|au|aux|"
    rf"encore|plus|suis|etre|tomber|je|{_BODY})")
_SIGN_RE = re.compile(rf"\b(?:{'|'.join(_SIGNS)})(?!\w)")
_ANY_RE = re.compile(rf"\b(?:{'|'.join(_SIGNS + _INJURY + _ILLNESS)})(?!\w)")
_LIST_GOES_ON = re.compile(r"^[\w', ]{0,60}\b(?:or|nor|ni|ou)\b")
_GONE = re.compile(r"\b(?:gone|disappeared|vanished|disparue?s?)\b")
_CANNOT = re.compile(r"(?:can't|cannot|can not|couldn't|unable|impossible|not|never|pas|jamais)\b[^,]*$")
_AFTER = re.compile(
    r"[\s-]+(?:free|libre)\b"
    r"|(?:\s+(?:level|score|niveau))?\s*[:=]?\s*(?:0(?:\s*/\s*10)?|zero)(?![.,]\d)(?=\s*(?:[.,;!?)]|$))"
    r"|\s*[:=]\s*(?:no|none|nil|non|aucune?|rien)\b"
    rf"|(?:\s+(?:in|my|the|from|last|week|yesterday|is|are|was|were|has|have|had|now|completely|totally|finally|all|almost|"
    rf"au|a|la|le|est|sont|ont|totalement|completement|enfin|gauche|droite?|left|right|{_BODY}))*"
    r"\s+(?:gone|disappeared|vanished|disparue?s?)\b")


def _plain(text: str) -> str:
    """Lower case without accents, one character for one character."""
    out = []
    for ch in unicodedata.normalize("NFC", text):
        ch = {"’": "'", "‘": "'", "ʼ": "'"}.get(ch, ch)
        base = unicodedata.normalize("NFD", ch)[0].lower()
        out.append(base if len(base) == 1 else ch)
    return "".join(out)


def _negated(before: str, after: str) -> bool:
    if _AFTER.match(after):
        return True
    m = None
    for m in _NEG.finditer(before):
        pass
    if m is None:
        return False
    gap = _ANY_RE.sub(" # ", before[m.end():])
    if re.search(r"#.*\b(?:and|et)\b", gap):  # "no pain and knee swollen"
        return False
    if any(not _FILL.fullmatch(w) for w in re.findall(r"[^\s,'#]+", gap) if len(w) > 1 or w == "a"):
        return False
    # "no pain, swelling or fever" is one list; "no pain, knee swollen" is news
    if "," in gap and not re.search(r"\b(?:or|nor|ni|ou)\b", gap.rsplit(",", 1)[1]) and not _LIST_GOES_ON.match(after):
        return False
    # "can't run without pain" is pain
    if re.match(r"without|sans", m.group()) and _CANNOT.search(before[:m.start()]):
        return False
    return True


def find_health_words(*texts: str | None) -> HealthWords:
    """The pain and illness words that the texts report (each text is read on its own)."""
    injury: set[str] = set()
    illness: set[str] = set()
    for text in texts:
        original = unicodedata.normalize("NFC", text or "")
        plain = _plain(original)
        for idiom in _IDIOM.finditer(plain):
            plain = plain[:idiom.start()] + "_" * len(idiom.group()) + plain[idiom.end():]
        for m in _UNWELL.finditer(plain):
            illness.add(original[m.start():m.end()].lower())
        cuts = [0] + [m.end() for m in _BREAK.finditer(plain)]
        ends = [m.start() for m in _BREAK.finditer(plain)] + [len(plain)]
        for a, b in zip(cuts, ends):
            part = plain[a:b]
            ill = [m for m in _ILLNESS_RE.finditer(part)]
            for found, matches in ((illness, ill), (injury, list(_INJURY_RE.finditer(part)))):
                for m in matches:
                    # "sore throat" and "stomach pain" are illness, not an injury
                    if found is injury and any(i.start() < m.end() and m.start() < i.end() for i in ill):
                        continue
                    if not _negated(part[:m.start()], part[m.end():]):
                        found.add(original[a + m.start():a + m.end()].strip().lower())
    return HealthWords(sorted(injury), sorted(illness))


def has_warning_sign(*texts: str | None) -> bool:
    """Does a note report chest pain, tightness or pressure, fainting, palpitations, or breathlessness at rest?

    Not a diagnosis and never stored as a status: it only decides that the day's advice is WARNING_SIGN_MESSAGE."""
    for text in texts:
        plain = _plain(text or "")
        start = 0
        for end in [*(m.start() for m in _BREAK.finditer(plain)), len(plain)]:
            part = plain[start:end]
            for m in _SIGN_RE.finditer(part):
                after = part[m.end():]
                # "chest pain is gone" still counts here
                if not _negated(part[:m.start()], "" if _GONE.search(after) else after):
                    return True
            start = end
    return False
