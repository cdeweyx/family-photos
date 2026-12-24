"""Plain tags for every picture, from the embeddings in analysis/clip.

    python -m fp.tags                       # write analysis/tags.json
    python -m fp.tags --sheet "parade"      # print the top 25 ids and scores for one tag

A tag's raw score is the best likeness over its wordings, less the picture's own likeness to bland
wordings (so a picture that likes every sentence gets no free tags). Each tag has a cut on that raw
score, set by eye, and Apple Vision's label for the same thing lowers it a little. The saved score is 0.5 at the cut and near 1 well above it.
"""
import argparse

import numpy as np

from . import siglip
from .embed import store
from .paths import ANALYSIS, read_json, write_json

OUT = ANALYSIS / "tags.json"
CUT = 0.062    # for a tag nothing here has shown yet, so it stays quiet unless the match is strong
SLOPE = 60.0   # how fast the score climbs past the cut
MOST = 12      # tags kept per picture

BLAND = ["a photo", "a picture of something", "an image", "a snapshot from a family album"]

# name: (group, wordings, cut or None)
TAGS: dict[str, tuple[str, list[str], float | None]] = {}


def add(group, name, *wordings, cut=None):
    TAGS[name] = (group, list(wordings) or [f"a photo of {name}"], cut)


# Occasions
add("occasion", "birthday cake", "a birthday cake with candles", "blowing out candles on a birthday cake", cut=0.027)
add("occasion", "birthday party", "a child's birthday party", "a birthday party with balloons and presents", cut=0.048)
add("occasion", "opening presents", "opening presents", "a child unwrapping a gift", cut=0.058)
add("occasion", "Christmas tree", "a decorated Christmas tree in a living room", cut=0.010)
add("occasion", "Christmas", "Christmas morning with stockings and presents", "Christmas decorations", cut=0.030)
add("occasion", "Halloween", "children in Halloween costumes", "a carved pumpkin jack-o'-lantern", cut=0.043)
add("occasion", "Easter", "an Easter egg hunt", "children with Easter baskets", cut=0.070)
add("occasion", "Thanksgiving dinner", "a Thanksgiving dinner with a roast turkey", cut=0.040)
add("occasion", "graduation", "a graduation ceremony with caps and gowns", cut=0.040)
add("occasion", "parade", "a parade going down a street", "a marching band in a parade", cut=0.050)
add("occasion", "fireworks", "fireworks in the night sky")
add("occasion", "church ceremony", "a ceremony inside a church", "a first communion or baptism")
add("occasion", "school stage", "children performing on a school stage", "a school play or concert", cut=0.065)
add("occasion", "science fair", "a science fair project display board", "a school science fair")
add("occasion", "award", "a person receiving an award or a trophy")
add("occasion", "picnic", "a family picnic outdoors", cut=0.050)
add("occasion", "barbecue", "food cooking on a barbecue grill")
add("occasion", "campfire", "a campfire with burning logs", "flames in a fire pit")
add("occasion", "concert", "a band playing on a stage at a concert", cut=0.066)
add("occasion", "fair or carnival", "rides at a carnival or county fair", "a Ferris wheel")
add("occasion", "theme park", "a roller coaster at a theme park")

