"""练「专听单个音节」的那一层，写出 src/asr/syllable.onnx。

原模型是听整句练的，单独念一个音时声调和韵母常听错。这里不动原模型，只在它听出来的特征上加一小层，
用真人单字录音教它。每条录音另做几份高音、短声道的版本，让它也听得懂孩子的声音。

用法：uv run --python 3.12 --with-requirements tools/asr/requirements.txt tools/asr/train.py 录音目录 [--test 名字]
录音目录下：
  wang/  audio-cmn 的 64k/syllabs（cmn-shi1.mp3，王琛）
  tan/   audio-cmn 的 64k/hsk 里的单字（cmn-十.mp3，谭跃）
  sound/ davinfifield/mp3-chinese-pinyin-sound 的 mp3（shi1.mp3）
--test tan 这样写时不练这一位，只拿来考，不写模型。改了以后先这样考，不许比原来差。
"""
import argparse, glob, json, os, re, unicodedata
from concurrent.futures import ProcessPoolExecutor
import kaldi_native_fbank as knf, librosa, numpy as np, onnx, onnxruntime as ort, pyworld as pw
from pypinyin import Style, pinyin

COPIES = 8
WIDTH = 320
encoder = None


def key_of(speaker, name):
    if speaker == 'tan':
        reads = pinyin(name, style=Style.TONE3, heteronym=True)[0] if len(name) == 1 else []
        key = reads[0].replace('ü', 'v') if len(reads) == 1 else ''
    else:
        key = name
    # sound 用 uu 写 ü；j q x y 后面写 u，n l 后面写 v。
    key = re.sub(r'^([nl])uu', r'\1v', key).replace('uu', 'u')
    key = re.sub(r'^([nl])ue', r'\1ve', key)
    # 普通话没有 lün 这样的音，个别录音里有。
    return key if re.fullmatch(r'[a-z]+[1-4]', key) and 'vn' not in key else ''


def split(key):
    m = re.match(r'(?:[zcs]h|[bpmfdtnlgkhjqxrzcswy])(?=[aeiouv])', key)
    head = m[0] if m else ''
    return head, key[len(head) : -1], key[-1]


def start():
    global encoder
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    encoder = ort.InferenceSession('node_modules/.cache/model/encoder.onnx', options)


def hear(audio):
    options = knf.FbankOptions()
    options.frame_opts.dither = 0
    options.frame_opts.snip_edges = False
    options.mel_opts.num_bins = 80
    options.mel_opts.high_freq = -400
    bank = knf.OnlineFbank(options)
    bank.accept_waveform(16000, np.concatenate([audio, np.zeros(6400, np.float32)]).tolist())
    bank.input_finished()
    features = np.stack([bank.get_frame(i) for i in range(bank.num_frames_ready)]).astype(np.float32)
    meta = encoder.get_modelmeta().custom_metadata_map
    size, stride = int(meta['T']), int(meta['decode_chunk_len'])
    first, *caches = encoder.get_inputs()
    state = {
        i.name: np.zeros([x if isinstance(x, int) else 1 for x in i.shape], np.int64 if 'int64' in i.type else np.float32)
        for i in caches
    }
    out = []
    for p in range(0, len(features) - size + 1, stride):
        y, *rest = encoder.run(None, {first.name: features[None, p : p + size], **state})
        out.append(y[0])
        state = {i.name: v for i, v in zip(caches, rest)}
    return np.concatenate(out).astype(np.float16)


def vary(job):
    path, speaker, key, seed = job
    r = np.random.RandomState(seed)
    audio, _ = librosa.effects.trim(librosa.load(path, sr=16000, mono=True)[0], top_db=40)
    x = audio.astype(np.float64)
    f0, t = pw.harvest(x, 16000, f0_floor=70, f0_ceil=500)
    shape, breath = pw.cheaptrick(x, f0, t, 16000), pw.d4c(x, f0, t, 16000)
    middle = np.median(f0[f0 > 0]) if (f0 > 0).any() else 200
    n, out = shape.shape[1], []
    for copy in range(COPIES):
        y = x
        if copy:
            k = np.clip(np.arange(n) / r.uniform(0.95, 1.28), 0, n - 1)
            low = k.astype(int)
            high, w = np.minimum(low + 1, n - 1), k - low
            stretch = lambda a: np.ascontiguousarray(a[:, low] * (1 - w) + a[:, high] * w)
            pitch = f0 * r.uniform(200, 360) / middle
            y = pw.synthesize(pitch, stretch(shape), stretch(breath), 16000, frame_period=5 * r.uniform(0.8, 1.35))
        y = y / max(1e-6, np.abs(y).max()) * r.uniform(0.12, 0.6)
        y = np.concatenate([np.zeros(int(16000 * r.uniform(0.2, 0.6))), y, np.zeros(int(16000 * r.uniform(0.3, 1.3)))])
        y += np.convolve(r.randn(len(y)), np.ones(6) / 6, 'same') * r.choice([0.0006, 0.0015, 0.004])
        out.append((speaker, copy > 0, key, hear(y.astype(np.float32))))
    return out


