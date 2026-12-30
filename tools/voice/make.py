"""本机生成并核对字典配音。--shard 从 1 开始，--limit 对两类音频分别计数。"""
import argparse
import fcntl
import hashlib
import json
import math
import re
import subprocess
import sys
import tempfile
import time
import unicodedata
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WORK = HERE / ".work"
sys.path.insert(0, str(HERE / ".deps"))
STYLES = {
    "word": "请用标准普通话，像亲切的语文老师带小朋友读词语，吐字清晰，声调准确，语速适中。",
    "exp": "用温柔生动的普通话，像给一年级小朋友讲故事一样，语速略慢，停顿自然。",
}


def word_key(word, pinyin):
    return word + "-" + pinyin.strip().replace(" ", "-")


def exp_key(char, key, text):
    digest = 14695981039346656037
    for byte in text.encode("utf8"):
        digest = (digest ^ byte) * 1099511628211 % (1 << 64)
    return f"{char}-{key}-{digest:016x}"


def jobs(data, words={}):
    groups = {"word": {}, "exp": {}}
    for ident, entry in data["entries"].items():
        char, key = ident.split("|")
        groups["exp"][exp_key(char, key, entry["e"])] = (entry["e"], entry.get("ep"))
        for word, pinyin in entry["w"]:
            if len(word) == 1:
                continue
            groups["word"][word_key(word, pinyin)] = (word, pinyin)
    for ident, (text, reading) in words.items():
        word, pinyin = ident.split("|")
        groups["exp"][exp_key(word, pinyin.replace(" ", "-"), text)] = (text, reading)
    return groups


def longest(kind, text):
    """正常读完最多要几秒。超过的多半夹了杂音或停顿。"""
    n = len(re.findall("[一-鿿]", text))
    return 0.35 * n + 1 if kind == "word" else 0.45 * n + 2


# 只改变合成器输入，文件名和校对仍以字典为准。
READ_AS = {
    "名字里的茜": "名字里的西",
    "匙子": "池子",
    "驹子": "居子",
    "土坷垃": "土颗啦",
    "坷垃": "颗啦",
    "煞住": "刹住。",
    "狗刨": "狗袍。",
    "歇歇": "歇歇。",
}


def narration(text, attempt=0):
    if attempt % 2 == 0:
        text = re.sub(r"一点儿(?=[一-鿿])", "一点儿，", text)
    return (READ_AS.get(text, text)
            .replace("热情周到地", "热情、周到地")
            .replace("声音低沉响亮", "声音低沉、响亮")
            .replace("嘴里直想吐", "嘴里，直想吐")
            .replace("骨碌碌地", "咕路路地")
            .replace("比如知、吃、诗", "比如，知，吃，诗")
            .replace("黑乎乎、黏糊糊", "黑乎乎、黏湖湖")
            .replace("嘀嘀声", "笛笛声")
            .replace("叫琅琅上口", "叫，狼狼上口")
            .replace("白花花的长胡子", "白花花的常胡子")
            .replace("小雨轻轻落下", "小雨，轻轻落下")
            .replace("轮到或开始", "轮到，或开始")
            .replace("怎么拽也", "怎么拽，也")
            .replace("从小小的一条缝里", "从，小小的，一条缝里")
            .replace("六一登台", "六一，登台")
            .replace("电影院的大银幕上", "电影院的，大银幕上，")
            .replace("大银幕", "大银木")
            .replace("以前量米", "以前，良米")
            .replace("量农田大小", "良农田大小")
            .replace("闷闷的像要", "闷闷的，像要"))


@lru_cache(maxsize=None)
def readings(char):
    from pypinyin import Style, pinyin
    return pinyin(char, style=Style.TONE, heteronym=True)[0]


def accepted(text, expected, heard):
    from pypinyin.contrib.tone_convert import to_normal

    def han(s):
        return "".join(re.findall(r"[一-鿿]", s))

    # 听写有时把数字写成阿拉伯数字，按原句核对读法。
    def number(match):
        digits = match.group()
        cn = digits.translate(str.maketrans("0123456789", "零一二三四五六七八九"))
        if cn in text:
            return cn
        if len(cn) == 2 and cn[0] != "零":
            return cn[0].replace("一", "") + "十" + cn[1].replace("零", "")
        return cn

    if text.endswith("比如知、吃、诗。"):
        heard = re.sub(r"zh[^a-zA-Z一-鿿]*ch[^a-zA-Z一-鿿]*sh", "知吃诗", heard)
    if re.search("[A-Za-z]", heard):
        return False
    heard = han(re.sub("[0-9]+", number, heard))
    text = han(text)
    target = [v for v in unicodedata.normalize("NFC", expected).split() if v.isalpha()]
    if len(heard) != len(target) or len(text) != len(target):
        return False
    for char, want, got in zip(text, target, heard):
        if (char, got) == ("哟", "呦"):
            continue
        if char == "哇" and want == "wa" and got == "啊":
            continue
        variants = readings(got)
        if want in variants:
            continue
        plain = to_normal(want).replace("v", "ü")
        if not any(to_normal(v).replace("v", "ü") == plain and (
            want == plain or
            (char == "一" and v in ("yī", "yí", "yì")) or
            (char == "不" and v in ("bù", "bú"))
        ) for v in variants):
            return False
    return True


