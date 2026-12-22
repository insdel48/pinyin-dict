"""本机生成并核对字典配音。--shard 从 1 开始，--limit 对两类音频分别计数。"""
import argparse
import difflib
import fcntl
import json
import math
import re
import subprocess
import sys
import tempfile
import time
import unicodedata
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
        groups["exp"][exp_key(char, key, entry["e"])] = (entry["e"], None)
        for word, pinyin in entry["w"]:
            if len(word) == 1:
                continue
            groups["word"][word_key(word, pinyin)] = (word, pinyin)
    for ident, (text, _) in words.items():
        word, pinyin = ident.split("|")
        groups["exp"][exp_key(word, pinyin.replace(" ", "-"), text)] = (text, None)
    return groups


def longest(kind, text):
    """正常读完最多要几秒。超过的多半夹了杂音或停顿。"""
    n = len(re.findall("[一-鿿]", text))
    return 0.35 * n + 1 if kind == "word" else 0.45 * n + 2


def accepted(text, expected, heard):
    # 夹着字母的听写是录音里有杂音。
    if re.search("[A-Za-z]", heard):
        return False

    def han(s):
        return "".join(re.findall(r"[一-鿿]", s))

    heard = han(heard)
    from pypinyin import Style, lazy_pinyin, pinyin
    if not expected:
        # 听写分不出他和她、的和得，整句按读音比。
        sounds = [lazy_pinyin(han(s), style=Style.TONE) for s in (text, heard)]
        return difflib.SequenceMatcher(None, *sounds, autojunk=False).ratio() >= 0.9
    from pypinyin.contrib.tone_convert import to_normal

    target = unicodedata.normalize("NFC", expected).split()
    if len(heard) != len(target) or len(text) != len(target):
        return False
    for char, want, got in zip(text, target, heard):
        variants = pinyin(got, style=Style.TONE, heteronym=True)[0]
        # 哎哟常写作哎呦。
        if (char, got) == ("哟", "呦"):
            continue
        if want in variants:
            continue
        # 听写没有声调信息。只对轻声、一和不放宽声调，保留声韵母。
        plain = to_normal(want)
        if not any(to_normal(v) == plain and (
            want == plain or v == plain or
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
        for part in tts.generate(text=text, voice="Serena", instruct=STYLES[kind],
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


def join(pinyin, dest, scratch):
    """听写核对始终不过的词，用已核对的真人单字录音按变调拼成。"""
    from pypinyin.contrib.tone_convert import to_tone3

    keys = [to_tone3(p, v_to_u=False, neutral_tone_with_five=True) for p in pinyin.split()]
    said = [k[:-1] + "2" if k[-1] == "3" and after[-1:] == "3" else k
            for k, after in zip(keys, keys[1:] + [""])]
    files = [ROOT / "public/audio/syl" / (k + ".mp3") for k in said]
    trim = "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.02"
    parts = "".join(f"[{i}:a]{trim},areverse,{trim},areverse,atempo=1.12,apad=pad_dur=0.04[a{i}];"
                    for i in range(len(files)))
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
        with tempfile.TemporaryDirectory(dir=WORK) as tmp:
            for kind, text, expected, dest in todo:
                if kind == "word":
                    print(text, *join(expected, dest, Path(tmp)), flush=True)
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