# Sport and play
add("sport", "baseball", "a baseball game", "a baseball player batting or pitching", cut=0.062)
add("sport", "basketball", "a basketball game", "a person playing basketball")
add("sport", "soccer", "a soccer game", "kids playing soccer", cut=0.058)
add("sport", "American football", "an American football game", "a football player in a helmet", cut=0.040)
add("sport", "hockey", "an ice hockey game")
add("sport", "tennis", "a person playing tennis", cut=0.070)
add("sport", "golf", "a person playing golf on a golf course", cut=0.070)
add("sport", "mini golf", "people playing miniature golf", cut=0.045)
add("sport", "table tennis", "people playing ping pong on a table tennis table", cut=0.045)
add("sport", "go-karts", "a go-kart on a race track")
add("sport", "water skiing", "a person water skiing behind a boat", cut=0.050)
add("sport", "swimming pool", "a swimming pool", "people swimming in a pool", cut=0.040)
add("sport", "swim meet", "a swim meet with racing lanes")
add("sport", "running race", "runners in a race or marathon")
add("sport", "skiing", "a person skiing on a snowy slope")
add("sport", "sledding", "a child sledding in the snow")
add("sport", "ice skating", "people ice skating on a rink")
add("sport", "bicycle", "a person riding a bicycle", "a bicycle", cut=0.040)
add("sport", "skateboard", "a person riding a skateboard")
add("sport", "gymnastics", "a gymnast performing", "gymnastics")
add("sport", "martial arts", "a karate class", "martial arts")
add("sport", "fishing", "a person fishing", "a person holding up a fish they caught", cut=0.060)
add("sport", "hiking trail", "people hiking on a trail", "a hiking trail through the woods", cut=0.050)
add("sport", "rock climbing", "a person climbing a rock face")
add("sport", "playground", "children on a playground", "a swing set and slide", cut=0.042)
add("sport", "stadium", "a stadium full of spectators", cut=0.050)
add("sport", "team photo", "a sports team posing together in uniform")
add("sport", "video game", "a person playing a video game")
add("sport", "board game", "people playing a board game or cards at a table")
add("sport", "toys", "toys on the floor", "a child playing with toys")
add("sport", "doll", "a baby doll in a chair", "dolls sitting in a row", cut=0.045)

# Places
add("place", "beach", "a sandy beach by the ocean", "people at the beach", cut=0.040)
add("place", "ocean", "ocean waves", "the open sea", cut=0.050)
add("place", "lake", "a lake with calm water", cut=0.033)
add("place", "river", "a river", "a creek running over rocks", cut=0.066)
add("place", "waterfall", "a waterfall", cut=0.068)
add("place", "mountain view", "a mountain view", "a scenic overlook across mountain ridges", cut=0.045)
add("place", "forest", "a forest", "tall trees in the woods", cut=0.045)
add("place", "desert", "a desert landscape", cut=0.075)
add("place", "canyon", "a deep canyon", cut=0.070)
add("place", "cave", "the inside of a cave with stalactites")
add("place", "field", "an open grassy field", cut=0.050)
add("place", "farm", "a farm with a barn", cut=0.048)
add("place", "garden", "a garden with plants and flowers", cut=0.025)
add("place", "park", "a city park with paths and benches", cut=0.020)
add("place", "backyard", "a backyard of a house", "a lawn behind a house", cut=0.052)
add("place", "country road", "a country road", cut=0.055)
add("place", "highway", "a highway seen from a car", cut=0.036)
add("place", "city street", "a city street with buildings and cars", cut=0.045)
add("place", "skyline", "a city skyline with skyscrapers", cut=0.033)
add("place", "statue or monument", "a stone monument or memorial", "a statue", cut=0.057)
add("place", "museum", "an exhibit inside a museum", "a museum display", cut=0.043)
add("place", "zoo", "animals in an enclosure at a zoo", cut=0.024)
add("place", "aquarium", "jellyfish or fish in an aquarium tank", cut=0.050)
add("place", "church", "a church building with a steeple", "the inside of a church", cut=0.045)
add("place", "school", "a school classroom", "a school building", cut=0.063)
add("place", "restaurant", "people eating at a restaurant", cut=0.009)
add("place", "store", "the inside of a store with shelves")
add("place", "airport", "an airport terminal")
add("place", "train station", "a train station platform", cut=0.070)
add("place", "castle", "a castle", cut=0.029)
add("place", "lighthouse", "a lighthouse", cut=0.080)
add("place", "bridge", "a bridge over water", cut=0.058)
add("place", "dock or boardwalk", "a wooden dock or pier over the water", "a wooden boardwalk", cut=0.048)
add("place", "vineyard", "rows of grape vines in a vineyard", cut=0.050)
add("place", "front steps", "people sitting on the front steps of a house", cut=0.050)
add("place", "harbor", "boats in a harbor or marina", cut=0.032)
add("place", "cemetery", "gravestones in a cemetery")
add("place", "camping tent", "a tent at a campsite", "a family camping beside a tent", cut=0.043)
add("place", "cabin", "a log cabin", cut=0.060)
add("place", "house front", "the front of a suburban house", cut=0.028)
add("place", "living room", "a living room with a sofa", cut=0.015)
add("place", "kitchen", "a kitchen", "a person cooking in a kitchen", cut=0.030)
add("place", "bedroom", "a bedroom with a bed")
add("place", "bathtub", "a child in a bathtub")
add("place", "porch or deck", "people sitting on a porch or deck", cut=0.040)

