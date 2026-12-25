"""One plain sentence and a short title per photo, from a small vision model on this Mac.

    python -m fp.captions --get-model          # fetch the model (1.7 GB) if it isn't there
    python -m fp.captions --only id1,id2       # try a few, print them, save nothing
    python -m fp.captions --titles             # redo only the titles, from the saved sentences
    python -m fp.captions                      # every photo, best of each group first; stop and restart freely

    from fp.captions import caption
    caption({"<scene id>": poster_path}, scans=set())   # any other pictures, same file

Appends to analysis/captions.jsonl: {id, caption, title, model, flags}. The last line for an id wins.
A sentence is machine-written. "flags" says when it broke a rule and had to be asked again or trimmed.
"""
import argparse, json, re, subprocess, sys, tempfile, time
from pathlib import Path

import numpy as np
from PIL import Image

from .faces import even
from .gpu import gpu
from .paths import ANALYSIS, LIBRARY, MEDIA, read_json

REPO = "mlx-community/Qwen3.5-2B-4bit"
MODEL = LIBRARY / "models" / "qwen3.5-2b"
OUT = ANALYSIS / "captions.jsonl"
EDGE = 768
TURN = 180  # seconds to keep the GPU before letting a waiting job in

PROMPT = """Describe this photo for a family album in one plain sentence of at most 18 words: what is happening, and where. Only what can be seen.

Rules:
- Say man, woman, boy, girl, child or people. Never say how they are related, and never a name.
- Name the main thing first, then where it is. Leave out the background.
- Don't guess feelings, dates or reasons.
- Don't mention the photo, the picture, the camera or its quality.
- Write the sentence and nothing else.
{notes}"""

TITLE = """Give a short album title, 2 to 5 words, for each caption. Say the main thing or what is being done. Use the caption's own words. No names, no feelings. Never use standing or sitting.

Caption: Two boys carry a red canoe across a gravel beach.
Title: Carrying the canoe

Caption: Rows of old clocks hang on the wall of a repair shop.
Title: Clocks on the wall

Caption: A girl in a green coat rides a grey pony in a muddy field.
Title: Riding the grey pony

Caption: A man and a woman stand under a stone arch beside a canal.
Title: Under the stone arch

Caption: A man in a white apron stands in front of a bakery with a striped awning.
Title: At the bakery

Caption: A boy sits on a wooden fence with a goat.
Title: Boy and goat

Caption: Two girls and a boy stand in front of a yellow barn.
Title: By the yellow barn

Caption: A brown cow lies in a meadow.
Title: Cow in the meadow

Caption: {caption}
Title:"""

BLANK = ("Nothing can be made out.", "Blank frame")
KIN = re.compile(r"\b(famil(y|ies)|mothers?|fathers?|moms?|dads?|parents?|sons?|daughters?|brothers?|sisters?|siblings?|"
                 r"husbands?|wife|wives|couples?|grand(mother|father|parents?|ma|pa|son|daughter)s?|relatives?|friends?|bride|groom)\b", re.I)
META = re.compile(r"^(this|here) (is|are)\b|\b(photo(graph)?s?|image|picture|snapshot|camera|blurry|blurred|out of focus|caption|title|line \d)\b", re.I)
PEOPLE = re.compile(r"\b(m[ae]n|wom[ae]n|boys?|girls?|child(ren)?|kids?|people|persons?|toddlers?|bab(y|ies)|someone|teenagers?|players?|"
                    r"figures?|crowds?)\b", re.I)


POSE = re.compile(r"\b(stand|sit|kneel|crouch|look|view)(s|ing|ting)?\b|\bin front$|^(in|on) front\b|background|\b(is|are)\b", re.I)
SMALL = {"the", "a", "an", "in", "on", "at", "of", "and", "by", "with", "under", "beside", "over", "near", "to", "from", "behind", "for"}
# Padding the model likes to end on.
TAIL = re.compile(r",? (with [^,]+ )?(is |are )?(visible|located|seen)( (in|on|at) the (image|background|foreground|distance))?(?=[.]$)", re.I)


