"""
Bebbisch.ch – Deterministic Basel Dialect Verifier, chrF Metrics & GRPO/RLVR Rewards.

100% parity Python port of:
  - src/lib/shared/dialectCheck.ts
  - src/lib/shared/evalMetrics.ts

Zero third-party dependencies (pure Python 3.10+ stdlib) so it can be imported directly
by Seq2SeqTrainer, TRL GRPOTrainer, and local ONNX evaluation scripts.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
import re
from typing import Callable, Iterable, Sequence

# Unicode letter boundaries equivalent to JS (?<![\p{L}]) ... (?![\p{L}])
_L = r"(?<![^\W\d_])"
_R = r"(?![^\W\d_])"


def _word_re(body: str, flags: int = re.IGNORECASE | re.UNICODE) -> re.Pattern[str]:
    return re.compile(f"{_L}(?:{body}){_R}", flags)


@dataclass(frozen=True)
class DialectViolation:
    rule_id: str
    found: str
    expected: str
    hint: str
    scope: str  # "both" | "traditional"


@dataclass(frozen=True)
class DialectCheckResult:
    ok: bool
    violations: list[DialectViolation]


@dataclass(frozen=True)
class _WordRule:
    rule_id: str
    pattern: re.Pattern[str]
    scope: str
    expected: Callable[[str], str]
    skip_if_source_matches: re.Pattern[str] | None = None


WORD_RULES: list[_WordRule] = [
    # --- Both styles: non-Basel (Zurich / Bern / generic Swiss German) forms ---
    _WordRule("forbid-noed", _word_re(r"nöd"), "both", lambda s: "nit" if s == "traditional" else "nid"),
    _WordRule("forbid-gaht", _word_re(r"gaht"), "both", lambda s: "goot" if s == "traditional" else "goht"),
    _WordRule("forbid-gah", _word_re(r"gah"), "both", lambda s: "goo" if s == "traditional" else "goh"),
    _WordRule("forbid-gahsch", _word_re(r"gahsch"), "both", lambda s: "goosch" if s == "traditional" else "gohsch"),
    _WordRule("forbid-stah", _word_re(r"stah"), "both", lambda s: "stoo" if s == "traditional" else "stoh"),
    _WordRule("forbid-staht", _word_re(r"staht"), "both", lambda s: "stoot" if s == "traditional" else "stoht"),
    _WordRule("forbid-stahsch", _word_re(r"stahsch"), "both", lambda s: "stoosch" if s == "traditional" else "stohsch"),
    _WordRule("forbid-haend", _word_re(r"händ"), "both", lambda _: "hän"),
    _WordRule("forbid-haesch", _word_re(r"häsch"), "both", lambda _: "hesch"),
    _WordRule("forbid-haet", _word_re(r"hät"), "both", lambda _: "het"),
    _WordRule(
        "forbid-saege",
        _word_re(r"säge"),
        "both",
        lambda s: "saage" if s == "traditional" else "sage",
        skip_if_source_matches=_word_re(r"säge(?:n)?"),
    ),
    _WordRule("forbid-mueend", _word_re(r"müend"), "both", lambda s: "mien" if s == "traditional" else "müen"),
    _WordRule("forbid-waend", _word_re(r"wänd"), "both", lambda _: "wän"),
    _WordRule("forbid-choend", _word_re(r"chönd"), "both", lambda s: "kenne" if s == "traditional" else "chönne"),
    _WordRule("forbid-goend", _word_re(r"gönd"), "both", lambda s: "geen" if s == "traditional" else "gön"),
    _WordRule("forbid-stoend", _word_re(r"stönd"), "both", lambda s: "steen" if s == "traditional" else "stöhn"),
    _WordRule("forbid-tueend", _word_re(r"tüend"), "both", lambda s: "dien" if s == "traditional" else "tüen"),
    # --- Traditional Baseldytsch only ---
    _WordRule("trad-kei", _word_re(r"kei"), "traditional", lambda _: "kai"),
    _WordRule("trad-keis", _word_re(r"keis"), "traditional", lambda _: "kais"),
    _WordRule("trad-keini", _word_re(r"kein[ei]"), "traditional", lambda _: "kaini"),
    _WordRule("trad-cha", _word_re(r"cha"), "traditional", lambda _: "kaa"),
    _WordRule("trad-chasch", _word_re(r"chasch"), "traditional", lambda _: "kasch"),
    _WordRule("trad-choenne", _word_re(r"chönne"), "traditional", lambda _: "kenne"),
    _WordRule("trad-choennt", _word_re(r"chönnt(?:e|et|i)?"), "traditional", lambda _: "kennt"),
    _WordRule("trad-cho", _word_re(r"(?:be|zrugg|mit|verbi|heim?)?cho"), "traditional", lambda _: "koo"),
    _WordRule("trad-chunsch", _word_re(r"chunsch"), "traditional", lambda _: "kunnsch"),
    _WordRule("trad-chunnt", _word_re(r"chunnt"), "traditional", lambda _: "kunnt"),
    _WordRule("trad-chumm", _word_re(r"chumm"), "traditional", lambda _: "kumm"),
    _WordRule("trad-choemme", _word_re(r"chömme"), "traditional", lambda _: "kemme"),
    _WordRule("trad-k-chind", _word_re(r"chind(?:er|li)?"), "traditional", lambda _: "Kind / Kinder"),
    _WordRule("trad-k-chueche", _word_re(r"ch(?:ueche|üechli)"), "traditional", lambda _: "Kueche"),
    _WordRule("trad-k-chaufe", _word_re(r"g?chauf(?:e|t|sch)?"), "traditional", lambda _: "kaufe / kauft"),
    _WordRule("trad-k-chuchi", _word_re(r"chuchi"), "traditional", lambda _: "Kuchi"),
    _WordRule("trad-k-chaeaes", _word_re(r"chää?s"), "traditional", lambda _: "Kääs"),
    _WordRule("trad-k-chopf", _word_re(r"chopf"), "traditional", lambda _: "Kopf"),
    _WordRule("trad-k-chaeller", _word_re(r"chäller"), "traditional", lambda _: "Käller"),
    _WordRule("trad-k-chalt", _word_re(r"chalt(?:i|e)?"), "traditional", lambda _: "kalt"),
    _WordRule("trad-k-choche", _word_re(r"choch(?:e|t|sch)?"), "traditional", lambda _: "koche"),
]

BS_TO_DE_UNTRANSLATED_RULES: list[tuple[str, re.Pattern[str], str]] = [
    ("bs2de-velo", _word_re(r"vee?lo"), "Fahrrad"),
    ("bs2de-dram", _word_re(r"dram"), "Strassenbahn"),
    ("bs2de-billett", _word_re(r"billett"), "Fahrkarte"),
    ("bs2de-trottoir", _word_re(r"trottoir"), "Gehsteig / Bürgersteig"),
    ("bs2de-zmittag", _word_re(r"zmi(?:tt|dd)aa?g"), "Mittagessen"),
    ("bs2de-znacht", _word_re(r"znacht"), "Abendessen"),
    ("bs2de-zmorge", _word_re(r"zmorge"), "Frühstück"),
    ("bs2de-glace", _word_re(r"glace"), "Eis"),
    ("bs2de-sackmesser", _word_re(r"sackmesser"), "Taschenmesser"),
    ("bs2de-haerdoepfel", _word_re(r"hää?rd[öe]pfel"), "Kartoffeln"),
    ("bs2de-anke", _word_re(r"an(?:ke|gge)"), "Butter"),
    ("bs2de-baarabli", _word_re(r"baaräbli"), "Regenschirm"),
    ("bs2de-ghueder", _word_re(r"gh(?:ü|y|i)der"), "Abfall"),
    ("bs2de-guesel", _word_re(r"güsel"), "Abfall"),
    ("bs2de-poschte", _word_re(r"poschte"), "einkaufen"),
    ("bs2de-luege", _word_re(r"lueg(?:e|t|sch)?"), "schauen"),
    ("bs2de-briegge", _word_re(r"briegg(?:e|t|sch)?"), "weinen"),
    ("bs2de-gaern", _word_re(r"gää?rn"), "gerne"),
    ("bs2de-isch", _word_re(r"isch"), "ist"),
    ("bs2de-nid-nit", _word_re(r"nid|nit|nöd"), "nicht"),
    ("bs2de-nuet-nyt", _word_re(r"nüt|nyt"), "nichts"),
    ("bs2de-haen", _word_re(r"händ?"), "haben"),
    ("bs2de-hesch", _word_re(r"h[eä]sch"), "hast"),
    ("bs2de-bisch", _word_re(r"bisch"), "bist"),
    ("bs2de-goht", _word_re(r"goht|goot"), "geht"),
    ("bs2de-eppis", _word_re(r"eppis|öppis|öbbis"), "etwas"),
    ("bs2de-epper", _word_re(r"epper|öpper"), "jemand"),
    ("bs2de-numme", _word_re(r"numme"), "nur"),
    ("bs2de-hyt", _word_re(r"h[yü]t"), "heute"),
    ("bs2de-geschter", _word_re(r"geschter"), "gestern"),
    ("bs2de-ych", _word_re(r"ych"), "ich"),
    ("bs2de-myr", _word_re(r"myr"), "wir"),
]

_RE_YCH = _word_re(r"ych")
_RE_ICH = _word_re(r"ich")
_RE_GEGEBEN = _word_re(r"gegeben")
_RE_GEGEN = _word_re(r"gegen")
_RE_GAEGE = _word_re(r"gää?ge")
_RE_SIND = _word_re(r"sind")
_RE_GEGANGEN = _word_re(r"gegangen")
_RE_HAEN = _word_re(r"hän")
_RE_GANGE = _word_re(r"g?gange")
_RE_WIR_GEHEN = _word_re(r"wir\s+gehen")
_RE_BARE_GO = re.compile(f"{_L}(m[iy]r\\s+goo?h?){_R}", re.IGNORECASE | re.UNICODE)
_RE_RIEHEN = _word_re(r"Riehen")
_RE_RIEH = _word_re(r"Rieh")
_RE_STUECK = _word_re(r"Stück")
_RE_STUGG = _word_re(r"St(?:ugg|uck)")


def check_dialect_output(output: str, style: str, source_text: str = "") -> DialectCheckResult:
    """Checks a DE -> BS translation output against Basel German rules."""
    text = output.strip()
    if not text:
        return DialectCheckResult(ok=True, violations=[])

    violations: list[DialectViolation] = []
    seen_keys: set[str] = set()
    src = source_text.strip()

    def add(v: DialectViolation) -> None:
        key = f"{v.rule_id}:{v.found.lower()}"
        if key not in seen_keys:
            seen_keys.add(key)
            violations.append(v)

    for rule in WORD_RULES:
        if rule.scope == "traditional" and style != "traditional":
            continue
        if rule.skip_if_source_matches and src and rule.skip_if_source_matches.search(src):
            continue
        m = rule.pattern.search(text)
        if m:
            found = m.group(0)
            exp = rule.expected(style)
            add(
                DialectViolation(
                    rule_id=rule.rule_id,
                    found=found,
                    expected=exp,
                    hint=f"Verwende «{exp}» statt «{found}»",
                    scope=rule.scope,
                )
            )

    # Traditional pronoun consistency: flag mixed «ych» + «ich»
    if style == "traditional" and _RE_YCH.search(text):
        ich_m = _RE_ICH.search(text)
        if ich_m:
            add(
                DialectViolation(
                    rule_id="trad-mixed-ych-ich",
                    found=ich_m.group(0),
                    expected="ych",
                    hint=f"Verwende durchgehend «ych» statt «{ich_m.group(0)}»",
                    scope="traditional",
                )
            )

    # Context-aware traps
    if src:
        if _RE_GEGEBEN.search(src) and not _RE_GEGEN.search(src):
            m = _RE_GAEGE.search(text)
            if m:
                exp = "gää" if style == "traditional" else "gäh"
                add(
                    DialectViolation(
                        rule_id="ctx-gegeben-gaege",
                        found=m.group(0),
                        expected=exp,
                        hint=f"Verwende «{exp}» (Partizip von geben) statt «{m.group(0)}»",
                        scope="both",
                    )
                )

        if (
            _RE_SIND.search(src)
            and _RE_GEGANGEN.search(src)
            and _RE_HAEN.search(text)
            and _RE_GANGE.search(text)
        ):
            add(
                DialectViolation(
                    rule_id="ctx-perfekt-sein-gange",
                    found="hän … gange",
                    expected="sinn … gange",
                    hint="Verwende «sinn … gange» statt «hän … gange» (Perfekt mit «sein»)",
                    scope="both",
                )
            )

        if _RE_WIR_GEHEN.search(src):
            m = _RE_BARE_GO.search(text)
            if m:
                exp = "myr geen" if style == "traditional" else "mir gön"
                add(
                    DialectViolation(
                        rule_id="ctx-wir-gehen",
                        found=m.group(1),
                        expected=exp,
                        hint=f"Verwende «{exp}» statt «{m.group(1)}»",
                        scope="both",
                    )
                )

        if _RE_RIEHEN.search(src):
            m = _RE_RIEH.search(text)
            if m:
                add(
                    DialectViolation(
                        rule_id="ctx-riehen",
                        found=m.group(0),
                        expected="Rieche",
                        hint=f"Verwende «Rieche» statt «{m.group(0)}»",
                        scope="both",
                    )
                )

        if style == "traditional" and _RE_STUECK.search(src):
            m = _RE_STUGG.search(text)
            if m:
                add(
                    DialectViolation(
                        rule_id="trad-stueck-stigg",
                        found=m.group(0),
                        expected="Stigg",
                        hint=f"Verwende «Stigg» statt «{m.group(0)}»",
                        scope="traditional",
                    )
                )

    return DialectCheckResult(ok=len(violations) == 0, violations=violations)


def check_bs_to_de_output(output: str, swiss: bool = False) -> DialectCheckResult:
    """Checks a BS -> DE output for untranslated Basel dialect words or Helvetisms."""
    text = output.strip()
    if not text:
        return DialectCheckResult(ok=True, violations=[])

    violations: list[DialectViolation] = []
    seen_keys: set[str] = set()

    for rule_id, pattern, expected in BS_TO_DE_UNTRANSLATED_RULES:
        m = pattern.search(text)
        if m:
            found = m.group(0)
            if swiss and found.lower() in {"velo", "trottoir", "billett", "sackmesser", "glace"}:
                continue
            key = f"{rule_id}:{found.lower()}"
            if key not in seen_keys:
                seen_keys.add(key)
                violations.append(
                    DialectViolation(
                        rule_id=rule_id,
                        found=found,
                        expected=expected,
                        hint=f"Übersetze «{found}» ins Hochdeutsche: verwende «{expected}» statt «{found}»",
                        scope="both",
                    )
                )

    return DialectCheckResult(ok=len(violations) == 0, violations=violations)


_NORM_PUNCT_RE = re.compile(r'[.,!?;:"\'„“‚‘()[\]«»]')


def normalize_for_exact_match(text: str) -> str:
    return re.sub(r"\s+", " ", _NORM_PUNCT_RE.sub("", text.lower())).strip()


def is_exact_match(hypothesis: str, references: Sequence[str]) -> bool:
    norm_hyp = normalize_for_exact_match(hypothesis)
    if not norm_hyp:
        return False
    return any(normalize_for_exact_match(ref) == norm_hyp for ref in references)


def _char_ngrams(text: str, n: int) -> Counter[str]:
    if len(text) < n:
        return Counter()
    return Counter(text[i : i + n] for i in range(len(text) - n + 1))


def compute_chrf(hypothesis: str, reference: str, max_order: int = 6, beta: float = 2.0) -> float:
    """Character n-gram F-score (Popović 2015) on 0..100 scale, matching evalMetrics.ts."""
    hyp = re.sub(r"\s+", "", hypothesis).strip()
    ref = re.sub(r"\s+", "", reference).strip()

    if not hyp and not ref:
        return 100.0
    if not hyp or not ref:
        return 0.0

    total_p = 0.0
    total_r = 0.0
    effective_orders = 0

    for n in range(1, max_order + 1):
        hyp_grams = _char_ngrams(hyp, n)
        ref_grams = _char_ngrams(ref, n)
        hyp_total = sum(hyp_grams.values())
        ref_total = sum(ref_grams.values())
        if hyp_total == 0 and ref_total == 0:
            continue

        overlap = sum(min(cnt, ref_grams[gram]) for gram, cnt in hyp_grams.items() if gram in ref_grams)
        total_p += overlap / hyp_total if hyp_total > 0 else 0.0
        total_r += overlap / ref_total if ref_total > 0 else 0.0
        effective_orders += 1

    if effective_orders == 0:
        return 0.0
    avg_p = total_p / effective_orders
    avg_r = total_r / effective_orders
    if avg_p == 0.0 and avg_r == 0.0:
        return 0.0

    beta_sq = beta * beta
    score = ((1.0 + beta_sq) * avg_p * avg_r) / (beta_sq * avg_p + avg_r)
    return round(score * 100.0, 2)


def best_chrf(hypothesis: str, references: Sequence[str], max_order: int = 6, beta: float = 2.0) -> float:
    clean_refs = [r.strip() for r in references if r and r.strip()]
    if not clean_refs:
        return 0.0
    return max(compute_chrf(hypothesis, ref, max_order=max_order, beta=beta) for ref in clean_refs)


_CHATTER_RE = re.compile(
    r"(?:<think>|```|^\s*(?:übersetzung|translation|baseldütsch|baseldytsch|hochdeutsch)\s*:)",
    re.IGNORECASE,
)


def compute_translation_reward(
    hypothesis: str,
    source_text: str,
    direction: str,
    style: str,
    references: Sequence[str],
) -> float:
    """
    Composite verifiable reward in [-1.0, 1.0] for GRPO / RLVR training:
      - Reference fidelity via chrF (weight 0.55)
      - Deterministic dialect / High German purity via dialectCheck rules (weight 0.30, -0.25/violation)
      - Clean single-line formatting & plausible length ratio (weight 0.15)
    """
    hyp = hypothesis.strip()
    if not hyp:
        return -1.0

    # 1. Reference fidelity (0..0.55)
    chrf_norm = best_chrf(hyp, references) / 100.0
    fidelity_reward = 0.55 * chrf_norm

    # 2. Verifiable linguistic purity (+0.30 if 0 violations, strong penalty per violation)
    check = (
        check_dialect_output(hyp, style, source_text)
        if direction == "de-to-bs"
        else check_bs_to_de_output(hyp, swiss=True)
    )
    if check.ok:
        purity_reward = 0.30
    else:
        purity_reward = max(-0.80, -0.25 * len(check.violations))

    # 3. Clean translation output (no chatter, no <think>, no Swiss «ß» in BS->DE, sensible length)
    format_reward = 0.15
    if "\n" in hyp or _CHATTER_RE.search(hyp):
        format_reward -= 0.20
    if direction == "bs-to-de" and "ß" in hyp:
        format_reward -= 0.08
    if len(source_text.strip()) >= 10:
        ratio = len(hyp) / max(1, len(source_text.strip()))
        if ratio < 0.45 or ratio > 2.0:
            format_reward -= 0.25

    total = fidelity_reward + purity_reward + format_reward
    return round(max(-1.0, min(1.0, total)), 4)


def grpo_reward_func(
    completions: Iterable[str | list[dict[str, str]]],
    sourceText: Sequence[str],
    direction: Sequence[str],
    style: Sequence[str],
    references: Sequence[Sequence[str]],
    **_: object,
) -> list[float]:
    """
    Drop-in TRL GRPOTrainer reward function using Bebbisch.ch's verifiable linguistic checks.
    Supports both raw string completions and chat-message list completions.
    """
    rewards: list[float] = []
    for comp, src, dir_, st, refs in zip(completions, sourceText, direction, style, references):
        if isinstance(comp, list) and comp:
            text = str(comp[-1].get("content", ""))
        else:
            text = str(comp)
        rewards.append(compute_translation_reward(text, src, dir_, st, refs))
    return rewards