# Animals
add("animal", "dog", "a dog", "a puppy", cut=0.037)
add("animal", "cat", "a cat", "a kitten", cut=0.052)
add("animal", "horse", "a horse", "a person riding a horse", cut=0.050)
add("animal", "cow", "cows in a pasture")
add("animal", "sheep or goat", "a sheep or a goat", cut=0.040)
add("animal", "deer", "a deer", cut=0.045)
add("animal", "bear", "a wild bear")
add("animal", "elephant", "an elephant")
add("animal", "monkey", "a monkey or an ape")
add("animal", "big cat", "a lion or a tiger")
add("animal", "bird", "a bird", "a bird on a branch", cut=0.056)
add("animal", "duck or goose", "ducks or geese on the water")
add("animal", "fish", "caught fish laid out on the ground", "a fish underwater", cut=0.050)
add("animal", "turtle", "turtles on a log", "a turtle", cut=0.090)
add("animal", "snake", "a snake")
add("animal", "frog", "a frog")
add("animal", "butterfly", "a butterfly on a flower", cut=0.060)
add("animal", "insect", "a close-up of an insect", "a bee on a flower", cut=0.042)
add("animal", "spider", "a spider on a web")
add("animal", "squirrel", "a squirrel or a chipmunk")

# Vehicles
add("vehicle", "car", "a parked car", "a car", cut=0.032)
add("vehicle", "vintage car", "a classic car from the 1960s", cut=0.026)
add("vehicle", "truck", "a truck", "a pickup truck")
add("vehicle", "bus", "a yellow school bus", "a city bus", cut=0.054)
add("vehicle", "motorcycle", "a motorcycle")
add("vehicle", "train", "a train on railroad tracks", "a locomotive")
add("vehicle", "airplane", "a small propeller plane parked on the ground", "an airplane flying", cut=0.027)
add("vehicle", "blimp", "a blimp", cut=0.050)
add("vehicle", "wagon or carriage", "an old horse-drawn wagon", "a horse-drawn carriage", cut=0.059)
add("vehicle", "scooter", "a child on a kick scooter")
add("vehicle", "helicopter", "a helicopter")
add("vehicle", "boat", "a boat on the water", "people on a boat", cut=0.047)
add("vehicle", "sailboat", "a sailboat with its sails up", cut=0.018)
add("vehicle", "canoe or kayak", "people paddling a canoe or a kayak")
add("vehicle", "fire truck", "a fire truck", cut=0.065)
add("vehicle", "tractor", "a tractor")
add("vehicle", "stroller", "a baby stroller")