def save(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    tmp.replace(path)


def checkpoint(changes, progress, state):
    # 各分片共用失败清单，只在合并时加锁。
    path = HERE / "failed.json"
    with (WORK / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        failed = json.loads(path.read_text()) if path.exists() else {}
        for key, messages in changes.items():
            if messages:
                failed[key] = messages
            else:
                failed.pop(key, None)
        save(path, failed)
        changes.clear()
        save(progress, state)


def generate(tts, asr, kind, text, expected, dest, scratch):
    import numpy as np
    from mlx_audio.audio_io import write

    log = []
    for attempt in range(5):
        chunks = []
        for part in tts.generate(text=narration(text, attempt), voice="Serena", instruct=STYLES[kind],
                                 lang_code="chinese", verbose=False,
                                 # 模型偶尔停不下来，读到允许的最长时间就截住。
                                 max_tokens=int(12.5 * longest(kind, text)) + 8):
            chunks.append(np.array(part.audio).reshape(-1))
            rate = part.sample_rate
        if not chunks or sum(map(len, chunks)) > rate * longest(kind, text):
            log.append("无声或过长")
            continue
        wav = scratch / "raw.wav"
        write(str(wav), np.concatenate(chunks), rate, format="wav")
        mp3 = scratch / "take.mp3"
        trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.035"
        # 先测剪辑后的整段响度，再做统一增益，避免短句的尾音被自动拉响。
        cut = f"{trim},areverse,{trim},areverse"
        measure = subprocess.run(
            ["ffmpeg", "-nostats", "-i", str(wav), "-af",
             f"{cut},loudnorm=print_format=json", "-f", "null", "-"],
            capture_output=True, text=True, check=True)
        stats = json.loads(measure.stderr[measure.stderr.rfind("{"):measure.stderr.rfind("}") + 1])
        loudness = float(stats["input_i"])
        if not math.isfinite(loudness):
            log.append("无法测得有效响度")
            continue
        # 低码率 MP3 编码约衰减半分贝，限制偶发的尖峰。
        gain = -15.5 - loudness
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(wav),
                        "-af", f"{cut},volume={gain}dB,alimiter=limit=0.84:level=0:latency=1",
                        "-ac", "1", "-ar", "24000", "-b:a", "32k", str(mp3)], check=True)
        if mp3.stat().st_size < 800:
            log.append("有效发声太短")
            continue
        heard = asr.generate(str(mp3), language="Chinese").text.strip()
        log.append(heard)
        if accepted(text, expected, heard):
            dest.parent.mkdir(parents=True, exist_ok=True)
            mp3.replace(dest)
            return True, log
    return False, log


# 单字库不含轻声。截取同一前字声调之后的轻声，起点为实测音节边界（秒）。
NEUTRAL_TAILS = {
    ("3", "zi5"): ("斧子-fǔ-zi", 0.36, "bc2962b0e72d16f5"),
    ("2", "zi5"): ("孩子-hái-zi", 0.245, "35d3b9c215627406"),
    ("4", "zi5"): ("袋子-dài-zi", 0.34, "61bda6efe9c9a36c"),
    ("1", "zi5"): ("包子-bāo-zi", 0.23, "bb34571472b21fb0"),
    ("1", "li5"): ("玻璃-bō-li", 0.512, "79aec617f4a8a131"),
    ("1", "de5"): ("真的-zhēn-de", 0.62, "5c152343f50bafea"),
}


# 首音节不清时，截取其他词中已核对的同音节。
WORD_HEADS = {
    "涮笔": ("涮羊肉-shuàn-yáng-ròu", 0.575, "5d20a055df07528f"),
    "筏子": ("罚款-fá-kuǎn", 0.417, "0ae95ae07a7a7863"),
    "答理": ("搭配-dā-pèi", 0.411, "2f1bcb2524d85d78"),
}


