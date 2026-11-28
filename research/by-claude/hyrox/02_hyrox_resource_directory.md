# HYROX — expert and professional resource directory

Purpose: the HYROX equivalent of the running book list (Daniels, Pfitzinger, Fitzgerald, FIRST).
Each entry says **what it is, why it is legitimate, what to extract for Resilio+**, and any caveats.
Checked on 2026-11-28. Tiers as in `01_hyrox_coaching_reference.md` (A = peer-reviewed
HYROX-specific … E = lore).

**Bottom line:** there is no HYROX book of the standing of *Daniels' Running Formula* yet. The
authoritative "canon" today is (1) the official rulebook, (2) about ten peer-reviewed HYROX papers
from 2025–2026, (3) established concurrent-training, endurance and nutrition science, and (4) a
handful of credentialed practitioner sources (HYROX Academy faculty, ENDUROX, Fast Talk Labs,
Matt Fitzgerald). The HYROX-specific books on Amazon are mostly self-published and should not be
ingested as primary sources.

---

## 1. Official governance (must-have, re-check every season)

| Resource | Where | Use in Resilio+ |
|---|---|---|
| **HYROX Rulebooks 26/27** (Singles, Doubles, Relay; Adaptive is a separate rulebook) | maintain.hyrox.com/rulebooks/ (e.g. `HYROX_RulebookSingles_EN.pdf`) | Loads, movement standards, penalties, damper preset 6, nutrition rules. Source of truth for any weights table in code. Updated each June. |
| **HYROX Physical Fitness Test (PFT)** | hyrox.com regional sites; HYROX APAC help centre | Entry test plus official division guidance by PFT time. |
| **Official results** | results.hyrox.com (mika:timing) | Athlete's own splits for limiter diagnosis. See the data caveat in §7. |
| **HYROX Academy (HYROX365)** | hyrox365.com/academy | Foundation course ($49 at last check), **Level 1 "Creating Athletes"** (8 modules, ~60–75 h; approved for NSCA continuing education), **Level 2 "Mastering Performance"** (10 modules). Faculty includes Chris Hinshaw (aerobic capacity), Dr Phil Graham-Smith (biomechanics), Fredrik Zillén (running technique), Eike Zywitz (nutrition), Dr Adam Storey and others. → The most coherent "official methodology". Worth buying Level 1 to distil it as you did with the running books (respect the course's copyright: extract principles, not text). |
| **HYROX Sports Science Advisory Council** | via HYROX365 Academy | Signals which academics are working on HYROX (e.g. Graham-Smith, Storey, Rowland). Watch for their papers. |

## 2. Peer-reviewed HYROX research (tier A) — read in this order

| # | Reference | What it gives | Caveats |
|---|---|---|---|
| 1 | **Brandt T, Ebel C, Lebahn C, Schmidt A (2025).** Acute physiological responses and performance determinants in Hyrox©. *Front Physiol* 16:1519240. doi:10.3389/fphys.2025.1519240 (open access) | First lab study: heart rate, lactate and RPE per segment; VO2max, endurance volume and body fat correlate with time; strength measures do not | n = 11 (3 women), simulated race on a treadmill, non-official sled; small internal inconsistencies (e.g. "> 60 %" running vs 59 % computed) |
| 2 | **Rappelt L, Wiedenmann T, Held S, Heinke L, Micke F, Wicker P, Donath L (2026).** Longitudinal performance development in PRO and ELITE HYROX competitions across the first seven seasons. *Front Physiol* 17:1847569. doi:10.3389/fphys.2026.1847569 (open access, PMC13409289) | ~39 k Pro + Elite results; elite benchmarks per station; running ≈ 50 % of time; where the gains came from | Pacing not analysable (Roxzone distances varied before 2024/25) |
| 3 | **Gutiérrez-Hellín J, … Del Coso J (2026).** Performance Trends and Pacing Evolution in Elite HYROX©: Top 50 PRO Men 2018–2024. *Applied Sciences* 16(13):6674 | −20.8 % total time; station-by-station gains; Run 8 improved most; more even split profiles | Men only; time data only |
| 4 | **Gutiérrez-Hellín J, … Del Coso J (2026).** Relative Running Intensity and Pacing During an Official HYROX PRO MEN Competition: The HYScience Study. *Int J Sports Physiol Perform* (PubMed 42697540) | Lab VT2 / vVO2max + real race: runs at ~84 % VT2 speed; speed per run; Roxzone speed | Pro men only, n = 24 |
| 5 | **Davids C (2026).** A Performance Analysis of HYROX: A Review of the Physiologic, Mechanical, and Technical Demands. *Strength Cond J* 48(1):88–100. doi:10.1519/SSC.0000000000000913 | NSCA practitioner review: aerobic capacity, anaerobic power, local muscular endurance, strength; programming (HIIT, circuits, BFR) | Narrative review; behind a paywall (get via an ÉTS library account) |
| 6 | **Fernández-Navarrete I et al. (2026).** "Where am I struggling? Detailed benchmarks for every workout and category in Hyrox© competition." *J Sports Med Phys Fitness* | Percentile benchmarks for every station by sex/division (186 k results) | Get the full text before coding percentile tables |
| 7 | **Villarroel López P, Agudo-Ortega A, Juárez Santos-García D (2025).** Characterization of the Profile of Hyrox© Athletes. *Applied Sciences* 15(21):11693 | Training habits (≈ 5.5 days/week), recovery habits (> 40 % have no protocol), sleep | Survey, n = 80 |
| 8 | **Rios M, Pyne DB (2025).** Integrative Physiological Strategies for Monitoring Demands in Functional Fitness. *Sports* 13(11):381. doi:10.3390/sports13110381 | Monitoring framework for CrossFit/HYROX: session RPE, heart rate, HRV, lactate, neuromuscular fatigue; low-cost vs lab tools | Framework, not trial data |
| 9 | Scoping review: *High Intensity Functional Training in Hybrid Competitions: A Scoping Review of Performance Models and Physiological Adaptations* (2025, PMC12550923) | Context: HIFT physiology beyond HYROX | Broad |

Preprints and not-yet-verified items (tier A once published; read with care):
- **Tibana RA, Rios MJ, Dominski F, Prestes J (2026).** *Hyrox®: Current Evidence on Physiology,
  Psychology and Performance Determinants.* Preprints.org 202607.1912. Best single overview of the
  evidence; lists 8 original studies; recommendations; limitations.
- **Ketzer C, … Zyskowski M (2026).** *Injury epidemiology in HYROX athletes: an international
  cross-sectional survey.* medRxiv 10.64898/2026.08.09.26359590. ~50 % 12-month prevalence; knee
  and tendons; HYROX-specific frequency OR 1.61.
- **Williams S (2026).** Dataset: *Prevalence, Burden and Risk Markers of Health Problems in HYROX
  Athletes: A 12-Week Prospective Cohort Study* (University of Bath, doi:10.15125/BATH-01699). 89
  athletes, OSTRC-H2. Watch for the paper.
- **TUM (Technical University of Munich) prospective injury study** — recruiting 500–1,000 athletes.
- **Station-to-run transition analysis** (2026; 13,618 results, 95,326 transitions). Seen as an
  abstract attached to a ResearchGate listing; authors and journal not confirmed. Verify before
  citing in production.
- **Schwalm et al. (2026)** — case study of a HYROX world champion (gait after lunges).
- **"Applying the 80/20 Training Principle to HYROX"** — critical narrative review (Sept 2026).
  Directly relevant to intensity distribution; get the full text.
- **Buoite Stella et al. (2026)** — sleep after resistance vs endurance sessions, 8 athletes.

## 3. Peer-reviewed foundations that transfer directly (tier B)

| Topic | Reference | Extract |
|---|---|---|
| Concurrent training | **Schumann M et al. (2022)** Compatibility of concurrent aerobic and strength training for skeletal muscle size and function. *Sports Med* 52:601–612 | No interference with max strength or hypertrophy; explosive strength blunted, especially in the same session; ≥ 3 h separation |
| Concurrent training | **Lundberg TR et al. (2022)** Effects of concurrent training on muscle fibre hypertrophy. *Sports Med* 52:2391–2403 | Small negative effect on fibre hypertrophy |
| Concurrent training (book) | **Schumann M, Rønnestad BR (eds) (2019).** *Concurrent Aerobic and Strength Training: Scientific Basics and Practical Applications.* Springer. ISBN 978-3-319-75546-5 | **The** reference book for the hybrid side: interference mechanisms, sequencing, recovery, nutrition, sex differences, strength for endurance athletes. The best candidate for a `docs/training_books/` summary. |
| Strength for runners | **Blagrove R, Howatson G, Hayes P (2018).** *Sports Med* 48:1117–1149 | 2–3 strength sessions/wk; running economy +2–8 % |
| Strength for runners | **Llanos-Lagos C et al. (2024)** Strength training and running economy at different speeds (meta-analysis). *Sports Med*, doi:10.1007/s40279-023-01978-y | High-load (≥ 80 % 1RM), plyometric and combined methods work; submaximal/isometric do not (author list from memory, verify) |
| Acute interference | **Palmer CD, Sleivert GG (2001)** Running economy is impaired following a single bout of resistance exercise | Running economy is worse for up to 8 h after lifting (author attribution from memory, verify) |
| Taper | **Bosquet L et al. (2007)** Effects of tapering on performance: a meta-analysis. *MSSE* 39:1358–1365 | 2 weeks, volume −41–60 % exponential, intensity and frequency kept |
| Fuelling | **Burke LM et al. (2011)** Carbohydrates for training and competition. *J Sports Sci* 29 Suppl 1 | ~1 h events: small amounts or mouth rinse; 30–60 g/h longer |
| Fuelling | **Jeukendrup A (2014)** A step towards personalized sports nutrition. *Sports Med* 44 Suppl 1 | Duration-scaled carbohydrate intake |
| Supplements | **ISSN position stands**: beta-alanine (Trexler 2015), sodium bicarbonate (Grgic 2021), caffeine (Guest 2021) | Doses and the effort durations they help |
| Intensity distribution | Seiler's TID work, already in Resilio via Fitzgerald; recent overview: Sun Q et al. (2025) *Front Physiol* doi:10.3389/fphys.2025.1657892 | Polarised vs pyramidal vs threshold models |

## 4. Books (ranked by value for Resilio+)

1. **Schumann & Rønnestad (2019), *Concurrent Aerobic and Strength Training*** (Springer) — see
   above. Scientific, multi-author, the backbone for HYROX interference rules.
2. **Paul Laursen & Martin Buchheit, *Science and Application of High-Intensity Interval Training*
   (Human Kinetics, 2019)** — the standard HIIT programming text; useful for station intervals,
   work:rest design and compromised-run sessions. (My recommendation; not HYROX-specific.)
3. **Alex Viada, *The Hybrid Athlete* (Juggernaut, 2015)** — the first popular hybrid
   strength + endurance programming book; practical rules for scheduling. Older and practitioner
   level. (My recommendation; check the edition.)
4. Already in the repo and still valid for HYROX running: **Daniels** (VDOT paces), **Fitzgerald
   *80/20*** (Fitzgerald now writes about HYROX directly, see §5), **Israetel's volume landmarks**.
5. HYROX-specific books seen on Amazon in 2024–2026 — e.g. *Hyrox Training Mastery* (Harper & Reed),
   *HYROX Playbook* (Brown, 2025), *HYROX to Succeed*, *Professional HYROX Coach* (Artaza, 2026),
   *HYROX Training for Beginners* (Gaur). **Not recommended as primary sources**: self-published,
   with no named credentials or reviewed method, and several read like mass-produced series. If one
   is used, check every claim against tiers A–C.

## 5. Practitioner experts (tier C) — the "coaches' canon"

| Who | Credentials | Where | Extract |
|---|---|---|---|
| **Dr Dan Plews & Dr Adam Storey — ENDUROX** | Plews: exercise physiologist, Ironman age-group record holder. Storey: S&C scientist who worked with Olympic athletes and sits on the HYROX Sports Science Advisory Council. Platform partnered with HYROX | endurox.co; *The ENDUROX Podcast* (episodes on tempo running, VO2max, tapering, force-velocity profiling, strength for HYROX, Doubles); Triathlon Magazine Canada feature | The 4-level training hierarchy; long run ≤ ~90 min; 2–3 station sessions per week in a build; taper −40–60 % |
| **Siren Seiler-Viken** | Athlete, coach, co-author of a 2025 *Scientific Reports* paper on intensity zones | Fast Talk Labs: "Performance Determinants of Hyrox Competition"; Athletica blog "The Hybrid Engine" (Feb 2026) | ~69 % of record-holder race time is endurance work; archetype rule; base week; FTL race-specific session; +20–30 s/km rule |
| **Matt Fitzgerald** | Author of *80/20 Running* (already in the repo), coach | TrainingPeaks: "Why a HYROX race is an endurance competition" | 80/20 applied to HYROX; running ≈ 50 % of training time; beginner and advanced weekly structures |
| **Chris Hinshaw** | Endurance coach and former professional triathlete, known for aerobic-capacity work with mixed-modal athletes; teaches the HYROX Academy L1 module "HYROX engine" | HYROX Academy; his "Aerobic Capacity" courses | Lactate/engine protocols for mixed-modal athletes |
| **Fredrik Zillén** | Running-technique specialist, HYROX Academy faculty | Academy; Rox Lyfe podcast episode | Running technique under fatigue |
| **Dr Phil Graham-Smith** | Biomechanist, HYROX Academy and Science Council | Academy L1/L2 | Biomechanics, injury prevention |
| **Gommaar D'Hulst — WOD-Science** | Exercise physiologist (PhD); YouTube channel on CrossFit/HYROX physiology | youtube.com/@wodscience | Running economy after functional work; CrossFit vs HYROX demands. (Gemini wrote "wod-science.com"; the established channel is YouTube.) |
| **Tiago Lousa** | Coach of Alexander Rončević (world champion) | Red Bull interview | Elite case (method detail is thin) |
| **MKL Training (Massimo Köstl-Lenz)** | Coach; ran a portable-VO2 race simulation with Rončević | vo2master.com case study | Elite metabolic profile: lactate 1–5 mmol/L, < 75 % VO2max |
| **Ralf Iwan** | HYROX Academy leadership (describes building the Academy pathway in a Red Bull interview) | Red Bull interview; HYROX 365 Coaching Summit | Phase-based coaching, the coach-education pathway |
| **Greg Williams — Rox Lyfe** | HYROX competitor, coach and commentator | roxlyfe.com; *Rox Lyfe – The HYROX Podcast* (guests include Zillén, Bayens, Steve Magness, Brad Stulberg, Elite 15 athletes, sport psychologists) | Broadest practitioner archive: race reviews, rule changes, rankings |

Not verified (Gemini listed them; I could not confirm they exist as described): the "RMR Training
Podcast" (Rich Ryan / Meg Jacoby / Ryan Kent) and a "Hyrox Coaching Podcast" hosted by Chris
Bayens & Aaron Woodman. Bayens does appear as a guest on Rox Lyfe. Do not cite either until they
are confirmed.

## 6. Equipment and technique references

- **Concept2** — damper vs drag factor (damper is not intensity; 3–5 suits most rowing;
  self-calibrating monitor). concept2.com/training/articles/damper-setting and the SkiErg Damper
  101 page.
- **HYROX Judges Tutorials** (hyrox.com) — official movement-standard videos per station. The best
  free technique standard. Note: the damper-by-division list there is older than the 26/27
  rulebook.
- **Rogue movement library — HYROX techniques**, **Red Bull station guides** (with Jake Dearden and
  others), **PUMA station guides** — practical cues (tier E/C).
- **Centr x HYROX Perform Turf + sled blades** (2025–26) — explains why sled times vary across
  venues.

## 7. Data and analytics platforms (tier D)

| Platform | What | Caveat |
|---|---|---|
| **results.hyrox.com** (official, mika:timing) | All splits per event since 2018 | Only official source |
| **HYRESULT** (hyresult.com, HYRESULT GmbH) | Athlete profiles across seasons, rankings, race-time simulator | Independent |
| **RoxOpt**, **HyCoach**, **Hyranking**, **rox-coach.com**, **HyroxDataLab**, **Rivo** | Percentiles, pacing analysis, "similar athletes" | **In Oct 2026 HYROX sent cease-and-desist letters to at least 8 results sites** (German database rights). RoxOpt is dropping some analytics; HyCoach shut down its product [the5krunner]. |

**Implication for Resilio+:** do **not** build a feature on scraped HYROX results. Have athletes
import their own splits (manual entry, or a paste of their official result page), and store
benchmark tables derived from **published** sources (Rappelt 2026, Fernández-Navarrete 2026) instead
of live scraping.

## 8. What to ingest first (recommended order)

1. Rulebook 26/27 → a `hyrox_divisions.json` (loads, reps, targets, penalties).
2. Brandt 2025 + Rappelt 2026 + HYScience 2026 + Gutiérrez-Hellín 2026 (all open access or via the
   ÉTS library) → determinants, benchmarks, pacing.
3. Schumann & Rønnestad (2019) → a `docs/training_books/` summary on concurrent training
   (benefits HYROX and the existing running + lifting athletes).
4. HYROX Academy Level 1 → a methodology summary (paid course).
5. ENDUROX podcast + Fast Talk Labs + Fitzgerald → practitioner rules (already distilled in 01).
6. Ketzer 2026 + the Bath cohort → injury and guardrail rules once peer-reviewed.

---

## Links used in this research

- https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf
- https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2025.1519240/full
- https://pmc.ncbi.nlm.nih.gov/articles/PMC13409289/
- https://www.mdpi.com/2076-3417/16/13/6674
- https://pubmed.ncbi.nlm.nih.gov/42697540/
- https://journals.lww.com/nsca-scj/ (Davids 2026, doi:10.1519/SSC.0000000000000913)
- https://www.mdpi.com/2076-3417/15/21/11693
- https://pmc.ncbi.nlm.nih.gov/articles/PMC12656209 (Rios & Pyne 2025)
- https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12550923/
- https://www.preprints.org/manuscript/202607.1912/v1
- https://sciety.org/articles/activity/10.64898/2026.08.09.26359590
- https://researchdata.bath.ac.uk/1699/
- https://link.springer.com/article/10.1007/s40279-021-01587-7
- https://pmc.ncbi.nlm.nih.gov/articles/PMC9474354
- https://pmc.ncbi.nlm.nih.gov/articles/PMC5889786
- https://link.springer.com/article/10.1007/s40279-023-01978-y
- https://pubmed.ncbi.nlm.nih.gov/17762369/
- https://pubmed.ncbi.nlm.nih.gov/21660838/
- https://pubmed.ncbi.nlm.nih.gov/24791914/
- https://pmc.ncbi.nlm.nih.gov/articles/PMC4672014/
- https://pmc.ncbi.nlm.nih.gov/articles/PMC5371635
- https://jissn.biomedcentral.com/articles/10.1186/s12970-015-0090-y
- https://pmc.ncbi.nlm.nih.gov/articles/PMC8427947
- https://www.springer.com/978-3-319-75546-5
- https://www.hyrox365.com/academy
- https://www.nsca.com/media-room/press-releases/nsca-and-hyrox-academy-announce-global-partnership-to-advance-coaching-standards-in-hybrid-fitness-racing/
- https://triathlonmagazine.ca/feature/looking-to-try-hyrox/
- https://podcasts.apple.com/podcast/id1896284032 (ENDUROX Podcast)
- https://www.fasttalklabs.com/training/performance-determinants-of-hyrox-competition/
- https://athletica.ai/the-hybrid-engine-balancing-strength-and-speed-for-hyrox-success
- https://www.trainingpeaks.com/blog/why-a-hyrox-race-is-an-endurance-competition/
- https://vo2master.com/blog/case-study/first-in-field-metabolic-analysis-of-a-hyrox-champion/
- https://podcasts.apple.com/us/podcast/id1648250425 (Rox Lyfe)
- https://concept2.com/training/articles/damper-setting
- https://hyrox.co.in/?p=1375 (PFT)
- https://userivo.app/guides/hyrox-running-pace
- https://the5krunner.com/2026/10/15/hyrox-cease-and-desist-scrapers/
- https://barbend.com/news/sled-turf-issues-2025-hyrox-world-championships/
- https://roxlyfe.com/centr-sled-blades/
- https://hybridfitnessmedia.com/2026/06/24/hyrox-competition-standards-2026-27-season/
- https://www.redbull.com/us-en/hyrox-world-records-rankings