def tidy(text: str) -> str:
    """The first sentence, without labels or quotes, and with shouted sign text calmed down."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    lines = [re.sub(r"^\W*(caption|title|sentence)\s*[:.-]\s*", "", s.strip(), flags=re.I).strip(" *\"“”") for s in text.splitlines()]
    line = next((s for s in lines if s), "")
    if not line:
        return ""
    line = re.split(r"(?<=[a-z][.!?])\s+(?=[A-Z])", line)[0].strip()
    line = re.sub(r"\b[A-Z]{4,}\b", lambda m: m[0].capitalize(), line)
    if line.count('"') % 2:
        line = line.replace('"', "")
    return line[0].upper() + line[1:]


def sentence(text: str) -> str:
    s = TAIL.sub("", tidy(text))
    return s if not s or s[-1] in ".!?" else s + "."


def headline(text: str, caption: str) -> str:
    """Sentence case, keeping capitals only for words the caption capitalizes mid-sentence."""
    words = tidy(text).rstrip(".").split()
    proper = {w.strip(".,;:\"'") for w in caption.split()[1:] if w[:1].isupper() or w[1:2].isupper()}
    out = [w if w in proper else w.lower() for w in words]
    return (out[0][:1].upper() + out[0][1:] + "".join(" " + w for w in out[1:])) if out else ""


def trim(s: str) -> str:
    """Last resort for a sentence that still says how people are related."""
    s = re.sub(r"\b(a|the) (family|group of friends) of (\w+)\b", r"\3 people", s, flags=re.I)
    s = re.sub(r"\b(a|the) couple\b", "two people", s, flags=re.I)
    s = re.sub(r"\ba family\b", "people", s, flags=re.I)
    s = re.sub(r"\b(two|three|four|five|six) (friends|siblings|brothers|sisters)\b", r"\1 people", s, flags=re.I)
    for a, b in (("mother|mom|wife|bride|grandmother|grandma", "woman"), ("father|dad|husband|groom|grandfather|grandpa", "man"),
                 ("son|brother|grandson", "boy"), ("daughter|sister|granddaughter", "girl")):
        s = re.sub(rf"\b(his|her|their) ({a})\b", f"a {b}", s, flags=re.I)
        s = re.sub(rf"\b({a})\b", b, s, flags=re.I)
    s = re.sub(r"\b(his|her|their|with|and) (family|friends|parents|siblings)\b", r"\1 people", s, flags=re.I)
    s = re.sub(r"\b(his|her|their) people\b", "other people", s, flags=re.I)
    return s[0].upper() + s[1:]


def known(i: str) -> dict:
    """What the detectors already say about a picture."""
    v = read_json(ANALYSIS / "vision" / f"{i}.json", {})
    seen = {n: c for n, c in v.get("labels", [])}
    return {"people": bool(v.get("faces")) or any(seen.get(k, 0) >= 0.2 for k in ("people", "adult", "child", "baby", "teen", "crowd")),
            "checked": "faces" in v, "faces": len(v.get("faces", [])),
            "text": [t["text"] for t in v.get("ocr", []) if t["conf"] >= 0.5 and len(t["text"]) > 3][:4]}


def notes(i, facts, tags):
    out = []
    names = [n for n, p in tags.get(i, []) if p >= 0.6][:4]
    if names:
        out.append("Likely in it: " + ", ".join(names) + ".")
    if facts["checked"] and not facts["people"]:
        out.append("No people were found in it, so describe the place or the thing.")
    elif facts["faces"] == 1:
        out.append("One face was found in it.")
    if facts["text"]:
        out.append("Words in it: " + "; ".join(facts["text"]) + ".")
    return ("\nHelpful notes:\n- " + "\n- ".join(out)) if out else ""


WHO = re.compile(r"\b(m[ae]n|wom[ae]n|boys?|girls?|child(?:ren)?|people|crowd|bab(?:y|ies)|toddlers?)\b", re.I)
PLACE = re.compile(r"\b(in|on|at|by|near|under|beside|behind|along|through|over|inside|outside|in front of)\b", re.I)


# A sign can name a place, and that makes a fair title. A name alone off a shirt, a poster or a product doesn't.
PLACES = re.compile(r"\b(hotel|inn|saloon|diner|restaurant|cafe|center|centre|theat(re|er)|tunnel|bridge|museum|church|school|park|farm|"
                    r"winery|store|station|square|street|lake|mount|mountain|trail(head)?|beach|harbou?r|falls|map|sign|poster|billboard|"
                    r"birthday|christmas|lemonade|graduation|speech|worship)\b", re.I)
# "with the name X and number 12", 'a jersey that says "X"': the number can stay, the name goes.
WORN = r"(?:shirt|jersey|uniform|jacket|sweatshirt|helmet)"
NAMED = re.compile(rf"(\b{WORN}),? (?:(?:with|bearing|showing|that has|that says|reading|labell?ed)(?: the)?(?: (?:name|names|word|words|text))(?: reading)?"
                   r"|with(?= [\"“])) [\"“']?[A-Z][\w.'-]*(?: [A-Z][\w.'-]*)*[\"”']?( and (?:the )?number \d+)?(?: on it| on the back)?")


def unname(cap: str) -> str:
    """Take a name read off somebody's clothes out of the sentence."""
    return NAMED.sub(lambda m: m[1] + (re.sub(r"^ and (the )?", " with the ", m[2]) if m[2] else ""), cap)