# People
add("people", "baby", "a baby", "a newborn baby", cut=0.030)
add("people", "toddler", "a toddler", cut=0.033)
add("people", "portrait", "a close-up portrait of one person", cut=0.023)
add("people", "crowd", "a large crowd of people", cut=0.009)
add("people", "costume", "a person dressed in a costume", cut=0.044)
add("people", "scouts or uniform", "a person in a military uniform", "scouts in uniform", cut=0.040)
add("people", "swimsuit", "people in swimsuits", cut=0.035)
add("people", "hugging", "two people hugging", cut=0.036)
add("people", "sleeping", "a person asleep")
add("people", "reading", "a person reading a book", cut=0.045)
add("people", "piano", "a child at a piano", "a man playing the piano")
add("people", "flute or recorder", "a child playing a flute")
add("people", "guitar", "a person playing a guitar", cut=0.040)
add("people", "singing", "a person singing into a microphone", cut=0.045)
add("people", "dancing", "people dancing", cut=0.075)
add("people", "silly face", "a person making a silly face", cut=0.045)

# Things
add("thing", "food on a table", "plates of food on a table", "a meal on a dinner table", cut=0.000)
add("thing", "dessert", "a dessert", "ice cream", cut=0.040)
add("thing", "fruit", "a bowl of fruit", "a pile of fruit", cut=0.041)
add("thing", "flowers", "flowers in bloom", "a close-up of a flower", cut=0.030)
add("thing", "autumn leaves", "autumn trees with red and orange leaves", cut=0.045)
add("thing", "pumpkins", "carving pumpkins at a table", "a pile of pumpkins", cut=0.050)
add("thing", "pile of leaves", "a child playing in a pile of fallen leaves", cut=0.037)
add("thing", "cherry blossoms", "cherry trees in blossom")
add("thing", "snow", "snow on the ground", "a snowy winter scene", cut=0.040)
add("thing", "snowman", "a snowman")
add("thing", "icy branches", "icicles", "ice on branches", cut=0.060)
add("thing", "sunset", "a sunset", "a sunrise over the horizon", cut=0.044)
add("thing", "clouds", "clouds in a blue sky", cut=0.033)
add("thing", "moon or stars", "the moon in the night sky", cut=0.020)
add("thing", "rainbow", "a rainbow")
add("thing", "reflection", "a reflection in still water", cut=0.045)
add("thing", "night", "a scene at night with lights", cut=0.035)
add("thing", "tree", "a single large tree", cut=0.035)
add("thing", "rocks", "large rocks and boulders", cut=0.044)
add("thing", "sign", "a road sign", "a sign with words on it", cut=0.032)
add("thing", "flag", "an American flag", cut=0.013)
add("thing", "book or paper", "a page of printed text", "a handwritten letter")
add("thing", "drawing or painting", "a child's drawing", "a painting hanging on a wall", cut=0.029)
add("thing", "skeleton", "a skeleton on display", cut=0.050)
add("thing", "billboards", "bright billboards in a city square", cut=0.035)
add("thing", "television", "a television screen")
add("thing", "swing", "a person on a swing", cut=0.040)
add("thing", "balloons", "balloons", cut=0.045)
add("thing", "candles", "lit candles in the dark", cut=0.012)

# The picture itself
add("picture", "black and white", "a black and white photograph", cut=0.035)
add("picture", "close-up of nature", "a macro photo of a leaf or a plant", cut=0.006)
add("picture", "blurry", "a very blurry, out of focus photo", cut=0.056)
add("picture", "too dark", "an underexposed photo that is almost black", cut=0.060)
add("picture", "washed out", "an overexposed, washed out photo", cut=0.064)
add("picture", "damaged film", "a damaged old film negative with stains", "a blank frame of film with light leaks", cut=0.027)