def join(pinyin, dest, scratch):
    """用单字录音拼词，轻声取自已有词语中相同声调后的音节。"""
    from pypinyin.contrib.tone_convert import to_tone3

    keys = [to_tone3(p, v_to_u=False, neutral_tone_with_five=True) for p in pinyin.split()]
    said = keys.copy()
    for i, (key, after) in enumerate(zip(keys, keys[1:])):
        if key.endswith("3") and after.endswith("3"):
            said[i] = key[:-1] + "2"
        elif key == "yi1" and dest.stem[i] == "一":
            said[i] = "yi2" if after.endswith("4") else "yi4"
        elif key == "bu4" and dest.stem[i] == "不" and after.endswith("4"):
            said[i] = "bu2"
    files, filters = [], []
    trim = "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.02"
    for i, key in enumerate(said):
        source = ROOT / "public/audio/syl" / (key + ".mp3")
        effect = f"{trim},areverse,{trim},areverse,atempo=1.12"
        tail = NEUTRAL_TAILS.get((said[i-1][-1], key)) if i and key.endswith("5") else None
        head = WORD_HEADS.get(dest.stem.split("-")[0]) if not i else None
        if tail or head:
            name, cut, digest = tail or head
            source = ROOT / "public/audio/word" / (name + ".mp3")
            # 重录后原切点不再可靠。
            if not source.is_file() or hashlib.sha256(source.read_bytes()).hexdigest()[:16] != digest:
                return None
            if head:
                effect = f"atrim=end={cut},afade=t=out:st={cut - 0.007}:d=0.007"
            else:
                effect = f"atrim=start={cut},asetpts=PTS-STARTPTS,afade=t=in:d=0.005,atempo=1.24,volume=-3dB"
        if not source.is_file():
            return None
        files.append(source)
        filters.append(f"[{i}:a]{effect},apad=pad_dur=0.04[a{i}];")
    parts = "".join(filters)
    graph = parts + "".join(f"[a{i}]" for i in range(len(files))) + f"concat=n={len(files)}:v=0:a=1"
    inputs = [x for f in files for x in ("-i", str(f))]
    run = lambda tail, out: subprocess.run(
        ["ffmpeg", "-nostats", "-y", *inputs, "-filter_complex", graph + tail, *out],
        capture_output=True, text=True, check=True).stderr
    log = run(",loudnorm=print_format=json", ["-f", "null", "-"])
    gain = -15.5 - float(json.loads(log[log.rfind("{"):log.rfind("}") + 1])["input_i"])
    out = scratch / "join.mp3"
    run(f",volume={gain}dB,alimiter=limit=0.84:level=0:latency=1",
        ["-ac", "1", "-ar", "24000", "-b:a", "32k", str(out)])
    out.replace(dest)
    return said


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sample", action="store_true")
    parser.add_argument("--dict", type=Path)
    parser.add_argument("--only-missing", action="store_true")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--join", action="store_true", help="没录成的词改用单字录音拼")
    parser.add_argument("--shard", default="1/1")
    args = parser.parse_args()
    if not re.fullmatch(r"[1-9]\d*/[1-9]\d*", args.shard):
        parser.error("分片格式为 1/4、2/4 等")
    i, n = map(int, args.shard.split("/"))
    if i > n or (args.limit is not None and args.limit < 1):
        parser.error("分片编号或条数超出范围")
    folder = ROOT / ("tests/fixtures" if args.sample else "public")
    source = args.dict or folder / ("dict.json" if args.sample else "data/dict.json")
    todo = []
    words = source.with_name("words.json")
    words = json.loads(words.read_text()) if words.exists() else {}
    for kind, items in jobs(json.loads(source.read_text()), words).items():
        names = list(items)[i-1::n]
        if args.only_missing:
            names = [name for name in names if not (folder / "audio" / kind / (name + ".mp3")).exists()]
        for name in names[:args.limit]:
            dest = folder / "audio" / kind / (name + ".mp3")
            if not dest.exists():
                todo.append((kind, *items[name], dest))
    # 以前没录成的排在最后，先把没试过的录完。
    path = HERE / "failed.json"
    failed = json.loads(path.read_text()) if path.exists() else {}
    todo.sort(key=lambda job: str(job[3].relative_to(ROOT)) in failed)
    print(f"{args.shard} 待生成 {len(todo)} 条", flush=True)
    if not todo:
        return
    if args.join:
        WORK.mkdir(exist_ok=True)
        changes = {}
        with tempfile.TemporaryDirectory(dir=WORK) as tmp:
            for kind, text, expected, dest in todo:
                if kind == "word":
                    said = join(expected, dest, Path(tmp))
                    if said:
                        changes[str(dest.relative_to(ROOT))] = []
                        print(text, *said, flush=True)
                    else:
                        print(text, "缺少对应音节，跳过", flush=True)
        checkpoint(changes, WORK / f"join-{folder.name}-{i}-{n}.json", dict(joined=len(changes)))
        return
    start = time.monotonic()
    from mlx_audio.stt.utils import load_model as load_stt
    from mlx_audio.tts.utils import load_model
    import pypinyin  # 在首次生成前确认词典已安装

    tts = load_model("mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit")
    asr = load_stt("mlx-community/Qwen3-ASR-1.7B-8bit")
    print(f"加载 {time.monotonic()-start:.2f}s", flush=True)
    WORK.mkdir(exist_ok=True)
    progress = WORK / f"{folder.name}-{i}-{n}.json"
    changes, state = {}, dict(total=len(todo), completed=0, passed=0)
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        try:
            for count, (kind, text, expected, dest) in enumerate(todo, 1):
                start = time.monotonic()
                ok, log = generate(tts, asr, kind, text, expected, dest, Path(tmp))
                changes[str(dest.relative_to(ROOT))] = [] if ok else log
                state.update(completed=count, passed=state["passed"] + int(ok))
                print(f"{count}/{len(todo)} {kind} {text} {time.monotonic()-start:.2f}s "
                      f"{'通过' if ok else '失败'} {log}", flush=True)
                if count % 50 == 0 or not ok:
                    checkpoint(changes, progress, state)
        finally:
            checkpoint(changes, progress, state)


if __name__ == "__main__":
    main()