READ = re.compile(r"[\"“]([^\"”]+)[\"”]|\b(?:named|reading|called) ([A-Z][\w'.-]*(?: [A-Z][\w'.-]*)*)")


def bare_name(t: str, cap: str) -> bool:
    """The title is nothing but writing read off something, or names, and it doesn't say what kind of place it is."""
    big = [w.rstrip(".") for w in re.findall(r"[A-Za-z][\w'.-]*", t) if w.lower().strip(".") not in SMALL]
    read = " ".join(a or b for a, b in READ.findall(cap)).lower().split()
    if re.search(r"\b(only|private|no)\b", t, re.I) and big and all(w.lower() in read for w in big):
        return True                                                    # an order on a sign, "Staff Only"
    inside = [w.strip(".,;:\"'“”") for w in cap.split()[1:]]
    return bool(big) and not PLACES.search(t) and all(w.lower() in read or w[0].isupper() and any(x.startswith(w) for x in inside) for w in big)


def words(s: str) -> list[str]:
    return [w for w in re.findall(r"[a-z]+", s.lower()) if w not in SMALL and w not in ("is", "are", "while", "his", "her", "their", "its")]


def title_faults(t: str, cap: str) -> int:
    """How many ways a title strays from its sentence. 0 is good, 1 will do."""
    c, k = [w[:3] for w in words(cap)], [w[:3] for w in words(t)]
    if not k or any(w not in c for w in k) or KIN.search(t) or META.search(t):
        return 9
    if bare_name(t, cap):
        return 8
    who = re.match(r"(\w+ing) the ((?:boy|girl|man|woman|child|kid|baby|person|people)\w*)", t, re.I)
    if who and not re.search(rf"\b{who[1][:-3]}\w* (?:up )?(?:a|an|the|another|his|her|their) (?:\w+ )?{who[2]}", cap, re.I):
        return 7                                                       # "Juggling the man": he's the one juggling
    if re.search(r"\b(stands?|sits?|shown|visible|nearby)$", t, re.I):
        return 6                                                       # "Robot stands" says nothing
    where = re.findall(r"\b(under|over|behind|beside)\b", t.lower())
    if any(w not in cap.lower() for w in where) or len(set(words(t))) < len(words(t)):
        return 5                                                       # "Under the moon" for "on the moon", "Robot near the robot"
    n = 2 * (not 2 <= len(t.split()) <= 5) + ("," in t) + bool(POSE.search(t))
    n += not set(k) & set(c[:4])                                       # it's about the main thing
    said, one = re.findall(r"[a-z]+", cap.lower()), t.split()[0].lower()
    n += one + "s" in said and one not in said                         # "Juggle the plates" for "juggles the plates"
    at = [c.index(w) for w in k]
    n += at != sorted(at) and not re.match(r"\w+ing\b", t)             # said in the sentence's own order
    n += " and " in t and not re.search(r"\band\b", cap[:cap.lower().find(words(t)[-1][:3]) + 1])
    first = re.split(r"\b(stand|sit|is|are|hold|walk|pose|play|look)", cap, maxsplit=1)[0]
    here, there = {w.lower() for w in WHO.findall(t)}, {w.lower() for w in WHO.findall(first)}
    n += bool(here) and len(there) > len(here)                         # names one of two people
    return int(n)


