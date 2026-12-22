"""构建网页字体，校验源字体和输出字体的字符映射。"""
import hashlib
import json
import string
import subprocess
import unicodedata
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

CACHE = Path("node_modules/.cache/fonts")
SOURCES = {
    "wen": ("lxgw/LxgwWenKai/4becfb4d5cf0c92cfdb60a6e9b504bda43315325/fonts/TTF/LXGWWenKai-Regular.ttf",
            "2d73eea94ad808999d90c0000c239a84a33b09d4bc6ab6c5b8bbf1eda8a7fc8b"),
    "andika": ("google/fonts/f5c0a9e3191755ef64b257bb9a469e56eb3f7542/ofl/andika/Andika-Regular.ttf",
               "202b96b1f174a4a43baefe885b40dacacb81786755efd08ed4b7704e79c45515"),
}


def source(name):
    url, expected = SOURCES[name]
    path = CACHE / (name + ".ttf")
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        data = subprocess.check_output(["curl", "-fsSL", "https://raw.githubusercontent.com/" + url])
        if hashlib.sha256(data).hexdigest() != expected:
            raise SystemExit(f"{name} 下载校验失败")
        path.write_bytes(data)
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise SystemExit(f"{path} 校验失败")
    return TTFont(path, recalcTimestamp=False)


def check(font, chars):
    missing = sorted(chars - set(map(chr, font.getBestCmap())))
    if missing:
        raise SystemExit("字体缺字 " + " ".join(f"{c}(U+{ord(c):04X})" for c in missing))


def build(name, chars):
    font = source(name)
    check(font, chars)
    # Silt 保存原字体的 Graphite 数据，不适用于网页子集。
    if "Silt" in font:
        del font["Silt"]
    sub = subset.Subsetter()
    sub.populate(text="".join(sorted(chars)))
    sub.subset(font)
    if name == "andika":
        for record in font["name"].names:
            if record.nameID in (1, 3, 4, 6, 16):
                record.string = "PinyinReader".encode(record.getEncoding())
    font.flavor = "woff2"
    dest = Path("public/fonts") / (name + ".woff2")
    font.save(dest)
    check(TTFont(dest), chars)
    print(name, len(chars), "字符")


if __name__ == "__main__":
    path = Path("public/data/dict.json")
    data = json.loads((path if path.exists() else Path("tests/fixtures/dict.json")).read_text())
    words = Path("public/data/words.json")
    text = json.dumps(data, ensure_ascii=False) + (words.read_text() if words.exists() else "") + Path("src/copy.ts").read_text()
    latin = set(string.ascii_lowercase + " üɑɡāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ")
    wen = set(" 0123456789abcdefghijklmnopqrstuvwxyz")
    for c in set(text):
        if not c.isascii():
            (latin if "LATIN" in unicodedata.name(c, "") or unicodedata.combining(c) else wen).add(c)
    build("wen", wen)
    build("andika", latin)