# Apple's own label for the same thing. When it agrees, the cut drops by HELP.
HELP, SURE = 0.020, 0.3
APPLE = {"dog": "dog", "cat": "cat", "horse": "horse", "deer": "deer", "bird": "bird", "butterfly": "butterfly",
         "turtle": "turtle", "car": "car", "boat": "boat", "airplane": "airplane", "train": "train", "bus": "bus",
         "bicycle": "bicycle", "beach": "beach", "ocean": "ocean", "lake": "lake", "river": "river",
         "waterfall": "waterfall", "mountain view": "mountain", "forest": "forest", "snow": "snow",
         "flowers": "flower", "baseball": "baseball", "soccer": "soccer", "swimming pool": "pool",
         "Christmas tree": "christmas_tree", "birthday cake": "birthday_cake", "camping tent": "tent",
         "campfire": "fire", "fireworks": "fireworks", "sunset": "sunset_sunrise", "statue or monument": "statue",
         "bridge": "bridge", "baby": "baby", "crowd": "crowd", "piano": "piano", "guitar": "guitar", "flag": "flag",
         "swimsuit": "swimsuit", "pumpkins": "pumpkin", "museum": "museum", "playground": "playground", "table tennis": "ping_pong",
         "go-karts": "go_kart", "harbor": "harbour", "hiking trail": "hiking", "sailboat": "sailboat", "farm": "farm",
         "garden": "garden", "drawing or painting": "painting", "billboards": "billboards", "parade": "parade",
         "sheep or goat": "goat", "fishing": "fishing", "dock or boardwalk": "dock", "vineyard": "vineyard",
         "cherry blossoms": "blossom", "skyline": "cityscape", "singing": "singer", "autumn leaves": "maple_tree"}


def agree(ids, names) -> np.ndarray:
    """1 where Apple Vision named the same thing, picture by tag."""
    out = np.zeros((len(ids), len(names)), np.float32)
    col = {}
    for tag, label in APPLE.items():
        col.setdefault(label, []).append(names.index(tag))
    for i, pid in enumerate(ids):
        for label, conf in read_json(ANALYSIS / "vision" / f"{pid}.json", {}).get("labels", []):
            if conf >= SURE:
                out[i, col.get(label, [])] = 1
    return out


def raw(vectors: np.ndarray):
    """(tag names, picture by tag raw scores)."""
    names = list(TAGS)
    words = [w for n in names for w in TAGS[n][1]]
    t = siglip.TextEmbedder()(words + BLAND)
    s = vectors @ t.T
    base = s[:, len(words):].mean(1, keepdims=True)
    out, k = np.empty((len(vectors), len(names)), np.float32), 0
    for j, n in enumerate(names):
        m = len(TAGS[n][1])
        out[:, j] = s[:, k:k + m].max(1)
        k += m
    return names, out - base


# Pairs that get mixed up: the first is dropped when the second scores higher (dunes look like snow).
RIVALS = [("snow", "beach"), ("vintage car", "parade"), ("golf", "mini golf"), ("tennis", "table tennis"),
          ("baby", "doll"), ("toddler", "doll")]


def cuts():
    return np.array([TAGS[n][2] if TAGS[n][2] is not None else CUT for n in TAGS], np.float32)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sheet")
    a = ap.parse_args()
    ids, v = store()
    names, s = raw(v)
    if a.sheet:
        col = s[:, names.index(a.sheet)]
        for i in np.argsort(-col)[:25]:
            print(f"{col[i]:.3f} {ids[i]}")
        return
    p = 1 / (1 + np.exp(-SLOPE * (s + HELP * agree(ids, names) - cuts())))
    for a_, b_ in RIVALS:
        i, j = names.index(a_), names.index(b_)
        p[(p[:, j] >= 0.5) & (s[:, j] > s[:, i]), i] = 0
    items = {}
    for i, row in zip(ids, p):
        top = [j for j in np.argsort(-row)[:MOST] if row[j] >= 0.5]
        items[i] = [[names[j], round(float(row[j]), 3)] for j in top]
    count = {n: int((p[:, j] >= 0.5).sum()) for j, n in enumerate(names)}
    write_json(OUT, {"groups": {n: TAGS[n][0] for n in names}, "counts": count, "items": items}, indent=0)
    print(f"{len(items)} pictures, {sum(map(bool, items.values()))} with a tag, "
          f"{sum(map(len, items.values())) / max(1, len(items)):.1f} tags each", flush=True)


if __name__ == "__main__":
    main()