def plain_title(cap: str) -> str:
    """Built from the sentence itself: who or what, then where."""
    body = re.split(r",| while | as | with ", cap.rstrip("."))[0] if not re.match(r"^An? \w+, ", cap) else cap.rstrip(".")
    head = re.sub(r"^(A|An|The)\s+((group|cluster|crowd|pair) of )?", "", body)
    who = WHO.findall(re.split(r"\b(stand|sit|is|are|hold|walk|pose|play|look)", cap, maxsplit=1)[0])
    place = PLACE.search(head)
    subject = (" and ".join(dict.fromkeys(w.lower() for w in who)) if 0 < len(who) < 3 else "people" if who
               else " ".join(re.split(r"\b\w+(?:s|ing)\b(?= (?:a|an|the|in|on|over|down)\b)", head[:place.start()] if place else head)[0].split()[-2:]))
    where = re.sub(r"\b(a|an|the)\b ", "", head[place.start():]).split() if place else []
    where = where[:3] if len(where) > 1 else []
    t = " ".join([*subject.split(), *where][:6])
    t = re.sub(r"( (in|on|at|near|of|by|over|under|behind|beside|and|with|in front|watching|looking))+$", "", t)
    return t[:1].upper() + t[1:]


def retitle():
    """Do every title again from its saved sentence. No pictures needed."""
    todo = [r for r in done().values() if r["model"]]
    writer, t0 = None, time.time()
    for k in range(0, len(todo), 200):
        with gpu(wait=0.02):
            writer = writer or Writer()
            rows = [r | {"caption": unname(r["caption"]), "title": writer.title(unname(r["caption"]))} for r in todo[k:k + 200]]
        with open(OUT, "a") as f:
            f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)
        print(f"{k + len(rows)}/{len(todo)} titles {time.time() - t0:.0f}s", flush=True)
        time.sleep(3)


class Writer:
    def __init__(self):
        from mlx_vlm import load
        if not (MODEL / "config.json").exists():
            raise SystemExit("run python -m fp.captions --get-model first")
        self.model, self.processor = load(str(MODEL))
        self.tmp = tempfile.TemporaryDirectory(prefix=".cap-", dir=ANALYSIS)

    def ask(self, prompt, path=None, warmth=0.0, room=80) -> str:
        from mlx_vlm import apply_chat_template, generate
        text = apply_chat_template(self.processor, self.model.config, prompt, num_images=int(path is not None), enable_thinking=False)
        return generate(self.model, self.processor, text, image=[str(path)] if path else None, max_tokens=room,
                        temperature=warmth, verbose=False).text

    def title(self, cap: str) -> str:
        """The best of a few tries at two to five words out of the sentence."""
        tries = []
        for warmth in (0.0, 0.5, 0.7, 0.7, 0.9, 0.9):
            t = headline(self.ask(TITLE.format(caption=cap), warmth=warmth, room=16), cap)
            faults = title_faults(t, cap)
            if not faults:
                return t
            tries.append((faults, t))
        faults, t = min(tries, key=lambda x: x[0])
        short = re.sub(r" (stands?|sits?|shown|visible|nearby)$", "", t)
        if short != t and len(short.split()) > 2 and " and " not in short:
            return short                                               # "Man with stilts stands"
        plain = plain_title(cap)
        good = len(plain.split()) > 1 and '"' not in plain and not re.match(r"(is|are|the|this)\b|.*\b(in|on|at|near|of)$", plain, re.I)
        return plain if faults > 1 and good else t

    def __call__(self, i, path: Path, scan: bool, tags):
        if any(n == "damaged film" for n, _ in tags.get(i, [])):
            return {"id": i, "caption": BLANK[0], "title": BLANK[1], "model": None, "flags": ["blank"]}
        with Image.open(path) as im:
            im = im.convert("RGB")
            if scan:
                im = Image.fromarray(even(np.asarray(im)))
            im.thumbnail((EDGE, EDGE))
            f = Path(self.tmp.name) / "in.jpg"
            im.save(f, quality=92)
        facts, flags = known(i), []
        prompt = PROMPT.format(notes=notes(i, facts, tags))
        cap = sentence(self.ask(prompt, f))

        def wrong(cap):
            return [n for n, bad in (("kin", KIN.search(cap)), ("meta", META.search(cap)), ("short", len(cap.split()) < 4),
                                     ("people", facts["checked"] and not facts["people"] and PEOPLE.search(cap)),
                                     ("long", len(cap.split()) > 28)) if bad]

        bad = wrong(cap)
        fix = {"kin": "Say man, woman, boy, girl or people. The words family, couple, mother, father and friends aren't allowed.",
               "meta": "Start with the main thing you see. Don't use the words photo, image or picture.",
               "short": "Write a full sentence.", "people": "There are no living people in it. Describe the place or the thing.",
               "long": "Use at most 20 words."}
        for warmth in (0.0, 0.5):
            if not bad:
                break
            flags = [f"asked again: {b}" for b in bad]
            c = sentence(self.ask(prompt + "\n" + "\n".join("- " + fix[b] for b in bad), f, warmth))
            b2 = wrong(c)
            if len(b2) < len(bad):
                cap, bad = c, b2
        if "kin" in bad:
            cap = trim(cap)
            flags.append("trimmed")
        flags += [f"still: {b}" for b in bad if b != "kin"]
        if unname(cap) != cap:
            cap = unname(cap)
            flags.append("name taken out")
        return {"id": i, "caption": cap, "title": self.title(cap), "model": REPO, "flags": flags}


