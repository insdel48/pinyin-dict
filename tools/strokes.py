"""从 hanzi-writer-data 2.0.1 重建手写查字用的中线。"""
import json
import math
import shutil
import sys
from datetime import date
from pathlib import Path
from pypinyin import lazy_pinyin, Style

source = Path(sys.argv[1] if len(sys.argv) > 1 else "../gen/strokes/package")
dest = Path("public/data")
if json.loads((source / "package.json").read_text())["version"] != "2.0.1":
    raise SystemExit("需要 hanzi-writer-data 2.0.1")


def read(c):
    return json.loads((source / (c + ".json")).read_text())["medians"]


def fit(lines, left, bottom, width, height):
    xs, ys = zip(*(p for line in lines for p in line))
    x0, y0 = min(xs), min(ys)
    return [[(left + (x-x0)*width/(max(xs)-x0), bottom + (y-y0)*height/(max(ys)-y0))
             for x, y in line] for line in lines]


sun = read("明")[:4]
jade = read("现")[:4]
extra = {
    "旸": sun + read("杨")[4:],
    "旻": fit(read("日"), 265, 467, 490, 352) + fit(read("文"), 85, -35, 850, 469),
    "玥": jade + fit(read("月"), 372, -36, 488, 815),
    "珺": jade + fit(read("君"), 351, -32, 586, 801),
    "璟": jade + fit(read("景"), 355, -50, 575, 890),
}


def thin(line):
    (x, y), (u, v) = line[0], line[-1]
    dx, dy = u-x, v-y
    def error(p):
        a, b = p[0]-x, p[1]-y
        t = min(1, max(0, (a*dx+b*dy)/max(1, dx*dx+dy*dy)))
        return math.hypot(a-t*dx, b-t*dy)
    i = max(range(len(line)), key=lambda j: error(line[j]))
    if error(line[i]) <= 10:
        return [line[0], line[-1]]
    return thin(line[:i+1])[:-1] + thin(line[i:])


# 优先选孩子常说的读法，其余用单字默认读音，限于字典收录的音。
common = dict(item.split('/') for item in
              '长/chang2 似/si4 佛/fo2 切/qie1 勒/le4 嚼/jiao2 爪/zhua3 茄/qie2 谁/shei2 调/tiao2 脏/zang1 漂/piao4 伺/si4 泊/bo2 的/di4 着/zhao2'.split())
keys = {}
for entry in json.loads((dest / "dict.json").read_text())["entries"]:
    c, k = entry.split('|')
    keys.setdefault(c, []).append(k)
notice = f"Arphic Public License (ARPHICPL.TXT) | {date.today()} hanzi-writer-data 2.0.1: subset, composed 5 glyphs, simplified, inverted Y and quantized medians.\n"
data = bytearray()
for c in sorted(keys):
    lines = extra.get(c) or read(c)
    key = common.get(c, lazy_pinyin(c, style=Style.TONE3)[0])
    if key not in keys[c]:
        key = keys[c][0]
    data.extend(c.encode())
    data.extend(key.encode() + b'\0')
    data.append(len(lines))
    for line in lines:
        points = thin(line)
        data.append(len(points))
        for x, y in points:
            data.extend(max(0, min(255, round(n / 4))) for n in (x, 900-y))
# 内容未变时保留上次加工日期，重建不会让所有设备重新下载。
target = dest / "strokes.bin"
if not target.exists() or target.read_bytes().partition(b"\n")[2] != data:
    target.write_bytes(notice.encode() + data)
shutil.copyfile(source / "ARPHICPL.TXT", dest / "ARPHICPL.TXT")