def main():
    args = argparse.ArgumentParser()
    args.add_argument('dir')
    args.add_argument('--test')
    args = args.parse_args()
    jobs = []
    for speaker in ('wang', 'tan', 'sound'):
        for path in sorted(glob.glob(f'{args.dir}/{speaker}/*.mp3')):
            name = unicodedata.normalize('NFC', os.path.basename(path)[:-4]).removeprefix('cmn-')
            if key := key_of(speaker, name):
                jobs.append((path, speaker, key, len(jobs)))
    with ProcessPoolExecutor(6, initializer=start) as pool:
        data = sum(pool.map(vary, jobs, chunksize=16), [])

    import torch
    from torch import nn

    torch.manual_seed(0)
    keys = sorted({d[2] for d in data})
    classes = [sorted({split(k)[i] for k in keys}) for i in range(3)]
    parts = torch.tensor([[classes[i].index(split(k)[i]) for i in range(3)] for k in keys])
    longest = max(len(d[3]) for d in data)
    x, real = torch.zeros(len(data), longest, WIDTH), torch.zeros(len(data), longest)
    for i, d in enumerate(data):
        x[i, : len(d[3])] = torch.from_numpy(d[3].astype(np.float32))
        real[i, : len(d[3])] = 1
    y = torch.tensor([keys.index(d[2]) for d in data])

    class Syllable(nn.Module):
        """前后各看几帧，声母、韵母、声调各自挑该听的那几帧，再各自打分。"""

        def __init__(self, w=128):
            super().__init__()
            self.norm, self.inner = nn.LayerNorm(WIDTH), nn.Linear(WIDTH, w)
            conv = lambda: nn.Conv1d(w, w, 5, padding=2)
            self.around = nn.Sequential(conv(), nn.ReLU(), nn.Dropout(0.3), conv(), nn.ReLU())
            self.where = nn.Linear(w, 3)
            self.what = nn.ModuleList(nn.Sequential(nn.Dropout(0.4), nn.Linear(w, len(c))) for c in classes)

        def forward(self, x, real):
            h = torch.relu(self.inner(self.norm(x)))
            h = h + self.around(h.transpose(1, 2)).transpose(1, 2)
            at = (self.where(h) - 1e4 * (1 - real)[..., None]).softmax(1)
            return torch.cat([torch.log_softmax(f((h * at[..., i : i + 1]).sum(1)), -1) for i, f in enumerate(self.what)], -1)

    offset = torch.tensor([0, len(classes[0]), len(classes[0]) + len(classes[1])])
    score = lambda net, i: net(x[i], real[i])[:, parts + offset].sum(-1)
    held = torch.tensor([d[0] == args.test for d in data])
    train = torch.where(~held)[0]
    net, epochs = Syllable(), 10
    optimizer = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=0.05)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 3e-3, epochs * (len(train) // 64 + 1))
    for _ in range(epochs):
        for batch in torch.randperm(len(train)).split(64):
            loss = nn.functional.cross_entropy(score(net, train[batch]), y[train[batch]], label_smoothing=0.05)
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            schedule.step()
    net.eval()
    if args.test:
        for child in (False, True):
            i = torch.where(held & torch.tensor([d[1] == child for d in data]))[0]
            with torch.no_grad():
                right = torch.cat([score(net, b).argmax(1) for b in i.split(256)]) == y[i]
            print(args.test, '仿儿童' if child else '原声', f'{right.float().mean():.1%}', len(i))
        return

    class Whole(nn.Module):
        def __init__(self):
            super().__init__()
            self.net = net

        def forward(self, x):
            return self.net(x, torch.ones(x.shape[:2]))

    path = 'src/asr/syllable.onnx'
    torch.onnx.export(
        Whole().eval(), (torch.zeros(1, 40, WIDTH),), path, input_names=['x'], output_names=['y'],
        dynamic_axes={'x': {1: 't'}}, opset_version=17, dynamo=False,
    )
    model = onnx.load(path)
    meta = model.metadata_props.add()
    meta.key, meta.value = 'classes', json.dumps(classes)
    onnx.save(model, path)
    print('写好', path, os.path.getsize(path), classes[1])


if __name__ == '__main__':
    main()