def done() -> dict:
    out = {}
    if OUT.exists():
        for line in OUT.read_text().splitlines():
            try:
                r = json.loads(line)
                out[r["id"]] = r
            except (json.JSONDecodeError, KeyError):
                pass  # the line being written when it was killed
    return out


def caption(files: dict[str, Path], scans=frozenset(), save=True):
    have = done() if save else {}
    todo = [(i, p) for i, p in files.items() if i not in have]
    print(f"{len(files)} pictures, {len(todo)} to caption", flush=True)
    if not todo:
        return
    tags = read_json(ANALYSIS / "tags.json", {"items": {}})["items"]
    writer, t0, n = None, time.time(), 0
    if save and OUT.exists() and not OUT.read_bytes().endswith(b"\n"):
        with open(OUT, "a") as f:
            f.write("\n")
    left = iter(todo)
    job = next(left, None)
    while job:
        with gpu(wait=0.02):
            writer = writer or Writer()
            turn = time.time()
            while job and time.time() - turn < TURN:
                i, p = job
                try:
                    r = writer(i, p, i in scans, tags)
                    n += 1
                    if save:
                        with open(OUT, "a") as f:
                            f.write(json.dumps(r, ensure_ascii=False) + "\n")
                    else:
                        print(i, "|", r["caption"], "|", r["title"], "|", r["flags"], flush=True)
                except Exception as e:
                    print(f"failed {i}: {e!r}", flush=True)
                job = next(left, None)
        s = time.time() - t0
        print(f"{n}/{len(todo)} {s:.0f}s, about {s / max(n, 1) * (len(todo) - n) / 60:.0f} min left", flush=True)
        time.sleep(3)  # long enough for a waiting job to take the GPU
    print(f"done: {n} captions, {time.time() - t0:.0f}s", flush=True)


def order():
    """Best of each group first, then photos with nothing like them, then the spares."""
    from .photos import load
    rows = load()
    sim = read_json(ANALYSIS / "similar.json", {"same": [], "bursts": []})
    late = {i for g in sim["same"] + sim["bursts"] for i in g["ids"] if i != g["best"]}
    first = {g["best"] for g in sim["bursts"]} - late
    rank = lambda r: 0 if r["id"] in first else 2 if r["id"] in late else 1
    rows.sort(key=rank)
    return {r["id"]: MEDIA / "m" / f"{r['id']}.jpg" for r in rows}, {r["id"] for r in rows if r["kind"] == "scan"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--get-model", action="store_true")
    ap.add_argument("--only")
    ap.add_argument("--titles", action="store_true", help="redo the titles from the saved sentences")
    a = ap.parse_args()
    if a.get_model:
        subprocess.run([str(Path(sys.executable).parent / "hf"), "download", REPO, "--local-dir", str(MODEL)], check=True)
        return
    if a.titles:
        return retitle()
    files, scans = order()
    if a.only:
        files = {i: files[i] for i in a.only.split(",")}
    caption(files, scans, save=not a.only)


if __name__ == "__main__":
    main()
